// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveSilenceCheckModel } from './silence-check.js';
import type { AerieConfig } from '../config.js';

function configWith(agent: Partial<AerieConfig['agent']>): AerieConfig {
  return { agent } as AerieConfig;
}

test('the pre-flight rides the Archivist\'s router model', () => {
  const config = configWith({ archivist_provider: 'anthropic', archivist_model: 'claude-haiku-5-5' });
  assert.deepEqual(resolveSilenceCheckModel(config), { provider: 'anthropic', model: 'claude-haiku-5-5' });
});

test('no Archivist, or one on Codex or the SDK, means no pre-flight', () => {
  assert.equal(resolveSilenceCheckModel(configWith({})), null);
  assert.equal(resolveSilenceCheckModel(configWith({ archivist_provider: 'codex', archivist_model: 'gpt-5.6-terra' })), null);
  assert.equal(resolveSilenceCheckModel(configWith({ archivist_provider: 'sdk', archivist_model: 'claude-haiku-5-5' })), null);
});
