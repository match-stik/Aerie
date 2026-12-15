// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Seafloor Lounge's small print: the first hull they sent down this match,
// read from their own shots in the order they were fired.

export interface LoungeShot {
  coordinate: string;
  result: 'miss' | 'hit' | 'sunk';
  ship?: string;
}

export interface Wreck { ship: string | null; coordinate: string }

export function firstWreck(shots: readonly LoungeShot[]): Wreck | null {
  const shot = shots.find((s) => s.result === 'sunk');
  return shot ? { ship: shot.ship?.trim() || null, coordinate: shot.coordinate } : null;
}

/** The lounge's line for that wreck, or null before anything has gone down. */
export function wreckLine(wreck: Wreck | null): string | null {
  if (!wreck) return null;
  return wreck.ship ? `First wreck · ${wreck.ship} · ${wreck.coordinate}` : `First wreck · ${wreck.coordinate}`;
}
