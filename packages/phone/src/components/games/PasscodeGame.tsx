// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Passcode: guess the five-letter key in six tries. The word packs are its worlds. A daily key is the same for the day,
// free play draws a fresh one, and a streak and spread are kept.
//
// Marks: a right letter in the right place wears the house's selected fill, a
// right letter in the wrong place a gold fitted to the theme with a corner dot
// (so it reads without colour too), and a letter not in the key goes dim and
// struck through. Letters flip in as a guess is marked; a short guess shakes.
import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Delete, RotateCcw } from 'lucide-react';
import { cn, haptic } from '../../lib/utils';
import { readText, writeValue } from './arcade-kit';
import { isTypingTarget } from './gameKeys';
import { FrontChoice, GameFront, type FrontColors } from './GameFront';
import { ACCENT_INK, EYEBROW, PANEL, PRIMARY, SELECTED, TILE } from './game-look';
import {
  MAX_GUESSES, PACKS, PACK_KEY, STATS_KEY, dailyWord, dayKey, keyStatus, packFor, parseStats, recordGame, scoreGuess,
  type LetterStatus, type PackId, type PasscodeStats,
} from './passcode-logic';

const KEYBOARD = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'DEL'],
];

// In the word but in the wrong place: their theme's glow, as a tinted tile
// with a firm rim, so it reads apart from the solid fill of a right letter
// by its form as well as its colour. The words stay in them text colour on
// the light tint, so they read in every theme.
const PRESENT = {
  background: 'color-mix(in srgb, var(--pal-glow, var(--aerie-accent)) 30%, var(--aerie-panel-solid))',
  borderColor: 'var(--pal-glow, var(--aerie-accent))',
  borderWidth: 2,
  color: 'var(--aerie-text)',
} as const;

type Kind = 'daily' | 'free';

function markStyle(status: LetterStatus | 'unused', border: string) {
  if (status === 'correct') return SELECTED;
  if (status === 'present') return PRESENT;
  if (status === 'absent') return { ...TILE, opacity: 0.38 };
  return { ...TILE, borderColor: border };
}

interface Colors { panelBorder: string; textMain: string; textMuted: string }

