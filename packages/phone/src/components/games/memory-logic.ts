// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Memory Match's rules, apart from its drawing: the board sizes, a fair
// shuffle, and the best kept for each size. The old board was one size, kept no best, and
// shuffled with sort(random), which leaves some layouts far likelier than
// others.

export type SizeId = 'small' | 'medium' | 'large';

export interface BoardSize {
  id: SizeId;
  name: string;
  cols: number;
  rows: number;
}

export const SIZES: BoardSize[] = [
  { id: 'small', name: '4 × 4', cols: 4, rows: 4 },
  { id: 'medium', name: '4 × 5', cols: 4, rows: 5 },
  { id: 'large', name: '6 × 6', cols: 6, rows: 6 },
];

export function sizeFor(id: string | null | undefined): BoardSize {
  return SIZES.find((s) => s.id === id) ?? SIZES[0];
}

export function pairsIn(size: BoardSize): number {
  return (size.cols * size.rows) / 2;
}

/** Fisher-Yates: every order equally likely. `rand` returns [0, 1). */
export function shuffle<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A fresh board: `pairs` faces drawn from the deck, each twice, shuffled.
 * Returns the face index for every cell. The deck is shuffled first so a
 * small board doesn't always use the same eight faces.
 */
export function dealBoard(deckSize: number, pairs: number, rand: () => number = Math.random): number[] {
  const n = Math.min(pairs, deckSize);
  const faces = shuffle(Array.from({ length: deckSize }, (_, i) => i), rand).slice(0, n);
  return shuffle([...faces, ...faces], rand);
}

/** Fewer moves is better; 0 means no best yet. */
export function isNewBest(moves: number, best: number): boolean {
  return moves > 0 && (best <= 0 || moves < best);
}

export const BEST_KEY = (id: SizeId) => `memory_match_best_${id}`;
export const SIZE_KEY = 'memory_match_size';
export const DECK_KEY = 'memory_match_deck';
