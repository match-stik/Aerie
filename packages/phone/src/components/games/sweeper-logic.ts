// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// System Sweeper's rules, kept apart from the screen so they can be tested.
//
// Every function here hands back a new board and leaves the one it was given
// alone. The old screen flipped a flag on the cell object the last render was
// still holding, which is one of the ways a flag could fail to show.

import { inkOn, mixHex } from '../../lib/bubble-look';
export interface Cell {
  row: number;
  col: number;
  isMine: boolean;
  isRevealed: boolean;
  isFlagged: boolean;
  neighborMines: number;
}

export type Board = Cell[][];

export type LevelId = 'easy' | 'medium' | 'hard';

export interface Level {
  id: LevelId;
  name: string;
  rows: number;
  cols: number;
  mines: number;
}

// Sized for a phone held upright, theirs (Nov 28 2026): sixteen across made the
// squares too small to aim at, and they wanted no sideways scroll. Easy stays
// the classic 9 by 9; Medium is 9 across and 16 down, Hard 12 by 24. The mines
// keep the classic boards' density (about 16% and 20%).
export const LEVELS: Level[] = [
  { id: 'easy', name: 'Easy', rows: 9, cols: 9, mines: 10 },
  { id: 'medium', name: 'Medium', rows: 16, cols: 9, mines: 22 },
  { id: 'hard', name: 'Hard', rows: 24, cols: 12, mines: 58 },
];

export function levelOf(id: string): Level {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}

export function emptyBoard(rows: number, cols: number): Board {
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => ({
      row, col, isMine: false, isRevealed: false, isFlagged: false, neighborMines: 0,
    })));
}

function copy(board: Board): Board {
  return board.map((row) => row.map((cell) => ({ ...cell })));
}

/** The up-to-eight cells touching (r, c), as [row, col] pairs inside the board. */
export function neighbours(rows: number, cols: number, r: number, c: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      if (i === 0 && j === 0) continue;
      const nr = r + i;
      const nc = c + j;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) out.push([nr, nc]);
    }
  }
  return out;
}

/** Fill in every safe cell's count of touching mines. */
export function countNeighbours(board: Board): Board {
  const next = copy(board);
  const rows = next.length;
  const cols = next[0]?.length ?? 0;
  for (const row of next) {
    for (const cell of row) {
      cell.neighborMines = cell.isMine
        ? 0
        : neighbours(rows, cols, cell.row, cell.col).filter(([nr, nc]) => next[nr][nc].isMine).length;
    }
  }
  return next;
}

/**
 * Lay the mines on the FIRST tap, never under it. The ring around it is kept
 * clear too where the board has room, so the first tap always opens an area.
 */
export function layMines(board: Board, safeR: number, safeC: number, mines: number, random: () => number = Math.random): Board {
  const next = copy(board);
  const rows = next.length;
  const cols = next[0]?.length ?? 0;
  const ringFits = rows * cols - 9 >= mines;
  const isSafe = (r: number, c: number) =>
    ringFits ? Math.abs(r - safeR) <= 1 && Math.abs(c - safeC) <= 1 : r === safeR && c === safeC;
  const open: [number, number][] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!isSafe(r, c)) open.push([r, c]);
  // A partial shuffle of the open cells: no retry loop, so it always ends.
  const count = Math.min(mines, open.length);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(random() * (open.length - i));
    [open[i], open[j]] = [open[j], open[i]];
    const [r, c] = open[i];
    next[r][c].isMine = true;
  }
  return countNeighbours(next);
}

export interface RevealResult {
  board: Board;
  /** The mine that was opened, if one was. */
  hit: [number, number] | null;
}

