// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Signal Landing — thrust down onto the pad before the fuel runs out.
//
// Each landing is graded Perfect, Good or Rough from how slow, how straight
// and how centred it was, and the grade multiplies the points. Fuel cells
// hang on the way down to steer toward, and from level 5 the pad slides.
// Every level the pad is smaller and the tank emptier.
//
// The rules are in landing-logic.ts and the worlds (Home, the Moon, the
// Seabed, the Storm) in landing-world.ts; this file runs the flight, draws
// the field and holds the controls around it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { RotateCcw, ChevronLeft, ChevronRight, ArrowUp } from 'lucide-react';
import { GameFront, FrontChoice } from './GameFront';
import { cn, haptic } from '../../lib/utils';
import { useHeldKeys, useKeyPress } from './gameKeys';
import { type Paint, clearOf, drawLabel, fitCanvas, mixHex, readNumber, readPaint, readText, writeValue } from './arcade-kit';
import { runFixedLoop } from './fixed-step';
import { COUNTDOWN_STEPS, drawCountdown } from './arcade-kit';
import { followPress } from './arcade-kit';
import { PauseButton, PausedOverlay, useArcadePause } from './ArcadePause';
import { ACCENT_INK, EYEBROW, PANEL, PRIMARY, SELECTED, TILE } from './game-look';
import {
  CELL_FUEL,
  CELL_POINTS,
  CELL_R,
  FIELD_H,
  FIELD_W,
  type Cell,
  type Controls,
  type Fired,
  type FlowState,
  type Grade,
  LANDED_HOLD_STEPS,
  LANDER_H,
  LANDER_W,
  type Lander,
  MULTIPLIER,
  type PadNow,
  SLIDE_FROM,
  type Terrain,
  checkTouchdown,
  flowAt,
  fuelFor,
  groundYAt,
  landingPoints,
  makeCells,
  makeTerrain,
  padAt,
  refuel,
  startFlow,
  startLander,
  stepFlow,
  stepLander,
  touchesCell,
} from './landing-logic';
import { type LandingScene, type LandingTones, type LandingWorld, type WorldId, LANDING_WORLDS, WORLD_KEY, landingWorldFor } from './landing-world';

// Arrows or WASD fly the lander: up or W for the main engine, left/right or
// A/D for the side jets.
const FLIGHT_KEYS = ['ArrowUp', 'ArrowLeft', 'ArrowRight', 'w', 'a', 'd', 'W', 'A', 'D'];

type Phase = 'ready' | 'playing' | 'landed' | 'over';

interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
  color: string; size: number; kind: 'dot' | 'bubble' | 'shard';
  /** Pull per step; less than zero rises (bubbles, heat). */
  fall: number;
  angle: number; spin: number;
}
interface Floater { text: string; x: number; y: number; life: number; max: number; color: string; big?: boolean; behind?: string }
interface Landed { grade: Grade; points: number; fuel: number; level: number; cells: number }
interface RunResult { score: number; level: number; landings: number; perfects: number; newBest: boolean; why: 'hard' | 'ground' }

const IDLE: Controls = { main: false, left: false, right: false };
const sameControls = (a: Controls, b: Controls) => a.main === b.main && a.left === b.left && a.right === b.right;

function newGame(world: LandingWorld) {
  return {
    phase: 'ready' as Phase,
    world,
    scene: world.make() as LandingScene,
    paint: null as Paint | null,
    frames: 0,
    level: 1,
    score: 0,
    landings: 0,
    perfects: 0,
    bestAtStart: 0,
    terrain: makeTerrain(1) as Terrain,
    cells: [] as Cell[],
    cellsTaken: 0,
    lander: startLander(1) as Lander,
    flow: startFlow() as FlowState,
    padClock: 0,
    rideOffset: 0,
    landedSteps: 0,
    fired: IDLE as Fired,
    // The buttons' engines and the keyboard's, kept apart so letting go of a
    // key never cuts an engine a finger is still holding.
    touch: { ...IDLE } as Controls,
    keys: { ...IDLE } as Controls,
    shown: IDLE as Controls,
    particles: [] as Particle[],
    floaters: [] as Floater[],
    shake: 0,
    flash: 0,
    reduceMotion: false,
  };
}
type Game = ReturnType<typeof newGame>;

