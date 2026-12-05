// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';

const { claudeRoad } = await import('./claude-road.js');

test('a house with only a key runs Claude on the key, a signed-in house on Claude Code, and the switch decides when both', () => {
  assert.equal(claudeRoad({ signedIn: false, hasKey: true, choice: 'auto' }), 'key');
  assert.equal(claudeRoad({ signedIn: true, hasKey: false, choice: 'auto' }), 'cli');
  assert.equal(claudeRoad({ signedIn: true, hasKey: true, choice: 'auto' }), 'cli');
  assert.equal(claudeRoad({ signedIn: true, hasKey: true, choice: 'key' }), 'key');
  assert.equal(claudeRoad({ signedIn: false, hasKey: true, choice: 'cli' }), 'key', 'a switch to a road that is not there falls back to the one that is');
  assert.equal(claudeRoad({ signedIn: false, hasKey: false, choice: 'auto' }), 'cli');
});
