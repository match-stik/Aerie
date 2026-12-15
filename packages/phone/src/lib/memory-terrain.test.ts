// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS, TAU, coastline, ledges, makeTerrain, shade, sheetPoint, sheetRadii, terraceInks, terracePoint, terraceSlopes, terracesUnder,
  type Hill, type TerrainStar,
} from './memory-terrain';
import { projector } from './tilt-table';

const companions = [{ slug: 'a', name: 'A', color: '#f09a66' }, { slug: 'b', name: 'B', color: '#87afff' }, { slug: 'c', name: 'C', color: '#b68cff' }];
const named = [{ slug: 'juniper', name: 'Juniper', color: '#f09a66' }, { slug: 'rowan', name: 'Rowan', color: '#87afff' }, { slug: 'ivy', name: 'Ivy', color: '#b68cff' }];
function memory(key: string, owner: string | null): TerrainStar {
  return { color: '#ece6da', star: { key, owner, title: key, anchored: false, glow: .7 } };
}
const mixed = [...Array.from({ length: 900 }, (_, i) => memory('m' + i, ['a', 'b', 'c'][i % 3])), ...Array.from({ length: 60 }, (_, i) => memory('ours' + i, null)), memory('gone', 'retired')];
const every = [...makeTerrain(mixed, companions).hills, ...makeTerrain(mixed, named).hills];
const out = (hill: Hill, p: { x: number; y: number }) => Math.hypot(p.x - hill.x, p.y - hill.y);

test('a point on a ledge stands on the sheet under it, and past the foot is open ground', () => {
  for (const hill of every) {
    for (const turn of [.03, .21, .5, .77, .94]) {
      const radii = sheetRadii(hill, turn * TAU);
      for (let level = 0; level < LEVELS; level++) {
        // Halfway across the ledge that sheet `level` leaves showing.
        const ledge = terracePoint(hill, turn * TAU, (radii[level] + (radii[level + 1] ?? radii[level] * .5)) / 2);
        assert.equal(terracesUnder(hill, ledge.x, ledge.y), level + 1, `${hill.name} sheet ${level} turn ${turn}`);
      }
      const past = terracePoint(hill, turn * TAU, radii[0] + .001);
      assert.equal(terracesUnder(hill, past.x, past.y), 0, 'just past the foot');
    }
    assert.equal(terracesUnder(hill, hill.x, hill.y), LEVELS, 'the top');
    assert.equal(terracesUnder(hill, hill.x + 5, hill.y), 0, 'open ground');
  }
});

test('a rise is covered foot to top by its own memories, and the ones nobody owns keep to the foothills', () => {
  const terrain = makeTerrain(mixed, companions);
  assert.equal(terrain.byKey.size, mixed.length);
  assert.equal(terrain.hills.length, 3);
  for (const pin of terrain.pins) {
    const stands = terrain.hills.map(hill => { const under = terracesUnder(hill, pin.x, pin.y); return under ? hill.lifts[under - 1] : 0; });
    assert.equal(pin.lift, Math.max(...stands), 'on whatever is highest there');
    assert.equal(pin.hill < 0, pin.lift === 0);
    assert.ok(Math.hypot(pin.x, pin.y) < 1.2, pin.star.key);
  }
  const own = terrain.pins.filter(p => p.star.owner && p.star.owner !== 'retired').map(p => p.level);
  assert.ok(Math.min(...own) <= 1 && Math.max(...own) >= LEVELS - 2, 'foot to top');
  const peak = Math.max(...terrain.hills.map(h => h.lifts[LEVELS - 1]));
  const shared = terrain.pins.filter(p => !p.star.owner || p.star.owner === 'retired').map(p => p.lift);
  assert.ok(Math.max(...shared) <= peak * .8, 'never up near a summit');
  assert.ok(shared.some(lift => lift === 0), 'some right down in the valley');
  assert.deepEqual(terrain.pins, makeTerrain([...mixed].reverse(), companions).pins, 'the same whatever order they arrive in');
  assert.deepEqual(makeTerrain([], []).pins, []);
  assert.equal(makeTerrain([memory('solo', null)], []).pins[0].lift, 0, 'with no rise at all, everything is plain');
});

