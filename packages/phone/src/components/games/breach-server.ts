// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Server: Firewall Breach as it always was, brought onto the arcade kit.
// A dark board of circuit traces with packets running along them, firewall
// cells that show their hits left as pips, and a hex shield along the bottom.
// Everything is mixed from them palette, so it changes with the theme.
import { type Paint, clearOf, mixHex } from './arcade-kit';
import { FIELD_H, FIELD_W, type PowerType, SHIELD_Y } from './breach-logic';
import { blockEdge, dayBalls, inkOn, vivid } from './breach-tones';
import type { BreachRun, BreachWorld } from './breach-worlds';

interface Trace { pts: [number, number][]; len: number }
interface Packet { trace: number; t: number; speed: number }

/** The board's two ends, top and bottom. */
export function serverSky(p: Paint): [string, string] {
  return p.light
    ? [mixHex(p.page, p.primary, 0.06), mixHex(p.surface, p.primary, 0.16)]
    : [mixHex(p.page, '#000000', 0.3), mixHex(p.surface, p.velvet, 0.3)];
}

function makeTraces(rand: () => number): Trace[] {
  const cell = 20;
  const traces: Trace[] = [];
  for (let i = 0; i < 14; i++) {
    let x = Math.floor(rand() * (FIELD_W / cell)) * cell;
    let y = Math.floor(rand() * (FIELD_H / cell)) * cell;
    const pts: [number, number][] = [[x, y]];
    for (let s = 0; s < 4; s++) {
      // Circuit runs: straight along, then a 45 degree turn, as on a board.
      const run = (2 + Math.floor(rand() * 5)) * cell;
      const dir = Math.floor(rand() * 4);
      if (dir === 0) x += run;
      else if (dir === 1) x -= run;
      else if (dir === 2) y += run;
      else { x += cell; y += cell; }
      pts.push([Math.max(0, Math.min(FIELD_W, x)), Math.max(0, Math.min(FIELD_H, y))]);
    }
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (len > 0) traces.push({ pts, len });
  }
  return traces;
}

function pointOn(tr: Trace, t: number): [number, number] {
  let d = t * tr.len;
  for (let k = 1; k < tr.pts.length; k++) {
    const [ax, ay] = tr.pts[k - 1];
    const [bx, by] = tr.pts[k];
    const seg = Math.hypot(bx - ax, by - ay);
    if (d <= seg || k === tr.pts.length - 1) {
      const f = seg ? Math.min(1, d / seg) : 0;
      return [ax + (bx - ax) * f, ay + (by - ay) * f];
    }
    d -= seg;
  }
  return tr.pts[0];
}

const LOOK = { sat: 0.6, dark: 0.62, light: 0.42 };

function powerColor(type: PowerType, p: Paint): string {
  switch (type) {
    case 'split': return vivid(p.secondary, p.page, LOOK);
    case 'width': return vivid(p.glow, p.page, LOOK);
    case 'pierce': return vivid(p.primary, p.page, LOOK, p.light ? -0.1 : 0.1);
    case 'overclock': return vivid(mixHex(p.spark, '#ff4d4d', 0.45), p.page, LOOK);
  }
}

