// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The woven threads in the air over the spinning table. Each companion's ribbon is a hank of fine fibres that rises and dips as it goes, so the
// three pass over and under one another, with a soft shadow on the table under each; tipping the
// table shows the height. The memories are small knots of light on the threads, not pearls.
import React, { useCallback, useMemo } from 'react';
import type { Companion } from '../lib/constellation';
import { SHARED_INK, makeScene, threadPoint, type Lane, type Pin, type StudyStar } from '../lib/memory-map-layout';
import { ember, label, type TerrainNeighbour } from '../lib/memory-terrain';
import { hash } from '../lib/sky3d';
import { TAU, projector, type TableHit, type TiltView } from '../lib/tilt-table';
import { TiltTable } from './TiltTable';
import { mapInk } from '../lib/map-ink';

interface Props {
  stars: StudyStar[];
  companions: Companion[];
  selected: string | null;
  neighbours: TerrainNeighbour[];
  onPick: (key: string | null) => void;
}
/** The page's shape in table units: the threads were drawn on a page this much taller than wide. */
const TABLE_W = 1, TABLE_H = 1.4;
export const THREADS_HOME = { spin: 0, tilt: .75, zoom: 1.05 };
/** The threads tip all the way over, so you can lie under them and look up. */
export const THREADS_MAX_TILT = Math.PI - .2;
/** How high a ribbon floats on average, how far it rises and dips, and how many times along its length. */
const LIFT = .07, RISE = .05, WAVES = 1.5;
/** How thick a hank is from top fibre to bottom. */
const DEPTH = .012;
const FIBRES = 64, STEPS = 96;
/** The threads run on past the page's edge this far at each end, fading out into the dark instead
 *  of stopping like cut thread. */
const RUN_ON = .24;
/** The ribbons are drawn into a layer of their own and faded out with distance from the middle of
 *  the table, glow, shadow and fibres together, from full at FADE_FROM to nothing at FADE_TO (table
 *  units, the page's height squeezed to its width). Fading each thread in steps showed the steps,
 *  and the glow and shadow stopped with blunt ends. */
const FADE_FROM = .42, FADE_TO = .86;
let layer: HTMLCanvasElement | null = null;

const onTable = (x: number, y: number) => ({ x: (x - .5) * TABLE_W, y: (y - .5) * TABLE_H });
/** How high a lane's ribbon is at `t` along it: each lane is a third of a wave out of step with the
 *  next, so where two cross one is above the other. */
export const ribbonLift = (lane: number, t: number) => LIFT + RISE * Math.sin(TAU * (t * WAVES) + lane * TAU / 3);

interface Silk { lane: Lane; points: Float32Array; tone: number[] }
/** Every fibre's points, x, y, z in table units, made once. */
function spin(lanes: Lane[]): Silk[][] {
  return lanes.map((lane, l) => Array.from({ length: FIBRES }, (_, i) => {
    const u = hash(`fibre${l}/${i}`), v = hash(`fibre${l}/${i}#v`), q = hash(`fibre${l}/${i}#q`);
    const strand = (u + v - 1) * 1.5, twist = 5 + 9 * q, phase = TAU * hash(`fibre${l}/${i}#p`), drift = .03 + .05 * v;
    const points = new Float32Array((STEPS + 1) * 3);
    for (let k = 0; k <= STEPS; k++) {
      const t = -RUN_ON + (1 + 2 * RUN_ON) * k / STEPS, wob = drift * Math.sin(t * twist + phase);
      const p = threadPoint(lane.angle, t, strand + wob), at = onTable(p.x, p.y);
      points[k * 3] = at.x; points[k * 3 + 1] = at.y;
      points[k * 3 + 2] = ribbonLift(l, t) + DEPTH * .5 * (strand + wob) / 1.5 * Math.cos(t * twist * .5 + phase);
    }
    return { lane, points, tone: [q > .86 ? 2 : u > .5 ? 1 : 0] };
  }));
}
/** Where a memory hangs: the same place on its ribbon the flat page put it, at the ribbon's height there. */
function hang(pin: Pin, lanes: Lane[], index: Map<string, number>) {
  const own = pin.star.owner !== null ? index.get(pin.star.owner) : undefined;
  const u = hash(pin.star.key), v = hash(pin.star.key + '#position');
  const lane = own ?? (Math.floor(v * lanes.length) % (lanes.length || 1));
  const t = own !== undefined ? .17 + .66 * u : .44 + .12 * u;
  const at = onTable(pin.x, pin.y);
  return { ...at, z: lanes.length ? ribbonLift(lane, t) : LIFT };
}

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [200, 190, 220];
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
const tint = (c: [number, number, number], white: number, a: number) => `rgba(${c.map(x => Math.round(x + (255 - x) * white)).join(',')},${a})`;

