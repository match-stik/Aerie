// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Identity app's file routes over HTTP: read whole, save whole, the old
// copy kept as .backup, and nothing saved outside the files it was given.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';

// The lane's memory folder lives under the home folder, so the test gets its own.
const home = mkdtempSync(join(tmpdir(), 'aerie-xray-home-'));
// os.homedir() reads HOME on Linux and macOS and USERPROFILE on Windows.
process.env.HOME = home;
process.env.USERPROFILE = home;
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const memory = join(home, '.claude', 'projects', repo.replace(/[^a-zA-Z0-9-]/g, '-'), 'memory');
mkdirSync(memory, { recursive: true });
writeFileSync(join(memory, 'MEMORY.md'), '# index\n');
writeFileSync(join(memory, 'one.md'), 'first note\n');

const { loadConfig } = await import('../config.js');
loadConfig(join(home, 'none.yaml'));
const { initDb } = await import('../services/db/init.js');
const { createCompanion } = await import('../services/db/companions.js');
const xray = (await import('./xray.js')).default;

initDb(':memory:');
const rooms = mkdtempSync(join(tmpdir(), 'aerie-xray-rooms-'));
writeFileSync(join(rooms, '_shared.md'), 'shared base\n');
writeFileSync(join(rooms, 'example.md'), 'example file\n');
createCompanion({ slug: 'example', displayName: 'Example', claudeMdPath: join(rooms, 'example.md'), mcpJsonPath: '/not-read' });
createCompanion({ slug: 'missing', displayName: 'Missing', claudeMdPath: join(rooms, 'nope.md'), mcpJsonPath: '/not-read' });

const app = express();
app.use(express.json());
app.use('/api', xray);
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
test.after(() => server.close());

async function send(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(url + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

test('companion files: the shared base first, then files that exist', async () => {
  const { json } = await send('GET', '/xray/companion-files');
  assert.deepEqual(json.files.map((f: any) => [f.name, f.content]), [['_shared.md', 'shared base\n'], ['example.md', 'example file\n']]);
});

test('saving a companion file keeps the old one, and only listed files save', async () => {
  const file = join(rooms, 'example.md');
  assert.equal((await send('PUT', '/xray/companion-files', { path: file, content: 'new words\n' })).status, 200);
  assert.equal(readFileSync(file, 'utf-8'), 'new words\n');
  assert.equal(readFileSync(`${file}.backup`, 'utf-8'), 'example file\n');
  assert.equal((await send('PUT', '/xray/companion-files', { path: join(rooms, 'other.md'), content: 'x' })).status, 404);
  assert.equal((await send('PUT', '/xray/companion-files', { path: file })).status, 400);
  assert.equal(existsSync(join(rooms, 'other.md')), false);
});

test('the lane memory folder: the index, each note, saves with a backup, nothing outside it', async () => {
  const { json } = await send('GET', '/xray/memory');
  assert.equal(json.index, '# index\n');
  assert.equal(json.memoryDir, memory);
  assert.deepEqual(json.files.map((f: any) => [f.name, f.content]), [['one.md', 'first note\n']]);
  assert.equal((await send('PUT', '/xray/memory/one.md', { content: 'second\n' })).status, 200);
  assert.equal(readFileSync(join(memory, 'one.md'), 'utf-8'), 'second\n');
  assert.equal(readFileSync(join(memory, 'one.md.backup'), 'utf-8'), 'first note\n');
  assert.equal((await send('PUT', `/xray/memory/${encodeURIComponent('../memory.md')}`, { content: 'x' })).status, 400);
  assert.equal(existsSync(join(memory, '..', 'memory.md')), false);
  assert.equal((await send('PUT', '/xray/memory/one.md', {})).status, 400);
});

test('the old single file answers with its path either way', async () => {
  const { status, json } = await send('GET', '/xray/identity');
  assert.equal(status, 200);
  assert.ok(typeof json.path === 'string' && json.path.endsWith('CLAUDE.md'));
});
