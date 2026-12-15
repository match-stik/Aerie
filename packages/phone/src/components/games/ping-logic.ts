// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Ping's rules: the ball, the paddle, the pace, and the lit targets on the
// far wall. Kept apart from the canvas so they can be tested on their own.
//
// Each return is a point (times the multiplier). A lit tile on the far wall is
// worth a bonus, or raises the multiplier for the next few returns, so where
// the ball comes off the paddle matters, not only that it does.

/** The field, in its own units; the canvas scales it to fit. */
export const FIELD_W = 340;
export const FIELD_H = 510;

export const BALL_R = 6;
export const PADDLE_W = 80;
export const PADDLE_H = 10;
/** The top of the paddle. */
export const PADDLE_Y = 470;
/** How far a held arrow moves the paddle in one step. */
export const PADDLE_NUDGE = FIELD_W * 0.02;

/** Speed in field units per 60Hz step. */
export const SPEED_BASE = 4.4;
export const SPEED_STEP = 0.18;
export const SPEED_MAX = 11;
/** The steepest a return can leave the paddle, off its very edge. */
export const MAX_ANGLE = Math.PI / 3;

/** The far wall is split into this many tiles. */
export const SLOTS = 5;
/** How deep a lit tile reaches down from the far wall. */
export const TILE_H = 8;
export const TILE_GAP = 4;

export const BONUS_POINTS = 3;
export const MULT_MAX = 4;
/** Returns a raised multiplier lasts for. */
export const MULT_RETURNS = 6;
/** Returns before a second tile lights. */
export const SECOND_TILE_AT = 6;

export interface Ball { x: number; y: number; vx: number; vy: number }

export type TargetKind = 'bonus' | 'multi';
export interface Target { slot: number; kind: TargetKind }

export interface Rally {
  score: number;
  returns: number;
  /** What a return is worth right now. */
  mult: number;
  /** Returns left before the multiplier falls back to 1. */
  charge: number;
}

export type Bounce =
  | { kind: 'side'; x: number; y: number }
  | { kind: 'top'; x: number; y: number }
  | { kind: 'return'; x: number; y: number; hit: number }
  | { kind: 'miss' };

export function newRally(): Rally {
  return { score: 0, returns: 0, mult: 1, charge: 0 };
}

/** How fast the ball goes after this many returns. */
export function speedFor(returns: number): number {
  return Math.min(SPEED_MAX, SPEED_BASE + Math.max(0, returns) * SPEED_STEP);
}

/** The rally's pace for the score line: 1.0 at the serve. */
export function paceFor(returns: number): number {
  return Math.round((speedFor(returns) / SPEED_BASE) * 10) / 10;
}

/** A fresh serve from the middle, up and off to one side. */
export function serve(rand: () => number = Math.random): Ball {
  const side = rand() < 0.5 ? -1 : 1;
  const angle = side * (Math.PI / 12 + rand() * (Math.PI / 9));
  return { x: FIELD_W / 2, y: FIELD_H / 2, vx: Math.sin(angle) * SPEED_BASE, vy: -Math.cos(angle) * SPEED_BASE };
}

/** The paddle's centre, kept on the court. */
export function clampPaddle(x: number, w = PADDLE_W): number {
  return Math.max(w / 2, Math.min(FIELD_W - w / 2, x));
}

/**
 * Where on the paddle the ball met it, -1 at the left end to 1 at the right,
 * turned into the ball's new velocity: straight up off the middle, up to
 * MAX_ANGLE off an end.
 */
export function returnVelocity(hit: number, speed: number): { vx: number; vy: number } {
  const a = Math.max(-1, Math.min(1, hit)) * MAX_ANGLE;
  return { vx: Math.sin(a) * speed, vy: -Math.cos(a) * speed };
}

/**
 * Move the ball one step, bouncing it off the walls and the paddle. Moves in
 * small slices so a fast ball can't pass through the paddle between steps.
 * `nextSpeed` is the speed a return sends it off at. Changes `ball` in place.
 */
