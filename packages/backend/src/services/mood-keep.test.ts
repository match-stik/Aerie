// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A stone of their own the person was wearing is kept on their board when another mood takes its place.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
const { initDb } = await import('./db/init.js');
const { setMood, readBoard, writeBoard } = await import('./mood.js');
initDb(':memory:');

test('a worn custom stone goes onto the board when another mood replaces it, once', () => {
  writeBoard({ overrides: {}, saved: [] });
  assert.equal(setMood('custom', new Date(), 'owner', { word: 'Held', emoji: '🥰', stops: ['#f28c28', '#c0392b', '#1e3a5f'] }).ok, true);
  assert.equal(readBoard().saved.length, 0);
  setMood('cozy');
  const saved = readBoard().saved;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].word, 'Held');
  assert.deepEqual(saved[0].stops, ['#f28c28', '#c0392b', '#1e3a5f']);
  setMood('custom', new Date(), 'owner', { word: 'held', emoji: '🥰', stops: ['#000000', '#111111', '#222222'] });
  setMood(null);
  assert.equal(readBoard().saved.length, 1, 'a word already on the board is not saved twice');
});

test('a preset mood replaced by another leaves the board alone', () => {
  writeBoard({ overrides: {}, saved: [] });
  setMood('calm');
  setMood('happy');
  assert.equal(readBoard().saved.length, 0);
});
