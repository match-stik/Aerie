// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The rules of Signal Landing, apart from the canvas: the lander's physics,
// the ground and its pad, fuel and fuel cells, the touchdown check, the
// landing grades and the score. Each world brings its own physics (the Moon's
// light pull, the sea's drag and currents, the storm's gusts), so the numbers
// live here where the tests can reach them. Nothing in here touches the page.

/** The field, in its own units. The canvas is fitted to the screen around it. */
export const FIELD_W = 340;
export const FIELD_H = 453;

export const LANDER_W = 16;
export const LANDER_H = 16;
/** How far a side jet leans the lander, in radians. */
export const TILT = 0.3;

/** The ground lies between these two heights. */
export const GROUND_TOP = FIELD_H - 110;
export const GROUND_BOTTOM = FIELD_H - 20;

/** The pad starts sliding from this level on. */
export const SLIDE_FROM = 5;

/** Most fuel the tank holds, so cells can't stack up forever. */
export const FUEL_TANK = 300;
export const CELL_FUEL = 50;
export const CELL_POINTS = 25;
export const CELL_R = 7;

/** How long the win card holds before the next level, in 60Hz steps, so a pause holds it too. */
export const LANDED_HOLD_STEPS = 120;

export type WorldId = 'home' | 'moon' | 'seabed' | 'storm';

/** What pushes sideways: gusts of wind that blow the whole sky, or currents in bands by depth. */
export type Flow =
  | { kind: 'gusts'; speed: number; every: number }
  | { kind: 'currents'; speed: number; band: number };

export interface Physics {
  /** Pull down, added to the fall every step. */
  gravity: number;
  /** The main engine, up, every step it burns. */
  thrust: number;
  /** A side jet, every step it burns. */
  side: number;
  /** How hard the air or water holds the lander to its own motion, 0 for none. */
  drag: number;
  flow: Flow | null;
  /** The hardest fall onto the pad that still counts as a landing. */
  maxSafe: number;
  burnMain: number;
  burnSide: number;
}

// Home is the game as it always played. The others are tuned off it.
export const PHYSICS: Record<WorldId, Physics> = {
  home: { gravity: 0.025, thrust: 0.06, side: 0.03, drag: 0, flow: null, maxSafe: 1.5, burnMain: 0.2, burnSide: 0.1 },
  // A sixth of the pull is too floaty to play; less than half still drifts long and slow.
  moon: { gravity: 0.011, thrust: 0.032, side: 0.016, drag: 0, flow: null, maxSafe: 1.1, burnMain: 0.14, burnSide: 0.07 },
  // Water holds the lander back, so it sinks to a steady speed rather than
  // falling ever faster, and the currents carry it with them.
  seabed: {
    gravity: 0.02, thrust: 0.05, side: 0.03, drag: 0.012,
    flow: { kind: 'currents', speed: 0.7, band: 70 },
    maxSafe: 1.3, burnMain: 0.18, burnSide: 0.09,
  },
  storm: {
    gravity: 0.025, thrust: 0.062, side: 0.034, drag: 0.008,
    flow: { kind: 'gusts', speed: 1.6, every: 150 },
    maxSafe: 1.5, burnMain: 0.2, burnSide: 0.1,
  },
};

// --- The lander ---------------------------------------------------------------

export interface Lander { x: number; y: number; dx: number; dy: number; fuel: number; tilt: number }
export interface Controls { main: boolean; left: boolean; right: boolean }
export type Fired = Controls;

/** Less fuel every level, never under 100. */
export function fuelFor(level: number): number {
  return Math.max(100, 300 - level * 15);
}

export function startLander(level: number, rand: () => number = Math.random): Lander {
  return {
    x: FIELD_W / 2 + (rand() * 100 - 50),
    y: 50,
    dx: (rand() - 0.5) * 0.5,
    dy: 0,
    fuel: fuelFor(level),
    tilt: 0,
  };
}

/**
 * One 60Hz step of flight. `flow` is how fast the air or water is moving
 * sideways where the lander is; it only matters in a world with drag.
 * Returns the engines that actually fired (none once the tank is dry).
 */
export function stepLander(l: Lander, c: Controls, ph: Physics, flow = 0): Fired {
  const fired: Fired = { main: false, left: false, right: false };
  l.dy += ph.gravity;
  let targetTilt = 0;
  if (c.main && l.fuel > 0) {
    l.dy -= ph.thrust;
    l.fuel -= ph.burnMain;
    fired.main = true;
  }
  if (c.left && l.fuel > 0) {
    l.dx -= ph.side;
    l.fuel -= ph.burnSide;
    targetTilt = -TILT;
    fired.left = true;
  }
  if (c.right && l.fuel > 0) {
    l.dx += ph.side;
    l.fuel -= ph.burnSide;
    targetTilt = TILT;
    fired.right = true;
  }
  l.fuel = Math.max(0, l.fuel);
  if (ph.drag > 0) {
    // Drag pulls the lander toward the speed of the water or air around it.
    l.dx += (flow - l.dx) * ph.drag;
    l.dy -= l.dy * ph.drag;
  }
  l.tilt += (targetTilt - l.tilt) * 0.15;
  l.x += l.dx;
  l.y += l.dy;
  // The sides wrap; the top is a ceiling.
  if (l.x < 0) l.x = FIELD_W;
  if (l.x > FIELD_W) l.x = 0;
  if (l.y < 0) {
    l.y = 0;
    l.dy = 0;
  }
  return fired;
}

