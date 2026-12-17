// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A bell that names what it needs reads the lane's tool calls back. The chip's
// short line was a description or the first 160 characters, so a Studio call
// that came after a cd and an outbox line was cut off before its address and
// every spontaneous bell read as not having painted (Dec 17 2026). The hook
// now keeps the whole call beside the short line.
import { test } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { provisionSessionDir } from './provision.js';
import { parseBellNeeds, unmetBellNeeds } from '../bell-needs.js';

test('a long command keeps its whole text for the bell check, and the chip keeps its short line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aerie-activity-'));
  try {
    provisionSessionDir(dir, '# Test companion');
    const command = `cd /some/lane && python3 - >> io/outbox.jsonl <<'EOF'\n${'x'.repeat(300)}\nEOF\ncurl -s -X POST http://localhost:3003/api/studio/generate --data @/tmp/s.json`;
    const run = spawnSync(process.execPath, [join(dir, 'hooks', 'activity.cjs'), 'pre'], {
      cwd: dir,
      input: JSON.stringify({ tool_name: 'Bash', tool_use_id: 't1', tool_input: { command } }),
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.strictEqual(run.status, 0);
    const line = JSON.parse(readFileSync(join(dir, 'io', 'activity.jsonl'), 'utf8').trim().split('\n').pop()!);
    assert.ok(line.detail.length <= 161, 'the chip line stays short');
    assert.ok(!line.detail.includes('studio/generate'), 'the short line alone would have missed it');
    assert.ok(line.full.includes('studio/generate'));
    const needs = parseBellNeeds('studio/generate');
    assert.deepStrictEqual(unmetBellNeeds(needs, [`Bash ${line.detail}`]), needs);
    assert.deepStrictEqual(unmetBellNeeds(needs, [`Bash ${line.full}`]), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
