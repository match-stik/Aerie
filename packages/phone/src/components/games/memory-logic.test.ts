// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import { dealBoard, isNewBest, pairsIn, shuffle, sizeFor, SIZES } from './memory-logic';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test('every size has an even number of cells', () => {
  for (const s of SIZES) assert.equal((s.cols * s.rows) % 2, 0, s.id);
});

test('a board holds each face exactly twice', () => {
  for (const s of SIZES) {
    const board = dealBoard(18, pairsIn(s), seeded(7));
    assert.equal(board.length, s.cols * s.rows);
    const counts = new Map<number, number>();
    for (const f of board) counts.set(f, (counts.get(f) ?? 0) + 1);
    assert.equal(counts.size, pairsIn(s));
    for (const n of counts.values()) assert.equal(n, 2);
  }
});

test('the shuffle is fair: each item lands in each place about equally', () => {
  const rand = seeded(42);
  const hits = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const runs = 8000;
  for (let r = 0; r < runs; r++) {
    shuffle([0, 1, 2, 3], rand).forEach((v, place) => { hits[v][place]++; });
  }
  for (const row of hits) for (const n of row) assert.ok(Math.abs(n / runs - 0.25) < 0.03, `${n}`);
});

test('the shuffle leaves its input alone', () => {
  const a = [1, 2, 3];
  shuffle(a, seeded(1));
  assert.deepEqual(a, [1, 2, 3]);
});

test('fewer moves is a new best; no moves never is', () => {
  assert.equal(isNewBest(12, 0), true);
  assert.equal(isNewBest(12, 14), true);
  assert.equal(isNewBest(14, 12), false);
  assert.equal(isNewBest(0, 0), false);
});

test('an unknown size falls back to the small board', () => {
  assert.equal(sizeFor('huge').id, 'small');
  assert.equal(sizeFor(null).id, 'small');
  assert.equal(sizeFor('large').cols, 6);
});
