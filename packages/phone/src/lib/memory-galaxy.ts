// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Time spiral as a galaxy on the spinning table. Time runs outward from a warm
// core: the oldest memories are near the middle and the newest at the tips. Each companion is an arm
// that winds out with his own memories along it; the memories nobody owns drift in the dark between
// the arms. The disk has a little thickness, more at the bulge, so tipping it edge-on shows a galaxy
// and not a plate, and coming closer moves you in among the stars.
import type { Companion } from './constellation';
import { ember, label, type TerrainNeighbour } from './memory-terrain';
import { hash } from './sky3d';
import { TAU, projector, type TableHit, type TiltView } from './tilt-table';
import { mapInk } from './map-ink';

export interface GalaxyStar {
  star: { key: string; owner: string | null; title: string; glow: number; anchored: boolean; date: string | null };
  color: string;
}
export interface GalaxyPin extends GalaxyStar { x: number; y: number; z: number; arm: number; t: number; priority: number }
export interface Arm { name: string; color: string; angle: number }
export interface Galaxy { arms: Arm[]; pins: GalaxyPin[]; byKey: Map<string, GalaxyPin>; dust: Float32Array; first: number; last: number }

/** The view the galaxy opens on: tipped back so the arms read as a disk. */
export const GALAXY_HOME = { spin: 0, tilt: .95, zoom: 1.05 };
/** How far the core reaches before the arms begin, and the radius of the tips. */
const CORE = .07, RIM = .5;
/** How many turns an arm makes from core to tip. */
const WIND = 1.15;
/** How far a memory strays from its arm's line, near the core and out at the tip, as a share of the radius. */
const STRAY_IN = .05, STRAY_OUT = .11;
/** Half the disk's thickness at the core and at the rim, in table units. */
const BULGE = .045, THIN = .008;
/** Unpickable grains of light along the arms, so a sparse arm still reads as a band. */
const DUST = 2600;
/** How much of a memory's place along its arm is elapsed time; the rest is how many came before it. */
const TIME = .4;
const SHARED_INK = '#ece6da';

/** Roughly normal, from two hashes, so most stars sit near their arm and a few stray. */
const normal = (u: number, v: number) => Math.sqrt(-2 * Math.log(Math.max(1e-6, u))) * Math.cos(TAU * v);

/** Where on its arm a memory of time `t` (0 the first day, 1 the last) sits, before it strays. */
export function armPoint(armAngle: number, t: number): { x: number; y: number; r: number; angle: number } {
  const r = CORE + (RIM - CORE) * Math.pow(t, .8);
  const angle = armAngle + WIND * TAU * (r - CORE) / (RIM - CORE);
  return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, r, angle };
}
/** Half the disk's thickness at radius r. */
export const thickness = (r: number) => THIN + (BULGE - THIN) * Math.exp(-r * r / (.018));

