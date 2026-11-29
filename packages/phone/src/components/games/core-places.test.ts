// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Core Defense's places: the fire and the core it began as, the same night
// under the same rules, each with its own words, scene and best.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PLACES, PLACE_KEY, placeFor, uptimeName } from './core-places';
import { coreTones, virusTones } from './core-scene';
import { fireTones } from './hearth-scene';
import type { Paint } from './arcade-kit';

const paint: Paint = {
  page: '#101018', surface: '#1a1a26', velvet: '#2a1f3a', primary: '#8b7cff', secondary: '#c06a8a',
  glow: '#9fd7ff', spark: '#ffcf6b', text: '#f2f0ff', light: false,
};

test('there are two places, the core first (the game is named for it), each with its own id and best', () => {
  // The core is the second option when it's called Core Defense.
  assert.deepEqual(PLACES.map((p) => p.id), ['core', 'hearth']);
  assert.equal(new Set(PLACES.map((p) => p.bestKey)).size, PLACES.length);
  // The fire keeps the best it always had, so nobody loses a score.
  assert.equal(placeFor('hearth').bestKey, 'core_defense_best');
  assert.equal(PLACE_KEY, 'core_defense_place');
});

test('a saved pick that is missing or unknown falls back to the fire', () => {
  assert.equal(placeFor(null).id, 'hearth');
  assert.equal(placeFor(undefined).id, 'hearth');
  assert.equal(placeFor('orbital').id, 'hearth');
  assert.equal(placeFor('core').id, 'core');
});

test('the core counts uptime where the fire counts the night', () => {
  assert.equal(uptimeName(1), 'Boot');
  assert.equal(uptimeName(2), '1h up');
  assert.equal(uptimeName(10), '9h up');
  assert.equal(uptimeName(0), 'Boot');
  const core = placeFor('core');
  assert.equal(core.hour(3), '2h up');
  assert.equal(core.held(1), 'Boot clean');
  assert.equal(core.lost('2h up'), 'The core went down at 2h up');
  const fire = placeFor('hearth');
  assert.equal(fire.hour(1), 'Dusk');
  assert.equal(fire.held(5), 'Midnight held');
  assert.equal(fire.lost('Midnight'), 'The fire went out at Midnight');
});

test('every place makes a scene that fills the whole contract', () => {
  for (const place of PLACES) {
    const scene = place.make();
    for (const fn of ['tones', 'step', 'drawGround', 'drawFire', 'drawCreature', 'drawDark'] as const) {
      assert.equal(typeof scene[fn], 'function', `${place.id}.${fn}`);
    }
    // Stepping needs no canvas.
    for (let f = 1; f <= 120; f++) scene.step(f);
  }
});

test('the core runs cool and the viruses hot, both from them palette', () => {
  const hex = /^#[0-9a-f]{6}$/i;
  const core = coreTones(paint);
  for (const v of Object.values(core)) assert.match(v, hex);
  for (const v of Object.values(virusTones(paint))) assert.match(v, hex);
  assert.notDeepEqual(core, fireTones(paint));
  assert.deepEqual(placeFor('core').make().tones(paint), core);
  assert.deepEqual(placeFor('hearth').make().tones(paint), fireTones(paint));
});

test('each place names its own special move, so the core has no flare', () => {
  assert.deepEqual(placeFor('hearth').special, { name: 'Flare', icon: 'flame' });
  assert.deepEqual(placeFor('core').special, { name: 'Surge', icon: 'pulse' });
});

test('the virus kinds each wear a different colour from their theme', () => {
  const bodies = ['shade', 'moth', 'creep'].map((k) => virusTones(paint, k).body);
  assert.equal(new Set(bodies).size, 3);
});