function paintThreads(main: CanvasRenderingContext2D, w: number, h: number, silk: Silk[][], hung: { pin: Pin; x: number; y: number; z: number }[],
  byKey: Map<string, { pin: Pin; x: number; y: number; z: number }>, view: TiltView, selected: string | null, neighbours: readonly TerrainNeighbour[], now: number): TableHit[] {
  const P = projector(view, w, h);
  // Every map stands on the same black, the galaxy's, so the lights stand out.
  main.fillStyle = '#04050a'; main.fillRect(0, 0, w, h);
  // The ribbons go into their own layer, the size of the canvas in device pixels, so they can be faded as one.
  if (!layer) layer = document.createElement('canvas');
  if (layer.width !== main.canvas.width || layer.height !== main.canvas.height) { layer.width = main.canvas.width; layer.height = main.canvas.height; }
  const ctx = layer.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, layer.width, layer.height);
  ctx.setTransform(main.getTransform());
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const line = (points: Float32Array, flat: boolean, path: Path2D, every = 1, from = 0, to = STEPS) => {
    for (let k = from; k <= to; k += every) {
      const s = P.at(points[k * 3], points[k * 3 + 1], flat ? 0 : points[k * 3 + 2]);
      if (k > from) path.lineTo(s.x, s.y); else path.moveTo(s.x, s.y);
    }
  };
  // Seen from underneath, the ribbons hang above you and the table is out of sight, so no shadows.
  const below = P.flat < 0;
  // The shadows: each ribbon's middle fibre laid on the table, wide and dark, so the silk is seen to float.
  if (!below) for (const hank of silk) {
    const shadow = new Path2D(); line(hank[0].points, true, shadow, 2);
    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    for (const width of [26, 14]) { ctx.lineWidth = width * P.scale / 400; ctx.stroke(shadow); }
  }
  ctx.globalCompositeOperation = 'lighter';
  for (const hank of silk) {
    const c = rgb(hank[0].lane.color);
    // A soft glow along the ribbon, then the fibres in three tones, one stroke a tone.
    const middle = new Path2D(); line(hank[0].points, false, middle, 2);
    ctx.strokeStyle = tint(c, 0, .06);
    for (const width of [30, 16]) { ctx.lineWidth = width * P.scale / 400; ctx.stroke(middle); }
    const tones = [new Path2D(), new Path2D(), new Path2D()];
    for (const fibre of hank) line(fibre.points, false, tones[fibre.tone[0]]);
    ctx.lineWidth = .55; ctx.strokeStyle = tint(c, 0, .16); ctx.stroke(tones[0]);
    ctx.lineWidth = .7; ctx.strokeStyle = tint(c, .2, .2); ctx.stroke(tones[1]);
    ctx.lineWidth = .9; ctx.strokeStyle = tint(c, .5, .38); ctx.stroke(tones[2]);
  }

  // The fade, laid on the table the same way the silk is, so it follows the table as it spins and tips.
  ctx.globalCompositeOperation = 'destination-in';
  ctx.save();
  const [a, b, c2, d, e, f] = P.matrix;
  ctx.transform(a, b, c2, d, e, f); ctx.scale(1, TABLE_H / TABLE_W);
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, FADE_TO);
  fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(FADE_FROM / FADE_TO, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade; ctx.fillRect(-4, -4, 8, 8);
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  main.save(); main.setTransform(1, 0, 0, 1, 0, 0); main.drawImage(layer, 0, 0); main.restore();
  return lights(main, w, h, P, hung, byKey, view, selected, neighbours, now);
}

