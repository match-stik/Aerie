// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// What the Solitaire screen needs to know about moves before it asks.
//
// The server still owns the rules and the board (services/db/solitaire.ts);
// nothing here changes a game. This only answers "where would this card go?"
// for a second tap and a drag, and "what is one move worth making?" for the
// Hint button, using the same rules so the screen never suggests a move the
// server would refuse. If the two ever disagree the server wins, and the
// worst case is a hint that is turned down.

export type CardId = string;
export type Suit = 'spades' | 'clubs' | 'diamonds' | 'hearts';

export interface TableauCard { card: CardId; faceUp: boolean }

export interface KlondikeView {
  drawCount: 1 | 3;
  stock: CardId[];
  waste: CardId[];
  foundations: Record<Suit, CardId[]>;
  tableau: TableauCard[][];
  moves: number;
  startedAt?: string;
  wonAt: string | null;
}

/** A card or run picked up: the same shape the screen already selects with. */
export interface Lifted {
  from: 'waste' | 'tableau' | 'foundation';
  index?: number;
  suit?: Suit;
  count?: number;
  card: CardId;
}

export type Target =
  | { to: 'foundation'; toSuit: Suit }
  | { to: 'tableau'; toIndex: number };

export type Hint =
  | { kind: 'move'; pick: Lifted; target: Target }
  | { kind: 'draw' };

const RANKS = ['ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king'];

export function suitOf(card: CardId): Suit {
  return card.split('-')[0] as Suit;
}

/** 1 for an ace up to 13 for a king; 0 for anything unreadable. */
export function rankOf(card: CardId): number {
  return RANKS.indexOf(card.split('-')[1] ?? '') + 1;
}

function isRed(card: CardId): boolean {
  const s = suitOf(card);
  return s === 'hearts' || s === 'diamonds';
}

/**
 * The foundation a card would go to: the pile already holding its suit, or
 * its own labelled slot if that one is empty and the card is its ace. Null
 * when it doesn't fit anywhere yet.
 */
export function foundationFor(game: KlondikeView, card: CardId): Suit | null {
  const suit = suitOf(card);
  const slots = Object.keys(game.foundations) as Suit[];
  const holding = slots.find((s) => game.foundations[s].length > 0 && suitOf(game.foundations[s][0]) === suit);
  if (holding) {
    const top = game.foundations[holding].at(-1)!;
    return rankOf(card) === rankOf(top) + 1 ? holding : null;
  }
  return rankOf(card) === 1 && game.foundations[suit]?.length === 0 ? suit : null;
}

export function fitsColumn(card: CardId, pile: TableauCard[]): boolean {
  if (pile.length === 0) return rankOf(card) === 13;
  const top = pile.at(-1)!;
  if (!top.faceUp) return false;
  return isRed(card) !== isRed(top.card) && rankOf(card) === rankOf(top.card) - 1;
}

/** Is the bottom `count` of this column a face-up run that may move together? */
export function isRun(pile: TableauCard[], count: number): boolean {
  if (count < 1 || count > pile.length) return false;
  const run = pile.slice(pile.length - count);
  if (run.some((c) => !c.faceUp)) return false;
  for (let i = 1; i < run.length; i++) {
    const above = run[i - 1].card;
    const below = run[i].card;
    if (isRed(above) === isRed(below) || rankOf(below) !== rankOf(above) - 1) return false;
  }
  return true;
}

/** Would the server take this move? */
export function isLegal(game: KlondikeView, pick: Lifted, target: Target): boolean {
  const count = pick.count ?? 1;
  if (pick.from === 'tableau') {
    const pile = game.tableau[pick.index ?? -1];
    if (!pile || !isRun(pile, count)) return false;
    if (target.to === 'tableau' && target.toIndex === pick.index) return false;
  } else if (count !== 1) {
    return false;
  }
  if (target.to === 'foundation') {
    if (count !== 1 || pick.from === 'foundation') return false;
    return foundationFor(game, pick.card) === target.toSuit;
  }
  const pile = game.tableau[target.toIndex];
  return !!pile && fitsColumn(pick.card, pile);
}

/**
 * Where a second tap sends a card: home to its foundation if it fits, else
 * the first column (left to right) that takes it. A king that is already the
 * top of its own column isn't shuffled to another empty one.
 */
export function autoTarget(game: KlondikeView, pick: Lifted): Target | null {
  const count = pick.count ?? 1;
  if (count === 1 && pick.from !== 'foundation') {
    const suit = foundationFor(game, pick.card);
    if (suit) return { to: 'foundation', toSuit: suit };
  }
  const wholeColumn = pick.from === 'tableau' && game.tableau[pick.index ?? -1]?.length === count;
  for (let i = 0; i < game.tableau.length; i++) {
    const target: Target = { to: 'tableau', toIndex: i };
    if (wholeColumn && game.tableau[i].length === 0) continue;
    if (isLegal(game, pick, target)) return target;
  }
  return null;
}

