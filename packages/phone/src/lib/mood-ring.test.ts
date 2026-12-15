// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOOD_GROUPS, MOODS, moodByKey, moodGroups, readMoodAnswer, readOurMoodsAnswer } from './mood-ring.ts';

test('every mood has a color, three gradient stops and an emoji, and no two share a key', () => {
  assert.equal(new Set(MOODS.map((m) => m.key)).size, MOODS.length);
  for (const m of MOODS) {
    assert.match(m.color, /^#[0-9a-f]{6}$/);
    assert.equal(m.stops.length, 3);
    for (const c of m.stops) assert.match(c, /^#[0-9a-f]{6}$/);
    assert.equal(m.color, m.stops[1]);
    assert.ok(m.emoji.length > 0);
  }
});

test('companion rings read back by slug, and a key the ring does not know is dropped', () => {
  const got = readOurMoodsAnswer({ companions: { juniper: { key: 'cozy' }, rowan: { key: 'furious' }, ivy: { key: 'soft' } } });
  assert.deepEqual(Object.keys(got!).sort(), ['ivy', 'juniper']);
  assert.equal(got!.ivy, moodByKey('soft'));
  assert.equal(readOurMoodsAnswer({ mood: null }), undefined);
});

test("the house's answer is read only when it is one", () => {
  assert.equal(readMoodAnswer({ mood: { key: 'cozy', word: 'cozy', setAt: 'x' } }), moodByKey('cozy'));
  assert.equal(readMoodAnswer({ mood: null }), null);
  assert.equal(readMoodAnswer('<!doctype html>'), undefined);
  assert.equal(readMoodAnswer({ mood: { key: 'furious' } }), undefined);
  assert.equal(readMoodAnswer(null), undefined);
});

test('a custom mood reads back whole from the house, and a broken one does not', async () => {
  const { moodFromLine } = await import('./mood-ring.ts');
  const m = moodFromLine({ key: 'custom', word: 'Feral', emoji: '🦝', stops: ['#AA0000', '#00aa00', '#0000aa'] });
  assert.ok(m);
  assert.equal(m!.word, 'Feral');
  assert.deepEqual(m!.stops, ['#aa0000', '#00aa00', '#0000aa']);
  assert.equal(m!.color, '#00aa00');
  assert.equal(moodFromLine({ key: 'custom', word: 'Feral', stops: ['#aa0000'] }), null);
  assert.equal(readMoodAnswer({ mood: { key: 'custom', word: '', stops: ['#aa0000', '#00aa00', '#0000aa'] } }), undefined);
});

test('every mood sits in exactly one group, and every group key is a real mood', () => {
  const keys = MOOD_GROUPS.flatMap((g) => g.keys);
  assert.equal(new Set(keys).size, keys.length, 'no mood in two groups');
  assert.deepEqual([...keys].sort(), MOODS.map((m) => m.key).sort(), 'every mood placed, nothing extra');
  assert.equal(moodGroups().reduce((n, g) => n + g.moods.length, 0), MOODS.length);
});
