// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { SHARED_INK, TAU, threadPoint, type Lane, type Pin, type Point, type Scene } from './memory-map-layout';

export interface MapCamera { zoom: number; x: number; y: number }
export interface Hit extends Point { key: string; radius: number }
export interface Neighbour { other: string; weight: number }

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
}

function trace(ctx: CanvasRenderingContext2D, width: number, height: number, point: (t: number) => Point, steps: number) {
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const p = point(i / steps);
    if (i === 0) ctx.moveTo(p.x * width, p.y * height);
    else ctx.lineTo(p.x * width, p.y * height);
  }
}

/** A colour as r, g, b, or null if it cannot be read. */
function rgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
const mix = (c: [number, number, number], to: number, t: number, a: number) =>
  `rgba(${c.map(v => Math.round(v + (to - v) * t)).join(',')},${a})`;
/** A small steady number from two integers, so the silk is the same on every visit. */
const grain = (i: number, j: number) => { const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return x - Math.floor(x); };

/** How many fine fibres make up each companion's ribbon. */
const FIBRES = 140;

// The silk: each companion's ribbon is a hank of fine glowing fibres, not a band of ruled lines.
// The fibres gather tight where the ribbons cross and fan out between, each wandering a little
// on its own so the hank twists, and light adds to light where they overlap. A soft blurred
// glow runs under each ribbon. It is drawn once into the backdrop, so its cost is paid once.
function weave(ctx: CanvasRenderingContext2D, w: number, h: number, lanes: Lane[]) {
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  // The glow under each ribbon.
  ctx.filter = `blur(${Math.round(Math.min(w, h) * .03)}px)`;
  lanes.forEach(lane => {
    const c = rgb(lane.color) ?? [180, 170, 200];
    for (const [strand, width] of [[0, .07], [-.7, .04], [.7, .04]] as const) {
      trace(ctx, w, h, t => threadPoint(lane.angle, t, strand), 90);
      ctx.strokeStyle = mix(c, 0, 0, .1); ctx.lineWidth = Math.min(w, h) * width; ctx.stroke();
    }
  });
  ctx.filter = 'none';
  lanes.forEach((lane, l) => {
    const c = rgb(lane.color) ?? [180, 170, 200];
    for (let i = 0; i < FIBRES; i++) {
      const u = grain(l, i), v = grain(i, l + 7), q = grain(l + 3, i * 2);
      // Most fibres near the middle of the hank, a few strays out at the edges.
      const strand = (u + v - 1) * 1.5;
      const twist = 5 + 9 * q, phase = TAU * grain(i, l), drift = .03 + .05 * v;
      trace(ctx, w, h, t => threadPoint(lane.angle, t, strand + drift * Math.sin(t * twist + phase)), 110);
      const bright = q > .86;
      ctx.strokeStyle = bright ? mix(c, 255, .4, .32) : mix(c, 255, .12 * u, .06 + .1 * (1 - Math.abs(strand) / 1.5));
      ctx.lineWidth = bright ? .9 : .35 + .5 * v;
      ctx.stroke();
    }
  });
  ctx.globalCompositeOperation = 'source-over';
}

/** The silk, and under it the page's own dark unless `bare`, for silk laid on a table. */
export function paintBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, scene: Scene, bare = false) {
  if (!bare) {
    // Every map stands on the same black, the galaxy's, so the lights stand out.
    ctx.fillStyle = '#04050a'; ctx.fillRect(0, 0, w, h);
  }
  if (!scene.pins.length) return;
  const lanes = scene.lanes.length ? scene.lanes : [{ name: '', color: '#998c9e', angle: -.8, center: { x: .48, y: .5 } }];
  ctx.save();
  if (scene.look === 'threads') weave(ctx, w, h, lanes);
  ctx.restore();
}

function route(ctx: CanvasRenderingContext2D, a: Point, b: Point, color: string, weight: number) {
  const dx = b.x - a.x, dy = b.y - a.y;
  ctx.beginPath(); ctx.moveTo(a.x, a.y);
  ctx.bezierCurveTo(a.x + dx * .4 - dy * .12, a.y + dy * .4 + dx * .12,
    a.x + dx * .68 + dy * .08, a.y + dy * .68 - dx * .08, b.x, b.y);
  // A lit thread: a wide soft glow under a fine bright line.
  const alpha = ctx.globalAlpha;
  ctx.lineCap = 'round'; ctx.strokeStyle = color;
  ctx.globalAlpha = alpha * .25; ctx.lineWidth = weight * 5; ctx.stroke();
  ctx.globalAlpha = alpha; ctx.lineWidth = weight; ctx.stroke();
}

