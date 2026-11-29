// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Firewall Breach's worlds, and the block colours each one fits to them palette.
import { test } from 'node:test';
import assert from 'node:assert';
import { contrastRatio, type Paint } from './arcade-kit';
import { WORLDS, WORLD_KEY, worldFor } from './breach-worlds';
import { blockEdge, colorDistance, hexPaint, hpTones, solidTone, toHex } from './breach-tones';

const night: Paint = {
  page: '#101018', surface: '#1a1a26', velvet: '#2a1f3a', primary: '#8b7cff', secondary: '#c06a8a',
  glow: '#9fd7ff', spark: '#ffcf6b', text: '#f2f0ff', light: false,
};
const day: Paint = {
  page: '#f6f1e7', surface: '#fffaf0', velvet: '#e8dccb', primary: '#b4572e', secondary: '#6c8a5a',
  glow: '#e9a35a', spark: '#d4793a', text: '#2b2420', light: true,
};
const greyNight: Paint = { ...night, primary: '#9a9a9a', secondary: '#9a9a9a', velvet: '#222222' };
const greyDay: Paint = { ...day, primary: '#555555', secondary: '#555555', velvet: '#dddddd' };
// A theme that hands its colours over as rgb() and hsl().
const funny: Paint = { ...night, page: 'rgb(12, 20, 30)', primary: 'hsl(160, 70%, 45%)', glow: 'rgba(120, 200, 255, 0.9)' };

test('two worlds, the Server first, each with its own best; the Server keeps the old one', () => {
  assert.deepStrictEqual(WORLDS.map((w) => w.id), ['server', 'cathedral']);
  assert.strictEqual(worldFor('server').bestKey, 'firewall_breach_best');
  assert.strictEqual(new Set(WORLDS.map((w) => w.bestKey)).size, WORLDS.length);
  assert.ok(!WORLDS.some((w) => w.bestKey === WORLD_KEY));
});

test('a saved pick comes back, and anything else is the Server', () => {
  assert.strictEqual(worldFor('cathedral').id, 'cathedral');
  assert.strictEqual(worldFor(null).id, 'server');
  assert.strictEqual(worldFor('moon').id, 'server');
});

test('every world has words for every power-up', () => {
  for (const w of WORLDS) {
    for (const k of ['split', 'width', 'pierce', 'overclock'] as const) assert.ok(w.power[k], `${w.id} has no name for ${k}`);
    assert.ok(w.lost(3).includes('3'));
  }
});

test('block colours stay apart and stand out from the backdrop, light theme and dark', () => {
  for (const raw of [night, day, greyNight, greyDay, funny]) {
    const p = hexPaint(raw);
    for (const place of WORLDS) {
      const world = place.make();
      const behind = world.behind(p);
      const tones = hpTones(p, behind, world.look);
      assert.strictEqual(tones.length, 4);
      // At night the glass itself reads at 3 to 1. By day the block is pale,
      // like their notes, so its edge carries it at 3 to 1 and the fill only has
      // to sit apart from the backdrop.
      const light = p.light;
      tones.forEach((t, i) => {
        assert.match(t, /^#[0-9a-f]{6}$/i);
        if (light) {
          assert.ok(contrastRatio(blockEdge(t, behind), behind) >= 3, `${place.id}, ${raw.page}: hp ${i + 1}'s edge is lost on ${behind}`);
          assert.ok(contrastRatio(t, behind) >= 1.25, `${place.id}, ${raw.page}: hp ${i + 1} (${t}) melts into ${behind}`);
        } else {
          assert.ok(contrastRatio(t, behind) >= 3, `${place.id}, ${raw.page}: hp ${i + 1} (${t}) is lost on ${behind}`);
        }
      });
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          assert.ok(colorDistance(tones[i], tones[j]) > 40, `${place.id}, ${raw.page}: hp ${i + 1} and ${j + 1} look alike (${tones[i]}, ${tones[j]})`);
        }
      }
      const solid = solidTone(p, behind);
      assert.ok(contrastRatio(solid, behind) >= 2, `${place.id}: the solid block is lost`);
    }
  }
});

test('palette colours in any form come out as plain hex', () => {
  assert.strictEqual(toHex('#abc', '#000000'), '#aabbcc');
  assert.strictEqual(toHex('rgb(255, 0, 10)', '#000000'), '#ff000a');
  assert.strictEqual(toHex('rgb(255 0 10 / 50%)', '#000000'), '#ff000a');
  assert.strictEqual(toHex('hsl(0, 100%, 50%)', '#000000'), '#ff0000');
  assert.strictEqual(toHex('var(--x)', '#123456'), '#123456');
  const p = hexPaint(funny);
  for (const v of [p.page, p.primary, p.glow]) assert.match(v, /^#[0-9a-f]{6}$/);
});
