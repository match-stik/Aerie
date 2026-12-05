// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Constellation as a sky you stand inside, like a star map app. Every other look of the map is
// something seen from outside; here you are on the ground in the middle and the memories are the
// sky. Each companion is a region of it in his own colour, the memories nobody owns lie in a band of
// faint light that crosses between them, and a picked memory draws its links as a constellation
// figure, the way the apps draw the Plough.
import type { Companion } from './constellation';
import { ember, label, type TerrainNeighbour } from './memory-terrain';
import { hash } from './sky3d';
import type { TableHit } from './tilt-table';
import { mapInk } from './map-ink';

export const DEG = Math.PI / 180;
export interface SkyStar {
  star: { key: string; owner: string | null; title: string; glow: number; anchored: boolean };
  color: string;
}
/** A memory on the sky: a direction (x east, y up, z north) and where it sits in degrees. */
export interface SkyPin extends SkyStar { x: number; y: number; z: number; az: number; alt: number; priority: number }
export interface Region { name: string; color: string; az: number }
export interface Heavens { regions: Region[]; pins: SkyPin[]; byKey: Map<string, SkyPin>; band: Float32Array }
/** Where you are looking: azimuth round the horizon and altitude above it in degrees, and how wide the view is. */
export interface Gaze { az: number; alt: number; fov: number }
export const SKY_HOME: Gaze = { az: 0, alt: 32, fov: 78 };
export const FOV_MIN = 18, FOV_MAX = 100, ALT_MIN = -8, ALT_MAX = 88;

/** How far a region spreads round the horizon and up the sky, in degrees. */
const SPREAD_AZ = 24, SPREAD_ALT = 14;
/** How high a region's middle sits, and the lowest a memory may sit. */
const REGION_ALT = 42, FLOOR = 4;
/** The band the shared memories lie in: a great circle tipped this far from the horizon. */
const BAND_TILT = 58;
const BAND_DUST = 1800;
const SHARED_INK = '#ece6da';

const normal = (u: number, v: number) => Math.sqrt(-2 * Math.log(Math.max(1e-6, u))) * Math.cos(2 * Math.PI * v);
export function direction(az: number, alt: number) {
  const a = az * DEG, h = alt * DEG;
  return { x: Math.sin(a) * Math.cos(h), y: Math.sin(h), z: Math.cos(a) * Math.cos(h) };
}
/** A point on the band, `t` of the way round it (0 to 1), and how high it stands there. */
function bandPoint(t: number) {
  const a = t * 2 * Math.PI, tilt = BAND_TILT * DEG;
  // A circle on the sphere: round the horizon, then tipped up about the east-west line.
  const x = Math.sin(a), y0 = 0, z0 = Math.cos(a);
  const y = y0 * Math.cos(tilt) + z0 * Math.sin(tilt), z = -y0 * Math.sin(tilt) + z0 * Math.cos(tilt);
  return { x, y, z };
}
const toAzAlt = (p: { x: number; y: number; z: number }) => ({ az: (Math.atan2(p.x, p.z) / DEG + 360) % 360, alt: Math.asin(Math.max(-1, Math.min(1, p.y))) / DEG });

export function makeHeavens(stars: SkyStar[], companions: Companion[]): Heavens {
  const n = Math.max(1, companions.length);
  // The regions sit between the band's crossings, so the band runs between them and not through one.
  const regions: Region[] = companions.map((c, i) => ({ name: c.name, color: c.color ?? SHARED_INK, az: (30 + 360 * i / n) % 360 }));
  const index = new Map(companions.map((c, i) => [c.slug, i]));
  const pins = stars.map((s): SkyPin => {
    const u = hash(s.star.key), v = hash(s.star.key + '#v'), w = hash(s.star.key + '#w');
    const own = s.star.owner !== null && index.has(s.star.owner);
    let az: number, alt: number;
    if (own) {
      const r = regions[index.get(s.star.owner!)!];
      // Never more than most of the way to a neighbour's region, so the regions stay readable.
      const reach = 180 / n - 10;
      az = r.az + Math.max(-reach, Math.min(reach, normal(u, v) * SPREAD_AZ));
      alt = REGION_ALT + normal(v, w) * SPREAD_ALT;
      // Folded back up off the ground, and down off the top, so every memory can be seen.
      if (alt < FLOOR) alt = 2 * FLOOR - alt;
      if (alt > 86) alt = 172 - alt;
    } else {
      const p = bandPoint(u), q = toAzAlt(p);
      az = q.az + normal(v, w) * 4;
      alt = q.alt + normal(w, u) * 4;
      if (alt < FLOOR) alt = FLOOR + (FLOOR - alt);
    }
    az = ((az % 360) + 360) % 360;
    const d = direction(az, alt);
    return { ...s, ...d, az, alt, priority: s.star.glow + (s.star.anchored ? .3 : 0) + .2 * u };
  }).sort((a, b) => b.priority - a.priority || a.star.key.localeCompare(b.star.key));
  const band = new Float32Array(BAND_DUST * 3);
  for (let i = 0; i < BAND_DUST; i++) {
    const p = bandPoint(hash(`band${i}`)), q = toAzAlt(p);
    const d = direction(q.az + normal(hash(`band${i}#a`), hash(`band${i}#b`)) * 6, q.alt + normal(hash(`band${i}#b`), hash(`band${i}#c`)) * 5);
    band[i * 3] = d.x; band[i * 3 + 1] = d.y; band[i * 3 + 2] = d.z;
  }
  return { regions, pins, byKey: new Map(pins.map(p => [p.star.key, p])), band };
}

