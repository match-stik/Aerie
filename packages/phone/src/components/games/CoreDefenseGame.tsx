// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Core Defense — keep the fire through the night.
//
// Birch's fire burns in a ring of stones in the middle of a clearing, and
// things come out of the dark at it: little shades, moths, shadow pools that
// spread as they come, and wisps dressed as embers that break into shades
// near the fire. Hold the pad, or the field itself, and drag to throw embers.
// Every hour of the night is a wave, Dusk to 4 AM and on toward dawn. Hits
// in quick succession chain for more, and every hit feeds the flare, which
// clears everything near the fire when it's full.
//
// The rules are in hearth-logic.ts and the clearing is drawn by
// hearth-scene.ts; this file runs the night and the controls around it.
// The same night can be played at the data core it began as (core-scene.ts);
// the places and their words are in core-places.ts.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { RotateCcw, Crosshair, Flame, Hexagon } from 'lucide-react';
import { GameFront, FrontChoice } from './GameFront';
import { cn, haptic } from '../../lib/utils';
import { useHeldKeys, useKeyPress } from './gameKeys';
import { type Paint, drawLabel, fitCanvas, mixHex, readNumber, readPaint, readText, writeValue } from './arcade-kit';
import {
  CHAIN_WINDOW,
  CX,
  CY,
  EMBER_EVERY,
  EMBER_SPEED,
  FIELD_H,
  FIELD_W,
  FIRE_R,
  FLARE_RADIUS,
  type Kind,
  POINTS,
  STEP_MS,
  WISP_SPLIT_AT,
  chainMultiplier,
  chargeFlare,
  emberHits,
  lightRadius,
  offField,
  pickKind,
  reachesFire,
  spawnPoint,
  waveBonus,
  waveFor,
  steerToFire,
} from './hearth-logic';
import type { Creature } from './hearth-scene';
import { type Place, type PlaceId, PLACES, PLACE_KEY, placeFor } from './core-places';
import { runFixedLoop } from './fixed-step';
import { COUNTDOWN_STEPS, drawCountdown } from './arcade-kit';
import { followPress } from './arcade-kit';
import { PauseButton, PausedOverlay, useArcadePause } from './ArcadePause';

type Phase = 'ready' | 'playing' | 'between' | 'over';

