// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Ping — keep one ball in play off a single paddle.
//
// Each return is a point and the ball speeds up. Lit tiles on the far wall
// are worth a bonus or raise the multiplier for a few returns, so where the
// ball leaves the paddle matters. It's played on a court of them choosing
// (ping-courts.ts), painted from them live palette; the rules live in
// ping-logic.ts, and this file is the canvas and the buttons around it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronsLeftRight, RotateCcw } from 'lucide-react';
import { cn, haptic } from '../../lib/utils';
import { useHeldKeys, useKeyPress } from './gameKeys';
import { type Paint, drawLabel, fitCanvas, readNumber, readPaint, readText, writeValue } from './arcade-kit';
import { runFixedLoop } from './fixed-step';
import { followPress, padFraction } from './arcade-kit';
import { PauseButton, PausedOverlay, useArcadePause } from './ArcadePause';
import { GameFront, FrontChoice } from './GameFront';
import { ACCENT_INK, EYEBROW, PANEL, PRIMARY, SELECTED, unselected, wash } from './game-look';
import {
  BALL_R,
  FIELD_H,
  FIELD_W,
  PADDLE_H,
  PADDLE_NUDGE,
  PADDLE_W,
  PADDLE_Y,
  TILE_H,
  type Ball,
  type Rally,
  type Target,
  clampPaddle,
  newRally,
  paceFor,
  relight,
  scoreReturn,
  scoreTarget,
  serve,
  slotSpan,
  speedFor,
  stepBall,
  targetAt,
  targetLabel,
} from './ping-logic';
import { COURTS, COURT_KEY, type Court, type CourtColors, type CourtId, type Point, courtColors, courtFor, drawTarget, makeCourt } from './ping-courts';

type Phase = 'ready' | 'playing' | 'over';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Floater { text: string; x: number; y: number; life: number; max: number; color: string; big?: boolean; behind?: string }
interface RunResult { score: number; returns: number; tiles: number; topMult: number; newBest: boolean }

/** Steps the ball waits at centre court before the serve, so the eye can find it. */
const SERVE_WAIT = 42;

// The field's column: as wide as the screen's height allows for a 2:3 field
// with the score line and the slide pad, never under a small phone's width.
const COLUMN: React.CSSProperties = { maxWidth: 'max(280px, min(100%, calc((100dvh - 200px) * 0.6667)))' };

function readCourt(): CourtId {
  return courtFor(readText(COURT_KEY)).id;
}

