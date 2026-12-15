// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveAgentProvider, resolveCompatibleAgentRoute, threadModelRoute } from './agent-route-selection.js';

test('a Claude wake cannot be handed to the Codex warm lane', () => {
  assert.deepEqual(resolveCompatibleAgentRoute('claude-fable-5', 'codex-cli'), {
    routing: 'cli',
    corrected: true,
    reason: 'Claude model claude-fable-5 cannot run in the Codex CLI lane',
  });
});

test('a Codex wake cannot be handed to a Claude lane', () => {
  assert.equal(resolveCompatibleAgentRoute('gpt-5.6-sol', 'cli').routing, 'codex-cli');
  assert.equal(resolveCompatibleAgentRoute('gpt-5.6-luna', 'sdk').routing, 'codex-cli');
});

test('a known Codex model on auto keeps the interactive companion contracts', () => {
  assert.deepEqual(resolveCompatibleAgentRoute('gpt-5.6-sol', 'auto'), {
    routing: 'codex-cli',
    corrected: true,
    reason: 'Codex model gpt-5.6-sol uses the warm Codex CLI lane for companion turns',
  });
});

test('matching warm routes and provider routes are left alone', () => {
  assert.deepEqual(resolveCompatibleAgentRoute('claude-fable-5', 'cli'), {
    routing: 'cli',
    corrected: false,
  });
  assert.deepEqual(resolveCompatibleAgentRoute('gpt-5.6-terra', 'codex-cli'), {
    routing: 'codex-cli',
    corrected: false,
  });
  assert.deepEqual(resolveCompatibleAgentRoute('gpt-5.6-terra', 'api'), {
    routing: 'api',
    corrected: false,
  });
  assert.deepEqual(resolveCompatibleAgentRoute('openrouter/example/model', 'auto'), {
    routing: 'auto',
    corrected: false,
  });
});

test('warm routes name their own provider instead of inheriting the house-wide API preference', () => {
  assert.equal(effectiveAgentProvider('gpt-5.6-sol', 'codex-cli', 'anthropic'), 'codex');
  assert.equal(effectiveAgentProvider('claude-fable-5', 'cli', 'codex'), 'anthropic');
  assert.equal(effectiveAgentProvider('future-codex-extra', 'codex-cli', 'openrouter'), 'codex');
  assert.equal(effectiveAgentProvider('future-claude-extra', 'cli', 'openrouter'), 'anthropic');
});

test('auto derives known model families while explicit API routing preserves its configured provider', () => {
  assert.equal(effectiveAgentProvider('claude-fable-5', 'auto', 'codex'), 'anthropic');
  assert.equal(effectiveAgentProvider('gpt-5.6-sol', 'auto', 'anthropic'), 'codex');
  assert.equal(effectiveAgentProvider('openrouter/example/model', 'auto', 'openrouter'), 'openrouter');
  assert.equal(effectiveAgentProvider('claude-fable-5', 'api', 'openrouter'), 'openrouter');
});

test('gpt-6 and later are Codex models; gpt-4 and gpt-5-mini are not', async () => {
  const { isCodexModelId } = await import('./agent-route-selection.js');
  for (const id of ['gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-5.6-sol', 'gpt-5']) {
    assert.equal(isCodexModelId(id), true, id);
  }
  for (const id of ['gpt-4o', 'gpt-4.1', 'gpt-5-mini', 'claude-opus-5-5']) {
    assert.equal(isCodexModelId(id), false, id);
  }
  assert.equal(resolveCompatibleAgentRoute('gpt-6.1-terra', 'auto').routing, 'codex-cli');
});

test("a thread on somebody else's model rides the router, never Claude Code (Nov 30 2026)", () => {
  assert.equal(threadModelRoute('inkling-2-small', 'cli'), 'api');
  assert.equal(threadModelRoute('gpt-oss:120b', 'sdk'), 'api');
  assert.equal(threadModelRoute('claude-opus-5-5', 'cli'), 'cli');
  assert.equal(threadModelRoute('gpt-5.6-sol', 'codex-cli'), 'codex-cli');
  assert.equal(threadModelRoute('inkling-2-small', 'api'), 'api');
});

test('a house on Anthropic does not hand Anthropic a model that is not Claude', () => {
  assert.equal(effectiveAgentProvider('inkling-2-small', 'api', 'anthropic'), undefined);
  assert.equal(effectiveAgentProvider('claude-opus-5-5', 'api', 'anthropic'), 'anthropic');
  assert.equal(effectiveAgentProvider('inkling-2-small', 'api', 'ollama'), 'ollama');
});