test('the rises meet low, and one alone sits in the middle', () => {
  const [a, b] = makeTerrain(mixed, companions).hills;
  const between = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  assert.ok(Math.max(terracesUnder(a, between.x, between.y), terracesUnder(b, between.x, between.y)) <= LEVELS / 2, 'only foothills where two meet');
  assert.ok(terracesUnder(a, 0, 0) <= LEVELS / 3, 'low in the middle of all three');
  assert.deepEqual(makeTerrain(mixed, companions.slice(0, 1)).hills.map(h => [h.x, h.y]), [[0, 0]]);
});

test('a memory higher up is drawn higher on the screen once the table is tipped, and not when flat', () => {
  const tipped = projector({ spin: 0, tilt: 1, zoom: 1, focusX: 0, focusY: 0 }, 400, 600);
  const flat = projector({ spin: 0, tilt: 0, zoom: 1, focusX: 0, focusY: 0 }, 400, 600);
  assert.ok(tipped.at(.1, .1, .15).y < tipped.at(.1, .1, 0).y);
  assert.equal(flat.at(.1, .1, .15).y, flat.at(.1, .1, 0).y);
});

test('each rise has a coastline of its own, the same on every visit, and every sheet sits inside the one below', () => {
  assert.deepEqual(coastline('juniper'), coastline('juniper'));
  assert.notDeepEqual(coastline('juniper'), coastline('rowan'));
  const hills = makeTerrain(mixed, companions).hills;
  // The outlines differ by more than a turn: compare how far each coast runs, direction by direction.
  const run = (hill: Hill) => Array.from({ length: 36 }, (_, i) => out(hill, terracePoint(hill, i / 36 * TAU, 1)));
  const [a, b, c] = hills.map(run);
  for (const [one, other] of [[a, b], [b, c], [a, c]]) {
    for (let turn = 0; turn < 36; turn++) {
      const gap = one.reduce((sum, r, i) => sum + Math.abs(r - other[(i + turn) % 36]), 0) / 36;
      assert.ok(gap > .012, 'not the same outline turned round');
    }
  }
  for (const hill of every) {
    for (let i = 0; i < 1440; i++) {
      let last = Infinity;
      for (let level = 0; level < LEVELS; level++) {
        const far = out(hill, sheetPoint(hill, level, i / 1440 * TAU));
        assert.ok(far < last, `${hill.name} sheet ${level} pokes out past the one below`);
        last = far;
      }
    }
  }
});

test('the edge of a sheet is broken, not worn smooth, and no two sheets are cut alike', () => {
  const [hill] = makeTerrain(mixed, companions).hills;
  const edge = (level: number) => Array.from({ length: 672 }, (_, i) => out(hill, sheetPoint(hill, level, i / 672 * TAU)) / hill.radii[level]);
  // How far the edge strays from its own smoothed line: nothing, on a worn stone.
  const rough = (line: number[]) => line.reduce((sum, r, i) => {
    let mean = 0;
    for (let k = -8; k <= 8; k++) mean += line[(i + k + line.length) % line.length] / 17;
    return sum + Math.abs(r - mean);
  }, 0) / line.length;
  const foot = edge(0), high = edge(8);
  assert.ok(rough(foot) > .0015 && rough(high) > .0015, 'ragged at every height');
  const differ = foot.reduce((sum, r, i) => sum + Math.abs((r - high[i]) - (foot[0] - high[0])), 0) / foot.length;
  assert.ok(differ > .004, 'the upper sheet is not the lower one shrunk');
});

