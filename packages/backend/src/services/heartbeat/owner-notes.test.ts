// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { formatOwnerNotes, unhanded, type BoardNote } from './owner-notes.js';

const note = (id: string, text: string, sender: string | null = null, timestamp = '2027-01-03T20:00:00Z'): BoardNote => ({ id, text, sender, timestamp });
const print = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

test('only their person\'s notes, new or changed, are handed over', () => {
  const board = [note('1', 'old one'), note('2', 'new one'), note('3', 'ours', 'juniper'), note('4', 'changed now')];
  const handed = { '1': print('old one'), '4': print('changed before') };
  assert.deepEqual(unhanded(board, handed).map(n => n.id).sort(), ['2', '4']);
  assert.deepEqual(unhanded(board, { '1': print('old one'), '2': print('new one'), '4': print('changed now') }), [], 'nothing new, nothing handed');
});

test('the block says it plainly, and nothing at all when there is nothing new', () => {
  assert.equal(formatOwnerNotes([]), '');
  assert.match(formatOwnerNotes([note('1', 'I love you')]), /Your person left a note on their board for you: "I love you"/);
  const many = Array.from({ length: 7 }, (_, i) => note(String(i), `n${i}`));
  assert.match(formatOwnerNotes(many), /Your person left 7 notes .* and 2 more on the board/);
});