/** Open these cells, flooding outward from any that touch no mines. Flags are never opened. */
function open(board: Board, start: [number, number][]): RevealResult {
  const next = copy(board);
  const rows = next.length;
  const cols = next[0]?.length ?? 0;
  let hit: [number, number] | null = null;
  const stack = [...start];
  while (stack.length) {
    const [r, c] = stack.pop()!;
    const cell = next[r][c];
    if (cell.isRevealed || cell.isFlagged) continue;
    cell.isRevealed = true;
    if (cell.isMine) {
      hit ??= [r, c];
      continue;
    }
    if (cell.neighborMines === 0) stack.push(...neighbours(rows, cols, r, c));
  }
  return { board: next, hit };
}

export function reveal(board: Board, r: number, c: number): RevealResult {
  const cell = board[r]?.[c];
  if (!cell || cell.isRevealed || cell.isFlagged) return { board, hit: null };
  return open(board, [[r, c]]);
}

export function flagsAround(board: Board, r: number, c: number): number {
  const rows = board.length;
  const cols = board[0]?.length ?? 0;
  return neighbours(rows, cols, r, c).filter(([nr, nc]) => board[nr][nc].isFlagged).length;
}

/**
 * Chording: a tap on an open number whose touching flags match it opens every
 * other cell around it. A wrong flag means a mine is among them, and that
 * loses, exactly as at any other table. Anything else does nothing.
 */
export function chord(board: Board, r: number, c: number): RevealResult {
  const cell = board[r]?.[c];
  if (!cell || !cell.isRevealed || cell.isMine || cell.neighborMines === 0) return { board, hit: null };
  if (flagsAround(board, r, c) !== cell.neighborMines) return { board, hit: null };
  const rows = board.length;
  const cols = board[0]?.length ?? 0;
  const closed = neighbours(rows, cols, r, c).filter(([nr, nc]) => !board[nr][nc].isRevealed && !board[nr][nc].isFlagged);
  if (!closed.length) return { board, hit: null };
  return open(board, closed);
}

export function toggleFlag(board: Board, r: number, c: number): Board {
  const cell = board[r]?.[c];
  if (!cell || cell.isRevealed) return board;
  const next = copy(board);
  next[r][c].isFlagged = !cell.isFlagged;
  return next;
}

/** On a loss every mine shows; flags stay put so a wrong one can be seen as wrong. */
export function revealMines(board: Board): Board {
  return board.map((row) => row.map((cell) => (cell.isMine && !cell.isFlagged ? { ...cell, isRevealed: true } : cell)));
}

export function isCleared(board: Board): boolean {
  return board.every((row) => row.every((cell) => cell.isMine || cell.isRevealed));
}

export function flagCount(board: Board): number {
  return board.reduce((n, row) => n + row.filter((cell) => cell.isFlagged).length, 0);
}

// One colour per number, as every sweeper has, in two sets: deep inks for a
// light panel, bright ones for a dark panel. Each reads at 4.5 to 1 or better
// on its own side (see the test).
const NUMBER_INK = {
  dark: ['#7cb4ff', '#6ddc8b', '#ff8a8a', '#c9a7ff', '#ffb56b', '#5fe0d6', '#f2f2f2', '#b9b9c4'],
  light: ['#1b5fcf', '#1d7434', '#c0262d', '#5a2ea6', '#9a4600', '#0a7270', '#222228', '#5a5a66'],
};

/**
 * The eight number colours in their theme instead of the classic sweeper set
 *. One
 * to four are them primary, secondary, glow and spark; five to eight are the
 * same four leaned toward them text. Each keeps its hue and moves lighter or
 * darker only as far as reading at 4.5 to 1 on the open cell needs.
 */
export function themedNumberInks(accents: string[], text: string, behind: string, light: boolean): string[] {
  const four = accents.slice(0, 4);
  const all = [...four, ...four.map((c) => mixHex(c, 55, text))];
  return all.map((c) => inkOn('', c, light ? 'light' : 'dark', [behind]));
}

export function numberInk(n: number, light: boolean): string {
  const set = light ? NUMBER_INK.light : NUMBER_INK.dark;
  return set[Math.max(1, Math.min(8, n)) - 1];
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
