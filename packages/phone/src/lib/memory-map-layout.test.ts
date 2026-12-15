// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeScene, type Study, type StudyStar } from './memory-map-layout';

const companions = [{ slug: 'a', name: 'A', color: '#f09a66' }, { slug: 'b', name: 'B', color: '#87afff' }];
function memory(key: string, owner: string | null, date: string | null): StudyStar {
  return { color: '#ece6da', star: { key, owner, date, id: key, title: key, text: '', kind: 'memory', anchored: false, tag: null, glow: .7 } };
}
const looks: Study[] = ['threads'];
test('all looks keep every real key, including shared memories and unknown owners', () => {
  const stars = [memory('one', 'a', '2026-11-01'), memory('two', null, null), memory('three', 'retired', 'old import')];
  for (const look of looks) {
    for (const owners of [companions, [], companions.slice(0, 1)]) {
      const scene = makeScene(look, stars, owners);
      assert.equal(scene.byKey.size, stars.length);
      assert.deepEqual(scene.pins, makeScene(look, [...stars].reverse(), owners).pins);
      for (const p of scene.pins) assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1);
      assert.equal(makeScene(look, [], owners).pins.length, 0);
    }
  }
});
