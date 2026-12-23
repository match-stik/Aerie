// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { atomicWrite } from './atomic-write.js';

// io/.last-tick has two writers in two processes, the Stop hook and the
// supervisor. A scratch name another writer can be holding is a write that can
// fail for reasons that have nothing to do with this one (2026-09-26, 05:43Z).

function scratchCopiesOf(dir: string, name: string): string[] {
  return readdirSync(dir).filter((f) => f.startsWith(name + '.') && f.endsWith('.tmp'));
}

test('a scratch name another writer is holding does not stop this write', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aerie-atomic-write-'));
  try {
    const target = join(dir, '.last-tick');
    // The other writer's scratch copy, mid-write, under the old shared name.
    mkdirSync(target + '.tmp');
    atomicWrite(target, '12345');
    assert.strictEqual(readFileSync(target, 'utf8'), '12345');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a write that fails leaves no scratch copy of its own behind', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aerie-atomic-write-'));
  try {
    const target = join(dir, '.last-tick');
    mkdirSync(target); // nothing can be renamed over a directory
    assert.throws(() => atomicWrite(target, '12345'));
    assert.deepStrictEqual(scratchCopiesOf(dir, '.last-tick'), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// aerie.yaml holds the house password and is kept at 600. Renaming a fresh
// scratch copy over it handed it back at 644 on every model pick (2026-12-23).
test('a private file is still private after it is rewritten', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'aerie-atomic-write-'));
  try {
    for (const mode of [0o600, 0o640, 0o664]) {
      const target = join(dir, `aerie-${mode.toString(8)}.yaml`);
      writeFileSync(target, 'old');
      chmodSync(target, mode);
      atomicWrite(target, 'new');
      assert.strictEqual(readFileSync(target, 'utf8'), 'new');
      assert.strictEqual((statSync(target).mode & 0o777).toString(8), mode.toString(8));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
