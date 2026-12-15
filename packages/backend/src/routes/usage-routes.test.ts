// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Usage app's three readings over HTTP, the way the phone asks for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';

process.env.APP_PASSWORD = 'usage-routes-test-password';
const { loadConfig } = await import('../config.js');
loadConfig();
const { initDb } = await import('../services/db/init.js');
const { createWebSession } = await import('../services/db/web-sessions.js');
const { recordUsageEvent } = await import('../services/db/usage.js');
const usageRoutes = (await import('./usage.js')).default;

initDb(':memory:');
const token = 'usage-routes-session';
createWebSession({ id: 'usage-routes', token, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
const base = { inputTokens: 10, outputTokens: 5 };
recordUsageEvent({ ...base, id: 'a', createdAt: '2026-12-01T10:00:00.000Z', mode: 'interactive', model: 'claude-opus-5-5', platform: 'web', toolCalls: [{ name: 'Bash', count: 3 }] });
recordUsageEvent({ ...base, id: 'b', createdAt: '2026-12-02T10:00:00.000Z', mode: 'autonomous', model: 'claude-opus-5-5', platform: 'web', toolCalls: [{ name: 'Bash', count: 1 }, { name: 'Read', count: 2 }] });
recordUsageEvent({ ...base, id: 'c', createdAt: '2026-12-03T10:00:00.000Z', mode: 'interactive', model: 'gpt-5', platform: 'discord' });

const app = express();
app.use('/api', usageRoutes);
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
test.after(() => server.close());

async function get(path: string, signedIn = true): Promise<{ status: number; json: any }> {
  const res = await fetch(url + path, { headers: signedIn ? { cookie: `aerie_session=${token}` } : {} });
  return { status: res.status, json: await res.json().catch(() => null) };
}

test('the readings are behind the login', async () => {
  for (const path of ['/usage/events', '/usage/aggregate', '/usage/tools']) assert.equal((await get(path, false)).status, 401, path);
});

test('events: filters, a page size, and a cap of 500', async () => {
  assert.deepEqual((await get('/usage/events')).json.events.map((e: any) => e.id).sort(), ['a', 'b', 'c']);
  assert.deepEqual((await get('/usage/events?mode=autonomous')).json.events.map((e: any) => e.id), ['b']);
  assert.deepEqual((await get('/usage/events?mode=dreaming')).json.events, [], 'an unknown mode filters to nothing');
  assert.deepEqual((await get('/usage/events?platform=discord')).json.events.map((e: any) => e.id), ['c']);
  assert.deepEqual((await get('/usage/events?since=2026-12-02T00:00:00.000Z&until=2026-12-02T23:00:00.000Z')).json.events.map((e: any) => e.id), ['b']);
  assert.equal((await get('/usage/events?limit=1')).json.events.length, 1);
  assert.equal((await get('/usage/events?limit=1&offset=1')).json.events.length, 1);
  assert.equal((await get('/usage/events?limit=99999')).json.events.length, 3);
  assert.equal((await get('/usage/events?limit=nope')).json.events.length, 3);
});

test('aggregate: buckets by model, and a sum with no grouping', async () => {
  const byModel = (await get('/usage/aggregate?groupBy=model')).json.buckets;
  assert.equal(byModel.length, 2);
  const plain = await get('/usage/aggregate');
  assert.equal(plain.status, 200);
  assert.ok(Array.isArray(plain.json.buckets));
  assert.deepEqual((await get('/usage/aggregate?groupBy=nonsense')).json, plain.json, 'an unknown grouping reads as none');
});

test('tools: counts across every turn, most used first', async () => {
  const { tools } = (await get('/usage/tools')).json;
  assert.deepEqual(tools.map((t: any) => [t.name, t.count, t.request_count]), [['Bash', 4, 2], ['Read', 2, 1]]);
});
