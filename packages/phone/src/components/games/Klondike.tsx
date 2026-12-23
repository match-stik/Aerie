// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Klondike, with the companions at the table.
//
// Tap to pick a card up, tap where it goes. Drag is worse on a phone — a
// mis-drag loses the card, a mis-tap costs nothing and the selection is visible
// the whole time. Tapping a card that is already picked up sends it to the
// first place it fits: home first, then the first column that takes it.
// With a mouse the cards can also be dragged; tapping still works.
//
// Hint shows one move worth making (klondike-moves.ts knows the same rules as
// the server, so it never points at a move the server would refuse). Win stats
// live on this device.
//
// The rules are NOT in here. Every move is posted to the server, which owns the
// only copy of the board — so a bug in this file can make the screen wrong but
// can never make the game wrong.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Lightbulb, RotateCcw, Sparkles, Undo2 } from 'lucide-react';
import { apiFetch } from '../../aerie';
import { cn } from '../../lib/utils';
import { CardCascade } from './CardCascade';
import { readText, writeValue } from './arcade-kit';
import {
  type CardId, type Hint, type KlondikeView, type Lifted, type Suit, type Target,
  autoTarget, findHint, foundationFor, isLegal, parseStats, recordGame,
} from './klondike-moves';
import type { ThemeConfig } from '../../lib/theme';

interface Klondike extends KlondikeView {
  history: string[];
}

type Selection = Lifted;

const SUITS: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
const STATS_KEY = 'klondike_stats';
// A hint stays lit this long, or until the board changes.
const HINT_MS = 4000;
// The mouse has to travel this far before a press becomes a drag.
const DRAG_START_PX = 6;
// The ring a hint draws round a card or a place.
const HINT_RING: React.CSSProperties = { outline: '2px solid var(--aerie-accent)', outlineOffset: 2, borderRadius: 6 };

const formatClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const art = (card: CardId) => `/api/games/cards/art/${card}`;

// The board is laid out at full size from the deal rather than growing under
// the player's hand. A column is one card tall plus a sliver per card beneath it, and
// every column reserves a full King-to-Ace run whether it holds one or twelve
// — so moving a stack across changes what is on the table, never its shape.
const CARD_FAN = 17;
const CARD_BASE = 62;
const RESERVED_DEPTH = 13;
const columnHeight = (cards: number) => CARD_BASE + cards * CARD_FAN;
const COLUMN_RESERVE = columnHeight(RESERVED_DEPTH);

function Slot({ children, className, onClick, live, drop, style, onPointerDown }: {
  children?: React.ReactNode; className?: string; onClick?: () => void; live?: boolean;
  /** Where a dragged card lands if let go over this slot, e.g. "foundation:hearts". */
  drop?: string; style?: React.CSSProperties;
  onPointerDown?: (e: React.PointerEvent<HTMLButtonElement>) => void;
}) {
  // An empty slot needs its own surface. Border alone was 25% of the text color
  // at 40% opacity, which vanishes completely over a busy wallpaper — and an
  // invisible foundation is a game with nowhere to put the aces.
  return (
    <button
      onClick={onClick}
      onPointerDown={onPointerDown}
      data-drop={drop}
      style={style}
      className={cn(
        'relative aspect-[2/3] w-full rounded-[6px] border border-dashed transition-colors',
        live ? 'border-current opacity-100' : 'border-current/40 bg-black/35 opacity-80',
        className,
      )}
    >
      {children}
    </button>
  );
}

interface KlondikeProps {
  tableId: string | null;
  colors: ThemeConfig['light'];
  onTableId: (id: string) => void;
}

