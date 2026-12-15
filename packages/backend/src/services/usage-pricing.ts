// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// What a turn would cost at Anthropic's published API prices, and how big a
// model's context window is. Written new for Aerie on Dec 14 2026.
//
// Prices are US dollars per million tokens. Cache writes cost 1.25 times the
// input price and cache reads 0.1 times. Update the table when prices change.

import { CLAUDE_MODELS, extraModelsFor } from './model-catalog.js';

interface Rates {
  input: number;
  output: number;
}

const PRICES: Record<string, Rates> = {
  'claude-opus-4-7': { input: 15, output: 75 },
  'claude-opus-4-6': { input: 15, output: 75 },
  'claude-opus-4-5': { input: 15, output: 75 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-sonnet-4-5': { input: 3, output: 15 },
  'claude-haiku-4-5': { input: 1, output: 5 },
};

// A model nobody priced is counted at the middle tier.
const UNPRICED: Rates = { input: 3, output: 15 };
const DEFAULT_WINDOW = 200_000;
const PER_MILLION = 1_000_000;

// Windows come from the catalog the picker uses, never a second hand-written
// list, so a model their person adds arrives with its window instead of
// silently reading as 200k.
function knownWindows(): Record<string, number> {
  const windows: Record<string, number> = {};
  for (const m of CLAUDE_MODELS) if (m.context_length) windows[m.id] = m.context_length;
  for (const m of extraModelsFor('claude')) if (m.contextLength) windows[m.id] = m.contextLength;
  return windows;
}

/**
 * The model id with any trailing [variant] and -YYYYMMDD date taken off. The
 * bracket is found by position, not by a regex that could backtrack on a long
 * id full of brackets.
 */
function plainId(model: string): string {
  const bracket = model.indexOf('[');
  const unvaried = bracket !== -1 && model.endsWith(']') ? model.slice(0, bracket) : model;
  return unvaried.replace(/-\d{8}$/, '');
}

/** The entry for a model: by its exact id, then its plain id, then the first key it starts with. */
function find<T>(table: Record<string, T>, model: string): T | undefined {
  if (Object.hasOwn(table, model)) return table[model];
  const plain = plainId(model);
  if (Object.hasOwn(table, plain)) return table[plain];
  const prefix = Object.keys(table).find((key) => model.startsWith(key));
  return prefix === undefined ? undefined : table[prefix];
}

export function contextWindowFor(model: string): number {
  // The [1m] suffix asks for the million-token window whatever the base model.
  if (model.endsWith('[1m]')) return 1_000_000;
  return find(knownWindows(), model) || DEFAULT_WINDOW;
}

export function estimateCost(turn: {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
}): number {
  const rate = find(PRICES, turn.model) ?? UNPRICED;
  const inputUnits = turn.inputTokens + (turn.cacheReadTokens ?? 0) * 0.1 + (turn.cacheCreationTokens ?? 0) * 1.25;
  return (inputUnits * rate.input + turn.outputTokens * rate.output) / PER_MILLION;
}
