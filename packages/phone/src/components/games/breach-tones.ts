// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Firewall Breach's colours, worked out from them palette.
//
// A block's colour says how many hits it has left, so the four colours have
// to stay apart from each other and stand out from the backdrop in a light
// theme and a dark one. They are their theme's own accents, kept vivid and
// lightened or darkened in their own hue until they read on the backdrop at
// 3 to 1, the line for shapes.
import { type Paint, contrastRatio, luminance, mixHex, readableInk } from './arcade-kit';
import { fitChroma, hexToOklch, oklchToHex } from '../../lib/note-colors';

type Rgb = [number, number, number];

/** Read #rgb, #rrggbb(aa), rgb() or hsl() into channels 0 to 255, or null. */
export function toRgb(color: string): Rgb | null {
  const c = (color ?? '').trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(c);
  if (m) return [0, 1, 2].map((i) => parseInt(m![1][i] + m![1][i], 16)) as Rgb;
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(c);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  m = /^rgba?\(([^)]*)\)$/.exec(c);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3);
    if (parts.length < 3) return null;
    const v = parts.map((s) => (s.endsWith('%') ? (parseFloat(s) / 100) * 255 : parseFloat(s)));
    if (v.some((x) => !Number.isFinite(x))) return null;
    return v.map((x) => Math.round(Math.max(0, Math.min(255, x)))) as Rgb;
  }
  m = /^hsla?\(([^)]*)\)$/.exec(c);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3);
    if (parts.length < 3) return null;
    const h = parseFloat(parts[0]);
    const s = parseFloat(parts[1]) / 100;
    const l = parseFloat(parts[2]) / 100;
    if (![h, s, l].every(Number.isFinite)) return null;
    return toRgb(hslToHex(h, s, l));
  }
  return null;
}

function hex(rgb: Rgb): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** Any colour the palette may hold, as #rrggbb (so the kit's mixing works on it). */
export function toHex(color: string, fallback: string): string {
  const rgb = toRgb(color);
  return rgb ? hex(rgb) : fallback;
}

/** Them paint with every colour as #rrggbb. A theme can hand over rgb() or hsl(), which mixHex can't blend. */
export function hexPaint(p: Paint): Paint {
  const page = toHex(p.page, '#0d0d14');
  const primary = toHex(p.primary, '#8b7cff');
  return {
    page,
    surface: toHex(p.surface, page),
    velvet: toHex(p.velvet, primary),
    primary,
    secondary: toHex(p.secondary, primary),
    glow: toHex(p.glow, primary),
    spark: toHex(p.spark, primary),
    text: toHex(p.text, '#ffffff'),
    light: p.light,
  };
}

export function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return hex([f(0), f(8), f(4)]);
}

/** How a world wants its blocks: how vivid, and how light on a dark or a light backdrop. */
export interface ToneLook { sat: number; dark: number; light: number }

// Where a hit count goes when their own colours run out (two of them too alike,
// or a grey theme): round the wheel from them primary, as the old wall did.
const TURNS: Record<number, number> = { 4: 0, 3: 300, 2: 180, 1: 120 };

/**
 * A grey (or a slate, a charcoal): its channels sit close together. Read off
 * the channels rather than HSL saturation, which calls a near-black slate
 * like #1f2937 well saturated.
 */
function greyish(color: string): boolean {
  const c = toRgb(color) ?? [0, 0, 0];
  return Math.max(...c) - Math.min(...c) < 34;
}

/** A gold or yellow, by OKLCH hue: the colours that go olive when pushed toward green. */
function goldHue(color: string): boolean {
  const o = hexToOklch(toHex(color, '#000000'));
  return !!o && o.c > 0.025 && o.h > 65 && o.h < 115;
}

/** Each hit count's nudge in lightness, as the notes do for their roles, so the four are not one flat step. */
const ROLE_DL: Record<number, number> = { 4: 0, 3: 0.035, 2: -0.03, 1: 0.015 };

