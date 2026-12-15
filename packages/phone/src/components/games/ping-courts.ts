// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The courts Ping can be played on. Each draws its backdrop, its lines, the
// ball, the paddle and the trail; the game only knows where things are.
//
// Like Signal Glide's worlds, every court is drawn from code and coloured from
// them live palette, so it changes when the house does. The scenery leans warm,
// watery or neon by mixing a little of its own tone in; the ball and the paddle
// are then pushed just far enough to read against what is behind them, by day
// and at night.

import { BALL_R, FIELD_H, FIELD_W, PADDLE_H, PADDLE_Y, TILE_H, type TargetKind, slotSpan } from './ping-logic';
import { type Paint, clearOf, contrastRatio, luminance, mixHex } from './arcade-kit';

export type CourtId = 'home' | 'rooftop' | 'deep' | 'neon';

export const COURTS: { id: CourtId; name: string; blurb: string; bestKey: string }[] = [
  // Home keeps the key the game has always used, so an old best still counts.
  { id: 'home', name: 'Home', blurb: 'The house court, clean lines.', bestKey: 'radar_ping_best' },
  { id: 'rooftop', name: 'Rooftop', blurb: "Birch's roof at dusk. The ball is an ember.", bestKey: 'radar_ping_best_rooftop' },
  { id: 'deep', name: 'Deep water', blurb: 'Down in the light rays. The ball is a bubble.', bestKey: 'radar_ping_best_deep' },
  { id: 'neon', name: 'Neon arcade', blurb: 'A glowing grid after hours.', bestKey: 'radar_ping_best_neon' },
];

export const COURT_KEY = 'radar_ping_court';

/** A saved pick, or Home if there isn't one or it isn't a court any more. */
export function courtFor(saved: string | null | undefined): (typeof COURTS)[number] {
  return COURTS.find((c) => c.id === saved) ?? COURTS[0];
}

export interface CourtColors {
  /** What the ball crosses, top to bottom. */
  sky: string[];
  /** What sits under the paddle. */
  floor: string[];
  ball: string;
  /** A thin ring round the ball in the other tone, so it never melts into the court. */
  ballEdge: string;
  paddle: string;
  lines: string;
  trail: string;
  bonus: string;
  multi: string;
  sparks: string[];
  /** Ink for the pop-ups over this court. */
  ink: string;
}

/**
 * `want`, leaned toward white or near-black just far enough to read at
 * `ratio` against every colour in `behind`.
 */
export function standApart(want: string, behind: string[], ratio = 3, deep = '#0b0b0f'): string {
  const ok = (c: string) => behind.every((b) => contrastRatio(c, b) >= ratio);
  if (ok(want)) return want;
  const avg = behind.reduce((s, b) => s + luminance(b), 0) / Math.max(1, behind.length);
  // On a pale court lean toward `deep` (a court can keep its hue that way: an
  // ember goes darker red, not brown), then on to black if that isn't enough.
  const toward = avg > 0.5 ? deep : '#ffffff';
  for (let t = 0.1; t < 1; t += 0.1) {
    const c = mixHex(want, toward, t);
    if (ok(c)) return c;
  }
  if (ok(toward)) return toward;
  return avg > 0.5 ? standApart(toward, behind, ratio) : '#ffffff';
}

// Tones the scenery leans toward. Only ever mixed in, never used bare.
const DUSK = '#e0784a';
const EMBER = '#ff8a3d';
const SEA = '#1d6f8f';
const SEA_PALE = '#bfe3ee';
const NIGHT = '#05030c';

