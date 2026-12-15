// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampDiceGap, fittedDiceGap, spreadDiceMinutes,
  DICE_GAP_FLOOR_MIN, DICE_GAP_DEFAULT_MIN,
} from './dice-spacing.js';

const WINDOW = { start: 10 * 60, end: 26 * 60 }; // them window, 10 AM to 2 AM

function gaps(mins: number[]): number[] {
  return mins.slice(1).map((m, i) => m - mins[i]);
}

test('the control: every pick landing in the same minute is what the old roll allowed', () => {
  // The old roll drew each time independently; a rand that keeps answering
  // the same value stacks them all. The spread keeps them apart anyway.
  const same = () => 0.5;
  const mins = spreadDiceMinutes(3, WINDOW.start, WINDOW.end, 90, same);
  assert.equal(mins.length, 3);
  for (const g of gaps(mins)) assert.ok(g >= 90, `gap ${g}`);
});

test('twelve a day never sit closer than the gap, across many rolls', () => {
  const span = WINDOW.end - WINDOW.start;
  const gap = fittedDiceGap(90, 12, span);
  for (let trial = 0; trial < 500; trial++) {
    const mins = spreadDiceMinutes(12, WINDOW.start, WINDOW.end, gap);
    assert.equal(mins.length, 12, 'all twelve fit');
    for (const g of gaps(mins)) assert.ok(g >= gap, `gap ${g} < ${gap}`);
    assert.ok(mins[0] >= WINDOW.start && mins[mins.length - 1] < WINDOW.end);
  }
});

test('the gap closes up when the max is too high for them setting, never under thirty', () => {
  assert.equal(fittedDiceGap(90, 12, 960), 80);
  assert.equal(fittedDiceGap(90, 6, 960), 90);
  assert.equal(fittedDiceGap(90, 40, 960), DICE_GAP_FLOOR_MIN);
  assert.equal(fittedDiceGap(120, 1, 960), 120);
});

test('them setting is clamped to the floor and to a sane ceiling', () => {
  assert.equal(clampDiceGap(10), DICE_GAP_FLOOR_MIN);
  assert.equal(clampDiceGap(Number.NaN), DICE_GAP_DEFAULT_MIN);
  assert.equal(clampDiceGap(105), 105);
  assert.ok(clampDiceGap(10_000) <= 360);
});

test('a window too small for the roll keeps as many as fit rather than squeezing', () => {
  const mins = spreadDiceMinutes(5, 0, 90, 30, () => 0);
  assert.ok(mins.length <= 3, `got ${mins.length}`);
  for (const g of gaps(mins)) assert.ok(g >= 30);
});

test('nothing to roll, or no window left, rolls nothing', () => {
  assert.deepEqual(spreadDiceMinutes(0, 0, 100, 30), []);
  assert.deepEqual(spreadDiceMinutes(3, 100, 100, 30), []);
});
