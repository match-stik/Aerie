// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import type { Companion, Star } from './constellation';
import { hash } from './sky3d';
import type { LightLook } from './memory-light-volume';

// Each word capitalised,
// and the spiral named for what it became.
export const MAP_LOOKS = { relief: 'Relief Atlas', threads: 'Woven Threads', spiral: 'Spiral Galaxy', globe: 'Constellation', lightGlobe: 'Light Globe', lightBrain: 'Light Brain' } as const;
/** The looks drawn flat on a page. The Relief atlas is terrain on the table (memory-terrain.ts) and
 *  the Time spiral is a galaxy on the same table (memory-galaxy.ts). */
export type Study = Exclude<keyof typeof MAP_LOOKS, 'globe' | 'relief' | 'spiral' | LightLook>;
export interface Point { x: number; y: number }
export interface StudyStar { star: Star; color: string }
export interface Pin extends Point, StudyStar { priority: number }
export interface Lane { name: string; color: string; center: Point; angle: number }
export interface Scene { look: Study; lanes: Lane[]; pins: Pin[]; byKey: Map<string, Pin> }
export const TAU = Math.PI * 2;
export const SHARED_INK = '#ece6da';

// The same curves locate both the ink and the memories that belong on it.
export function threadPoint(angle: number, t: number, strand = 0): Point {
  const s = t * 2 - 1;
  const bend = .14 * Math.sin(s * 4.6) + .05 * Math.sin(s * 7);
  // A hank pinches tight where it crosses another and fans wide between.
  const spread = (.01 + .08 * Math.sin(s * 4.2) ** 2) * strand;
  const cross = bend + spread;
  // Each ribbon's middle sits a little off the page's, by its own angle, so the three cross each
  // other in different places instead of all in one knot.
  const cx = .52 + .075 * Math.cos(angle * 2 + .6), cy = .5 + .075 * Math.sin(angle * 3 + .2);
  return {
    x: cx + .76 * s * Math.cos(angle) - cross * Math.sin(angle),
    y: cy + .76 * s * Math.sin(angle) + cross * Math.cos(angle),
  };
}

// Fold the small overhang back onto its terrace instead of coalescing several
// distinct pins into one straight line on the edge of the canvas.
function foldEdge(value: number): number {
  if (value < .025) return .05 - value;
  if (value > .975) return 1.95 - value;
  return value;
}

export function makeScene(look: Study, stars: readonly StudyStar[], companions: readonly Companion[]): Scene {
  const lanes = companions.map((companion, index) => {
    const angle = -2.24 + index * TAU / companions.length;
    const distance = companions.length === 1 ? .11 : .36;
    return {
      name: companion.name, color: companion.color || SHARED_INK, angle,
      center: { x: .49 + distance * Math.cos(angle), y: .51 + distance * Math.sin(angle) },
    };
  });
  const ownerIndex = new Map(companions.map((c, i) => [c.slug, i]));
  const pins = stars.map(({ star, color }) => {
    const laneIndex = ownerIndex.get(star.owner ?? '');
    const lane = laneIndex === undefined ? undefined : lanes[laneIndex];
    const u = hash(star.key), v = hash(star.key + '#position');
    // A shared memory sits at a crossing, between the companions' strands.
    const angle = lane?.angle ?? lanes[Math.floor(v * lanes.length) % (lanes.length || 1)]?.angle ?? -.8;
    const p = threadPoint(angle, lane ? .17 + .66 * u : .44 + .12 * u, v * 2 - 1);
    // Edge territories can continue offscreen, but every memory must be reachable.
    const x = foldEdge(p.x), y = foldEdge(p.y);
    return { star, color, x, y, priority: star.glow + (star.anchored ? .3 : 0) + .2 * u };
  }).sort((a, b) => b.priority - a.priority || a.star.key.localeCompare(b.star.key));
  return { look, lanes, pins, byKey: new Map(pins.map(p => [p.star.key, p])) };
}
