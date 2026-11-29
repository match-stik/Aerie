// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Signal Landing's rules and worlds: the physics each world brings, the
// ground and its pad, touchdown, the grades and their points, fuel cells,
// and that the things you steer by stand apart in a light theme or a dark.
import { test } from 'node:test';
import assert from 'node:assert';
import {
  FIELD_H,
  FIELD_W,
  FUEL_TANK,
  GROUND_BOTTOM,
  GROUND_TOP,
  LANDER_H,
  MULTIPLIER,
  PHYSICS,
  SLIDE_FROM,
  type Lander,
  checkTouchdown,
  flowAt,
  fuelFor,
  gradeLanding,
  groundYAt,
  hitsTerrain,
  landingPoints,
  makeCells,
  makeTerrain,
  padAt,
  padWidthFor,
  refuel,
  startFlow,
  startLander,
  stepFlow,
  stepLander,
  touchesCell,
} from './landing-logic';
import { LANDING_WORLDS, WORLD_KEY, landingWorldFor, sockLift, standApart } from './landing-world';
import { seededRandom } from './pulse-glide-logic';
import { type Paint, contrastRatio } from './arcade-kit';

const idle = { main: false, left: false, right: false };
const lander = (over: Partial<Lander> = {}): Lander => ({ x: 170, y: 100, dx: 0, dy: 0, fuel: 200, tilt: 0, ...over });

function fallFor(steps: number, world: keyof typeof PHYSICS) {
  const l = lander();
  const s = startFlow(seededRandom(1));
  for (let i = 0; i < steps; i++) stepLander(l, idle, PHYSICS[world], flowAt(PHYSICS[world].flow, s, l.y));
  return l;
}

test('home flies the way it always did: the same pull, thrust and burn', () => {
  const h = PHYSICS.home;
  assert.deepStrictEqual([h.gravity, h.thrust, h.side, h.maxSafe, h.burnMain, h.burnSide], [0.025, 0.06, 0.03, 1.5, 0.2, 0.1]);
  assert.strictEqual(h.drag, 0);
  assert.strictEqual(h.flow, null);
  const l = lander();
  stepLander(l, { main: true, left: false, right: false }, h);
  assert.ok(Math.abs(l.dy - (0.025 - 0.06)) < 1e-9);
  assert.ok(Math.abs(l.fuel - 199.8) < 1e-9);
});

test('the Moon pulls lighter than home, and its engine is gentler to match', () => {
  assert.ok(fallFor(60, 'moon').dy < fallFor(60, 'home').dy / 2);
  assert.ok(PHYSICS.moon.thrust > PHYSICS.moon.gravity);
});

test('in the sea the lander sinks to a steady speed instead of falling ever faster', () => {
  const sea = fallFor(600, 'seabed');
  const home = fallFor(600, 'home');
  const terminal = PHYSICS.seabed.gravity / PHYSICS.seabed.drag;
  assert.ok(Math.abs(sea.dy) <= terminal + 0.05, `sank at ${sea.dy}`);
  assert.ok(home.dy > sea.dy * 5);
  // Still faster than a safe touchdown, so the engine is still needed.
  assert.ok(terminal > PHYSICS.seabed.maxSafe);
});

test('currents push one way in one band and the other way further down', () => {
  const flow = PHYSICS.seabed.flow;
  const s = startFlow(seededRandom(3));
  s.phase = 0;
  assert.ok(flowAt(flow, s, 35) > 0.5);
  assert.ok(flowAt(flow, s, 105) < -0.5);
  // A lander in a current drifts with it.
  const l = lander({ y: 35 });
  for (let i = 0; i < 300; i++) stepLander(l, idle, { ...PHYSICS.seabed, gravity: 0 }, 0.7);
  assert.ok(l.dx > 0.6);
});

test('storm gusts blow mostly one way, never past their speed, and push the lander', () => {
  const rand = seededRandom(9);
  const flow = PHYSICS.storm.flow;
  assert.ok(flow && flow.kind === 'gusts');
  const s = startFlow(rand);
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < 4000; i++) {
    stepFlow(s, flow, rand);
    peak = Math.max(peak, Math.abs(s.now));
    sum += s.now;
  }
  assert.ok(peak <= flow.speed + 1e-9);
  assert.ok(peak > flow.speed * 0.3, 'some gusts are strong');
  assert.strictEqual(Math.sign(sum), s.lean);
  const l = lander();
  for (let i = 0; i < 200; i++) stepLander(l, idle, PHYSICS.storm, 1.2);
  assert.ok(l.dx > 0.5);
});