// --- Wind and water -------------------------------------------------------------

export interface FlowState {
  /** The gust blowing now, in field units per step; plus is to the right. */
  now: number;
  target: number;
  timer: number;
  /** Which way the weather leans this level. */
  lean: number;
  /** Slow drift of the current bands. */
  phase: number;
}

export function startFlow(rand: () => number = Math.random): FlowState {
  return { now: 0, target: 0, timer: 40, lean: rand() < 0.5 ? -1 : 1, phase: rand() * Math.PI * 2 };
}

/** Move the weather on one step: a new gust now and then, eased into, mostly the same way. */
export function stepFlow(s: FlowState, flow: Flow | null, rand: () => number = Math.random) {
  if (!flow) return;
  if (flow.kind === 'currents') {
    s.phase += 0.0025;
    return;
  }
  s.timer--;
  if (s.timer <= 0) {
    // One gust in five blows back the other way.
    const dir = rand() < 0.2 ? -s.lean : s.lean;
    s.target = dir * flow.speed * (0.25 + 0.75 * rand());
    s.timer = Math.round(flow.every * (0.6 + 0.8 * rand()));
  }
  s.now += (s.target - s.now) * 0.02;
}

/** How fast the air or water moves sideways at height y. */
export function flowAt(flow: Flow | null, s: FlowState, y: number): number {
  if (!flow) return 0;
  if (flow.kind === 'gusts') return s.now;
  // Bands of water, one way then the other as you go down.
  return flow.speed * Math.sin((y / flow.band) * Math.PI + s.phase);
}

// --- The ground and its pad ------------------------------------------------------

export interface Point { x: number; y: number }

export interface Pad {
  /** Where the pad rests (or the left end of its run, for a sliding pad). */
  x: number;
  y: number;
  width: number;
  /** The flat run a sliding pad moves along, or null for a pad that stays put. */
  track: { from: number; to: number } | null;
  /** How fast a sliding pad swings, in radians per step. */
  speed: number;
}

export interface PadNow { x: number; y: number; width: number; vx: number }

export interface Terrain { points: Point[]; pad: Pad }

export function padWidthFor(level: number): number {
  return Math.max(20, 60 - level * 5);
}

/** Ground across the field with one flat place for the pad, or from level 5 a flat run it slides along. */
export function makeTerrain(level: number, rand: () => number = Math.random): Terrain {
  const width = padWidthFor(level);
  const sliding = level >= SLIDE_FROM;
  const range = sliding ? Math.min(60, 24 + (level - SLIDE_FROM) * 6) : 0;
  const flatW = width + range * 2;
  const flatX = 20 + rand() * (FIELD_W - flatW - 40);
  const padY = FIELD_H - 45 - rand() * 55;
  const rough = () => GROUND_TOP + rand() * (GROUND_BOTTOM - GROUND_TOP);

  const points: Point[] = [{ x: 0, y: GROUND_TOP + 10 + rand() * 50 }];
  for (let x = 24 + rand() * 8; x < flatX - 8; x += 22 + rand() * 12) points.push({ x, y: rough() });
  points.push({ x: flatX, y: padY });
  points.push({ x: flatX + flatW, y: padY });
  for (let x = flatX + flatW + 22 + rand() * 8; x < FIELD_W - 8; x += 22 + rand() * 12) points.push({ x, y: rough() });
  points.push({ x: FIELD_W, y: GROUND_TOP + 10 + rand() * 50 });

  const pad: Pad = sliding
    ? { x: flatX, y: padY, width, track: { from: flatX, to: flatX + flatW }, speed: 0.009 + Math.min(0.009, (level - SLIDE_FROM) * 0.0012) }
    : { x: flatX, y: padY, width, track: null, speed: 0 };
  return { points, pad };
}

/** Where the pad is at step t. A sliding pad eases end to end along its run. */
export function padAt(pad: Pad, t: number): PadNow {
  if (!pad.track) return { x: pad.x, y: pad.y, width: pad.width, vx: 0 };
  const span = pad.track.to - pad.track.from - pad.width;
  const x = pad.track.from + span * (0.5 - 0.5 * Math.cos(t * pad.speed));
  const vx = span * 0.5 * Math.sin(t * pad.speed) * pad.speed;
  return { x, y: pad.y, width: pad.width, vx };
}

