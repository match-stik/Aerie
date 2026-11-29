// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Reaction Test. An opening page picks the mode; the pad waits on the drawer
// tiles' fill and lights in the house's selected fill when it's time to tap.
// Five rounds ends on a small chart, an average and a rank; Tricky throws a
// decoy or two first. The old 'wait for green' said green whatever the theme,
// so the pad now just says what to do.
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { RotateCcw, Zap } from 'lucide-react';
import { cn, haptic } from '../../lib/utils';
import { readNumber, readText, writeValue } from './arcade-kit';
import { FrontChoice, GameFront, type FrontColors } from './GameFront';
import { ACCENT_INK, EYEBROW, PANEL, PRIMARY, SELECTED, TILE, wash } from './game-look';
import {
  BEST_KEYS, DECOY_MS, MODES, MODE_KEY, ROUNDS, TOO_FAST_MS, average, decoyCount, isNewBest, modeFor, rankFor, waitMs,
  type ReactionMode,
} from './reaction-logic';

type Phase = 'front' | 'waiting' | 'decoy' | 'ready' | 'early' | 'between' | 'done';

interface Colors { panelBorder: string; textMain: string; textMuted: string }

export function ReactionTest({ rawColors }: { rawColors: Colors }) {
  const [mode, setMode] = useState<ReactionMode>(() => modeFor(readText(MODE_KEY)));
  const [phase, setPhase] = useState<Phase>('front');
  const [times, setTimes] = useState<number[]>([]);
  const [last, setLast] = useState<number | null>(null);
  const [fooled, setFooled] = useState(false);
  const [newBest, setNewBest] = useState(false);
  const [best, setBest] = useState(() => readNumber(BEST_KEYS[modeFor(readText(MODE_KEY))]));
  const timer = useRef<number | null>(null);
  const shownAt = useRef(0);
  const decoysLeft = useRef(0);

  const front: FrontColors = {
    panelBg: 'var(--aerie-panel-solid)', panelBorder: rawColors.panelBorder,
    textMain: rawColors.textMain, textMuted: rawColors.textMuted,
    accent: ACCENT_INK, accentText: 'var(--aerie-on-accent)',
  };

  const stop = () => { if (timer.current !== null) window.clearTimeout(timer.current); timer.current = null; };
  useEffect(() => stop, []);

  const pickMode = (m: ReactionMode) => { setMode(m); setBest(readNumber(BEST_KEYS[m])); };

  // Hold, then flash: a decoy if Tricky still has one to show, else the real one.
  const arm = () => {
    stop();
    setPhase('waiting');
    timer.current = window.setTimeout(() => {
      if (decoysLeft.current > 0) {
        decoysLeft.current -= 1;
        setPhase('decoy');
        timer.current = window.setTimeout(arm, DECOY_MS);
      } else {
        shownAt.current = performance.now();
        haptic(8);
        setPhase('ready');
      }
    }, waitMs());
  };

  const startRound = () => {
    setLast(null);
    setFooled(false);
    decoysLeft.current = mode === 'tricky' ? decoyCount() : 0;
    arm();
  };

  const startRun = () => {
    writeValue(MODE_KEY, mode);
    setTimes([]);
    setNewBest(false);
    startRound();
  };

  const finish = (score: number) => {
    const fresh = isNewBest(score, best);
    if (fresh) { writeValue(BEST_KEYS[mode], score); setBest(score); }
    setNewBest(fresh);
    setPhase('done');
  };

  const press = () => {
    if (phase === 'waiting' || phase === 'decoy') {
      stop();
      setFooled(phase === 'decoy');
      haptic(30);
      setPhase('early');
      return;
    }
    if (phase === 'ready') {
      const ms = Math.round(performance.now() - shownAt.current);
      if (ms < TOO_FAST_MS) { setFooled(false); setPhase('early'); return; }
      haptic(12);
      setLast(ms);
      if (mode !== 'five') { setTimes([ms]); finish(ms); return; }
      const all = [...times, ms];
      setTimes(all);
      if (all.length >= ROUNDS) finish(average(all));
      else setPhase('between');
      return;
    }
    if (phase === 'early' || phase === 'between') startRound();
  };

  if (phase === 'front') {
    return (
      <GameFront
        title="Quick Draw"
        howTo="Hold still while the pad waits. The moment it lights up and says Tap, tap it. Tapping early, or on a decoy in Tricky, means trying again."
        best={best ? `Best ${best} ms` : null}
        onStart={startRun}
        colors={front}
      >
        <FrontChoice label="Mode" options={MODES} value={mode} onChange={pickMode} colors={front} />
      </GameFront>
    );
  }

  const padStyle =
    phase === 'ready' ? SELECTED
    : phase === 'waiting' ? { ...TILE, color: ACCENT_INK }
    : phase === 'decoy' ? { ...wash(30), borderColor: ACCENT_INK, borderStyle: 'dashed' as const, color: ACCENT_INK }
    : { borderColor: rawColors.panelBorder, color: rawColors.textMain };

  const roundLabel = mode === 'five' ? `Round ${Math.min(times.length + (phase === 'between' ? 0 : 1), ROUNDS)} of ${ROUNDS}` : MODES.find((m) => m.id === mode)?.name;

  return (
    <div className="flex flex-col h-full items-center p-4 gap-3 overflow-y-auto">
      <div className={cn('w-full max-w-[340px] flex items-center gap-4 rounded-[var(--shape-control)] px-4 py-2.5', PANEL)} style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}>
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.16em]" style={{ color: ACCENT_INK }}>Mode</div>
          <div className="text-sm leading-tight truncate">{roundLabel}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-[0.16em]" style={{ color: ACCENT_INK }}>Best</div>
          <div className="text-sm leading-tight tabular-nums">{best ? `${best} ms` : '—'}</div>
        </div>
        <button
          type="button"
          onClick={() => { stop(); setPhase('front'); }}
          aria-label="Back to modes"
          title="Back to modes"
          className={cn('ml-auto h-10 w-10 shrink-0 rounded-[var(--shape-chip)] flex items-center justify-center transition-transform active:scale-95', PANEL)}
          style={{ borderColor: rawColors.panelBorder, color: ACCENT_INK }}
        >
          <RotateCcw size={16} />
        </button>
      </div>

      {phase === 'done' ? (
        <Results mode={mode} times={times} best={best} newBest={newBest} colors={rawColors} onAgain={startRun} onModes={() => setPhase('front')} />
      ) : (
        <motion.button
          type="button"
          onPointerDown={(e) => { e.preventDefault(); press(); }}
          onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(); } }}
          animate={phase === 'early' ? { x: [0, -8, 8, -5, 5, 0] } : phase === 'ready' ? { scale: [0.97, 1] } : { x: 0, scale: 1 }}
          transition={{ duration: phase === 'early' ? 0.35 : 0.12 }}
          className={cn('w-full max-w-[340px] aspect-square rounded-[var(--shape-surface)] border-2 flex flex-col items-center justify-center gap-3 select-none touch-none', (phase === 'early' || phase === 'between') && PANEL)}
          style={padStyle}
        >
          {phase === 'waiting' && (<><div className="text-3xl font-semibold tracking-[0.3em]">WAIT</div><div className="text-xs opacity-70">Tap when it lights up</div></>)}
          {phase === 'decoy' && (<><div className="text-3xl font-semibold tracking-[0.3em]">HOLD</div><div className="text-xs opacity-80">Not this one</div></>)}
          {phase === 'ready' && (<><Zap size={44} fill="currentColor" /><div className="text-4xl font-bold tracking-[0.2em]">TAP</div></>)}
          {phase === 'early' && (
            <>
              <div className="font-serif text-2xl" style={{ color: ACCENT_INK }}>{fooled ? 'That was a decoy' : 'Too early'}</div>
              <div className="text-xs" style={{ color: rawColors.textMuted }}>Tap to try this round again</div>
            </>
          )}
          {phase === 'between' && last !== null && (
            <>
              <div className={EYEBROW} style={{ color: ACCENT_INK }}>{`Round ${times.length} of ${ROUNDS}`}</div>
              <div className="text-5xl font-light tabular-nums">{last}<span className="text-lg ml-1 opacity-60">ms</span></div>
              <div className="text-xs" style={{ color: rawColors.textMuted }}>Tap for the next round</div>
            </>
          )}
        </motion.button>
      )}
    </div>
  );
}

