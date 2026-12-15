// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Core: Core Defense's first home, back beside Birch's fire. A data core
// on a circuit board, a turret that turns to where you aim, and the viruses
// it was built against: packets, worms, leaks that spread, and trojans
// dressed as the core's own data that split open close in.
//
// The rules are the fire's (hearth-logic.ts); the fire's creatures map one
// for one: shade is a packet, moth a worm, creep a leak, wisp a trojan.
// Everything is drawn from code and coloured from them palette.

import { type Paint, clearOf, mixHex } from './arcade-kit';
import { CX, CY, FIELD_H, FIELD_W, FIRE_R } from './hearth-logic';
import type { Creature, HearthScene, Tones } from './hearth-scene';

/**
 * The core runs cool where the fire runs warm, but them colours lead and the
 * cyan only leans on them, so it wears their theme without going flat (theirs,
 * Nov 28 2026: it did not go along with the theme colours).
 */
export function coreTones(p: Paint): Tones {
  return {
    outer: mixHex(p.primary, '#2fd4ff', 0.18),
    mid: mixHex(p.spark, '#7cf3ff', 0.2),
    core: mixHex('#ffffff', p.primary, 0.3),
    light: mixHex(p.primary, '#3aa8ff', 0.2),
    ember: mixHex(p.spark, '#a6f8ff', 0.25),
  };
}

/**
 * Each kind of virus wears a different colour from their theme, so they read
 * apart from each other and from the board. Packets take them secondary, worms them
 * spark, leaks them glow; each is lifted a little so it stands off the dark.
 */
export function virusTones(p: Paint, kind: string = 'shade') {
  const from = kind === 'moth' ? p.spark : kind === 'creep' ? p.glow : p.secondary;
  const body = p.light ? mixHex(from, '#000000', 0.12) : mixHex(from, '#ffffff', 0.18);
  return {
    body,
    edge: p.light ? mixHex(body, '#000000', 0.3) : mixHex(body, '#ffffff', 0.45),
    dark: p.light ? mixHex(p.text, '#000000', 0.2) : mixHex(p.page, '#000000', 0.35),
  };
}

function boardColours(p: Paint) {
  return p.light
    ? { base: mixHex(p.page, p.secondary, 0.22), trace: mixHex(p.page, p.text, 0.25), pad: mixHex(p.page, p.text, 0.38) }
    : { base: mixHex(mixHex(p.surface, p.velvet, 0.35), '#04121a', 0.12), trace: mixHex(p.surface, p.primary, 0.4), pad: mixHex(p.surface, p.primary, 0.58) };
}

interface Trace { pts: { x: number; y: number }[]; len: number }
interface Bit { trace: number; at: number; speed: number }

