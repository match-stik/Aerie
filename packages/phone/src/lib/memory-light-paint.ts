// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import type { Star, Line } from './constellation';
import { facing, hash, project, rotate, type Vec3 } from './sky3d';
import { detailBlend, guideLights, lightNeighbourhood, type Adjacent, type LightLook } from './memory-light-volume';

interface Lamp { star: Star; home: Vec3; color: string }
interface Camera { yaw: number; pitch: number; zoom: number }
export interface LightHit { x: number; y: number; r: number; front: number; key: string }
interface Mark extends LightHit { lamp: Lamp; alpha: number }
const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ring = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
};

function orbSprite(color: string) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 80;
  const g = tile.getContext('2d')!;
  const aura = g.createRadialGradient(40, 40, 6, 40, 40, 40);
  aura.addColorStop(0, color + '8c'); aura.addColorStop(.34, color + '30'); aura.addColorStop(1, color + '00');
  g.fillStyle = aura; g.fillRect(0, 0, 80, 80);
  const bead = g.createRadialGradient(37, 36, .6, 40, 40, 10);
  bead.addColorStop(0, '#fffaf0'); bead.addColorStop(.48, color); bead.addColorStop(1, color + 'af');
  g.fillStyle = bead; g.beginPath(); g.arc(40, 40, 10, 0, TAU); g.fill();
  return tile;
}

function caption(ctx: CanvasRenderingContext2D, mark: Mark, w: number, h: number, above: boolean) {
  const width = Math.min(w * .45, 210);
  ctx.font = '500 13px system-ui, sans-serif';
  let words = mark.lamp.star.title;
  if (ctx.measureText(words).width > width) {
    while (words.length && ctx.measureText(words + '…').width > width) words = words.slice(0, -1);
    words += '…';
  }
  const measured = ctx.measureText(words).width;
  const right = mark.x + mark.r + 10;
  const x = Math.max(5, right + measured < w - 4 ? right : mark.x - mark.r - measured - 10);
  const y = Math.min(h - 6, Math.max(17, mark.y + (above ? -10 : 17)));
  ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = '#080d17';
  ctx.strokeText(words, x, y); ctx.fillStyle = '#f1f0ed'; ctx.fillText(words, x, y);
}

// Neighbours leaving a soma in a similar direction share the base of a tapering
// trunk. The split curves terminate only at their corresponding graph nodes.
function pathway(ctx: CanvasRenderingContext2D, a: Mark, b: Mark, blend: number, weight: number, cross: boolean) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const direction = Math.atan2(dy, dx);
  const sector = Math.round(direction / (Math.PI / 3)) * Math.PI / 3;
  const stem = Math.min(29, length * .26) * blend;
  const tx = a.x + stem * Math.cos(sector), ty = a.y + stem * Math.sin(sector);
  const bend = (hash(a.key + '/' + b.key) - .5) * Math.min(length * .53, 68) * blend;
  const nx = -dy / length, ny = dx / length;
  const midX = lerp(tx, b.x, .54) + nx * bend, midY = lerp(ty, b.y, .54) + ny * bend;
  ctx.strokeStyle = b.lamp.color; ctx.lineCap = 'round';
  if (stem > 1 && !cross) {
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(tx, ty);
    ctx.lineWidth = 1.1 + blend * 2.5; ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(cross ? a.x : tx, cross ? a.y : ty);
  const departure = Math.min(28, length * .23) * blend;
  ctx.bezierCurveTo(tx + Math.cos(sector) * departure, ty + Math.sin(sector) * departure,
    midX - dx * .14, midY - dy * .14, midX, midY);
  ctx.bezierCurveTo(midX + dx * .14, midY + dy * .14,
    b.x - dx * .18 - nx * bend * .48, b.y - dy * .18 - ny * bend * .48, b.x, b.y);
  ctx.lineWidth = cross ? .65 : 1 + .7 * weight; ctx.stroke();
  if (!cross && blend > .25 && length > 28) {
    // A fine companion filament rejoins the same fibre before its terminal.
    ctx.beginPath(); ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(lerp(tx, midX, .48) + nx * 8 * blend, lerp(ty, midY, .48) + ny * 8 * blend, midX, midY);
    ctx.lineWidth = .55 * blend; ctx.stroke();
  }
}

