// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// With a password set, a request on a loopback Host still meets the
// cross-site check: a page in a browser on this machine can post to
// localhost with the login cookie attached (outside re-check, Nov 24 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../config.js';
import { csrfProtection } from './csrf.js';

const dir = mkdtempSync(join(tmpdir(), 'aerie-csrf-token-'));
const yamlPath = join(dir, 'aerie.yaml');
writeFileSync(yamlPath, 'auth:\n  password: "a test password"\nserver:\n  port: 3002\n');
loadConfig(yamlPath);

// The phone reads aerie_csrf and echoes it; it has to keep arriving.
function cookiesFor(headers: Record<string, string>): string[] {
  const set: string[] = [];
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const req = { method: 'POST', path: '/api/x', headers: lower, get: (h: string) => lower[h.toLowerCase()], secure: false } as never;
  const res = { status() { return this; }, json() { return this; }, cookie(name: string, value: string) { set.push(`${name}=${value}`); return this; } } as never;
  csrfProtection(req, res, () => {});
  return set;
}

test('a signed-in post from the phone gets a fresh signed token', () => {
  const [one] = cookiesFor({ host: 'aerie.example', cookie: 'aerie_session=abc', 'sec-fetch-site': 'same-origin' });
  assert.match(one, /^aerie_csrf=[0-9a-f]{64}\.[0-9a-f]{64}$/);
  const [two] = cookiesFor({ host: 'aerie.example', cookie: 'aerie_session=abc; aerie_csrf=old', 'x-csrf-token': 'old', 'sec-fetch-site': 'same-origin' });
  assert.notEqual(two, one, 'reissued every time');
});

test('no token for loopback tools, or for a request with no session', () => {
  assert.deepEqual(cookiesFor({ host: 'localhost:3003', cookie: 'aerie_session=abc' }), []);
  assert.deepEqual(cookiesFor({ host: 'aerie.example' }), []);
});