/** The longest face-up run at the bottom of a column, as a pick. */
function runOf(game: KlondikeView, index: number): Lifted | null {
  const pile = game.tableau[index];
  if (!pile.length) return null;
  let count = 1;
  while (isRun(pile, count + 1)) count++;
  if (!pile.at(-1)!.faceUp) return null;
  return { from: 'tableau', index, count, card: pile[pile.length - count].card };
}

/**
 * One move worth making, best first: a card home, then a run that turns a
 * face-down card over or frees a column (never a king already at the top),
 * then the waste onto the table, then turning the stock. Null when nothing at
 * all is left, so the screen can say so.
 */
export function findHint(game: KlondikeView): Hint | null {
  const wasteTop = game.waste.at(-1);
  const wastePick: Lifted | null = wasteTop ? { from: 'waste', card: wasteTop, count: 1 } : null;

  // 1. Anything that can go home.
  if (wastePick) {
    const suit = foundationFor(game, wastePick.card);
    if (suit) return { kind: 'move', pick: wastePick, target: { to: 'foundation', toSuit: suit } };
  }
  for (let i = 0; i < game.tableau.length; i++) {
    const top = game.tableau[i].at(-1);
    if (!top?.faceUp) continue;
    const suit = foundationFor(game, top.card);
    if (suit) return { kind: 'move', pick: { from: 'tableau', index: i, count: 1, card: top.card }, target: { to: 'foundation', toSuit: suit } };
  }

  // 2. A run that uncovers something.
  for (let i = 0; i < game.tableau.length; i++) {
    const run = runOf(game, i);
    if (!run) continue;
    const pile = game.tableau[i];
    const uncovers = pile.length > run.count!;
    if (!uncovers && rankOf(run.card) === 13) continue;
    for (let j = 0; j < game.tableau.length; j++) {
      if (j === i) continue;
      const target: Target = { to: 'tableau', toIndex: j };
      if (isLegal(game, run, target)) return { kind: 'move', pick: run, target };
    }
  }

  // 3. The waste onto the table.
  if (wastePick) {
    for (let j = 0; j < game.tableau.length; j++) {
      const target: Target = { to: 'tableau', toIndex: j };
      if (isLegal(game, wastePick, target)) return { kind: 'move', pick: wastePick, target };
    }
  }

  // 4. Turn the stock (or turn the waste back over).
  if (game.stock.length || game.waste.length) return { kind: 'draw' };
  return null;
}

// ── Win stats ───────────────────────────────────────────────────────────────
// Kept on this device. A game is counted once, by when it was dealt, the
// first time the screen sees it; a win is counted once the same way.

export interface KlondikeStats {
  played: number;
  won: number;
  /** Fastest win in whole seconds, 0 for none yet. */
  bestSeconds: number;
  /** Fewest moves in a win, 0 for none yet. */
  fewestMoves: number;
  lastSeen: string | null;
  lastWon: string | null;
}

export const EMPTY_STATS: KlondikeStats = { played: 0, won: 0, bestSeconds: 0, fewestMoves: 0, lastSeen: null, lastWon: null };

export function parseStats(raw: string | null): KlondikeStats {
  if (!raw) return { ...EMPTY_STATS };
  try {
    const v = JSON.parse(raw);
    const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
    const str = (x: unknown) => (typeof x === 'string' ? x : null);
    return { played: n(v.played), won: n(v.won), bestSeconds: n(v.bestSeconds), fewestMoves: n(v.fewestMoves), lastSeen: str(v.lastSeen), lastWon: str(v.lastWon) };
  } catch {
    return { ...EMPTY_STATS };
  }
}

/** Fold one look at the board into the stats. Returns the same object when nothing changed. */
export function recordGame(stats: KlondikeStats, game: { startedAt?: string; wonAt: string | null; moves: number }): KlondikeStats {
  const id = game.startedAt;
  if (!id) return stats;
  let next = stats;
  if (stats.lastSeen !== id) next = { ...next, played: next.played + 1, lastSeen: id };
  if (game.wonAt && next.lastWon !== id) {
    const seconds = Math.max(1, Math.round((Date.parse(game.wonAt) - Date.parse(id)) / 1000));
    next = {
      ...next,
      won: next.won + 1,
      lastWon: id,
      bestSeconds: Number.isFinite(seconds) && (!next.bestSeconds || seconds < next.bestSeconds) ? seconds : next.bestSeconds,
      fewestMoves: !next.fewestMoves || game.moves < next.fewestMoves ? game.moves : next.fewestMoves,
    };
  }
  return next;
}
