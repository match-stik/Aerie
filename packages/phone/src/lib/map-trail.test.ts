// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_TRAIL, keepOnMap, stepAhead, stepBack, visit } from './map-trail';

test('following links leaves a way back, and stepping back leaves a way forward', () => {
  let trail = visit(EMPTY_TRAIL, null, 'a');
  assert.deepEqual(trail, EMPTY_TRAIL, 'the first memory has nowhere to go back to');
  trail = visit(trail, 'a', 'b');
  trail = visit(trail, 'b', 'c');
  assert.deepEqual(trail, { back: ['a', 'b'], ahead: [] });
  assert.equal(stepAhead(trail, 'c'), null);
  const one = stepBack(trail, 'c')!;
  assert.equal(one.to, 'b');
  const two = stepBack(one.trail, 'b')!;
  assert.equal(two.to, 'a');
  assert.deepEqual(two.trail, { back: [], ahead: ['b', 'c'] });
  assert.equal(stepBack(two.trail, 'a'), null, 'nothing before the start');
  const forward = stepAhead(two.trail, 'a')!;
  assert.equal(forward.to, 'b');
  assert.deepEqual(forward.trail, { back: ['a'], ahead: ['c'] });
});
test('a new choice forgets the way forward, the same memory changes nothing, and closing forgets it all', () => {
  const back = stepBack({ back: ['a', 'b'], ahead: [] }, 'c')!.trail;
  assert.deepEqual(visit(back, 'b', 'z'), { back: ['a', 'b'], ahead: [] });
  assert.equal(visit(back, 'b', 'b'), back);
  assert.deepEqual(visit(back, 'b', null), EMPTY_TRAIL);
});
test('a memory filtered off the map drops out of the trail', () => {
  const trail = { back: ['a', 'gone', 'b'], ahead: ['gone', 'c'] };
  assert.deepEqual(keepOnMap(trail, k => k !== 'gone'), { back: ['a', 'b'], ahead: ['c'] });
  assert.equal(keepOnMap(trail, () => true), trail);
});
