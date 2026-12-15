// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * The memory map's own colors. Each
 * companion's lights default to the color the house already gives them; the memories nobody owns default to a warm
 * white. The picks live on this phone only and change nothing anywhere else in the house.
 *
 * `mapInk.shared` is read at draw time by every look, so a look painted once (the slice, the silk, the relief) has to
 * be drawn again when it changes; the map remounts its canvas on a change of colors for that reason.
 */
export const DEFAULT_SHARED_INK = '#ece6da';
export const mapInk = { shared: DEFAULT_SHARED_INK };

export interface MapColors { companions: Record<string, string>; shared?: string }

const KEY = 'aerie.map.colors';
const HEX = /^#[0-9a-f]{6}$/i;

export function cleanMapColors(raw: unknown): MapColors {
  const out: MapColors = { companions: {} };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { companions?: unknown; shared?: unknown };
  if (r.companions && typeof r.companions === 'object') {
    for (const [slug, hex] of Object.entries(r.companions as Record<string, unknown>)) {
      if (/^[a-z0-9-]{1,60}$/.test(slug) && typeof hex === 'string' && HEX.test(hex)) out.companions[slug] = hex;
    }
  }
  if (typeof r.shared === 'string' && HEX.test(r.shared)) out.shared = r.shared;
  return out;
}

export function loadMapColors(): MapColors {
  try { return cleanMapColors(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return { companions: {} }; }
}

export function saveMapColors(colors: MapColors): void {
  try { localStorage.setItem(KEY, JSON.stringify(colors)); } catch { /* the picks just don't outlive the page */ }
}

/** A short stamp of the picks, for keying a canvas so it repaints when they change. */
export function mapColorsKey(colors: MapColors): string {
  return [colors.shared ?? '', ...Object.entries(colors.companions).sort().map(([s, h]) => `${s}${h}`)].join('|');
}
