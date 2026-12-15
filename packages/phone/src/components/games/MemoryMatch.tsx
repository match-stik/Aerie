// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Memory Match: flip two, find the pairs. An opening page picks the board and
// the deck, the best is kept per board, a restart is always one tap away, and
// matches in a row get a little burst. The decks are this game's worlds.
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import {
  Anchor, Antenna, Battery, Bird, Bluetooth, BookOpen, BrainCircuit, Cloud, CloudMoon, Coffee, Compass, Cpu,
  Crown, Database, Disc, Droplets, Feather, Fish, Flame, FlameKindling, Gem, HardDrive, Heart, Key, LifeBuoy,
  Microchip, Monitor, Moon, Music, Orbit, Radio, RotateCcw, Router, Sailboat, Satellite, Server, Shell, Ship,
  Shrimp, Snail, Sparkles, Star, Sun, Telescope, Terminal, Turtle, Usb, Waves, Wifi, Zap,
} from 'lucide-react';
import { cn, haptic } from '../../lib/utils';
import { readNumber, readText, writeValue } from './arcade-kit';
import { FrontChoice, GameFront, type FrontColors } from './GameFront';
import { ACCENT_INK, EYEBROW, PANEL, PRIMARY, SELECTED, TILE } from './game-look';
import { BEST_KEY, DECK_KEY, SIZE_KEY, SIZES, dealBoard, isNewBest, pairsIn, sizeFor, type SizeId } from './memory-logic';

type DeckId = 'system' | 'night' | 'deep';

interface Deck {
  id: DeckId;
  name: string;
  back: LucideIcon;
  faces: LucideIcon[];
}

// Eighteen faces each, enough for the 6 × 6 board.
const DECKS: Deck[] = [
  {
    id: 'system', name: 'System', back: BrainCircuit,
    faces: [Cpu, Wifi, Battery, Bluetooth, Cloud, Zap, Radio, Terminal, HardDrive, Monitor, Router, Server, Database, Disc, Satellite, Usb, Microchip, Antenna],
  },
  {
    id: 'night', name: 'After dark', back: Moon,
    faces: [Moon, Star, Sparkles, Flame, Feather, Bird, Coffee, Heart, Music, BookOpen, Key, Crown, Gem, Compass, Orbit, Telescope, CloudMoon, FlameKindling],
  },
  {
    id: 'deep', name: 'The deep', back: Waves,
    faces: [Fish, Shell, Waves, Anchor, Shrimp, Turtle, Snail, Droplets, Ship, Sailboat, LifeBuoy, Compass, Gem, Star, Moon, Sun, Cloud, Sparkles],
  },
];

function deckFor(id: string | null): Deck {
  return DECKS.find((d) => d.id === id) ?? DECKS[0];
}

interface Cell { face: number; up: boolean; matched: boolean }

interface Colors { panelBorder: string; textMain: string; textMuted: string }

