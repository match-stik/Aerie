// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import {
  FIELD_W,
  MAX_BALLS,
  MAX_SPEED,
  PADDLE_MAX_W,
  SHAPES,
  SHIELD_Y,
  WALL_TOP,
  applyPower,
  ballSpeed,
  bigChain,
  bounceAxis,
  breakPoints,
  buildLevel,
  comboMultiplier,
  hitBlock,
  keepMoving,
  levelBonus,
  levelCleared,
  levelPlan,
  paddleBounce,
  rollDrop,
  shieldCatches,
  type Ball,
} from './breach-logic';

const ball = (over: Partial<Ball> = {}): Ball => ({ x: 100, y: 300, dx: 2, dy: -3, r: 4, pierce: false, overclock: false, ...over });

test('every picture is a clean grid of known marks', () => {
  for (const shape of SHAPES) {
    const width = shape.rows[0].length;
    for (const row of shape.rows) {
      assert.strictEqual(row.length, width, `${shape.id}: "${row}" is not ${width} wide`);
      assert.match(row, /^[.1-4#]+$/, `${shape.id}: "${row}" has a mark the game doesn't know`);
    }
  }
});

test('the pictures come first, in order, then the plain wall, then round again', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5].map((n) => levelPlan(n).shape.id), ['flame', 'raven', 'willow', 'heart', 'wall']);
  assert.strictEqual(levelPlan(6).shape.id, 'flame');
  assert.strictEqual(levelPlan(6).round, 1);
  assert.strictEqual(levelPlan(1).round, 0);
});

test('the plain wall is the old four rows of six, toughest on top', () => {
  const wall = buildLevel(5);
  assert.strictEqual(wall.length, 24);
  assert.deepStrictEqual([0, 1, 2, 3].map((r) => wall.find((b) => b.row === r)!.hp), [4, 3, 2, 1]);
});

test('blocks sit inside the field, below the pause button, and never overlap', () => {
  for (let level = 1; level <= 10; level++) {
    const blocks = buildLevel(level);
    for (const b of blocks) {
      assert.ok(b.x >= 0 && b.x + b.w <= FIELD_W + 1e-9, `level ${level}: a block runs off the side`);
      assert.ok(b.y >= WALL_TOP, `level ${level}: a block is under the pause button`);
      assert.ok(b.y + b.h < SHIELD_Y - 200, `level ${level}: the wall comes down too far`);
    }
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i];
        const c = blocks[j];
        const overlap = a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
        assert.ok(!overlap, `level ${level}: two blocks overlap`);
      }
    }
  }
});

test('some pictures have blocks that never break, and some take several hits', () => {
  const flame = buildLevel(1);
  assert.ok(flame.some((b) => b.solid));
  assert.ok(flame.some((b) => b.maxHp >= 3));
  assert.ok(buildLevel(4).every((b) => !b.solid), 'the heart is all glass');
});

test('the second round is a hit tougher, never past four', () => {
  const first = buildLevel(1).filter((b) => !b.solid);
  const second = buildLevel(6).filter((b) => !b.solid);
  assert.strictEqual(first.length, second.length);
  first.forEach((b, i) => assert.strictEqual(second[i].hp, Math.min(4, b.hp + 1)));
  assert.ok(buildLevel(16).every((b) => b.hp <= 4));
});

test('a level is cleared when only the blocks that never break are left', () => {
  const blocks = buildLevel(1);
  assert.ok(!levelCleared(blocks));
  assert.ok(levelCleared(blocks.filter((b) => b.solid)));
  assert.ok(levelCleared([]));
});

test('a hit takes one off, an overclocked hit two, and a solid block shrugs', () => {
  const [b] = buildLevel(5);
  assert.strictEqual(b.hp, 4);
  assert.deepStrictEqual(hitBlock(b, false), { broken: false });
  assert.strictEqual(b.hp, 3);
  assert.deepStrictEqual(hitBlock(b, true), { broken: false });
  assert.strictEqual(b.hp, 1);
  assert.deepStrictEqual(hitBlock(b, false), { broken: true });
  const solid = buildLevel(1).find((x) => x.solid)!;
  assert.deepStrictEqual(hitBlock(solid, true), { broken: false });
  assert.strictEqual(solid.hp, solid.maxHp);
});

test('a ball bounces off the side it overlaps least', () => {
  const block = { x: 100, y: 100, w: 30, h: 14 };
  assert.strictEqual(bounceAxis({ x: 115, y: 97, r: 4 }, block), 'y'); // coming in from above
  assert.strictEqual(bounceAxis({ x: 97, y: 107, r: 4 }, block), 'x'); // from the left side
});