/** The ground's height under x. */
export function groundYAt(points: Point[], x: number): number {
  if (!points.length) return FIELD_H;
  if (x <= points[0].x) return points[0].y;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (x >= a.x && x <= b.x) {
      const t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
      return a.y + (b.y - a.y) * t;
    }
  }
  return points[points.length - 1].y;
}

function crosses(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (den === 0) return false;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / den;
  return t > 0 && t < 1 && u > 0 && u < 1;
}

/** Whether the lander's triangle crosses the ground line. */
export function hitsTerrain(l: Lander, points: Point[]): boolean {
  const top = l.y - LANDER_H / 2;
  const base = l.y + LANDER_H / 2;
  const left = l.x - LANDER_W / 2;
  const right = l.x + LANDER_W / 2;
  const sides: [number, number, number, number][] = [
    [l.x, top, right, base],
    [right, base, left, base],
    [left, base, l.x, top],
  ];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    for (const s of sides) if (crosses(s[0], s[1], s[2], s[3], a.x, a.y, b.x, b.y)) return true;
  }
  return false;
}

// --- Touchdown, grades and points ------------------------------------------------

export type Grade = 'Perfect' | 'Good' | 'Rough';

export const MULTIPLIER: Record<Grade, number> = { Perfect: 3, Good: 2, Rough: 1 };

export interface TouchdownView {
  /** Fall speed at touchdown. */
  dy: number;
  /** Sideways speed against the pad. */
  dx: number;
  tilt: number;
  /** 0 dead centre, 1 right at the edge. */
  offset: number;
}

/** Perfect, Good or Rough, from the fall, the drift, the lean and how centred. */
export function gradeLanding(t: TouchdownView, maxSafe: number): Grade {
  const dy = Math.abs(t.dy);
  const dx = Math.abs(t.dx);
  const tilt = Math.abs(t.tilt);
  if (dy <= maxSafe * 0.45 && dx <= 0.35 && tilt <= 0.1 && t.offset <= 0.3) return 'Perfect';
  if (dy <= maxSafe * 0.8 && dx <= 0.8 && tilt <= 0.2 && t.offset <= 0.65) return 'Good';
  return 'Rough';
}

/** How far off centre the lander sits on the pad, 0 to 1. */
export function padOffset(l: Lander, pad: PadNow): number {
  const room = Math.max(1, pad.width / 2 - LANDER_W / 2);
  return Math.min(1, Math.abs(l.x - (pad.x + pad.width / 2)) / room);
}

export type Touchdown =
  | { kind: 'flying' }
  | { kind: 'landed'; grade: Grade; offset: number }
  | { kind: 'crash'; why: 'hard' | 'ground' };

/** Landed, crashed or still flying, after a step. */
export function checkTouchdown(l: Lander, pad: PadNow, points: Point[], ph: Physics): Touchdown {
  const base = l.y + LANDER_H / 2;
  const onPadHeight = base >= pad.y - 2 && base <= pad.y + 5;
  const overPad = l.x - LANDER_W / 2 >= pad.x && l.x + LANDER_W / 2 <= pad.x + pad.width;
  if (onPadHeight && overPad) {
    if (l.dy > ph.maxSafe) return { kind: 'crash', why: 'hard' };
    const offset = padOffset(l, pad);
    return { kind: 'landed', grade: gradeLanding({ dy: l.dy, dx: l.dx - pad.vx, tilt: l.tilt, offset }, ph.maxSafe), offset };
  }
  if (hitsTerrain(l, points)) return { kind: 'crash', why: 'ground' };
  return { kind: 'flying' };
}

/** Points for a landing: the fuel saved and the level, times the grade. */
export function landingPoints(fuel: number, level: number, grade: Grade): number {
  return (Math.floor(Math.max(0, fuel)) + level * 10) * MULTIPLIER[grade];
}

// --- Fuel cells ---------------------------------------------------------------------

export interface Cell { x: number; y: number; taken: boolean }

/** One cell on the first level, up to three later, hung in the air between the start and the ground. */
export function makeCells(level: number, rand: () => number = Math.random): Cell[] {
  const n = level < 2 ? 1 : level < 4 ? 2 : 3;
  return Array.from({ length: n }, () => ({
    x: 24 + rand() * (FIELD_W - 48),
    y: 110 + rand() * (GROUND_TOP - 60 - 110),
    taken: false,
  }));
}

export function touchesCell(l: Lander, c: Cell): boolean {
  return !c.taken && Math.hypot(l.x - c.x, l.y - c.y) < CELL_R + LANDER_W / 2 + 1;
}

/** A cell's fuel, up to a full tank. */
export function refuel(fuel: number): number {
  return Math.min(FUEL_TANK, fuel + CELL_FUEL);
}
