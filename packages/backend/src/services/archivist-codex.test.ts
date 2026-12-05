// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
const { archivistCodexArgs } = await import('./archivist-codex.js');

test('the Codex Archivist starts the real program read-only, one turn, writing its answer to a file of its own', () => {
  const args = archivistCodexArgs('gpt-6-terra', '/tmp/x/last.txt');
  assert.deepEqual(args.slice(0, 2), ['exec', '--skip-git-repo-check']);
  assert.ok(args.includes('--ephemeral'));
  assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
  assert.equal(args[args.indexOf('-o') + 1], '/tmp/x/last.txt');
  assert.equal(args.at(-1), '-', 'the conversation goes in on stdin, never on the command line');
});
