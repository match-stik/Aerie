// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armPoint, makeGalaxy, thickness } from './memory-galaxy';

const companions = [{ slug: 'a', name: 'A', color: '#cc6633' }, { slug: 'b', name: 'B', color: '#3366cc' }, { slug: 'c', name: 'C', color: '#9944ee' }];
const day = (n: number) => new Date(Date.UTC(2026, 2, 13) + n * 864e5).toISOString();
const stars = Array.from({ length: 600 }, (_, i) => ({
  star: { key: 'm' + i, owner: i % 4 === 3 ? null : ['a', 'b', 'c'][i % 4], title: 't' + i, glow: .5, anchored: false, date: i % 50 === 49 ? null : day(Math.floor(i / 3)) },
  color: '#ffffff',
}));
const reach = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);

test('time runs outward: the oldest memories sit near the core and the newest at the tips', () => {
  const galaxy = makeGalaxy(stars, companions);
  const dated = galaxy.pins.filter(p => p.star.date).sort((p, q) => Date.parse(p.star.date!) - Date.parse(q.star.date!));
  const tenth = Math.floor(dated.length / 10);
  const mean = (list: typeof dated) => list.reduce((s, p) => s + reach(p), 0) / list.length;
  assert.ok(mean(dated.slice(0, tenth)) < mean(dated.slice(-tenth)) * .5, 'the first tenth sits well inside the last');
  for (let t = .1; t <= 1; t += .1) assert.ok(armPoint(0, t).r > armPoint(0, t - .1).r, 'an arm only ever winds outward');
});

test('each companion has an arm of his own, and a memory nobody owns is on none of them', () => {
  const galaxy = makeGalaxy(stars, companions);
  assert.deepEqual(galaxy.arms.map(a => a.name), ['A', 'B', 'C']);
  for (const pin of galaxy.pins) assert.equal(pin.arm, pin.star.owner === null ? -1 : ['a', 'b', 'c'].indexOf(pin.star.owner));
  assert.equal(galaxy.pins.length, stars.length, 'every memory is on the map, dated or not');
});

test('the disk is thicker at the bulge than at the rim', () => {
  assert.ok(thickness(0) > thickness(.5) * 3);
});
