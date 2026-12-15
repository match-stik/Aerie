// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import {
  BALL_R,
  BONUS_POINTS,
  FIELD_W,
  MAX_ANGLE,
  MULT_MAX,
  MULT_RETURNS,
  PADDLE_W,
  PADDLE_Y,
  SECOND_TILE_AT,
  SLOTS,
  SPEED_BASE,
  SPEED_MAX,
  type Ball,
  clampPaddle,
  litCount,
  newRally,
  paceFor,
  relight,
  returnVelocity,
  scoreReturn,
  scoreTarget,
  serve,
  slotSpan,
  speedFor,
  stepBall,
  targetAt,
} from './ping-logic.js';
import { seededRandom } from './pulse-glide-logic.js';

test('the ball speeds up with each return and stops at a ceiling', () => {
  assert.strictEqual(speedFor(0), SPEED_BASE);
  assert.ok(speedFor(10) > speedFor(9));
  assert.strictEqual(speedFor(500), SPEED_MAX);
  assert.strictEqual(paceFor(0), 1);
  assert.ok(paceFor(20) > 1.5);
});

test('a serve leaves the middle going up, at the starting speed', () => {
  const rand = seededRandom(3);
  for (let i = 0; i < 20; i++) {
    const b = serve(rand);
    assert.ok(b.vy < 0);
    assert.ok(Math.abs(Math.hypot(b.vx, b.vy) - SPEED_BASE) < 1e-9);
  }
});

test('the paddle stays on the court', () => {
  assert.strictEqual(clampPaddle(-50), PADDLE_W / 2);
  assert.strictEqual(clampPaddle(FIELD_W + 50), FIELD_W - PADDLE_W / 2);
  assert.strictEqual(clampPaddle(170), 170);
});

test('the middle of the paddle sends it straight up, an end sends it off at the widest angle', () => {
  const mid = returnVelocity(0, 5);
  assert.ok(Math.abs(mid.vx) < 1e-9);
  assert.ok(Math.abs(mid.vy + 5) < 1e-9);
  const right = returnVelocity(1, 5);
  assert.ok(Math.abs(Math.atan2(right.vx, -right.vy) - MAX_ANGLE) < 1e-9);
  const left = returnVelocity(-3, 5);
  assert.ok(Math.abs(Math.atan2(left.vx, -left.vy) + MAX_ANGLE) < 1e-9);
});

test('a ball dropping on the paddle comes back up at the new speed, from where it hit', () => {
  const ball: Ball = { x: 190, y: PADDLE_Y - BALL_R - 2, vx: 0, vy: 4 };
  const out = stepBall(ball, 170, 6);
  const ret = out.find((e) => e.kind === 'return');
  assert.ok(ret && ret.kind === 'return');
  assert.ok(Math.abs(ret.hit - 0.5) < 0.05);
  assert.ok(ball.vy < 0 && ball.vx > 0);
  assert.ok(Math.abs(Math.hypot(ball.vx, ball.vy) - 6) < 1e-9);
});

test('a fast ball cannot pass through the paddle between steps', () => {
  const ball: Ball = { x: 170, y: PADDLE_Y - 20, vx: 0, vy: 30 };
  const out = stepBall(ball, 170, 6);
  assert.ok(out.some((e) => e.kind === 'return'));
  assert.ok(ball.y <= PADDLE_Y);
});

test('a ball that misses the paddle is lost once it leaves the court', () => {
  const ball: Ball = { x: 20, y: PADDLE_Y - 10, vx: 0, vy: 5 };
  let lost = false;
  for (let i = 0; i < 40 && !lost; i++) lost = stepBall(ball, 300, 6).some((e) => e.kind === 'miss');
  assert.ok(lost);
});

test('the side walls and the far wall bounce it back', () => {
  const side: Ball = { x: BALL_R + 1, y: 200, vx: -4, vy: -1 };
  assert.ok(stepBall(side, 170, 5).some((e) => e.kind === 'side'));
  assert.ok(side.vx > 0);
  const top: Ball = { x: 100, y: BALL_R + 1, vx: 1, vy: -4 };
  const out = stepBall(top, 170, 5);
  const hit = out.find((e) => e.kind === 'top');
  assert.ok(hit && hit.kind === 'top' && Math.abs(hit.x - top.x) < 2);
  assert.ok(top.vy > 0);
});

test('a return is worth the multiplier, and the multiplier runs out after its returns', () => {
  let r = newRally();
  ({ rally: r } = scoreReturn(r));
  assert.deepStrictEqual(r, { score: 1, returns: 1, mult: 1, charge: 0 });
  ({ rally: r } = scoreTarget(r, 'multi'));
  assert.strictEqual(r.mult, 2);
  assert.strictEqual(r.charge, MULT_RETURNS);
  for (let i = 0; i < MULT_RETURNS; i++) {
    const s = scoreReturn(r);
    assert.strictEqual(s.points, 2);
    r = s.rally;
  }
  assert.strictEqual(r.mult, 1);
  assert.strictEqual(r.score, 1 + 2 * MULT_RETURNS);
});

test('a bonus tile is worth its points times the multiplier; the multiplier stops at its cap', () => {
  let r = newRally();
  assert.strictEqual(scoreTarget(r, 'bonus').points, BONUS_POINTS);
  for (let i = 0; i < 10; i++) r = scoreTarget(r, 'multi').rally;
  assert.strictEqual(r.mult, MULT_MAX);
  assert.strictEqual(scoreTarget(r, 'bonus').points, BONUS_POINTS * MULT_MAX);
});

test('the far wall tiles split the width and a ball lands on the one under it', () => {
  const [a0] = slotSpan(0);
  const [, b4] = slotSpan(SLOTS - 1);
  assert.ok(a0 >= 0 && b4 <= FIELD_W);
  const targets = [{ slot: 2, kind: 'bonus' as const }];
  const [a, b] = slotSpan(2);
  assert.strictEqual(targetAt(targets, (a + b) / 2)?.slot, 2);
  assert.strictEqual(targetAt(targets, a - BALL_R), null);
  assert.strictEqual(targetAt(targets, 5), null);
});

test('one tile is lit at first, two once the rally gets going, never on the same slot twice', () => {
  const rand = seededRandom(11);
  assert.strictEqual(litCount(0), 1);
  assert.strictEqual(litCount(SECOND_TILE_AT), 2);
  const first = relight([], 0, 1, rand);
  assert.strictEqual(first.length, 1);
  assert.strictEqual(first[0].kind, 'bonus');
  for (let i = 0; i < 50; i++) {
    const lit = relight([], SECOND_TILE_AT + i, 1, rand, 3);
    assert.strictEqual(lit.length, 2);
    assert.notStrictEqual(lit[0].slot, lit[1].slot);
    assert.ok(lit.every((t) => t.slot !== 3));
    assert.ok(lit.filter((t) => t.kind === 'multi').length <= 1);
  }
});

test('no multiplier tile lights once the multiplier is at its cap', () => {
  const rand = seededRandom(5);
  for (let i = 0; i < 50; i++) {
    assert.ok(relight([], SECOND_TILE_AT, MULT_MAX, rand).every((t) => t.kind === 'bonus'));
  }
});