/** The camera for a gaze: turns a direction on the sky into a point on the screen, or null behind you. */
export function camera(gaze: Gaze, w: number, h: number) {
  const f = direction(gaze.az, gaze.alt);
  // Right is level with the horizon; up is square to both.
  let rx = f.z, rz = -f.x; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
  const ux = f.y * rz, uy = f.z * rx - f.x * rz, uz = -f.y * rx;
  const focal = (h / 2) / Math.tan(gaze.fov * DEG / 2);
  return {
    focal,
    at(x: number, y: number, z: number) {
      const depth = x * f.x + y * f.y + z * f.z;
      if (depth <= .02) return null;
      const sx = x * rx + z * rz, sy = x * ux + y * uy + z * uz;
      return { x: w / 2 + sx / depth * focal, y: h / 2 - sy / depth * focal, depth };
    },
  };
}

/** A small tree through the picked memory and its links, nearest first, so the lines read as a figure
 *  and not a star burst. Returns pairs of keys. */
export function figure(picked: SkyPin, others: SkyPin[]): [SkyPin, SkyPin][] {
  const inside = [picked], left = [...others], lines: [SkyPin, SkyPin][] = [];
  const gap = (a: SkyPin, b: SkyPin) => 1 - (a.x * b.x + a.y * b.y + a.z * b.z);
  while (left.length) {
    let best = 0, from = picked, near = Infinity;
    left.forEach((p, i) => inside.forEach(q => { const g = gap(p, q); if (g < near) { near = g; best = i; from = q; } }));
    const next = left.splice(best, 1)[0];
    lines.push([from, next]); inside.push(next);
  }
  return lines;
}

