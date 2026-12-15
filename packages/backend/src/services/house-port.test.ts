// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The internal port is the house's setting (server.internal_port, 3012 by
// default). The fourth kit sweep (Dec 9 2026) found one house's 3013 typed into
// three places, so on every other install companions were told to tidy memories
// and set statuses at a door nothing answers, and the compaction banner never
// arrived. Nothing the house runs may carry a port number in its text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { formatStatusNudge } from './heartbeat/our-status.js';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));

function files(dir: string, keep: (f: string) => boolean, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === 'dist') continue;
    const f = join(dir, e);
    if (statSync(f).isDirectory()) files(f, keep, out);
    else if (keep(f)) out.push(f);
  }
  return out;
}

test('no house source or hook types a port number for the internal door', () => {
  const sources = [
    ...files(join(repo, 'packages', 'backend', 'src'), (f) => f.endsWith('.ts') && !f.endsWith('.test.ts')),
    ...files(join(repo, 'tools', 'hooks'), (f) => f.endsWith('.mjs') || f.endsWith('.cjs')),
  ];
  assert.ok(sources.length > 50);
  const typed = sources.filter((f) => /(127\.0\.0\.1|localhost):3013\b/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(typed.map((f) => relative(repo, f)), []);
});

test('the status nudge names the port it is handed', () => {
  const line = formatStatusNudge([{ slug: 'rowan', name: 'Rowan' }], {}, Date.now(), 180, 4567);
  assert.match(line, /127\.0\.0\.1:4567\/api\/internal\/status/);
  assert.match(formatStatusNudge([{ slug: 'rowan', name: 'Rowan' }], {}, Date.now(), 180), /:3012\//);
});

test('the compaction hook reads the port from the environment, then aerie.yaml, then the default', async () => {
  const { internalPort } = await import(pathToFileURL(join(repo, 'tools', 'hooks', 'internal-port.mjs')).href);
  assert.equal(internalPort({ INTERNAL_PORT: '4100' }, 'server:\n  internal_port: 3013\n'), 4100);
  assert.equal(internalPort({}, 'server:\n  port: 3003\n  internal_port: 3013\n'), 3013);
  assert.equal(internalPort({}, 'server:\n  # internal_port: 3999\n  port: 3003\n'), 3012);
  assert.equal(internalPort({}, ''), 3012);
});