test('no wind and no water means no push', () => {
  const s = startFlow();
  stepFlow(s, null);
  assert.strictEqual(flowAt(null, s, 200), 0);
  assert.strictEqual(flowAt(PHYSICS.home.flow, s, 200), 0);
});

test('the engines stop when the tank is dry, and the tank never reads below empty', () => {
  const l = lander({ fuel: 0.1 });
  const first = stepLander(l, { main: true, left: true, right: false }, PHYSICS.home);
  assert.strictEqual(first.main, true);
  assert.strictEqual(l.fuel, 0);
  const dy = l.dy;
  const second = stepLander(l, { main: true, left: true, right: true }, PHYSICS.home);
  assert.deepStrictEqual(second, idle);
  assert.ok(l.dy > dy);
});

test('side jets lean the lander and push it; the sides wrap and the top is a ceiling', () => {
  const l = lander({ x: 2, y: 1, dy: -3 });
  for (let i = 0; i < 30; i++) stepLander(l, { main: false, left: true, right: false }, PHYSICS.home);
  assert.ok(l.tilt < -0.25);
  assert.ok(l.dx < 0);
  assert.ok(l.x > FIELD_W / 2, 'wrapped round to the right');
  assert.ok(l.y >= 0);
});

test('less fuel and a smaller pad every level, with floors', () => {
  assert.strictEqual(fuelFor(1), 285);
  assert.strictEqual(fuelFor(20), 100);
  assert.strictEqual(padWidthFor(1), 55);
  assert.strictEqual(padWidthFor(12), 20);
  const l = startLander(3, seededRandom(4));
  assert.strictEqual(l.fuel, fuelFor(3));
  assert.ok(Math.abs(l.x - FIELD_W / 2) <= 50);
});

test('the ground spans the field with a flat place for the pad', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const level = 1 + (seed % 9);
    const { points, pad } = makeTerrain(level, seededRandom(seed));
    assert.strictEqual(points[0].x, 0);
    assert.strictEqual(points[points.length - 1].x, FIELD_W);
    for (let i = 1; i < points.length; i++) assert.ok(points[i].x > points[i - 1].x, `x climbs at ${seed}`);
    for (const pt of points) assert.ok(pt.y >= GROUND_TOP && pt.y <= GROUND_BOTTOM, `y in band at ${seed}`);
    assert.strictEqual(pad.width, padWidthFor(level));
    assert.ok(pad.x >= 0 && pad.x + pad.width <= FIELD_W);
    // Flat under the pad wherever it is.
    for (const t of [0, 50, 137, 400]) {
      const now = padAt(pad, t);
      for (const x of [now.x, now.x + now.width / 2, now.x + now.width]) assert.ok(Math.abs(groundYAt(points, x) - pad.y) < 1e-9);
    }
  }
});

test('the pad starts sliding at level 5 and stays on its run', () => {
  assert.strictEqual(makeTerrain(SLIDE_FROM - 1, seededRandom(2)).pad.track, null);
  const { pad } = makeTerrain(SLIDE_FROM + 2, seededRandom(2));
  assert.ok(pad.track);
  let lo = Infinity;
  let hi = -Infinity;
  for (let t = 0; t < 2000; t++) {
    const now = padAt(pad, t);
    lo = Math.min(lo, now.x);
    hi = Math.max(hi, now.x + now.width);
  }
  assert.ok(lo >= pad.track.from - 1e-9 && hi <= pad.track.to + 1e-9);
  assert.ok(hi - lo > pad.width + 40, 'it really moves');
  assert.strictEqual(padAt(makeTerrain(1, seededRandom(2)).pad, 99).vx, 0);
});

test('the ground under a point is read along the line', () => {
  const pts = [{ x: 0, y: 400 }, { x: 100, y: 300 }, { x: 340, y: 300 }];
  assert.strictEqual(groundYAt(pts, 50), 350);
  assert.strictEqual(groundYAt(pts, -5), 400);
  assert.strictEqual(groundYAt(pts, 200), 300);
});

test('the lander hits the ground when it crosses it, not when it is above', () => {
  const pts = [{ x: 0, y: 380 }, { x: 170, y: 380 }, { x: 340, y: 380 }];
  assert.strictEqual(hitsTerrain(lander({ y: 300 }), pts), false);
  assert.strictEqual(hitsTerrain(lander({ y: 380 }), pts), true);
});

