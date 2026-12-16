// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBellNeeds, unmetBellNeeds, bellNeedsNotice } from './bell-needs.js';
import { beginTurnTools, recordTurnTool, takeTurnTools } from './turn-tools.js';

test('needs are a comma list, case-blind, deduplicated', () => {
  assert.deepEqual(parseBellNeeds(' Spotify, studio/generate ,spotify,, '), ['spotify', 'studio/generate']);
  assert.deepEqual(parseBellNeeds(null), []);
});

test('a need is met by a tool name or by what the tool was given', () => {
  const calls = ['mcp__SpotifyMCP__spotify_play {"uri":"x"}', 'Bash curl -s -X POST http://localhost:3003/api/studio/generate'];
  assert.deepEqual(unmetBellNeeds(['spotify', 'studio/generate'], calls), []);
});

test('a bell that answered without touching its tool is caught', () => {
  const calls = ['Bash curl -s http://127.0.0.1:3013/api/internal/journal'];
  assert.deepEqual(unmetBellNeeds(['studio/generate'], calls), ['studio/generate']);
  assert.match(bellNeedsNotice('spontaneous', ['studio/generate'], true), /never used what it needs: studio\/generate/);
});

test('no needs means nothing is ever unmet', () => {
  assert.deepEqual(unmetBellNeeds([], []), []);
});

test('only a thread with an open list records, and taking it closes it', () => {
  recordTurnTool('t1', 'Bash', 'ignored');
  assert.deepEqual(takeTurnTools('t1'), []);
  beginTurnTools('t1');
  recordTurnTool('t1', 'Bash', 'curl studio/generate');
  assert.deepEqual(takeTurnTools('t1'), ['Bash curl studio/generate']);
  assert.deepEqual(takeTurnTools('t1'), []);
});
