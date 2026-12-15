// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Relief atlas as terrain. Each companion is a wide, low rise of sheets cut like
// layered paper, with a shadow under every edge. A rise has a coastline of its own, a broken edge,
// and ledges of uneven width and thickness. A ledge runs wide and then sweeps into the level above,
// so two sheets stand as one tall wall for a stretch and part again further round, and
// every sheet is lit on the side facing the light and dark where it tucks under the next. Together the rises fill the frame and meet in dark valleys, and the memories
// nobody owns stand on the foothills. It lies on the shared table, so it spins and tips. Seen from
// straight above it is a contour map.
import type { Companion } from './constellation';
import { hash } from './sky3d';
import { TAU, projector, type TableHit, type TiltView } from './tilt-table';
import { mapInk } from './map-ink';

export { TAU };
/** Sheets on one rise, widest first. */
export const LEVELS = 12;
/** The height of an ordinary sheet, in table units: low, so the whole reads as a relief and not a peak. */
const STEP = .0066;
/** How far a rise's middle sits from the middle of the table when there is more than one. */
const AWAY = .44;
/** How wide a sheet of radius 1 runs across and down the table, before a rise's own size and lean. */
const REACH = { x: .38, y: .35 };
/** The fullest rise is this much bigger than a plain one, and an empty one this much smaller. */
const FULLEST = 1.08, EMPTIEST = .8;
/** The waves a coastline is made of: how many lobes round the rise, and how deep each can cut. Slow
 *  waves cut deepest, so a rise has a few big bays and headlands and a fine ragged edge on top. */
const WAVES = [[2, .085], [3, .1], [4, .06], [5, .055], [7, .036], [11, .024], [17, .012]] as const;
/** The broken edge on top of the waves: how deep a crag cuts, how many facets go round a rise, and
 *  how many bands of them there are foot to top. */
const CRAG = .05, FACETS = 84, BANDS = 3;
/** How much one facet may differ from the same facet a band higher. */
const CRAG_SHIFT = .35;
/** A sheet's radius at the foot of a rise, and how much of it the climb to the top uses up. */
const FOOT = 1, RUN = .92;
/** How far a sheet's own line may wander toward its neighbours, as a share of the ledge between
 *  them. Under a half, so two sheets' own lines can never cross. */
const WANDER = .44;
/** The slow waves one sheet wanders by: lobes round the rise and their share of the wander. The
 *  shares add up to one, so the wander never runs past its bound. */
const SWAY = [[1, .34], [2, .3], [3, .22], [5, .14]] as const;
/** The waves a ledge closes by: lobes round the rise and their share. Where they add up past
 *  SWEEP_FROM the ledge starts to narrow, and by SWEEP_SHUT the sheet above has run out to the
 *  wall of the one below, so the two stand as one tall wall for that stretch and part again
 *  further round. SLIVER is the share of the ledge always left, so no sheet reaches past the one
 *  under it. */
const SWEEP = [[2, .34], [3, .3], [5, .22], [7, .14]] as const;
const SWEEP_FROM = .1, SWEEP_SHUT = .46, SLIVER = .07, ARM = .4;
/** How much bigger than its sheet a shadow is cut. */
const CREASE = 1.018;
/** The wider, fainter shadow round the crease, so the dark gathers in a fold and thins out of it. */
const POOL = 1.05, POOL_INK = 'rgba(0,0,0,.24)', CREASE_INK = 'rgba(0,0,0,.52)';
/** How far a face goes toward the light on its lit side and toward the ground on its far side,
 *  and how far the wall under it goes toward the ground. */
const LIT = .4, DIM = .66, WALL = .78;
/** How far down the ledge below a sheet's slope runs, as a share of the ledge: the rest stays flat. */
const SLOPE = .5;
/** The slope's colours from the side turned away from the light to the side facing it: toward the
 *  ground when positive, toward the light when negative. */
const SLOPE_SHADES = [.6, .42, .24, .06] as const;
/** With no rise at all, everything is scattered this far out from the middle. */
const PLAIN = .45;
const SHARED_INK = '#ece6da';
/** The view the terrain opens on: looked down on more than across, the way a relief map is read. */
export const TERRAIN_HOME = { spin: 0, tilt: .6, zoom: 1.08 };