/** The court's colours for this palette. Pure, so it can be tested on every theme. */
export function courtColors(id: CourtId, p: Paint): CourtColors {
  const night = !p.light;
  const edgeFor = (c: string) => (luminance(c) > 0.55 ? '#0b0b0f' : '#ffffff');
  switch (id) {
    case 'rooftop': {
      const top = night ? mixHex(mixHex(p.page, p.velvet, 0.35), NIGHT, 0.35) : mixHex(p.page, DUSK, 0.12);
      const mid = night ? mixHex(mixHex(p.page, p.primary, 0.3), DUSK, 0.18) : mixHex(p.page, DUSK, 0.24);
      const low = night ? mixHex(mixHex(p.velvet, DUSK, 0.45), '#000000', 0.45) : mixHex(mixHex(p.page, p.spark, 0.2), DUSK, 0.34);
      const city = night ? mixHex(top, '#000000', 0.45) : mixHex(low, p.text, 0.18);
      const roof = night ? mixHex(p.page, '#000000', 0.5) : mixHex(mixHex(p.surface, DUSK, 0.18), p.text, 0.08);
      const sky = [top, mid, low, city];
      const ball = standApart(mixHex(EMBER, p.spark, 0.25), [...sky, roof], 3, '#9a1a04');
      return {
        sky, floor: [roof],
        ball, ballEdge: edgeFor(ball),
        paddle: standApart(mixHex(p.primary, DUSK, 0.3), [roof], 3),
        lines: night ? mixHex(p.text, roof, 0.55) : mixHex(p.text, roof, 0.45),
        trail: ball,
        bonus: standApart(mixHex(p.spark, EMBER, 0.3), [top], 3),
        multi: standApart(p.glow, [top], 3),
        sparks: [ball, mixHex(EMBER, '#ffe2a0', 0.5), p.spark],
        ink: night ? '#fff1dd' : mixHex(p.text, DUSK, 0.2),
      };
    }
    case 'deep': {
      const top = night ? mixHex(mixHex(p.page, p.primary, 0.25), SEA, 0.35) : mixHex(p.page, SEA_PALE, 0.5);
      const bottom = night ? mixHex(mixHex(p.page, '#000000', 0.35), SEA, 0.12) : mixHex(mixHex(p.surface, p.primary, 0.12), SEA_PALE, 0.55);
      const sand = night ? mixHex(bottom, p.velvet, 0.25) : mixHex(bottom, '#e8dcc0', 0.35);
      const sky = [top, bottom];
      const ball = standApart(mixHex(p.glow, '#ffffff', night ? 0.5 : 0), [...sky, sand], 3, '#0b3a52');
      return {
        sky, floor: [bottom, sand],
        ball, ballEdge: edgeFor(ball),
        paddle: standApart(mixHex(p.spark, p.glow, 0.3), [bottom, sand], 3),
        lines: night ? mixHex(p.glow, bottom, 0.5) : mixHex(SEA, top, 0.45),
        trail: ball,
        bonus: standApart(p.spark, [top], 3),
        multi: standApart(mixHex(p.glow, SEA, 0.2), [top], 3),
        sparks: [ball, p.glow, night ? '#ffffff' : SEA],
        ink: night ? '#eaf8ff' : mixHex(p.text, SEA, 0.3),
      };
    }
    case 'neon': {
      const base = night ? mixHex(p.page, NIGHT, 0.55) : mixHex(p.page, '#ffffff', 0.35);
      const floor = night ? mixHex(base, p.velvet, 0.18) : mixHex(base, p.primary, 0.08);
      const sky = [base, floor];
      const ball = standApart(mixHex(p.spark, '#ffffff', night ? 0.25 : 0), sky, 3.5);
      return {
        sky, floor: [floor],
        ball, ballEdge: edgeFor(ball),
        paddle: standApart(p.glow, [floor], 3.5),
        lines: night ? p.primary : mixHex(p.primary, p.text, 0.15),
        trail: ball,
        bonus: standApart(p.spark, [base], 3),
        multi: standApart(p.glow, [base], 3),
        sparks: [ball, p.glow, p.primary],
        ink: night ? '#ffffff' : p.text,
      };
    }
    default: {
      const top = night ? mixHex(p.surface, p.page, 0.35) : mixHex(p.surface, '#ffffff', 0.3);
      const bottom = night ? mixHex(p.surface, p.velvet, 0.18) : mixHex(p.surface, p.velvet, 0.14);
      const sky = [top, bottom];
      const ball = standApart(p.text, sky, 4.5);
      return {
        sky, floor: [bottom],
        ball, ballEdge: edgeFor(ball),
        paddle: standApart(p.primary, [bottom], 3),
        lines: mixHex(p.text, bottom, 0.82),
        trail: p.glow,
        bonus: standApart(p.spark, [top], 3),
        multi: standApart(p.glow, [top], 3),
        sparks: [p.spark, p.glow, p.text],
        ink: p.text,
      };
    }
  }
}

