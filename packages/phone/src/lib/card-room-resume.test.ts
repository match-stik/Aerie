// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameForTab, resumeTabFor, tableIdForTab } from './card-room-resume.js';

const now = Date.parse('2026-11-26T16:00:00.000Z');

test('a fresh house with no table yet opens on the bare table instead of throwing', () => {
  assert.equal(resumeTabFor(null, now), null);
  assert.equal(resumeTabFor(undefined, now), null);
});

test('a game touched lately is picked back up, rat-screw mapped to its tab', () => {
  assert.equal(resumeTabFor({ game: 'rat-screw', status: 'playing', updatedAt: '2026-11-26T15:00:00.000Z' }, now), 'ratscrew');
  assert.equal(resumeTabFor({ game: 'hearts', status: 'playing', updatedAt: '2026-11-26T15:00:00.000Z' }, now), 'hearts');
});

test('an old, finished or unknown game stays on the bare table', () => {
  assert.equal(resumeTabFor({ game: 'golf', status: 'playing', updatedAt: '2026-11-20T15:00:00.000Z' }, now), null);
  assert.equal(resumeTabFor({ game: 'golf', status: 'finished', updatedAt: '2026-11-26T15:00:00.000Z' }, now), null);
  assert.equal(resumeTabFor({ game: 'go-fish', status: 'playing', updatedAt: '2026-11-26T15:00:00.000Z' }, now), null);
});

test('a board gets the live table only when it holds that board\'s game', () => {
  const solitaire = { id: 't1', game: 'klondike' };
  assert.equal(tableIdForTab(solitaire, 'klondike'), 't1');
  // Dealing Hearts must start its own table, not rewrite the Solitaire.
  assert.equal(tableIdForTab(solitaire, 'hearts'), null);
  assert.equal(tableIdForTab({ id: 't2', game: 'rat-screw' }, 'ratscrew'), 't2');
  // The bare table has no game on it yet, so any board may start there.
  assert.equal(tableIdForTab({ id: 't3', game: 'freeplay' }, 'golf'), 't3');
  assert.equal(tableIdForTab(null, 'golf'), null);
  assert.equal(gameForTab('ratscrew'), 'rat-screw');
});