/** One wave of a coastline: lobes round the rise, depth, where it starts, and how it drifts as the rise climbs. */
export interface Wave { lobes: number; depth: number; phase: number; drift: number }
export interface Hill {
  name: string; color: string; x: number; y: number;
  /** Its own coastline, grown from the companion's slug, so it is the same on every visit and nobody else's. */
  waves: Wave[];
  /** The broken edge: one value per facet per band, FACETS wide and BANDS + 1 deep. */
  crags: number[];
  /** How far a sheet of radius 1 runs along the rise's own long and short ways, and which way it leans. */
  reachX: number; reachY: number; lean: number;
  /** Each sheet's own middle radius, widest first, unevenly spaced: wide shelves and tight bunches. */
  radii: number[];
  /** How high the top of each sheet stands, in table units: sheets are of uneven thickness. */
  lifts: number[];
  /** Where each of a sheet's own slow waves starts: SWAY.length phases a sheet. */
  sways: number[];
  /** Where each of the waves a ledge closes by starts: SWEEP.length phases for every sheet but the foot. */
  sweeps: number[];
}
export interface TerrainStar { star: { key: string; owner: string | null; title: string; glow: number; anchored: boolean }; color: string }
/** A memory on the terrain: where it stands on the table, how high, and on which sheet of which rise (-1 on open ground). */
export interface TerrainPin extends TerrainStar { x: number; y: number; lift: number; hill: number; level: number; priority: number }
/** One sheet in the order the whole terrain is painted: lowest first. */
export interface Sheet { hill: number; level: number; lift: number; below: number }
export interface Terrain { hills: Hill[]; sheets: Sheet[]; pins: TerrainPin[]; byKey: Map<string, TerrainPin> }
export interface TerrainNeighbour { other: string; weight: number }

/** A coastline of a rise's own, grown from a word (the companion's slug). */
export function coastline(word: string): Wave[] {
  return WAVES.map(([lobes, depth], i) => ({
    lobes, depth: depth * (.5 + .6 * hash(`${word}/depth${i}`)), phase: TAU * hash(`${word}/phase${i}`),
    // The coast may only drift gently on the way up. With these bounds it can never fold back on
    // itself, whatever word it is grown from, so a point further out is always lower.
    drift: (hash(`${word}/drift${i}`) * 2 - 1) * Math.min(.9, 2 / lobes),
  }));
}
/** The broken edge of a rise, grown from the same word: each facet keeps its character all the way
 *  up, shifting a little from band to band. */
export function crags(word: string): number[] {
  const out: number[] = [];
  for (let band = 0; band <= BANDS; band++) {
    for (let facet = 0; facet < FACETS; facet++) {
      const own = hash(`${word}/crag${facet}`) * 2 - 1, shift = hash(`${word}/crag${facet}/${band}`) * 2 - 1;
      out.push((own + CRAG_SHIFT * shift) / (1 + CRAG_SHIFT));
    }
  }
  return out;
}
/** Where the edge of every sheet sits in direction `angle`, widest first. A sheet keeps its own
 *  line, wandered a little toward the sheet below or above, and for a stretch here and there it
 *  runs out to the wall of the sheet below. It never passes it, so every sheet sits inside the one
 *  under it. */
export function sheetRadii(hill: Pick<Hill, 'radii' | 'sways' | 'sweeps'>, angle: number): number[] {
  const edges: number[] = [];
  for (let level = 0; level < LEVELS; level++) {
    let sway = 0;
    for (let i = 0; i < SWAY.length; i++) sway += SWAY[i][1] * Math.sin(SWAY[i][0] * angle + hill.sways[level * SWAY.length + i]);
    const here = hill.radii[level];
    const out = level ? hill.radii[level - 1] - here : here * .12;
    const inward = level < LEVELS - 1 ? here - hill.radii[level + 1] : here * .5;
    let radius = here + WANDER * sway * (sway > 0 ? out : inward);
    if (level) {
      let close = 0;
      for (let i = 0; i < SWEEP.length; i++) close += SWEEP[i][1] * Math.sin(SWEEP[i][0] * angle + hill.sweeps[(level - 1) * SWEEP.length + i]);
      const t = Math.min(1, Math.max(0, (close - SWEEP_FROM) / (SWEEP_SHUT - SWEEP_FROM)));
      // A small sheet near the top only runs out so far for its size, or it would grow arms.
      radius += Math.min((edges[level - 1] - radius) * (1 - SLIVER), here * ARM) * t * t * (3 - 2 * t);
    }
    edges.push(radius);
  }
  return edges;
}
/** Uneven ledges and uneven sheets, grown from a word (the companion's slug): where each sheet's
 *  own line sits, how high its top stands, the slow waves it wanders by, and the waves its ledge
 *  closes by. */