export function PasscodeGame({ rawColors }: { colors?: unknown; rawColors: Colors; onExit?: () => void }) {
  const [packId, setPackId] = useState<PackId>(() => packFor(readText(PACK_KEY)).id);
  const [kind, setKind] = useState<Kind>('daily');
  const [stats, setStats] = useState<PasscodeStats>(() => parseStats(readText(STATS_KEY)));
  const [phase, setPhase] = useState<'front' | 'play' | 'over'>('front');
  const [target, setTarget] = useState('');
  const [guesses, setGuesses] = useState<string[]>([]);
  const [current, setCurrent] = useState('');
  const [shake, setShake] = useState(0);
  const [day, setDay] = useState(dayKey());

  const pack = packFor(packId);
  const won = guesses.length > 0 && guesses[guesses.length - 1] === target;
  const dailyDoneToday = stats.dailyDone[packId] === dayKey();

  const front: FrontColors = {
    panelBg: 'var(--aerie-panel-solid)', panelBorder: rawColors.panelBorder,
    textMain: rawColors.textMain, textMuted: rawColors.textMuted,
    accent: ACCENT_INK, accentText: 'var(--aerie-on-accent)',
  };

  const begin = (want: Kind) => {
    const today = dayKey();
    // A daily already finished today can't be replayed; it becomes a free one.
    const k: Kind = want === 'daily' && stats.dailyDone[packId] === today ? 'free' : want;
    writeValue(PACK_KEY, packId);
    setDay(today);
    setKind(k);
    setTarget(k === 'daily' ? dailyWord(pack, today) : pack.words[Math.floor(Math.random() * pack.words.length)]);
    setGuesses([]);
    setCurrent('');
    setPhase('play');
  };

  const finish = (all: string[], didWin: boolean) => {
    const next = recordGame(stats, didWin, all.length, kind === 'daily' ? { pack: packId, day } : undefined);
    setStats(next);
    writeValue(STATS_KEY, JSON.stringify(next));
    haptic(didWin ? 20 : 40);
    window.setTimeout(() => setPhase('over'), 5 * 90 + 350);
  };

  const onKey = useCallback((key: string) => {
    if (phase !== 'play') return;
    if (key === 'ENTER') {
      if (current.length < 5) { setShake((n) => n + 1); haptic(25); return; }
      const all = [...guesses, current];
      setGuesses(all);
      setCurrent('');
      if (current === target) finish(all, true);
      else if (all.length >= MAX_GUESSES) finish(all, false);
      return;
    }
    if (key === 'DEL') { setCurrent((c) => c.slice(0, -1)); return; }
    if (/^[A-Z]$/.test(key) && current.length < 5) { setCurrent((c) => c + key); haptic(4); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, current, guesses, target, stats, kind, day, packId]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // Shortcuts like Ctrl+C aren't letters, and a field elsewhere keeps its typing.
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const k = e.key.toUpperCase();
      if (k === 'ENTER' || k === 'BACKSPACE' || /^[A-Z]$/.test(k)) {
        e.preventDefault();
        onKey(k === 'BACKSPACE' ? 'DEL' : k);
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [onKey]);

  if (phase === 'front') {
    const rate = stats.played ? Math.round((stats.won / stats.played) * 100) : 0;
    return (
      <GameFront
        title="Passcode"
        howTo="Guess the five-letter key in six tries. A filled letter is in the right place, a gold one is in the key somewhere else, and a struck-through one isn't in it."
        best={stats.played ? `Streak ${stats.streak} · best ${stats.bestStreak} · won ${rate}%` : null}
        onStart={() => begin(kind)}
        startLabel={kind === 'daily' && dailyDoneToday ? 'Play a fresh one' : 'Start'}
        colors={front}
      >
        <FrontChoice<PackId> label="Words" options={PACKS.map((p) => ({ id: p.id, name: p.name }))} value={packId} onChange={setPackId} colors={front} />
        <FrontChoice<Kind>
          label="Key"
          options={[{ id: 'daily' as Kind, name: 'Daily', detail: dailyDoneToday ? 'done today' : 'one a day' }, { id: 'free' as Kind, name: 'Free play', detail: 'any time' }]}
          value={kind}
          onChange={setKind}
          colors={front}
        />
      </GameFront>
    );
  }

  return (
    <div className="flex flex-col h-full items-center justify-between p-4 pb-6 gap-3 overflow-y-auto">
      <div className={cn('w-full max-w-[340px] flex items-center gap-4 rounded-[var(--shape-control)] px-4 py-2.5', PANEL)} style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}>
        <div>
          <div className="text-[10px] uppercase tracking-[0.16em]" style={{ color: ACCENT_INK }}>{kind === 'daily' ? 'Daily' : 'Free play'}</div>
          <div className="text-sm leading-tight">{pack.name}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-[0.16em]" style={{ color: ACCENT_INK }}>Tries</div>
          <div className="text-sm leading-tight tabular-nums">{guesses.length} / {MAX_GUESSES}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-[0.16em]" style={{ color: ACCENT_INK }}>Streak</div>
          <div className="text-sm leading-tight tabular-nums">{stats.streak}</div>
        </div>
        <button
          type="button"
          onClick={() => setPhase('front')}
          aria-label="Back to the opening page"
          title="Back to the opening page"
          className={cn('ml-auto h-10 w-10 shrink-0 rounded-[var(--shape-chip)] flex items-center justify-center transition-transform active:scale-95', PANEL)}
          style={{ borderColor: rawColors.panelBorder, color: ACCENT_INK }}
        >
          <RotateCcw size={16} />
        </button>
      </div>

      <div className={cn('relative grid gap-2 w-full max-w-[290px] rounded-[var(--shape-surface)] p-2.5', PANEL)} style={{ borderColor: rawColors.panelBorder }}>
        {Array.from({ length: MAX_GUESSES }, (_, row) => {
          const guess = guesses[row];
          const isCurrent = row === guesses.length && phase === 'play';
          const word = guess ?? (isCurrent ? current.padEnd(5, ' ') : '     ');
          const marks = guess ? scoreGuess(guess, target) : null;
          return (
            <motion.div
              key={isCurrent ? `row-${row}-${shake}` : `row-${row}`}
              className="grid grid-cols-5 gap-2"
              animate={isCurrent && shake ? { x: [0, -7, 7, -4, 4, 0] } : { x: 0 }}
              transition={{ duration: 0.3 }}
            >
              {word.split('').map((letter, col) => {
                const status = marks?.[col] ?? 'unused';
                const typed = isCurrent && letter !== ' ';
                const style = marks ? markStyle(status, rawColors.panelBorder) : { ...TILE, borderColor: typed ? ACCENT_INK : undefined, color: rawColors.textMain };
                return (
                  <motion.div
                    key={`${col}-${marks ? 'marked' : 'open'}`}
                    initial={marks ? { rotateX: 90 } : typed ? { scale: 0.86 } : false}
                    animate={marks ? { rotateX: 0 } : { scale: 1 }}
                    transition={marks ? { delay: col * 0.09, duration: 0.28 } : { duration: 0.1 }}
                    className={cn('relative aspect-square flex items-center justify-center text-2xl font-bold border-2 rounded-[var(--shape-chip)]', status === 'absent' && 'line-through decoration-2')}
                    style={style}
                    aria-label={letter === ' ' ? 'empty' : `${letter}${marks ? `, ${status === 'correct' ? 'right place' : status === 'present' ? 'in the key, wrong place' : 'not in the key'}` : ''}`}
                  >
                    {letter}
                    {status === 'present' && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full" style={{ background: 'currentColor' }} />}
                  </motion.div>
                );
              })}
            </motion.div>
          );
        })}

        {phase === 'over' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 flex items-center justify-center p-3 backdrop-blur-sm rounded-[var(--shape-surface)]"
            style={{ backgroundColor: 'color-mix(in srgb, var(--aerie-panel-solid) 50%, transparent)' }}
          >
            <EndCard won={won} target={target} tries={guesses.length} stats={stats} kind={kind} colors={rawColors} onAgain={() => begin('free')} onFront={() => setPhase('front')} />
          </motion.div>
        )}
      </div>

      <div className="w-full max-w-[380px] flex flex-col gap-1.5">
        {KEYBOARD.map((row, i) => (
          <div key={i} className="flex justify-center gap-1.5">
            {row.map((key) => {
              const status = key.length === 1 ? keyStatus(key, guesses, target) : 'unused';
              const wide = key === 'ENTER' || key === 'DEL';
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onKey(key)}
                  aria-label={key === 'DEL' ? 'Delete' : key === 'ENTER' ? 'Enter guess' : key}
                  className={cn('relative h-12 rounded-[var(--shape-chip)] font-bold text-sm flex items-center justify-center border transition-transform active:scale-95', wide ? 'px-3 text-[11px] min-w-12' : 'flex-1 max-w-[40px]')}
                  style={key === 'ENTER' ? PRIMARY : { ...markStyle(status, rawColors.panelBorder), ...(status === 'unused' ? { color: rawColors.textMain } : {}) }}
                >
                  {key === 'DEL' ? <Delete size={18} /> : key}
                  {status === 'present' && <span className="absolute top-1 right-1 h-1 w-1 rounded-full" style={{ background: 'currentColor' }} />}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function EndCard({ won, target, tries, stats, kind, colors, onAgain, onFront }: {
  won: boolean; target: string; tries: number; stats: PasscodeStats; kind: Kind; colors: Colors; onAgain: () => void; onFront: () => void;
}) {
  const top = Math.max(...stats.spread, 1);
  return (
    <motion.div
      initial={{ scale: 0.92, y: 8 }}
      animate={{ scale: 1, y: 0 }}
      className={cn('w-full rounded-[var(--shape-surface)] p-4 flex flex-col gap-3 text-center', PANEL)}
      style={{ borderColor: colors.panelBorder, color: colors.textMain }}
    >
      <div className={EYEBROW} style={{ color: ACCENT_INK }}>{won ? 'Access granted' : 'Locked out'}</div>
      <div className="font-serif text-3xl tracking-[0.2em]" style={{ color: ACCENT_INK }}>{target}</div>
      <div className="text-xs" style={{ color: colors.textMuted }}>
        {won ? `In ${tries} ${tries === 1 ? 'try' : 'tries'}` : 'That was the key'} · streak {stats.streak}
      </div>
      <div className="flex flex-col gap-1" aria-label="Wins by number of tries">
        {stats.spread.map((n, i) => (
          <div key={i} className="flex items-center gap-2 text-[10px] tabular-nums">
            <span className="w-2" style={{ color: colors.textMuted }}>{i + 1}</span>
            <div
              className="h-4 rounded-[4px] border flex items-center justify-end px-1"
              style={{ ...(won && i === tries - 1 ? SELECTED : TILE), width: `${Math.max(10, (n / top) * 100)}%` }}
            >
              {n}
            </div>
          </div>
        ))}
      </div>
      <button type="button" onClick={onAgain} className="min-h-11 rounded-[var(--shape-control)] font-medium text-sm flex items-center justify-center gap-2 transition-transform active:scale-95" style={PRIMARY}>
        <RotateCcw size={16} /> {kind === 'daily' ? 'Play a free one' : 'New passcode'}
      </button>
      <button type="button" onClick={onFront} className={cn('min-h-10 rounded-[var(--shape-control)] text-xs font-medium transition-transform active:scale-95', PANEL)} style={{ borderColor: colors.panelBorder, color: ACCENT_INK }}>
        Change words
      </button>
    </motion.div>
  );
}
