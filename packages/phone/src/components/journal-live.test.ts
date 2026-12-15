// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Journal reads itself again when a companion writes, read as source like
// story-shelf-app.test.ts: the component pulls in React and the socket.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('a journal entry from the house becomes a quiet re-read of an open Journal', () => {
  const socket = read('../aerie/socket.ts');
  assert.match(socket, /case 'journal_entry':\s*\n\s*window\.dispatchEvent\(new CustomEvent\('aerie:journal-update'\)\)/);
  assert.match(read('../aerie/protocol.ts'), /\{ type: 'journal_entry'; entry: Record<string, unknown> \}/);
  const app = read('./JournalApp.tsx');
  assert.match(app, /addEventListener\('aerie:journal-update'/);
  assert.match(app, /removeEventListener\('aerie:journal-update'/);
  assert.match(app, /load\(true\)/, 'no spinner on a live update');
});
