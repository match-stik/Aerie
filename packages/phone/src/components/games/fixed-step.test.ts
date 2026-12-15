// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FRAME_MS, STEP_60HZ_MS, stepClock, stepsDue } from './fixed-step.js';

/** Feed a clock frames at a given rate for a stretch of time and count the steps. */
function run(hz: number, seconds: number): number {
  const clock = stepClock();
  const frame = 1000 / hz;
  let steps = 0;
  for (let t = 0; t <= seconds * 1000 + 1e-9; t += frame) steps += stepsDue(clock, t);
  return steps;
}

test('a second of play is sixty steps on a 60Hz screen and on a 120Hz one', () => {
  assert.equal(run(60, 1), 60);
  // The bug this exists for: 120 frames used to be 120 steps.
  assert.equal(run(120, 1), 60);
  assert.ok(Math.abs(run(144, 1) - 60) <= 1);
});

test('the first frame only starts the clock', () => {
  const clock = stepClock();
  assert.equal(stepsDue(clock, 5000), 0);
  assert.equal(stepsDue(clock, 5000 + STEP_60HZ_MS), 1);
});

test('time spent paused never counts toward a step', () => {
  const clock = stepClock();
  stepsDue(clock, 0);
  stepsDue(clock, 10);
  // Paused for ten seconds of frames.
  for (let t = 20; t < 10_000; t += 16) assert.equal(stepsDue(clock, t, true), 0);
  // Resuming counts at most the one frame since the last paused one, never
  // the ten seconds (which would be six hundred steps).
  assert.ok(stepsDue(clock, 10_000, false) <= 1);
  assert.equal(stepsDue(clock, 10_000 + STEP_60HZ_MS), 1);
});

test('a long gap catches up only a little, not the whole time away', () => {
  const clock = stepClock();
  stepsDue(clock, 0);
  const n = stepsDue(clock, 60_000);
  // 250ms is fifteen steps, a quarter of a second, against sixty seconds away.
  assert.equal(n, 15);
  assert.equal(MAX_FRAME_MS, 250);
});
