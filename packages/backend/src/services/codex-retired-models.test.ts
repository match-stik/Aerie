// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentCodexModel } from './codex-retired-models.js';
import { CODEX_MODELS } from './model-catalog.js';

test('a retired Codex model is asked for by the name Codex gives in its place', () => {
  assert.equal(currentCodexModel('gpt-5.6-sol'), 'gpt-6.2-sol');
  assert.equal(currentCodexModel('gpt-5.6-terra'), 'gpt-6.1-terra');
});

test('every other model is left alone, Luna 5.6 and an unknown one included', () => {
  for (const id of ['gpt-5.6-luna', 'gpt-6-astra', 'gpt-6.1-terra', 'something-new', 'constructor']) {
    assert.equal(currentCodexModel(id), id);
  }
});

test('the built-in list offers nothing that has retired', () => {
  assert.deepEqual(CODEX_MODELS.map((m) => m.id).filter((id) => currentCodexModel(id) !== id), []);
});
