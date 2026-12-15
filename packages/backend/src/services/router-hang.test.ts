// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { inferenceWithTools, requestSignal, streamInference } from './router.js';

// A provider that takes the request and never answers: the shape of the inkling
// turn that hung on Nov 30 2026 until the box was restarted.
async function silentProvider() {
  const held: http.ServerResponse[] = [];
  const server = http.createServer((_req, res) => { held.push(res); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return {
    config: { ollama: { base_url: `http://127.0.0.1:${port}`, api_key: '' } } as any,
    close: () => { held.forEach((r) => r.destroy()); server.closeAllConnections(); server.close(); },
  };
}

const tool = { name: 'noop', description: 'does nothing', input_schema: { type: 'object', properties: {} } } as any;

test('their stop ends a tool turn that is waiting on a silent provider', async () => {
  const p = await silentProvider();
  try {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 150);
    const started = Date.now();
    await assert.rejects(async () => {
      for await (const _ of inferenceWithTools([{ role: 'user', content: 'hi' }], 'm', 'ollama', p.config, [tool], async () => ({ result: '', ok: true }), false, stop.signal)) { /* nothing arrives */ }
    });
    assert.ok(Date.now() - started < 3000, 'it let go promptly');
  } finally { p.close(); }
});

test('their stop ends a streamed reply that is waiting on a silent provider', async () => {
  const p = await silentProvider();
  try {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 150);
    await assert.rejects(async () => {
      for await (const _ of streamInference([{ role: 'user', content: 'hi' }], 'm', 'ollama', p.config, false, undefined, undefined, stop.signal)) { /* nothing */ }
    });
  } finally { p.close(); }
});

test('the request signal times out on its own', async () => {
  const s = requestSignal(undefined, 50)!;
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(s.aborted, true);
  assert.equal((s.reason as Error).name, 'TimeoutError');
  assert.equal(requestSignal(), undefined);
});