export interface Point { x: number; y: number }

export interface Court {
  id: CourtId;
  /** Advance the scenery one step; `ball` is where the ball is, or null before a serve. */
  step(ball: Point | null): void;
  drawBackdrop(ctx: CanvasRenderingContext2D, p: Paint, c: CourtColors): void;
  drawLines(ctx: CanvasRenderingContext2D, p: Paint, c: CourtColors): void;
  drawTrail(ctx: CanvasRenderingContext2D, trail: Point[], c: CourtColors): void;
  drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, c: CourtColors, p: Paint): void;
  /** x is the paddle's centre, w and h already squashed by the game. */
  drawPaddle(ctx: CanvasRenderingContext2D, x: number, w: number, h: number, c: CourtColors, p: Paint): void;
}

// --- Shared pieces ----------------------------------------------------------

/** A lit tile on the far wall, glowing; `pulse` runs 0 to 1. */
export function drawTarget(ctx: CanvasRenderingContext2D, slot: number, kind: TargetKind, pulse: number, c: CourtColors) {
  const [a, b] = slotSpan(slot);
  const colour = kind === 'bonus' ? c.bonus : c.multi;
  ctx.save();
  ctx.shadowColor = colour;
  ctx.shadowBlur = 8 + pulse * 8;
  ctx.fillStyle = colour;
  ctx.globalAlpha = 0.8 + pulse * 0.2;
  ctx.beginPath();
  ctx.roundRect(a, -4, b - a, TILE_H + 4, 4);
  ctx.fill();
  ctx.shadowBlur = 0;
  // A multiplier tile is striped, so the two kinds differ by more than colour.
  if (kind === 'multi') {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(a, -4, b - a, TILE_H + 4, 4);
    ctx.clip();
    ctx.strokeStyle = luminance(colour) > 0.55 ? '#000000' : '#ffffff';
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 2;
    for (let x = a - TILE_H; x < b + TILE_H; x += 7) {
      ctx.beginPath();
      ctx.moveTo(x, TILE_H);
      ctx.lineTo(x + TILE_H, -4);
      ctx.stroke();
    }
    ctx.restore();
  }
  // A soft spill of light down the wall below it.
  const spill = ctx.createLinearGradient(0, TILE_H, 0, TILE_H + 26);
  spill.addColorStop(0, colour);
  spill.addColorStop(1, clearOf(colour));
  ctx.globalAlpha = 0.18 + pulse * 0.1;
  ctx.fillStyle = spill;
  ctx.fillRect(a, TILE_H, b - a, 26);
  ctx.restore();
}

