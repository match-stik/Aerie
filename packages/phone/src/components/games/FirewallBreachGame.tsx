// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Firewall Breach — break the wall, block by block.
//
// Walls come as pictures (a flame, a raven, a wren, a heart) and then the
// plain wall, with blocks that take a few hits and a few that never break.
// One shield along the bottom catches one ball each level. Breaks without
// the paddle build a combo that multiplies the points; a long chain shakes
// the field. Four power-ups fall from broken blocks: split, wide paddle,
// pierce and overclock.
//
// The rules are in breach-logic.ts; the worlds (the Server and the
// Cathedral) paint everything in breach-worlds.ts and the files it names.
// This file runs the game and the controls around it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { GameFront, FrontChoice } from './GameFront';
import { cn, haptic } from '../../lib/utils';
import { useHeldKeys, useKeyPress } from './gameKeys';
import { type Paint, drawLabel, fitCanvas, mixHex, readNumber, readPaint, readText, writeValue } from './arcade-kit';
import { runFixedLoop } from './fixed-step';
import { followPress, padFraction } from './arcade-kit';
import { PauseButton, PausedOverlay, useArcadePause } from './ArcadePause';
import { ACCENT_INK, EYEBROW, PANEL, PRIMARY, SELECTED, unselected, wash } from './game-look';
import {
  BALL_R,
  type Ball,
  type Block,
  FIELD_H,
  FIELD_W,
  PADDLE_H,
  PADDLE_W,
  PADDLE_Y,
  type PowerType,
  SHIELD_Y,
  STEP_MS,
  applyPower,
  ballSpeed,
  bigChain,
  bounceAxis,
  breakPoints,
  buildLevel,
  clampPaddle,
  comboMultiplier,
  hitBlock,
  keepMoving,
  levelBonus,
  levelCleared,
  levelPlan,
  paddleBounce,
  rollDrop,
  shieldCatches,
  touches,
} from './breach-logic';
import { type BreachPlace, type WorldId, WORLDS, WORLD_KEY, worldFor } from './breach-worlds';
import { hexPaint, hpTones, solidTone } from './breach-tones';

type Phase = 'ready' | 'playing' | 'over';

interface LiveBall extends Ball {
  trail: { x: number; y: number }[];
  /** The block it is still inside after a hit, so one pass counts once. */
  inside: Block | null;
}
interface Drop { x: number; y: number; type: PowerType }
interface Bit {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
  color: string; size: number; fall: number;
  /** A shard of glass: its corners, and how it turns as it falls. */
  shard?: [number, number][]; rot: number; spin: number; square?: boolean;
}
interface Floater { text: string; x: number; y: number; life: number; max: number; color: string; big?: boolean; behind?: string }
interface Ring { x: number; y: number; life: number; max: number; color: string }
interface RunResult { score: number; level: number; bestCombo: number; broken: number; newBest: boolean }

const KEY_STEER = ['ArrowLeft', 'ArrowRight', 'a', 'd', 'A', 'D'];
const SERVE_STEPS = 70;
const BETWEEN_STEPS = 100;

// The field is 340 by 510, so its column sizes off that shape and leaves
// room for the line on top and the slide pad below (phone upright or laptop).
const COLUMN: React.CSSProperties = { maxWidth: 'max(300px, min(100%, calc((100dvh - 240px) * 0.6667)))' };
const HAIRLINE = 'var(--aerie-hairline, var(--aerie-border))';