export function paintHeavens(ctx: CanvasRenderingContext2D, w: number, h: number, sky: Heavens, gaze: Gaze,
  selected: string | null, neighbours: readonly TerrainNeighbour[], now: number): TableHit[] {
  const cam = camera(gaze, w, h);
  // The sky: darkest overhead, a little lighter down at the horizon, wherever the horizon is on screen.
  const horizonAt = (az: number) => cam.at(Math.sin(az * DEG), 0, Math.cos(az * DEG));
  const level = horizonAt(gaze.az)?.y ?? (gaze.alt > 0 ? h * 2 : -h);
  const air = ctx.createLinearGradient(0, level - h * 1.2, 0, level);
  air.addColorStop(0, '#04050a'); air.addColorStop(.85, '#04050a'); air.addColorStop(1, '#0c0e18'); // Every map stands on the same black, the galaxy's, so the lights stand out. Only a breath of light stays at the horizon, so you know which way is down.
  ctx.fillStyle = air; ctx.fillRect(0, 0, w, h);
  const hits: TableHit[] = [];
  ctx.globalCompositeOperation = 'lighter';

  // The band of faint light the shared memories lie in.
  ctx.fillStyle = '#c9c4d8';
  for (let i = 0; i < sky.band.length; i += 3) {
    const s = cam.at(sky.band[i], sky.band[i + 1], sky.band[i + 2]);
    if (!s || s.x < 0 || s.y < 0 || s.x > w || s.y > h) continue;
    ctx.globalAlpha = .12 + .2 * hash(`band${i}#g`);
    ctx.fillRect(s.x, s.y, 1.3, 1.3);
  }

  const picked = selected ? sky.byKey.get(selected) : undefined;
  const near = neighbours.slice(0, 12), linked = new Set(near.map(n => n.other));
  const zoom = SKY_HOME.fov / gaze.fov;
  const cell = Math.max(10, 24 / Math.sqrt(zoom)), taken = new Set<string>();
  for (const pin of sky.pins) {
    const s = cam.at(pin.x, pin.y, pin.z);
    if (!s || s.x < -8 || s.y < -8 || s.x > w + 8 || s.y > h + 8) continue;
    const active = pin === picked || linked.has(pin.star.key);
    const tint = pin.star.owner ? pin.color : mapInk.shared;
    const tile = Math.floor(s.x / cell) + ':' + Math.floor(s.y / cell);
    if (taken.has(tile) && !active) {
      ctx.globalAlpha = picked ? .18 : .55; ctx.fillStyle = tint; ctx.fillRect(s.x - .6, s.y - .6, 1.2, 1.2);
      continue;
    }
    taken.add(tile);
    const twinkle = now ? .78 + .22 * Math.sin(now / (500 + 900 * hash(pin.star.key + '/tw')) + 6.28 * hash(pin.star.key + '/ph')) : 1;
    const core = (pin === picked ? 3.4 : active ? 2.8 : (.8 + 1.4 * pin.star.glow) * (pin.star.owner ? 1 : .65)) * Math.min(1.6, Math.sqrt(zoom));
    ctx.globalAlpha = (picked && !active ? .3 : 1) * twinkle;
    const halo = core * 2.8;
    ctx.drawImage(ember(tint), s.x - halo, s.y - halo, halo * 2, halo * 2);
    ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.arc(s.x, s.y, core * .45, 0, 2 * Math.PI); ctx.fill();
    hits.push({ key: pin.star.key, x: s.x, y: s.y, radius: Math.max(4, core * 2) });
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

  // The ground: everything below the horizon, a dark field with a faint glow along its edge.
  ctx.beginPath();
  let started = false;
  for (let az = gaze.az - 100; az <= gaze.az + 100; az += 4) {
    const p = horizonAt(az);
    if (!p) continue;
    if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
  }
  if (started) {
    ctx.lineTo(w * 3, h * 3); ctx.lineTo(-w * 2, h * 3); ctx.closePath();
    ctx.fillStyle = '#05060a'; ctx.fill();
    ctx.strokeStyle = 'rgba(150,140,190,.35)'; ctx.lineWidth = 1; ctx.stroke();
  } else if (gaze.alt < 0) { ctx.fillStyle = '#04050a'; ctx.fillRect(0, 0, w, h); }

  // Whose sky is whose, written low on the horizon under each region.
  ctx.font = 'italic 16px Georgia, serif'; ctx.textAlign = 'center'; ctx.shadowColor = '#03040a'; ctx.shadowBlur = 6;
  for (const r of sky.regions) {
    const d = direction(r.az, 2), s = cam.at(d.x, d.y, d.z);
    if (!s || s.x < 20 || s.x > w - 20 || s.y < 10 || s.y > h - 6) continue;
    ctx.globalAlpha = picked ? .45 : .9; ctx.fillStyle = r.color; ctx.fillText(r.name, s.x, s.y);
  }
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;

  // The picked memory's figure: its links joined the way a constellation is, and its name.
  if (picked) {
    const others = near.map(n => sky.byKey.get(n.other)).filter((p): p is SkyPin => !!p);
    ctx.lineCap = 'round';
    for (const [a, b] of figure(picked, others)) {
      const p = cam.at(a.x, a.y, a.z), q = cam.at(b.x, b.y, b.z);
      if (!p || !q) continue;
      ctx.strokeStyle = '#e9e4ff'; ctx.globalAlpha = .18; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      ctx.globalAlpha = .8; ctx.lineWidth = 1.1; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const from = cam.at(picked.x, picked.y, picked.z);
    if (from) {
      ctx.strokeStyle = '#fff3db'; ctx.lineWidth = 1.2;
      for (const extra of [8, 11.5 + Math.sin(now / 300)]) { ctx.beginPath(); ctx.arc(from.x, from.y, extra, 0, 2 * Math.PI); ctx.stroke(); }
      label(ctx, picked.star.title, from.x, from.y, w, h, true);
    }
  }
  return hits;
}
