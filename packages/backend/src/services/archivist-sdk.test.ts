// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Archivist reads one pile and answers once. Its options are the whole
// contract: no tools, one turn, and never a compaction of what it was handed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { archivistSdkOptions } from './archivist-sdk.js';

test('the Archivist never auto-compacts the pile it was handed to read', () => {
  const options = archivistSdkOptions('claude-haiku-5-5', 'system', new AbortController());
  assert.equal(options.env?.DISABLE_AUTO_COMPACT, '1');
  // Windows spells it Path, and a copied environment keeps the spelling it found.
  const pathKey = Object.keys(options.env ?? {}).find((k) => k.toUpperCase() === 'PATH');
  assert.equal(pathKey && options.env?.[pathKey], process.env.PATH, 'the rest of the environment still reaches the CLI');
  assert.equal(options.maxTurns, 1);
  assert.deepEqual(options.allowedTools, []);
  assert.deepEqual(options.mcpServers, {});
  assert.equal(options.model, 'claude-haiku-5-5');
});

test('the plan road never carries an Anthropic key, so it cannot quietly bill the key', () => {
  process.env.ANTHROPIC_API_KEY = 'sk-ant-should-not-travel';
  try {
    const options = archivistSdkOptions('claude-haiku-5-5', 'system', new AbortController());
    assert.equal(options.env?.ANTHROPIC_API_KEY, undefined);
  } finally { delete process.env.ANTHROPIC_API_KEY; }
});