function onPad(over: Partial<Lander>) {
  const pts = [{ x: 0, y: 420 }, { x: 100, y: 400 }, { x: 160, y: 400 }, { x: 340, y: 420 }];
  const pad = { x: 100, y: 400, width: 60, vx: 0 };
  return checkTouchdown(lander({ x: 130, y: 400 - LANDER_H / 2, ...over }), pad, pts, PHYSICS.home);
}

test('a slow, straight, centred touchdown is a Perfect; a hard one is a crash', () => {
  assert.deepStrictEqual(onPad({ dy: 0.3 }), { kind: 'landed', grade: 'Perfect', offset: 0 });
  assert.deepStrictEqual(onPad({ dy: 1.6 }), { kind: 'crash', why: 'hard' });
  // Exactly the old limit still lands.
  assert.strictEqual(onPad({ dy: 1.5 }).kind, 'landed');
});

test('half off the pad is not a landing', () => {
  const r = onPad({ x: 104, y: 404, dy: 0.3 });
  assert.notStrictEqual(r.kind, 'landed');
});

test('grades come from the fall, the drift, the lean and how centred', () => {
  const max = 1.5;
  const calm = { dy: 0.3, dx: 0, tilt: 0, offset: 0 };
  assert.strictEqual(gradeLanding(calm, max), 'Perfect');
  assert.strictEqual(gradeLanding({ ...calm, dy: 1.0 }, max), 'Good');
  assert.strictEqual(gradeLanding({ ...calm, dy: 1.4 }, max), 'Rough');
  assert.strictEqual(gradeLanding({ ...calm, offset: 0.5 }, max), 'Good');
  assert.strictEqual(gradeLanding({ ...calm, offset: 0.9 }, max), 'Rough');
  assert.strictEqual(gradeLanding({ ...calm, tilt: 0.15 }, max), 'Good');
  assert.strictEqual(gradeLanding({ ...calm, tilt: -0.3 }, max), 'Rough');
  assert.strictEqual(gradeLanding({ ...calm, dx: -0.6 }, max), 'Good');
  // Drift is read against a sliding pad, so riding along with it is fine.
  const pts = [{ x: 0, y: 400 }, { x: 340, y: 400 }];
  const moving = checkTouchdown(lander({ x: 130, y: 392, dy: 0.3, dx: 0.9 }), { x: 100, y: 400, width: 60, vx: 0.9 }, pts, PHYSICS.home);
  assert.deepStrictEqual(moving, { kind: 'landed', grade: 'Perfect', offset: 0 });
});

test('points are the fuel saved and the level, times the grade', () => {
  assert.deepStrictEqual(MULTIPLIER, { Perfect: 3, Good: 2, Rough: 1 });
  assert.strictEqual(landingPoints(120.7, 2, 'Rough'), 140);
  assert.strictEqual(landingPoints(120.7, 2, 'Good'), 280);
  assert.strictEqual(landingPoints(120.7, 2, 'Perfect'), 420);
  assert.strictEqual(landingPoints(-3, 1, 'Rough'), 10);
});

test('fuel cells hang in the air, more of them later, and refuel up to a full tank', () => {
  assert.strictEqual(makeCells(1, seededRandom(5)).length, 1);
  assert.strictEqual(makeCells(3, seededRandom(5)).length, 2);
  assert.strictEqual(makeCells(8, seededRandom(5)).length, 3);
  for (const c of makeCells(8, seededRandom(6))) {
    assert.ok(c.y > 80 && c.y < GROUND_TOP - 40);
    assert.ok(c.x > 0 && c.x < FIELD_W);
  }
  const cell = { x: 100, y: 200, taken: false };
  assert.ok(touchesCell(lander({ x: 105, y: 205 }), cell));
  assert.ok(!touchesCell(lander({ x: 140, y: 200 }), cell));
  assert.ok(!touchesCell(lander({ x: 100, y: 200 }), { ...cell, taken: true }));
  assert.strictEqual(refuel(100), 150);
  assert.strictEqual(refuel(FUEL_TANK - 10), FUEL_TANK);
});

// --- Worlds ---