interface Foe extends Creature { dx: number; dy: number; base: number; age: number; split: boolean }
interface Ember { x: number; y: number; px: number; py: number; dx: number; dy: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Floater { text: string; x: number; y: number; life: number; max: number; color: string; big?: boolean; behind?: string }
interface RunResult { score: number; hour: string; kills: number; bestChain: number; newBest: boolean }

export function CoreDefenseGame({ colors, rawColors, onExit: _onExit }: { colors: any; rawColors: any; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useReducedMotion();

  const [placeId, setPlaceId] = useState<PlaceId>(() => placeFor(readText(PLACE_KEY)).id);
  const place = placeFor(placeId);
  // The opening page first; the night gets the screen once it starts.
  const [started, setStarted] = useState(false);
  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState(0);
  const [wave, setWave] = useState(1);
  const [chain, setChain] = useState(0);
  const [flare, setFlare] = useState(0);
  const [best, setBest] = useState(() => readNumber(place.bestKey));
  const [result, setResult] = useState<RunResult | null>(null);

  const game = useRef({
    phase: 'ready' as Phase,
    place,
    scene: place.make(),
    paint: null as Paint | null,
    frames: 0,
    wave: 1,
    toSpawn: 0,
    spawnTimer: 0,
    betweenTimer: 0,
    foes: [] as Foe[],
    embers: [] as Ember[],
    particles: [] as Particle[],
    floaters: [] as Floater[],
    aim: -Math.PI / 2,
    padFiring: false,
    keyFiring: false,
    lastEmber: 0,
    score: 0,
    kills: 0,
    chain: 0,
    bestChain: 0,
    lastKill: -999,
    flare: 0,
    flareRing: null as null | { r: number },
    light: 160,
    shake: 0,
    flash: 0,
    reduceMotion: false,
  });
  game.current.reduceMotion = !!reduceMotion;
  // Keys held right now. Aim and fire read them inside the fixed step, so a
  // held arrow sweeps at the same speed on every screen.
  const heldRef = useRef<ReadonlySet<string>>(new Set());
  const { paused, pausedRef, setPaused, toggle: togglePause } = useArcadePause(phase === 'playing' || phase === 'between');
  // Steps left in the 3, 2, 1 before a run moves (arcade-kit drawCountdown).
  const countdownRef = useRef(0);

  useEffect(() => {
    game.current.paint = readPaint(rawColors);
  }, [rawColors.accent, rawColors.pageBg, rawColors.panelBg]);

  const burst = (x: number, y: number, count: number, palette: string[], power: number) => {
    const g = game.current;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random()) * power;
      const max = 22 + Math.random() * 24;
      g.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, color: palette[i % palette.length], size: 0.8 + Math.random() * 1.8 });
    }
  };

  const spawnFoe = (kind: Kind, at?: { x: number; y: number }, angle?: number) => {
    const g = game.current;
    const spec = waveFor(g.wave);
    const from = at ?? spawnPoint(Math.random() * Math.PI * 2);
    const base = angle ?? Math.atan2(CY - from.y, CX - from.x);
    let speed = spec.speed * (0.85 + Math.random() * 0.3);
    let r = 8 + Math.random() * 4;
    if (kind === 'creep') { r = 7; speed *= 0.5; }
    if (kind === 'moth') r = 9;
    if (kind === 'wisp') r = 6;
    g.foes.push({
      kind, x: from.x, y: from.y, r,
      dx: Math.cos(base) * speed, dy: Math.sin(base) * speed,
      base, heading: base, phase: Math.random() * 6, age: 0, split: false,
    });
  };

  const startWave = (n: number) => {
    const g = game.current;
    g.wave = n;
    g.toSpawn = waveFor(n).count;
    g.spawnTimer = 40;
    g.phase = 'playing';
    const p = g.paint!;
    g.floaters.push({ text: g.place.hour(n), x: CX, y: CY - 70, life: 90, max: 90, color: mixHex(p.spark, '#ffffff', 0.3), big: true });
    setWave(n);
    setPhase('playing');
  };

  const start = useCallback(() => {
    countdownRef.current = COUNTDOWN_STEPS;
    const g = game.current;
    g.paint = readPaint(rawColors);
    Object.assign(g, {
      frames: 0, foes: [], embers: [], particles: [], floaters: [],
      aim: -Math.PI / 2, lastEmber: 0, score: 0, kills: 0, chain: 0, bestChain: 0,
      lastKill: -999, flare: 0, flareRing: null, light: 160, shake: 0, flash: 0,
    });
    setScore(0);
    setChain(0);
    setFlare(0);
    setResult(null);
    startWave(1);
  }, [rawColors]);

  const finish = useCallback(() => {
    const g = game.current;
    if (g.phase !== 'over') return;
    const old = readNumber(g.place.bestKey);
    const newBest = g.score > old;
    if (newBest) {
      writeValue(g.place.bestKey, g.score);
      setBest(g.score);
    }
    setResult({ score: g.score, hour: g.place.hour(g.wave), kills: g.kills, bestChain: g.bestChain, newBest });
    setPhase('over');
  }, []);

  const crash = () => {
    const g = game.current;
    if (g.phase === 'over') return;
    g.phase = 'over';
    g.padFiring = false;
    if (!g.reduceMotion) {
      g.shake = 12;
      g.flash = 0.5;
    }
    const p = g.paint!;
    const t = g.scene.tones(p);
    burst(CX, CY - 6, 50, [t.outer, t.mid, t.ember, p.text], 3);
    haptic(50);
    window.setTimeout(finish, 750);
  };

  const kill = (foe: Foe, byFlare = false) => {
    const g = game.current;
    const p = g.paint!;
    g.chain = g.frames - g.lastKill <= CHAIN_WINDOW ? g.chain + 1 : 1;
    g.lastKill = g.frames;
    g.bestChain = Math.max(g.bestChain, g.chain);
    const points = POINTS[foe.kind] * chainMultiplier(g.chain);
    g.score += points;
    g.kills++;
    if (!byFlare) g.flare = chargeFlare(g.flare);
    const tones = g.scene.tones(p);
    const colours = foe.kind === 'wisp' ? [tones.ember, p.spark] : [tones.outer, p.spark, p.glow];
    burst(foe.x, foe.y, foe.kind === 'creep' ? 16 : 10, colours, 1.8);
    g.floaters.push({ text: g.chain >= 5 ? `+${points} ×${chainMultiplier(g.chain)}` : `+${points}`, x: foe.x, y: foe.y - 10, life: 36, max: 36, color: mixHex(p.spark, '#ffffff', 0.4) });
    setScore(g.score);
    setChain(g.chain);
    setFlare(g.flare);
  };

  const splitWisp = (foe: Foe) => {
    const g = game.current;
    foe.split = true;
    const p = g.paint!;
    burst(foe.x, foe.y, 12, [p.spark, p.glow], 1.6);
    spawnFoe('shade', { x: foe.x, y: foe.y }, foe.base - 0.5);
    spawnFoe('shade', { x: foe.x, y: foe.y }, foe.base + 0.5);
  };

  const throwFlare = useCallback(() => {
    const g = game.current;
    if (g.flare < 1 || (g.phase !== 'playing' && g.phase !== 'between')) return;
    g.flare = 0;
    g.flareRing = { r: FIRE_R };
    if (!g.reduceMotion) g.shake = 6;
    haptic(30);
    setFlare(0);
  }, []);

  const step = () => {
    const g = game.current;
    g.frames++;
    g.scene.step(g.frames);

    for (const pt of g.particles) {
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vx *= 0.95;
      pt.vy *= 0.95;
      pt.life--;
    }
    g.particles = g.particles.filter((pt) => pt.life > 0);
    for (const f of g.floaters) {
      f.life--;
      f.y -= f.big ? 0.12 : 0.45;
    }
    g.floaters = g.floaters.filter((f) => f.life > 0);
    g.shake *= 0.86;
    g.flash *= 0.88;

    if (g.phase === 'ready' || g.phase === 'over') return;

    // Keyboard: arrows or A/D sweep the aim, space holds fire.
    const held = heldRef.current;
    const turn = 0.055;
    if (held.has('ArrowLeft') || held.has('a') || held.has('A')) g.aim -= turn;
    if (held.has('ArrowRight') || held.has('d') || held.has('D')) g.aim += turn;
    g.keyFiring = held.has(' ');

    // Embers.
    if ((g.padFiring || g.keyFiring) && g.frames - g.lastEmber >= EMBER_EVERY) {
      g.lastEmber = g.frames;
      const sx = CX + Math.cos(g.aim) * (FIRE_R + 4);
      const sy = CY + Math.sin(g.aim) * (FIRE_R + 4);
      g.embers.push({ x: sx, y: sy, px: sx, py: sy, dx: Math.cos(g.aim) * EMBER_SPEED, dy: Math.sin(g.aim) * EMBER_SPEED });
    }
    for (const e of g.embers) {
      e.px = e.x;
      e.py = e.y;
      e.x += e.dx;
      e.y += e.dy;
    }
    g.embers = g.embers.filter((e) => !offField(e.x, e.y, 10));

    // The flare's ring sweeps out from the fire.
    if (g.flareRing) {
      g.flareRing.r += 6;
      for (const foe of [...g.foes]) {
        if (Math.hypot(foe.x - CX, foe.y - CY) < g.flareRing.r + foe.r) {
          kill(foe, true);
          g.foes.splice(g.foes.indexOf(foe), 1);
        }
      }
      if (g.flareRing.r > FLARE_RADIUS) g.flareRing = null;
    }

    if (g.chain > 0 && g.frames - g.lastKill > CHAIN_WINDOW) {
      g.chain = 0;
      setChain(0);
    }

    if (g.phase === 'between') {
      if (--g.betweenTimer <= 0) startWave(g.wave + 1);
      return;
    }

    // Arrivals.
    const spec = waveFor(g.wave);
    if (g.toSpawn > 0 && --g.spawnTimer <= 0) {
      spawnFoe(pickKind(spec, Math.random()));
      g.toSpawn--;
      g.spawnTimer = spec.every;
    }

    let nearest = Infinity;
    for (const foe of [...g.foes]) {
      foe.age++;
      if (foe.kind === 'moth') {
        // Fluttering across its line of approach.
        const wiggle = Math.sin(foe.age / 8 + foe.phase) * 1.6;
        foe.x += foe.dx + Math.cos(foe.base + Math.PI / 2) * wiggle;
        foe.y += foe.dy + Math.sin(foe.base + Math.PI / 2) * wiggle;
      } else {
        if (foe.kind === 'creep') foe.r = Math.min(22, foe.r + 0.035);
        // Always bending back toward the fire, so nothing can miss it and
        // wander off the field with the wave still waiting on it.
        const v = steerToFire(foe.x, foe.y, foe.dx, foe.dy);
        foe.dx = v.dx;
        foe.dy = v.dy;
        foe.x += foe.dx;
        foe.y += foe.dy;
      }
      foe.heading = Math.atan2(CY - foe.y, CX - foe.x);
      const dist = Math.hypot(foe.x - CX, foe.y - CY);

      if (foe.kind === 'wisp' && !foe.split && dist < WISP_SPLIT_AT) {
        splitWisp(foe);
        g.foes.splice(g.foes.indexOf(foe), 1);
        continue;
      }
      if (reachesFire(foe.x, foe.y, foe.r)) {
        crash();
        return;
      }
      const hit = g.embers.findIndex((e) => emberHits(e.x, e.y, foe.x, foe.y, foe.r));
      if (hit >= 0) {
        g.embers.splice(hit, 1);
        if (foe.kind === 'wisp' && !foe.split) {
          kill(foe);
          splitWisp(foe);
        } else {
          kill(foe);
        }
        g.foes.splice(g.foes.indexOf(foe), 1);
        continue;
      }
      nearest = Math.min(nearest, dist);
    }
    g.light += (lightRadius(nearest) - g.light) * 0.06;

    if (g.toSpawn === 0 && g.foes.length === 0) {
      const bonus = waveBonus(g.wave);
      g.score += bonus;
      setScore(g.score);
      const p = g.paint!;
      g.floaters.push({ text: `${g.place.held(g.wave)}  +${bonus}`, x: CX, y: CY + 70, life: 100, max: 100, color: mixHex(p.glow, '#ffffff', 0.3) });
      const t = g.scene.tones(p);
      burst(CX, CY - 10, 24, [t.outer, t.mid, t.ember], 2.4);
      haptic(15);
      g.phase = 'between';
      g.betweenTimer = 110;
      setPhase('between');
    }
  };

  const draw = (ctx: CanvasRenderingContext2D) => {
    const g = game.current;
    const p = g.paint ?? readPaint(rawColors);
    g.paint = p;
    ctx.save();
    // A soft side-to-side sway at a third of the old size, not a random jolt.
    if (g.shake > 0.3) ctx.translate(Math.sin(performance.now() / 45) * g.shake * 0.35, 0);

    g.scene.drawGround(ctx, p, g.light, g.frames);
    g.scene.drawDark(ctx, p, g.light);

    // Where the next ember will go.
    if (g.phase === 'playing' || g.phase === 'between') {
      ctx.strokeStyle = mixHex(p.spark, '#ffffff', 0.3);
      ctx.globalAlpha = g.padFiring || g.keyFiring ? 0.5 : 0.25;
      ctx.setLineDash([2, 6]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(CX + Math.cos(g.aim) * (FIRE_R + 12), CY + Math.sin(g.aim) * (FIRE_R + 12));
      ctx.lineTo(CX + Math.cos(g.aim) * (FIRE_R + 80), CY + Math.sin(g.aim) * (FIRE_R + 80));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // Embers, with a short streak behind each.
    const tones = g.scene.tones(p);
    const emberCore = tones.ember;
    ctx.lineCap = 'round';
    for (const e of g.embers) {
      ctx.strokeStyle = tones.outer;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(e.x - e.dx * 1.6, e.y - e.dy * 1.6);
      ctx.lineTo(e.x, e.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = emberCore;
      ctx.shadowColor = tones.outer;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    for (const foe of g.foes) g.scene.drawCreature(ctx, foe, p, g.frames);
    g.scene.drawFire(ctx, p, g.frames, g.phase === 'over', g.aim);

    if (g.flareRing) {
      const t = g.flareRing.r / FLARE_RADIUS;
      ctx.strokeStyle = emberCore;
      ctx.shadowColor = tones.outer;
      ctx.shadowBlur = 16;
      ctx.globalAlpha = 1 - t * 0.8;
      ctx.lineWidth = 4 * (1 - t) + 1;
      ctx.beginPath();
      ctx.arc(CX, CY, g.flareRing.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }

    for (const pt of g.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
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
  };

  // One loop for the life of the screen: physics on a fixed step, drawing on
  // every frame the browser gives us. It reads everything through refs.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas && fitCanvas(canvas, FIELD_W, FIELD_H);
    if (!ctx) return;
    // A paused night stands still, the clearing's own flicker included.
    return runFixedLoop({ step: () => { if (countdownRef.current > 0) { countdownRef.current--; return; } step(); }, draw: () => { draw(ctx); drawCountdown(ctx, countdownRef.current, FIELD_W, FIELD_H, game.current.paint ?? readPaint(rawColors), 0.8); }, paused: () => pausedRef.current, stepMs: STEP_MS });
  }, []);

  // Keyboard: arrows or A/D sweep the aim, space holds fire, F throws the
  // flare. Touch and keys keep separate firing switches, so one never turns
  // the other off.
  const live = phase === 'playing' || phase === 'between';
  useHeldKeys(live, ['ArrowLeft', 'ArrowRight', 'a', 'd', 'A', 'D', ' '], (held) => {
    heldRef.current = held;
  });
  useKeyPress(live && !paused, ['f', 'F'], throwFlare);
  useKeyPress(phase === 'ready' || phase === 'over', [' ', 'Enter'], start);

  const aimAt = (clientX: number, clientY: number, rect: DOMRect, fromCentreOf: 'pad' | 'field') => {
    const g = game.current;
    if (fromCentreOf === 'pad') {
      g.aim = Math.atan2(clientY - (rect.top + rect.height / 2), clientX - (rect.left + rect.width / 2));
    } else {
      const fx = ((clientX - rect.left) / rect.width) * FIELD_W;
      const fy = ((clientY - rect.top) / rect.height) * FIELD_H;
      g.aim = Math.atan2(fy - CY, fx - CX);
    }
  };

  const holdHandlers = (where: 'pad' | 'field') => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      const g = game.current;
      if (g.phase === 'over' || pausedRef.current) return;
      if (g.phase === 'ready') start();
      g.padFiring = true;
      const el = e.currentTarget;
      aimAt(e.clientX, e.clientY, el.getBoundingClientRect(), where);
      try { el.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
      // Keep aiming wherever the finger goes, and stop only when it lifts.
      followPress(e.pointerId, (x, y) => { if (game.current.padFiring) aimAt(x, y, el.getBoundingClientRect(), where); }, () => { game.current.padFiring = false; });
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (game.current.padFiring) aimAt(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), where);
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      game.current.padFiring = false;
      e.currentTarget.releasePointerCapture(e.pointerId);
    },
    onPointerCancel: () => {
      game.current.padFiring = false;
    },
  });

  // Switching place swaps the scene and its best; the night itself waits on
  // the ready or end card, so a run is never changed under you.
  const choosePlace = (id: PlaceId) => {
    if (live || id === placeId) return;
    const next = placeFor(id);
    const g = game.current;
    setPlaceId(next.id);
    writeValue(PLACE_KEY, next.id);
    g.place = next;
    g.scene = next.make();
    g.light = 160;
    setBest(readNumber(next.bestKey));
    setResult(null);
    g.phase = 'ready';
    setPhase('ready');
  };

  useEffect(() => { if (live) setStarted(true); }, [live]);

  const accent = rawColors.accent;
  const flareReady = flare >= 1 && live && !paused;

  const frontColors = {
    panelBg: rawColors.panelBg, panelBorder: rawColors.panelBorder, textMain: rawColors.textMain,
    textMuted: rawColors.textMuted, accent, accentText: 'var(--aerie-on-accent)',
  };

  return (
    <div className={cn('relative flex flex-col h-full items-center justify-start p-4 gap-3', !started && '[&>*:not(.game-front)]:invisible')}>
      {/* The opening page lies over the game until a run starts, so the
          canvas stays set up underneath and Start is instant. */}
      {!started && (
        <div className="game-front absolute inset-0 z-30 flex flex-col">
          <GameFront
            title="Hold the Center"
            howTo={place.howTo}
            best={best ? `Best at ${place.name}: ${best}` : null}
            onStart={start}
            colors={frontColors}
          >
            <FrontChoice
              label="Place"
              value={placeId}
              onChange={(id) => choosePlace(id as PlaceId)}
              colors={frontColors}
              options={PLACES.map((pl: Place) => ({ id: pl.id, name: pl.name }))}
            />
          </GameFront>
        </div>
      )}

      {/* One slim line while playing: score, best, the hour. */}
      <div className="w-full aerie-game-col aerie-theme-panel border border-[color:var(--aerie-hairline)] rounded-[var(--shape-control)] mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3 pl-4 pr-1.5 py-1 text-sm tabular-nums">
        <span>{score}</span>
        <span className="opacity-60 text-xs text-center">Best {best}</span>
        {/* On a slim house card: the score left, Best centred over the field, the level and the pause button together on the right. */}
        <div className="justify-self-end flex items-center gap-2 whitespace-nowrap">
          <span className="whitespace-nowrap">
            {phase === 'ready' ? '—' : place.hour(wave)}
            {chain >= 5 && <span className="text-xs ml-1.5" style={{ color: accent }}>×{chainMultiplier(chain)}</span>}
          </span>
          {/* Always in the line, hidden when not playing, so nothing beside it moves. */}
          <PauseButton paused={paused} onToggle={togglePause} colors={rawColors} className={cn('static w-8 h-8 shrink-0', !(live) && 'invisible pointer-events-none')} />
        </div>
      </div>

      <div
        className="relative w-full aerie-game-col aspect-[340/453] rounded-[var(--shape-control)] overflow-hidden border touch-none select-none"
        style={{ backgroundColor: rawColors.panelBg, borderColor: rawColors.panelBorder }}
        {...holdHandlers('field')}
      >
        <canvas ref={canvasRef} className="w-full h-full" />

        {paused && <PausedOverlay onResume={() => setPaused(false)} colors={rawColors} />}

        <AnimatePresence>
          {phase === 'ready' && (
            <motion.div key="ready" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-x-0 bottom-8 flex justify-center pointer-events-none">
              {/* On a soft card, like Signal Glide's, so it reads over the
                  grass by day too. */}
              <div
                className="text-center mx-6 px-5 py-3 rounded-[var(--shape-surface)] border backdrop-blur-md"
                style={{ backgroundColor: rawColors.panelBg, borderColor: rawColors.panelBorder }}
              >
                <div className="text-xl font-light mb-1">{place.title}</div>
                <div className="text-xs opacity-75">{place.howTo}</div>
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
              <div className="w-full rounded-[var(--shape-surface)] border px-5 py-5 text-center backdrop-blur-xl" style={{ backgroundColor: rawColors.panelBg, borderColor: rawColors.panelBorder }}>
                {result.newBest && (
                  <div className="inline-block text-[10px] uppercase tracking-widest px-2 py-1 rounded-full mb-2" style={{ backgroundColor: accent, color: 'var(--aerie-on-accent)' }}>
                    New best
                  </div>
                )}
                <div className="text-4xl font-light tabular-nums">{result.score}</div>
                <div className="text-xs opacity-75 mt-2">
                  {place.lost(result.hour)} · {result.kills} turned back · best chain {result.bestChain}
                </div>
                <button
                  onClick={start}
                  className="mt-4 px-6 py-3 rounded-[var(--shape-control)] font-medium text-sm inline-flex items-center gap-2 hover:scale-105 transition-transform"
                  style={{ backgroundColor: accent, color: 'var(--aerie-on-accent)' }}
                >
                  <RotateCcw size={16} /> {place.again}
                </button>
                <div>
                  <button type="button" onClick={() => setStarted(false)} className="mt-2 text-xs opacity-70 min-h-9 hover:underline">
                    Change place
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="w-full aerie-game-col flex items-center justify-center gap-6">
        <div
          className="w-28 h-28 rounded-full border-2 flex items-center justify-center touch-none relative cursor-pointer"
          style={{ backgroundColor: rawColors.panelBg, borderColor: rawColors.panelBorder }}
          aria-label={`Aim and throw ${place.shot}`}
          {...holdHandlers('pad')}
        >
          <div className="w-11 h-11 rounded-full flex items-center justify-center pointer-events-none" style={{ backgroundColor: `color-mix(in srgb, ${accent} 14%, transparent)`, color: accent }}>
            <Crosshair size={22} />
          </div>
        </div>
        <button
          onClick={throwFlare}
          disabled={!flareReady}
          aria-label={flareReady ? `Use the ${place.special.name.toLowerCase()}` : `The ${place.special.name.toLowerCase()} is charging`}
          className={cn('relative w-16 h-16 rounded-full border-2 flex flex-col items-center justify-center text-[10px] uppercase tracking-widest transition-transform', flareReady && 'hover:scale-105 active:scale-95')}
          style={{
            borderColor: flareReady ? accent : rawColors.panelBorder,
            background: `conic-gradient(color-mix(in srgb, ${accent} ${flareReady ? 45 : 28}%, transparent) ${Math.round(flare * 360)}deg, ${rawColors.panelBg} 0deg)`,
            boxShadow: flareReady ? `0 0 18px color-mix(in srgb, ${accent} 60%, transparent)` : undefined,
            color: flareReady ? undefined : rawColors.textMuted,
          }}
        >
          {place.special.icon === 'pulse' ? <Hexagon size={18} /> : <Flame size={18} />}
          <span className="mt-0.5">{place.special.name}</span>
        </button>
      </div>

    </div>
  );
}