export function serverWorld(rand: () => number = Math.random): BreachWorld {
  const traces = makeTraces(rand);
  const packets: Packet[] = Array.from({ length: 10 }, () => ({
    trace: Math.floor(rand() * traces.length),
    t: rand(),
    speed: 0.002 + rand() * 0.004,
  }));
  let frames = 0;
  let hurry = 1;

  const behind = (p: Paint) => {
    const [top, bottom] = serverSky(p);
    return mixHex(top, bottom, 0.3);
  };

  return {
    look: LOOK,
    breaks: 'bits',
    behind,

    step(run: BreachRun) {
      frames++;
      // A long combo makes the board run hot.
      hurry += ((run.playing ? 1 + Math.min(run.combo, 12) * 0.25 : 0.6) - hurry) * 0.05;
      for (const pk of packets) {
        pk.t += pk.speed * hurry;
        if (pk.t > 1) {
          pk.t = 0;
          pk.trace = Math.floor(rand() * traces.length);
        }
      }
    },

    drawBackdrop(ctx, p, run) {
      const [top, bottom] = serverSky(p);
      const bg = ctx.createLinearGradient(0, 0, 0, FIELD_H);
      bg.addColorStop(0, top);
      bg.addColorStop(1, bottom);
      ctx.fillStyle = bg;
      ctx.fillRect(-20, -20, FIELD_W + 40, FIELD_H + 40);

      // A faint grid, then the traces over it.
      const mid = behind(p);
      ctx.strokeStyle = mixHex(mid, p.primary, p.light ? 0.22 : 0.2);
      ctx.lineWidth = 0.5;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      for (let x = 20; x < FIELD_W; x += 20) { ctx.moveTo(x, 0); ctx.lineTo(x, FIELD_H); }
      for (let y = 20; y < FIELD_H; y += 20) { ctx.moveTo(0, y); ctx.lineTo(FIELD_W, y); }
      ctx.stroke();

      ctx.strokeStyle = mixHex(mid, p.glow, p.light ? 0.4 : 0.35);
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.55;
      for (const tr of traces) {
        ctx.beginPath();
        tr.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        // The pads at each end of a run.
        ctx.fillStyle = ctx.strokeStyle;
        for (const [x, y] of [tr.pts[0], tr.pts[tr.pts.length - 1]]) {
          ctx.beginPath();
          ctx.arc(x, y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Packets running along the traces.
      for (const pk of packets) {
        const [x, y] = pointOn(traces[pk.trace], pk.t);
        const halo = ctx.createRadialGradient(x, y, 0, x, y, 6);
        halo.addColorStop(0, p.spark);
        halo.addColorStop(1, clearOf(p.spark));
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = halo;
        ctx.fillRect(x - 6, y - 6, 12, 12);
      }
      ctx.globalAlpha = 1;

      // A glow rising from the bottom, warmer as the combo builds.
      const heat = Math.min(1, run.combo / 12);
      const glow = ctx.createLinearGradient(0, FIELD_H, 0, FIELD_H - 120);
      const tint = mixHex(p.glow, p.spark, heat);
      glow.addColorStop(0, tint);
      glow.addColorStop(1, clearOf(tint));
      ctx.globalAlpha = 0.1 + heat * 0.12;
      ctx.fillStyle = glow;
      ctx.fillRect(0, FIELD_H - 120, FIELD_W, 120);
      ctx.globalAlpha = 1;
    },

    drawBlock(ctx, b, tone, flash, p) {
      const r = 3;
      if (b.solid) {
        // Steel: plain, hatched, riveted.
        ctx.fillStyle = tone;
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, r);
        ctx.fill();
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = mixHex(tone, p.light ? '#000000' : '#ffffff', 0.2);
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.6;
        ctx.beginPath();
        for (let x = b.x - b.h; x < b.x + b.w; x += 5) {
          ctx.moveTo(x, b.y + b.h);
          ctx.lineTo(x + b.h, b.y);
        }
        ctx.stroke();
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.fillStyle = mixHex(tone, '#000000', 0.35);
        for (const x of [b.x + 3.5, b.x + b.w - 3.5]) {
          ctx.beginPath();
          ctx.arc(x, b.y + b.h / 2, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }

      const fill = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
      fill.addColorStop(0, mixHex(tone, '#ffffff', 0.22));
      fill.addColorStop(0.55, tone);
      fill.addColorStop(1, mixHex(tone, '#000000', 0.18));
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, r);
      ctx.fill();
      // By day the block is pale and its edge carries it, so the edge is firm.
      ctx.strokeStyle = blockEdge(tone, behind(p));
      ctx.globalAlpha = p.light ? 1 : 0.55;
      ctx.lineWidth = p.light ? 1.3 : 1;
      ctx.stroke();
      // A lit top edge.
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(b.x + r, b.y + 1);
      ctx.lineTo(b.x + b.w - r, b.y + 1);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Hits left as pips, so the count reads without the colour.
      const ink = inkOn(tone);
      if (b.hp > 1) {
        ctx.fillStyle = ink;
        ctx.globalAlpha = 0.75;
        const size = 2.2;
        const gap = 2;
        const span = b.hp * size + (b.hp - 1) * gap;
        for (let i = 0; i < b.hp; i++) ctx.fillRect(b.x + b.w / 2 - span / 2 + i * (size + gap), b.y + b.h / 2 - size / 2, size, size);
        ctx.globalAlpha = 1;
      }
      // Cracks once it has taken a hit.
      if (b.hp < b.maxHp) {
        ctx.strokeStyle = ink;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 0.8;
        const cx = b.x + b.w * (0.25 + ((b.col * 7) % 5) * 0.1);
        ctx.beginPath();
        ctx.moveTo(cx, b.y + 1);
        ctx.lineTo(cx + 3, b.y + b.h * 0.45);
        ctx.lineTo(cx - 1, b.y + b.h * 0.7);
        ctx.lineTo(cx + 2, b.y + b.h - 1);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (flash > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = flash * 0.6;
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, r);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    },

    drawPaddle(ctx, x, y, w, h, squash, p) {
      const sh = h * (1 - squash * 0.35);
      const sw = w * (1 + squash * 0.08);
      const sx = x - (sw - w) / 2;
      const sy = y + (h - sh);
      const body = vivid(p.primary, p.page, LOOK);
      // A firewall bar: a dark metal
      // strip, them primary along its rim, and a row of small status lights in
      // them four colours, still, so nothing travels across it.
      const metal = p.light ? '#3a3b44' : '#20212a';
      const bar = ctx.createLinearGradient(0, sy, 0, sy + sh);
      bar.addColorStop(0, mixHex(metal, '#ffffff', 0.2));
      bar.addColorStop(1, mixHex(metal, '#000000', 0.25));
      ctx.save();
      ctx.shadowColor = body;
      ctx.shadowBlur = 9;
      ctx.fillStyle = bar;
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 2.5);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = body;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      const lights = [p.primary, p.secondary, p.glow, p.spark].map((c) => vivid(c, metal, LOOK));
      const n = Math.max(5, Math.floor((sw - 10) / 7));
      for (let i = 0; i < n; i++) {
        const lx = sx + 6 + (i * (sw - 12)) / (n - 1);
        const col = lights[i % lights.length];
        ctx.fillStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 4;
        ctx.beginPath();
        ctx.arc(lx, sy + sh / 2, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      // Screws at each end.
      ctx.fillStyle = mixHex(metal, '#ffffff', 0.45);
      for (const ex of [sx + 2.6, sx + sw - 2.6]) {
        ctx.beginPath();
        ctx.arc(ex, sy + sh / 2, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    },

    drawBall(ctx, ball, trail, p) {
      // Every ball made to read without going dark: by day them text colour is near black,
      // so the plain ball is them spark at the light end of what still reads,
      // and the pierce and overclock balls are fitted the same way.
      const hot = vivid(mixHex(p.spark, '#ff4d4d', 0.45), p.page, LOOK, p.light ? 0.12 : 0);
      const day = p.light ? dayBalls(p, LOOK) : null;
      const plain = day ? day.plain : p.text;
      const core = ball.overclock ? hot : ball.pierce ? (day ? day.pierce : vivid(p.glow, p.page, LOOK)) : plain;
      for (let i = 0; i < trail.length; i++) {
        const t = 1 - i / trail.length;
        ctx.globalAlpha = 0.28 * t;
        ctx.fillStyle = core;
        ctx.fillRect(trail[i].x - ball.r * t, trail[i].y - ball.r * t, ball.r * 2 * t, ball.r * 2 * t);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      ctx.fill();
      if (p.light) {
        // A glint, so a coloured ball on paper reads as lit, not as a hole.
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(ball.x - ball.r * 0.35, ball.y - ball.r * 0.35, ball.r * 0.38, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (ball.overclock || ball.pierce) {
        ctx.strokeStyle = core;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, ball.r + 2.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    },

    drawPowerUp(ctx, x, y, type, color, p) {
      // A little chip with pins down both sides, its mark on its face, bobbing
      // as it falls.
      const bob = Math.sin(frames / 12 + x) * 1.2;
      const ink = inkOn(color);
      const edge = p.light ? mixHex(p.text, '#000000', 0.3) : mixHex(color, '#ffffff', 0.5);
      ctx.save();
      ctx.translate(x, y + bob);
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      // Pins.
      ctx.fillStyle = edge;
      for (let i = -1; i <= 1; i++) {
        ctx.fillRect(-12.5, i * 5 - 1, 3, 2);
        ctx.fillRect(9.5, i * 5 - 1, 3, 2);
      }
      // Body.
      const g = ctx.createLinearGradient(0, -10, 0, 10);
      g.addColorStop(0, mixHex(color, '#ffffff', 0.3));
      g.addColorStop(1, mixHex(color, '#000000', 0.15));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(-10, -10, 20, 20, 3.5);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1;
      ctx.stroke();
      // A notch in the corner, the way a chip shows which way is up.
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(-6.5, -6.5, 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      // Its mark.
      ctx.strokeStyle = ink;
      ctx.fillStyle = ink;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      switch (type) {
        case 'split': // one line that forks in two
          ctx.moveTo(0, 5); ctx.lineTo(0, 0.5);
          ctx.lineTo(-4, -4.5); ctx.moveTo(0, 0.5); ctx.lineTo(4, -4.5);
          ctx.stroke();
          break;
        case 'width': // arrows pushing out both ways
          ctx.moveTo(-5.5, 0); ctx.lineTo(5.5, 0);
          ctx.moveTo(-3, -2.5); ctx.lineTo(-5.5, 0); ctx.lineTo(-3, 2.5);
          ctx.moveTo(3, -2.5); ctx.lineTo(5.5, 0); ctx.lineTo(3, 2.5);
          ctx.stroke();
          break;
        case 'pierce': // an arrow straight through a wall
          ctx.moveTo(-5, -1.5); ctx.lineTo(5, -1.5);
          ctx.moveTo(0, 5.5); ctx.lineTo(0, -5.5);
          ctx.moveTo(-2.5, -3); ctx.lineTo(0, -5.5); ctx.lineTo(2.5, -3);
          ctx.stroke();
          break;
        case 'overclock': // a bolt
          ctx.moveTo(1.5, -6); ctx.lineTo(-3, 0.5); ctx.lineTo(0.5, 0.5);
          ctx.lineTo(-1.5, 6); ctx.lineTo(3, -0.5); ctx.lineTo(-0.5, -0.5);
          ctx.closePath();
          ctx.fill();
          break;
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    },

    drawShield(ctx, p) {
      // A row of small hex cells, breathing.
      const pulse = 0.55 + 0.25 * Math.sin(frames / 18);
      ctx.strokeStyle = p.glow;
      ctx.lineWidth = 1;
      ctx.globalAlpha = pulse;
      for (let x = 6; x < FIELD_W; x += 11) {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = Math.PI / 6 + (i * Math.PI) / 3;
          ctx.lineTo(x + Math.cos(a) * 4.5, SHIELD_Y + Math.sin(a) * 4.5);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.globalAlpha = pulse * 0.35;
      ctx.fillStyle = p.glow;
      ctx.fillRect(0, SHIELD_Y - 1, FIELD_W, 2);
      ctx.globalAlpha = 1;
    },

    powerColor: (type, _tones, p) => powerColor(type, p),
  };
}
