// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plainInferenceError } from './router.js';

test('a paid-plan refusal reads as one plain sentence (Nov 30 2026)', () => {
  const body = '{"error":{"message":"Add usage credits or subscribe and save up to 66%: https://ollama.com/plans","type":"api_error"}}';
  assert.equal(plainInferenceError('ollama', 'glm-5.2', 402, body), "glm-5.2 needs a paid Ollama plan; this account's plan doesn't include it. Pick another model for this thread.");
});

test('anything else keeps the status and the provider words for the log', () => {
  assert.match(plainInferenceError('ollama', 'x', 500, 'boom'), /Inference error \(ollama\/x\) 500: boom/);
  assert.match(plainInferenceError('openrouter', 'y', 401, ''), /turned the key away/);
});
