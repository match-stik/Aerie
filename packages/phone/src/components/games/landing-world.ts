// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The worlds Signal Landing comes down in. Each one draws its sky, its ground,
// the pad and the lander, and brings its own physics (landing-logic.ts); the
// game itself only knows where things are.
//
//  - Home: the game as it always was, under a starfield.
//  - The Moon: light pull and long slow drifts, Earth hanging in a black sky.
//  - The Seabed: them deep again. The water drags, currents push in bands, the
//    pad sits on the sand and the engine breathes bubbles.
//  - The Storm: gusts push sideways; the wind sock on the pad shows which way.
//
// Everything is coloured from them live palette, so a world changes with them
// theme. The lander, the pad and the fuel cells are always pushed far enough
// from what's behind them to read, in a light theme or a dark one.

import { type Paint, contrastRatio, mixHex, clearOf } from './arcade-kit';
import { waterAt } from './deep-world';
import {
  FIELD_H,
  FIELD_W,
  LANDER_H,
  LANDER_W,
  type Fired,
  type Lander,
  type PadNow,
  PHYSICS,
  type Physics,
  type Point,
  type WorldId,
  groundYAt,
} from './landing-logic';

export type { WorldId };

export interface LandingTones {
  skyTop: string;
  skyLow: string;
  /** The ground's lit top and its dark depths. */
  ground: string;
  groundDeep: string;
  rim: string;
  pad: string;
  padLight: string;
  lander: string;
  trim: string;
  cell: string;
  exhaust: string[];
  crash: string[];
  dust: string[];
}

/** What a scene can see of the run each step. */
export interface SceneView {
  frames: number;
  /** The wind or current at height y, in field units per step. */
  flowAt(y: number): number;
  /** Reduced motion: no flashes. */
  calm: boolean;
}

export interface LandingScene {
  tones(p: Paint): LandingTones;
  step(view: SceneView): void;
  /** Sky and anything far off. */
  drawBackdrop(ctx: CanvasRenderingContext2D, p: Paint): void;
  drawGround(ctx: CanvasRenderingContext2D, p: Paint, points: Point[]): void;
  /** The pad where it is now, and the run it slides along if it slides. */
  drawPad(ctx: CanvasRenderingContext2D, p: Paint, pad: PadNow, run?: { from: number; to: number } | null): void;
  drawLander(ctx: CanvasRenderingContext2D, p: Paint, l: Lander, fired: Fired): void;
  /** Whether the engine throws flame or bubbles. */
  exhaust: 'flame' | 'bubbles';
  /** A sky flash to lay over everything (the storm's lightning), 0 for none. */
  flash(): number;
}

export interface LandingWorld {
  id: WorldId;
  name: string;
  /** Under the name on the picker chip. */
  detail: string;
  howTo: string;
  /** Where its best score is kept. */
  bestKey: string;
  physics: Physics;
  make(rand?: () => number): LandingScene;
}

// --- Standing apart -------------------------------------------------------------

/**
 * The wanted colour, leaned toward white or near-black only as far as it
 * takes to reach `ratio` against every colour behind it. If no lean gets
 * there, the one that comes closest.
 */
export function standApart(want: string, behind: string[], ratio: number): string {
  const worst = (c: string) => Math.min(...behind.map((b) => contrastRatio(c, b)));
  if (worst(want) >= ratio) return want;
  let best = want;
  let bestScore = worst(want);
  let bestT = Infinity;
  for (const toward of ['#ffffff', '#0b0b0f']) {
    for (let t = 0.1; t <= 1.0001; t += 0.1) {
      const c = mixHex(want, toward, t);
      const s = worst(c);
      if (s >= ratio) {
        if (bestScore < ratio || t < bestT) {
          best = c;
          bestScore = s;
          bestT = t;
        }
        break;
      }
      if (bestScore < ratio && s > bestScore) {
        best = c;
        bestScore = s;
      }
    }
  }
  return best;
}

/** Finish a world's tones: the things you steer by stand off the sky and the ground. */
function settle(base: Omit<LandingTones, 'pad' | 'lander' | 'trim' | 'cell'> & { pad: string; lander: string; trim: string; cell: string }): LandingTones {
  const sky = [base.skyTop, base.skyLow];
  return {
    ...base,
    lander: standApart(base.lander, sky, 3.5),
    trim: standApart(base.trim, [base.skyLow], 2),
    // The pad sits on the ground, so it is the ground it has to stand off.
    pad: standApart(base.pad, [base.ground], 3),
    cell: standApart(base.cell, sky, 3),
  };
}

/** A world's tones, worked out once per palette rather than on every draw. */
function memo(fn: (p: Paint) => LandingTones): (p: Paint) => LandingTones {
  let last: Paint | null = null;
  let out: LandingTones | null = null;
  return (p) => {
    if (p !== last || !out) {
      last = p;
      out = fn(p);
    }
    return out;
  };
}