export function makeGalaxy(stars: GalaxyStar[], companions: Companion[]): Galaxy {
  const arms: Arm[] = companions.map((c, i) => ({ name: c.name, color: c.color ?? SHARED_INK, angle: TAU * i / Math.max(1, companions.length) - Math.PI / 2 }));
  const index = new Map(companions.map((c, i) => [c.slug, i]));
  const times = stars.map(s => (s.star.date ? Date.parse(s.star.date) : NaN));
  const dated = times.filter(Number.isFinite);
  const first = dated.length ? Math.min(...dated) : 0, last = dated.length ? Math.max(...dated) : 1;
  // How far along its life a memory is: part elapsed time, part how many memories came before it, so
  // a busy month takes up more of the arm and the last few weeks don't all pile up at the tips.
  const order = [...dated].sort((p, q) => p - q);
  const rank = (time: number) => {
    let lo = 0, hi = order.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (order[mid] < time) lo = mid + 1; else hi = mid; }
    return order.length > 1 ? lo / (order.length - 1) : .5;
  };
  const pins = stars.map((s, i): GalaxyPin => {
    const u = hash(s.star.key), v = hash(s.star.key + '#v'), w = hash(s.star.key + '#w'), q = hash(s.star.key + '#q');
    const own = s.star.owner !== null && index.has(s.star.owner);
    const arm = own ? index.get(s.star.owner!)! : -1;
    // An undated memory has no place in time, so it is scattered through the outer disk.
    const t = Number.isFinite(times[i]) ? TIME * (last > first ? (times[i] - first) / (last - first) : .5) + (1 - TIME) * rank(times[i]) : .55 + .45 * u;
    // A shared memory sits between two arms, half a gap round from a hashed one.
    const base = own ? arms[arm].angle : arms.length ? arms[Math.floor(q * arms.length) % arms.length].angle + Math.PI / arms.length : TAU * q;
    const p = armPoint(base, t);
    const stray = (STRAY_IN + (STRAY_OUT - STRAY_IN) * t) * p.r * (own ? 1 : 1.8);
    const along = normal(u, v) * stray, across = normal(v, w) * stray * .5;
    const tx = -Math.sin(p.angle), ty = Math.cos(p.angle);
    return {
      ...s, arm, t,
      x: p.x + Math.cos(p.angle) * along + tx * across, y: p.y + Math.sin(p.angle) * along + ty * across,
      z: normal(w, u) * thickness(p.r) * .5,
      priority: s.star.glow + (s.star.anchored ? .3 : 0) + .2 * u,
    };
  }).sort((a, b) => b.priority - a.priority || a.star.key.localeCompare(b.star.key));
  // The dust: x, y, z and arm for each grain (arm -1 for the dark between).
  const dust = new Float32Array(DUST * 4);
  for (let i = 0; i < DUST; i++) {
    const u = hash(`dust${i}`), v = hash(`dust${i}#v`), w = hash(`dust${i}#w`);
    const arm = arms.length ? i % arms.length : -1;
    const p = armPoint(arm >= 0 ? arms[arm].angle : TAU * u, Math.pow(u, .7));
    const stray = (STRAY_IN + (STRAY_OUT - STRAY_IN) * u) * p.r * 1.3;
    dust[i * 4] = p.x + normal(v, w) * stray; dust[i * 4 + 1] = p.y + normal(w, v) * stray;
    dust[i * 4 + 2] = normal(u, w) * thickness(p.r) * .5; dust[i * 4 + 3] = arm;
  }
  return { arms, pins, byKey: new Map(pins.map(p => [p.star.key, p])), dust, first, last };
}

/** How far the galaxy tips: right over, the same as the threads, so you can fly underneath it. Light
 *  adds to light, so it draws the same from either side. */
export const GALAXY_MAX_TILT = Math.PI - .2;

