// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Constellation map, apart from drawing it: the shapes the house sends,
// the colours each kind of star wears, and a small force layout. Kept free of
// React and the DOM so it can be tested, and free of a graph library so the
// phone carries nothing new.

export type StarKind = 'memory' | 'dream' | 'journal' | 'self_knowledge';
export type LineKind = 'similar' | 'became' | 'source' | 'recalled_together';

export interface Star {
  key: string;
  kind: StarKind;
  id: string;
  owner: string | null;
  title: string;
  text: string;
  date: string | null;
  glow: number;
  anchored: boolean;
  tag: string | null;
}
export interface Line { a: string; b: string; kind: LineKind; weight: number }
export interface Companion { slug: string; name: string; color: string | null }
export interface Sky { nodes: Star[]; links: Line[]; companions: Companion[]; trimmed: number }

/** A star's place and drift while the layout settles. */
export interface Body { x: number; y: number; vx: number; vy: number; fixed?: boolean }

/** The constellation's own palette: Cortex is the person's (orange, the centre), dreams
 *  violet, self-knowledge gold, a journal entry its writer's colour. */
export const STAR_COLORS: Record<StarKind, string> = {
  memory: '#f08a3c',
  dream: '#9b7bff',
  journal: '#8fa3b8',
  self_knowledge: '#e2b84b',
};
/** Used when a companion has no colour of their own on file. */
const FALLBACK_OWNERS = ['#c8463d', '#3b5f99', '#3f9b7a', '#b25aa8'];

export const KIND_LABELS: Record<StarKind, string> = {
  memory: 'Cortex memories',
  dream: 'Dreams',
  journal: 'Journal',
  self_knowledge: 'Self-knowledge',
};

/** What a line means, in words for the detail panel. */
export const LINE_WORDS: Record<LineKind, string> = {
  similar: 'resembles',
  became: 'was filed as',
  source: 'taught',
  recalled_together: 'came up with',
};
export const LINE_LABELS: Record<LineKind, string> = {
  similar: 'Resemblance',
  became: 'Filed to Cortex',
  source: 'Truth learned',
  recalled_together: 'Recalled together',
};

export function ownerColor(owner: string | null, companions: Companion[]): string | null {
  if (!owner) return null;
  const i = companions.findIndex(c => c.slug === owner);
  if (i < 0) return FALLBACK_OWNERS[0];
  return companions[i].color || FALLBACK_OWNERS[i % FALLBACK_OWNERS.length];
}

/** Fill and ring for a star. A journal entry wears its writer's colour; a
 *  dream or a truth keeps its kind's colour with its writer as the ring. */
export function starPaint(star: Star, companions: Companion[]): { fill: string; ring: string | null } {
  const owner = ownerColor(star.owner, companions);
  if (star.kind === 'journal') return { fill: owner ?? STAR_COLORS.journal, ring: null };
  return { fill: STAR_COLORS[star.kind], ring: owner };
}

export function starRadius(star: Star): number {
  return 3.5 + 5 * Math.sqrt(Math.max(0, Math.min(1, star.glow)));
}

/** How a star's brightness reads in words. */
export function glowWords(star: Star): string {
  if (star.kind === 'dream') return star.anchored ? 'Anchored' : `${Math.round(star.glow * 100)}% vivid`;
  if (star.kind === 'self_knowledge') return `Heat ${Math.round(star.glow * 100)}%`;
  if (star.kind === 'memory') return star.glow > 0.7 ? 'Often recalled' : star.glow > 0.4 ? 'Sometimes recalled' : 'Quiet';
  return '';
}

const REST: Record<LineKind, number> = { became: 34, source: 40, similar: 70, recalled_together: 90 };

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

/** Where a star starts: the same place every time for the same key, so the
 *  sky does not rearrange itself on every visit. */
export function seedBodies(stars: Star[], keep: Map<string, Body> = new Map()): Map<string, Body> {
  const bodies = new Map<string, Body>();
  const spread = 40 + Math.sqrt(stars.length) * 28;
  for (const star of stars) {
    const old = keep.get(star.key);
    if (old) { bodies.set(star.key, { ...old, vx: 0, vy: 0 }); continue; }
    const angle = hash(star.key) * Math.PI * 2;
    const r = spread * Math.sqrt(hash(`${star.key}#r`));
    bodies.set(star.key, { x: Math.cos(angle) * r, y: Math.sin(angle) * r, vx: 0, vy: 0 });
  }
  return bodies;
}