const dark: Paint = {
  page: '#101018', surface: '#1a1a26', velvet: '#2a1f3a', primary: '#8b7cff', secondary: '#c06a8a',
  glow: '#9fd7ff', spark: '#ffcf6b', text: '#f2f0ff', light: false,
};
const light: Paint = {
  page: '#f6f1ea', surface: '#ffffff', velvet: '#e8d8e8', primary: '#7a5cc8', secondary: '#d98a6a',
  glow: '#5aa0d8', spark: '#e0a030', text: '#2a2230', light: true,
};
// A pale, washed-out theme where every colour sits close together.
const pastel: Paint = {
  page: '#eef0f4', surface: '#f8f9fb', velvet: '#dfe3ea', primary: '#b8c4e0', secondary: '#c8d4e8',
  glow: '#c0d8f0', spark: '#f0e0b0', text: '#5a6070', light: true,
};

test('four worlds, home first, each with its own best; home keeps the best they already has', () => {
  assert.deepStrictEqual(LANDING_WORLDS.map((w) => w.id), ['home', 'moon', 'seabed', 'storm']);
  assert.strictEqual(new Set(LANDING_WORLDS.map((w) => w.bestKey)).size, 4);
  assert.strictEqual(landingWorldFor('home').bestKey, 'signal_landing_best');
  assert.strictEqual(WORLD_KEY, 'signal_landing_world');
  for (const w of LANDING_WORLDS) assert.strictEqual(w.physics, PHYSICS[w.id]);
});

test('a saved pick that is missing or unknown falls back to home', () => {
  assert.strictEqual(landingWorldFor(null).id, 'home');
  assert.strictEqual(landingWorldFor(undefined).id, 'home');
  assert.strictEqual(landingWorldFor('mars').id, 'home');
  assert.strictEqual(landingWorldFor('storm').id, 'storm');
});

test('every world makes a scene that steps without a canvas', () => {
  for (const w of LANDING_WORLDS) {
    const scene = w.make(seededRandom(11));
    for (const fn of ['tones', 'step', 'drawBackdrop', 'drawGround', 'drawPad', 'drawLander', 'flash'] as const) {
      assert.strictEqual(typeof scene[fn], 'function', `${w.id}.${fn}`);
    }
    const s = startFlow(seededRandom(2));
    for (let f = 1; f <= 1200; f++) {
      stepFlow(s, w.physics.flow);
      scene.step({ frames: f, flowAt: (y) => flowAt(w.physics.flow, s, y), calm: false });
    }
    assert.ok(scene.flash() >= 0 && scene.flash() <= 1);
  }
});

test('the lander, the pad and the fuel cells stand apart from the sky and the ground in every world and theme', () => {
  for (const p of [dark, light, pastel]) {
    for (const w of LANDING_WORLDS) {
      const t = w.make(seededRandom(1)).tones(p);
      const where = `${w.id} on ${p.page}`;
      for (const c of Object.values(t).flat()) assert.match(c, /^#[0-9a-f]{6}$/i, where);
      for (const sky of [t.skyTop, t.skyLow]) {
        assert.ok(contrastRatio(t.lander, sky) >= 3, `lander ${where}: ${contrastRatio(t.lander, sky).toFixed(2)}`);
        assert.ok(contrastRatio(t.cell, sky) >= 2.5, `cell ${where}: ${contrastRatio(t.cell, sky).toFixed(2)}`);
      }
      assert.ok(contrastRatio(t.pad, t.ground) >= 2.5, `pad ${where}: ${contrastRatio(t.pad, t.ground).toFixed(2)}`);
    }
  }
});

test('the worlds look different from each other', () => {
  const skies = LANDING_WORLDS.map((w) => w.make().tones(dark).skyTop);
  assert.strictEqual(new Set(skies).size, 4);
});

test('standing apart leans only as far as it takes', () => {
  // Already readable: unchanged.
  assert.strictEqual(standApart('#ffffff', ['#000000'], 4.5), '#ffffff');
  // A mid grey on near-black goes lighter, and reaches the ratio.
  const lifted = standApart('#666666', ['#111111'], 4.5);
  assert.ok(contrastRatio(lifted, '#111111') >= 4.5);
  assert.notStrictEqual(lifted, '#ffffff');
});

test('the wind sock hangs limp in a calm and stands straight out in a full gust', () => {
  assert.strictEqual(sockLift(0), 0);
  assert.strictEqual(sockLift(-1.6), 1);
  assert.strictEqual(sockLift(5), 1);
  assert.ok(Math.abs(sockLift(0.8) - 0.5) < 1e-9);
});

test('the field keeps its shape, three by four', () => {
  assert.ok(Math.abs(FIELD_W / FIELD_H - 340 / 453) < 1e-9);
});