test('off the paddle the angle follows where it lands, and the speed holds', () => {
  const paddle = { x: 100, w: 80 };
  const middle = paddleBounce(140, paddle, 5);
  assert.ok(Math.abs(middle.dx) < 1e-9);
  assert.ok(middle.dy < 0);
  const left = paddleBounce(100, paddle, 5);
  const right = paddleBounce(180, paddle, 5);
  assert.ok(left.dx < 0 && right.dx > 0);
  for (const v of [middle, left, right]) assert.ok(Math.abs(Math.hypot(v.dx, v.dy) - 5) < 1e-9);
  // Never flatter than 60 degrees from straight up, even off the very end.
  const edge = paddleBounce(400, paddle, 5);
  assert.ok(-edge.dy >= 5 * Math.cos(Math.PI / 3) - 1e-9);
});

test('a ball skimming sideways is turned so it still climbs or falls', () => {
  const v = keepMoving(5, 0.1);
  assert.ok(Math.abs(v.dy) >= 0.35 * 5 - 1e-9);
  assert.ok(Math.abs(Math.hypot(v.dx, v.dy) - Math.hypot(5, 0.1)) < 1e-9);
  assert.deepStrictEqual(keepMoving(2, -3), { dx: 2, dy: -3 });
});

test('the shield catches a falling ball at its line, and only while it is up', () => {
  assert.ok(shieldCatches(true, { y: SHIELD_Y - 2, r: 4, dy: 3 }));
  assert.ok(!shieldCatches(false, { y: SHIELD_Y - 2, r: 4, dy: 3 }));
  assert.ok(!shieldCatches(true, { y: SHIELD_Y - 2, r: 4, dy: -3 }), 'not on the way up');
  assert.ok(!shieldCatches(true, { y: SHIELD_Y - 20, r: 4, dy: 3 }), 'not before it reaches the line');
});

test('the combo multiplies the points, and every fifth break is a big chain', () => {
  assert.deepStrictEqual([0, 1, 3, 4, 7, 8, 12, 40].map(comboMultiplier), [1, 1, 1, 2, 2, 3, 4, 4]);
  assert.strictEqual(breakPoints(3, 1, false), 30);
  assert.strictEqual(breakPoints(3, 1, true), 60);
  assert.strictEqual(breakPoints(2, 8, false), 60);
  assert.deepStrictEqual([4, 5, 6, 10, 15].map(bigChain), [false, true, false, true, true]);
});

test('levels speed up and stop at a pace that can still be played', () => {
  assert.strictEqual(ballSpeed(1), 3.8);
  assert.ok(ballSpeed(5) > ballSpeed(2));
  assert.strictEqual(ballSpeed(50), 7);
  assert.ok(levelBonus(3, true) > levelBonus(3, false));
});

test('one break in five drops a power-up, each kind as likely', () => {
  assert.strictEqual(rollDrop(0.5, 0.1), null);
  assert.strictEqual(rollDrop(0.1, 0), 'split');
  assert.strictEqual(rollDrop(0.1, 0.3), 'width');
  assert.strictEqual(rollDrop(0.1, 0.6), 'pierce');
  assert.strictEqual(rollDrop(0.1, 0.99), 'overclock');
  assert.strictEqual(rollDrop(0.1, 1), 'overclock');
});

test('a split mirrors every ball, up to six', () => {
  const balls = [ball()];
  const paddle = { x: 100, w: 80 };
  applyPower('split', balls, paddle);
  assert.strictEqual(balls.length, 2);
  assert.strictEqual(balls[1].dx, -balls[0].dx);
  for (let i = 0; i < 4; i++) applyPower('split', balls, paddle);
  assert.strictEqual(balls.length, MAX_BALLS);
});

test('a wider paddle grows from its middle, stays on the field, and stops at its widest', () => {
  const paddle = { x: 0, w: 80 };
  applyPower('width', [], paddle);
  assert.strictEqual(paddle.w, 110);
  assert.strictEqual(paddle.x, 0);
  for (let i = 0; i < 5; i++) applyPower('width', [], paddle);
  assert.strictEqual(paddle.w, PADDLE_MAX_W);
  const right = { x: FIELD_W - 80, w: 80 };
  applyPower('width', [], right);
  assert.strictEqual(right.x + right.w, FIELD_W);
});

test('overclock speeds the ball up along its line, never past the cap', () => {
  const balls = [ball({ dx: 3, dy: -4 })];
  applyPower('overclock', balls, { x: 0, w: 80 });
  assert.ok(balls[0].overclock);
  assert.ok(Math.abs(Math.hypot(balls[0].dx, balls[0].dy) - 6.5) < 1e-9);
  assert.ok(Math.abs(balls[0].dx / balls[0].dy - 3 / -4) < 1e-9);
  for (let i = 0; i < 5; i++) applyPower('overclock', balls, { x: 0, w: 80 });
  assert.ok(Math.hypot(balls[0].dx, balls[0].dy) <= MAX_SPEED + 1e-9);
  applyPower('pierce', balls, { x: 0, w: 80 });
  assert.ok(balls[0].pierce);
});