export function ledges(word: string): { radii: number[]; lifts: number[]; sways: number[]; sweeps: number[] } {
  // A few broad shelves among tight bunches: squaring the draw makes most ledges narrow and some wide.
  const widths = Array.from({ length: LEVELS - 1 }, (_, i) => .3 + 1.9 * hash(`${word}/ledge${i}`) ** 2);
  const across = widths.reduce((sum, w) => sum + w, 0);
  const radii = [FOOT];
  for (const w of widths) radii.push(radii[radii.length - 1] - RUN * w / across);
  const thick = Array.from({ length: LEVELS }, (_, i) => .5 + 1.3 * hash(`${word}/thick${i}`));
  const tall = thick.reduce((sum, t) => sum + t, 0);
  const lifts: number[] = [];
  for (const t of thick) lifts.push((lifts[lifts.length - 1] ?? 0) + LEVELS * STEP * t / tall);
  const sways = Array.from({ length: LEVELS * SWAY.length }, (_, i) => TAU * hash(`${word}/sway${i}`));
  const sweeps = Array.from({ length: (LEVELS - 1) * SWEEP.length }, (_, i) => TAU * hash(`${word}/sweep${i}`));
  return { radii, lifts, sways, sweeps };
}

/** How far the coast runs in direction `a` at this radius, as a share of a plain oval. */
function ripple(hill: Hill, a: number, radius: number): number {
  let r = 1;
  for (const w of hill.waves) r += w.depth * Math.sin(w.lobes * a + w.phase + w.drift * radius);
  // Straight runs between facets, not curves: a torn edge, not a worn one.
  const u = ((a / TAU) % 1 + 1) % 1 * FACETS, i = Math.floor(u) % FACETS, j = (i + 1) % FACETS, fu = u - Math.floor(u);
  const v = Math.max(0, Math.min(BANDS - 1e-9, radius / 1.2 * BANDS)), band = Math.floor(v), fv = v - band;
  const at = (b: number) => hill.crags[b * FACETS + i] * (1 - fu) + hill.crags[b * FACETS + j] * fu;
  return r + CRAG * (at(band) * (1 - fv) + at(band + 1) * fv);
}
/** A point on a rise, `radius` out from its middle in the direction `angle`. */
export function terracePoint(hill: Hill, angle: number, radius: number): { x: number; y: number } {
  const r = radius * ripple(hill, angle, radius);
  const u = Math.cos(angle) * r * hill.reachX, v = Math.sin(angle) * r * hill.reachY;
  const cos = Math.cos(hill.lean), sin = Math.sin(hill.lean);
  return { x: hill.x + u * cos - v * sin, y: hill.y + u * sin + v * cos };
}
/** Where the edge of one sheet sits in direction `angle`. */
export const sheetRadius = (hill: Hill, level: number, angle: number) => sheetRadii(hill, angle)[level];
/** A point on the edge of a sheet. */
export const sheetPoint = (hill: Hill, level: number, angle: number) => terracePoint(hill, angle, sheetRadius(hill, level, angle));

/** How many of a rise's sheets lie under a point of the table: 0 on open ground. */
export function terracesUnder(hill: Hill, x: number, y: number): number {
  const cos = Math.cos(hill.lean), sin = Math.sin(hill.lean), px = x - hill.x, py = y - hill.y;
  const dx = (px * cos + py * sin) / hill.reachX, dy = (py * cos - px * sin) / hill.reachY;
  const angle = Math.atan2(dy, dx), reach = Math.hypot(dx, dy);
  // The coast drifts with height, so the radius is found by closing in on it.
  let radius = reach;
  for (let i = 0; i < 24; i++) radius = reach / ripple(hill, angle, radius);
  const radii = sheetRadii(hill, angle);
  let level = 0;
  while (level < LEVELS && radii[level] >= radius) level++;
  return level;
}

