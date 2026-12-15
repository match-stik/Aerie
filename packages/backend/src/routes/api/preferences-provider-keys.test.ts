// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Integrations → Providers wrote every model key except Ollama's into
// aerie.yaml as plain text, while the router read the sealed secrets store
// first. So a key saved there sat unencrypted in a file, and a newer key
// typed into the tab lost to an older one in the store without a word.
// Provider keys now go to the store, and a key left in the file moves there.
const HERE = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(HERE, 'preferences.ts'), 'utf-8');

test('no provider key is written into the config file', () => {
  assert.doesNotMatch(src, /parsed\.providers\.\w+\s*=\s*\{\s*api_key:/);
});

test('a provider key from the Providers tab goes to the secrets store', () => {
  assert.match(src, /setSecret\(`\$\{p\}_api_key`, value\)/);
  for (const p of ['openrouter', 'groq', 'xai', 'openai', 'huggingface', 'anthropic']) {
    assert.match(src, new RegExp(`'${p}'`), `${p} should be one of the stored providers`);
  }
});

test('a key changed on Providers no longer asks for a restart', () => {
  assert.doesNotMatch(src, /waitsForRestart\.push\('the provider settings'\)/);
});

test('the router reads the Anthropic key from the store too', () => {
  const router = readFileSync(join(HERE, '..', '..', 'services', 'router.ts'), 'utf-8');
  assert.match(router, /getSecret\('anthropic_api_key'\)/);
});
