// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A pixel size is a shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSize } from './common.js';
import { closestAspect } from './openart.js';

test('a pixel size is kept as that size, not turned into a square', () => {
  assert.equal(resolveSize({ prompt: 'x', size: '1024x1536' } as never).apiSize, '1024x1536');
  assert.equal(resolveSize({ prompt: 'x', size: '1536×1024' } as never).apiSize, '1536x1024');
});

test('and OpenArt then picks the tall ratio for it', () => {
  assert.equal(closestAspect(['1:1', '3:2', '2:3', '16:9'], resolveSize({ prompt: 'x', size: '1024x1536' } as never).apiSize), '2:3');
});