// --- Shared drawing ---------------------------------------------------------------

function fillSky(ctx: CanvasRenderingContext2D, t: LandingTones) {
  const sky = ctx.createLinearGradient(0, 0, 0, FIELD_H);
  sky.addColorStop(0, t.skyTop);
  sky.addColorStop(1, t.skyLow);
  ctx.fillStyle = sky;
  ctx.fillRect(-20, -20, FIELD_W + 40, FIELD_H + 40);
}

function tracePath(ctx: CanvasRenderingContext2D, points: Point[]) {
  ctx.beginPath();
  ctx.moveTo(-20, FIELD_H + 20);
  ctx.lineTo(-20, points[0].y);
  for (const pt of points) ctx.lineTo(pt.x, pt.y);
  ctx.lineTo(FIELD_W + 20, points[points.length - 1].y);
  ctx.lineTo(FIELD_W + 20, FIELD_H + 20);
  ctx.closePath();
}

/** The ground, filled top to bottom from the palette, with a lit rim along the top. */
function fillGround(ctx: CanvasRenderingContext2D, t: LandingTones, points: Point[]) {
  const top = Math.min(...points.map((pt) => pt.y));
  const g = ctx.createLinearGradient(0, top, 0, FIELD_H);
  g.addColorStop(0, t.ground);
  g.addColorStop(1, t.groundDeep);
  tracePath(ctx, points);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = t.rim;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const pt of points) ctx.lineTo(pt.x, pt.y);
  ctx.stroke();
  ctx.restore();
}

/** A ridge far off behind the ground, so the land has some depth. */
function drawRidge(ctx: CanvasRenderingContext2D, colour: string, heights: number[], base: number) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(-10, FIELD_H);
  heights.forEach((h, i) => ctx.lineTo((i / (heights.length - 1)) * (FIELD_W + 20) - 10, base - h));
  ctx.lineTo(FIELD_W + 10, FIELD_H);
  ctx.closePath();
  ctx.fill();
}

/**
 * The pad: a deck with a lit edge, a notch in the middle to aim for, and a
 * light at each end that blinks. A sliding pad's run is marked under it.
 */