/** How far apart two block colours must sit to read as different blocks. */
const APART = 44;

/**
 * One of them accents, worked the way them sticky notes are: in OKLCH, where
 * equal lightness looks equally light whatever the hue, so a yellow and a
 * navy land at the same brightness and nothing turns to mud. The accent keeps
 * its own hue and most of its own chroma (a muted theme stays muted), takes a
 * block's lightness for a dark or a light backdrop, and only steps lighter at
 * night or darker by day as far as reading at 3 to 1 needs. `shift` nudges
 * the lightness and `turn` the hue a little, for telling two alike apart.
 */
export function vivid(color: string, behind: string, look: ToneLook, shift = 0, turn = 0, soft = false): string {
  const bg = toHex(behind, '#000000');
  const dark = luminance(bg) < 0.5;
  const hex = toHex(color, '#8b7cff');
  const src = hexToOklch(hex) ?? { l: 0.6, c: 0.1, h: 280 };
  const grey = greyish(hex);
  // By day the accent keeps its own strength and close to its own lightness
  //. Night, which they like, is unchanged.
  // `soft` is a block by day: pale like the night glass, the way their notes
  // are pale paper, with its dark edge doing the reading instead of its fill.
  const nightC = Math.min(0.17, Math.max(0.035, src.c * 0.85 * (0.8 + look.sat * 0.3)));
  const C = grey
    ? src.c
    : dark || soft
      ? nightC
      : Math.min(0.19, Math.max(0.035, src.c));
  const H = (((src.h + turn) % 360) + 360) % 360;
  let L = (dark ? 0.75 : soft ? 0.8 : Math.min(0.64, Math.max(0.5, src.l))) + shift;
  const ratio = !dark && soft ? 1.3 : 3;
  const at = (x: number) => {
    const l = Math.max(0.2, Math.min(0.95, x));
    // A gold made darker goes olive at the same hue; a real dark gold is
    // amber, so the darker a gold sits the further it leans toward orange.
    let h = H;
    if (!grey && h > 65 && h < 112 && l < 0.84) h -= (h - 58) * Math.min(1, (0.84 - l) / 0.24) * 0.85;
    return oklchToHex(l, fitChroma(l, C, h), h);
  };
  for (let i = 0; i < 24 && contrastRatio(at(L), bg) < ratio; i++) L += dark ? 0.02 : -0.02;
  return at(L);
}

/**
 * The block colours, indexed by hits left minus one (so [0] is a one-hit
 * block). They are their theme's own four accents: the toughest
 * is them primary, then them secondary, glow and spark, each made vivid on the
 * backdrop. Where two of theirs are too alike to tell apart, that one block goes
 * a step round the wheel, lighter or darker, or halfway to another of them
 * accents, and only turns right round the wheel when none of that will do.
 */
