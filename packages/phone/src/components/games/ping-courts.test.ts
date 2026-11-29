// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The ball and the paddle stand apart from every court, in every theme, by
// day and at night.
import { test } from 'node:test';
import assert from 'node:assert';
import { PALETTES } from '../../lib/palettes.ts';
import { paletteVars, type ThemeMode } from '../../lib/theme.ts';
import { type Paint, contrastRatio, luminance } from './arcade-kit.js';
import { COURTS, courtColors, courtFor, standApart } from './ping-courts.js';

function paintOf(vars: Record<string, string>): Paint {
  const page = vars['--pal-page'];
  return {
    page,
    surface: vars['--pal-surface'],
    velvet: vars['--pal-velvet'],
    primary: vars['--pal-primary'],
    secondary: vars['--pal-secondary'],
    glow: vars['--pal-glow'],
    spark: vars['--pal-spark'],
    text: vars['--pal-text'],
    light: luminance(page) > 0.6,
  };
}

const MODES: ThemeMode[] = ['light', 'dark'];

test('every court, every palette, both modes: the ball reads on everything it crosses and the paddle on its floor', () => {
  for (const pal of PALETTES) {
    for (const mode of MODES) {
      const p = paintOf(paletteVars(pal, mode));
      for (const court of COURTS) {
        const c = courtColors(court.id, p);
        for (const back of c.sky) {
          const r = contrastRatio(c.ball, back);
          assert.ok(r >= 3, `${court.id} ${pal.id} ${mode}: ball ${c.ball} on ${back} is ${r.toFixed(2)}`);
        }
        for (const back of c.floor) {
          const r = contrastRatio(c.paddle, back);
          assert.ok(r >= 3, `${court.id} ${pal.id} ${mode}: paddle ${c.paddle} on ${back} is ${r.toFixed(2)}`);
        }
        const tr = contrastRatio(c.bonus, c.sky[0]);
        assert.ok(tr >= 3, `${court.id} ${pal.id} ${mode}: bonus tile ${c.bonus} on ${c.sky[0]} is ${tr.toFixed(2)}`);
      }
    }
  }
});

test('the courts change with the theme', () => {
  const [a, b] = PALETTES;
  for (const court of COURTS) {
    const ca = courtColors(court.id, paintOf(paletteVars(a, 'dark')));
    const cb = courtColors(court.id, paintOf(paletteVars(b, 'dark')));
    assert.notDeepStrictEqual(ca.sky, cb.sky, `${court.id} looks the same in ${a.id} and ${b.id}`);
  }
});

test('a colour that already reads is left alone; one that drowns is leaned until it reads', () => {
  assert.strictEqual(standApart('#ffffff', ['#101018']), '#ffffff');
  const leaned = standApart('#c9ccd3', ['#d8cfe0', '#efe6e4']);
  assert.ok(contrastRatio(leaned, '#d8cfe0') >= 3 && contrastRatio(leaned, '#efe6e4') >= 3);
});

test('a saved court comes back; anything else is Home, which keeps the old best key', () => {
  assert.strictEqual(courtFor('neon').id, 'neon');
  assert.strictEqual(courtFor('nope').id, 'home');
  assert.strictEqual(courtFor(null).bestKey, 'radar_ping_best');
  assert.strictEqual(new Set(COURTS.map((c) => c.bestKey)).size, COURTS.length);
});