function drawPadDeck(ctx: CanvasRenderingContext2D, t: LandingTones, pad: PadNow, frames: number, run?: { from: number; to: number } | null) {
  if (run) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = t.pad;
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(run.from, pad.y + 1.5);
    ctx.lineTo(run.to, pad.y + 1.5);
    ctx.stroke();
    ctx.restore();
  }
  // A soft glow on the ground under the deck.
  const glow = ctx.createRadialGradient(pad.x + pad.width / 2, pad.y, 2, pad.x + pad.width / 2, pad.y, pad.width * 0.9);
  glow.addColorStop(0, t.padLight);
  glow.addColorStop(1, clearOf(t.padLight));
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = glow;
  ctx.fillRect(pad.x - pad.width, pad.y - pad.width, pad.width * 3, pad.width * 2);
  ctx.globalAlpha = 1;

  // A dark edge round the deck, so its top still reads where the sky behind is pale.
  ctx.fillStyle = t.groundDeep;
  ctx.fillRect(pad.x - 1, pad.y - 2, pad.width + 2, 7);
  ctx.fillStyle = t.pad;
  ctx.fillRect(pad.x, pad.y - 1, pad.width, 5);
  ctx.fillStyle = mixHex(t.pad, '#ffffff', 0.45);
  ctx.fillRect(pad.x, pad.y - 1, pad.width, 1);
  // The centre notch.
  ctx.fillStyle = t.groundDeep;
  ctx.fillRect(pad.x + pad.width / 2 - 1, pad.y + 1, 2, 3);
  // End lights, blinking in turn.
  const on = Math.floor(frames / 30) % 2;
  for (const [i, x] of [pad.x + 1.5, pad.x + pad.width - 1.5].entries()) {
    ctx.globalAlpha = i === on ? 1 : 0.35;
    ctx.fillStyle = t.padLight;
    ctx.beginPath();
    ctx.arc(x, pad.y - 3, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** The lander: a capsule with fins, a port and two landing legs; the main flame's hot core when burning. */
function drawCraft(ctx: CanvasRenderingContext2D, t: LandingTones, l: Lander, fired: Fired, flame: boolean) {
  const w = LANDER_W;
  const h = LANDER_H;
  ctx.save();
  ctx.translate(l.x, l.y);
  ctx.rotate(l.tilt);

  if (fired.main && flame) {
    const len = 10 + Math.random() * 5;
    const g = ctx.createLinearGradient(0, h / 2, 0, h / 2 + len);
    g.addColorStop(0, mixHex(t.exhaust[0], '#ffffff', 0.6));
    g.addColorStop(1, clearOf(t.exhaust[0]));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-3.5, h / 2);
    ctx.lineTo(3.5, h / 2);
    ctx.lineTo(0, h / 2 + len);
    ctx.closePath();
    ctx.fill();
  }

  // Legs.
  ctx.strokeStyle = t.trim;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-w / 4, h / 2 - 3);
  ctx.lineTo(-w / 2 - 1, h / 2);
  ctx.moveTo(w / 4, h / 2 - 3);
  ctx.lineTo(w / 2 + 1, h / 2);
  ctx.stroke();

  // Body.
  ctx.fillStyle = t.lander;
  ctx.beginPath();
  ctx.moveTo(0, -h / 2);
  ctx.lineTo(w / 3, -h / 4);
  ctx.lineTo(w / 3, h / 2 - 2);
  ctx.lineTo(-w / 3, h / 2 - 2);
  ctx.lineTo(-w / 3, -h / 4);
  ctx.closePath();
  ctx.fill();
  // A shaded side, so it reads as round.
  ctx.fillStyle = mixHex(t.lander, '#000000', 0.18);
  ctx.beginPath();
  ctx.moveTo(0, -h / 2);
  ctx.lineTo(w / 3, -h / 4);
  ctx.lineTo(w / 3, h / 2 - 2);
  ctx.lineTo(w / 8, h / 2 - 2);
  ctx.closePath();
  ctx.fill();

  // Fins.
  ctx.fillStyle = t.trim;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo((s * w) / 3, h / 8);
    ctx.lineTo((s * w) / 2, h / 2);
    ctx.lineTo((s * w) / 3, h / 2 - 2);
    ctx.closePath();
    ctx.fill();
  }
  // Nozzle.
  ctx.fillRect(-2.5, h / 2 - 2, 5, 2);

  // Port.
  ctx.fillStyle = t.trim;
  ctx.beginPath();
  ctx.arc(0, -1.5, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = mixHex(t.trim, '#ffffff', 0.55);
  ctx.beginPath();
  ctx.arc(-0.6, -2.1, 0.9, 0, Math.PI * 2);
  ctx.fill();

  // Side jets: a short puff off the opposite side.
  if (flame) {
    ctx.fillStyle = t.exhaust[1] ?? t.exhaust[0];
    if (fired.left) {
      ctx.beginPath();
      ctx.moveTo(w / 3, -1);
      ctx.lineTo(w / 3 + 5 + Math.random() * 2, 0);
      ctx.lineTo(w / 3, 1);
      ctx.fill();
    }
    if (fired.right) {
      ctx.beginPath();
      ctx.moveTo(-w / 3, -1);
      ctx.lineTo(-w / 3 - 5 - Math.random() * 2, 0);
      ctx.lineTo(-w / 3, 1);
      ctx.fill();
    }
  }
  ctx.restore();
}

interface Star { x: number; y: number; r: number; phase: number }

function makeStars(n: number, rand: () => number, maxY = FIELD_H * 0.7): Star[] {
  return Array.from({ length: n }, () => ({ x: rand() * FIELD_W, y: rand() * maxY, r: 0.4 + rand() * 1.1, phase: rand() * Math.PI * 2 }));
}