export function SignalLandingGame({ colors: _colors, rawColors, onExit: _onExit }: { colors: any; rawColors: any; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useReducedMotion();

  const [worldId, setWorldId] = useState<WorldId>(() => landingWorldFor(readText(WORLD_KEY)).id);
  const world = landingWorldFor(worldId);
  // The opening page first; the flight gets the screen once it starts.
  const [started, setStarted] = useState(false);
  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState(0);
  const [level, setLevel] = useState(1);
  const [best, setBest] = useState(() => readNumber(world.bestKey));
  const [landed, setLanded] = useState<Landed | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  // Which engines are burning, for the buttons' pressed look.
  const [held, setHeld] = useState<Controls>(IDLE);

  // Everything the frame loop touches lives in one ref, so a re-render never
  // interrupts a flight. Made once, not on every render.
  const gameRef = useRef<Game | null>(null);
  if (!gameRef.current) gameRef.current = newGame(world);
  const game = gameRef as React.MutableRefObject<Game>;
  game.current.reduceMotion = !!reduceMotion;

  const live = phase === 'playing' || phase === 'landed';
  const { paused, pausedRef, setPaused, toggle: togglePause } = useArcadePause(live);
  // Steps left in the 3, 2, 1 before a run moves (arcade-kit drawCountdown).
  const countdownRef = useRef(0);

  useEffect(() => {
    game.current.paint = readPaint(rawColors);
  }, [rawColors.accent, rawColors.pageBg, rawColors.panelBg]);

  const tones = () => {
    const g = game.current;
    if (!g.paint) g.paint = readPaint(rawColors);
    return g.scene.tones(g.paint);
  };

  const puff = (x: number, y: number, count: number, palette: string[], power: number, opts: Partial<Particle> = {}) => {
    const g = game.current;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.4 + Math.random()) * power;
      const max = 26 + Math.random() * 26;
      g.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: max, max,
        color: palette[i % palette.length],
        size: 1 + Math.random() * 2.2,
        kind: 'dot',
        fall: 0.04,
        angle: 0,
        spin: 0,
        ...opts,
      });
    }
  };

  /** Show which engines burn on the buttons, only when it changes. */
  const showHeld = () => {
    const g = game.current;
    const now: Controls = {
      main: g.touch.main || g.keys.main,
      left: g.touch.left || g.keys.left,
      right: g.touch.right || g.keys.right,
    };
    if (!sameControls(now, g.shown)) {
      g.shown = now;
      setHeld(now);
    }
  };

  const beginLevel = (n: number) => {
    const g = game.current;
    g.level = n;
    g.terrain = makeTerrain(n);
    g.cells = makeCells(n);
    g.cellsTaken = 0;
    g.lander = startLander(n);
    g.flow = startFlow();
    g.padClock = 0;
    g.landedSteps = 0;
    g.fired = IDLE;
    const p = g.paint ?? readPaint(rawColors);
    g.floaters.push({ text: `Level ${n}`, x: FIELD_W / 2, y: FIELD_H * 0.36, life: 80, max: 80, color: p.glow, big: true });
    if (n === SLIDE_FROM) {
      g.floaters.push({ text: 'The pad slides now', x: FIELD_W / 2, y: FIELD_H * 0.36 + 22, life: 110, max: 110, color: p.spark });
    }
    setLevel(n);
  };

  const start = useCallback(() => {
    countdownRef.current = COUNTDOWN_STEPS;
    const g = game.current;
    g.paint = readPaint(rawColors);
    g.score = 0;
    g.landings = 0;
    g.perfects = 0;
    g.bestAtStart = readNumber(g.world.bestKey);
    g.particles = [];
    g.floaters = [];
    g.shake = 0;
    g.flash = 0;
    beginLevel(1);
    g.phase = 'playing';
    setScore(0);
    setLanded(null);
    setResult(null);
    setPhase('playing');
    setStarted(true);
  }, [rawColors]);

  const land = (grade: Grade, pad: PadNow) => {
    const g = game.current;
    const l = g.lander;
    const t = tones();
    const p = g.paint!;
    const points = landingPoints(l.fuel, g.level, grade);
    g.score += points;
    g.landings++;
    if (grade === 'Perfect') g.perfects++;
    g.phase = 'landed';
    g.rideOffset = l.x - pad.x;
    l.dx = 0;
    l.dy = 0;
    // A puff of dust out along the ground from each side of the feet.
    const feet = pad.y;
    for (let i = 0; i < 18; i++) {
      const side = i % 2 ? 1 : -1;
      const max = 24 + Math.random() * 20;
      g.particles.push({
        x: l.x + side * (LANDER_W / 2), y: feet - 1,
        vx: side * (0.6 + Math.random() * 1.4), vy: -0.2 - Math.random() * 0.5,
        life: max, max, color: t.dust[i % t.dust.length], size: 1.2 + Math.random() * 1.8,
        kind: g.scene.exhaust === 'bubbles' && i % 3 === 0 ? 'bubble' : 'dot',
        fall: g.scene.exhaust === 'bubbles' ? -0.01 : 0.02, angle: 0, spin: 0,
      });
    }
    const big = grade === 'Perfect';
    if (big) puff(l.x, l.y - 4, 22, [p.spark, p.glow, t.pad], 2, { fall: 0.01 });
    g.floaters.push({ text: `${grade} ×${MULTIPLIER[grade]}`, x: pad.x + pad.width / 2, y: pad.y - 28, life: 100, max: 100, color: big ? mixHex(p.spark, '#ffffff', 0.3) : t.lander, big });
    g.floaters.push({ text: `+${points}`, x: pad.x + pad.width / 2, y: pad.y - (big ? 56 : 46), life: 90, max: 90, color: p.glow });
    haptic(big ? 25 : 12);
    // The best is kept as it goes, so a run that's left part way still counts.
    if (g.score > readNumber(g.world.bestKey)) {
      writeValue(g.world.bestKey, g.score);
      setBest(g.score);
    }
    setScore(g.score);
    setLanded({ grade, points, fuel: Math.floor(l.fuel), level: g.level, cells: g.cellsTaken });
    setPhase('landed');
  };

  const crash = (why: 'hard' | 'ground') => {
    const g = game.current;
    const l = g.lander;
    const t = tones();
    g.phase = 'over';
    g.fired = IDLE;
    if (!g.reduceMotion) {
      g.shake = 12;
      g.flash = 0.5;
    }
    puff(l.x, l.y, 46, t.crash, 3.2, { fall: g.world.physics.gravity * 2.5 });
    // Bits of the lander, tumbling.
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const v = 1.5 + Math.random() * 2;
      const max = 50 + Math.random() * 30;
      g.particles.push({
        x: l.x, y: l.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max,
        color: i % 2 ? t.lander : t.trim, size: 2 + Math.random() * 2.5, kind: 'shard',
        fall: g.world.physics.gravity * 3, angle: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 0.4,
      });
    }
    // A puff of the ground thrown up where it hit.
    puff(l.x, l.y + LANDER_H / 2, 14, t.dust, 1.6, { fall: 0.03 });
    haptic(45);
    setPhase('over');
    const final = { score: g.score, level: g.level, landings: g.landings, perfects: g.perfects, newBest: g.score > g.bestAtStart, why };
    // Let the burst play out before the card covers it.
    window.setTimeout(() => {
      if (game.current.phase === 'over') setResult(final);
    }, 650);
  };

  /** Flame, bubbles and dust off the engines, for one step. */
  const exhaust = () => {
    const g = game.current;
    const l = g.lander;
    const f = g.fired;
    if (!f.main && !f.left && !f.right) return;
    const t = tones();
    const bubbles = g.scene.exhaust === 'bubbles';
    const sin = Math.sin(l.tilt);
    const cos = Math.cos(l.tilt);
    if (f.main) {
      // The nozzle, turned with the lander.
      const d = LANDER_H / 2 + 1;
      const nx = l.x - sin * d;
      const ny = l.y + cos * d;
      const n = bubbles ? (Math.random() < 0.6 ? 1 : 0) : 2;
      for (let i = 0; i < n; i++) {
        const spread = (Math.random() - 0.5) * 0.9;
        const speed = bubbles ? 1.2 : 1.8 + Math.random() * 1.2;
        const max = bubbles ? 50 + Math.random() * 30 : 12 + Math.random() * 10;
        g.particles.push({
          x: nx, y: ny,
          vx: -sin * speed + spread + l.dx * 0.5, vy: cos * speed + l.dy * 0.5,
          life: max, max, color: t.exhaust[i % t.exhaust.length],
          size: bubbles ? 1.2 + Math.random() * 1.8 : 1 + Math.random() * 1.6,
          kind: bubbles ? 'bubble' : 'dot', fall: bubbles ? -0.045 : -0.01, angle: 0, spin: 0,
        });
      }
      // Close to the ground the burn kicks up dust (or sand).
      const ground = groundYAt(g.terrain.points, nx);
      const height = ground - ny;
      if (height < 46 && height > -2 && Math.random() < 0.8) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const max = 22 + Math.random() * 16;
        g.particles.push({
          x: nx + side * 2, y: ground - 1,
          vx: side * (0.8 + (1 - height / 46) * 1.8), vy: -0.3 - Math.random() * 0.6,
          life: max, max, color: t.dust[Math.floor(Math.random() * t.dust.length)], size: 1 + Math.random() * 1.6,
          kind: 'dot', fall: 0.015, angle: 0, spin: 0,
        });
      }
    }
    for (const [on, dir] of [[f.left, 1], [f.right, -1]] as const) {
      if (!on || Math.random() < 0.4) continue;
      // A side jet blows out of the far side, pushing the lander the other way.
      const ox = l.x + dir * cos * (LANDER_W / 3);
      const oy = l.y + dir * sin * (LANDER_W / 3);
      const max = bubbles ? 34 : 10;
      g.particles.push({
        x: ox, y: oy, vx: dir * cos * 1.4 + l.dx * 0.5, vy: dir * sin * 1.4 + l.dy * 0.5,
        life: max, max, color: t.exhaust[1] ?? t.exhaust[0], size: bubbles ? 1 + Math.random() : 0.8 + Math.random(),
        kind: bubbles ? 'bubble' : 'dot', fall: bubbles ? -0.04 : 0, angle: 0, spin: 0,
      });
    }
  };

  const step = () => {
    const g = game.current;
    const ph = g.world.physics;
    g.frames++;
    stepFlow(g.flow, ph.flow);
    g.scene.step({ frames: g.frames, flowAt: (y) => flowAt(ph.flow, g.flow, y), calm: g.reduceMotion });

    for (const pt of g.particles) {
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vx *= 0.96;
      pt.vy = pt.vy * 0.96 + pt.fall;
      pt.angle += pt.spin;
      pt.life--;
    }
    g.particles = g.particles.filter((pt) => pt.life > 0);
    for (const fl of g.floaters) {
      fl.life--;
      fl.y -= fl.big ? 0.15 : 0.45;
    }
    g.floaters = g.floaters.filter((fl) => fl.life > 0);
    g.shake *= 0.86;
    g.flash *= 0.88;

    if (g.phase === 'landed') {
      // The lander rides the pad (a sliding one carries it), then the next level.
      g.padClock++;
      const pad = padAt(g.terrain.pad, g.padClock);
      g.lander.x = pad.x + g.rideOffset;
      g.lander.y = pad.y - LANDER_H / 2;
      g.lander.tilt *= 0.85;
      g.landedSteps++;
      if (g.landedSteps === LANDED_HOLD_STEPS) {
        beginLevel(g.level + 1);
        g.phase = 'playing';
        setLanded(null);
        setPhase('playing');
      }
      return;
    }
    if (g.phase !== 'playing') return;

    g.padClock++;
    const pad = padAt(g.terrain.pad, g.padClock);
    const l = g.lander;
    const controls: Controls = {
      main: g.touch.main || g.keys.main,
      left: g.touch.left || g.keys.left,
      right: g.touch.right || g.keys.right,
    };
    g.fired = stepLander(l, controls, ph, flowAt(ph.flow, g.flow, l.y));
    exhaust();

    for (const c of g.cells) {
      if (!touchesCell(l, c)) continue;
      c.taken = true;
      g.cellsTaken++;
      l.fuel = refuel(l.fuel);
      g.score += CELL_POINTS;
      const p = g.paint!;
      const t = tones();
      puff(c.x, c.y, 16, [t.cell, p.glow, '#ffffff'], 1.6, { fall: 0 });
      g.floaters.push({ text: `+${CELL_FUEL} fuel`, x: c.x, y: c.y - 14, life: 50, max: 50, color: t.cell });
      haptic(8);
      setScore(g.score);
    }

    const td = checkTouchdown(l, pad, g.terrain.points, ph);
    if (td.kind === 'landed') land(td.grade, pad);
    else if (td.kind === 'crash') crash(td.why);
  };

  const draw = (ctx: CanvasRenderingContext2D) => {
    const g = game.current;
    const p = g.paint ?? readPaint(rawColors);
    g.paint = p;
    const t = g.scene.tones(p);
    const l = g.lander;
    const pad = padAt(g.terrain.pad, g.padClock);

    ctx.save();
    // A soft side-to-side sway at a third of the old size, not a random jolt.
    if (g.shake > 0.3) ctx.translate(Math.sin(performance.now() / 45) * g.shake * 0.35, 0);

    g.scene.drawBackdrop(ctx, p);
    g.scene.drawGround(ctx, p, g.terrain.points);
    g.scene.drawPad(ctx, p, pad, g.terrain.pad.track);

    // Fuel cells: a glowing capsule with a plus, bobbing.
    g.cells.forEach((c, i) => {
      if (c.taken) return;
      const y = c.y + Math.sin(g.frames / 22 + i * 2) * 2;
      const glow = ctx.createRadialGradient(c.x, y, 1, c.x, y, CELL_R * 2.6);
      glow.addColorStop(0, t.cell);
      glow.addColorStop(1, clearOf(t.cell));
      ctx.globalAlpha = 0.4 + 0.15 * Math.sin(g.frames / 10 + i);
      ctx.fillStyle = glow;
      ctx.fillRect(c.x - CELL_R * 3, y - CELL_R * 3, CELL_R * 6, CELL_R * 6);
      ctx.globalAlpha = 1;
      ctx.fillStyle = t.cell;
      // A capsule: two half circles joined (roundRect is missing on older Safari).
      const r = CELL_R * 0.75;
      ctx.beginPath();
      ctx.arc(c.x, y - CELL_R + r, r, Math.PI, 0);
      ctx.arc(c.x, y + CELL_R - r, r, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = t.skyTop;
      ctx.fillRect(c.x - 0.9, y - 3.5, 1.8, 7);
      ctx.fillRect(c.x - 3.5, y - 0.9, 7, 1.8);
    });

    if (g.phase !== 'over') {
      // A shadow on the ground below, darker the closer it gets.
      const ground = groundYAt(g.terrain.points, l.x);
      const height = ground - (l.y + LANDER_H / 2);
      if (height < 120) {
        ctx.globalAlpha = 0.35 * (1 - Math.max(0, height) / 120);
        ctx.fillStyle = t.groundDeep;
        ctx.beginPath();
        ctx.ellipse(l.x, ground + 1, LANDER_W * 0.6, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      g.scene.drawLander(ctx, p, l, g.phase === 'playing' ? g.fired : IDLE);
    }

    for (const pt of g.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      if (pt.kind === 'bubble') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pt.kind === 'shard') {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.size, -pt.size * 0.4, pt.size * 2, pt.size * 0.8);
        ctx.restore();
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    for (const fl of g.floaters) {
      ctx.globalAlpha = Math.min(1, (fl.life / fl.max) * 1.6);
      drawLabel(ctx, fl.text, fl.x, fl.y, p, { size: fl.big ? 24 : 11, ink: fl.color, memo: fl });
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    const flash = Math.max(g.flash, g.scene.flash());
    if (flash > 0.02) {
      // A soft wash in them glow, never past an eighth of full strength.
      ctx.globalAlpha = Math.min(flash, 0.12);
      ctx.fillStyle = p.glow;
      ctx.fillRect(0, 0, FIELD_W, FIELD_H);
      ctx.globalAlpha = 1;
    }

    if (g.phase === 'playing' || g.phase === 'landed') drawGauges(ctx, g, p, gaugeTones(g, p));
  };

  // One loop for the life of the screen: physics on a fixed 60Hz step,
  // drawing on every frame the browser gives. It used to step once per
  // frame, which made gravity twice as strong on a 120Hz screen.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas && fitCanvas(canvas, FIELD_W, FIELD_H);
    if (!canvas || !ctx) return;
    // Sharp at whatever size the column grows to, and again if it changes.
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fitCanvas(canvas, FIELD_W, FIELD_H)) : null;
    ro?.observe(canvas);
    const stop = runFixedLoop({ step: () => { if (countdownRef.current > 0) { countdownRef.current--; return; } step(); }, draw: () => { draw(ctx); drawCountdown(ctx, countdownRef.current, FIELD_W, FIELD_H, game.current.paint ?? readPaint(rawColors)); }, paused: () => pausedRef.current });
    return () => {
      stop();
      ro?.disconnect();
    };
    // The loop reads everything through refs, so it must not restart mid-run.
  }, []);

  // Keyboard flight. The held keys only set switches; the engines fire inside
  // the fixed step like the buttons' do.
  useHeldKeys(live, FLIGHT_KEYS, (keys) => {
    const g = game.current;
    g.keys = {
      main: keys.has('ArrowUp') || keys.has('w') || keys.has('W'),
      left: keys.has('ArrowLeft') || keys.has('a') || keys.has('A'),
      right: keys.has('ArrowRight') || keys.has('d') || keys.has('D'),
    };
    showHeld();
  });
  // A key still down when the run ends shouldn't burn into the next one.
  useEffect(() => {
    if (!live) {
      game.current.keys = { ...IDLE };
      game.current.touch = { ...IDLE };
      showHeld();
    }
  }, [live]);
  // Space or Enter starts or restarts, like the button. From the first screen
  // any flight key starts too, the way a press on the controls does.
  useKeyPress(!live, [' ', 'Enter'], start);
  useKeyPress(phase === 'ready', FLIGHT_KEYS, start);

  // Switching world swaps the scene, the physics and the best; a flight is
  // never changed under you.
  const chooseWorld = (id: WorldId) => {
    if (live || id === worldId) return;
    const next = landingWorldFor(id);
    const g = game.current;
    setWorldId(next.id);
    writeValue(WORLD_KEY, next.id);
    g.world = next;
    g.scene = next.make();
    g.terrain = makeTerrain(1);
    g.lander = startLander(1);
    g.cells = [];
    g.particles = [];
    g.floaters = [];
    g.phase = 'ready';
    setBest(readNumber(next.bestKey));
    setResult(null);
    setLanded(null);
    setScore(0);
    setLevel(1);
    setPhase('ready');
  };

  // A thumb can slide between the three buttons and the engine under it
  // takes over, and it keeps hold however far it wanders until it lifts (theirs,
  // Nov 29 2026: the controls were bound to one spot, and drifting out of it
  // lost the craft). Each finger drives one engine at a time.
  const fingers = useRef(new Map<number, keyof Controls>());
  const engineAt = (clientX: number, row: HTMLElement): keyof Controls => {
    const buttons = Array.from(row.querySelectorAll<HTMLElement>('[data-engine]'));
    let best: keyof Controls = 'main';
    let bestD = Infinity;
    for (const b of buttons) {
      const r = b.getBoundingClientRect();
      const d = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
      if (d < bestD) { bestD = d; best = b.dataset.engine as keyof Controls; }
    }
    return best;
  };
  const setEngines = () => {
    const g = game.current;
    const on = new Set(fingers.current.values());
    g.touch = { ...g.touch, left: on.has('left'), main: on.has('main'), right: on.has('right') };
    showHeld();
  };
  const pressStart = (engine: keyof Controls) => (e: React.PointerEvent<HTMLButtonElement>) => {
    const g = game.current;
    if (pausedRef.current) return;
    if (g.phase === 'ready') start();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    const row = e.currentTarget.parentElement ?? e.currentTarget;
    const id = e.pointerId;
    fingers.current.set(id, engine);
    setEngines();
    followPress(id, (x) => {
      const next = engineAt(x, row);
      if (fingers.current.get(id) !== next) { fingers.current.set(id, next); setEngines(); }
    }, () => { fingers.current.delete(id); setEngines(); });
  };
  const engineButton = (engine: keyof Controls, label: string, icon: React.ReactNode, wide = false) => (
    <button
      type="button"
      aria-label={label}
      data-engine={engine}
      onPointerDown={pressStart(engine)}
      // Keep keyboard focus off the button, or the arrow keys go dead after a click.
      onMouseDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        'min-h-14 rounded-[var(--shape-chip)] border flex justify-center items-center transition-[transform,background] duration-75 touch-none select-none',
        wide ? 'flex-[2]' : 'flex-1',
        held[engine] && 'scale-95',
      )}
      style={held[engine] ? SELECTED : { ...TILE, color: engine === 'main' ? ACCENT_INK : rawColors.textMain }}
    >
      {icon}
    </button>
  );

  const frontColors = {
    panelBg: rawColors.panelBg, panelBorder: rawColors.panelBorder, textMain: rawColors.textMain,
    textMuted: rawColors.textMuted, accent: rawColors.accent, accentText: 'var(--aerie-on-accent)',
  };

  return (
    <div className={cn('relative flex flex-col h-full items-center justify-start p-4 gap-3', !started && '[&>*:not(.game-front)]:invisible')}>
      {/* The opening page lies over the game until a flight starts, so the
          canvas stays set up underneath and Start is instant. */}
      {!started && (
        <div className="game-front absolute inset-0 z-30 flex flex-col">
          <GameFront
            title="Touchdown"
            howTo={world.howTo}
            best={best ? `Best on ${world.name}: ${best}` : null}
            onStart={start}
            colors={frontColors}
          >
            <FrontChoice
              label="World"
              value={worldId}
              onChange={(id) => chooseWorld(id as WorldId)}
              colors={frontColors}
              options={LANDING_WORLDS.map((w) => ({ id: w.id, name: w.name, detail: w.detail }))}
            />
            <p className="text-[11px] leading-relaxed text-center" style={{ color: rawColors.textMuted }}>
              Up or W burns the main engine; left and right, or A and D, fire the side jets. Grab fuel cells on the way down. P pauses.
            </p>
          </GameFront>
        </div>
      )}

      {/* One slim line while flying: score, best, level. */}
      <div className="w-full aerie-game-col aerie-theme-panel border border-[color:var(--aerie-hairline)] rounded-[var(--shape-control)] mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3 pl-4 pr-1.5 py-1 text-sm tabular-nums">
        <span>{score}</span>
        <span className="opacity-60 text-xs text-center">Best {best}</span>
        {/* On a slim house card: the score left, Best centred over the field, the level and the pause button together on the right. */}
        <div className="justify-self-end flex items-center gap-2 whitespace-nowrap">
          <span>Lv {level}</span>
          {/* Always in the line, hidden when not playing, so nothing beside it moves. */}
          <PauseButton paused={paused} onToggle={togglePause} colors={rawColors} className={cn('static w-8 h-8 shrink-0', !(live) && 'invisible pointer-events-none')} />
        </div>
      </div>

      <div
        className="relative w-full aerie-game-col aspect-[340/453] rounded-[var(--shape-control)] overflow-hidden border touch-none select-none"
        style={{ backgroundColor: rawColors.panelBg, borderColor: rawColors.panelBorder }}
      >
        <canvas ref={canvasRef} className="w-full h-full touch-none" />

        {paused && <PausedOverlay onResume={() => setPaused(false)} colors={rawColors} />}

        <AnimatePresence>
          {phase === 'landed' && landed && !paused && (
            <motion.div
              key={`landed-${landed.level}`}
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ type: 'spring', stiffness: 300, damping: 24 }}
              className="absolute inset-x-0 top-14 flex justify-center pointer-events-none"
            >
              {/* The small win card: the grade, what it earned, what's left. */}
              <div className={cn('mx-6 px-5 py-3 rounded-[var(--shape-surface)] text-center', PANEL)} style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}>
                <div className={EYEBROW} style={{ color: ACCENT_INK }}>Landed · Level {landed.level}</div>
                <div className="font-serif text-2xl mt-1" style={{ color: ACCENT_INK }}>{landed.grade}</div>
                <div className="text-sm tabular-nums mt-0.5">+{landed.points} <span className="opacity-60 text-xs">×{MULTIPLIER[landed.grade]}</span></div>
                <div className="text-[11px] opacity-70 mt-1 tabular-nums">
                  {landed.fuel} fuel left{landed.cells > 0 ? ` · ${landed.cells} ${landed.cells === 1 ? 'cell' : 'cells'}` : ''}
                </div>
              </div>
            </motion.div>
          )}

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
              <div className={cn('w-full rounded-[var(--shape-surface)] px-5 py-5 text-center', PANEL)} style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}>
                {result.newBest && (
                  <div className="inline-block text-[10px] uppercase tracking-widest px-2 py-1 rounded-full mb-2" style={SELECTED}>
                    New best on {world.name}
                  </div>
                )}
                <div className={EYEBROW} style={{ color: ACCENT_INK }}>{result.why === 'hard' ? 'Came down too hard' : 'Hit the ground'}</div>
                <div className="text-4xl font-light tabular-nums mt-1">{result.score}</div>
                <div className="grid grid-cols-3 gap-2 mt-4">
                  {[
                    ['Level', result.level],
                    ['Landed', result.landings],
                    ['Perfect', result.perfects],
                  ].map(([name, value]) => (
                    <div key={name} className="rounded-[var(--shape-chip)] border py-2" style={TILE}>
                      <div className="text-lg font-light tabular-nums leading-none">{value}</div>
                      <div className="text-[10px] uppercase tracking-widest opacity-70 mt-1">{name}</div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={start}
                  className="mt-4 min-h-11 px-6 py-3 rounded-[var(--shape-control)] font-medium text-sm inline-flex items-center gap-2 hover:scale-105 transition-transform"
                  style={PRIMARY}
                >
                  <RotateCcw size={16} /> Fly again
                </button>
                <div>
                  <button type="button" onClick={() => setStarted(false)} className="mt-2 text-xs min-h-9 hover:underline" style={{ color: ACCENT_INK }}>
                    Change world
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* The engines: side jets either side of the main burn. */}
      <div className="w-full aerie-game-col flex gap-2">
        {engineButton('left', 'Left jet', <ChevronLeft size={24} />)}
        {engineButton('main', 'Main engine', <ArrowUp size={24} />, true)}
        {engineButton('right', 'Right jet', <ChevronRight size={24} />)}
      </div>
    </div>
  );
}