export function PingGame({ colors: _colors, rawColors, onExit: _onExit }: { colors: any; rawColors: any; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();

  const [phase, setPhase] = useState<Phase>('ready');
  // The opening page first; the court gets the screen once Start is tapped.
  const [started, setStarted] = useState(false);
  const [courtId, setCourtId] = useState<CourtId>(readCourt);
  const court = courtFor(courtId);
  const [bests, setBests] = useState<Record<CourtId, number>>(
    () => Object.fromEntries(COURTS.map((c) => [c.id, readNumber(c.bestKey)])) as Record<CourtId, number>,
  );
  const best = bests[courtId];
  const [score, setScore] = useState(0);
  const [pace, setPace] = useState(1);
  const [mult, setMult] = useState(1);
  const [result, setResult] = useState<RunResult | null>(null);

  // Held keys, read inside the fixed step so a held arrow moves the paddle at
  // the same speed on every screen.
  const heldRef = useRef<ReadonlySet<string>>(new Set());

  // Everything the frame loop touches lives in one ref, so a re-render never
  // interrupts a rally.
  const game = useRef({
    phase: 'ready' as Phase,
    ball: { x: FIELD_W / 2, y: FIELD_H / 2, vx: 0, vy: 0 } as Ball,
    paddleX: FIELD_W / 2,
    rally: newRally() as Rally,
    targets: [] as Target[],
    tiles: 0,
    topMult: 1,
    /** The tile hit last, so the next one lights somewhere else. */
    lastSlot: -1,
    serveIn: SERVE_WAIT,
    trail: [] as Point[],
    particles: [] as Particle[],
    floaters: [] as Floater[],
    squash: 0,
    shake: 0,
    flash: 0,
    frames: 0,
    court: makeCourt(courtId) as Court,
    paint: null as Paint | null,
    colors: null as CourtColors | null,
    reduceMotion: false,
  });
  game.current.reduceMotion = !!reduceMotion;

  const { paused, pausedRef, setPaused, toggle: togglePause } = useArcadePause(phase === 'playing');

  // Them palette, read again when the theme changes; the court's colours with it.
  useEffect(() => {
    const g = game.current;
    g.paint = readPaint(rawColors);
    g.colors = courtColors(g.court.id, g.paint);
  }, [rawColors.accent, rawColors.pageBg, rawColors.panelBg]);

  const burst = (x: number, y: number, count: number, palette: string[], power: number) => {
    const g = game.current;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.4 + Math.random()) * power;
      const max = 18 + Math.random() * 18;
      g.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, color: palette[i % palette.length], size: 0.8 + Math.random() * 1.8 });
    }
  };

  const start = useCallback(() => {
    const g = game.current;
    g.paint = readPaint(rawColors);
    g.colors = courtColors(g.court.id, g.paint);
    g.phase = 'playing';
    g.ball = { ...serve(), x: FIELD_W / 2, y: FIELD_H / 2 };
    g.paddleX = FIELD_W / 2;
    g.rally = newRally();
    g.targets = relight([], 0, 1);
    g.tiles = 0;
    g.topMult = 1;
    g.lastSlot = -1;
    g.serveIn = SERVE_WAIT;
    g.trail = [];
    g.particles = [];
    g.floaters = [];
    g.squash = 0;
    g.shake = 0;
    g.flash = 0;
    heldRef.current = new Set();
    setScore(0);
    setPace(1);
    setMult(1);
    setResult(null);
    setPhase('playing');
    setStarted(true);
  }, [rawColors]);

  const finish = useCallback(() => {
    const g = game.current;
    if (g.phase !== 'over') return;
    const key = courtFor(g.court.id).bestKey;
    const final = g.rally.score;
    const newBest = final > readNumber(key);
    if (newBest) {
      writeValue(key, final);
      setBests((b) => ({ ...b, [g.court.id]: final }));
    }
    setResult({ score: final, returns: g.rally.returns, tiles: g.tiles, topMult: g.topMult, newBest });
    setPhase('over');
  }, []);

  const miss = () => {
    const g = game.current;
    g.phase = 'over';
    if (!g.reduceMotion) {
      g.shake = 9;
      g.flash = 0.4;
    }
    burst(g.ball.x, FIELD_H - 4, 26, g.colors!.sparks, 2.6);
    haptic(40);
    // Let the burst play out before the card covers it.
    window.setTimeout(finish, 550);
  };

  const step = () => {
    const g = game.current;
    g.frames++;
    const live = g.phase === 'playing' && g.serveIn <= 0;
    g.court.step(live ? g.ball : null);

    for (const pt of g.particles) {
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vx *= 0.94;
      pt.vy = pt.vy * 0.94 + 0.05;
      pt.life--;
    }
    g.particles = g.particles.filter((pt) => pt.life > 0);
    for (const f of g.floaters) {
      f.life--;
      f.y -= f.big ? 0.2 : 0.45;
    }
    g.floaters = g.floaters.filter((f) => f.life > 0);
    g.squash *= 0.82;
    g.shake *= 0.85;
    g.flash *= 0.88;

    if (g.phase !== 'playing') return;

    // Keyboard steering, one nudge per step.
    const held = heldRef.current;
    let dx = 0;
    if (held.has('ArrowLeft') || held.has('a') || held.has('A')) dx -= PADDLE_NUDGE;
    if (held.has('ArrowRight') || held.has('d') || held.has('D')) dx += PADDLE_NUDGE;
    if (dx) g.paddleX = clampPaddle(g.paddleX + dx);

    if (g.serveIn > 0) {
      g.serveIn--;
      return;
    }

    g.trail.unshift({ x: g.ball.x, y: g.ball.y });
    if (g.trail.length > 18) g.trail.length = 18;

    const c = g.colors!;
    const events = stepBall(g.ball, g.paddleX, speedFor(g.rally.returns + 1));
    for (const e of events) {
      if (e.kind === 'side') {
        burst(e.x, e.y, 5, c.sparks, 1.2);
      } else if (e.kind === 'top') {
        const t = targetAt(g.targets, e.x);
        if (!t) {
          burst(e.x, BALL_R, 5, c.sparks, 1.2);
          continue;
        }
        const label = targetLabel(t.kind, g.rally.mult);
        const scored = scoreTarget(g.rally, t.kind);
        g.rally = scored.rally;
        g.tiles++;
        g.topMult = Math.max(g.topMult, g.rally.mult);
        g.targets = g.targets.filter((x) => x !== t);
        g.lastSlot = t.slot;
        const [a, b] = slotSpan(t.slot);
        const colour = t.kind === 'bonus' ? c.bonus : c.multi;
        burst((a + b) / 2, TILE_H, 18, [colour, ...c.sparks], 2.2);
        g.floaters.push({ text: label, x: (a + b) / 2, y: TILE_H + 30, life: 46, max: 46, color: colour });
        haptic(18);
        setScore(g.rally.score);
        setMult(g.rally.mult);
      } else if (e.kind === 'return') {
        const scored = scoreReturn(g.rally);
        g.rally = scored.rally;
        g.squash = 1;
        burst(e.x, PADDLE_Y, 8, c.sparks, 1.6);
        if (scored.points > 1) g.floaters.push({ text: `+${scored.points}`, x: e.x, y: PADDLE_Y - 14, life: 34, max: 34, color: c.multi });
        if (g.rally.returns % 10 === 0) {
          g.floaters.push({ text: `Rally ${g.rally.returns}`, x: FIELD_W / 2, y: FIELD_H * 0.42, life: 70, max: 70, color: c.ink, big: true });
          burst(FIELD_W / 2, FIELD_H * 0.42, 20, c.sparks, 2.4);
        }
        // A fresh tile lights for the next shot; never where the last one was.
        g.targets = relight(g.targets, g.rally.returns, g.rally.mult, Math.random, g.lastSlot);
        haptic(10);
        setScore(g.rally.score);
        setPace(paceFor(g.rally.returns));
        setMult(g.rally.mult);
      } else if (e.kind === 'miss') {
        return miss();
      }
    }
  };

  const draw = (ctx: CanvasRenderingContext2D) => {
    const g = game.current;
    const p = g.paint ?? readPaint(rawColors);
    g.paint = p;
    const c = g.colors ?? courtColors(g.court.id, p);
    g.colors = c;

    ctx.save();
    // A soft side-to-side sway at a third of the old size, not a random jolt.
    if (g.shake > 0.3) ctx.translate(Math.sin(performance.now() / 45) * g.shake * 0.35, 0);

    g.court.drawBackdrop(ctx, p, c);
    g.court.drawLines(ctx, p, c);

    const pulse = 0.5 + 0.5 * Math.sin(g.frames / 9);
    for (const t of g.targets) drawTarget(ctx, t.slot, t.kind, pulse, c);

    g.court.drawTrail(ctx, g.trail, c);

    // The paddle squashes wide and flat on a return, then springs back.
    const sq = g.squash;
    g.court.drawPaddle(ctx, g.paddleX, PADDLE_W * (1 + 0.22 * sq), PADDLE_H * (1 - 0.35 * sq), c, p);

    if (g.phase !== 'over') {
      if (g.phase === 'playing' && g.serveIn > 0) {
        // A ring closing in on the ball until the serve.
        const t = g.serveIn / SERVE_WAIT;
        ctx.save();
        ctx.strokeStyle = c.ball;
        ctx.globalAlpha = 0.6 * (1 - t) + 0.2;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(g.ball.x, g.ball.y, BALL_R + 4 + 22 * t, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      g.court.drawBall(ctx, g.ball.x, g.ball.y, c, p);
    }

    for (const pt of g.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // What each lit tile is worth, just under it.
    for (const t of g.targets) {
      const [a, b] = slotSpan(t.slot);
      drawLabel(ctx, targetLabel(t.kind, g.rally.mult), (a + b) / 2, TILE_H + 16, p, { size: 11, ink: t.kind === 'bonus' ? c.bonus : c.multi, weight: 700 });
    }

    for (const f of g.floaters) {
      ctx.globalAlpha = Math.min(1, (f.life / f.max) * 1.6);
      drawLabel(ctx, f.text, f.x, f.y, p, { size: f.big ? 26 : 13, ink: f.color, weight: 700, memo: f });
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

    // The slide pad's thumb follows the paddle.
    const thumb = thumbRef.current;
    if (thumb) thumb.style.left = `${(g.paddleX / FIELD_W) * 100}%`;
  };

  // One loop for the life of the screen: the rules on a fixed 60Hz step,
  // drawing on every frame. The canvas is sized again whenever its box
  // changes (the opening page lifting, a rotated phone, a resized window), so
  // it stays sharp.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx = fitCanvas(canvas, FIELD_W, FIELD_H);
    if (!ctx) return;
    let lastW = canvas.clientWidth;
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (canvas.clientWidth === lastW) return;
          lastW = canvas.clientWidth;
          ctx = fitCanvas(canvas, FIELD_W, FIELD_H) ?? ctx;
        })
      : null;
    ro?.observe(canvas);
    const stop = runFixedLoop({ step, draw: () => ctx && draw(ctx), paused: () => pausedRef.current });
    return () => {
      stop();
      ro?.disconnect();
    };
    // The loop reads everything through refs, so it must not restart mid-rally.
  }, []);

  // A finger or a mouse anywhere on the field or the slide pad puts the
  // paddle under it.
  const steerAt = (clientX: number, el: HTMLElement) => {
    const g = game.current;
    if (g.phase !== 'playing' || pausedRef.current) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    g.paddleX = clampPaddle(padFraction(clientX, rect) * FIELD_W);
  };
  const steerTo = (e: React.PointerEvent<HTMLElement>) => steerAt(e.clientX, e.currentTarget);
  const steerHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (game.current.phase !== 'playing') return;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
      const el = e.currentTarget;
      steerTo(e);
      followPress(e.pointerId, (x) => steerAt(x, el));
    },
    onPointerMove: steerTo,
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    },
  };

  // Arrows or A/D steer; Enter or Space starts a rally from the end card.
  useHeldKeys(phase === 'playing', ['ArrowLeft', 'ArrowRight', 'a', 'd', 'A', 'D'], (held) => {
    heldRef.current = held;
  });
  useKeyPress(phase !== 'playing', [' ', 'Enter'], start);

  const chooseCourt = (id: CourtId) => {
    if (phase === 'playing' || id === courtId) return;
    setCourtId(id);
    writeValue(COURT_KEY, id);
    const g = game.current;
    g.court = makeCourt(id);
    if (g.paint) g.colors = courtColors(id, g.paint);
  };

  const frontColors = {
    panelBg: rawColors.panelBg, panelBorder: rawColors.panelBorder, textMain: rawColors.textMain,
    textMuted: rawColors.textMuted, accent: rawColors.accent, accentText: 'var(--aerie-on-accent)',
  };

  return (
    <div className={cn('relative flex flex-col h-full items-center justify-start p-4 gap-3', !started && '[&>*:not(.game-front)]:invisible')}>
      {/* The opening page lies over the game until a rally starts, so the
          canvas stays set up underneath and Start is instant. */}
      {!started && (
        <div className="game-front absolute inset-0 z-30 flex flex-col">
          <GameFront
            title="Rally"
            howTo="Keep the ball in play off your paddle. Every return is a point and the ball speeds up. Aim for the lit tiles on the far wall: + is bonus points, × raises your multiplier for a few returns."
            best={best ? `Best on ${court.name}: ${best}` : null}
            onStart={start}
            colors={frontColors}
          >
            <FrontChoice
              label="Court"
              value={courtId}
              onChange={(id) => chooseCourt(id as CourtId)}
              colors={frontColors}
              options={COURTS.map((c) => ({ id: c.id, name: c.name, detail: bests[c.id] ? `Best ${bests[c.id]}` : undefined }))}
            />
            <p className="text-[11px] -mt-2 leading-relaxed" style={{ color: rawColors.textMuted }}>{court.blurb}</p>
          </GameFront>
        </div>
      )}

      {/* One slim line while playing: score, best, the rally's pace. */}
      <div className="w-full aerie-game-col aerie-theme-panel border border-[color:var(--aerie-hairline)] rounded-[var(--shape-control)] mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3 pl-4 pr-1.5 py-1 text-sm tabular-nums" style={COLUMN}>
        <span>{score}</span>
        <span className="opacity-60 text-xs text-center">Best {best}</span>
        {/* On a slim house card: the score left, Best centred over the field, the level and the pause button together on the right. */}
        <div className="justify-self-end flex items-center gap-2 whitespace-nowrap">
          <span className="whitespace-nowrap">
            {pace.toFixed(1)}× pace
            {mult > 1 && <span className="text-xs ml-1.5 font-semibold" style={{ color: ACCENT_INK }}>×{mult}</span>}
          </span>
          {/* Always in the line, hidden when not playing, so nothing beside it moves. */}
          <PauseButton paused={paused} onToggle={togglePause} colors={rawColors} className={cn('static w-8 h-8 shrink-0', !(phase === 'playing') && 'invisible pointer-events-none')} />
        </div>
      </div>

      <div
        className={cn('relative w-full aerie-game-col aspect-[340/510] rounded-[var(--shape-control)] overflow-hidden touch-none select-none', PANEL)}
        style={{ ...COLUMN, borderColor: rawColors.panelBorder }}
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
              className="absolute inset-0 z-20 flex items-center justify-center p-6"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className={cn('w-full rounded-[var(--shape-surface)] px-5 py-5 text-center', PANEL)} style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}>
                {result.newBest && (
                  <div className={cn(EYEBROW, 'inline-block px-2.5 py-1 rounded-full mb-2')} style={SELECTED}>
                    New best
                  </div>
                )}
                <div className={EYEBROW} style={{ color: ACCENT_INK }}>{court.name}</div>
                <div className="text-4xl font-light tabular-nums mt-1">{result.score}</div>
                <div className="text-xs mt-2" style={{ color: rawColors.textMuted }}>
                  {result.returns} {result.returns === 1 ? 'return' : 'returns'} · {result.tiles} {result.tiles === 1 ? 'tile' : 'tiles'} hit
                  {result.topMult > 1 && <> · top ×{result.topMult}</>}
                </div>
                <div className="text-[11px] mt-1 tabular-nums opacity-80">Best {best}</div>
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
                  Change court
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* The slide pad: drag anywhere along it and the paddle follows. */}
      <div
        className="relative w-full aerie-game-col h-14 shrink-0 rounded-[var(--shape-control)] border flex items-center justify-center touch-none select-none cursor-ew-resize overflow-hidden"
        style={{ ...COLUMN, ...wash(12), borderColor: 'var(--aerie-hairline, var(--aerie-border))' }}
        aria-label="Slide to move the paddle"
        {...steerHandlers}
      >
        <div className={cn(EYEBROW, 'relative z-10 flex items-center gap-2 pointer-events-none')} style={{ color: ACCENT_INK }}>
          <ChevronsLeftRight size={14} /> Slide to move
        </div>
        <div
          ref={thumbRef}
          className="absolute top-1.5 bottom-1.5 w-16 -translate-x-1/2 rounded-[var(--shape-chip)] pointer-events-none opacity-30"
          style={{ left: '50%', ...SELECTED }}
        />
      </div>
    </div>
  );
}