export function FirewallBreachGame({ colors: _colors, rawColors, onExit: _onExit }: { colors: any; rawColors: any; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();

  const [worldId, setWorldId] = useState<WorldId>(() => worldFor(readText(WORLD_KEY)).id);
  const place = worldFor(worldId);
  // The opening page first; the wall gets the screen once it starts.
  const [started, setStarted] = useState(false);
  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState(0);
  const [level, setLevel] = useState(1);
  const [combo, setCombo] = useState(0);
  const [best, setBest] = useState(() => readNumber(place.bestKey));
  const [result, setResult] = useState<RunResult | null>(null);

  // Keys held right now; the paddle moves by them inside the fixed step.
  const heldRef = useRef<ReadonlySet<string>>(new Set());

  // Everything the frame loop touches lives in one ref, so a re-render never
  // interrupts a run.
  const game = useRef({
    phase: 'ready' as Phase,
    place: place as BreachPlace,
    world: place.make(),
    paint: null as Paint | null,
    tones: [] as string[],
    solid: '#808080',
    blocks: [] as Block[],
    flashes: new Map<Block, number>(),
    balls: [] as LiveBall[],
    paddle: { x: (FIELD_W - PADDLE_W) / 2, w: PADDLE_W },
    drops: [] as Drop[],
    bits: [] as Bit[],
    floaters: [] as Floater[],
    rings: [] as Ring[],
    score: 0,
    level: 1,
    combo: 0,
    bestCombo: 0,
    broken: 0,
    shieldUp: true,
    shieldUsed: false,
    serveIn: 0,
    between: 0,
    shake: 0,
    flash: 0,
    squash: 0,
    frames: 0,
    lastHaptic: -10,
    best: best,
    bestAtStart: best,
    savedAt: 0,
    shownScore: 0,
    shownCombo: 0,
    reduceMotion: false,
  });
  game.current.reduceMotion = !!reduceMotion;

  const { paused, pausedRef, setPaused, toggle: togglePause } = useArcadePause(phase === 'playing');

  // Them palette as the canvas paints it, and the block colours fitted to
  // this world's backdrop. Read again whenever the theme or world changes.
  const refreshPaint = useCallback(() => {
    const g = game.current;
    const p = hexPaint(readPaint(rawColors));
    const behind = g.world.behind(p);
    g.paint = p;
    g.tones = hpTones(p, behind, g.world.look);
    g.solid = solidTone(p, behind);
  }, [rawColors]);

  useEffect(() => {
    refreshPaint();
  }, [rawColors.accent, rawColors.pageBg, rawColors.panelBg, rawColors.textMain, refreshPaint]);

  const toneFor = (b: Block) => {
    const g = game.current;
    return b.solid ? g.solid : g.tones[Math.max(0, Math.min(3, b.hp - 1))] ?? g.solid;
  };

  const tap = (ms: number, gap = 4) => {
    const g = game.current;
    if (g.frames - g.lastHaptic < gap) return;
    g.lastHaptic = g.frames;
    haptic(ms);
  };

  const burst = (x: number, y: number, count: number, palette: string[], power: number, kind: 'dot' | 'square' | 'shard' = 'dot') => {
    const g = game.current;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random()) * power;
      const max = 28 + Math.random() * 26;
      const bit: Bit = {
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - (kind === 'shard' ? 0.8 : 0),
        life: max, max,
        color: palette[i % palette.length],
        size: 1 + Math.random() * 2,
        fall: kind === 'shard' ? 0.09 : 0.03,
        rot: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.3,
        square: kind === 'square',
      };
      if (kind === 'shard') {
        // A triangle of glass, never two alike.
        const s = 2.5 + Math.random() * 3.5;
        bit.shard = [0, 1, 2].map((k) => {
          const t = (k / 3) * Math.PI * 2 + Math.random() * 1.2;
          const r = s * (0.6 + Math.random() * 0.6);
          return [Math.cos(t) * r, Math.sin(t) * r] as [number, number];
        });
        bit.max = bit.life = max + 20;
      }
      g.bits.push(bit);
    }
  };

  const floater = (text: string, x: number, y: number, color: string, big = false) => {
    const life = big ? 90 : 40;
    game.current.floaters.push({ text, x, y, life, max: life, color, big });
  };

  const setupLevel = (n: number) => {
    const g = game.current;
    g.blocks = buildLevel(n);
    g.flashes.clear();
    g.paddle.w = PADDLE_W;
    g.paddle.x = clampPaddle(g.paddle.x, g.paddle.w);
    g.balls = [{
      x: g.paddle.x + g.paddle.w / 2, y: PADDLE_Y - BALL_R - 1, dx: 0, dy: 0, r: BALL_R,
      pierce: false, overclock: false, trail: [], inside: null,
    }];
    g.drops = [];
    g.shieldUp = true;
    g.shieldUsed = false;
    g.serveIn = SERVE_STEPS;
    g.combo = 0;
    const p = g.paint;
    if (p) floater(g.place.levelName(levelPlan(n).shape.name, n), FIELD_W / 2, 340, p.glow, true);
  };

  const launch = () => {
    const g = game.current;
    g.serveIn = 0;
    const b = g.balls[0];
    if (!b) return;
    const speed = ballSpeed(g.level);
    const a = (Math.random() - 0.5) * (Math.PI / 4.5);
    b.dx = Math.sin(a) * speed;
    b.dy = -Math.cos(a) * speed;
  };

  const saveBest = (force: boolean) => {
    const g = game.current;
    if (g.score <= g.best && !force) return;
    if (g.score > g.best) g.best = g.score;
    const now = Date.now();
    // Written at most once a second while it climbs, and always at the end.
    if (force || now - g.savedAt > 1000) {
      if (g.best > readNumber(g.place.bestKey)) writeValue(g.place.bestKey, g.best);
      g.savedAt = now;
    }
  };

  const start = useCallback(() => {
    const g = game.current;
    refreshPaint();
    g.phase = 'playing';
    g.score = 0;
    g.level = 1;
    g.bestCombo = 0;
    g.broken = 0;
    g.bits = [];
    g.floaters = [];
    g.rings = [];
    g.shake = 0;
    g.flash = 0;
    g.between = 0;
    g.best = readNumber(g.place.bestKey);
    g.bestAtStart = g.best;
    g.paddle.x = (FIELD_W - PADDLE_W) / 2;
    g.shownScore = 0;
    g.shownCombo = 0;
    setupLevel(1);
    setScore(0);
    setLevel(1);
    setCombo(0);
    setBest(g.best);
    setResult(null);
    setPhase('playing');
    setStarted(true);
  }, [refreshPaint]);

  const finish = useCallback(() => {
    const g = game.current;
    // A new run may already have started over the burst.
    if (g.phase !== 'over') return;
    saveBest(true);
    setBest(g.best);
    setResult({
      score: g.score,
      level: g.level,
      bestCombo: g.bestCombo,
      broken: g.broken,
      newBest: g.score > g.bestAtStart,
    });
    setPhase('over');
  }, []);

  const lose = () => {
    const g = game.current;
    if (g.phase !== 'playing') return;
    g.phase = 'over';
    if (!g.reduceMotion) {
      g.shake = 3;
      g.flash = 0.18;
    }
    haptic(45);
    // Let the last of it play out before the card covers the field.
    window.setTimeout(finish, 700);
  };

  const breakShield = () => {
    const g = game.current;
    const p = g.paint!;
    g.shieldUp = false;
    g.shieldUsed = true;
    for (let x = 10; x < FIELD_W; x += 22) burst(x, SHIELD_Y, 2, [p.glow, p.spark], 1.4, g.world.breaks === 'shards' ? 'dot' : 'square');
    floater(g.place.shieldDown, FIELD_W / 2, SHIELD_Y - 40, p.glow);
    if (!g.reduceMotion) g.shake = Math.max(g.shake, 2);
    haptic(30);
  };

  const breakBlock = (bl: Block, shown: string, ball: LiveBall) => {
    const g = game.current;
    const p = g.paint!;
    g.blocks.splice(g.blocks.indexOf(bl), 1);
    g.flashes.delete(bl);
    g.combo++;
    g.broken++;
    g.bestCombo = Math.max(g.bestCombo, g.combo);
    const points = breakPoints(bl.maxHp, g.combo, ball.overclock);
    g.score += points;
    saveBest(false);

    const cx = bl.x + bl.w / 2;
    const cy = bl.y + bl.h / 2;
    if (g.world.breaks === 'shards') {
      // Shards of the pane, and a little of the light behind it.
      burst(cx, cy, 9, [shown, mixHex(shown, '#ffffff', 0.4), shown], 1.6, 'shard');
      burst(cx, cy, 5, [p.glow, mixHex(p.glow, '#ffffff', 0.5)], 1.1);
    } else {
      burst(cx, cy, 10, [shown, shown, p.spark], 1.8, 'square');
    }
    if (comboMultiplier(g.combo) > 1) floater(`×${comboMultiplier(g.combo)}  +${points}`, cx, cy - 6, mixHex(p.spark, p.text, 0.3));
    const drop = rollDrop(Math.random(), Math.random());
    if (drop) g.drops.push({ x: cx, y: cy, type: drop });
    tap(6);

    if (bigChain(g.combo)) {
      if (!g.reduceMotion) {
        g.shake = Math.max(g.shake, 1.5 + Math.min(1.5, g.combo / 12));
        g.flash = Math.max(g.flash, 0.1);
      }
      floater(`Chain ${g.combo}`, FIELD_W / 2, 300, p.spark, true);
      haptic(18);
    }

    if (levelCleared(g.blocks)) {
      const bonus = levelBonus(g.level, !g.shieldUsed);
      g.score += bonus;
      saveBest(false);
      floater(g.place.cleared, FIELD_W / 2, 300, p.glow, true);
      floater(`+${bonus}${g.shieldUsed ? '' : `  ${g.place.shieldKept}`}`, FIELD_W / 2, 330, mixHex(p.spark, p.text, 0.3));
      for (const b of g.balls) burst(b.x, b.y, 10, [p.glow, p.spark, p.text], 1.8);
      burst(FIELD_W / 2, 300, 26, [p.glow, p.spark, p.secondary], 2.6, g.world.breaks === 'shards' ? 'shard' : 'square');
      g.balls = [];
      g.drops = [];
      g.between = BETWEEN_STEPS;
      haptic(25);
    }
  };

  const step = () => {
    const g = game.current;
    g.frames++;
    g.world.step({ level: g.level, combo: g.combo, playing: g.phase === 'playing', shieldUp: g.shieldUp });

    for (const b of g.bits) {
      b.x += b.vx;
      b.y += b.vy;
      b.vx *= 0.97;
      b.vy = b.vy * 0.97 + b.fall;
      b.rot += b.spin;
      b.life--;
    }
    g.bits = g.bits.filter((b) => b.life > 0 && b.y < FIELD_H + 10);
    for (const f of g.floaters) {
      f.life--;
      f.y -= f.big ? 0.15 : 0.45;
    }
    g.floaters = g.floaters.filter((f) => f.life > 0);
    for (const r of g.rings) r.life--;
    g.rings = g.rings.filter((r) => r.life > 0);
    for (const [bl, f] of g.flashes) {
      if (f <= 0.1) g.flashes.delete(bl);
      else g.flashes.set(bl, f - 0.1);
    }
    g.shake *= 0.86;
    g.flash *= 0.88;
    g.squash *= 0.8;

    if (g.phase !== 'playing') return;

    if (g.between > 0) {
      g.between--;
      if (g.between === 0) {
        g.level++;
        setLevel(g.level);
        setupLevel(g.level);
      }
      syncShown();
      return;
    }

    // Keyboard steering, one nudge per step.
    const held = heldRef.current;
    let steer = 0;
    if (held.has('ArrowLeft') || held.has('a') || held.has('A')) steer -= FIELD_W * 0.02;
    if (held.has('ArrowRight') || held.has('d') || held.has('D')) steer += FIELD_W * 0.02;
    if (steer) g.paddle.x = clampPaddle(g.paddle.x + steer, g.paddle.w);

    // The serve: the ball rides the paddle a moment, then goes.
    if (g.serveIn > 0) {
      const b = g.balls[0];
      if (b) {
        b.x = g.paddle.x + g.paddle.w / 2;
        b.y = PADDLE_Y - b.r - 1;
      }
      g.serveIn--;
      if (g.serveIn === 0) launch();
    }

    // Power-ups falling toward the paddle.
    const p = g.paint!;
    for (let i = g.drops.length - 1; i >= 0; i--) {
      const d = g.drops[i];
      d.y += 1.6;
      if (d.y + 8 >= PADDLE_Y && d.y - 8 <= PADDLE_Y + PADDLE_H && d.x + 9 >= g.paddle.x && d.x - 9 <= g.paddle.x + g.paddle.w) {
        applyPower(d.type, g.balls, g.paddle);
        // A split copies each ball whole; give every ball its own trail.
        for (const b of g.balls) b.trail = b.trail.slice();
        const color = g.world.powerColor(d.type, g.tones, p);
        g.rings.push({ x: d.x, y: PADDLE_Y, life: 24, max: 24, color });
        burst(d.x, PADDLE_Y, 10, [color, p.spark], 1.6);
        floater(g.place.power[d.type], FIELD_W / 2, PADDLE_Y - 34, color);
        g.squash = 0.6;
        tap(12, 0);
        g.drops.splice(i, 1);
      } else if (d.y > FIELD_H + 12) {
        g.drops.splice(i, 1);
      }
    }

    if (g.serveIn === 0) moveBalls();
    syncShown();
  };

  const moveBalls = () => {
    const g = game.current;
    const lost = new Set<LiveBall>();
    // A split can add balls; the new ones move from the next step.
    for (const b of [...g.balls]) {
      const speed = Math.hypot(b.dx, b.dy);
      // Small steps, so a fast ball can't jump clean over a thin block.
      const n = Math.max(1, Math.ceil(speed / 3));
      for (let k = 0; k < n; k++) {
        b.x += b.dx / n;
        b.y += b.dy / n;

        if (b.x - b.r < 0) { b.x = b.r; b.dx = Math.abs(b.dx); }
        if (b.x + b.r > FIELD_W) { b.x = FIELD_W - b.r; b.dx = -Math.abs(b.dx); }
        if (b.y - b.r < 0) { b.y = b.r; b.dy = Math.abs(b.dy); }

        const pad = g.paddle;
        if (b.dy > 0 && b.y + b.r >= PADDLE_Y && b.y - b.r <= PADDLE_Y + PADDLE_H && b.x + b.r >= pad.x && b.x - b.r <= pad.x + pad.w) {
          const v = paddleBounce(b.x, pad, speed);
          b.dx = v.dx;
          b.dy = v.dy;
          b.y = PADDLE_Y - b.r;
          g.combo = 0;
          g.squash = 1;
          tap(4);
        }

        if (b.inside && !touches(b, b.inside)) b.inside = null;
        const hit = g.blocks.find((bl) => bl !== b.inside && touches(b, bl));
        if (hit) {
          if (!b.pierce || hit.solid) {
            if (bounceAxis(b, hit) === 'x') {
              b.dx = -b.dx;
              b.x = b.dx > 0 ? hit.x + hit.w + b.r : hit.x - b.r;
            } else {
              b.dy = -b.dy;
              b.y = b.dy > 0 ? hit.y + hit.h + b.r : hit.y - b.r;
            }
            const v = keepMoving(b.dx, b.dy);
            b.dx = v.dx;
            b.dy = v.dy;
          } else {
            b.inside = hit;
          }
          const shown = toneFor(hit);
          if (hitBlock(hit, b.overclock).broken) {
            breakBlock(hit, shown, b);
            if (g.between > 0) return;
          } else {
            g.flashes.set(hit, 1);
            burst(b.x, b.y, 3, [shown, g.paint!.text], 0.9, g.world.breaks === 'shards' ? 'shard' : 'square');
            tap(3);
          }
        }

        if (shieldCatches(g.shieldUp, b)) {
          b.y = SHIELD_Y - b.r;
          b.dy = -Math.abs(b.dy);
          breakShield();
        }
        if (b.y - b.r > FIELD_H) {
          lost.add(b);
          break;
        }
      }
      b.trail.unshift({ x: b.x, y: b.y });
      if (b.trail.length > 6) b.trail.length = 6;
    }
    if (lost.size) g.balls = g.balls.filter((b) => !lost.has(b));
    if (g.balls.length === 0) lose();
  };

  // The line on top only changes when the numbers do.
  const syncShown = () => {
    const g = game.current;
    if (g.score !== g.shownScore) {
      g.shownScore = g.score;
      setScore(g.score);
      if (g.score > g.bestAtStart) setBest(Math.max(g.best, g.score));
    }
    if (g.combo !== g.shownCombo) {
      g.shownCombo = g.combo;
      setCombo(g.combo);
    }
  };

  const draw = (ctx: CanvasRenderingContext2D) => {
    const g = game.current;
    if (!g.paint) refreshPaint();
    const p = g.paint!;
    const run = { level: g.level, combo: g.combo, playing: g.phase === 'playing', shieldUp: g.shieldUp };

    ctx.save();
    // A soft sway, side to side only, instead of a random jolt every frame
    //.
    if (g.shake > 0.3) ctx.translate(Math.sin(performance.now() / 45) * g.shake * 0.6, 0);

    g.world.drawBackdrop(ctx, p, run);
    if (g.shieldUp) g.world.drawShield(ctx, p);
    for (const bl of g.blocks) g.world.drawBlock(ctx, bl, toneFor(bl), g.flashes.get(bl) ?? 0, p);
    for (const d of g.drops) g.world.drawPowerUp(ctx, d.x, d.y, d.type, g.world.powerColor(d.type, g.tones, p), p);
    g.world.drawPaddle(ctx, g.paddle.x, PADDLE_Y, g.paddle.w, PADDLE_H, g.squash, p);
    for (const b of g.balls) g.world.drawBall(ctx, b, b.trail, p);

    for (const b of g.bits) {
      ctx.globalAlpha = Math.max(0, b.life / b.max);
      ctx.fillStyle = b.color;
      if (b.shard) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.rot);
        ctx.beginPath();
        b.shard.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (b.square) {
        ctx.fillRect(b.x - b.size, b.y - b.size, b.size * 2, b.size * 2);
      } else {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // The pop when a power-up is caught.
    for (const r of g.rings) {
      const t = r.life / r.max;
      ctx.globalAlpha = t;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2 * t + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 6 + (1 - t) * 26, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const f of g.floaters) {
      ctx.globalAlpha = Math.min(1, (f.life / f.max) * 1.6);
      drawLabel(ctx, f.text, f.x, f.y, p, { size: f.big ? 24 : 11, ink: f.color, memo: f });
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    if (g.flash > 0.02) {
      // A soft wash in them glow, never past an eighth of full strength.
      ctx.globalAlpha = Math.min(g.flash, 0.12);
      ctx.fillStyle = p.glow;
      ctx.fillRect(0, 0, FIELD_W, FIELD_H);
      ctx.globalAlpha = 1;
    }

    // The thumb on the slide pad follows the paddle.
    const thumb = thumbRef.current;
    if (thumb) {
      thumb.style.left = `${(g.paddle.x / FIELD_W) * 100}%`;
      thumb.style.width = `${(g.paddle.w / FIELD_W) * 100}%`;
    }
  };

  // One loop for the life of the screen: physics on a fixed 60Hz step,
  // drawing on every frame. The canvas is refitted when its size changes, so
  // it stays sharp on the phone and the laptop alike.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx = fitCanvas(canvas, FIELD_W, FIELD_H);
    if (!ctx) return;
    const g = game.current;
    if (!g.blocks.length) g.blocks = buildLevel(1);
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => { ctx = fitCanvas(canvas, FIELD_W, FIELD_H) ?? ctx; })
      : null;
    ro?.observe(canvas);
    const stop = runFixedLoop({ step, draw: () => ctx && draw(ctx), paused: () => pausedRef.current, stepMs: STEP_MS });
    return () => {
      stop();
      ro?.disconnect();
      // Leaving mid-run still keeps a record.
      if (game.current.phase === 'playing') saveBest(true);
    };
    // The loop reads everything through refs, so it must not restart mid-run.
  }, []);

  // Steering by finger or mouse, on the field or the pad: where you point
  // across it is where the paddle's middle goes.
  const steerTo = (clientX: number, el: HTMLElement) => {
    const g = game.current;
    if (g.phase !== 'playing' || pausedRef.current) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const f = padFraction(clientX, rect);
    g.paddle.x = clampPaddle(f * FIELD_W - g.paddle.w / 2, g.paddle.w);
  };
  const steerHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (game.current.phase !== 'playing') return;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
      const el = e.currentTarget;
      steerTo(e.clientX, el);
      followPress(e.pointerId, (x) => steerTo(x, el));
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => steerTo(e.clientX, e.currentTarget),
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    },
  };

  useHeldKeys(phase === 'playing', KEY_STEER, (held) => {
    heldRef.current = held;
  });
  // Space sends the serve early; Enter or Space starts a run from the
  // opening page or the end card.
  useKeyPress(phase === 'playing', [' '], () => {
    if (!pausedRef.current && game.current.serveIn > 0) launch();
  });
  useKeyPress(phase !== 'playing', [' ', 'Enter'], () => {
    if (game.current.phase !== 'playing') start();
  });

  // Switching world swaps the painting and its best; never mid-run.
  const chooseWorld = (id: WorldId) => {
    if (phase === 'playing' || id === worldId) return;
    const next = worldFor(id);
    const g = game.current;
    setWorldId(next.id);
    writeValue(WORLD_KEY, next.id);
    g.place = next;
    g.world = next.make();
    refreshPaint();
    g.best = readNumber(next.bestKey);
    setBest(g.best);
    setResult(null);
  };

  const frontColors = {
    panelBg: rawColors.panelBg, panelBorder: rawColors.panelBorder, textMain: rawColors.textMain,
    textMuted: rawColors.textMuted, accent: rawColors.accent, accentText: 'var(--aerie-on-accent)',
  };
  const mult = comboMultiplier(combo);

  return (
    <div className={cn('relative flex flex-col h-full items-center justify-start p-4 gap-3', !started && '[&>*:not(.game-front)]:invisible')}>
      {/* The opening page lies over the game until a run starts, so the
          canvas stays set up underneath and Start is instant. */}
      {!started && (
        <div className="game-front absolute inset-0 z-30 flex flex-col">
          <GameFront
            title="Firewall Breach"
            howTo={place.howTo}
            best={best ? `Best in ${place.name}: ${best}` : null}
            onStart={start}
            colors={frontColors}
          >
            <FrontChoice
              label="World"
              value={worldId}
              onChange={(id) => chooseWorld(id as WorldId)}
              colors={frontColors}
              options={WORLDS.map((w) => ({ id: w.id, name: w.name }))}
            />
          </GameFront>
        </div>
      )}

      {/* One slim line while playing: score, best, level. */}
      <div className="w-full aerie-theme-panel border border-[color:var(--aerie-hairline)] rounded-[var(--shape-control)] mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3 pl-4 pr-1.5 py-1 text-sm tabular-nums" style={{ ...COLUMN, color: rawColors.textMain }}>
        <span>{score}</span>
        <span className="opacity-60 text-xs text-center">Best {best}</span>
        {/* On a slim house card: the score left, Best centred over the field, the level and the pause button together on the right. */}
        <div className="justify-self-end flex items-center gap-2 whitespace-nowrap">
          <span className="whitespace-nowrap">
            Lv {level}
            {mult > 1 && <span className="text-xs ml-1.5" style={{ color: ACCENT_INK }}>×{mult}</span>}
          </span>
          {/* Always in the line, hidden when not playing, so nothing beside it moves. */}
          <PauseButton paused={paused} onToggle={togglePause} colors={rawColors} className={cn('static w-8 h-8 shrink-0', !(phase === 'playing') && 'invisible pointer-events-none')} />
        </div>
      </div>

      <div
        className="relative w-full aspect-[340/510] rounded-[var(--shape-control)] overflow-hidden border touch-none select-none"
        style={{ ...COLUMN, backgroundColor: rawColors.panelBg, borderColor: rawColors.panelBorder }}
        {...steerHandlers}
      >
        <canvas ref={canvasRef} className="w-full h-full" />

        {paused && <PausedOverlay onResume={() => setPaused(false)} colors={rawColors} />}

        <AnimatePresence>
          {phase === 'over' && result && (
            <motion.div
              key="over"
              // A plain fade: nothing grows or slides into place.
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="absolute inset-0 flex items-center justify-center p-6"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div
                className={cn('w-full rounded-[var(--shape-surface)] px-5 py-5 text-center', PANEL)}
                style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}
              >
                {result.newBest && (
                  <div className={cn(EYEBROW, 'inline-block px-2.5 py-1 rounded-full mb-2')} style={SELECTED}>New best</div>
                )}
                <div className="text-4xl font-light tabular-nums">{result.score}</div>
                <div className="text-xs opacity-75 mt-2">{place.lost(result.level)}</div>
                <div className="text-[11px] opacity-60 mt-1 tabular-nums">
                  {result.broken} broken · best chain {result.bestCombo} · best {best}
                </div>
                <button
                  type="button"
                  onClick={start}
                  className="mt-4 min-h-11 w-full px-6 py-3 rounded-[var(--shape-control)] font-medium text-sm inline-flex items-center justify-center gap-2 transition-transform hover:scale-[1.02] active:scale-95"
                  style={PRIMARY}
                >
                  <RotateCcw size={16} /> Play again
                </button>
                <button
                  type="button"
                  onClick={() => setStarted(false)}
                  className={cn('mt-2 min-h-10 w-full px-4 rounded-[var(--shape-control)] text-xs font-medium transition-colors', PANEL)}
                  style={unselected(rawColors.panelBorder)}
                >
                  Change world
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* The slide pad: the house's soft wash and hairline, a thumb where the paddle is. */}
      <div
        className="relative w-full h-16 shrink-0 rounded-[var(--shape-control)] border overflow-hidden touch-none select-none cursor-ew-resize flex items-center justify-between px-3"
        style={{ ...COLUMN, ...wash(12), borderColor: HAIRLINE }}
        title="Slide to steer (or the arrow keys)"
        {...steerHandlers}
      >
        <div
          ref={thumbRef}
          className="absolute top-2 bottom-2 rounded-[var(--shape-chip)] pointer-events-none"
          style={{ background: 'color-mix(in srgb, var(--aerie-accent) 18%, transparent)', border: `1px solid ${HAIRLINE}` }}
        />
        <ChevronLeft size={18} className="relative opacity-60 pointer-events-none" style={{ color: ACCENT_INK }} />
        <span className={cn(EYEBROW, 'relative pointer-events-none')} style={{ color: ACCENT_INK }}>Slide to steer</span>
        <ChevronRight size={18} className="relative opacity-60 pointer-events-none" style={{ color: ACCENT_INK }} />
      </div>
    </div>
  );
}
