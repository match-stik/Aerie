// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// System Sweeper — minesweeper in the arcade.
//
// Three sizes, a clock and a best time for each. Tap to open, tap an open
// number whose flags are all down to open everything else around it
// (chording), long-press or switch to Flag to plant a flag; right-click flags
// on a desktop. The rules are in sweeper-logic.ts.
//
// The flag that "sometimes didn't show": flags were capped at the mine count,
// so once ten were down (right or wrong) the next tap in Flag mode did
// nothing at all. Flags now go down freely and the counter can go below zero,
// as in every other sweeper, which is the hint that one of them is wrong. The
// old code also flipped the flag on the cell object the last render still
// held; the rules now always hand back a fresh board.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { RotateCcw, Flag, FlagOff, Bomb, ChevronLeft } from 'lucide-react';
import { GameFront, FrontChoice } from './GameFront';
import { ACCENT_INK, PANEL, PRIMARY } from './game-look';
import { cn, haptic } from '../../lib/utils';
import { contrastRatio, readNumber, readPaint, readText, writeValue } from './arcade-kit';
import { inkOn } from '../../lib/bubble-look';
import { hexPaint } from './breach-tones';
import {
  type Board, type LevelId, LEVELS, chord, emptyBoard, flagCount, formatTime, isCleared, layMines,
  levelOf, themedNumberInks, reveal, revealMines, toggleFlag,
} from './sweeper-logic';

const KEYS = {
  level: 'system_sweeper_level',
  // Medium and Hard changed size Nov 28 2026, so their old bests (for other
  // boards) are not compared against the new ones.
  best: (id: LevelId) => (id === 'easy' ? 'system_sweeper_best_easy' : `system_sweeper_best_${id}_v2`),
};

// How long a finger rests on a cell before it plants a flag instead.
const LONG_PRESS_MS = 420;
// A finger that wanders this far is scrolling, not pressing.
const PRESS_SLOP_PX = 10;

type Phase = 'ready' | 'playing' | 'won' | 'lost';

