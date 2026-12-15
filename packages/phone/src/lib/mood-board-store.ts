// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The mood board's shape and the phone's copy of it (lib/mood-board.ts talks to the house). Kept apart so the ring's
// colors can read the board without pulling in the house's fetch.

export interface StoneOverride { emoji?: string; stops?: [string, string, string] }
export interface SavedMood { id: string; word: string; emoji: string; stops: [string, string, string] }
export interface MoodBoard { overrides: Record<string, StoneOverride>; saved: SavedMood[] }

export const BOARD_CACHE_KEY = 'aerie.moodboard.v1';
export const BOARD_EVENT = 'aerie-moodboard';
const HEX = /^#[0-9a-f]{6}$/i;

export function emptyBoard(): MoodBoard { return { overrides: {}, saved: [] }; }

/** A board out of anything, keeping only parts that fit. */
export function shapeBoard(v: unknown): MoodBoard {
  const out = emptyBoard();
  if (!v || typeof v !== 'object') return out;
  const o = v as { overrides?: unknown; saved?: unknown };
  if (o.overrides && typeof o.overrides === 'object') {
    for (const [k, x] of Object.entries(o.overrides as Record<string, unknown>)) {
      if (!x || typeof x !== 'object') continue;
      const e = (x as StoneOverride).emoji; const s = (x as StoneOverride).stops;
      const one: StoneOverride = {};
      if (typeof e === 'string' && e.trim()) one.emoji = e.trim();
      if (Array.isArray(s) && s.length === 3 && s.every((c) => typeof c === 'string' && HEX.test(c))) one.stops = s.map((c) => c.toLowerCase()) as [string, string, string];
      if (one.emoji || one.stops) out.overrides[k] = one;
    }
  }
  if (Array.isArray(o.saved)) {
    for (const x of o.saved) {
      const m = x as Partial<SavedMood>;
      if (!m || typeof m.id !== 'string' || typeof m.word !== 'string' || !m.word.trim()) continue;
      if (!Array.isArray(m.stops) || m.stops.length !== 3 || !m.stops.every((c) => typeof c === 'string' && HEX.test(c))) continue;
      out.saved.push({ id: m.id, word: m.word.trim(), emoji: typeof m.emoji === 'string' ? m.emoji : '', stops: m.stops.map((c) => c.toLowerCase()) as [string, string, string] });
    }
  }
  return out;
}

let memo: { raw: string; board: MoodBoard } | null = null;
/** The phone's copy, read once per change (every stone on the board asks). */
export function cachedBoard(): MoodBoard {
  try {
    const raw = localStorage.getItem(BOARD_CACHE_KEY) || '{}';
    if (memo?.raw !== raw) memo = { raw, board: shapeBoard(JSON.parse(raw)) };
    return memo.board;
  } catch { return emptyBoard(); }
}

export function cacheBoard(b: MoodBoard): void {
  try { localStorage.setItem(BOARD_CACHE_KEY, JSON.stringify(b)); window.dispatchEvent(new CustomEvent(BOARD_EVENT)); } catch { /* storage off */ }
}

