// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The context pill for a thread that runs on the router (an Ollama model, an
// API model) rather than in a Claude Code room. Only the CLI room ever sent a reading, so a
// thread on inkling kept showing the shared room's 86% from the one bell that
// had rung in it. A router turn now files its own reading for its own thread.
//
// The size of the window is read, not assumed: Claude ids come from the
// house's own table, and an Ollama model is asked through Ollama's public
// /api/show, which names its context_length. A model nobody can answer for
// gets no reading at all rather than a percentage of a guessed window.

import { contextWindowFor } from './usage-pricing.js';

const windows = new Map<string, number | null>();

/** The context_length out of an /api/show answer, whatever family prefix its key carries. */
export function contextLengthFromShow(body: unknown): number | null {
  const info = (body as { model_info?: Record<string, unknown> } | null)?.model_info;
  if (!info || typeof info !== 'object') return null;
  for (const [key, value] of Object.entries(info)) {
    if (key.endsWith('.context_length') && typeof value === 'number' && value > 0) return value;
  }
  return null;
}

export async function routerContextWindow(
  model: string,
  ollamaBaseUrl?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number | null> {
  if (/^claude-/i.test(model)) return contextWindowFor(model);
  const cached = windows.get(model);
  if (cached !== undefined) return cached;
  if (!ollamaBaseUrl) return null;
  try {
    const res = await fetchImpl(`${ollamaBaseUrl.replace(/\/+$/, '')}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(5000),
    });
    const length = res.ok ? contextLengthFromShow(await res.json()) : null;
    windows.set(model, length);
    return length;
  } catch {
    return null;
  }
}

/** How much of the window the turn's prompt filled, or null when it cannot be told. */
export function routerReading(input: {
  model: string;
  contextWindow: number | null;
  contextTokens: number;
  inputTokens: number;
  outputTokens: number;
}): { percentage: number; tokensUsed: number; contextWindow: number; inputTokens: number; outputTokens: number; model: string } | null {
  if (!input.contextWindow || input.contextTokens <= 0) return null;
  return {
    percentage: Math.round((input.contextTokens / input.contextWindow) * 100),
    tokensUsed: input.contextTokens,
    contextWindow: input.contextWindow,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    model: input.model,
  };
}
