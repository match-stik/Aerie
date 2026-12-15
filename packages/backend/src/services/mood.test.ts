// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMood, formatOwnerMood, MOODS, shapeBoard } from './mood.js';

test('a stored mood reads back with its word, and anything unknown or broken reads as clear', () => {
  assert.deepEqual(parseMood('{"key":"cozy","setAt":"2026-12-10T17:00:00.000Z"}'), { key: 'cozy', word: 'cozy', setAt: '2026-12-10T17:00:00.000Z' });
  assert.equal(parseMood(null), null);
  assert.equal(parseMood('not json'), null);
  assert.equal(parseMood('{"key":"furious","setAt":"2026-12-10T17:00:00.000Z"}'), null);
});

test('their turns carry the word and when they set it, and nothing when the ring is clear', () => {
  const line = formatOwnerMood({ key: 'tired', word: MOODS.tired, setAt: '2026-12-10T17:00:00.000Z' }, 'America/Chicago');
  assert.match(line, /^\[Their mood ring, set .+: tired\./);
  assert.match(line, /without asking them to explain it/);
  assert.equal(formatOwnerMood(null, 'America/Chicago'), '');
});

test('every mood the phone shows is one the house knows, so neither side can set a ring the other drops', async () => {
  const { readFileSync } = await import('node:fs');
  const phone = readFileSync(new URL('../../../phone/src/lib/mood-ring.ts', import.meta.url), 'utf8');
  const keys = [...phone.matchAll(/mood\('([a-z]+)'/g)].map((m) => m[1]).sort();
  assert.ok(keys.length >= 10, `found only ${keys.length} moods on the phone; the pattern has moved`);
  assert.deepEqual(keys, Object.keys(MOODS).sort());
});

test('a custom mood keeps its own word, emoji and three colors, and a bad one is refused', async () => {
  const { shapeCustom } = await import('./mood.js');
  assert.deepEqual(parseMood('{"key":"custom","word":"Feral","emoji":"🦝","stops":["#AA0000","#00aa00","#0000aa"],"setAt":"2026-12-12T17:00:00.000Z"}'),
    { key: 'custom', word: 'Feral', emoji: '🦝', stops: ['#aa0000', '#00aa00', '#0000aa'], setAt: '2026-12-12T17:00:00.000Z' });
  assert.equal(parseMood('{"key":"custom","word":"Feral","stops":["#aa0000"],"setAt":"x"}'), null);
  assert.equal(shapeCustom({ word: '', emoji: '🦝', stops: ['#aa0000', '#00aa00', '#0000aa'] }), null);
  assert.equal(shapeCustom({ word: 'x'.repeat(25), emoji: '', stops: ['#aa0000', '#00aa00', '#0000aa'] }), null);
  assert.equal(shapeCustom({ word: 'Ok', emoji: '', stops: ['red', '#00aa00', '#0000aa'] }), null);
  assert.ok(formatOwnerMood({ key: 'custom', word: 'Feral', setAt: '2026-12-10T17:00:00.000Z' }, 'America/Chicago').includes(': Feral.'));
});

test('the board keeps only what fits: overrides for real moods, saved moods with a word and three colors', () => {
  const b = shapeBoard({
    overrides: { happy: { emoji: '🌻', stops: ['#FFEEAA', '#ffcc00', '#aa8800'] }, notamood: { emoji: 'x' }, sad: { stops: ['red', 'blue', 'green'] } },
    saved: [
      { id: 'a1', word: 'Held', emoji: '🫂', stops: ['#111111', '#222222', '#333333'] },
      { id: 'bad id!', word: 'X', emoji: '', stops: ['#111111', '#222222', '#333333'] },
      { id: 'b2', word: '', emoji: '', stops: ['#111111', '#222222', '#333333'] },
    ],
  });
  assert.deepEqual(b.overrides, { happy: { emoji: '🌻', stops: ['#ffeeaa', '#ffcc00', '#aa8800'] } });
  assert.deepEqual(b.saved.map((m) => m.word), ['Held']);
  assert.deepEqual(shapeBoard('nonsense'), { overrides: {}, saved: [] });
});
