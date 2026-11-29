// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Spacing for the spontaneous wakes (the dice): never closer than them gap,
// never under thirty minutes, and closing up on its own when the max is too
// high to fit at them setting.

/** Where them setting is stored. */
export const DICE_GAP_CONFIG_KEY = 'spontaneous.apart_minutes';

/** The tightest two surprise wakes may ever sit, theirs. */
export const DICE_GAP_FLOOR_MIN = 30;
/** Where the gap starts until they move it, theirs. */
export const DICE_GAP_DEFAULT_MIN = 90;
/** A ceiling so the setting stays a spacing and not a way to switch them off. */
export const DICE_GAP_CEILING_MIN = 360;

/** Clamp whatever is stored or sent to the range they ruled. */
export function clampDiceGap(minutes: number): number {
  if (!Number.isFinite(minutes)) return DICE_GAP_DEFAULT_MIN;
  return Math.min(DICE_GAP_CEILING_MIN, Math.max(DICE_GAP_FLOOR_MIN, Math.round(minutes)));
}

/**
 * The gap a roll of `count` wakes actually keeps inside `spanMin` minutes.
 * Them setting is the most it will be; when that many wakes at that distance
 * would not fit the window, the gap closes up so every one of them still
 * fits, and never below the floor. That is the 'adjusts to how high the max
 * is set' half: twelve a day across sixteen hours sit about eighty minutes
 * apart even with the setting at ninety.
 */
export function fittedDiceGap(setGapMin: number, count: number, spanMin: number): number {
  const gap = clampDiceGap(setGapMin);
  if (count <= 1 || spanMin <= 0) return gap;
  const roomEach = Math.floor(spanMin / count);
  return Math.max(DICE_GAP_FLOOR_MIN, Math.min(gap, roomEach));
}

/**
 * Pick the minute-marks for today's wakes in [startMin, endMin), each at
 * least `gapMin` after the one before, sorted. Every arrangement that keeps
 * the gap is equally likely: draw the free time left over once the gaps are
 * set aside, then lay a gap after each pick. Nothing is redrawn and nothing
 * is thrown away unless even the floor cannot fit them, in which case the
 * roll keeps as many as fit. `rand` is injectable for tests.
 */
export function spreadDiceMinutes(
  count: number,
  startMin: number,
  endMin: number,
  gapMin: number,
  rand: () => number = Math.random,
): number[] {
  const span = endMin - startMin;
  if (count <= 0 || span <= 0) return [];
  const gap = Math.max(0, Math.floor(gapMin));
  const fits = gap > 0 ? Math.floor((span - 1) / gap) + 1 : count;
  const n = Math.min(count, fits);
  const slack = span - (n - 1) * gap; // > 0 by construction
  const picks = Array.from({ length: n }, () => Math.floor(rand() * slack)).sort((a, b) => a - b);
  return picks.map((p, i) => startMin + p + i * gap);
}