function label(ctx: CanvasRenderingContext2D, pin: Pin, p: Point, w: number, h: number, above: boolean) {
  ctx.font = '500 13px system-ui, sans-serif';
  const text = pin.star.title;
  const limit = Math.min(w * .55, 220);
  const width = Math.min(ctx.measureText(text).width, limit);
  const x = p.x + width + 18 > w ? p.x - width - 12 : p.x + 12;
  const y = Math.max(17, Math.min(h - 7, p.y + (above ? -10 : 19)));
  ctx.lineWidth = 3.5; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(9,10,14,.85)';
  const left = Math.max(5, Math.min(w - width - 5, x));
  ctx.strokeText(text, left, y, limit); ctx.fillStyle = '#fff8e9'; ctx.fillText(text, left, y, limit);
}

// All positions below are screen pixels; hit targets and label sizes stay usable at every zoom.
export function paintMemories(ctx: CanvasRenderingContext2D, w: number, h: number, scene: Scene, camera: MapCamera,
  selected: string | null, neighbours: readonly Neighbour[]): Hit[] {
  const at = (p: Point) => ({ x: p.x * w * camera.zoom + camera.x, y: p.y * h * camera.zoom + camera.y });
  const visible = (p: Point) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h;
  const picked = selected ? scene.byKey.get(selected) : undefined;
  const highlighted = neighbours.slice(0, 12);
  const linked = new Set(highlighted.map(n => n.other));
  const occupied = new Set<string>(), hits: Hit[] = [];
  const layoutSpacing = scene.look === 'threads' ? 44 : 20;
  const cell = Math.max(12, layoutSpacing / Math.sqrt(camera.zoom));
  const drawn: { pin: Pin; p: Point; active: boolean }[] = [];
  for (const pin of scene.pins) {
    const p = at(pin);
    if (!visible(p)) continue;
    const tile = Math.floor(p.x / cell) + ':' + Math.floor(p.y / cell);
    const active = pin === picked || linked.has(pin.star.key);
    if (occupied.has(tile) && !active) continue;
    occupied.add(tile); drawn.push({ pin, p, active });
  }
  if (picked) {
    for (const n of highlighted) {
      const pin = scene.byKey.get(n.other);
      if (!pin) continue;
      ctx.globalAlpha = .55 + .45 * n.weight;
      route(ctx, at(picked), at(pin), pin.color, 1.25 + n.weight);
    }
  }
  ctx.globalAlpha = 1;
  // Draw the focus and its neighbours last, above dense unrelated marks.
  drawn.sort((a, b) => Number(a.active) - Number(b.active) || Number(a.pin === picked) - Number(b.pin === picked));
  for (const { pin, p, active } of drawn) {
    const focus = pin === picked, r = focus ? 6.5 : active ? 4.6 : 2 + 2 * pin.star.glow;
    ctx.globalAlpha = picked && !active ? .48 : .93;
    const color = focus && !pin.star.owner ? SHARED_INK : pin.color;
    ctx.fillStyle = color;
    if (scene.look === 'threads') {
      const bead = ctx.createRadialGradient(p.x - r * .34, p.y - r * .4, 0, p.x, p.y, r);
      // A pearl: a bright sheen up and to the left, its colour through the middle, a dark rim.
      bead.addColorStop(0, '#ffffff'); bead.addColorStop(.3, '#fff3e2'); bead.addColorStop(.65, color); bead.addColorStop(1, '#1d1b22'); ctx.fillStyle = bead;
    }
    circle(ctx, p.x, p.y, r);
    ctx.fill(); ctx.lineWidth = .7; ctx.strokeStyle = active ? '#eee6d8' : '#16141a'; ctx.stroke();
    if (focus) {
      for (const extra of [3, 5.5]) {
        circle(ctx, p.x, p.y, r + extra); ctx.strokeStyle = '#fff3db'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    hits.push({ ...p, key: pin.star.key, radius: r });
  }
  ctx.globalAlpha = 1;
  if (picked && visible(at(picked))) {
    const p = at(picked);
    const neighbour = highlighted.map(n => scene.byKey.get(n.other)).find(pin => {
      if (!pin) return false;
      const q = at(pin);
      return visible(q) && Math.hypot(q.x - p.x, q.y - p.y) > 56;
    });
    if (neighbour) label(ctx, neighbour, at(neighbour), w, h, at(neighbour).y < p.y);
    label(ctx, picked, p, w, h, !neighbour || p.y < at(neighbour).y);
  }
  return hits;
}