/** One frame of the galaxy. Light adds to light, so nothing needs sorting by depth. */
export function paintGalaxy(ctx: CanvasRenderingContext2D, w: number, h: number, galaxy: Galaxy, view: TiltView,
  selected: string | null, neighbours: readonly TerrainNeighbour[], now: number): TableHit[] {
  const P = projector(view, w, h), [a, b, c, d, e, f] = P.matrix;
  ctx.fillStyle = '#04050a'; ctx.fillRect(0, 0, w, h);
  const hits: TableHit[] = [];
  if (!galaxy.pins.length && !galaxy.arms.length) return hits;
  ctx.globalCompositeOperation = 'lighter';

  // The arms as soft bands of their own colour, laid on the disk.
  ctx.save(); ctx.transform(a, b, c, d, e, f); ctx.lineCap = 'round';
  for (const arm of galaxy.arms) {
    for (const [width, alpha] of [[.09, .05], [.045, .07], [.016, .09]] as const) {
      ctx.strokeStyle = arm.color; ctx.globalAlpha = alpha;
      for (let s = 0; s < 6; s++) {
        // In pieces, so the band widens as it winds out.
        ctx.beginPath();
        for (let k = 0; k <= 12; k++) {
          const p = armPoint(arm.angle, (s * 12 + k) / 72);
          if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
        }
        ctx.lineWidth = width * (.45 + .2 * s); ctx.stroke();
      }
    }
  }
  ctx.restore();

  // The core: a warm glow, taller than it is wide when the disk is tipped, because it is a bulge.
  const core = P.at(0, 0, 0), size = P.scale * .2;
  ctx.globalAlpha = 1;
  ctx.save(); ctx.translate(core.x, core.y); ctx.scale(1, Math.max(.35, Math.abs(P.flat) * .8 + .3));
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, size);
  glow.addColorStop(0, 'rgba(255,236,206,.9)'); glow.addColorStop(.18, 'rgba(255,196,140,.45)'); glow.addColorStop(.55, 'rgba(160,110,190,.12)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, size, 0, TAU); ctx.fill(); ctx.restore();

  // The dust.
  const { dust } = galaxy;
  for (let i = 0; i < dust.length; i += 4) {
    const s = P.at(dust[i], dust[i + 1], dust[i + 2]);
    if (s.x < 0 || s.y < 0 || s.x > w || s.y > h) continue;
    const arm = dust[i + 3];
    ctx.fillStyle = arm >= 0 ? galaxy.arms[arm].color : mapInk.shared;
    ctx.globalAlpha = .28 + .3 * hash(`dust${i}#a`);
    ctx.fillRect(s.x, s.y, 1.1, 1.1);
  }

  // The memories: the brightest ones as lights you can tap, a few to a patch of screen, the rest as
  // fine points so the arms stay full.
  const picked = selected ? galaxy.byKey.get(selected) : undefined;
  const near = neighbours.slice(0, 12), linked = new Set(near.map(n => n.other));
  const cell = Math.max(10, 25 / Math.sqrt(view.zoom)), taken = new Set<string>();
  for (const pin of galaxy.pins) {
    const s = P.at(pin.x, pin.y, pin.z);
    if (s.x < -8 || s.y < -8 || s.x > w + 8 || s.y > h + 8) continue;
    const active = pin === picked || linked.has(pin.star.key);
    const tint = pin.star.owner ? pin.color : mapInk.shared;
    const tile = Math.floor(s.x / cell) + ':' + Math.floor(s.y / cell);
    if (taken.has(tile) && !active) {
      ctx.globalAlpha = picked ? .15 : .5; ctx.fillStyle = tint; ctx.fillRect(s.x - .7, s.y - .7, 1.4, 1.4);
      continue;
    }
    taken.add(tile);
    const focus = pin === picked;
    const core = focus ? 3.6 : active ? 3 : (.8 + 1.3 * pin.star.glow) * (pin.star.owner ? 1 : .6);
    const beat = now ? .8 + .2 * Math.sin(now / (700 + 900 * hash(pin.star.key + '/beat')) + TAU * hash(pin.star.key + '/phase')) : 1;
    ctx.globalAlpha = (picked && !active ? .25 : 1) * beat;
    const halo = core * 2.7;
    ctx.drawImage(ember(tint), s.x - halo, s.y - halo, halo * 2, halo * 2);
    ctx.fillStyle = '#fff8ec'; ctx.beginPath(); ctx.arc(s.x, s.y, core * .5, 0, TAU); ctx.fill();
    hits.push({ key: pin.star.key, x: s.x, y: s.y, radius: Math.max(4, core * 2) });
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

  // Whose arm is whose, at its tip, and where time starts.
  ctx.font = 'italic 16px Georgia, serif'; ctx.textAlign = 'center'; ctx.shadowColor = '#04050a'; ctx.shadowBlur = 6; ctx.fillStyle = '#f4e8d8';
  ctx.globalAlpha = picked ? .4 : .92;
  for (const arm of galaxy.arms) {
    if (!arm.name) continue;
    const tip = armPoint(arm.angle, 1.04), s = P.at(tip.x, tip.y, 0);
    ctx.fillText(arm.name, Math.max(28, Math.min(w - 28, s.x)), Math.max(16, Math.min(h - 8, s.y)));
  }
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;

  if (picked) {
    const from = P.at(picked.x, picked.y, picked.z);
    ctx.lineCap = 'round';
    for (const n of near) {
      const other = galaxy.byKey.get(n.other);
      if (!other) continue;
      const to = P.at(other.x, other.y, other.z), dx = to.x - from.x, dy = to.y - from.y;
      ctx.strokeStyle = other.star.owner ? other.color : mapInk.shared;
      const thread = () => {
        ctx.beginPath(); ctx.moveTo(from.x, from.y);
        ctx.quadraticCurveTo(from.x + dx * .5 - dy * .18, from.y + dy * .5 + dx * .18, to.x, to.y); ctx.stroke();
      };
      ctx.globalAlpha = .2 + .2 * n.weight; ctx.lineWidth = 5 + 2 * n.weight; thread();
      ctx.globalAlpha = .7 + .3 * n.weight; ctx.lineWidth = 1.2 + n.weight * .7; thread();
    }
    ctx.globalAlpha = 1; ctx.strokeStyle = '#fff3db'; ctx.lineWidth = 1.2;
    for (const extra of [8, 11.5 + Math.sin(now / 300)]) { ctx.beginPath(); ctx.arc(from.x, from.y, extra, 0, TAU); ctx.stroke(); }
    label(ctx, picked.star.title, from.x, from.y, w, h, true);
  }
  return hits;
}