function fmtTime(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function MemoryMatch({ rawColors }: { rawColors: Colors }) {
  const [sizeId, setSizeId] = useState<SizeId>(() => sizeFor(readText(SIZE_KEY)).id);
  const [deckId, setDeckId] = useState<DeckId>(() => deckFor(readText(DECK_KEY)).id);
  const [phase, setPhase] = useState<'front' | 'play' | 'won'>('front');
  const [cells, setCells] = useState<Cell[]>([]);
  const [open, setOpen] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [streak, setStreak] = useState(0);
  const [burst, setBurst] = useState<{ id: number; text: string } | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [newBest, setNewBest] = useState(false);
  const timers = useRef<number[]>([]);

  const size = sizeFor(sizeId);
  const deck = deckFor(deckId);
  const pairs = pairsIn(size);
  const best = readNumber(BEST_KEY(sizeId));
  const matched = cells.filter((c) => c.matched).length / 2;

  const front: FrontColors = {
    panelBg: 'var(--aerie-panel-solid)', panelBorder: rawColors.panelBorder,
    textMain: rawColors.textMain, textMuted: rawColors.textMuted,
    accent: ACCENT_INK, accentText: 'var(--aerie-on-accent)',
  };

  const clearTimers = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };
  useEffect(() => clearTimers, []);

  // The clock only runs between the first flip and the last pair.
  useEffect(() => {
    if (phase !== 'play' || startedAt === null) return;
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [phase, startedAt]);

  const deal = () => {
    clearTimers();
    setCells(dealBoard(deck.faces.length, pairs).map((face) => ({ face, up: false, matched: false })));
    setOpen([]);
    setMoves(0);
    setStreak(0);
    setBurst(null);
    setStartedAt(null);
    setSeconds(0);
    setNewBest(false);
    setPhase('play');
  };

  const start = () => {
    writeValue(SIZE_KEY, sizeId);
    writeValue(DECK_KEY, deckId);
    deal();
  };

  const flip = (i: number) => {
    if (phase !== 'play' || open.length >= 2) return;
    const c = cells[i];
    if (!c || c.up || c.matched) return;
    if (startedAt === null) setStartedAt(Date.now());
    const next = cells.map((x, k) => (k === i ? { ...x, up: true } : x));
    const nowOpen = [...open, i];
    setCells(next);
    setOpen(nowOpen);
    if (nowOpen.length < 2) return;

    const m = moves + 1;
    setMoves(m);
    const [a, b] = nowOpen;
    if (next[a].face === next[b].face) {
      haptic(12);
      const run = streak + 1;
      setStreak(run);
      if (run >= 2) setBurst({ id: Date.now(), text: `${run} in a row` });
      timers.current.push(window.setTimeout(() => {
        setCells((cur) => cur.map((x, k) => (k === a || k === b ? { ...x, matched: true } : x)));
        setOpen([]);
        if (matched + 1 >= pairs) {
          const fresh = isNewBest(m, best);
          if (fresh) writeValue(BEST_KEY(sizeId), m);
          setNewBest(fresh);
          if (startedAt !== null) setSeconds(Math.floor((Date.now() - startedAt) / 1000));
          setPhase('won');
        }
      }, 380));
    } else {
      setStreak(0);
      timers.current.push(window.setTimeout(() => {
        setCells((cur) => cur.map((x, k) => (k === a || k === b ? { ...x, up: false } : x)));
        setOpen([]);
      }, 850));
    }
  };

  if (phase === 'front') {
    return (
      <GameFront
        title="Pairs"
        howTo="Turn two cards at a time and find every pair. Fewer moves is better."
        best={best ? `Best on ${size.name}: ${best} moves` : null}
        onStart={start}
        colors={front}
      >
        <FrontChoice<SizeId> label="Board" options={SIZES.map((s) => ({ id: s.id, name: s.name, detail: `${pairsIn(s)} pairs` }))} value={sizeId} onChange={setSizeId} colors={front} />
        <FrontChoice<DeckId> label="Deck" options={DECKS.map((d) => ({ id: d.id, name: d.name }))} value={deckId} onChange={setDeckId} colors={front} />
      </GameFront>
    );
  }

  const Back = deck.back;
  const wide = size.cols > 4;

  return (
    <div className="flex flex-col h-full items-center p-4 gap-3 overflow-y-auto">
      {/* One slim line: what's been done, the best, and a restart that's always there. */}
      <div
        className={cn('w-full flex items-center gap-3 rounded-[var(--shape-control)] px-4 py-2.5', PANEL, wide ? 'max-w-[420px]' : 'max-w-[340px]')}
        style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}
      >
        <Stat label="Moves" value={moves} />
        <Stat label="Pairs" value={`${matched}/${pairs}`} />
        <Stat label="Best" value={best || '—'} />
        <Stat label="Time" value={fmtTime(seconds)} />
        <button
          type="button"
          onClick={deal}
          aria-label="Deal again"
          title="Deal again"
          className={cn('ml-auto h-10 w-10 shrink-0 rounded-[var(--shape-chip)] flex items-center justify-center transition-transform active:scale-95', PANEL)}
          style={{ borderColor: rawColors.panelBorder, color: ACCENT_INK }}
        >
          <RotateCcw size={16} />
        </button>
      </div>

      <div className={cn('relative w-full', wide ? 'max-w-[420px]' : 'max-w-[340px]')}>
        <div
          className={cn('grid gap-2 rounded-[var(--shape-surface)] p-2.5', PANEL)}
          style={{ gridTemplateColumns: `repeat(${size.cols}, minmax(0, 1fr))`, borderColor: rawColors.panelBorder }}
        >
          {cells.map((c, i) => {
            const Face = deck.faces[c.face];
            const shown = c.up || c.matched;
            return (
              <button
                key={i}
                type="button"
                onClick={() => flip(i)}
                aria-label={shown ? 'Turned card' : 'Hidden card'}
                className={cn('relative aspect-square w-full preserve-3d transition-transform duration-300', shown ? 'rotate-y-180' : 'hover:scale-[1.04] active:scale-95')}
                style={{ perspective: '1000px' }}
              >
                <div className="absolute inset-0 backface-hidden rounded-[var(--shape-chip)] border flex items-center justify-center" style={TILE}>
                  <Back size={wide ? 16 : 20} style={{ color: ACCENT_INK, opacity: 0.35 }} />
                </div>
                <motion.div
                  className={cn('absolute inset-0 backface-hidden rounded-[var(--shape-chip)] border flex items-center justify-center', !c.matched && PANEL)}
                  // The turn lives in the motion style, not the rotate-y-180 class:
                  // motion's own transform (the match pulse) replaces a class
                  // transform, which left every face turned toward the player.
                  style={{ ...(c.matched ? SELECTED : { borderColor: ACCENT_INK, color: ACCENT_INK }), rotateY: 180 }}
                  animate={c.matched ? { scale: [1, 1.08, 1] } : { scale: 1 }}
                  transition={{ duration: 0.35 }}
                >
                  <Face size={wide ? 20 : 28} strokeWidth={1.6} />
                </motion.div>
              </button>
            );
          })}
        </div>

        <AnimatePresence>
          {burst && phase === 'play' && (
            <motion.div
              key={burst.id}
              initial={{ opacity: 0, y: 8, scale: 0.9 }}
              animate={{ opacity: 1, y: -6, scale: 1 }}
              exit={{ opacity: 0, y: -18 }}
              transition={{ duration: 0.35 }}
              onAnimationComplete={() => window.setTimeout(() => setBurst((b) => (b && b.id === burst.id ? null : b)), 500)}
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-3 rounded-full px-3 py-1 text-xs font-semibold shadow-lg"
              style={SELECTED}
            >
              {burst.text}
            </motion.div>
          )}
        </AnimatePresence>

        {phase === 'won' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 flex items-center justify-center p-4 backdrop-blur-sm rounded-[var(--shape-surface)]"
            style={{ backgroundColor: 'color-mix(in srgb, var(--aerie-panel-solid) 45%, transparent)' }}
          >
            <motion.div
              initial={{ scale: 0.92, y: 8 }}
              animate={{ scale: 1, y: 0 }}
              className={cn('w-full max-w-[280px] rounded-[var(--shape-surface)] p-5 text-center flex flex-col gap-3', PANEL)}
              style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}
            >
              <div className={EYEBROW} style={{ color: ACCENT_INK }}>{newBest ? 'New best' : 'All pairs found'}</div>
              <div className="font-serif text-3xl tabular-nums" style={{ color: ACCENT_INK }}>{moves} moves</div>
              <div className="text-xs tabular-nums" style={{ color: rawColors.textMuted }}>
                {fmtTime(seconds)} on {size.name}{!newBest && best ? ` · best ${best}` : ''}
              </div>
              <button type="button" onClick={deal} className="min-h-11 rounded-[var(--shape-control)] font-medium text-sm flex items-center justify-center gap-2 transition-transform active:scale-95" style={PRIMARY}>
                <RotateCcw size={16} /> Play again
              </button>
              <button
                type="button"
                onClick={() => setPhase('front')}
                className={cn('min-h-10 rounded-[var(--shape-control)] text-xs font-medium transition-transform active:scale-95', PANEL)}
                style={{ borderColor: rawColors.panelBorder, color: ACCENT_INK }}
              >
                Change board or deck
              </button>
            </motion.div>
          </motion.div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-[0.16em]" style={{ color: ACCENT_INK }}>{label}</div>
      <div className="text-base font-light leading-tight tabular-nums">{value}</div>
    </div>
  );
}
