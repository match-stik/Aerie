// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { hasSecretCheck, normalizeSecretValue, runSecretCheck, secretTail } from './secret-checks.js';

// Keys get put in from a phone, copied out of wherever the service showed
// them. These are the wrappings that came along and made a good key fail.

test('a key pasted with its .env name, quotes or a Bearer prefix is tidied', () => {
  assert.equal(normalizeSecretValue('elevenlabs_api_key', 'ELEVENLABS_API_KEY=sk_abc123', 'ELEVENLABS_API_KEY'), 'sk_abc123');
  assert.equal(normalizeSecretValue('elevenlabs_api_key', 'export ELEVENLABS_API_KEY="sk_abc123"', 'ELEVENLABS_API_KEY'), 'sk_abc123');
  assert.equal(normalizeSecretValue('groq_api_key', "  'gsk_abc'  ", 'GROQ_API_KEY'), 'gsk_abc');
  assert.equal(normalizeSecretValue('openrouter_api_key', 'Bearer sk-or-abc', 'OPENROUTER_API_KEY'), 'sk-or-abc');
  assert.equal(normalizeSecretValue('discord_bot_token', 'Bot MTIzNDU2.abc.def', 'DISCORD_BOT_TOKEN'), 'MTIzNDU2.abc.def');
  // The name without a declared env var still comes off.
  assert.equal(normalizeSecretValue('lovense_developer_token', 'LOVENSE_DEVELOPER_TOKEN=abc'), 'abc');
});

test('a key broken across lines while copying is joined back up', () => {
  assert.equal(normalizeSecretValue('giphy_api_key', 'abcd\nefgh  ijkl', 'GIPHY_API_KEY'), 'abcdefghijkl');
});

test('JSON and addresses are kept as pasted', () => {
  const json = '{ "type": "service_account", "private_key": "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n" }';
  assert.equal(normalizeSecretValue('fcm_service_account', `\n${json}\n`, 'FCM_SERVICE_ACCOUNT'), json);
  assert.equal(normalizeSecretValue('elevenlabs_voice_settings:echo', '{"stability": 0.5}'), '{"stability": 0.5}');
  // Not a key or token, so inner spaces are not this helper's business.
  assert.equal(normalizeSecretValue('cortex_mcp_url', ' https://x.workers.dev/mcp '), 'https://x.workers.dev/mcp');
});

test('a value that only looks like an env line for another name is left alone', () => {
  assert.equal(normalizeSecretValue('giphy_api_key', 'abc=def', 'GIPHY_API_KEY'), 'abc=def');
});

test('the tail shows four characters of a long key and nothing of a short or JSON one', () => {
  assert.equal(secretTail('sk_1234567890abcdefWXYZ'), 'WXYZ');
  assert.equal(secretTail('short'), null);
  assert.equal(secretTail('{"type":"service_account","private_key":"x"}'), null);
  assert.equal(secretTail(undefined), null);
});

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    return { status, ok: status >= 200 && status < 300, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  return { impl, calls };
}

test('a working key reads as working, with who it belongs to when the service says', async () => {
  const { impl, calls } = fakeFetch(200, { ok: true, result: { username: 'echo_bot' } });
  const r = await runSecretCheck('telegram_bot_token', '123456:ABCdefGHIjklMNOpqrSTUvwxYZ_-12', impl);
  assert.equal(r.status, 'ok');
  assert.equal(r.detail, 'Works. Signed in as @echo_bot.');
  assert.match(calls[0].url, /^https:\/\/api\.telegram\.org\/bot\d+:/);
});

test('a refused key reads as refused, and the service\'s own words are not passed on', async () => {
  const { impl } = fakeFetch(401, { error: 'secret detail from upstream' });
  const r = await runSecretCheck('groq_api_key', 'gsk_bad', impl);
  assert.equal(r.status, 'rejected');
  assert.doesNotMatch(r.detail, /secret detail/);
  assert.doesNotMatch(r.detail, /gsk_bad/);
});

test('a limited ElevenLabs key that can speak still counts as working', async () => {
  const { impl } = fakeFetch(401, { detail: { status: 'missing_permissions' } });
  const r = await runSecretCheck('elevenlabs_api_key', 'sk_limited', impl);
  assert.equal(r.status, 'ok');
});

test('a Telegram token of the wrong shape never leaves the house', async () => {
  const { impl, calls } = fakeFetch(200, {});
  const r = await runSecretCheck('telegram_bot_token', '../../evil', impl);
  assert.equal(r.status, 'malformed');
  assert.equal(calls.length, 0);
});

test('every check goes to its own service over https, whatever was typed', async () => {
  const names = ['elevenlabs_api_key', 'groq_api_key', 'discord_bot_token', 'giphy_api_key', 'opensubtitles_api_key', 'github_token', 'openrouter_api_key', 'openai_api_key', 'xai_api_key', 'huggingface_api_key', 'anthropic_api_key'];
  for (const name of names) {
    const { impl, calls } = fakeFetch(200, {});
    await runSecretCheck(name, 'x/../@evil.example?#', impl);
    assert.equal(calls.length, 1, name);
    const u = new URL(calls[0].url);
    assert.equal(u.protocol, 'https:', name);
    assert.doesNotMatch(u.hostname, /evil/, name);
  }
});

test('a network failure reads as unreachable, not as a bad key', async () => {
  const impl = async () => { throw new Error('ECONNRESET'); };
  const r = await runSecretCheck('github_token', 'github_pat_x', impl as never);
  assert.equal(r.status, 'unreachable');
});

test('the Firebase file is checked on the server without a request', async () => {
  const { impl, calls } = fakeFetch(200, {});
  const good = JSON.stringify({ type: 'service_account', project_id: 'aerie-1', client_email: 'a@b.c', private_key: '-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n' });
  assert.equal((await runSecretCheck('fcm_service_account', good, impl)).status, 'ok');
  assert.equal((await runSecretCheck('fcm_service_account', '{"project_id":"x"}', impl)).status, 'malformed');
  assert.equal((await runSecretCheck('fcm_service_account', 'not json', impl)).status, 'malformed');
  assert.equal(calls.length, 0);
});

test('a secret with no check says so instead of guessing', async () => {
  assert.equal(hasSecretCheck('lovense_developer_token'), false);
  const r = await runSecretCheck('lovense_developer_token', 'abc');
  assert.equal(r.status, 'unsure');
});

test('an Ollama Cloud key is checked with a POST to its who-am-I, not the open model list', async () => {
  let seen: { url: string; method?: string; auth?: string } | null = null;
  const impl = async (url: string, init: { method?: string; headers: Record<string, string> }) => {
    seen = { url, method: init.method, auth: init.headers.Authorization };
    return { status: 401, ok: false, text: async () => '{"error":"invalid credentials"}' };
  };
  const r = await runSecretCheck('ollama_api_key', 'bad-key', impl);
  assert.equal(r.status, 'rejected');
  assert.deepEqual(seen, { url: 'https://ollama.com/api/me', method: 'POST', auth: 'Bearer bad-key' });
});
