// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { everydayLifeGuard } from './rules.js';

test('their person\'s everyday life is guarded wherever somebody else can read, and not in their own DM', () => {
  assert.equal(everydayLifeGuard(null, true, 'Sam'), '', 'their own DM carries nothing extra');
  for (const [guild, owner] of [['g1', true], ['g1', false], [null, false]] as const) {
    const guard = everydayLifeGuard(guild, owner, 'Sam');
    assert.match(guard, /never say where they live or work/);
    assert.match(guard, /schedule/);
    assert.match(guard, /Sam/);
  }
  assert.match(everydayLifeGuard('g1', false, '  '), /your person/, 'a house with no name set still gets the guard');
});
