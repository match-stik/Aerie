// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Reaction Test's rules, apart from its drawing. Three ways to play: one tap (Classic, keeping
// the old best), five rounds averaged with a rank, and Tricky, where a decoy
// flash or two comes before the real one and tapping a decoy counts as early.

export type ReactionMode = 'classic' | 'five' | 'tricky';

export const MODES: { id: ReactionMode; name: string; detail: string }[] = [
  { id: 'classic', name: 'Classic', detail: 'one tap' },
  { id: 'five', name: 'Five rounds', detail: 'average' },
  { id: 'tricky', name: 'Tricky', detail: 'decoys' },
];

export const ROUNDS = 5;

/** Classic keeps the key the old game used, so an earlier best carries over. */
export const BEST_KEYS: Record<ReactionMode, string> = {
  classic: 'radar_reaction_best',
  five: 'reaction_five_best',
  tricky: 'reaction_tricky_best',
};
export const MODE_KEY = 'reaction_mode';

export function modeFor(id: string | null | undefined): ReactionMode {
  return MODES.some((m) => m.id === id) ? (id as ReactionMode) : 'classic';
}

/** How long to hold before a flash: 1.5 to 4.5 seconds. `rand` returns [0, 1). */
export function waitMs(rand: () => number = Math.random): number {
  return Math.round(1500 + rand() * 3000);
}

/** How many decoy flashes Tricky shows before the real one: 0, 1 or 2. */
export function decoyCount(rand: () => number = Math.random): number {
  const r = rand();
  return r < 0.25 ? 0 : r < 0.75 ? 1 : 2;
}

/** How long a decoy stays up before it goes away on its own. */
export const DECOY_MS = 650;

/** Anything under this is a guess, not a reaction. */
export const TOO_FAST_MS = 80;

export function average(times: readonly number[]): number {
  if (times.length === 0) return 0;
  return Math.round(times.reduce((a, b) => a + b, 0) / times.length);
}

/** A friendly rank for a time in milliseconds. */
export function rankFor(ms: number): string {
  if (ms <= 0) return '';
  if (ms < 200) return 'Lightning';
  if (ms < 250) return 'Sharp';
  if (ms < 300) return 'Quick';
  if (ms < 400) return 'Steady';
  return 'Warming up';
}

/** Lower is better; 0 means no best yet. */
export function isNewBest(ms: number, best: number): boolean {
  return ms > 0 && (best <= 0 || ms < best);
}