/**
 * The fuel left and how fast it's falling, as two small bars at the top
 * left. The fall bar marks the Perfect line and the safe line, and turns
 * warning-hot past it.
 */
/** The gauges sit on a painted world that looks the same in Daylight and
 *  Midnight, so they always wear the night tones: in Daylight they came out
 *  near-black over the sea. */
const nightTones = new WeakMap<Paint, { scene: unknown; t: LandingTones }>();
function gaugeTones(g: Game, p: Paint): LandingTones {
  const kept = nightTones.get(p);
  if (kept && kept.scene === g.scene) return kept.t;
  const t = g.scene.tones(p.light ? { ...p, light: false } : p);
  nightTones.set(p, { scene: g.scene, t });
  return t;
}

function drawGauges(ctx: CanvasRenderingContext2D, g: Game, p: Paint, t: LandingTones) {
  const x = 12;
  const w = 88;
  const l = g.lander;
  const track = 'rgba(255, 255, 255, 0.2)';
  const blink = Math.floor(g.frames / 15) % 2 === 0;

  const full = Math.max(fuelFor(g.level), l.fuel);
  const fuel = Math.max(0, l.fuel) / full;
  const low = fuel < 0.25;
  drawLabel(ctx, `Fuel ${Math.floor(Math.max(0, l.fuel))}`, x + w / 2, 21, p, { size: 10, ink: '#ffffff', plain: true });
  ctx.fillStyle = track;
  ctx.fillRect(x, 25, w, 5);
  ctx.fillStyle = low && blink ? t.crash[0] : 'rgba(255, 255, 255, 0.9)';
  ctx.fillRect(x, 25, w * fuel, 5);

  const max = g.world.physics.maxSafe;
  const fall = Math.max(0, l.dy);
  const scale = max * 1.5;
  const over = fall > max;
  drawLabel(ctx, `Fall ${fall.toFixed(1)}`, x + w / 2, 45, p, { size: 10, ink: '#ffffff', plain: true });
  ctx.fillStyle = track;
  ctx.fillRect(x, 49, w, 5);
  ctx.fillStyle = over ? (blink ? t.crash[0] : '#ffffff') : fall <= max * 0.45 ? 'rgba(255, 255, 255, 0.9)' : t.pad;
  ctx.fillRect(x, 49, w * Math.min(1, fall / scale), 5);
  // Ticks at the Perfect line and the safe line, dark so they show on the white bar.
  ctx.fillStyle = 'rgba(8, 10, 24, 0.75)';
  for (const at of [0.45, 1]) ctx.fillRect(x + w * ((max * at) / scale) - 0.5, 47, 1, 9);
}