export function stepBall(ball: Ball, paddleX: number, nextSpeed: number, paddleW = PADDLE_W): Bounce[] {
  const out: Bounce[] = [];
  const slices = Math.max(1, Math.ceil(Math.max(Math.abs(ball.vx), Math.abs(ball.vy)) / (BALL_R * 0.75)));
  for (let i = 0; i < slices; i++) {
    const prevBottom = ball.y + BALL_R;
    ball.x += ball.vx / slices;
    ball.y += ball.vy / slices;

    if (ball.x - BALL_R < 0 && ball.vx < 0) {
      ball.x = BALL_R;
      ball.vx = -ball.vx;
      out.push({ kind: 'side', x: 0, y: ball.y });
    } else if (ball.x + BALL_R > FIELD_W && ball.vx > 0) {
      ball.x = FIELD_W - BALL_R;
      ball.vx = -ball.vx;
      out.push({ kind: 'side', x: FIELD_W, y: ball.y });
    }

    if (ball.y - BALL_R < 0 && ball.vy < 0) {
      ball.y = BALL_R;
      ball.vy = -ball.vy;
      out.push({ kind: 'top', x: ball.x, y: 0 });
    }

    // The paddle: only from above, on the way down, with a little give at the ends.
    const reach = paddleW / 2 + BALL_R * 0.6;
    if (
      ball.vy > 0 &&
      prevBottom <= PADDLE_Y + PADDLE_H * 0.5 &&
      ball.y + BALL_R >= PADDLE_Y &&
      Math.abs(ball.x - paddleX) <= reach
    ) {
      const hit = Math.max(-1, Math.min(1, (ball.x - paddleX) / (paddleW / 2)));
      const v = returnVelocity(hit, nextSpeed);
      ball.vx = v.vx;
      ball.vy = v.vy;
      ball.y = PADDLE_Y - BALL_R;
      out.push({ kind: 'return', x: ball.x, y: PADDLE_Y, hit });
      // The rest of this step's slices would run at the old speed; stop here.
      break;
    }

    if (ball.y - BALL_R > FIELD_H) {
      out.push({ kind: 'miss' });
      break;
    }
  }
  return out;
}

// --- Scoring ---------------------------------------------------------------

/** A return: worth the multiplier, and uses up one return of its charge. */
export function scoreReturn(r: Rally): { rally: Rally; points: number } {
  const points = r.mult;
  let { mult, charge } = r;
  if (mult > 1) {
    charge = Math.max(0, charge - 1);
    if (charge === 0) mult = 1;
  }
  return { rally: { score: r.score + points, returns: r.returns + 1, mult, charge }, points };
}

/** A lit tile hit: a bonus (times the multiplier), or one step up the multiplier with a fresh charge. */
export function scoreTarget(r: Rally, kind: TargetKind): { rally: Rally; points: number } {
  if (kind === 'bonus') {
    const points = BONUS_POINTS * r.mult;
    return { rally: { ...r, score: r.score + points }, points };
  }
  return { rally: { ...r, mult: Math.min(MULT_MAX, r.mult + 1), charge: MULT_RETURNS }, points: 0 };
}

// --- The far wall's tiles ---------------------------------------------------

/** A tile's left and right edges. */
export function slotSpan(slot: number): [number, number] {
  const w = FIELD_W / SLOTS;
  return [slot * w + TILE_GAP / 2, (slot + 1) * w - TILE_GAP / 2];
}

/** The lit tile a ball meeting the far wall at x lands on, if any. Half a ball's give either side. */
export function targetAt(targets: Target[], x: number): Target | null {
  for (const t of targets) {
    const [a, b] = slotSpan(t.slot);
    if (x >= a - BALL_R / 2 && x <= b + BALL_R / 2) return t;
  }
  return null;
}

/** How many tiles are lit at once: one at first, two once the rally gets going. */
export function litCount(returns: number): number {
  return returns >= SECOND_TILE_AT ? 2 : 1;
}

/**
 * Light tiles in free slots until there are as many as the rally calls for.
 * `avoid` is the slot just hit, so a new tile doesn't light where the last
 * one was. A multiplier tile only lights while the multiplier has room to
 * climb, and never two at once.
 */
export function relight(targets: Target[], returns: number, mult: number, rand: () => number = Math.random, avoid = -1): Target[] {
  const out = [...targets];
  const want = litCount(returns);
  while (out.length < want) {
    const taken = new Set(out.map((t) => t.slot));
    let free = Array.from({ length: SLOTS }, (_, i) => i).filter((i) => !taken.has(i) && i !== avoid);
    if (!free.length) free = Array.from({ length: SLOTS }, (_, i) => i).filter((i) => !taken.has(i));
    if (!free.length) break;
    const slot = free[Math.min(free.length - 1, Math.floor(rand() * free.length))];
    const multiOk = mult < MULT_MAX && !out.some((t) => t.kind === 'multi') && returns > 0;
    const kind: TargetKind = multiOk && rand() < 0.35 ? 'multi' : 'bonus';
    out.push({ slot, kind });
  }
  return out;
}

/** The words a tile shows under it. */
export function targetLabel(kind: TargetKind, mult: number): string {
  return kind === 'bonus' ? `+${BONUS_POINTS * mult}` : `×${Math.min(MULT_MAX, mult + 1)}`;
}