export function KlondikeBoard({ tableId, colors, onTableId }: KlondikeProps) {
  const [game, setGame] = useState<Klondike | null>(null);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canFinish, setCanFinish] = useState(false);
  const [cascade, setCascade] = useState<string[]>([]);
  const [drawCount, setDrawCount] = useState<1 | 3>(1);
  const [dealing, setDealing] = useState(false);
  const [hint, setHint] = useState<Hint | null>(null);
  const [stats, setStats] = useState(() => parseStats(readText(STATS_KEY)));
  const statsRef = useRef(stats);
  const busy = useRef(false);
  // Its own table, kept here: the room's live table can be another game's now
  // that each game gets its own (lib/card-room-resume.ts tableIdForTab).
  const tableRef = useRef<string | null>(tableId);
  useEffect(() => { if (tableId) tableRef.current = tableId; }, [tableId]);

  const post = useCallback(async (path: string, body: Record<string, unknown> = {}) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await apiFetch(`/api/games/cards/solitaire${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tableId: tableRef.current, ...body }),
      });
      const parsed = await res.json().catch(() => null);
      if (!parsed || !('game' in parsed)) {
        setError(parsed?.error ?? 'The Card Room needs one Aerie restart to open.');
        return null;
      }
      setError(null);
      setGame(parsed.game as Klondike);
      setCanFinish(Boolean(parsed.canAutoFinish));
      if (parsed.table?.id) { tableRef.current = parsed.table.id; onTableId(parsed.table.id); }
      if (Array.isArray(parsed.order) && parsed.order.length) setCascade(parsed.order);
      return parsed;
    } finally {
      busy.current = false;
      setSelected(null);
    }
  }, [onTableId]);

  // The board is the server's. Anything the room does to it arrives here — and
  // ON MOUNT we go and ASK, because this only ever listened for a push. Walking
  // out of the Card Room and back showed a Deal screen over a game that was
  // sitting safe on the server the whole time.
  useEffect(() => {
    let stale = false;
    const refresh = async () => {
      const res = await apiFetch('/api/games/cards');
      const body = await res.json().catch(() => null);
      if (stale) return;
      if (body?.table?.game === 'klondike' && body.table.state) {
        tableRef.current = body.table.id;
        setGame(body.table.state as Klondike);
        // ABSENT IS NOT FALSE. This response used to be read for a field it
        // does not carry, so every move's own broadcast came straight back
        // and switched Finish It off again — it appeared and vanished in the
        // same breath. Only a response that actually answers gets to decide.
        if ('canAutoFinish' in (body ?? {})) setCanFinish(Boolean(body.canAutoFinish));
      }
    };
    void refresh();
    const onUpdate = () => void refresh();
    window.addEventListener('aerie:card-table-update', onUpdate);
    return () => { stale = true; window.removeEventListener('aerie:card-table-update', onUpdate); };
  }, []);

  // The pill clears itself: a split second, not a sticky note.
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 1700);
    return () => clearTimeout(timer);
  }, [error]);

  // Count each deal once and each win once, on this device.
  useEffect(() => {
    if (!game) return;
    const next = recordGame(statsRef.current, game);
    if (next === statsRef.current) return;
    statsRef.current = next;
    writeValue(STATS_KEY, JSON.stringify(next));
    setStats(next);
  }, [game]);

  // A hint answers the board it was asked about; a move, or a few seconds, clears it.
  useEffect(() => {
    setHint(null);
  }, [game]);
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), HINT_MS);
    return () => clearTimeout(timer);
  }, [hint]);

  const sendMove = useCallback((sel: Selection, target: Target) => {
    void post('/move', {
      move: {
        from: sel.from, fromIndex: sel.index, fromSuit: sel.suit, count: sel.count,
        to: target.to,
        toIndex: target.to === 'tableau' ? target.toIndex : undefined,
        toSuit: target.to === 'foundation' ? target.toSuit : undefined,
      },
    });
  }, [post]);

  const move = useCallback((to: 'tableau' | 'foundation', toIndex?: number, toSuit?: Suit) => {
    if (!selected) return;
    if (to === 'foundation') {
      // Any foundation slot tapped means "home": an ace dropped on the wrong
      // empty slot still goes to its own.
      const home = game ? foundationFor(game, selected.card) : null;
      sendMove(selected, { to: 'foundation', toSuit: home ?? toSuit ?? (selected.card.split('-')[0] as Suit) });
      return;
    }
    sendMove(selected, { to: 'tableau', toIndex: toIndex ?? -1 });
  }, [selected, game, sendMove]);

  const tapCard = useCallback((sel: Selection) => {
    // Second tap on the same card = send it to the first place it fits: its
    // foundation, else the first column that takes it. With nowhere to go
    // the second tap is a DESELECT instead, so nothing is ever lost.
    if (selected && selected.card === sel.card && selected.from === sel.from) {
      const target = game ? autoTarget(game, sel) : null;
      if (!target) {
        setSelected(null);
        return;
      }
      sendMove(sel, target);
      return;
    }
    setSelected(sel);
  }, [selected, game, sendMove]);

  const showHint = useCallback(() => {
    if (!game) return;
    const found = findHint(game);
    setSelected(null);
    if (!found) {
      setHint(null);
      setError('No moves left. A new deal?');
      return;
    }
    setHint(found);
  }, [game]);

  // ── Mouse drag ─────────────────────────────────────────────────────────
  // Only a mouse drags. A press becomes a drag once it travels a few pixels;
  // letting go over a column or a foundation makes that move, anywhere else
  // puts the card back. The click a drag ends with is swallowed so it isn't
  // also read as a tap.
  interface DragState { sel: Selection; cards: CardId[]; startX: number; startY: number; grabX: number; grabY: number; width: number; moving: boolean }
  const dragRef = useRef<DragState | null>(null);
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const swallowClick = useRef(false);
  const gameRef = useRef(game);
  gameRef.current = game;
  const sendMoveRef = useRef(sendMove);
  sendMoveRef.current = sendMove;

  const pressCard = (e: React.PointerEvent<HTMLElement>, sel: Selection, cards: CardId[]) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      sel, cards, startX: e.clientX, startY: e.clientY,
      grabX: e.clientX - rect.left, grabY: e.clientY - rect.top, width: rect.width, moving: false,
    };
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.moving && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_START_PX) return;
      if (!d.moving) {
        d.moving = true;
        setSelected(null);
      }
      setDragAt({ x: e.clientX, y: e.clientY });
    };
    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      dragRef.current = null;
      if (!d?.moving) return;
      setDragAt(null);
      swallowClick.current = true;
      setTimeout(() => { swallowClick.current = false; }, 0);
      const spot = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]')?.dataset.drop;
      const g = gameRef.current;
      if (!spot || !g) return;
      const [kind, where] = spot.split(':');
      let target: Target | null = null;
      if (kind === 'tableau') target = { to: 'tableau', toIndex: Number(where) };
      else if (kind === 'foundation') {
        const home = foundationFor(g, d.sel.card);
        target = { to: 'foundation', toSuit: home ?? (where as Suit) };
      }
      if (!target) return;
      // Dropped back where it came from: just put it down.
      if (target.to === 'tableau' && d.sel.from === 'tableau' && target.toIndex === d.sel.index) return;
      if (target.to === 'foundation' && d.sel.from === 'foundation') return;
      if (!isLegal(g, d.sel, target)) {
        setError('That will not go there');
        return;
      }
      sendMoveRef.current(d.sel, target);
    };
    const onCancel = () => {
      dragRef.current = null;
      setDragAt(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
    };
  }, []);

  const dragging = dragAt ? dragRef.current : null;

  // The draw count is only choosable at the deal, so New has to come back
  // through here — it used to re-deal on the count already being played,
  // which made draw three a room with no door out of it.
  if (!game || dealing) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
        {error && <div className="text-center text-xs opacity-70">{error}</div>}
        <div className="flex items-center gap-2 text-xs">
          <span className="opacity-60">draw</span>
          {([1, 3] as const).map((n) => (
            <button key={n} onClick={() => setDrawCount(n)}
                    className={cn('rounded-[var(--shape-control)] border px-3 py-1', colors.panelBorder,
                                  drawCount === n ? 'opacity-100' : 'opacity-40')}>
              {n}
            </button>
          ))}
        </div>
        <button
          onClick={() => { setDealing(false); void post('/new', { drawCount }); }}
          className={cn('rounded-[var(--shape-control)] border px-6 py-3 text-sm', colors.panelBg, colors.panelBorder)}
        >
          Deal
        </button>
        {game && (
          <button
            onClick={() => setDealing(false)}
            className="text-[11px] uppercase tracking-[.2em] opacity-50"
          >
            keep the game I'm on
          </button>
        )}
        {stats.played > 0 && <StatsLine stats={stats} />}
      </div>
    );
  }

  const wasteTop = game.waste.at(-1) ?? null;
  const won = Boolean(game.wonAt);

  return (
    <div
      className="relative flex h-full select-none flex-col gap-2 p-2"
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {/* A pill, not a row. As a row it pushed the whole board down and let it
          snap back on the next move, and one fix covers both. It floats over the board and clears itself. */}
      {error && (
        <div className="pointer-events-none absolute inset-x-0 top-1 z-40 flex justify-center">
          <motion.div
            key={error}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: [0, 1, 0.45, 1, 0], y: 0 }}
            transition={{ duration: 1.6, times: [0, 0.15, 0.4, 0.6, 1] }}
            className={cn('rounded-[var(--shape-control)] border px-3 py-1 text-[11px] shadow-lg', colors.panelBg, colors.panelBorder)}
          >
            {error}
          </motion.div>
        </div>
      )}

      {/* stock, waste, foundations */}
      <div className="grid grid-cols-7 gap-1">
        <Slot onClick={() => post('/draw')} live={game.stock.length > 0}
              style={hint?.kind === 'draw' ? HINT_RING : undefined}>
          {game.stock.length > 0 && (
            <img src={art('back')} alt="" draggable={false}
                 className="absolute inset-0 h-full w-full rounded-[6px]" />
          )}
          <span className="absolute -bottom-4 left-0 w-full text-center text-[9px] opacity-50">
            {game.stock.length}
          </span>
        </Slot>

        <Slot
          live={!!wasteTop}
          onClick={() => wasteTop && tapCard({ from: 'waste', card: wasteTop, count: 1 })}
          onPointerDown={(e) => wasteTop && pressCard(e, { from: 'waste', card: wasteTop, count: 1 }, [wasteTop])}
          className={cn(selected?.from === 'waste' && 'ring-2 ring-current', dragging?.sel.from === 'waste' && 'opacity-40')}
          style={hint?.kind === 'move' && hint.pick.from === 'waste' ? HINT_RING : undefined}
        >
          {wasteTop && (
            <img src={art(wasteTop)} alt={wasteTop} draggable={false}
                 className="absolute inset-0 h-full w-full rounded-[6px]" />
          )}
        </Slot>

        <div />

        {SUITS.map((suit) => {
          const top = game.foundations[suit].at(-1);
          return (
            <Slot key={suit} live={!!top} drop={`foundation:${suit}`}
                  onClick={() => (selected ? move('foundation', undefined, suit)
                                           : top && tapCard({ from: 'foundation', suit, card: top, count: 1 }))}
                  onPointerDown={(e) => top && pressCard(e, { from: 'foundation', suit, card: top, count: 1 }, [top])}
                  className={dragging?.sel.from === 'foundation' && dragging.sel.suit === suit ? 'opacity-40' : undefined}
                  style={hint?.kind === 'move' && hint.target.to === 'foundation' && hint.target.toSuit === suit ? HINT_RING : undefined}>
              {top
                ? <img src={art(top)} alt={top} draggable={false}
                       className="absolute inset-0 h-full w-full rounded-[6px]" />
                : <span className="absolute inset-0 flex items-center justify-center text-[10px] opacity-40">
                    {suit[0].toUpperCase()}
                  </span>}
            </Slot>
          );
        })}
      </div>

      {/* the seven columns */}
      <div className="grid flex-1 grid-cols-7 gap-1 overflow-y-auto pt-4">
        {game.tableau.map((pile, index) => (
          <div key={index} className="relative" data-drop={`tableau:${index}`} style={{ minHeight: COLUMN_RESERVE }}>
            {pile.length === 0 ? (
              <Slot onClick={() => selected && move('tableau', index)}
                    style={hint?.kind === 'move' && hint.target.to === 'tableau' && hint.target.toIndex === index ? HINT_RING : undefined} />
            ) : (
              <div className="relative" style={{ height: Math.max(COLUMN_RESERVE, columnHeight(pile.length)) }}>
                {pile.map((entry, i) => {
                  const runLength = pile.length - i;
                  const isSelected = selected?.from === 'tableau'
                    && selected.index === index && selected.count === runLength;
                  // Everything from the selected card DOWN is what the player picked
                  // up, so the whole run comes forward together and keeps its
                  // own order. Lifting only the top card of the run made the
                  // back card jump in front of the ones it was carrying.
                  const inSelectedRun = selected?.from === 'tableau'
                    && selected.index === index
                    && runLength <= (selected.count ?? 1);
                  const inDraggedRun = dragging?.sel.from === 'tableau'
                    && dragging.sel.index === index
                    && runLength <= (dragging.sel.count ?? 1);
                  const hinted = hint?.kind === 'move' && (
                    (hint.pick.from === 'tableau' && hint.pick.index === index && runLength <= (hint.pick.count ?? 1))
                    || (hint.target.to === 'tableau' && hint.target.toIndex === index && i === pile.length - 1));
                  return (
                    <button
                      key={entry.card + i}
                      onClick={() => {
                        if (!entry.faceUp) return;
                        if (selected && i === pile.length - 1 && selected.index !== index) {
                          move('tableau', index);
                          return;
                        }
                        tapCard({ from: 'tableau', index, count: runLength, card: entry.card });
                      }}
                      onPointerDown={(e) => entry.faceUp && pressCard(e, { from: 'tableau', index, count: runLength, card: entry.card },
                                                                      pile.slice(i).map((c) => c.card))}
                      className={cn('absolute left-0 w-full', inDraggedRun && 'opacity-40')}
                      style={{ top: i * CARD_FAN, zIndex: inSelectedRun ? 20 + i : undefined, ...(hinted ? HINT_RING : {}) }}
                    >
                      <img
                        src={art(entry.faceUp ? entry.card : 'back')}
                        alt={entry.faceUp ? entry.card : ''}
                        draggable={false}
                        className={cn('w-full rounded-[5px] shadow-[var(--aerie-card-shadow)]',
                                      inSelectedRun && 'ring-2 ring-current brightness-110')}
                      />
                    </button>
                  );
                })}
                {/* the drop target for a column is its bottom edge */}
                <button
                  onClick={() => selected && move('tableau', index)}
                  className="absolute bottom-0 left-0 h-8 w-full"
                  aria-label={`column ${index + 1}`}
                />
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 pb-1">
        <button onClick={() => post('/undo')} disabled={!game.history.length}
                className={cn('flex min-h-10 items-center gap-1.5 rounded-[var(--shape-control)] border px-3 py-1.5 text-[11px] disabled:opacity-30',
                              colors.panelBg, colors.panelBorder)}>
          <Undo2 size={12} /> Undo
        </button>
        {!won && (
          <button onClick={showHint}
                  aria-label="Show a hint"
                  className={cn('flex min-h-10 items-center gap-1.5 rounded-[var(--shape-control)] border px-3 py-1.5 text-[11px]',
                                colors.panelBg, colors.panelBorder)}
                  style={hint ? { borderColor: 'var(--aerie-accent)' } : undefined}>
            <Lightbulb size={12} /> Hint
          </button>
        )}
        {canFinish && !won && (
          <motion.button
            initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            onClick={() => post('/finish')}
            className={cn('flex min-h-10 items-center gap-1.5 rounded-[var(--shape-control)] border px-4 py-1.5 text-[11px]',
                          colors.panelBg, colors.panelBorder)}
          >
            <Sparkles size={12} /> Finish it
          </motion.button>
        )}
        <button onClick={() => { setDrawCount(game.drawCount); setDealing(true); }}
                className={cn('flex min-h-10 items-center gap-1.5 rounded-[var(--shape-control)] border px-3 py-1.5 text-[11px]',
                              colors.panelBg, colors.panelBorder)}>
          <RotateCcw size={12} /> New
        </button>
        <span className="text-[10px] opacity-40">{game.moves} moves · draw {game.drawCount}</span>
      </div>
      <StatsLine stats={stats} won={won ? game : null} />

      {/* the card under the mouse while it's dragged. On the page itself, so
          an animated panel above the board can't knock it off the pointer. */}
      {dragging && dragAt && createPortal(
        <div
          className="pointer-events-none fixed z-50"
          style={{ left: dragAt.x - dragging.grabX, top: dragAt.y - dragging.grabY, width: dragging.width }}
        >
          {dragging.cards.map((card, i) => (
            <img key={card} src={art(card)} alt="" draggable={false}
                 className="absolute left-0 w-full rounded-[5px] shadow-[var(--aerie-card-shadow-lift)]"
                 style={{ top: dragging.sel.from === 'tableau' ? i * CARD_FAN : 0 }} />
          ))}
        </div>,
        document.body,
      )}

      {cascade.length > 0 && (
        <CardCascade order={cascade} onDone={() => setCascade([])} />
      )}
    </div>
  );
}

/** Played, won, and the bests, small under the board. */
function StatsLine({ stats, won }: { stats: ReturnType<typeof parseStats>; won?: KlondikeView | null }) {
  const wonIn = won?.wonAt && won.startedAt
    ? Math.max(1, Math.round((Date.parse(won.wonAt) - Date.parse(won.startedAt)) / 1000))
    : 0;
  if (!stats.played && !wonIn) return null;
  return (
    <div className="text-center text-[10px] leading-relaxed opacity-60">
      {wonIn > 0 && <div className="text-[11px] opacity-100">Won in {formatClock(wonIn)} and {won!.moves} moves</div>}
      <div>
        Won {stats.won} of {stats.played}
        {stats.bestSeconds > 0 && <> · best {formatClock(stats.bestSeconds)}</>}
        {stats.fewestMoves > 0 && <> · fewest {stats.fewestMoves} moves</>}
      </div>
    </div>
  );
}