test('the ledges are uneven, and each one runs out to the wall below for a stretch and parts from it again', () => {
  assert.deepEqual(ledges('juniper'), ledges('juniper'));
  assert.notDeepEqual(ledges('juniper').radii, ledges('rowan').radii);
  assert.notDeepEqual(ledges('juniper').sweeps, ledges('rowan').sweeps);
  for (const hill of every) {
    // Sheet to sheet, the ledges differ in width, and the sheets in thickness.
    const widths = hill.radii.slice(1).map((r, i) => hill.radii[i] - r);
    assert.ok(Math.min(...widths) > 0);
    assert.ok(Math.max(...widths) / Math.min(...widths) > 2.2, `${hill.name} ledges are all much the same width`);
    const thick = hill.lifts.map((lift, i) => lift - (hill.lifts[i - 1] ?? 0));
    assert.ok(Math.min(...thick) > 0 && Math.max(...thick) / Math.min(...thick) > 1.4, `${hill.name} sheets are all much the same thickness`);
    const round = Array.from({ length: 360 }, (_, i) => sheetRadii(hill, i / 360 * TAU));
    let sweeping = 0;
    for (let level = 1; level < LEVELS; level++) {
      const ledge = round.map(radii => radii[level - 1] - radii[level]);
      assert.ok(Math.min(...ledge) > 0, `${hill.name} sheet ${level} reaches past the one below`);
      // Shut to a sliver for a stretch and open for another: never shut all the way round.
      const shut = ledge.filter(gap => gap < Math.max(...ledge) * .12).length / ledge.length;
      assert.ok(shut < .7, `${hill.name} ledge ${level} is shut most of the way round`);
      if (shut > .03) sweeping++;
    }
    assert.ok(sweeping >= LEVELS * .7, `${hill.name}: most ledges should sweep shut somewhere, ${sweeping} do`);
    // And somewhere on the rise three sheets or more stand as one tall wall.
    const stacked = Math.max(...round.map(radii => {
      let most = 1, run = 1;
      for (let level = 1; level < LEVELS; level++) { run = radii[level - 1] - radii[level] < .012 ? run + 1 : 1; most = Math.max(most, run); }
      return most;
    }));
    assert.ok(stacked >= 3, `${hill.name}: nowhere do three sheets stand as one wall`);
  }
});

test('the whole terrain is painted lowest sheet first, whichever rise a sheet belongs to', () => {
  const terrain = makeTerrain(mixed, companions);
  assert.equal(terrain.sheets.length, 3 * LEVELS);
  terrain.sheets.forEach((sheet, i) => {
    assert.ok(i === 0 || sheet.lift >= terrain.sheets[i - 1].lift);
    assert.equal(sheet.lift, terrain.hills[sheet.hill].lifts[sheet.level]);
    assert.ok(sheet.below < sheet.lift);
  });
  assert.ok(terrain.sheets.some((sheet, i) => i > 0 && sheet.hill !== terrain.sheets[i - 1].hill && sheet.level !== terrain.sheets[i - 1].level), 'the rises interleave');
});

test('a rise that holds more is bigger', () => {
  const lopsided = [...Array.from({ length: 80 }, (_, i) => memory('big' + i, 'a')), memory('small', 'b'), ...Array.from({ length: 20 }, (_, i) => memory('mid' + i, 'c'))];
  const [a, b, c] = makeTerrain(lopsided, companions).hills, even = makeTerrain(mixed, companions).hills;
  const area = (h: Hill) => h.reachX * h.reachY;
  assert.ok(area(a) / area(even[0]) > area(c) / area(even[2]) && area(c) / area(even[2]) > area(b) / area(even[1]));
  assert.ok(area(b) / area(even[1]) > .55, 'an almost empty rise is smaller, not gone');
});

test('a rise is dark at the foot and its own colour at the top', () => {
  assert.equal(shade('#ffffff', 0), 'rgb(255,255,255)');
  assert.equal(shade('#ffffff', 1), 'rgb(9,10,17)');
  assert.equal(shade('tomato', .5), 'tomato', 'a colour it cannot read is left alone');
  const [inks] = terraceInks(makeTerrain(mixed, companions));
  assert.equal(inks.length, LEVELS);
  const red = (ink: string) => Number(/rgb\((\d+)/.exec(ink)![1]);
  assert.ok(red(inks[0].face) < red(inks[LEVELS - 1].face));
  for (const ink of inks) assert.ok(red(ink.wall) < red(ink.dim) && red(ink.dim) < red(ink.face) && red(ink.face) < red(ink.lit), 'wall, shaded side, face, lit side');
});

test('every sheet slopes down and out to the sheet below, never in under itself', () => {
  const terrain = makeTerrain(mixed, companions);
  const slopes = terraceSlopes(terrain);
  terrain.hills.forEach((hill, h) => {
    assert.equal(slopes[h].length, LEVELS);
    for (const { edge, foot } of slopes[h]) {
      assert.equal(edge.length, foot.length);
      for (let i = 0; i < edge.length; i += 2) {
        const top = Math.hypot(edge[i] - hill.x, edge[i + 1] - hill.y), low = Math.hypot(foot[i] - hill.x, foot[i + 1] - hill.y);
        assert.ok(low >= top - 1e-9, `a slope runs outward (${hill.name})`);
      }
    }
  });
});
