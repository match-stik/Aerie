// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detailBlend, guideLights, indexLightLinks, lightHome, lightNeighbourhood } from './memory-light-volume';
import { facing, rotate } from './sky3d';
import type { Line } from './constellation';

test('both light volumes have stable positions that rotate to face the viewer', () => {
  for (const look of ['lightGlobe', 'lightBrain'] as const) {
    for (let i = 0; i < 300; i++) {
      const key = 'memory:' + i;
      const home = lightHome(look, key, i % 5 - 1);
      assert.deepEqual(home, lightHome(look, key, i % 5 - 1));
      const { yaw, pitch } = facing(home);
      const centered = rotate(home, yaw, pitch);
      assert.ok(Math.hypot(centered.x, centered.y) < 1e-8 && centered.z > 0);
      if (look === 'lightGlobe') assert.ok(Math.abs(Math.hypot(home.x, home.y, home.z) - 1) < 1e-8);
    }
  }
});
test('top and side are projections of the same divided light brain, including its smaller hindbrain', () => {
  const dots = guideLights('lightBrain').map(d => d.home);
  const upper = dots.filter(p => p.y > .12);
  assert.ok(upper.length > 250 && upper.every(p => Math.abs(p.z) >= .025));
  assert.ok(dots.some(p => p.y < -.7 && p.x > .25));
  const span = (axis: 'x' | 'y' | 'z') => Math.max(...dots.map(p => p[axis])) - Math.min(...dots.map(p => p[axis]));
  assert.ok(span('x') > span('z') * 1.4);
  // In plan view the vertical screen coordinate is the separation of hemispheres.
  assert.ok(upper.every(p => Math.abs(rotate(p, 0, Math.PI / 2).y + p.z) < 1e-8));
});
test('orb branches preserve real filtered links, second hops, cycles and lone memories', () => {
  const link = (a: string, b: string, weight: number): Line => ({ a, b, weight, kind: 'similar' });
  const links = [link('a','b',.9), link('b','a',.3), link('a','c',.6), link('b','d',.7),
    link('c','d',.5), link('d','too-far',1), link('a','filtered',1), link('a','a',1)];
  const index = indexLightLinks(new Set(['a','b','c','d','too-far','alone']), links);
  const near = lightNeighbourhood('a', index);
  assert.deepEqual([...near.positions.keys()], ['a','b','c','d']);
  assert.equal(near.closest, 'b');
  assert.equal(near.edges.length, 4);
  assert.ok(near.edges.some(e => e.cross));
  assert.ok(near.edges.every(e => links.some(l => (e.a === l.a && e.b === l.b) || (e.a === l.b && e.b === l.a))));
  assert.equal(lightNeighbourhood('alone', index).edges.length, 0);
  assert.deepEqual(lightNeighbourhood('a', indexLightLinks(new Set(index.keys()), [...links].reverse())), near);
});
test('zoom blends continuously from overview to branches and reverses on the same curve', () => {
  const blend = [1, 1.8, 2, 2.4, 2.8, 3.3, 3.4, 7].map(detailBlend);
  assert.equal(blend[0], 0); assert.equal(blend.at(-1), 1);
  assert.deepEqual(blend, [...blend].sort((a,b) => a-b));
  assert.ok(detailBlend(2.4) > 0 && detailBlend(2.4) < 1);
  assert.ok(Math.abs(detailBlend(3.399) - 1) < .00001);
});
