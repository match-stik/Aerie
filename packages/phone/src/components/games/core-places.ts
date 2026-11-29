// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The places Core Defense can be played in. Each is the same night under the
// same rules (hearth-logic.ts), drawn by its own scene and told in its own
// words. The pick is saved, and each place keeps its own best.

import { hourName } from './hearth-logic';
import { type HearthScene, hearthScene } from './hearth-scene';
import { coreScene } from './core-scene';

export type PlaceId = 'hearth' | 'core';

export interface Place {
  id: PlaceId;
  /** On the picker chip. */
  name: string;
  /** On the chip's tooltip. */
  blurb: string;
  /** The ready card. */
  title: string;
  howTo: string;
  /** What the shot is called on the controls. */
  shot: string;
  /** The special move's button: its word and its icon. */
  special: { name: string; icon: 'flame' | 'pulse' };
  /** Where its best score is kept. */
  bestKey: string;
  make(): HearthScene;
  /** The name of wave n. */
  hour(n: number): string;
  /** The floater when a wave is cleared. */
  held(n: number): string;
  /** The line under the score when a run ends. */
  lost(hour: string): string;
  again: string;
}

/** The core counts uptime instead of hours of the night. */
export function uptimeName(wave: number): string {
  const w = Math.max(1, Math.floor(wave));
  return w === 1 ? 'Boot' : `${w - 1}h up`;
}

export const PLACES: Place[] = [
  // The core first, since it is the game's name; the fire stays the
  // default for anyone who never picked.
  {
    id: 'core',
    name: 'The Core',
    blurb: 'The original data core, against the viruses',
    title: 'Hold the Center',
    howTo: 'Keep the core online. Hold the field or the pad and drag to aim the turret and fire.',
    shot: 'shots',
    special: { name: 'Surge', icon: 'pulse' },
    bestKey: 'core_defense_best_core',
    make: () => coreScene(),
    hour: uptimeName,
    held: (n) => `${uptimeName(n)} clean`,
    lost: (hour) => `The core went down at ${hour}`,
    again: 'Reboot',
  },
  {
    id: 'hearth',
    name: 'The Fire',
    blurb: 'A fire in a ring of stones',
    title: 'Hold the Center',
    howTo: 'Keep the fire through the night. Hold the field or the pad and drag to throw embers.',
    shot: 'embers',
    special: { name: 'Flare', icon: 'flame' },
    bestKey: 'core_defense_best',
    make: () => hearthScene(),
    hour: hourName,
    held: (n) => `${hourName(n)} held`,
    lost: (hour) => `The fire went out at ${hour}`,
    again: 'Light it again',
  },
];

export const PLACE_KEY = 'core_defense_place';

/** A saved pick, or the fire if there isn't one or it isn't a place any more. */
export function placeFor(saved: string | null | undefined): Place {
  return PLACES.find((p) => p.id === saved) ?? PLACES.find((p) => p.id === 'hearth')!;
}