export function SystemSweeper({ colors: _colors, rawColors, onExit: _onExit }: { colors: any, rawColors: any, onExit: () => void }) {
  const [levelId, setLevelId] = useState<LevelId>(() => levelOf(readText(KEYS.level) ?? 'easy').id);
  const level = levelOf(levelId);
  const [board, setBoard] = useState<Board>(() => emptyBoard(level.rows, level.cols));
  const [phase, setPhase] = useState<Phase>('ready');
  const [flagMode, setFlagMode] = useState(false);
  // The opening page comes first; the board gets the screen once Start is tapped.
  const [started, setStarted] = useState(false);
  const [hit, setHit] = useState<[number, number] | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [best, setBest] = useState(() => readNumber(KEYS.best(levelId)));
  const [newBest, setNewBest] = useState(false);
  const startedAt = useRef(0);

  const accent: string = rawColors.accent;
  // Them theme's colours for the numbers, the hit and a wrong flag (theirs, Nov
  // 29 2026: the classic red, green and navy looked meh on the themes).
  const paint = useMemo(() => hexPaint(readPaint(rawColors)), [rawColors.pageBg, rawColors.panelBg, rawColors.accent]);
  const inks = useMemo(
    () => themedNumberInks([paint.primary, paint.secondary, paint.glow, paint.spark], paint.text, paint.surface, paint.light),
    [paint],
  );
  const hitFill = paint.primary;
  const hitInk = contrastRatio('#ffffff', hitFill) >= contrastRatio('#14141c', hitFill) ? '#ffffff' : '#14141c';
  const wrongInk = inkOn('', paint.spark, paint.light ? 'light' : 'dark', [paint.surface]);

  const newBoard = (id: LevelId = levelId) => {
    const l = levelOf(id);
    setBoard(emptyBoard(l.rows, l.cols));
    setPhase('ready');
    setHit(null);
    setElapsed(0);
    setNewBest(false);
    setBest(readNumber(KEYS.best(id)));
  };

  const chooseLevel = (id: LevelId) => {
    if (id === levelId) return;
    setLevelId(id);
    writeValue(KEYS.level, id);
    newBoard(id);
  };

  // The clock runs from the first tap to the end, a few times a second so
  // the seconds turn over on time.
  useEffect(() => {
    if (phase !== 'playing') return;
    const tick = () => setElapsed((Date.now() - startedAt.current) / 1000);
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  const finish = (next: Board, mine: [number, number] | null) => {
    if (mine) {
      setBoard(revealMines(next));
      setHit(mine);
      setPhase('lost');
      setElapsed((Date.now() - startedAt.current) / 1000);
      haptic(40);
      return;
    }
    if (isCleared(next)) {
      // A cleared board flags its own mines, so the counter reads zero.
      setBoard(next.map((row) => row.map((cell) => (cell.isMine ? { ...cell, isFlagged: true } : cell))));
      const seconds = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
      setElapsed(seconds);
      setPhase('won');
      const old = readNumber(KEYS.best(levelId));
      if (!old || seconds < old) {
        writeValue(KEYS.best(levelId), seconds);
        setBest(seconds);
        setNewBest(true);
      }
      return;
    }
    setBoard(next);
  };

  const open = (r: number, c: number) => {
    if (phase === 'won' || phase === 'lost') return;
    const cell = board[r][c];
    if (cell.isRevealed) {
      settle(chord(board, r, c));
      return;
    }
    if (cell.isFlagged) return;
    let source = board;
    if (phase === 'ready') {
      source = layMines(board, r, c, level.mines);
      startedAt.current = Date.now();
      setPhase('playing');
    }
    settle(reveal(source, r, c));
  };

  // A move that changed nothing (a chord with the wrong number of flags)
  // leaves the board as it was.
  const settle = (result: { board: Board; hit: [number, number] | null }) => {
    if (result.board === board && !result.hit) return;
    finish(result.board, result.hit);
  };

  const flag = (r: number, c: number) => {
    if (phase === 'won' || phase === 'lost') return;
    const cell = board[r][c];
    if (cell.isRevealed) {
      // A flag tap on an open number is still the natural "clear around it".
      settle(chord(board, r, c));
      return;
    }
    // From the latest board: a long press lands a beat after the render it began in.
    setBoard((b) => toggleFlag(b, r, c));
    haptic(12);
  };

  // ── Touch: long-press to flag ───────────────────────────────────────────
  // A finger that rests plants a flag and the tap that follows is swallowed.
  // A mouse keeps right-click; a long press of the mouse is still a click.
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const swallowClick = useRef(false);
  const lastPointer = useRef<string>('mouse');

  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancelPress, []);

  const cellHandlers = (r: number, c: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      lastPointer.current = e.pointerType;
      swallowClick.current = false;
      cancelPress();
      if (e.pointerType === 'mouse') return;
      const timer = window.setTimeout(() => {
        press.current = null;
        swallowClick.current = true;
        flag(r, c);
      }, LONG_PRESS_MS);
      press.current = { timer, x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      const p = press.current;
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > PRESS_SLOP_PX) cancelPress();
    },
    onPointerUp: cancelPress,
    onPointerCancel: cancelPress,
    onPointerLeave: cancelPress,
    onClick: () => {
      if (swallowClick.current) {
        swallowClick.current = false;
        return;
      }
      if (flagMode) flag(r, c);
      else open(r, c);
    },
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
      // Always keep the browser's menu away from the board. A touch's own
      // long-press is handled above, so only a mouse flags from here.
      e.preventDefault();
      if (lastPointer.current === 'mouse') flag(r, c);
    },
  });

  const minesLeft = level.mines - flagCount(board);
  const ended = phase === 'won' || phase === 'lost';
  const wide = level.cols > 9;

  const status = phase === 'won' ? 'Cleared' : phase === 'lost' ? 'Breach' : phase === 'playing' ? 'Active' : 'Ready';

  const statCard = 'rounded-[var(--shape-control)] border px-4 py-3 backdrop-blur-md';

  const frontColors = {
    panelBg: rawColors.panelBg, panelBorder: rawColors.panelBorder, textMain: rawColors.textMain,
    textMuted: rawColors.textMuted, accent, accentText: rawColors.accentText,
  };

  if (!started) {
    return (
      <div className="flex flex-col h-full">
        <GameFront
          title="Sweeper"
          howTo="Open every safe square. A number says how many mines touch it. Flag the ones you're sure of."
          best={best ? `Best on ${level.name}: ${formatTime(best)}` : null}
          onStart={() => { newBoard(); setStarted(true); }}
          colors={frontColors}
        >
          <FrontChoice
            label="Size"
            value={levelId}
            onChange={(id) => chooseLevel(id as LevelId)}
            colors={frontColors}
            options={LEVELS.map((l) => ({ id: l.id, name: l.name, detail: `${l.cols}×${l.rows} · ${l.mines}` }))}
          />
        </GameFront>
      </div>
    );
  }

  const modeToggle = (
    <div className="flex rounded-[var(--shape-chip)] border overflow-hidden" style={{ borderColor: rawColors.panelBorder }} role="radiogroup" aria-label="Tap mode">
      {([false, true] as const).map((isFlag) => {
        const on = flagMode === isFlag;
        const Icon = isFlag ? Flag : Bomb;
        return (
          <button
            key={String(isFlag)}
            role="radio"
            aria-checked={on}
            aria-label={isFlag ? 'Flag' : 'Reveal'}
            onClick={() => setFlagMode(isFlag)}
            className="min-h-9 px-3 flex items-center gap-1 text-[11px] font-medium transition-colors"
            style={on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : { color: rawColors.textMain, opacity: 0.6 }}
          >
            <Icon size={13} /> {isFlag ? 'Flag' : 'Reveal'}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col h-full items-center p-3 gap-2">
      {/* One slim line while playing: back to the sizes, the clock, mines left, and the tap mode. */}
      <div className={cn('w-full flex items-center gap-2 pr-11', wide ? 'max-w-[440px]' : 'max-w-[360px]')}>
        <button
          type="button"
          onClick={() => { setStarted(false); newBoard(); }}
          className="min-h-9 pl-1.5 pr-2.5 rounded-[var(--shape-chip)] border flex items-center text-[11px] font-medium"
          style={{ borderColor: rawColors.panelBorder, color: rawColors.textMain }}
          aria-label="Back to sizes"
        >
          <ChevronLeft size={14} /> {level.name}
        </button>
        <div className="flex-1 flex items-center justify-center gap-3 text-sm tabular-nums" aria-label={`${status}, ${formatTime(elapsed)}, ${minesLeft} mines left`}>
          <span>{formatTime(elapsed)}</span>
          <span className="flex items-center gap-1 opacity-80"><Flag size={13} /> {minesLeft}</span>
        </div>
        {modeToggle}
      </div>

      <div className="w-full flex-1 min-h-0 overflow-y-auto flex justify-center">
        <div
          className={cn('grid w-full h-fit rounded-[var(--shape-control)] border backdrop-blur-md select-none [-webkit-touch-callout:none]',
                        wide ? 'max-w-[440px] gap-[2px] p-1.5' : 'max-w-[360px] gap-1 p-2')}
          style={{ gridTemplateColumns: `repeat(${level.cols}, minmax(0, 1fr))`, backgroundColor: rawColors.panelBg, borderColor: rawColors.panelBorder }}
          aria-label={`Minefield, ${level.cols} by ${level.rows}`}
        >
          {board.map((row, r) => row.map((cell, c) => {
            const isHit = !!hit && hit[0] === r && hit[1] === c;
            const wrongFlag = phase === 'lost' && cell.isFlagged && !cell.isMine;
            const shownMine = cell.isRevealed && cell.isMine;
            const number = cell.isRevealed && !cell.isMine && cell.neighborMines > 0 ? cell.neighborMines : 0;
            return (
              <button
                key={`${r}-${c}`}
                {...cellHandlers(r, c)}
                aria-label={cell.isRevealed
                  ? (cell.isMine ? 'mine' : number ? `${number}` : 'clear')
                  : cell.isFlagged ? 'flagged' : 'hidden'}
                className={cn(
                  'w-full aspect-square flex items-center justify-center font-bold transition-colors touch-manipulation',
                  wide ? 'rounded-[3px] text-[11px]' : 'rounded-sm text-sm',
                  !cell.isRevealed && 'border hover:brightness-110',
                )}
                style={{
                  backgroundColor: isHit
                    ? hitFill
                    : !cell.isRevealed
                      ? `color-mix(in srgb, ${accent} 16%, transparent)`
                      : `color-mix(in srgb, ${rawColors.textMain} 4%, transparent)`,
                  borderColor: !cell.isRevealed ? `color-mix(in srgb, ${accent} 34%, transparent)` : undefined,
                  color: number ? inks[number - 1] : isHit ? hitInk : rawColors.textMain,
                }}
              >
                {shownMine ? (
                  <Bomb size={wide ? 12 : 16} style={{ opacity: isHit ? 1 : 0.85 }} />
                ) : wrongFlag ? (
                  <FlagOff size={wide ? 11 : 14} style={{ color: wrongInk }} />
                ) : cell.isFlagged ? (
                  <Flag size={wide ? 11 : 14} fill="currentColor" style={{ color: accent }} />
                ) : number ? (
                  number
                ) : ''}
              </button>
            );
          }))}
        </div>
      </div>

      <div className="min-h-12 flex flex-col items-center gap-1 shrink-0">
        {phase === 'won' && (
          <div className="text-xs opacity-75">
            {newBest ? `New best for ${level.name}: ${formatTime(elapsed)}` : `Cleared in ${formatTime(elapsed)}`}
          </div>
        )}
        {(ended || phase === 'playing') && (
          <motion.button
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            onClick={() => newBoard()}
            // The house's main button when the board is over, a house chip
            // while it's still in play.
            className={cn('min-h-11 px-6 py-3 rounded-[var(--shape-control)] font-medium text-sm flex items-center gap-2 hover:scale-105 transition-transform', !ended && PANEL)}
            style={ended ? PRIMARY : { borderColor: rawColors.panelBorder, color: ACCENT_INK }}
          >
            <RotateCcw size={16} /> {ended ? 'Restart Scan' : 'New board'}
          </motion.button>
        )}
        {ended && (
          <button type="button" onClick={() => { setStarted(false); newBoard(); }} className="text-xs opacity-70 underline-offset-2 hover:underline min-h-9">
            Change size
          </button>
        )}
      </div>
    </div>
  );
}
