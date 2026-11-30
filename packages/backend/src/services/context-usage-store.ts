// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { getConfig, setConfig } from './db/config.js';

/**
 * The last context reading for each thread, so the phone's context pill can
 * show the room a thread actually runs in the moment she opens it, instead of
 * whichever room spoke last. Kept in memory and in the
 * config store, so a restart still knows the last number.
 */
export interface ThreadContextUsage {
  percentage: number;
  tokensUsed: number;
  contextWindow: number;
  inputTokens?: number;
  outputTokens?: number;
  model?: string;
  at: string;
}

const KEY = (threadId: string) => `context_usage.thread.${threadId}`;
const memory = new Map<string, ThreadContextUsage>();

export function rememberContextUsage(threadId: string, usage: Omit<ThreadContextUsage, 'at'>): void {
  const entry: ThreadContextUsage = { ...usage, at: new Date().toISOString() };
  memory.set(threadId, entry);
  try { setConfig(KEY(threadId), JSON.stringify(entry)); } catch { /* the in-memory copy still answers */ }
}

export function contextUsageFor(threadId: string): ThreadContextUsage | null {
  const held = memory.get(threadId);
  if (held) return held;
  try {
    const raw = getConfig(KEY(threadId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ThreadContextUsage;
    if (typeof parsed?.percentage !== 'number') return null;
    memory.set(threadId, parsed);
    return parsed;
  } catch {
    return null;
  }
}
