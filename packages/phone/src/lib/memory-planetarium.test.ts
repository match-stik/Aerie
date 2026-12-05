// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { camera, direction, figure, makeHeavens } from './memory-planetarium';

const companions = [{ slug: 'a', name: 'A', color: '#cc6633' }, { slug: 'b', name: 'B', color: '#3366cc' }, { slug: 'c', name: 'C', color: '#9944ee' }];
const stars = Array.from({ length: 400 }, (_, i) => ({
  star: { key: 'm' + i, owner: i % 4 === 3 ? null : ['a', 'b', 'c'][i % 4], title: 't' + i, glow: (i % 7) / 7, anchored: false },
  color: '#ffffff',
}));
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

test('every memory is in the sky, above the ground, and a companion\'s sit in his own region', () => {
  const sky = makeHeavens(stars, companions);
  assert.equal(sky.pins.length, stars.length);
  for (const pin of sky.pins) {
    assert.ok(pin.alt >= 0 && pin.alt <= 90, 'above the horizon');
    if (!pin.star.owner) continue;
    const mine = sky.regions[['a', 'b', 'c'].indexOf(pin.star.owner)];
    const nearest = sky.regions.reduce((best, r) => turn(r.az, pin.az) < turn(best.az, pin.az) ? r : best);
    assert.equal(nearest, mine, 'nearer his own region than anyone else\'s');
  }
});

test('the camera puts what you look at in the middle, east to the right of north, and nothing behind you', () => {
  for (const [az, alt] of [[0, 30], [120, 10], [250, 70]]) {
    const cam = camera({ az, alt, fov: 70 }, 400, 800), d = direction(az, alt), p = cam.at(d.x, d.y, d.z)!;
    assert.ok(Math.abs(p.x - 200) < 1e-6 && Math.abs(p.y - 400) < 1e-6);
    const behind = direction(az + 180, -alt);
    assert.equal(cam.at(behind.x, behind.y, behind.z), null);
  }
  const north = camera({ az: 0, alt: 0, fov: 70 }, 400, 800), east = direction(20, 0), up = direction(0, 20);
  assert.ok(north.at(east.x, east.y, east.z)!.x > 200, 'east is to the right when facing north');
  assert.ok(north.at(up.x, up.y, up.z)!.y < 400, 'up is up');
});

test('a picked memory\'s links join into a figure: one line each, every one connected', () => {
  const sky = makeHeavens(stars, companions);
  const [picked, ...rest] = sky.pins.slice(0, 7);
  const lines = figure(picked, rest);
  assert.equal(lines.length, rest.length);
  const reached = new Set([picked.star.key]);
  for (const [from, to] of lines) { assert.ok(reached.has(from.star.key), 'each line starts from the figure so far'); reached.add(to.star.key); }
  assert.equal(reached.size, 7);
});

test('pointing the phone reads where its back points, and does not flip as it passes upright', async () => {
  const { phoneLook } = await import('../components/MemoryPlanetariumCanvas');
  const close = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;
  assert.ok(close(phoneLook(0, 90, 0).alt, 0) && close(phoneLook(0, 90, 0).az, 0), 'upright, facing north: the horizon to the north');
  assert.ok(close(phoneLook(0, 0, 0).alt, -90), 'flat on its back: looking at the floor');
  assert.ok(phoneLook(0, 120, 0).alt > 20, 'tipped back: looking up');
  assert.ok(close(phoneLook(90, 90, 0).az, 270), 'turned a quarter anticlockwise: facing west');
  let last = phoneLook(30, 80, 0).az;
  for (let beta = 80; beta <= 100; beta += 1) {
    const az = phoneLook(30, beta, 0).az;
    assert.ok(Math.abs(((az - last + 540) % 360) - 180) < 2, `no jump round the sky at beta ${beta}`);
    last = az;
  }
});
