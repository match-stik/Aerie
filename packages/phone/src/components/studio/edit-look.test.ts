// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EDIT_LOOKS, PLAIN_LOOK, lookFilter, warmthTint, matchingLook } from './edit-look.ts';

test('the plain look changes nothing', () => {
  assert.equal(lookFilter(PLAIN_LOOK), 'brightness(100%) contrast(100%) saturate(100%) grayscale(0%) sepia(0%) hue-rotate(0deg)');
  assert.equal(warmthTint(0), null);
});

test('black and white is a whole grayscale, and Noir adds contrast to it', () => {
  const bw = EDIT_LOOKS.find(l => l.name === 'B&W')!.look;
  const noir = EDIT_LOOKS.find(l => l.name === 'Noir')!.look;
  assert.match(lookFilter(bw), /grayscale\(100%\)/);
  assert.equal(noir.grayscale, 100);
  assert.ok(noir.contrast > 100);
});

test('warm washes orange, cool washes blue, and the wash never goes past about a third', () => {
  const warm = warmthTint(100)!;
  const cool = warmthTint(-100)!;
  assert.match(warm.color, /255, 138/);
  assert.match(cool.color, /52, 122, 255/);
  assert.ok(warm.alpha <= 0.35 && cool.alpha <= 0.35);
  assert.equal(warmthTint(500)!.alpha, warm.alpha);
});

test('every named look is a whole look, and the sheet can tell which one is on', () => {
  for (const { name, look } of EDIT_LOOKS) {
    assert.deepEqual(Object.keys(look).sort(), Object.keys(PLAIN_LOOK).sort(), name);
    assert.equal(matchingLook(look), name);
  }
  assert.equal(matchingLook({ ...PLAIN_LOOK, brightness: 101 }), null);
});