function lights(ctx: CanvasRenderingContext2D, w: number, h: number, P: ReturnType<typeof projector>, hung: { pin: Pin; x: number; y: number; z: number }[],
  byKey: Map<string, { pin: Pin; x: number; y: number; z: number }>, view: TiltView, selected: string | null, neighbours: readonly TerrainNeighbour[], now: number): TableHit[] {
  ctx.globalCompositeOperation = 'lighter';
  // The memories, as knots of light on the threads.
  const hits: TableHit[] = [];
  const picked = selected ? byKey.get(selected) : undefined;
  const near = neighbours.slice(0, 12), linked = new Set(near.map(n => n.other));
  const cell = Math.max(11, 34 / Math.sqrt(view.zoom)), taken = new Set<string>();
  for (const spot of hung) {
    const s = P.at(spot.x, spot.y, spot.z);
    if (s.x < -8 || s.y < -8 || s.x > w + 8 || s.y > h + 8) continue;
    const { pin } = spot, active = spot === picked || linked.has(pin.star.key);
    const tile = Math.floor(s.x / cell) + ':' + Math.floor(s.y / cell);
    if (taken.has(tile) && !active) continue;
    taken.add(tile);
    const color = pin.star.owner ? pin.color : mapInk.shared;
    const core = (spot === picked ? 3.4 : active ? 2.8 : 1 + 1.4 * pin.star.glow) * Math.min(1.5, Math.sqrt(view.zoom));
    const beat = now ? .82 + .18 * Math.sin(now / (600 + 800 * hash(pin.star.key + '/b')) + TAU * hash(pin.star.key + '/p')) : 1;
    ctx.globalAlpha = (picked && !active ? .3 : 1) * beat;
    const halo = core * 3;
    ctx.drawImage(ember(color), s.x - halo, s.y - halo, halo * 2, halo * 2);
    ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.arc(s.x, s.y, core * .45, 0, TAU); ctx.fill();
    hits.push({ key: pin.star.key, x: s.x, y: s.y, radius: Math.max(5, core * 2) });
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

  if (picked) {
    const from = P.at(picked.x, picked.y, picked.z);
    for (const n of near) {
      const other = byKey.get(n.other);
      if (!other) continue;
      const to = P.at(other.x, other.y, other.z), dx = to.x - from.x, dy = to.y - from.y;
      ctx.strokeStyle = other.pin.star.owner ? other.pin.color : mapInk.shared;
      const thread = () => { ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo(from.x + dx * .5 - dy * .16, from.y + dy * .5 + dx * .16, to.x, to.y); ctx.stroke(); };
      ctx.globalAlpha = .2 + .2 * n.weight; ctx.lineWidth = 5 + 2 * n.weight; thread();
      ctx.globalAlpha = .75 + .25 * n.weight; ctx.lineWidth = 1.2 + n.weight * .7; thread();
    }
    ctx.globalAlpha = 1; ctx.strokeStyle = '#fff3db'; ctx.lineWidth = 1.1;
    for (const extra of [9, 12.5 + Math.sin(now / 300)]) { ctx.beginPath(); ctx.arc(from.x, from.y, extra, 0, TAU); ctx.stroke(); }
    label(ctx, picked.pin.star.title, from.x, from.y, w, h, true);
  }
  return hits;
}

/** The Woven threads as silk in the air over the spinning table. */
export function MemoryThreadsCanvas({ stars, companions, selected, neighbours, onPick }: Props) {
  const scene = useMemo(() => makeScene('threads', stars, companions), [stars, companions]);
  const silk = useMemo(() => spin(scene.lanes), [scene]);
  const { hung, byKey } = useMemo(() => {
    const index = new Map(companions.map((c, i) => [c.slug, i]));
    const hung = scene.pins.map(pin => ({ pin, ...hang(pin, scene.lanes, index) }));
    return { hung, byKey: new Map(hung.map(spot => [spot.pin.star.key, spot])) };
  }, [scene, companions]);
  const paint = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number, view: TiltView, now: number) =>
    paintThreads(ctx, w, h, silk, hung, byKey, view, selected, neighbours, now), [silk, hung, byKey, selected, neighbours]);
  const spot = selected ? byKey.get(selected) : undefined;
  return <TiltTable paint={paint} focus={spot ? { x: spot.x, y: spot.y } : null} onPick={onPick} home={THREADS_HOME} maxTilt={THREADS_MAX_TILT}
    label={`Woven Threads, ${stars.length} memories as lights on three ribbons of silk.`} />;
}