export function makeTerrain(stars: readonly TerrainStar[], companions: readonly Companion[]): Terrain {
  const ownerIndex = new Map(companions.map((c, i) => [c.slug, i]));
  // A rise that holds more is a bigger rise.
  const held = companions.map(() => 0);
  for (const { star } of stars) { const i = ownerIndex.get(star.owner ?? ''); if (i !== undefined) held[i]++; }
  const most = Math.max(1, ...held);
  const hills: Hill[] = companions.map((c, i) => {
    const turn = -2.24 + i * TAU / companions.length, away = companions.length === 1 ? 0 : AWAY;
    const size = held.some(Boolean) ? EMPTIEST + (FULLEST - EMPTIEST) * Math.sqrt(held[i] / most) : 1;
    return {
      name: c.name, color: c.color || SHARED_INK, x: away * Math.cos(turn) || 0, y: away * Math.sin(turn) || 0,
      waves: coastline(c.slug), crags: crags(c.slug), ...ledges(c.slug), lean: TAU * hash(`${c.slug}/lean`),
      reachX: REACH.x * size * (.93 + .14 * hash(`${c.slug}/long`)), reachY: REACH.y * size * (.93 + .14 * hash(`${c.slug}/short`)),
    };
  });
  // A higher sheet always hides a lower one from above, whichever rise it belongs to, so the whole
  // terrain is painted lowest sheet first.
  const sheets: Sheet[] = hills.flatMap((hill, h) => hill.lifts.map((lift, level) => ({ hill: h, level, lift, below: level ? hill.lifts[level - 1] : 0 })))
    .sort((a, b) => a.lift - b.lift || a.hill - b.hill);
  const pins = stars.map(({ star, color }) => {
    const own = hills[ownerIndex.get(star.owner ?? '') ?? -1];
    const u = hash(star.key), v = hash(star.key + '#position');
    let p: { x: number; y: number };
    if (own) {
      // Its own memories cover the whole rise, foot to top.
      p = terracePoint(own, TAU * u, .08 + .86 * Math.sqrt(v));
    } else if (hills.length) {
      // A memory nobody owns stands on the foothills of one rise or another, down where they meet.
      const foothill = hills[Math.floor(hash(star.key + '#whose') * hills.length) % hills.length];
      p = terracePoint(foothill, TAU * u, .5 + .6 * v);
    } else {
      const out = PLAIN * Math.sqrt(v);
      p = { x: out * Math.cos(TAU * u), y: out * Math.sin(TAU * u) };
    }
    // A memory stands on whatever is highest where it is, so it is never buried in a neighbour's slope.
    let lift = 0, hill = -1, level = -1;
    hills.forEach((candidate, h) => {
      const under = terracesUnder(candidate, p.x, p.y);
      if (under && candidate.lifts[under - 1] > lift) { lift = candidate.lifts[under - 1]; hill = h; level = under - 1; }
    });
    return { star, color, x: p.x, y: p.y, lift, hill, level, priority: star.glow + (star.anchored ? .3 : 0) + .2 * u };
  }).sort((a, b) => b.priority - a.priority || a.star.key.localeCompare(b.star.key));
  return { hills, sheets, pins, byKey: new Map(pins.map(p => [p.star.key, p])) };
}

/** Every sheet outline of every rise, in table units, cut once. Needs a browser. */
/** Each sheet's slope, as pairs of points round it: where the sheet's edge is and where its slope
 *  meets the sheet below, SLOPE of the way down the ledge (a little way out from the foot for the
 *  lowest sheet). Laid out x, y, x, y per point, one point a facet (the sheet's face, drawn over it,
 *  hides the difference from its own two a facet, and half the points is a good part of a frame). */
export function terraceSlopes(terrain: Terrain): { edge: Float64Array; foot: Float64Array }[][] {
  const points = FACETS + 1;
  return terrain.hills.map(hill => {
    const slopes = Array.from({ length: LEVELS }, () => ({ edge: new Float64Array(points * 2), foot: new Float64Array(points * 2) }));
    for (let i = 0; i < points; i++) {
      const angle = i / FACETS * TAU, radii = sheetRadii(hill, angle);
      radii.forEach((radius, level) => {
        const out = level ? radii[level - 1] - radius : radius * .06;
        const p = terracePoint(hill, angle, radius), q = terracePoint(hill, angle, radius + SLOPE * out);
        slopes[level].edge[i * 2] = p.x; slopes[level].edge[i * 2 + 1] = p.y;
        slopes[level].foot[i * 2] = q.x; slopes[level].foot[i * 2 + 1] = q.y;
      });
    }
    return slopes;
  });
}

export function terracePaths(terrain: Terrain): Path2D[][] {
  return terrain.hills.map(hill => {
    const paths = Array.from({ length: LEVELS }, () => new Path2D());
    // Two points to a facet, so every broken edge is drawn as the straight run it is.
    for (let i = 0; i <= FACETS * 2; i++) {
      const angle = i / (FACETS * 2) * TAU;
      sheetRadii(hill, angle).forEach((radius, level) => {
        const p = terracePoint(hill, angle, radius);
        if (i === 0) paths[level].moveTo(p.x, p.y); else paths[level].lineTo(p.x, p.y);
      });
    }
    for (const path of paths) path.closePath();
    return paths;
  });
}