export function makeLightPainter(look: LightLook, lamps: Lamp[], graph: Adjacent, web: Line[], selected: string | null,
  ownerInks: string[]) {
  const all = new Map(lamps.map(lamp => [lamp.star.key, lamp]));
  const root = selected ? all.get(selected) : undefined;
  const local = root ? lightNeighbourhood(root.star.key, graph) : undefined;
  const basis = root ? facing(root.home) : { yaw: 0, pitch: 0 };
  const guides = lamps.length ? guideLights(look) : [];
  const guideInks = ownerInks.length ? ownerInks : ['#ced4eb'];
  // Draw a stable sample at archive scale. Selected/search results and all
  // displayed graph neighbours always survive the overview's detail budget.
  // Calm, not five thousand lights at once.
  // The warmest memories lead (with a little chance mixed in so the sky isn't
  // only the loudest drawer); the rest stay as fine dust behind them, unpickable.
  let displayed = lamps;
  let dust: Lamp[] = [];
  const ranked = lamps.map(lamp => ({ lamp, rank: .65 * lamp.star.glow + .35 * hash(lamp.star.key + '/overview') }))
    .sort((a, b) => b.rank - a.rank);
  if (lamps.length > 420) {
    const keys = new Set(ranked.slice(0, 420).map(r => r.lamp.star.key));
    for (const key of local?.positions.keys() ?? []) keys.add(key);
    displayed = lamps.filter(lamp => keys.has(lamp.star.key));
    dust = ranked.slice(420, 2200).map(r => r.lamp).filter(lamp => !keys.has(lamp.star.key));
  }
  const bright = new Set(ranked.slice(0, Math.min(48, Math.ceil(ranked.length * .12))).map(r => r.lamp.star.key));
  const sprite = new Map([...new Set(displayed.map(lamp => lamp.color))].map(ink => [ink, orbSprite(ink)]));
  const crossEdges = local?.edges.filter(e => e.cross).sort((a, b) => b.weight - a.weight).slice(0, 14) ?? [];
  const closeEdges = [...(local?.edges.filter(e => !e.cross) ?? []), ...crossEdges];
  const backgroundLinks = web.filter(link => !local?.positions.has(link.a) && !local?.positions.has(link.b)).slice(0, 48);
  return (ctx: CanvasRenderingContext2D, w: number, h: number, c: Camera, t = 0): LightHit[] => {
    const blend = root ? detailBlend(c.zoom) : 0;
    const fit = Math.min(w, h) * (look === 'lightBrain' ? .53 : .61);
    const cx = w / 2, cy = h / 2;
    // As the side profile tips into plan view, the midline comes upright.
    const roll = look === 'lightBrain' ? Math.sin(c.pitch) ** 3 * Math.PI / 2 : 0;
    const cos = Math.cos(roll), sin = Math.sin(roll);
    const onVolume = (home: Vec3) => {
      const turn = rotate(home, c.yaw, c.pitch);
      const p = project(turn, 0, 0, fit, c.zoom);
      return { x: cx + p.x * cos - p.y * sin, y: cy + p.x * sin + p.y * cos, front: p.front };
    };
    ctx.save();
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * .68);
    ctx.fillStyle = '#04050a'; ctx.fillRect(0, 0, w, h); // Every map stands on the same black, the galaxy's, so the lights stand out.
    if (blend < 1) {
      let previous: ReturnType<typeof onVolume> | undefined;
      for (const dot of guides) {
        const p = onVolume(dot.home);
        const ink = guideInks[dot.ink % guideInks.length];
        if (dot.trail && previous) {
          // The folds are trails of light: a soft halo under a fine line, the
          // creases brighter than the furrows between them.
          const f = p.front ** 2, lit = (1 - blend) * (dot.major ? .04 + .3 * f : .012 + .12 * f);
          ctx.strokeStyle = ink; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(previous.x, previous.y); ctx.lineTo(p.x, p.y);
          ctx.lineWidth = dot.major ? 3.2 : 2; ctx.globalAlpha = lit * .22; ctx.stroke();
          ctx.lineWidth = dot.major ? .8 : .5; ctx.globalAlpha = lit; ctx.stroke();
        }
        previous = p;
        if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
        ctx.fillStyle = ink;
        ctx.globalAlpha = (1 - blend) * dot.strength * (.16 + .83 * p.front ** 1.5);
        const sz = (.65 + 1.42 * p.front) * Math.sqrt(c.zoom);
        ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
    }
    if (blend < 1 && dust.length) {
      for (const lamp of dust) {
        const p = onVolume(lamp.home);
        if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
        ctx.fillStyle = lamp.color;
        ctx.globalAlpha = (1 - blend) * (.05 + .32 * p.front ** 2) * (root ? .5 : 1);
        const sz = .6 + .9 * p.front;
        ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
    }
    const marks = new Map<string, Mark>();
    const scale = Math.min(w, h) * .43 * Math.max(1, Math.sqrt(c.zoom / 3.4));
    for (const lamp of displayed) {
      const key = lamp.star.key, q = local?.positions.get(key);
      if (blend === 1 && !q) continue;
      let { x, y, front } = onVolume(lamp.home);
      if (q && blend > 0) {
        const turned = rotate(q, c.yaw - basis.yaw, c.pitch - basis.pitch);
        const perspective = 2.8 / (2.8 - turned.z);
        x = lerp(x, cx + turned.x * scale * perspective, blend);
        y = lerp(y, cy - turned.y * scale * perspective, blend);
        front = lerp(front, .65 + .3 * turned.z, blend);
      }
      const lead = bright.has(key);
      // A slow twinkle, each star on its own beat; still when motion is reduced (t = 0).
      const twinkle = t ? .8 + .2 * Math.sin(t / (900 + 700 * hash(key + '/beat')) + TAU * hash(key + '/phase')) : 1;
      const r = lerp((.95 + 1.9 * lamp.star.glow) * (.45 + .75 * front) * (lead ? 1.45 : .85), (key === selected ? 7 : 3.7 + lamp.star.glow * 1.8), blend);
      // Brighter than first drawn, nearer the galaxy's.
      const alpha = q ? .78 + .22 * front : (1 - blend) * (.3 + .7 * front) * (root ? .74 : lead ? 1 : .78) * twinkle;
      marks.set(key, { x, y, front, r, alpha, key, lamp });
    }
    const line = (a: string, b: string, alpha: number, weight: number, cross: boolean, curve: number) => {
      const start = marks.get(a), end = marks.get(b);
      if (!start || !end || alpha <= .003) return;
      ctx.globalAlpha = alpha;
      pathway(ctx, start, end, curve, weight, cross);
    };
    for (const link of backgroundLinks) {
      const a = marks.get(link.a), b = marks.get(link.b);
      if (a && b && Math.hypot(a.x - b.x, a.y - b.y) < .32 * Math.min(w, h)) {
        line(link.a, link.b, .15 * (1 - blend), link.weight, true, 0);
      }
    }
    for (const edge of closeEdges) {
      const primary = edge.a === selected;
      const alpha = edge.cross ? .17 * blend : primary ? (edge.b === local?.closest ? .95 : .52) : .68 * blend;
      line(edge.a, edge.b, alpha, edge.weight, edge.cross, blend);
    }
    const hits: LightHit[] = [];
    const ordered = [...marks.values()].sort((a, b) => a.front - b.front);
    for (const mark of ordered) {
      if (mark.alpha < .06 || mark.x < -8 || mark.x > w + 8 || mark.y < -8 || mark.y > h + 8) continue;
      ctx.globalAlpha = mark.alpha;
      const size = mark.r * 8;
      ctx.drawImage(sprite.get(mark.lamp.color)!, mark.x - size / 2, mark.y - size / 2, size, size);
      hits.push(mark);
    }
    if (!root) {
      // Name the brightest few that face the viewer, spaced so the words never pile up.
      const named: Mark[] = [];
      for (const mark of [...marks.values()].filter(m => bright.has(m.key) && m.front > .82).sort((a, b) => b.lamp.star.glow - a.lamp.star.glow)) {
        if (named.length >= 3) break;
        if (mark.x < 30 || mark.x > w - 30 || mark.y < 24 || mark.y > h - 24) continue;
        // A name runs to the right of its star, so two names clash when they share a row.
        if (named.some(n => Math.abs(n.y - mark.y) < 26 && Math.abs(n.x - mark.x) < 230)) continue;
        named.push(mark);
      }
      ctx.globalAlpha = .82;
      for (const mark of named) caption(ctx, mark, w, h, true);
    }
    const focus = root ? marks.get(root.star.key) : undefined;
    const inside = (m: Mark) => m.x >= 0 && m.x <= w && m.y >= 0 && m.y <= h;
    if (focus && inside(focus)) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#fff3da'; ctx.lineWidth = 1.1;
      ring(ctx, focus.x, focus.y, focus.r + 3); ring(ctx, focus.x, focus.y, focus.r + 5.5);
      const other = local?.closest ? marks.get(local.closest) : undefined;
      if (other && inside(other) && Math.hypot(other.x - focus.x, other.y - focus.y) > 45) {
        caption(ctx, other, w, h, other.y < focus.y);
      }
      caption(ctx, focus, w, h, !other || focus.y < other.y);
    }
    ctx.restore();
    return hits;
  };
}
