// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import { average, BEST_KEYS, decoyCount, isNewBest, modeFor, rankFor, waitMs } from './reaction-logic';

test('the wait stays between 1.5 and 4.5 seconds', () => {
  assert.equal(waitMs(() => 0), 1500);
  assert.equal(waitMs(() => 0.999999), 4500);
  for (let i = 0; i < 200; i++) {
    const w = waitMs();
    assert.ok(w >= 1500 && w <= 4500, `${w}`);
  }
});

test('Tricky shows zero to two decoys', () => {
  assert.equal(decoyCount(() => 0.1), 0);
  assert.equal(decoyCount(() => 0.5), 1);
  assert.equal(decoyCount(() => 0.9), 2);
});

test('the average rounds to whole milliseconds and is 0 with no rounds', () => {
  assert.equal(average([]), 0);
  assert.equal(average([200, 201]), 201);
  assert.equal(average([250, 250, 250, 250, 250]), 250);
});

test('ranks run from Lightning to Warming up', () => {
  assert.equal(rankFor(180), 'Lightning');
  assert.equal(rankFor(220), 'Sharp');
  assert.equal(rankFor(280), 'Quick');
  assert.equal(rankFor(350), 'Steady');
  assert.equal(rankFor(520), 'Warming up');
  assert.equal(rankFor(0), '');
});

test('a lower time is a new best; no time never is', () => {
  assert.equal(isNewBest(240, 0), true);
  assert.equal(isNewBest(240, 260), true);
  assert.equal(isNewBest(260, 240), false);
  assert.equal(isNewBest(0, 0), false);
});

test('Classic keeps the old best key, and an unknown mode falls back to it', () => {
  assert.equal(BEST_KEYS.classic, 'radar_reaction_best');
  assert.equal(modeFor('nope'), 'classic');
  assert.equal(modeFor('tricky'), 'tricky');
});
