// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import { MAX_LIGHTS, castLights, normalHex, waterAt, zoneFor } from './deep-world.js';
import { luminance } from './arcade-kit.js';
import { WORLDS } from './glide-worlds.js';

test('the sea gets deeper as the levels climb: shallows, twilight, midnight', () => {
  assert.deepStrictEqual([1, 2, 3, 5, 6, 8].map(zoneFor), [0, 0, 1, 1, 2, 2]);
});

test('a companion colour is read as #rrggbb, short hex spelled out, anything else left to the palette', () => {
  assert.strictEqual(normalHex('#FF9A57'), '#FF9A57');
  assert.strictEqual(normalHex(' #abc '), '#aabbcc');
  assert.strictEqual(normalHex('rgb(1,2,3)'), null);
  assert.strictEqual(normalHex(null), null);
});

test('the lights are the house\'s own companions, in order, at most three', () => {
  assert.deepStrictEqual(castLights(['#ff6a1a', null, '#b388ff', '#123456']), ['#ff6a1a', null, '#b388ff']);
  assert.strictEqual(castLights(['#111111', '#222222', '#333333', '#444444', '#555555']).length, MAX_LIGHTS);
  assert.deepStrictEqual(castLights([]), []);
});

const tidewaterNight = {
  page: '#001B23', surface: '#002B36', velvet: '#073642', primary: '#2AA198', secondary: '#268BD2',
  glow: '#9DA3E3', spark: '#CB4B16', text: '#EEE8D5', light: false,
};
const tidewaterDay = {
  page: '#DCE5E5', surface: '#EEF2F2', velvet: '#DDEDEE', primary: '#1E7F78', secondary: '#1F6FA8',
  glow: '#3E518A', spark: '#CB4B16', text: '#073642', light: true,
};

test('the water darkens all the way down, by night and by day', () => {
  for (const p of [tidewaterNight, tidewaterDay]) {
    const mid = (d: number) => {
      const w = waterAt(p, d);
      return (luminance(w.top) + luminance(w.bottom)) / 2;
    };
    assert.ok(mid(0) > mid(1), `shallows lighter than twilight (${p.light ? 'day' : 'night'})`);
    assert.ok(mid(1) > mid(2), `twilight lighter than midnight (${p.light ? 'day' : 'night'})`);
    assert.ok(mid(0.5) < mid(0) && mid(0.5) > mid(1), 'between zones it blends');
  }
});

test('Signal Glide offers the rooftops and the deep', () => {
  assert.deepStrictEqual(WORLDS.map((w) => w.id), ['rooftops', 'deep']);
});

test('a house with more companions than lights still swims: the fourth one cannot stop the run', async () => {
  const { deepWorld } = await import('./deep-world.js');
  // Them house gained a fourth companion (a Letta test, Nov 27 2026), and the
  // lights reached for a fourth that was never made: the glide froze at the
  // third clean pass. Five colours here, one of them unreadable.
  const world = deepWorld(() => ({ self: '#ffb46a', lights: ['#e85d04', '#1e3a5f', '#7c3aed', '#10b981', 'not-a-colour'] }));
  const noop = () => {};
  const ctx = new Proxy({}, {
    get: (_t, key) => (key === 'createRadialGradient' || key === 'createLinearGradient')
      ? () => ({ addColorStop: (_o: number, c: string) => { if (!/^#|^rgba?\(/.test(c)) throw new SyntaxError(`bad colour ${c}`); } })
      : noop,
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const paint = { page: '#101418', surface: '#161b20', velvet: '#1d2228', primary: '#6a9a77', secondary: '#4c7a8a', glow: '#9fc7b1', spark: '#d8a657', text: '#e6e2d3', light: false };
  for (let f = 0; f < 400; f++) {
    world.step(2, [], { level: 4, streak: 5, gliderY: 220, playing: true });
    if (f % 20 === 0) { world.drawBackdrop(ctx, paint); world.drawGlider(ctx, 64, 220, 0, paint); }
  }
});
