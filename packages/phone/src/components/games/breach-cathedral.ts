// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Cathedral: Firewall Breach in stained glass, for the cathedral builder.
// Pointed arches and a rose window in the nave behind, shafts of light with
// dust turning in them, and a wall of panes held in lead. A pane's lead shows
// how many hits it has left (one piece of glass per hit), and it shatters
// into falling shards of its own colour. A gilded rail for the paddle, a mote
// of light for the ball, and a row of candles as the save.
// Everything is mixed from them palette, so it changes with the theme.
import { type Paint, clearOf, mixHex } from './arcade-kit';
import { dayBalls, vivid } from './breach-tones';
import { FIELD_H, FIELD_W, type PowerType, SHIELD_Y } from './breach-logic';
import type { BreachRun, BreachWorld } from './breach-worlds';

interface Mote { x: number; y: number; r: number; drift: number; phase: number }

/** The nave from the vault down: top, middle, floor. */
export function cathedralSky(p: Paint): [string, string, string] {
  return p.light
    // By day, enough of them colours in the stone that the nave has depth
    //.
    ? [mixHex(p.page, p.secondary, 0.2), mixHex(p.page, p.velvet, 0.22), mixHex(p.surface, p.primary, 0.16)]
    : [mixHex(p.page, '#000000', 0.45), mixHex(p.velvet, p.page, 0.6), mixHex(p.surface, '#000000', 0.3)];
}

/** The lead between the panes. */
function leadOf(p: Paint): string {
  return p.light ? mixHex(p.text, p.page, 0.25) : mixHex(p.page, '#000000', 0.55);
}

const LOOK = { sat: 0.72, dark: 0.58, light: 0.4 };

function goldOf(p: Paint): string {
  // More of a true amber gold than them spark, so a dull spark can't pull it toward khaki or olive.
  return mixHex(p.spark, '#e0a23c', 0.7);
}

const BAYS = [
  { l: 6, r: 108 },
  { l: 119, r: 221 },
  { l: 232, r: 334 },
];

/** A pointed arch from the floor up, as a path (not stroked or filled). */
function archPath(ctx: CanvasRenderingContext2D, l: number, r: number, spring: number, apex: number, floor = FIELD_H + 2) {
  const cx = (l + r) / 2;
  const lift = (spring - apex) * 0.18;
  ctx.beginPath();
  ctx.moveTo(l, floor);
  ctx.lineTo(l, spring);
  ctx.quadraticCurveTo(l, apex + lift, cx, apex);
  ctx.quadraticCurveTo(r, apex + lift, r, spring);
  ctx.lineTo(r, floor);
}

function powerColor(type: PowerType, tones: readonly string[], p: Paint): string {
  switch (type) {
    case 'split': return tones[1] ?? p.secondary;
    case 'width': return tones[2] ?? p.glow;
    case 'pierce': return tones[0] ?? p.primary;
    case 'overclock': return vivid(goldOf(p), p.page, LOOK);
  }
}