function drawStars(ctx: CanvasRenderingContext2D, stars: Star[], colour: string, frames: number, alpha: number, twinkle: boolean) {
  ctx.fillStyle = colour;
  for (const s of stars) {
    ctx.globalAlpha = alpha * (twinkle ? 0.55 + 0.45 * Math.sin(frames / 40 + s.phase) : 0.85);
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function ridgeHeights(n: number, rand: () => number, lo: number, hi: number) {
  return Array.from({ length: n }, () => lo + rand() * (hi - lo));
}

// --- Home -------------------------------------------------------------------

export function homeTones(p: Paint): LandingTones {
  const night = !p.light;
  const skyTop = night ? mixHex(p.page, '#000000', 0.3) : mixHex(p.page, p.primary, 0.15);
  const skyLow = night ? mixHex(p.surface, p.velvet, 0.45) : mixHex(p.page, p.secondary, 0.28);
  const ground = night ? mixHex(p.surface, p.primary, 0.4) : mixHex(mixHex(p.page, p.text, 0.45), p.primary, 0.2);
  return settle({
    skyTop,
    skyLow,
    ground,
    groundDeep: night ? mixHex(p.page, '#000000', 0.35) : mixHex(p.page, p.text, 0.7),
    rim: night ? mixHex(p.primary, '#ffffff', 0.3) : mixHex(p.primary, '#000000', 0.2),
    pad: night ? mixHex(p.spark, '#ffffff', 0.1) : mixHex(p.spark, '#000000', 0.1),
    padLight: p.glow,
    lander: p.text,
    trim: p.primary,
    cell: p.glow,
    exhaust: [p.spark, p.glow, mixHex(p.spark, '#ffffff', 0.5)],
    crash: [p.spark, p.primary, p.glow, p.text],
    dust: [mixHex(ground, '#ffffff', 0.3), ground, mixHex(ground, p.text, 0.3)],
  });
}

export function homeScene(rand: () => number = Math.random): LandingScene {
  const tones = memo(homeTones);
  const stars = makeStars(70, rand);
  const ridge = ridgeHeights(9, rand, 20, 70);
  let frames = 0;
  return {
    tones,
    exhaust: 'flame',
    flash: () => 0,
    step(v) {
      frames = v.frames;
    },
    drawBackdrop(ctx, p) {
      const t = tones(p);
      fillSky(ctx, t);
      drawStars(ctx, stars, p.light ? mixHex(p.primary, '#ffffff', 0.4) : mixHex(p.text, '#ffffff', 0.4), frames, p.light ? 0.35 : 0.9, true);
      // A low glow along the horizon.
      const h = ctx.createLinearGradient(0, FIELD_H * 0.55, 0, FIELD_H * 0.85);
      h.addColorStop(0, clearOf(p.glow));
      h.addColorStop(1, p.glow);
      ctx.globalAlpha = p.light ? 0.12 : 0.18;
      ctx.fillStyle = h;
      ctx.fillRect(0, FIELD_H * 0.55, FIELD_W, FIELD_H * 0.45);
      ctx.globalAlpha = 1;
      drawRidge(ctx, mixHex(t.skyLow, t.ground, 0.4), ridge, FIELD_H - 95);
    },
    drawGround(ctx, p, points) {
      fillGround(ctx, tones(p), points);
    },
    drawPad(ctx, p, pad, run) {
      drawPadDeck(ctx, tones(p), pad, frames, run);
    },
    drawLander(ctx, p, l, fired) {
      drawCraft(ctx, tones(p), l, fired, true);
    },
  };
}

// --- The Moon -------------------------------------------------------------------

export function moonTones(p: Paint): LandingTones {
  // The sky is black on the Moon whatever the theme; them palette tints it.
  const base = mixHex(p.page, p.velvet, 0.35);
  const skyTop = mixHex(base, '#000000', p.light ? 0.85 : 0.65);
  const skyLow = mixHex(base, '#05060c', p.light ? 0.72 : 0.45);
  // Grey dust in the shade of evening, dark enough for a bright pad to read on.
  const ground = mixHex(mixHex('#74747e', p.text, 0.1), p.primary, 0.08);
  return settle({
    skyTop,
    skyLow,
    ground,
    groundDeep: mixHex(ground, '#000000', 0.6),
    rim: mixHex(ground, '#ffffff', 0.4),
    pad: mixHex(p.spark, '#ffffff', 0.2),
    padLight: p.spark,
    lander: mixHex(p.text, '#ffffff', 0.5),
    trim: mixHex(p.primary, '#ffffff', 0.15),
    cell: p.glow,
    exhaust: [p.spark, mixHex(p.glow, '#ffffff', 0.3), '#ffffff'],
    crash: [p.spark, '#ffffff', p.primary, ground],
    dust: [mixHex(ground, '#ffffff', 0.25), ground, mixHex(ground, '#000000', 0.2)],
  });
}

interface Crater { at: number; depth: number; r: number }

export function moonScene(rand: () => number = Math.random): LandingScene {
  const tones = memo(moonTones);
  const stars = makeStars(110, rand, FIELD_H * 0.8);
  const ridge = ridgeHeights(7, rand, 25, 85);
  const craters: Crater[] = Array.from({ length: 9 }, () => ({ at: rand(), depth: 10 + rand() * 50, r: 3 + rand() * 9 }));
  const earth = { x: FIELD_W * 0.72, y: 88, r: 24 };
  // A few continents, as angles and sizes round the globe.
  const lands = Array.from({ length: 5 }, () => ({ a: rand() * Math.PI * 2, d: rand() * 0.7, r: 0.25 + rand() * 0.3 }));
  let frames = 0;
  return {
    tones,
    exhaust: 'flame',
    flash: () => 0,
    step(v) {
      frames = v.frames;
    },
    drawBackdrop(ctx, p) {
      const t = tones(p);
      fillSky(ctx, t);
      // No air, so the stars hold still.
      drawStars(ctx, stars, '#ffffff', frames, 0.85, false);

      // Earth: blue sea, green land, the night side dark.
      ctx.save();
      const halo = ctx.createRadialGradient(earth.x, earth.y, earth.r, earth.x, earth.y, earth.r * 1.6);
      const air = mixHex('#7fb4ff', p.glow, 0.25);
      halo.addColorStop(0, air);
      halo.addColorStop(1, clearOf(air));
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = halo;
      ctx.fillRect(earth.x - earth.r * 2, earth.y - earth.r * 2, earth.r * 4, earth.r * 4);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(earth.x, earth.y, earth.r, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = mixHex('#2f6fd0', p.secondary, 0.18);
      ctx.fillRect(earth.x - earth.r, earth.y - earth.r, earth.r * 2, earth.r * 2);
      ctx.fillStyle = mixHex('#4fa36a', p.glow, 0.12);
      for (const land of lands) {
        ctx.beginPath();
        ctx.ellipse(
          earth.x + Math.cos(land.a) * land.d * earth.r,
          earth.y + Math.sin(land.a) * land.d * earth.r,
          land.r * earth.r, land.r * earth.r * 0.7, land.a, 0, Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(earth.x - 4, earth.y + 2, earth.r * 0.6, 3.6, 4.6);
      ctx.stroke();
      // The night side.
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = '#02030a';
      ctx.beginPath();
      ctx.arc(earth.x + earth.r * 0.55, earth.y + earth.r * 0.2, earth.r * 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      drawRidge(ctx, mixHex(t.skyLow, t.ground, 0.32), ridge, FIELD_H - 100);
    },
    drawGround(ctx, p, points) {
      const t = tones(p);
      fillGround(ctx, t, points);
      // Craters, sat into the ground.
      ctx.save();
      tracePath(ctx, points);
      ctx.clip();
      for (const c of craters) {
        const x = c.at * FIELD_W;
        const y = groundYAt(points, x) + c.depth;
        ctx.fillStyle = mixHex(t.ground, '#000000', 0.3);
        ctx.beginPath();
        ctx.ellipse(x, y, c.r, c.r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = mixHex(t.ground, '#ffffff', 0.2);
        ctx.beginPath();
        ctx.ellipse(x, y + c.r * 0.18, c.r, c.r * 0.3, 0, 0, Math.PI);
        ctx.fill();
      }
      ctx.restore();
    },
    drawPad(ctx, p, pad, run) {
      drawPadDeck(ctx, tones(p), pad, frames, run);
    },
    drawLander(ctx, p, l, fired) {
      drawCraft(ctx, tones(p), l, fired, true);
    },
  };
}

// --- The Seabed --------------------------------------------------------------------

const SAND = '#d8c08c';
const KELP = '#2f8f6a';

export function seabedTones(p: Paint): LandingTones {
  const water = waterAt(p, 0.9);
  const ground = p.light ? mixHex(SAND, p.spark, 0.12) : mixHex(mixHex(SAND, p.spark, 0.15), p.page, 0.42);
  return settle({
    skyTop: water.top,
    skyLow: water.bottom,
    ground,
    groundDeep: mixHex(ground, water.bottom, 0.65),
    rim: mixHex(ground, '#ffffff', 0.3),
    pad: p.light ? mixHex(p.primary, '#000000', 0.2) : mixHex(p.spark, '#ffffff', 0.15),
    padLight: p.glow,
    lander: p.light ? mixHex(p.text, '#000000', 0.1) : mixHex(p.text, '#ffffff', 0.2),
    trim: p.spark,
    cell: mixHex(p.glow, '#ffffff', 0.2),
    exhaust: [mixHex(water.top, '#ffffff', 0.7), mixHex(p.glow, '#ffffff', 0.5)],
    crash: [mixHex(water.top, '#ffffff', 0.7), p.spark, p.glow, ground],
    dust: [ground, mixHex(ground, '#ffffff', 0.3), mixHex(ground, water.bottom, 0.3)],
  });
}

interface Mote { x: number; y: number; r: number }
interface Weed { at: number; h: number; phase: number }
interface Bubble { x: number; y: number; r: number; vy: number }

export function seabedScene(rand: () => number = Math.random): LandingScene {
  const tones = memo(seabedTones);
  const motes: Mote[] = Array.from({ length: 40 }, () => ({ x: rand() * FIELD_W, y: rand() * FIELD_H, r: 0.5 + rand() * 1.1 }));
  const weeds: Weed[] = Array.from({ length: 11 }, () => ({ at: rand(), h: 14 + rand() * 26, phase: rand() * Math.PI * 2 }));
  let bubbles: Bubble[] = [];
  let frames = 0;
  return {
    tones,
    exhaust: 'bubbles',
    flash: () => 0,
    step(v) {
      frames = v.frames;
      // Bits in the water ride the currents, so you can see them before you feel them.
      for (const m of motes) {
        m.x += v.flowAt(m.y) * 0.9;
        m.y += 0.06;
        if (m.x < -4) m.x = FIELD_W + 4;
        if (m.x > FIELD_W + 4) m.x = -4;
        if (m.y > FIELD_H) m.y = 0;
      }
      if (frames % 40 === 0) {
        const w = weeds[Math.floor(rand() * weeds.length)];
        bubbles.push({ x: w.at * FIELD_W, y: FIELD_H - 30, r: 1 + rand() * 1.5, vy: 0.3 + rand() * 0.3 });
      }
      for (const b of bubbles) {
        b.y -= b.vy;
        b.x += v.flowAt(b.y) * 0.5 + Math.sin(frames / 15 + b.r) * 0.15;
      }
      bubbles = bubbles.filter((b) => b.y > -6);
    },
    drawBackdrop(ctx, p) {
      const t = tones(p);
      fillSky(ctx, t);
      // Light coming down from the surface, swaying a little.
      ctx.save();
      ctx.globalAlpha = p.light ? 0.14 : 0.09;
      ctx.fillStyle = mixHex(t.skyTop, '#ffffff', 0.6);
      for (let i = 0; i < 4; i++) {
        const x = 30 + i * 85 + Math.sin(frames / 120 + i) * 12;
        ctx.beginPath();
        ctx.moveTo(x, -10);
        ctx.lineTo(x + 26, -10);
        ctx.lineTo(x + 80, FIELD_H * 0.75);
        ctx.lineTo(x + 40, FIELD_H * 0.75);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = mixHex(t.skyTop, '#ffffff', 0.5);
      for (const m of motes) {
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    drawGround(ctx, p, points) {
      const t = tones(p);
      // Kelp first, so the sand sits over its roots.
      const kelp = p.light ? mixHex(KELP, p.secondary, 0.2) : mixHex(mixHex(KELP, p.secondary, 0.25), p.page, 0.3);
      ctx.strokeStyle = kelp;
      ctx.lineCap = 'round';
      for (const w of weeds) {
        const x = w.at * FIELD_W;
        const y = groundYAt(points, x) + 4;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        const sway = Math.sin(frames / 50 + w.phase) * 5;
        ctx.quadraticCurveTo(x + sway, y - w.h * 0.6, x + sway * 1.6, y - w.h);
        ctx.stroke();
      }
      fillGround(ctx, t, points);
      // Ripples in the sand.
      ctx.save();
      tracePath(ctx, points);
      ctx.clip();
      ctx.strokeStyle = mixHex(t.ground, t.groundDeep, 0.5);
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1;
      for (let i = 0; i < 14; i++) {
        const x = (i / 14) * FIELD_W + 8;
        const y = groundYAt(points, x) + 10 + (i % 3) * 9;
        ctx.beginPath();
        ctx.moveTo(x - 8, y);
        ctx.quadraticCurveTo(x, y - 2.5, x + 8, y);
        ctx.stroke();
      }
      ctx.restore();
      // Bubbles from the kelp, in front of the ground.
      ctx.strokeStyle = mixHex(t.skyTop, '#ffffff', 0.6);
      ctx.lineWidth = 0.8;
      for (const b of bubbles) {
        ctx.globalAlpha = 0.6;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
    drawPad(ctx, p, pad, run) {
      drawPadDeck(ctx, tones(p), pad, frames, run);
    },
    drawLander(ctx, p, l, fired) {
      drawCraft(ctx, tones(p), l, fired, false);
    },
  };
}

// --- The Storm --------------------------------------------------------------------

export function stormTones(p: Paint): LandingTones {
  const cloud = p.light ? mixHex(p.page, '#5a6474', 0.55) : mixHex(p.page, '#1c2230', 0.55);
  const skyTop = p.light ? mixHex(cloud, p.secondary, 0.1) : mixHex(cloud, '#000000', 0.3);
  const skyLow = p.light ? mixHex(cloud, '#ffffff', 0.25) : mixHex(cloud, p.velvet, 0.35);
  // Wet stone in them colours rather than green grass: them text and page mixed to a slate by day,
  // them surface sunk toward black at night, each with a little of them velvet.
  const ground = p.light
    ? mixHex(mixHex(p.page, p.text, 0.58), p.velvet, 0.18)
    : mixHex(mixHex(p.surface, '#000000', 0.25), p.velvet, 0.3);
  return settle({
    skyTop,
    skyLow,
    ground,
    groundDeep: mixHex(ground, '#000000', 0.5),
    rim: mixHex(ground, '#ffffff', 0.25),
    pad: mixHex(p.spark, '#ffffff', p.light ? 0.2 : 0.15),
    padLight: p.spark,
    lander: p.text,
    trim: p.primary,
    cell: p.glow,
    exhaust: [p.spark, p.glow, mixHex(p.spark, '#ffffff', 0.5)],
    crash: [p.spark, p.primary, p.glow, '#ffffff'],
    dust: [mixHex(ground, '#ffffff', 0.25), ground, mixHex(skyLow, '#ffffff', 0.3)],
  });
}

interface Drop { x: number; y: number; len: number }
interface Puff { x: number; y: number; r: number; lobes: { dx: number; dy: number; r: number }[] }

/** A cloud's shape: a flat-bellied heap of lobes, bigger in the middle. */
function cloudLobes(r: number, rand: () => number): { dx: number; dy: number; r: number }[] {
  const n = 5 + Math.floor(rand() * 3);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * 2 - 1; // -1 .. 1 across the cloud
    const size = r * (0.42 + 0.38 * (1 - Math.abs(t)) + rand() * 0.12);
    return { dx: t * r * 1.05, dy: -size * 0.55 - (1 - Math.abs(t)) * r * 0.12, r: size };
  });
}

export function stormScene(rand: () => number = Math.random): LandingScene {
  const tones = memo(stormTones);
  const drops: Drop[] = Array.from({ length: 70 }, () => ({ x: rand() * FIELD_W, y: rand() * FIELD_H, len: 6 + rand() * 6 }));
  // Two layers of cloud, drifting with the wind at different speeds.
  const clouds: Puff[][] = [0, 1].map((layer) =>
    Array.from({ length: 6 }, (_, i) => {
      const r = 30 + rand() * 22;
      return { x: (i / 6) * (FIELD_W + 160) - 80, y: 46 + layer * 44 + rand() * 26, r, lobes: cloudLobes(r, rand) };
    }),
  );
  let wind = 0;
  let frames = 0;
  let flash = 0;
  let bolt: { x: number; y: number }[] = [];
  let boltLife = 0;
  let nextBolt = 300 + Math.floor(rand() * 300);
  return {
    tones,
    exhaust: 'flame',
    flash: () => flash,
    step(v) {
      frames = v.frames;
      wind = v.flowAt(FIELD_H / 2);
      for (const d of drops) {
        d.x += wind * 3;
        d.y += 7;
        if (d.y > FIELD_H) {
          d.y = -d.len;
          d.x = rand() * (FIELD_W + 80) - 40;
        }
        if (d.x < -40) d.x += FIELD_W + 80;
        if (d.x > FIELD_W + 40) d.x -= FIELD_W + 80;
      }
      // The clouds drift one way only, slowly, the near layer a little faster;
      // the gusts move the rain and the craft, not the clouds back and forth
      //.
      clouds.forEach((layer, i) => {
        for (const c of layer) {
          c.x += 0.08 + i * 0.06;
          if (c.x > FIELD_W + 100) c.x -= FIELD_W + 200;
        }
      });
      flash *= 0.86;
      if (boltLife > 0) boltLife--;
      if (--nextBolt <= 0) {
        nextBolt = 360 + Math.floor(rand() * 420);
        boltLife = 10;
        if (!v.calm) flash = 0.3;
        let x = 30 + rand() * (FIELD_W - 60);
        bolt = [{ x, y: 40 }];
        for (let y = 40; y < FIELD_H * 0.55; y += 14 + rand() * 10) {
          x += (rand() - 0.5) * 22;
          bolt.push({ x, y });
        }
      }
    },
    drawBackdrop(ctx, p) {
      const t = tones(p);
      fillSky(ctx, t);
      if (boltLife > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, boltLife / 6);
        ctx.strokeStyle = mixHex(p.glow, '#ffffff', 0.6);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        bolt.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
        ctx.stroke();
        ctx.restore();
      }
      clouds.forEach((layer, i) => {
        // The far layer paler and the near one heavier; each cloud lit on top
        // and dark in the belly, with a flat base where it sits on the air.
        const body = i === 0 ? mixHex(t.skyTop, '#000000', p.light ? 0.18 : 0.3) : mixHex(t.skyTop, t.skyLow, 0.45);
        const top = mixHex(body, '#ffffff', p.light ? 0.35 : 0.16);
        const belly = mixHex(body, '#000000', p.light ? 0.2 : 0.35);
        ctx.globalAlpha = i === 0 ? 0.92 : 0.8;
        for (const c of layer) {
          const hi = c.y - c.r * 1.3;
          const fill = ctx.createLinearGradient(0, hi, 0, c.y + 2);
          fill.addColorStop(0, top);
          fill.addColorStop(0.55, body);
          fill.addColorStop(1, belly);
          ctx.fillStyle = fill;
          ctx.save();
          ctx.beginPath();
          ctx.rect(c.x - c.r * 2.2, hi - 10, c.r * 4.4, c.y - hi + 10);
          ctx.clip();
          ctx.beginPath();
          for (const l of c.lobes) {
            ctx.moveTo(c.x + l.dx + l.r, c.y + l.dy);
            ctx.arc(c.x + l.dx, c.y + l.dy, l.r, 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.restore();
          // The flat underside.
          ctx.fillStyle = belly;
          ctx.beginPath();
          ctx.ellipse(c.x, c.y, c.r * 1.25, c.r * 0.16, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      ctx.globalAlpha = 1;
      // Rain, leaning with the wind.
      ctx.strokeStyle = mixHex(t.skyLow, '#ffffff', p.light ? 0.2 : 0.5);
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const d of drops) {
        const k = d.len / 7;
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - wind * 3 * k, d.y - d.len);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    },
    drawGround(ctx, p, points) {
      const t = tones(p);
      fillGround(ctx, t, points);
      // Rain splashing on the wet stone, a little crown here and there,
      // leaning with the wind, instead of grass.
      ctx.strokeStyle = t.rim;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      for (let x = 7; x < FIELD_W; x += 13) {
        const phase = (frames / 9 + x * 0.37) % 6;
        if (phase > 2.2) continue;
        const y = groundYAt(points, x);
        const h = 1.5 + phase * 1.2;
        const lean = wind * 1.5;
        ctx.moveTo(x, y); ctx.lineTo(x - 2 + lean, y - h);
        ctx.moveTo(x, y); ctx.lineTo(x + 2 + lean, y - h);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    },
    drawPad(ctx, p, pad, run) {
      const t = tones(p);
      drawPadDeck(ctx, t, pad, frames, run);
      drawWindSock(ctx, t, pad.x + pad.width + 4, pad.y, wind, frames);
    },
    drawLander(ctx, p, l, fired) {
      drawCraft(ctx, tones(p), l, fired, true);
    },
  };
}

/** How far a wind sock stands out, 0 limp to 1 straight out, for a wind of the given speed. */
export function sockLift(wind: number, full = PHYSICS.storm.flow?.speed ?? 1.6): number {
  return Math.min(1, Math.abs(wind) / full);
}

/** A pole at the pad's end with a striped sock that streams out with the wind. */
function drawWindSock(ctx: CanvasRenderingContext2D, t: LandingTones, x: number, ground: number, wind: number, frames: number) {
  const top = ground - 20;
  ctx.strokeStyle = t.pad;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x, ground);
  ctx.lineTo(x, top);
  ctx.stroke();

  const lift = sockLift(wind);
  const dir = wind < 0 ? -1 : 1;
  // Limp it hangs down the pole; full it streams level.
  const angle = (1 - lift) * (Math.PI / 2 - 0.15) + Math.sin(frames / 6) * 0.06 * lift;
  const len = 14;
  const segs = 4;
  ctx.save();
  ctx.translate(x, top + 1);
  ctx.scale(dir, 1);
  ctx.rotate(angle);
  for (let i = 0; i < segs; i++) {
    const x0 = (i / segs) * len;
    const x1 = ((i + 1) / segs) * len;
    const h0 = 3.2 - i * 0.55;
    const h1 = 3.2 - (i + 1) * 0.55;
    ctx.fillStyle = i % 2 ? '#ffffff' : t.padLight;
    ctx.beginPath();
    ctx.moveTo(x0, -h0);
    ctx.lineTo(x1, -h1);
    ctx.lineTo(x1, h1);
    ctx.lineTo(x0, h0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// --- The list ------------------------------------------------------------------------

export const LANDING_WORLDS: LandingWorld[] = [
  {
    id: 'home',
    name: 'Home',
    detail: 'The original',
    howTo: 'Thrust down onto the pad before the fuel runs out. Land slow, straight and centred for a Perfect.',
    // The key the game always kept them best under, so it carries over.
    bestKey: 'signal_landing_best',
    physics: PHYSICS.home,
    make: homeScene,
  },
  {
    id: 'moon',
    name: 'The Moon',
    detail: 'Light gravity',
    howTo: 'Light pull and long slow drifts. Brake early; a little thrust goes a long way.',
    bestKey: 'signal_landing_best_moon',
    physics: PHYSICS.moon,
    make: moonScene,
  },
  {
    id: 'seabed',
    name: 'The Seabed',
    detail: 'Drag and currents',
    howTo: 'The water slows your fall, and the currents carry you. Watch the drift and set down on the sand.',
    bestKey: 'signal_landing_best_seabed',
    physics: PHYSICS.seabed,
    make: seabedScene,
  },
  {
    id: 'storm',
    name: 'The Storm',
    detail: 'Wind gusts',
    howTo: 'Gusts push you sideways. Read the wind sock on the pad and lean into it.',
    bestKey: 'signal_landing_best_storm',
    physics: PHYSICS.storm,
    make: stormScene,
  },
];

export const WORLD_KEY = 'signal_landing_world';

/** A saved pick, or Home if there isn't one or it isn't a world any more. */
export function landingWorldFor(saved: string | null | undefined): LandingWorld {
  return LANDING_WORLDS.find((w) => w.id === saved) ?? LANDING_WORLDS[0];
}
