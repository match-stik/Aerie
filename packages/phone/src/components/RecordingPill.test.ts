// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordingTitle, recordingUrl } from './RecordingPill.tsx';

test('a voice note block with a house recording plays from that recording', () => {
  const content = '[A recording, written out by the house. The recording itself: /api/files/59dec063-5df0-458d-b6bc-e23a756f7017]\n\nwords';
  assert.equal(recordingUrl('Voice note - Hands Against the Glass.mp3', content), '/api/files/59dec063-5df0-458d-b6bc-e23a756f7017');
  assert.equal(recordingUrl('notes.txt', content), null);
  assert.equal(recordingUrl('Voice note - x.mp3', 'no link here'), null);
});

test('the pill shows the song name, not the file name', () => {
  assert.equal(recordingTitle('Voice note - Fire, Smoke and Sky  (Remix).mp3'), 'Fire, Smoke and Sky  (Remix)');
  assert.equal(recordingTitle('Voice note - read-aloud.m4a'), 'read-aloud');
});