export function hpTones(p: Paint, behind: string, look: ToneLook): string[] {
  const bg = toHex(behind, p.page);
  const dark = luminance(bg) < 0.5;
  const own: Record<number, string> = {
    4: toHex(p.primary, '#8b7cff'),
    3: toHex(p.secondary, p.primary),
    2: toHex(p.glow, p.primary),
    1: toHex(p.spark, p.primary),
  };
  const [h, s] = rgbToHsl(toRgb(own[4]) ?? [139, 124, 255]);
  const grey = [4, 3, 2, 1].every((hp) => greyish(own[hp]));
  // By day the block is soft and its edge carries it; at night the fill does.
  const v = (c: string, sh = 0, tu = 0) => vivid(c, bg, look, sh, tu, !dark);
  const fit = (c: string) => (dark ? readableInk(c, bg, 3) : c);
  const chosen: Record<number, string> = {};
  for (const hp of [4, 3, 2, 1]) {
    const taken = Object.values(chosen);
    const apart = (c: string) => taken.every((t) => colorDistance(t, c) > APART);
    const away = dark ? 1 : -1;
    const turned = (deg: number) => v(hslToHex(h + deg, Math.max(0.35, s), 0.5));
    const candidates = grey
      ? [hslToHex(h, Math.min(s, 0.18), dark ? 0.5 + (hp - 1) * 0.14 : 0.86 - (hp - 1) * 0.08)]
      : [
        v(own[hp], ROLE_DL[hp]),
        // A small step round the wheel keeps it in them family. Never from a
        // gold toward green, and never a blend of two of them colours: gold
        // and blue mixed is exactly the olive they named.
        v(own[hp], ROLE_DL[hp], -24),
        ...(goldHue(own[hp]) ? [] : [v(own[hp], ROLE_DL[hp], 24)]),
        v(own[hp], 0.1 * away),
        v(own[hp], 0, -44),
        ...(goldHue(own[hp]) ? [] : [v(own[hp], 0, 44)]),
        v(own[hp], 0.2 * away),
        // Their own colours at every lightness that still reads, before any other hue.
        ...[own[hp], own[4], own[3]].flatMap((c) => [-0.14, 0.08, 0.16, 0.24].map((d) => v(c, d * away))),
        turned(TURNS[hp]),
        turned(TURNS[hp] + 30),
      ];
    const pick = candidates.map(fit).find(apart);
    chosen[hp] = pick ?? fit(candidates[candidates.length - 1]);
  }
  return [chosen[1], chosen[2], chosen[3], chosen[4]];
}

/**
 * The ball's colours on a light backdrop, where a white ball vanishes. The plain ball takes
 * whichever of them spark, glow and secondary carries the most colour, so a
 * dull spark (Dragon Ink's is a taupe) doesn't make a brown dot; the pierce
 * ball takes the next one.
 */
export function dayBalls(p: Paint, look: ToneLook): { plain: string; pierce: string } {
  const ranked = [p.spark, p.glow, p.secondary]
    .map((c) => ({ c, chroma: hexToOklch(toHex(c, '#000000'))?.c ?? 0 }))
    .sort((a, b) => b.chroma - a.chroma);
  return {
    plain: vivid(ranked[0].c, p.page, look, 0.12),
    pierce: vivid(ranked[1].c, p.page, look, 0.12),
  };
}

/**
 * The edge round a block. At night a shade darker than the glass, as it
 * always was. By day the block is pale, so the edge is the same colour taken
 * dark, firm enough to read on the backdrop at 3 to 1 (the line for shapes).
 */
export function blockEdge(tone: string, behind: string): string {
  const bg = toHex(behind, '#000000');
  if (luminance(bg) < 0.5) return mixHex(tone, '#000000', 0.4);
  const o = hexToOklch(toHex(tone, '#888888')) ?? { l: 0.5, c: 0.05, h: 0 };
  let L = 0.46;
  const at = (x: number) => oklchToHex(x, fitChroma(x, Math.min(0.14, o.c * 1.3), o.h), o.h);
  for (let i = 0; i < 20 && contrastRatio(at(L), bg) < 3; i++) L -= 0.02;
  return at(L);
}

/** A block that never breaks: stone or steel, plainly not one of the coloured ones. */
export function solidTone(p: Paint, behind: string): string {
  const bg = toHex(behind, p.page);
  const dark = luminance(bg) < 0.5;
  const stone = mixHex(bg, dark ? '#ffffff' : '#000000', dark ? 0.32 : 0.38);
  return readableInk(mixHex(stone, toHex(p.text, '#ffffff'), 0.1), bg, 2);
}

/** Ink for marks drawn on a block of this colour (the hit pips, the cracks). */
export function inkOn(tone: string): string {
  return luminance(tone) > 0.55 ? '#14141c' : '#ffffff';
}

/** Distance between two colours, 0 to about 441, for telling them apart. */
export function colorDistance(a: string, b: string): number {
  const x = toRgb(a) ?? [0, 0, 0];
  const y = toRgb(b) ?? [0, 0, 0];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
