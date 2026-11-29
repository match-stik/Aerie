// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import { firstWreck, wreckLine } from './fleet-lounge';

test('no line before anything has gone down', () => {
  assert.strictEqual(wreckLine(firstWreck([])), null);
  assert.strictEqual(wreckLine(firstWreck([{ coordinate: 'A1', result: 'miss' }, { coordinate: 'C3', result: 'hit' }])), null);
});

test('the first sunk shot of the match is the first wreck, with its ship and square', () => {
  const shots = [
    { coordinate: 'A1', result: 'miss' as const },
    { coordinate: 'D4', result: 'sunk' as const, ship: 'Low Tide' },
    { coordinate: 'F6', result: 'sunk' as const, ship: 'Night Heron' },
  ];
  assert.deepStrictEqual(firstWreck(shots), { ship: 'Low Tide', coordinate: 'D4' });
  assert.strictEqual(wreckLine(firstWreck(shots)), 'First wreck · Low Tide · D4');
});

test('a sunk shot without a ship name still gives the square', () => {
  assert.strictEqual(wreckLine(firstWreck([{ coordinate: 'H8', result: 'sunk' }])), 'First wreck · H8');
});
