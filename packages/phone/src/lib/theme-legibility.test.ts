// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Accent words and quiet words read on their panel in every theme, by day and
// at night. Both used to fall under 4.5 to 1 on most palettes: the accent was
// the raw primary, and quiet words were muted text faded again with opacity.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTES } from './palettes.ts';
import { THEMES, flattenOver, paletteVars, panelBackdrops, resolveThemeColors, setLivePalette, themeInks, fitInk, type ThemeMode } from './theme.ts';
import { contrastRatio } from './bubble-look.ts';

const MODES: ThemeMode[] = ['light', 'dark'];

function hexOf(rgb: string): string {
  const m = rgb.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  if (!m) return rgb;
  return `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
}

test('every palette, both modes: accent words read at 4.5 to 1 on the panel, its wash and the page', () => {
  for (const p of PALETTES) {
    for (const mode of MODES) {
      const ink = paletteVars(p, mode)['--pal-accent-text'];
      for (const back of panelBackdrops(p, mode)) {
        assert.ok(contrastRatio(ink, back) >= 4.5, `${p.id} ${mode}: accent ink ${ink} on ${back} is ${contrastRatio(ink, back).toFixed(2)}`);
      }
    }
  }
});

test('every palette, both modes: quiet words read at 4.5 to 1 on the panel, its wash and the page', () => {
  for (const p of PALETTES) {
    for (const mode of MODES) {
      const ink = paletteVars(p, mode)['--pal-subtle-text'];
      for (const back of panelBackdrops(p, mode)) {
        assert.ok(contrastRatio(ink, back) >= 4.5, `${p.id} ${mode}: subtle ink ${ink} on ${back} is ${contrastRatio(ink, back).toFixed(2)}`);
      }
    }
  }
});

test('the one-color themes, both modes: accent and quiet words read on their solid panel', () => {
  for (const [id, theme] of Object.entries(THEMES)) {
    if (theme.palette || id === 'custom') continue;
    for (const mode of MODES) {
      const inks = themeInks(theme, mode);
      assert.ok(inks, `${id} ${mode} has inks`);
      setLivePalette(undefined, mode);
      const resolved = resolveThemeColors(theme[mode]);
      const panel = hexOf(flattenOver(resolved.panelBg, resolved.pageBg));
      assert.ok(contrastRatio(inks.accent, panel) >= 4.5, `${id} ${mode}: accent ink ${inks.accent} on ${panel}`);
      assert.ok(contrastRatio(inks.subtle, panel) >= 4.5, `${id} ${mode}: subtle ink ${inks.subtle} on ${panel}`);
    }
  }
});

test('the palette inks the page is given match the ones paletteVars publishes', () => {
  for (const p of PALETTES) {
    for (const mode of MODES) {
      const inks = themeInks(THEMES[`pal-${p.id}`], mode);
      const vars = paletteVars(p, mode);
      assert.deepEqual(inks, { accent: vars['--pal-accent-text'], subtle: vars['--pal-subtle-text'] });
    }
  }
});

test('an accent that already reads is left exactly as it was', () => {
  assert.equal(fitInk('#ffffff', '#000000', ['#000000']), '#ffffff');
  // A dark red on a dark panel is lifted toward the light text, not swapped for it.
  const lifted = fitInk('#9b1b30', '#eee4e2', ['#1b1214']);
  assert.notEqual(lifted, '#eee4e2');
  assert.ok(contrastRatio(lifted, '#1b1214') >= 4.5);
});

test('every theme carries the fitted ink hooks', () => {
  for (const theme of Object.values(THEMES)) {
    for (const mode of MODES) {
      assert.equal(theme[mode].accentInk, 'var(--aerie-accent-ink)');
      assert.equal(theme[mode].textSubtle, 'text-[var(--aerie-text-subtle)]');
    }
  }
});
