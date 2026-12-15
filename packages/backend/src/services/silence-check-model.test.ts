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

test('the answer is read from its last PROCEED or SKIP line, and anything unreadable goes ahead', async () => {
  const { readVerdict } = await import('./silence-check.js');
  assert.deepEqual(readVerdict('PROCEED: long quiet, no reason'), { proceed: true, reason: 'long quiet, no reason' });
  assert.deepEqual(readVerdict('Thinking first.\nskip - probably asleep'), { proceed: false, reason: 'probably asleep' });
  assert.deepEqual(readVerdict('SKIP: one\nPROCEED: two'), { proceed: true, reason: 'two' });
  const odd = readVerdict('maybe?');
  assert.equal(odd.proceed, true);
  assert.match(odd.reason, /^unparsed silence-check/);
});