/** A round ball with its edge ring and a small highlight. */
function plainBall(ctx: CanvasRenderingContext2D, x: number, y: number, c: CourtColors, glow: string | null, blur: number) {
  ctx.save();
  if (glow) {
    ctx.shadowColor = glow;
    ctx.shadowBlur = blur;
  }
  ctx.fillStyle = c.ball;
  ctx.beginPath();
  ctx.arc(x, y, BALL_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = c.ballEdge;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, BALL_R + 0.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = mixHex(c.ball, '#ffffff', 0.7);
  ctx.beginPath();
  ctx.arc(x - 2, y - 2, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function plainPaddle(ctx: CanvasRenderingContext2D, x: number, w: number, h: number, c: CourtColors, glow: string | null, blur: number) {
  const y = PADDLE_Y + (PADDLE_H - h) / 2;
  ctx.save();
  const body = ctx.createLinearGradient(0, y, 0, y + h);
  body.addColorStop(0, mixHex(c.paddle, '#ffffff', 0.18));
  body.addColorStop(1, c.paddle);
  if (glow) {
    ctx.shadowColor = glow;
    ctx.shadowBlur = blur;
  }
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y, w, h, h / 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = luminance(c.paddle) > 0.55 ? '#0b0b0f' : '#ffffff';
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function dotTrail(ctx: CanvasRenderingContext2D, trail: Point[], colour: string, size = BALL_R) {
  ctx.save();
  ctx.fillStyle = colour;
  const n = Math.min(trail.length, 14);
  for (let i = 1; i < n; i++) {
    const t = 1 - i / n;
    ctx.globalAlpha = 0.35 * t;
    ctx.beginPath();
    ctx.arc(trail[i].x, trail[i].y, size * (0.35 + 0.6 * t), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// --- Home -------------------------------------------------------------------

function homeCourt(): Court {
  let frames = 0;
  return {
    id: 'home',
    step() { frames++; },
    drawBackdrop(ctx, _p, c) {
      const g = ctx.createLinearGradient(0, 0, 0, FIELD_H);
      g.addColorStop(0, c.sky[0]);
      g.addColorStop(1, c.sky[1]);
      ctx.fillStyle = g;
      ctx.fillRect(-20, -20, FIELD_W + 40, FIELD_H + 40);
    },
    drawLines(ctx, _p, c) {
      ctx.save();
      ctx.strokeStyle = c.lines;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.roundRect(8, 8, FIELD_W - 16, FIELD_H - 16, 10);
      ctx.stroke();
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = -frames * 0.15;
      ctx.beginPath();
      ctx.moveTo(14, FIELD_H / 2);
      ctx.lineTo(FIELD_W - 14, FIELD_H / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(FIELD_W / 2, FIELD_H / 2, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    },
    drawTrail(ctx, trail, c) { dotTrail(ctx, trail, c.trail); },
    drawBall(ctx, x, y, c, p) { plainBall(ctx, x, y, c, p.light ? null : p.glow, 8); },
    drawPaddle(ctx, x, w, h, c, p) { plainPaddle(ctx, x, w, h, c, p.light ? null : p.primary, 10); },
  };
}

// --- Rooftop at dusk ---------------------------------------------------------
// Birch's: a court chalked on a flat roof, the city going dark behind it, the
// sun just down, and the ball an ember that sheds sparks as it flies.

interface Block { x: number; w: number; h: number; windows: (number | null)[][]; mast: boolean }
interface Mote { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number }

const ROOF_Y = 448;

function rooftopCourt(rand: () => number): Court {
  let frames = 0;
  const blocks: Block[] = [];
  for (let x = -6; x < FIELD_W + 6;) {
    const w = 24 + Math.floor(rand() * 30);
    const h = 40 + Math.floor(rand() * 100);
    const cols = Math.max(1, Math.floor((w - 6) / 8));
    const rows = Math.max(1, Math.floor((h - 12) / 11));
    const windows = Array.from({ length: rows }, () => Array.from({ length: cols }, () => (rand() < 0.28 ? Math.floor(rand() * 3) : null)));
    blocks.push({ x, w, h, windows, mast: rand() < 0.2 });
    x += w + Math.floor(rand() * 4);
  }
  const stars = Array.from({ length: 30 }, () => ({ x: rand() * FIELD_W, y: rand() * FIELD_H * 0.4, r: 0.4 + rand() * 0.9, ph: rand() * 6.3 }));
  let embers: Mote[] = [];

  return {
    id: 'rooftop',
    step(ball) {
      frames++;
      if (ball && frames % 2 === 0) {
        embers.push({ x: ball.x + (rand() - 0.5) * 4, y: ball.y + (rand() - 0.5) * 4, vx: (rand() - 0.5) * 0.4, vy: -0.25 - rand() * 0.4, life: 34, max: 34, r: 0.8 + rand() * 1.2 });
      }
      for (const e of embers) {
        e.x += e.vx;
        e.y += e.vy;
        e.vx += (rand() - 0.5) * 0.06;
        e.life--;
      }
      embers = embers.filter((e) => e.life > 0);
    },
    drawBackdrop(ctx, p, c) {
      const night = !p.light;
      const [top, mid, low, city] = c.sky;
      const g = ctx.createLinearGradient(0, 0, 0, ROOF_Y);
      g.addColorStop(0, top);
      g.addColorStop(0.55, mid);
      g.addColorStop(1, low);
      ctx.fillStyle = g;
      ctx.fillRect(-20, -20, FIELD_W + 40, ROOF_Y + 20);

      if (night) {
        ctx.fillStyle = p.text;
        for (const s of stars) {
          ctx.globalAlpha = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(frames / 50 + s.ph));
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // The sun, just under the skyline, and its glow up the sky.
      const sx = FIELD_W * 0.3;
      const sy = ROOF_Y - 70;
      const sun = mixHex(EMBER, '#ffd38a', 0.4);
      const halo = ctx.createRadialGradient(sx, sy, 6, sx, sy, 150);
      halo.addColorStop(0, sun);
      halo.addColorStop(1, clearOf(sun));
      ctx.globalAlpha = night ? 0.22 : 0.3;
      ctx.fillStyle = halo;
      ctx.fillRect(sx - 160, sy - 160, 320, 320);
      ctx.globalAlpha = night ? 0.55 : 0.6;
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.arc(sx, sy, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // A couple of long thin clouds lit from below.
      ctx.fillStyle = mixHex(mid, sun, 0.35);
      ctx.globalAlpha = 0.35;
      for (const [cx, cy, w] of [[80, 150, 120], [250, 210, 150], [140, 260, 90]] as const) {
        const drift = ((frames * 0.05 + cx) % (FIELD_W + w)) - w / 2;
        ctx.beginPath();
        ctx.ellipse(drift, cy, w / 2, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // The skyline.
      const lights = [p.spark, mixHex(EMBER, '#ffe2a0', 0.5), p.glow];
      for (const b of blocks) {
        const t = ROOF_Y - b.h;
        ctx.fillStyle = city;
        ctx.fillRect(b.x, t, b.w, b.h);
        if (b.mast) {
          ctx.fillRect(b.x + b.w / 2, t - 14, 1.4, 14);
          if (Math.floor((frames + b.x) / 45) % 2 === 0) {
            ctx.fillStyle = p.spark;
            ctx.beginPath();
            ctx.arc(b.x + b.w / 2 + 0.7, t - 15, 1.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        const cols = b.windows[0]?.length ?? 0;
        const gap = (b.w - cols * 4) / (cols + 1);
        for (let r = 0; r < b.windows.length; r++) {
          for (let k = 0; k < cols; k++) {
            const lit = b.windows[r][k];
            if (lit === null) continue;
            ctx.globalAlpha = (night ? 0.55 : 0.35) * (0.7 + 0.3 * Math.sin(frames / 80 + r + k * 2 + b.w));
            ctx.fillStyle = lights[lit];
            ctx.fillRect(b.x + gap + k * (4 + gap), t + 8 + r * 11, 4, 5);
          }
        }
        ctx.globalAlpha = 1;
      }

      // The roof itself: tar, a ledge along its front edge, a few seams.
      const roof = c.floor[0];
      ctx.fillStyle = roof;
      ctx.fillRect(-20, ROOF_Y, FIELD_W + 40, FIELD_H - ROOF_Y + 20);
      ctx.fillStyle = mixHex(roof, night ? '#ffffff' : '#000000', 0.12);
      ctx.fillRect(-20, ROOF_Y, FIELD_W + 40, 4);
      ctx.strokeStyle = mixHex(roof, night ? '#ffffff' : '#000000', 0.08);
      ctx.lineWidth = 1;
      for (const sx2 of [60, 150, 255]) {
        ctx.beginPath();
        ctx.moveTo(sx2, ROOF_Y + 4);
        ctx.lineTo(sx2 + (sx2 - FIELD_W / 2) * 0.3, FIELD_H);
        ctx.stroke();
      }
    },
    drawLines(ctx, _p, c) {
      // Chalk: side lines down the walls and a baseline on the roof.
      ctx.save();
      ctx.strokeStyle = c.lines;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(4, 10);
      ctx.lineTo(4, FIELD_H - 6);
      ctx.moveTo(FIELD_W - 4, 10);
      ctx.lineTo(FIELD_W - 4, FIELD_H - 6);
      ctx.moveTo(10, ROOF_Y + 14);
      ctx.lineTo(FIELD_W - 10, ROOF_Y + 14);
      ctx.stroke();
      ctx.restore();
    },
    drawTrail(ctx, trail, c) {
      dotTrail(ctx, trail, c.trail, BALL_R * 0.8);
      ctx.save();
      for (const e of embers) {
        const t = e.life / e.max;
        ctx.globalAlpha = t * 0.9;
        ctx.fillStyle = t > 0.5 ? mixHex(EMBER, '#ffe2a0', 0.5) : c.trail;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * t + 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    },
    drawBall(ctx, x, y, c, p) {
      // An ember: a hot core, a flicker, a glow.
      const flicker = 0.75 + 0.25 * Math.sin(frames / 3);
      ctx.save();
      ctx.shadowColor = mixHex(EMBER, '#ffd38a', 0.3);
      ctx.shadowBlur = (p.light ? 6 : 14) * flicker;
      ctx.fillStyle = c.ball;
      ctx.beginPath();
      ctx.arc(x, y, BALL_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.85 * flicker;
      ctx.fillStyle = p.light ? mixHex(c.ball, EMBER, 0.5) : '#fff1c9';
      ctx.beginPath();
      ctx.arc(x - 0.8, y - 0.8, BALL_R * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = c.ballEdge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, BALL_R + 0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    },
    drawPaddle(ctx, x, w, h, c, p) {
      // A board laid on two bricks would be nice; a warm plank reads cleanest.
      plainPaddle(ctx, x, w, h, c, p.light ? null : mixHex(EMBER, c.paddle, 0.5), 8);
      ctx.save();
      ctx.strokeStyle = mixHex(c.paddle, '#000000', 0.3);
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 0.8;
      const y = PADDLE_Y + PADDLE_H / 2;
      ctx.beginPath();
      ctx.moveTo(x - w / 2 + 6, y);
      ctx.lineTo(x + w / 2 - 6, y);
      ctx.stroke();
      ctx.restore();
    },
  };
}

// --- Deep water -------------------------------------------------------------
// Down where the light comes in rays: motes drift, kelp sways at the edges,
// and the ball is a bubble that leaves smaller bubbles behind it.

interface Bubble { x: number; y: number; r: number; life: number; max: number; wob: number }

function deepCourt(rand: () => number): Court {
  let frames = 0;
  const motes = Array.from({ length: 40 }, () => ({ x: rand() * FIELD_W, y: rand() * FIELD_H, r: 0.5 + rand() * 1.2, s: 0.1 + rand() * 0.25, ph: rand() * 6.3 }));
  const kelp = [
    { x: 10, h: 150, ph: 0 }, { x: 24, h: 95, ph: 1.3 },
    { x: FIELD_W - 14, h: 130, ph: 2.1 }, { x: FIELD_W - 30, h: 80, ph: 0.7 },
  ];
  let bubbles: Bubble[] = [];

  return {
    id: 'deep',
    step(ball) {
      frames++;
      for (const m of motes) {
        m.y += m.s;
        m.x += Math.sin(frames / 90 + m.ph) * 0.15;
        if (m.y > FIELD_H + 4) { m.y = -4; m.x = rand() * FIELD_W; }
      }
      if (ball && frames % 4 === 0) {
        bubbles.push({ x: ball.x + (rand() - 0.5) * 6, y: ball.y + (rand() - 0.5) * 6, r: 1 + rand() * 1.8, life: 60, max: 60, wob: rand() * 6.3 });
      }
      for (const b of bubbles) {
        b.y -= 0.5 + b.r * 0.15;
        b.x += Math.sin(frames / 8 + b.wob) * 0.25;
        b.life--;
      }
      bubbles = bubbles.filter((b) => b.life > 0 && b.y > -6);
    },
    drawBackdrop(ctx, p, c) {
      const night = !p.light;
      const g = ctx.createLinearGradient(0, 0, 0, FIELD_H);
      g.addColorStop(0, c.sky[0]);
      g.addColorStop(1, c.sky[1]);
      ctx.fillStyle = g;
      ctx.fillRect(-20, -20, FIELD_W + 40, FIELD_H + 40);

      // Rays of light from the surface, swaying slowly.
      const ray = night ? mixHex(p.glow, '#ffffff', 0.4) : '#ffffff';
      ctx.save();
      for (let i = 0; i < 4; i++) {
        const x = 40 + i * 85 + Math.sin(frames / 140 + i * 1.7) * 18;
        const lean = 60 + i * 10;
        const fade = ctx.createLinearGradient(0, 0, 0, FIELD_H * 0.85);
        fade.addColorStop(0, ray);
        fade.addColorStop(1, clearOf(ray));
        ctx.globalAlpha = (night ? 0.07 : 0.22) * (0.7 + 0.3 * Math.sin(frames / 60 + i));
        ctx.fillStyle = fade;
        ctx.beginPath();
        ctx.moveTo(x - 12, 0);
        ctx.lineTo(x + 14, 0);
        ctx.lineTo(x + 14 + lean, FIELD_H * 0.85);
        ctx.lineTo(x - 30 + lean, FIELD_H * 0.85);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // The sand, a soft mound under the paddle.
      const sand = c.floor[1];
      ctx.fillStyle = sand;
      ctx.beginPath();
      ctx.moveTo(-10, FIELD_H + 10);
      ctx.lineTo(-10, FIELD_H - 18);
      ctx.quadraticCurveTo(FIELD_W * 0.3, FIELD_H - 30, FIELD_W * 0.55, FIELD_H - 20);
      ctx.quadraticCurveTo(FIELD_W * 0.8, FIELD_H - 12, FIELD_W + 10, FIELD_H - 22);
      ctx.lineTo(FIELD_W + 10, FIELD_H + 10);
      ctx.closePath();
      ctx.fill();

      // Kelp at the edges.
      ctx.save();
      ctx.strokeStyle = night ? mixHex(c.sky[1], p.glow, 0.25) : mixHex(SEA, '#3f8a5a', 0.5);
      ctx.globalAlpha = night ? 0.6 : 0.35;
      ctx.lineCap = 'round';
      for (const k of kelp) {
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(k.x, FIELD_H);
        for (let s = 1; s <= 8; s++) {
          const y = FIELD_H - (k.h * s) / 8;
          const sway = Math.sin(frames / 70 + k.ph + s * 0.5) * s * 1.2;
          ctx.lineTo(k.x + sway, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Marine snow.
      ctx.fillStyle = night ? mixHex(p.text, p.glow, 0.3) : mixHex(SEA, '#ffffff', 0.3);
      for (const m of motes) {
        ctx.globalAlpha = (night ? 0.35 : 0.4) * (0.6 + 0.4 * Math.sin(frames / 40 + m.ph));
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    drawLines(ctx, _p, c) {
      // The surface, a shimmering line along the far wall.
      ctx.save();
      ctx.strokeStyle = c.lines;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let x = 0; x <= FIELD_W; x += 6) {
        const y = TILE_H + 6 + Math.sin(frames / 20 + x / 18) * 1.5;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    },
    drawTrail(ctx, _trail, c) {
      ctx.save();
      ctx.strokeStyle = c.trail;
      ctx.lineWidth = 0.8;
      for (const b of bubbles) {
        ctx.globalAlpha = 0.7 * (b.life / b.max);
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    },
    drawBall(ctx, x, y, c, p) {
      // A bubble: a clear body, a bright rim, a window of light on it.
      const wob = Math.sin(frames / 6) * 0.5;
      ctx.save();
      ctx.fillStyle = c.ball;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.ellipse(x, y, BALL_R + wob, BALL_R - wob, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (!p.light) {
        ctx.shadowColor = p.glow;
        ctx.shadowBlur = 8;
      }
      ctx.strokeStyle = c.ball;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = c.ballEdge;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(x, y, BALL_R + wob + 1.4, BALL_R - wob + 1.4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(x - 2.2, y - 2.4, 1.8, 1.1, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
    drawPaddle(ctx, x, w, h, c, p) {
      plainPaddle(ctx, x, w, h, c, p.light ? null : p.glow, 10);
      // A pearly sheen along the top.
      ctx.save();
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(x - w / 2 + 6, PADDLE_Y + (PADDLE_H - h) / 2 + 1.5, w - 12, 1.6, 1);
      ctx.fill();
      ctx.restore();
    },
  };
}

// --- Neon arcade ------------------------------------------------------------
// After hours: a grid floor running off to a glowing horizon, scanlines, and
// everything that moves leaving light behind it.

const HORIZON = FIELD_H * 0.52;

function neonCourt(): Court {
  let frames = 0;
  return {
    id: 'neon',
    step() { frames++; },
    drawBackdrop(ctx, p, c) {
      const night = !p.light;
      const [base, floor] = c.sky;
      ctx.fillStyle = base;
      ctx.fillRect(-20, -20, FIELD_W + 40, FIELD_H + 40);

      // A faint square grid on the back wall.
      ctx.save();
      ctx.strokeStyle = c.lines;
      ctx.globalAlpha = night ? 0.08 : 0.1;
      ctx.lineWidth = 1;
      for (let x = 0; x <= FIELD_W; x += 34) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, HORIZON);
        ctx.stroke();
      }
      for (let y = 0; y <= HORIZON; y += 34) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(FIELD_W, y);
        ctx.stroke();
      }
      ctx.restore();

      // The floor, then its glow at the horizon.
      ctx.fillStyle = floor;
      ctx.fillRect(-20, HORIZON, FIELD_W + 40, FIELD_H - HORIZON + 20);
      const glow = ctx.createLinearGradient(0, HORIZON - 40, 0, HORIZON + 30);
      glow.addColorStop(0, clearOf(c.lines));
      glow.addColorStop(0.55, c.lines);
      glow.addColorStop(1, clearOf(c.lines));
      ctx.globalAlpha = night ? 0.28 : 0.16;
      ctx.fillStyle = glow;
      ctx.fillRect(0, HORIZON - 40, FIELD_W, 70);
      ctx.globalAlpha = 1;

      // The perspective grid, rolling toward the player.
      ctx.save();
      ctx.strokeStyle = c.lines;
      ctx.lineWidth = 1;
      ctx.shadowColor = c.lines;
      ctx.shadowBlur = night ? 6 : 0;
      const vx = FIELD_W / 2;
      ctx.globalAlpha = night ? 0.45 : 0.35;
      for (let i = -8; i <= 8; i++) {
        ctx.beginPath();
        ctx.moveTo(vx + i * 8, HORIZON);
        ctx.lineTo(vx + i * 70, FIELD_H + 10);
        ctx.stroke();
      }
      const roll = (frames * 0.012) % 1;
      for (let k = 0; k < 9; k++) {
        const t = (k + roll) / 9;
        const y = HORIZON + (FIELD_H - HORIZON) * t * t;
        ctx.globalAlpha = (night ? 0.5 : 0.38) * t;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(FIELD_W, y);
        ctx.stroke();
      }
      ctx.restore();

      // Scanlines.
      ctx.fillStyle = night ? '#000000' : p.text;
      ctx.globalAlpha = night ? 0.12 : 0.035;
      for (let y = 0; y < FIELD_H; y += 3) ctx.fillRect(0, y, FIELD_W, 1);
      ctx.globalAlpha = 1;
    },
    drawLines(ctx, p, c) {
      // A glowing tube round the court.
      ctx.save();
      ctx.strokeStyle = c.lines;
      ctx.shadowColor = c.lines;
      ctx.shadowBlur = p.light ? 4 : 12;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.roundRect(3, 3, FIELD_W - 6, FIELD_H - 6, 8);
      ctx.stroke();
      ctx.restore();
    },
    drawTrail(ctx, trail, c) {
      const n = Math.min(trail.length, 16);
      if (n < 2) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = c.trail;
      ctx.shadowColor = c.trail;
      ctx.shadowBlur = 8;
      for (let i = 1; i < n; i++) {
        const t = 1 - i / n;
        ctx.globalAlpha = 0.6 * t;
        ctx.lineWidth = BALL_R * 1.6 * t + 0.5;
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
        ctx.lineTo(trail[i].x, trail[i].y);
        ctx.stroke();
      }
      ctx.restore();
    },
    drawBall(ctx, x, y, c, p) { plainBall(ctx, x, y, c, c.ball, p.light ? 8 : 18); },
    drawPaddle(ctx, x, w, h, c, p) { plainPaddle(ctx, x, w, h, c, c.paddle, p.light ? 8 : 18); },
  };
}

export function makeCourt(id: CourtId, rand: () => number = Math.random): Court {
  switch (id) {
    case 'rooftop': return rooftopCourt(rand);
    case 'deep': return deepCourt(rand);
    case 'neon': return neonCourt();
    default: return homeCourt();
  }
}
