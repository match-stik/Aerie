// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Claude picker is the shipped list plus what the house's own API key can
// see (Nov 29 2026); no login is ever read.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { loadConfig } = await import('../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'claude-models-')), 'none.yaml'));
const { initDb } = await import('./db/init.js');
const { setConfig } = await import('./db/config.js');
const { claudeModelsFromApi, discoverClaudeModels, resetClaudeModelMemo } = await import('./claude-model-discovery.js');
initDb(':memory:');

const reply = {
  data: [
    { type: 'model', id: 'claude-fable-5-2', display_name: 'Claude Fable 5.2', max_input_tokens: 1000000 },
    { type: 'model', id: 'claude-opus-4-5-20251101', display_name: 'Claude Opus 4.5', max_input_tokens: 200000 },
    { type: 'model', id: 'not-a-claude', display_name: 'Other' },
  ],
};
const okFetch = (async () => ({ ok: true, json: async () => reply })) as unknown as typeof fetch;
const key = 'sk-ant-test';

test('the reply becomes picker rows with their names and windows', () => {
  const rows = claudeModelsFromApi(reply);
  assert.deepEqual(rows.map(r => [r.id, r.name, r.context_length]), [
    ['claude-fable-5-2', 'Claude Fable 5.2', 1000000],
    ['claude-opus-4-5-20251101', 'Claude Opus 4.5', 200000],
  ]);
  assert.deepEqual(claudeModelsFromApi({}), []);
});

test('no key: no call goes out and nothing is added to the shipped list', async () => {
  resetClaudeModelMemo();
  setConfig('models.claude_key_cache', JSON.stringify([{ id: 'claude-kept', name: 'Kept', provider: 'anthropic', tier: 'included' }]));
  let called = false;
  const spy = (async () => { called = true; return { ok: true, json: async () => reply }; }) as unknown as typeof fetch;
  const got = await discoverClaudeModels(spy, Date.now(), '');
  assert.equal(called, false);
  assert.deepEqual(got, []);
});

test('the key goes out as x-api-key, never as a bearer login', async () => {
  resetClaudeModelMemo();
  let headers: Record<string, string> = {};
  const spy = (async (_u: string, init: { headers: Record<string, string> }) => { headers = init.headers; return { ok: true, json: async () => reply }; }) as unknown as typeof fetch;
  await discoverClaudeModels(spy, Date.now(), key);
  assert.equal(headers['x-api-key'], key);
  assert.equal(headers.Authorization, undefined);
  assert.equal(headers['anthropic-beta'], undefined);
});

test('a good read is kept, and a failed one hands back the last good list', async () => {
  resetClaudeModelMemo();
  setConfig('models.claude_key_cache', '');
  const first = await discoverClaudeModels(okFetch, Date.now(), key);
  assert.deepEqual(first.map(m => m.id), ['claude-fable-5-2', 'claude-opus-4-5-20251101']);
  resetClaudeModelMemo();
  const failing = (async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
  const after = await discoverClaudeModels(failing, Date.now(), key);
  assert.deepEqual(after.map(m => m.id), ['claude-fable-5-2', 'claude-opus-4-5-20251101']);
});
