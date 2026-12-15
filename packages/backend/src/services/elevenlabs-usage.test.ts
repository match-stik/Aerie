// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseElevenLabsSubscription, parseElevenLabsVoices } from './elevenlabs-usage.js';

test('parses a normal subscription payload', () => {
  const usage = parseElevenLabsSubscription({
    tier: 'starter',
    character_count: 12_345,
    character_limit: 30_000,
    next_character_count_reset_unix: 1_754_000_000,
  });
  assert.equal(usage.tier, 'starter');
  assert.equal(usage.characterCount, 12_345);
  assert.equal(usage.characterLimit, 30_000);
  assert.equal(usage.remaining, 17_655);
  assert.equal(usage.usedPercent, 41.2);
  assert.equal(usage.nextResetAt, new Date(1_754_000_000 * 1000).toISOString());
});

test('missing fields degrade safely instead of NaN', () => {
  const usage = parseElevenLabsSubscription({});
  assert.equal(usage.tier, 'unknown');
  assert.equal(usage.characterCount, 0);
  assert.equal(usage.characterLimit, 0);
  assert.equal(usage.remaining, 0);
  assert.equal(usage.usedPercent, 0);
  assert.equal(usage.nextResetAt, null);
});

test('overage never reports negative remaining and caps percent', () => {
  const usage = parseElevenLabsSubscription({
    character_count: 31_000,
    character_limit: 30_000,
  });
  assert.equal(usage.remaining, 0);
  assert.equal(usage.usedPercent, 100);
});

test('reads the voice list by name, with labels as a description', () => {
  const voices = parseElevenLabsVoices({
    voices: [
      { voice_id: 'b2', name: 'Willow', category: 'cloned', labels: { accent: 'british', gender: 'male' }, preview_url: 'https://cdn.example/w.mp3' },
      { voice_id: 'a1', name: 'Birch', category: 'premade', labels: {}, preview_url: 'http://insecure.example/b.mp3' },
      { name: 'no id' },
      null,
    ],
  });
  assert.deepEqual(voices.map((v) => v.id), ['a1', 'b2']);
  assert.equal(voices[1].description, 'british, male');
  assert.equal(voices[1].previewUrl, 'https://cdn.example/w.mp3');
  assert.equal(voices[0].previewUrl, null);
  assert.equal(voices[0].description, null);
});

test('an empty or odd voices answer is an empty list', () => {
  assert.deepEqual(parseElevenLabsVoices({}), []);
  assert.deepEqual(parseElevenLabsVoices({ voices: 'nope' }), []);
});