export function coreScene(rand: () => number = Math.random): HearthScene {
  // Traces run in from the edges toward the core, turning at right angles,
  // and stop short of it. Bits of light run inward along them.
  const traces: Trace[] = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const far = 260;
    const near = 46 + rand() * 18;
    const sx = CX + Math.cos(a) * far;
    const sy = CY + Math.sin(a) * far;
    const ex = CX + Math.cos(a) * near;
    const ey = CY + Math.sin(a) * near;
    // One elbow: across first, then down, or the other way round.
    const elbow = rand() < 0.5 ? { x: ex, y: sy } : { x: sx, y: ey };
    const pts = [{ x: sx, y: sy }, elbow, { x: ex, y: ey }];
    const len = Math.hypot(elbow.x - sx, elbow.y - sy) + Math.hypot(ex - elbow.x, ey - elbow.y);
    return { pts, len };
  });
  let bits: Bit[] = [];
  const chips = Array.from({ length: 9 }, () => ({
    x: rand() * FIELD_W,
    y: rand() * FIELD_H,
    w: 14 + rand() * 18,
    h: 8 + rand() * 12,
  })).filter((c) => Math.hypot(c.x - CX, c.y - CY) > 90);
  const nodes = Array.from({ length: 6 }, (_, i) => ({ a: (i / 6) * Math.PI * 2, phase: rand() * 6 }));

  const along = (t: Trace, d: number) => {
    const [a, b, c] = t.pts;
    const first = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= first) {
      const k = first ? d / first : 0;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    const second = Math.hypot(c.x - b.x, c.y - b.y);
    const k = second ? Math.min(1, (d - first) / second) : 1;
    return { x: b.x + (c.x - b.x) * k, y: b.y + (c.y - b.y) * k };
  };

  let cache: { key: string; canvas: HTMLCanvasElement } | null = null;
  const boardCanvas = (p: Paint) => {
    const key = [p.page, p.surface, p.velvet, p.text, p.glow, p.secondary, p.spark, p.light].join('|');
    if (cache?.key === key) return cache.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(FIELD_W * dpr);
    canvas.height = Math.round(FIELD_H * dpr);
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const col = boardColours(p);
    g.fillStyle = col.base;
    g.fillRect(0, 0, FIELD_W, FIELD_H);
    // A faint grid.
    g.strokeStyle = col.trace;
    g.globalAlpha = 0.18;
    g.lineWidth = 0.5;
    for (let x = 0; x <= FIELD_W; x += 17) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, FIELD_H);
      g.stroke();
    }
    for (let y = 0; y <= FIELD_H; y += 17) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(FIELD_W, y);
      g.stroke();
    }
    // Chips scattered on the board, with their little legs.
    g.globalAlpha = 0.6;
    for (const c of chips) {
      g.fillStyle = col.pad;
      g.fillRect(c.x - c.w / 2, c.y - c.h / 2, c.w, c.h);
      g.fillStyle = col.trace;
      for (let k = 0; k < Math.floor(c.w / 5); k++) {
        const lx = c.x - c.w / 2 + 2.5 + k * 5;
        g.fillRect(lx, c.y - c.h / 2 - 2, 1.2, 2);
        g.fillRect(lx, c.y + c.h / 2, 1.2, 2);
      }
    }
    // The traces, ending in a solder pad.
    g.globalAlpha = 0.7;
    g.strokeStyle = col.trace;
    g.lineWidth = 1.5;
    g.lineJoin = 'round';
    for (const t of traces) {
      g.beginPath();
      g.moveTo(t.pts[0].x, t.pts[0].y);
      for (const pt of t.pts.slice(1)) g.lineTo(pt.x, pt.y);
      g.stroke();
      const end = t.pts[t.pts.length - 1];
      g.fillStyle = col.pad;
      g.beginPath();
      g.arc(end.x, end.y, 2.4, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    cache = { key, canvas };
    return canvas;
  };

  return {
    tones: coreTones,

    step(frames) {
      if (frames % 9 === 0) bits.push({ trace: Math.floor(rand() * traces.length), at: 0, speed: 1.1 + rand() * 1.2 });
      for (const b of bits) b.at += b.speed;
      bits = bits.filter((b) => b.at < traces[b.trace].len);
    },

    drawGround(ctx, p, light, frames) {
      ctx.drawImage(boardCanvas(p), 0, 0, FIELD_W, FIELD_H);
      const tones = coreTones(p);
      // The core's glow on the board, humming rather than flickering.
      const r = light * (1 + Math.sin(frames / 20) * 0.025);
      const pool = ctx.createRadialGradient(CX, CY, 8, CX, CY, r);
      pool.addColorStop(0, tones.light);
      pool.addColorStop(1, clearOf(tones.light));
      ctx.globalAlpha = p.light ? 0.22 : 0.36;
      ctx.fillStyle = pool;
      ctx.fillRect(0, 0, FIELD_W, FIELD_H);
      ctx.globalAlpha = 1;
      // Data running home along the traces.
      ctx.fillStyle = tones.ember;
      ctx.shadowColor = tones.outer;
      ctx.shadowBlur = 6;
      for (const b of bits) {
        const at = along(traces[b.trace], b.at);
        ctx.globalAlpha = 0.75;
        ctx.fillRect(at.x - 1.4, at.y - 1.4, 2.8, 2.8);
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    },

    drawFire(ctx, p, frames, out, aim) {
      const tones = coreTones(p);
      const col = boardColours(p);
      const housing = p.light ? mixHex(p.page, p.text, 0.55) : mixHex(p.surface, p.text, 0.32);
      // A hexagonal housing, lit on its inner edge.
      ctx.fillStyle = housing;
      ctx.strokeStyle = out ? col.trace : tones.outer;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const x = CX + Math.cos(a) * (FIRE_R + 7);
        const y = CY + Math.sin(a) * (FIRE_R + 7);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.fill();
      ctx.globalAlpha = out ? 0.4 : 0.8;
      ctx.stroke();
      ctx.globalAlpha = 1;
      // Six nodes on the housing, blinking in turn.
      for (const n of nodes) {
        const blink = out ? 0 : 0.5 + 0.5 * Math.sin(frames / 10 + n.phase);
        ctx.fillStyle = out ? col.pad : tones.mid;
        ctx.globalAlpha = 0.35 + blink * 0.65;
        ctx.beginPath();
        ctx.arc(CX + Math.cos(n.a) * (FIRE_R + 3), CY + Math.sin(n.a) * (FIRE_R + 3), 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (out) {
        // Dark, with a crack across it.
        ctx.fillStyle = mixHex(housing, '#000000', 0.35);
        ctx.beginPath();
        ctx.arc(CX, CY, FIRE_R - 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = col.trace;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(CX - 9, CY - 6);
        ctx.lineTo(CX - 2, CY - 1);
        ctx.lineTo(CX + 1, CY - 5);
        ctx.lineTo(CX + 9, CY + 4);
        ctx.stroke();
        return;
      }
      // The turret: a barrel that turns to where you aim.
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(aim);
      ctx.fillStyle = housing;
      ctx.strokeStyle = tones.outer;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(4, -3.5, FIRE_R + 3, 7, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = tones.ember;
      ctx.fillRect(FIRE_R + 3, -1.5, 3, 3);
      ctx.restore();
      // The core itself: a ring and a bright heart, breathing.
      const pulse = 1 + Math.sin(frames / 12) * 0.08;
      ctx.shadowColor = tones.outer;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = tones.outer;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(CX, CY, (FIRE_R - 6) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      const heart = ctx.createRadialGradient(CX, CY, 0, CX, CY, (FIRE_R - 8) * pulse);
      heart.addColorStop(0, tones.core);
      heart.addColorStop(0.6, tones.mid);
      heart.addColorStop(1, clearOf(tones.mid));
      ctx.fillStyle = heart;
      ctx.beginPath();
      ctx.arc(CX, CY, (FIRE_R - 8) * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      // A slow ring of light orbiting it.
      ctx.strokeStyle = tones.mid;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(CX, CY, FIRE_R - 3, frames / 30, frames / 30 + Math.PI * 0.6);
      ctx.stroke();
      ctx.globalAlpha = 1;
    },

    drawCreature(ctx, c, p, frames) {
      const v = virusTones(p, c.kind);
      switch (c.kind) {
        case 'shade': {
          // A packet: a small square turned on its corner, tumbling, with a lit core.
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.rotate(frames / 30 + c.phase);
          ctx.fillStyle = v.body;
          ctx.strokeStyle = v.edge;
          ctx.lineWidth = 1;
          const s = c.r * 0.9;
          ctx.beginPath();
          ctx.rect(-s, -s, s * 2, s * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = v.dark;
          ctx.fillRect(-s * 0.4, -s * 0.4, s * 0.8, s * 0.8);
          ctx.restore();
          break;
        }
        case 'moth': {
          // A worm: segments trailing back along its line, wriggling.
          const back = c.heading + Math.PI;
          for (let i = 3; i >= 0; i--) {
            const off = Math.sin(frames / 6 + c.phase - i * 0.9) * 3;
            const x = c.x + Math.cos(back) * i * c.r * 0.7 + Math.cos(back + Math.PI / 2) * off;
            const y = c.y + Math.sin(back) * i * c.r * 0.7 + Math.sin(back + Math.PI / 2) * off;
            const r = c.r * (0.62 - i * 0.09);
            ctx.fillStyle = i === 0 ? v.body : mixHex(v.body, v.dark, 0.25 + i * 0.12);
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = v.edge;
          ctx.beginPath();
          ctx.arc(c.x + Math.cos(c.heading) * c.r * 0.3, c.y + Math.sin(c.heading) * c.r * 0.3, 1.4, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'creep': {
          // A leak: corrupted pixels spreading out, jittering at the edges.
          const cell = 3;
          const reach = c.r * 1.15;
          for (let gx = -reach; gx <= reach; gx += cell) {
            for (let gy = -reach; gy <= reach; gy += cell) {
              const d = Math.hypot(gx, gy);
              if (d > reach) continue;
              const edge = d / reach;
              const flick = Math.sin(frames / 5 + gx * 1.3 + gy * 0.7 + c.phase);
              if (edge > 0.7 && flick < 0) continue;
              ctx.globalAlpha = 0.9 - edge * 0.5;
              ctx.fillStyle = flick > 0.6 ? v.edge : edge < 0.5 ? v.dark : v.body;
              ctx.fillRect(c.x + gx - cell / 2, c.y + gy - cell / 2, cell - 0.5, cell - 0.5);
            }
          }
          ctx.globalAlpha = 1;
          break;
        }
        case 'wisp': {
          // A trojan: dressed as the core's own data, a little too bright,
          // with a red edge that gives it away if you look.
          const tones = coreTones(p);
          const pulse = 1 + Math.sin(frames / 5 + c.phase) * 0.15;
          const halo = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r * 2 * pulse);
          halo.addColorStop(0, tones.ember);
          halo.addColorStop(1, clearOf(tones.ember));
          ctx.fillStyle = halo;
          ctx.globalAlpha = 0.55;
          ctx.fillRect(c.x - c.r * 2.4, c.y - c.r * 2.4, c.r * 4.8, c.r * 4.8);
          ctx.globalAlpha = 1;
          ctx.fillStyle = mixHex(tones.ember, '#ffffff', 0.4);
          ctx.fillRect(c.x - c.r * 0.5 * pulse, c.y - c.r * 0.5 * pulse, c.r * pulse, c.r * pulse);
          ctx.strokeStyle = v.edge;
          ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(frames / 9 + c.phase));
          ctx.lineWidth = 1;
          ctx.strokeRect(c.x - c.r * 0.7 * pulse, c.y - c.r * 0.7 * pulse, c.r * 1.4 * pulse, c.r * 1.4 * pulse);
          ctx.globalAlpha = 1;
          break;
        }
      }
    },

    drawDark(ctx, p, light) {
      // Signal fading past the core's reach, with faint scanlines in it.
      const dark = p.light ? mixHex(p.text, '#000000', 0.25) : mixHex(p.page, '#00060a', 0.65);
      const vg = ctx.createRadialGradient(CX, CY, light * 0.9, CX, CY, Math.max(light * 2.6, 260));
      vg.addColorStop(0, clearOf(dark));
      vg.addColorStop(1, dark);
      ctx.globalAlpha = p.light ? 0.42 : 0.8;
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, FIELD_W, FIELD_H);
      ctx.globalAlpha = p.light ? 0.04 : 0.07;
      ctx.fillStyle = '#000000';
      for (let y = 0; y < FIELD_H; y += 3) ctx.fillRect(0, y, FIELD_W, 1);
      ctx.globalAlpha = 1;
    },
  };
}
