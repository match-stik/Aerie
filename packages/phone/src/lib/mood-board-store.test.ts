// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeBoard } from './mood-board-store.ts';

test('the board keeps preset looks and saved moods, and drops what does not fit', () => {
  const b = shapeBoard({
    overrides: { happy: { emoji: '🌻', stops: ['#FFEEAA', '#ffcc00', '#aa8800'] }, sad: { stops: ['red', 'blue', 'green'] } },
    saved: [{ id: 'a1', word: 'Held', emoji: '🫂', stops: ['#111111', '#222222', '#333333'] }, { id: 'b2', word: ' ', emoji: '', stops: ['#111111', '#222222', '#333333'] }],
  });
  assert.deepEqual(b.overrides, { happy: { emoji: '🌻', stops: ['#ffeeaa', '#ffcc00', '#aa8800'] } });
  assert.deepEqual(b.saved.map((s) => s.word), ['Held']);
  assert.deepEqual(shapeBoard(null), { overrides: {}, saved: [] });
});
