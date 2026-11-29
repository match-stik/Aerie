// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A table line said while that table's turn is running rides in as a side note.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tableSideNote } from './table-side-note.js';

test('a line said while the table is talking goes into that turn and onto the rail', () => {
  const stored: Array<{ id: string; threadId: string; content: string }> = [];
  const handed: string[] = [];
  const ok = tableSideNote('bingo-thread', '  B7 is mine  ', { room: 'bingo' },
    (text, id, thread) => { handed.push(`${thread}:${text}`); return thread === 'bingo-thread'; },
    ((m: { id: string; threadId: string; content: string }) => { stored.push(m); }) as never);
  assert.equal(ok, true);
  assert.deepEqual(handed, ['bingo-thread:B7 is mine']);
  assert.equal(stored[0].content, 'B7 is mine');
});

test('with no turn on that table to take it, nothing is stored and the caller answers as before', () => {
  const stored: unknown[] = [];
  const ok = tableSideNote('cards-thread', 'hi', { room: 'cards' }, () => false, ((m: unknown) => { stored.push(m); }) as never);
  assert.equal(ok, false);
  assert.equal(stored.length, 0);
  assert.equal(tableSideNote('cards-thread', '   ', {}, () => true, (() => {}) as never), false);
});
