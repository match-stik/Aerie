// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextLengthFromShow, routerContextWindow, routerReading } from './router-context-reading.js';

test('reads context_length under any family prefix', () => {
  assert.equal(contextLengthFromShow({ model_info: { 'inkling2.context_length': 1048576, 'general.architecture': 'x' } }), 1048576);
  assert.equal(contextLengthFromShow({ model_info: {} }), null);
  assert.equal(contextLengthFromShow(null), null);
});

test('asks Ollama for a model it does not know, once', async () => {
  let calls = 0;
  const fake = (async () => { calls++; return new Response(JSON.stringify({ model_info: { 'beam.context_length': 131072 } })); }) as typeof fetch;
  assert.equal(await routerContextWindow('test-beam-x', 'https://ollama.example/', fake), 131072);
  assert.equal(await routerContextWindow('test-beam-x', 'https://ollama.example/', fake), 131072);
  assert.equal(calls, 1);
});

test('a model nobody can size gives no reading, not a guess', async () => {
  assert.equal(await routerContextWindow('test-unknown-y'), null);
  assert.equal(routerReading({ model: 'm', contextWindow: null, contextTokens: 500, inputTokens: 500, outputTokens: 10 }), null);
});

test('the reading is the prompt over the window', () => {
  const r = routerReading({ model: 'inkling-2-small', contextWindow: 1_000_000, contextTokens: 250_000, inputTokens: 250_000, outputTokens: 40 });
  assert.equal(r?.percentage, 25);
  assert.equal(r?.tokensUsed, 250_000);
});