/** Where the low ground's colour sits, and the warm white of the light. */
const GROUND = [9, 10, 17] as const, LIGHT = [255, 236, 212] as const;
type Rgb = readonly [number, number, number];
const blend = (from: Rgb, to: Rgb, t: number): Rgb => [0, 1, 2].map(i => Math.round(from[i] + (to[i] - from[i]) * t)) as unknown as Rgb;
const css = (c: Rgb) => `rgb(${c[0]},${c[1]},${c[2]})`;
function rgbOf(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
/** A colour darkened toward the low ground: `dark` of 0 leaves it alone, 1 is the ground itself. */
export function shade(hex: string, dark: number): string {
  const rgb = rgbOf(hex);
  return rgb ? css(blend(rgb, GROUND, dark)) : hex;
}
/** The colours one sheet is painted in: its face, the face where the light catches it, the face
 *  where it turns away, and the wall under its edge. */
export interface SheetInk { face: string; lit: string; dim: string; wall: string; slopes: string[] }
/** The colours of every sheet of every rise: dark low down, the companion's own colour at the top. */
export function terraceInks(terrain: Terrain): SheetInk[][] {
  return terrain.hills.map(hill => hill.lifts.map(lift => {
    const rgb = rgbOf(hill.color);
    if (!rgb) return { face: hill.color, lit: hill.color, dim: hill.color, wall: hill.color, slopes: SLOPE_SHADES.map(() => hill.color) };
    const face = blend(rgb, GROUND, .52 - .44 * lift / hill.lifts[LEVELS - 1]);
    return {
      face: css(face), lit: css(blend(face, LIGHT, LIT)), dim: css(blend(face, GROUND, DIM)), wall: css(blend(face, GROUND, WALL)),
      slopes: SLOPE_SHADES.map(t => css(t < 0 ? blend(face, LIGHT, -t) : blend(face, GROUND, t))),
    };
  }));
}

// One soft light per colour, cut once and reused.
const embers = new Map<string, HTMLCanvasElement>();
export function ember(color: string): HTMLCanvasElement {
  let sprite = embers.get(color);
  if (sprite) return sprite;
  sprite = document.createElement('canvas'); sprite.width = sprite.height = 48;
  const g = sprite.getContext('2d')!;
  g.fillStyle = color; g.fillRect(0, 0, 48, 48);
  const fade = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(.3, 'rgba(0,0,0,.62)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = fade; g.fillRect(0, 0, 48, 48);
  embers.set(color, sprite);
  return sprite;
}

// Paper grain, made once: the sheets are cut paper, and paper has tooth.
let grain: CanvasPattern | null | undefined;
function paperGrain(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (grain !== undefined) return grain;
  const tile = document.createElement('canvas'); tile.width = tile.height = 96;
  const tc = tile.getContext('2d')!, noise = tc.createImageData(96, 96);
  let seed = 71;
  for (let i = 0; i < noise.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noise.data[i] = noise.data[i + 1] = noise.data[i + 2] = seed & 1 ? 255 : 0;
    noise.data[i + 3] = (seed >>> 24) % 22;
  }
  tc.putImageData(noise, 0, 0);
  return (grain = ctx.createPattern(tile, 'repeat'));
}

export function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, above: boolean) {
  ctx.font = '500 13px system-ui, sans-serif'; ctx.textAlign = 'left';
  const limit = Math.min(w * .55, 220), width = Math.min(ctx.measureText(text).width, limit);
  const left = Math.max(5, Math.min(w - width - 5, x + width + 18 > w ? x - width - 12 : x + 12));
  const top = Math.max(17, Math.min(h - 7, y + (above ? -10 : 19)));
  ctx.lineWidth = 3.5; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(9,10,14,.88)';
  ctx.strokeText(text, left, top, limit); ctx.fillStyle = '#fff8e9'; ctx.fillText(text, left, top, limit);
}

/** One frame. The context arrives scaled for the device, so everything here is in CSS pixels. */
export function paintTerrain(ctx: CanvasRenderingContext2D, w: number, h: number, terrain: Terrain, paths: Path2D[][], inks: SheetInk[][],
  view: TiltView, selected: string | null, neighbours: readonly TerrainNeighbour[], now: number,
  slopes?: { edge: Float64Array; foot: Float64Array }[][]): TableHit[] {
  const P = projector(view, w, h), [a, b, c, d, e, f] = P.matrix;
  // The low ground: dark, a little lighter in the middle where the valleys meet.
  // Every map stands on the same black, the galaxy's, so the lights stand out.
  ctx.fillStyle = '#04050a'; ctx.fillRect(0, 0, w, h);
  const base = ctx.getTransform();
  if (!terrain.pins.length) return [];
  const up = P.scale * P.rise;
  /** Draw in table coordinates, raised `lift` table units and nudged (dx, dy) screen pixels. */
  const raised = (lift: number, draw: () => void, dx = 0, dy = 0) => {
    ctx.save(); ctx.translate(dx, dy - lift * up); ctx.transform(a, b, c, d, e, f); draw(); ctx.restore();
  };

  // Which memories to show: thin the crowd, keep the picked one and its neighbours. Each is kept
  // with the sheet it stands on, so it is painted with that sheet and a nearer slope can hide it.
  const picked = selected ? terrain.byKey.get(selected) : undefined;
  const near = neighbours.slice(0, 12), linked = new Set(near.map(n => n.other));
  const cell = Math.max(9, 20 / Math.sqrt(view.zoom)), taken = new Set<string>();
  type Standing = { pin: TerrainPin; x: number; y: number; depth: number; active: boolean };
  const onGround: Standing[] = [], onSheet = new Map<number, Standing[]>();
  const spot = (p: TerrainPin) => P.at(p.x, p.y, p.lift + .003);
  for (const pin of terrain.pins) {
    const s = spot(pin);
    if (s.x < -8 || s.y < -8 || s.x > w + 8 || s.y > h + 8) continue;
    const active = pin === picked || linked.has(pin.star.key);
    const tile = Math.floor(s.x / cell) + ':' + Math.floor(s.y / cell);
    if (taken.has(tile) && !active) continue;
    taken.add(tile);
    const here = { pin, x: s.x, y: s.y, depth: s.depth, active };
    if (pin.hill < 0) onGround.push(here);
    else {
      const key = pin.hill * LEVELS + pin.level, list = onSheet.get(key);
      if (list) list.push(here); else onSheet.set(key, [here]);
    }
  }
  const hits: TableHit[] = [];
  const lights = (standing: Standing[] | undefined) => {
    if (!standing) return;
    for (const { pin, x, y, active } of standing.sort((p, q) => p.depth - q.depth)) {
      const focus = pin === picked;
      const tint = pin.star.owner ? pin.color : mapInk.shared;
      // A memory nobody owns is a paler, smaller light, so each rise keeps its own colour.
      const core = focus ? 3.6 : active ? 3.1 : (1.3 + 1.5 * pin.star.glow) * (pin.star.owner ? 1 : .8);
      const beat = now ? .86 + .14 * Math.sin(now / (900 + 700 * hash(pin.star.key + '/beat')) + TAU * hash(pin.star.key + '/phase')) : 1;
      ctx.globalAlpha = (picked && !active ? .3 : pin.star.owner || active ? 1 : .8) * beat;
      // Light adds to what is under it, the way the galaxy's does, so a memory glows in its own
      // colour on a dark slope instead of sitting on it as a dim spot.
      const halo = core * 3.1;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(ember(tint), x - halo, y - halo, halo * 2, halo * 2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#fff8ec'; ctx.beginPath(); ctx.arc(x, y, core * .55, 0, TAU); ctx.fill();
      hits.push({ key: pin.star.key, x, y, radius: Math.max(4, core * 2) });
    }
    ctx.globalAlpha = 1;
  };

  lights(onGround);
  // The light comes from the upper left of the screen however the table is turned, so each sheet
  // drops its shadow down and to the right, and a thicker sheet drops a longer one.
  const cast = 1.2 + 1.9 * P.flat;
  // The same light, as a direction on the table: a sheet's face is bright toward it and dark away.
  const det = a * d - b * c || 1, lx = (-.55 * d + .83 * c) / det, ly = (.55 * b - .83 * a) / det, far = Math.hypot(lx, ly) || 1;
  const tx = lx / far, ty = ly / far;
  // A sheet's lights wait until the shelf above has thrown its shadow, so the shadow falls on the
  // sheet and not over its lights;
  // they still go down before that shelf's slope and face, so a nearer slope can hide them.
  const waiting = new Map<number, Standing[]>();
  for (const sheet of terrain.sheets) {
    const path = paths[sheet.hill]?.[sheet.level], ink = inks[sheet.hill]?.[sheet.level], hill = terrain.hills[sheet.hill];
    if (!path || !ink) { lights(onSheet.get(sheet.hill * LEVELS + sheet.level)); continue; }
    const thick = Math.min(2.2, (sheet.lift - sheet.below) / STEP), top = sheet.lift / hill.lifts[LEVELS - 1];
    // A fixed handful of passes a sheet and no more: this runs for every sheet of every rise on every frame.
    raised(sheet.below, () => {
      // The shadow is cut a touch bigger than the sheet, so a dark crease shows at the foot of the
      // wall all the way round, thin toward the light and long away from it. A fill, not a line:
      // a second stroke a sheet halves the frames.
      // Under it a wider, fainter one thrown further, so the dark pools in a fold and thins out of it.
      ctx.translate(hill.x, hill.y);
      ctx.save(); ctx.scale(POOL, POOL); ctx.translate(-hill.x, -hill.y); ctx.fillStyle = POOL_INK; ctx.fill(path); ctx.restore();
      ctx.scale(CREASE, CREASE); ctx.translate(-hill.x, -hill.y);
      ctx.fillStyle = CREASE_INK; ctx.fill(path);
    }, cast * thick, cast * thick * 1.3);
    raised(sheet.below, () => {
      // The wall itself, which shows once the table is tipped, nearly the ground's own dark.
      if (!slopes) { ctx.fillStyle = ink.wall; ctx.fill(path); }
    });
    // The slope: from the sheet's edge down and out to the ledge below, so a rise climbs instead of
    // stacking plates. Only the run that faces the viewer is drawn (the sheet's own face hides the
    // rest), in a handful of shades by how squarely each piece faces the light, one fill a shade.
    const slope = slopes?.[sheet.hill]?.[sheet.level];
    if (slope) {
      const { edge, foot } = slope, top = -sheet.lift * up, low = -sheet.below * up;
      const shades = ink.slopes.map(() => new Path2D());
      const n = edge.length / 2, sx = new Float64Array(n * 2), sy = new Float64Array(n * 2);
      for (let i = 0; i < n; i++) {
        const x = edge[i * 2], y = edge[i * 2 + 1], fx = foot[i * 2], fy = foot[i * 2 + 1];
        sx[i] = a * x + c * y + e; sy[i] = b * x + d * y + f + top;
        sx[n + i] = a * fx + c * fy + e; sy[n + i] = b * fx + d * fy + f + low;
      }
      // Neighbouring pieces in the same shade go down as one strip, edge out and foot back, so a
      // sheet is a handful of shapes and not a few hundred.
      let from = 0, shade = -1;
      const lay = (to: number) => {
        if (shade < 0 || to <= from) return;
        const piece = shades[shade];
        piece.moveTo(sx[from], sy[from]);
        for (let j = from + 1; j <= to; j++) piece.lineTo(sx[j], sy[j]);
        for (let j = to; j >= from; j--) piece.lineTo(sx[n + j], sy[n + j]);
        piece.closePath();
      };
      for (let i = 0; i + 1 < n; i++) {
        const ax = sx[i], ay = sy[i], bx = sx[i + 1], by = sy[i + 1], cx = sx[n + i + 1], cy = sy[n + i + 1], dx = sx[n + i], dy = sy[n + i];
        // A piece seen from underneath is folded in under the sheet and hidden by its face anyway.
        let here = -1;
        if (((bx - ax) * (cy - ay) - (cx - ax) * (by - ay) + (cx - ax) * (dy - ay) - (dx - ax) * (cy - ay)) * det <= 0) {
          // Shaded by the way the rise faces there, not by each little facet, or the cut edge would
          // throw dark spokes down every slope.
          const ox = (edge[i * 2] + edge[i * 2 + 2]) / 2 - hill.x, oy = (edge[i * 2 + 1] + edge[i * 2 + 3]) / 2 - hill.y;
          const facing = (ox * tx + oy * ty) / (Math.hypot(ox, oy) || 1);
          here = Math.min(shades.length - 1, Math.floor((facing + 1) / 2 * shades.length));
        }
        if (here !== shade) { lay(i); from = i; shade = here; }
      }
      lay(n - 1);
      shades.forEach((piece, k) => { ctx.fillStyle = ink.slopes[k]; ctx.fill(piece); });
    }
    raised(sheet.lift, () => {
      const span = hill.radii[sheet.level] * Math.max(hill.reachX, hill.reachY) * 1.15;
      const face = ctx.createLinearGradient(hill.x + tx * span, hill.y + ty * span, hill.x - tx * span, hill.y - ty * span);
      face.addColorStop(0, ink.lit); face.addColorStop(.4, ink.face); face.addColorStop(1, ink.dim);
      ctx.fillStyle = face; ctx.fill(path);
      // The cut edge, in one plain colour: a stroke painted with a gradient, or a gradient on the
      // wall as well as the face, each took the frames from about 89 to about 55 headless.
      ctx.strokeStyle = `rgba(255,240,220,${.16 + .22 * top})`; ctx.lineWidth = .8 / P.scale; ctx.stroke(path);
    });
    // The shelf below's lights go down now, on top of this shelf's edge, except the ones this shelf
    // stands in front of, so a light is either clear of the shelf above or hidden by it, never cut
    // in half by its edge.
    const below = waiting.get(sheet.hill);
    if (below) {
      const hidden = (lift: number, x: number, y: number) => {
        const at = base.transformPoint({ x, y });
        ctx.save(); ctx.translate(0, -lift * up); ctx.transform(a, b, c, d, e, f);
        const inside = ctx.isPointInPath(path, at.x, at.y);
        ctx.restore();
        return inside;
      };
      lights(below.filter(l => l.pin === picked || !(hidden(sheet.lift, l.x, l.y) || hidden(sheet.below, l.x, l.y))));
      waiting.delete(sheet.hill);
    }
    const mine = onSheet.get(sheet.hill * LEVELS + sheet.level);
    if (mine) waiting.set(sheet.hill, mine);
  }
  for (const left of waiting.values()) lights(left);
  const tooth = paperGrain(ctx);
  if (tooth) { ctx.globalAlpha = .55; ctx.fillStyle = tooth; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; }

  // Whose rise is whose, written on its top.
  ctx.font = 'italic 16px Georgia, serif'; ctx.textAlign = 'center'; ctx.shadowColor = '#07070b'; ctx.shadowBlur = 5; ctx.fillStyle = '#f4e8d8';
  ctx.globalAlpha = picked ? .45 : .95; // a picked memory's own name matters more than whose rise it is on
  for (const hill of terrain.hills) {
    if (!hill.name) continue;
    const s = P.at(hill.x, hill.y, hill.lifts[LEVELS - 1]);
    ctx.fillText(hill.name, Math.max(28, Math.min(w - 28, s.x)), Math.max(16, Math.min(h - 8, s.y + 5)));
  }
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;

  // The picked memory, its threads and its name, over everything.
  if (picked) {
    const from = spot(picked);
    ctx.lineCap = 'round';
    for (const n of near) {
      const other = terrain.byKey.get(n.other);
      if (!other) continue;
      const to = spot(other), dx = to.x - from.x, dy = to.y - from.y;
      const tint = other.star.owner ? other.color : mapInk.shared;
      const thread = () => {
        ctx.beginPath(); ctx.moveTo(from.x, from.y);
        ctx.bezierCurveTo(from.x + dx * .35 - dy * .16, from.y + dy * .35 + dx * .16, from.x + dx * .7 + dy * .1, from.y + dy * .7 - dx * .1, to.x, to.y);
        ctx.stroke();
      };
      // A soft glow under a fine bright line, like a lit path across the map.
      ctx.strokeStyle = tint; ctx.globalAlpha = .22 + .2 * n.weight; ctx.lineWidth = 5 + 2 * n.weight; thread();
      ctx.globalAlpha = .7 + .3 * n.weight; ctx.lineWidth = 1.3 + n.weight * .7; thread();
    }
    ctx.globalAlpha = 1; ctx.strokeStyle = '#fff3db'; ctx.lineWidth = 1.2;
    for (const extra of [8, 11.5 + Math.sin(now / 300)]) { ctx.beginPath(); ctx.arc(from.x, from.y, extra, 0, TAU); ctx.stroke(); }
    const second = near.map(n => terrain.byKey.get(n.other)).find(other => {
      if (!other) return false;
      const q = spot(other);
      return q.x > 0 && q.y > 0 && q.x < w && q.y < h && Math.hypot(q.x - from.x, q.y - from.y) > 56;
    });
    const q = second ? spot(second) : null;
    if (second && q) label(ctx, second.star.title, q.x, q.y, w, h, q.y < from.y);
    label(ctx, picked.star.title, from.x, from.y, w, h, !q || from.y < q.y);
  }
  return hits;
}