export function cathedralWorld(rand: () => number = Math.random): BreachWorld {
  let frames = 0;
  let warmth = 0;
  const motes: Mote[] = Array.from({ length: 28 }, () => ({
    x: 60 + rand() * 220,
    y: rand() * FIELD_H,
    r: 0.5 + rand() * 1.1,
    drift: 0.08 + rand() * 0.15,
    phase: rand() * Math.PI * 2,
  }));

  const behind = (p: Paint) => {
    const [top, mid] = cathedralSky(p);
    return mixHex(top, mid, 0.45);
  };

  return {
    look: LOOK,
    breaks: 'shards',
    behind,

    step(run: BreachRun) {
      frames++;
      // The light warms as a combo builds, and settles back after.
      warmth += ((run.playing ? Math.min(1, run.combo / 10) : 0) - warmth) * 0.04;
      for (const m of motes) {
        m.y += m.drift;
        m.x += Math.sin(frames / 70 + m.phase) * 0.12;
        if (m.y > FIELD_H) {
          m.y = -4;
          m.x = 60 + rand() * 220;
        }
      }
    },

    drawBackdrop(ctx, p) {
      const [top, mid, floor] = cathedralSky(p);
      const nave = ctx.createLinearGradient(0, 0, 0, FIELD_H);
      nave.addColorStop(0, top);
      nave.addColorStop(0.6, mid);
      nave.addColorStop(1, floor);
      ctx.fillStyle = nave;
      ctx.fillRect(-20, -20, FIELD_W + 40, FIELD_H + 40);

      const wall = behind(p);
      const stone = mixHex(wall, p.text, p.light ? 0.34 : 0.14);
      const recess = p.light ? mixHex(mixHex(wall, p.velvet, 0.22), p.text, 0.08) : mixHex(wall, '#000000', 0.22);
      // Each lancet takes one of them colours, so the windows read as stained glass and not one wash.
      const panes = [p.glow, p.primary, p.secondary];

      // Three bays of pointed arches, each with a tall lancet glowing faintly.
      for (const [bi, bay] of BAYS.entries()) {
        archPath(ctx, bay.l, bay.r, 230, 104);
        ctx.fillStyle = recess;
        ctx.fill();
        ctx.strokeStyle = stone;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.7;
        ctx.stroke();
        ctx.globalAlpha = 1;

        const cx = (bay.l + bay.r) / 2;
        archPath(ctx, cx - 14, cx + 14, 190, 140, 330);
        ctx.closePath();
        const lancet = ctx.createLinearGradient(0, 140, 0, 330);
        const pane = p.light ? panes[bi % panes.length] : p.glow;
        lancet.addColorStop(0, pane);
        lancet.addColorStop(1, clearOf(pane));
        ctx.globalAlpha = (p.light ? 0.34 : 0.16) + warmth * 0.1;
        ctx.fillStyle = lancet;
        ctx.fill();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = stone;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, 146);
        ctx.lineTo(cx, 330);
        for (let y = 190; y < 330; y += 36) { ctx.moveTo(cx - 14, y); ctx.lineTo(cx + 14, y); }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // Columns between the bays.
      ctx.fillStyle = stone;
      ctx.globalAlpha = 0.55;
      for (const x of [0, 113, 226, 334]) ctx.fillRect(x, 220, 6, FIELD_H);
      ctx.globalAlpha = 1;

      // The rose window over the nave.
      const rx = FIELD_W / 2;
      const ry = 32;
      const rose = ctx.createRadialGradient(rx, ry, 2, rx, ry, 30);
      rose.addColorStop(0, mixHex(p.spark, '#ffffff', 0.3));
      rose.addColorStop(0.6, p.glow);
      rose.addColorStop(1, clearOf(p.glow));
      ctx.globalAlpha = 0.3 + warmth * 0.2;
      ctx.fillStyle = rose;
      ctx.beginPath();
      ctx.arc(rx, ry, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.65;
      ctx.strokeStyle = stone;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(rx, ry, 26, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + frames / 2400;
        ctx.beginPath();
        ctx.arc(rx + Math.cos(a) * 15, ry + Math.sin(a) * 15, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(rx, ry, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Shafts of light falling from the rose, breathing slowly.
      const beam = p.light ? mixHex(p.glow, '#ffffff', 0.25) : p.glow;
      for (let i = 0; i < 3; i++) {
        const spread = [-1, 0.15, 1.1][i];
        const shaft = ctx.createLinearGradient(0, ry, 0, FIELD_H);
        shaft.addColorStop(0, beam);
        shaft.addColorStop(1, clearOf(beam));
        ctx.globalAlpha = Math.max(0, (p.light ? 0.12 : 0.07) + 0.035 * Math.sin(frames / 110 + i * 2.1) + warmth * 0.08);
        ctx.fillStyle = shaft;
        ctx.beginPath();
        ctx.moveTo(rx - 10 + i * 8, ry + 8);
        ctx.lineTo(rx + i * 8, ry + 8);
        ctx.lineTo(rx + spread * 120 + 40, FIELD_H);
        ctx.lineTo(rx + spread * 120 - 30, FIELD_H);
        ctx.closePath();
        ctx.fill();
      }

      // Dust turning in the light.
      ctx.fillStyle = p.light ? mixHex(p.spark, p.text, 0.3) : mixHex(p.text, p.glow, 0.3);
      for (const m of motes) {
        ctx.globalAlpha = 0.2 + 0.35 * (0.5 + 0.5 * Math.sin(frames / 30 + m.phase));
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // The floor: flagstones going back.
      ctx.fillStyle = floor;
      ctx.fillRect(0, FIELD_H - 26, FIELD_W, 26);
      ctx.strokeStyle = stone;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, FIELD_H - 26);
      ctx.lineTo(FIELD_W, FIELD_H - 26);
      for (let x = -170; x <= FIELD_W + 170; x += 34) {
        ctx.moveTo(FIELD_W / 2 + (x - FIELD_W / 2) * 0.7, FIELD_H - 26);
        ctx.lineTo(x, FIELD_H);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    },

    drawBlock(ctx, b, tone, flash, p) {
      const lead = leadOf(p);
      const { x, y, w, h } = b;
      if (b.solid) {
        // Carved stone tracery: a quatrefoil cut in the block.
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, mixHex(tone, '#ffffff', 0.12));
        g.addColorStop(1, mixHex(tone, '#000000', 0.12));
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = mixHex(tone, '#000000', 0.38);
        ctx.lineWidth = 0.9;
        const cx = x + w / 2;
        const cy = y + h / 2;
        const lobe = h * 0.2;
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          ctx.beginPath();
          ctx.arc(cx + dx * lobe, cy + dy * lobe, lobe, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        return;
      }

      // The glass, lit from the upper left.
      const glass = ctx.createLinearGradient(x, y, x + w, y + h);
      glass.addColorStop(0, mixHex(tone, '#ffffff', 0.32));
      glass.addColorStop(0.5, tone);
      glass.addColorStop(1, mixHex(tone, '#000000', 0.22));
      ctx.fillStyle = glass;
      ctx.fillRect(x, y, w, h);

      // A slow shimmer passing across the window.
      const shine = Math.max(0, Math.sin(frames / 50 - b.col * 0.55 - b.row * 0.35));
      if (shine > 0.6) {
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = (shine - 0.6) * 0.35;
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
      }

      // One piece of glass per hit left, held in lead.
      const cx = x + w / 2;
      const cy = y + h / 2;
      ctx.strokeStyle = lead;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (b.hp === 2) {
        if ((b.row + b.col) % 2) { ctx.moveTo(x, y); ctx.lineTo(x + w, y + h); }
        else { ctx.moveTo(x + w, y); ctx.lineTo(x, y + h); }
      } else if (b.hp === 3) {
        ctx.moveTo(cx, y);
        ctx.lineTo(cx, cy);
        ctx.lineTo(x, y + h);
        ctx.moveTo(cx, cy);
        ctx.lineTo(x + w, y + h);
      } else if (b.hp >= 4) {
        ctx.moveTo(cx, y);
        ctx.lineTo(cx, y + h);
        ctx.moveTo(x, cy);
        ctx.lineTo(x + w, cy);
      }
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x, y, w, h);

      // A glint on the glass.
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(x + 2.5, y + h - 4);
      ctx.lineTo(x + 2.5, y + 2.5);
      ctx.lineTo(x + Math.min(9, w * 0.35), y + 2.5);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Cracked once hit.
      if (b.hp < b.maxHp) {
        const sx = x + w * (0.3 + ((b.col * 3 + b.row) % 4) * 0.12);
        const sy = y + h * 0.55;
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        for (const [dx, dy] of [[-5, -5], [4, -6], [6, 3], [-3, 5]]) {
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + dx, sy + dy);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (flash > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = flash * 0.7;
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
      }
    },

    drawPaddle(ctx, x, y, w, h, squash, p) {
      // A scroll. Two rods stand
      // behind the paper, taller than it, each with a knob out its end; the paper
      // curls into each rod; a still sheen along the top instead of a gleam.
      const tone = vivid(p.primary, p.page, LOOK);
      const sh = h * (1 - squash * 0.35);
      const sw = w * (1 + squash * 0.08);
      const sx = x - (sw - w) / 2;
      const sy = y + (h - sh);
      const wood = mixHex(tone, p.light ? '#2a1a10' : '#120a06', 0.55);
      const woodLight = mixHex(wood, '#ffffff', 0.25);
      const rodW = 4.2;
      const over = 3.2;

      // The rods first, so the paper lies over them.
      for (const ex of [sx + rodW / 2 - 0.5, sx + sw - rodW / 2 + 0.5]) {
        const rod = ctx.createLinearGradient(ex - rodW / 2, 0, ex + rodW / 2, 0);
        rod.addColorStop(0, wood);
        rod.addColorStop(0.45, woodLight);
        rod.addColorStop(1, wood);
        ctx.fillStyle = rod;
        ctx.beginPath();
        ctx.roundRect(ex - rodW / 2, sy - over, rodW, sh + over * 2, 1.6);
        ctx.fill();
        // One turned knob poking straight out of each end, left and right
        //.
        const dir = ex < sx + sw / 2 ? -1 : 1;
        const ky = sy + sh / 2;
        const kx = ex + dir * (rodW / 2);
        ctx.fillStyle = wood;
        ctx.fillRect(dir < 0 ? kx - 1.6 : kx, ky - 2.2, 1.6, 4.4);
        const knob = ctx.createRadialGradient(kx + dir * 3.6, ky - 1, 0.5, kx + dir * 3.6, ky, 3.4);
        knob.addColorStop(0, woodLight);
        knob.addColorStop(1, wood);
        ctx.fillStyle = knob;
        ctx.beginPath();
        ctx.ellipse(kx + dir * 3.8, ky, 3, 3.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(kx + dir * 6.6, ky, 1.2, 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // The paper, between the rods.
      const px = sx + rodW - 0.6;
      const pw = sw - (rodW - 0.6) * 2;
      const paper = ctx.createLinearGradient(0, sy, 0, sy + sh);
      paper.addColorStop(0, mixHex(tone, '#ffffff', 0.3));
      paper.addColorStop(0.55, tone);
      paper.addColorStop(1, mixHex(tone, '#000000', 0.2));
      ctx.save();
      ctx.shadowColor = tone;
      ctx.shadowBlur = 8;
      ctx.fillStyle = paper;
      ctx.fillRect(px, sy, pw, sh);
      ctx.restore();
      // Where it winds into each rod, the paper rolls into shadow.
      for (const side of [0, 1]) {
        const cx0 = side ? px + pw : px;
        const curl = ctx.createLinearGradient(cx0, 0, side ? cx0 - 6 : cx0 + 6, 0);
        curl.addColorStop(0, mixHex(tone, '#000000', 0.35));
        curl.addColorStop(1, clearOf(mixHex(tone, '#000000', 0.35)));
        ctx.fillStyle = curl;
        ctx.fillRect(side ? cx0 - 6 : cx0, sy, 6, sh);
      }
      // Two faint lines of writing.
      ctx.strokeStyle = mixHex(tone, p.light ? '#000000' : '#000000', 0.35);
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      for (const fy of [0.42, 0.7]) {
        ctx.moveTo(px + 8, sy + sh * fy);
        ctx.lineTo(px + pw - 8 - (fy > 0.5 ? pw * 0.25 : 0), sy + sh * fy);
      }
      ctx.stroke();
      // A still sheen along the top edge.
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(px + 4, sy + 0.9);
      ctx.lineTo(px + pw - 4, sy + 0.9);
      ctx.stroke();
      ctx.globalAlpha = 1;
    },

    drawBall(ctx, ball, trail, p) {
      // Fitted so no ball goes dark or olive by day.
      const warm = vivid(goldOf(p), p.page, LOOK, p.light ? 0.12 : 0);
      const halo = ball.overclock ? warm : vivid(p.glow, p.page, LOOK, p.light ? 0.12 : 0);
      // By day a white ball vanishes, so it takes them spark at the light end of what still reads.
      const core = p.light ? (ball.overclock ? warm : ball.pierce ? dayBalls(p, LOOK).pierce : dayBalls(p, LOOK).plain) : '#ffffff';
      for (let i = 0; i < trail.length; i++) {
        const t = 1 - i / trail.length;
        ctx.globalAlpha = 0.3 * t;
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(trail[i].x, trail[i].y, ball.r * 0.8 * t + 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const glow = ctx.createRadialGradient(ball.x, ball.y, 0, ball.x, ball.y, ball.r * 3.4);
      glow.addColorStop(0, halo);
      glow.addColorStop(1, clearOf(halo));
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = glow;
      ctx.fillRect(ball.x - ball.r * 3.4, ball.y - ball.r * 3.4, ball.r * 6.8, ball.r * 6.8);
      ctx.globalAlpha = 1;
      if (ball.pierce) {
        // Rays, turning: light that goes through glass.
        ctx.strokeStyle = halo;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const a = frames / 20 + (i * Math.PI) / 4;
          ctx.moveTo(ball.x - Math.cos(a) * 9, ball.y - Math.sin(a) * 9);
          ctx.lineTo(ball.x + Math.cos(a) * 9, ball.y + Math.sin(a) * 9);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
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
    },

    drawPowerUp(ctx, x, y, _type, tone, p) {
      // A small rondel of glass in a lead ring.
      const lead = leadOf(p);
      const bob = Math.sin(frames / 12 + x) * 1.2;
      const glow = ctx.createRadialGradient(x, y + bob, 4, x, y + bob, 16);
      glow.addColorStop(0, tone);
      glow.addColorStop(1, clearOf(tone));
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = glow;
      ctx.fillRect(x - 16, y + bob - 16, 32, 32);
      ctx.globalAlpha = 1;
      const g = ctx.createRadialGradient(x - 3, y + bob - 3, 1, x, y + bob, 10);
      g.addColorStop(0, mixHex(tone, '#ffffff', 0.45));
      g.addColorStop(1, tone);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y + bob, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = lead;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath();
      const a = frames / 40;
      for (let i = 0; i < 2; i++) {
        const t = a + (i * Math.PI) / 2;
        ctx.moveTo(x - Math.cos(t) * 9, y + bob - Math.sin(t) * 9);
        ctx.lineTo(x + Math.cos(t) * 9, y + bob + Math.sin(t) * 9);
      }
      ctx.stroke();
    },

    drawShield(ctx, p) {
      // A row of candles, flickering, in them colours: them spark for the flame, them glow
      // round it, wax with a little of them secondary in it.
      const flame = vivid(p.spark, p.page, LOOK);
      const glowTone = vivid(p.glow, p.page, LOOK);
      ctx.fillStyle = p.secondary;
      ctx.globalAlpha = 0.6;
      ctx.fillRect(0, SHIELD_Y + 3, FIELD_W, 1.2);
      ctx.globalAlpha = 1;
      const base = p.light ? mixHex(p.page, p.text, 0.12) : mixHex(p.text, p.page, 0.15);
      const wax = mixHex(base, p.secondary, 0.3);
      for (let i = 0, x = 14; x < FIELD_W; x += 26, i++) {
        ctx.fillStyle = wax;
        ctx.fillRect(x - 1.5, SHIELD_Y - 3, 3, 7);
        const flick = 0.8 + 0.2 * Math.sin(frames / 4 + i * 1.7) * Math.sin(frames / 9 + i);
        const fy = SHIELD_Y - 6;
        const halo = ctx.createRadialGradient(x, fy, 0, x, fy, 9);
        halo.addColorStop(0, glowTone);
        halo.addColorStop(1, clearOf(glowTone));
        ctx.globalAlpha = 0.5 * flick;
        ctx.fillStyle = halo;
        ctx.fillRect(x - 9, fy - 9, 18, 18);
        ctx.globalAlpha = 1;
        ctx.fillStyle = flame;
        ctx.beginPath();
        ctx.moveTo(x, fy - 4.5 * flick);
        ctx.quadraticCurveTo(x + 2.4, fy, x, fy + 2);
        ctx.quadraticCurveTo(x - 2.4, fy, x, fy - 4.5 * flick);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.arc(x, fy, 0.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    },

    powerColor,
  };
}
