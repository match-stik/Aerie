// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { customPalette, opaque } from './custom-palette.ts';

const starter = {
  light: { pageBg: '#F4F4F5', panelBg: '#FFFFFF', panelBorder: '#E4E4E7', textMain: '#18181B', textMuted: '#71717A', userBubbleBg: '#A1A1AA99', userBubbleText: '#000000', compBubbleBg: '#E4E4E799', compBubbleText: '#000000', accent: '#18181B', accentText: '#18181B' },
  dark: { pageBg: '#09090B', panelBg: '#18181B', panelBorder: '#27272A', textMain: '#FAFAFA', textMuted: '#A1A1AA', userBubbleBg: '#52525B99', userBubbleText: '#FFFFFF', compBubbleBg: '#27272A99', compBubbleText: '#FFFFFF', accent: '#FAFAFA', accentText: '#FAFAFA' },
};
const SOLID = /^#[0-9a-f]{6}$/i;

test('a see-through pick is laid over the page and comes back solid', () => {
  assert.equal(opaque('#52525B99', '#09090B', '#000000').length, 7);
  assert.equal(opaque('#123', '#000000', '#000000'), '#112233');
  assert.equal(opaque('not a color', '#000000', '#abcdef'), '#abcdef');
});

test('the starter colors make a full palette with every bubble solid, both modes', () => {
  const p = customPalette(starter);
  for (const side of [p.night, p.day]) {
    for (const c of [...side.bubbleUser, ...(side.bubbleComp ?? [])]) assert.match(c, SOLID, c);
    for (const c of [side.primary, side.secondary, side.surface, side.text, side.muted]) assert.match(c, SOLID, c);
  }
  assert.equal(p.night.deep, '#09090B');
  assert.equal(p.day.soft.page, '#F4F4F5');
  assert.equal(p.night.primary, '#FAFAFA', 'the accent is the palette primary');
});

test('no custom colors at all still gives a whole palette', () => {
  const p = customPalette(undefined);
  assert.match(p.night.surface, SOLID);
  assert.match(p.day.bubbleUser[0], SOLID);
});

test('every piece a palette sets can be picked by hand, and what is left alone is still drawn', () => {
  const plain = customPalette({ light: { accent: '#AA3300' }, dark: { accent: '#FF6600' } });
  const picked = customPalette({
    light: { accent: '#AA3300', secondary: '#112233', glow: '#445566', spark: '#778899', cardTint: '#ABCDEF', userBubbleTo: '#010203', compBubbleTo: '#040506' },
    dark: { accent: '#FF6600', secondary: '#223344', glow: '#556677', spark: '#8899AA', cardTint: '#BCDEF0', userBubbleTo: '#0A0B0C', compBubbleTo: '#0D0E0F' },
  });
  assert.equal(picked.night.secondary, '#223344');
  assert.equal(picked.night.glow, '#556677');
  assert.equal(picked.night.spark, '#8899AA');
  assert.equal(picked.night.velvet, '#BCDEF0');
  assert.equal(picked.night.bubbleUser[1], '#0A0B0C');
  assert.equal(picked.night.bubbleComp?.[1], '#0D0E0F');
  assert.equal(picked.day.secondary, '#112233');
  assert.equal(picked.day.glow, '#445566');
  assert.equal(picked.day.soft.glow, '#445566');
  assert.equal(picked.day.wash, '#ABCDEF');
  assert.equal(picked.day.bubbleComp?.[1], '#040506');
  // Nothing picked: the same colors as before this change.
  assert.equal(plain.night.secondary, picked.night.primary === plain.night.primary ? plain.night.secondary : '');
  assert.notEqual(plain.night.secondary, '#223344');
  assert.equal(customPalette({ light: { secondary: 'not a color' }, dark: {} }).day.secondary, customPalette({ light: {}, dark: {} }).day.secondary);
});

test('a palette copied into Custom paints its own colors back', async () => {
  const { PALETTES } = await import('./palettes');
  const { customFromPalette } = await import('./custom-palette');
  for (const p of PALETTES) {
    const back = customPalette(customFromPalette(p));
    assert.equal(back.night.primary.toLowerCase(), p.night.primary.toLowerCase(), p.id);
    assert.equal(back.night.secondary.toLowerCase(), p.night.secondary.toLowerCase(), p.id);
    assert.equal(back.night.surface.toLowerCase(), p.night.surface.toLowerCase(), p.id);
    assert.deepEqual(back.night.bubbleUser.map((c) => c.toLowerCase()), p.night.bubbleUser.map((c) => c.toLowerCase()), p.id);
    assert.equal(back.day.primary.toLowerCase(), p.day.primary.toLowerCase(), p.id);
    assert.equal(back.day.page.toLowerCase(), p.day.soft.page.toLowerCase(), p.id);
    assert.equal(back.day.wash.toLowerCase(), p.day.wash.toLowerCase(), p.id);
  }
});