function Results({ mode, times, best, newBest, colors, onAgain, onModes }: {
  mode: ReactionMode; times: number[]; best: number; newBest: boolean; colors: Colors; onAgain: () => void; onModes: () => void;
}) {
  const score = mode === 'five' ? average(times) : times[0] ?? 0;
  const top = Math.max(...times, 1);
  const quickest = Math.min(...times);
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn('w-full max-w-[340px] rounded-[var(--shape-surface)] p-5 flex flex-col gap-4 text-center', PANEL)}
      style={{ borderColor: colors.panelBorder, color: colors.textMain }}
    >
      <div className={EYEBROW} style={{ color: ACCENT_INK }}>{newBest ? 'New best' : mode === 'five' ? 'Your average' : 'Your time'}</div>
      <div>
        <div className="font-serif text-5xl tabular-nums" style={{ color: ACCENT_INK }}>{score}<span className="text-xl ml-1">ms</span></div>
        <div className="text-sm mt-1">{rankFor(score)}</div>
        {!newBest && best > 0 && <div className="text-xs mt-1 tabular-nums" style={{ color: colors.textMuted }}>Best {best} ms</div>}
      </div>
      {mode === 'five' && times.length > 1 && (
        <div className="flex items-end justify-center gap-2 h-24" aria-label="Each round's time">
          {times.map((t, i) => (
            <div key={i} className="flex flex-col items-center gap-1 flex-1 max-w-10">
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: `${Math.max(12, (t / top) * 72)}px` }}
                transition={{ delay: i * 0.06 }}
                className="w-full rounded-t-[6px] border"
                style={t === quickest ? SELECTED : TILE}
              />
              <div className="text-[10px] tabular-nums" style={{ color: colors.textMuted }}>{t}</div>
            </div>
          ))}
        </div>
      )}
      <button type="button" onClick={onAgain} className="min-h-11 rounded-[var(--shape-control)] font-medium text-sm flex items-center justify-center gap-2 transition-transform active:scale-95" style={PRIMARY}>
        <RotateCcw size={16} /> Play again
      </button>
      <button type="button" onClick={onModes} className={cn('min-h-10 rounded-[var(--shape-control)] text-xs font-medium transition-transform active:scale-95', PANEL)} style={{ borderColor: colors.panelBorder, color: ACCENT_INK }}>
        Change mode
      </button>
    </motion.div>
  );
}
