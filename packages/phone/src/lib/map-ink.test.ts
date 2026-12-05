// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMapColors, mapColorsKey } from './map-ink.ts';

test('only whole hex colors for real-looking slugs are kept', () => {
  const c = cleanMapColors({ companions: { bran: '#ff8800', wren: 'navy', '../x': '#000000' }, shared: '#abcdef' });
  assert.deepEqual(c, { companions: { bran: '#ff8800' }, shared: '#abcdef' });
  assert.deepEqual(cleanMapColors('junk'), { companions: {} });
});

test('the key changes when a pick changes, and not otherwise', () => {
  const a = mapColorsKey({ companions: { bran: '#ff8800', cael: '#7c3aed' } });
  assert.equal(a, mapColorsKey({ companions: { cael: '#7c3aed', bran: '#ff8800' } }));
  assert.notEqual(a, mapColorsKey({ companions: { bran: '#ff8801', cael: '#7c3aed' } }));
});
