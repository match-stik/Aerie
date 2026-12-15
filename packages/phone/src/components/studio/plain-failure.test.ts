// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { plainFailure } from './use-studio-state';

test('a refusal reads plainly in the Didn\'t paint list', () => {
  assert.equal(plainFailure('OpenArt generation failed: [openai] 400 Your request was rejected by the safety system.'), "The painter's safety filter said no.");
  assert.equal(plainFailure('OpenArt openart_generate_image: {"error":"The input was rejected as invalid. Revise ... openart_model_form_get"}'), 'The painter would not take the request as sent.');
  assert.equal(plainFailure(''), 'No reason given.');
  assert.equal(plainFailure('OpenArt generation failed: something odd'), 'something odd');
});
