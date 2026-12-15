// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPixelSticker, pixelScale } from './PixelSticker.tsx';

test('only the pixel pack draws with hard pixels', () => {
  assert.equal(isPixelSticker('pixel_slime1'), true);
  assert.equal(isPixelSticker('wren_hu'), false);
  assert.equal(isPixelSticker(undefined), false);
});

test('a pixel sticker grows by a whole number, as big as fits in 200', () => {
  assert.equal(pixelScale(61, 64), 3); // 192 tall
  assert.equal(pixelScale(48, 50), 4); // 200 tall
  assert.equal(pixelScale(300, 300), 1); // never shrinks below its own size
  assert.equal(pixelScale(0, 0), 1);
});