/**
 * One step of the layout: stars push apart, lines pull their ends to a rest
 * length that depends on what the line means, and a light pull keeps the sky
 * centred. Returns how much moved, so the caller knows when to stop.
 */
export function stepLayout(bodies: Map<string, Body>, lines: Line[], alpha: number): number {
  const list = [...bodies.values()];
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const p = list[i];
    for (let j = i + 1; j < n; j++) {
      const q = list[j];
      let dx = q.x - p.x, dy = q.y - p.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) { dx = 0.1; dy = 0.1; d2 = 0.02; }
      if (d2 > 160000) continue; // too far to matter
      const f = (900 * alpha) / d2;
      p.vx -= dx * f; p.vy -= dy * f;
      q.vx += dx * f; q.vy += dy * f;
    }
  }
  for (const line of lines) {
    const p = bodies.get(line.a), q = bodies.get(line.b);
    if (!p || !q) continue;
    const dx = q.x - p.x, dy = q.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
    const strength = line.kind === 'similar' ? 0.04 + 0.06 * line.weight : 0.08;
    const f = ((d - REST[line.kind]) / d) * strength * alpha;
    p.vx += dx * f; p.vy += dy * f;
    q.vx -= dx * f; q.vy -= dy * f;
  }
  let moved = 0;
  for (const b of list) {
    b.vx -= b.x * 0.004 * alpha;
    b.vy -= b.y * 0.004 * alpha;
    if (b.fixed) { b.vx = 0; b.vy = 0; continue; }
    b.vx *= 0.6; b.vy *= 0.6;
    b.x += b.vx; b.y += b.vy;
    moved += Math.abs(b.vx) + Math.abs(b.vy);
  }
  return n ? moved / n : 0;
}

/** Scale and offset that fit every star in a box, with a margin. */
export function fitView(bodies: Iterable<Body>, width: number, height: number, margin = 32): { scale: number; x: number; y: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of bodies) {
    minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x);
    minY = Math.min(minY, b.y); maxY = Math.max(maxY, b.y);
  }
  if (!Number.isFinite(minX)) return { scale: 1, x: width / 2, y: height / 2 };
  const w = Math.max(40, maxX - minX), h = Math.max(40, maxY - minY);
  const scale = Math.max(0.2, Math.min(2.5, Math.min((width - margin * 2) / w, (height - margin * 2) / h)));
  return { scale, x: width / 2 - ((minX + maxX) / 2) * scale, y: height / 2 - ((minY + maxY) / 2) * scale };
}

/** The star under a point in world coordinates, nearest first, within reach. */
export function starAt(stars: Star[], bodies: Map<string, Body>, x: number, y: number, reach: number): Star | null {
  let best: Star | null = null;
  let bestD = Infinity;
  for (const star of stars) {
    const b = bodies.get(star.key);
    if (!b) continue;
    const d = Math.hypot(b.x - x, b.y - y) - starRadius(star);
    if (d < reach && d < bestD) { best = star; bestD = d; }
  }
  return best;
}

/** The phone opens on one star's neighbourhood: the newest dream that has a
 *  link, or else the best connected star. */
export function defaultFocus(sky: Sky): string | null {
  const degree = new Map<string, number>();
  for (const l of sky.links) {
    degree.set(l.a, (degree.get(l.a) ?? 0) + 1);
    degree.set(l.b, (degree.get(l.b) ?? 0) + 1);
  }
  const linked = sky.nodes.filter(n => degree.has(n.key));
  const dream = linked.filter(n => n.kind === 'dream').sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0];
  if (dream) return dream.key;
  return linked.sort((a, b) => (degree.get(b.key)! - degree.get(a.key)!))[0]?.key ?? null;
}

/** Stars and lines that exist by a given day, for the timeline. */
export function visibleBy<T extends { date: string | null; key: string }>(stars: T[], lines: Line[], until: number | null): { stars: T[]; lines: Line[] } {
  if (until === null) return { stars, lines };
  const shown = stars.filter(s => !s.date || new Date(s.date).getTime() <= until);
  const keys = new Set(shown.map(s => s.key));
  return { stars: shown, lines: lines.filter(l => keys.has(l.a) && keys.has(l.b)) };
}
