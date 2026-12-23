// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// One row per turn in usage_events: who answered, on which model and lane,
// what it cost in tokens, and which tools it called. The Usage app reads it
// back as a list, as sums in buckets, and as tool counts. Written new for
// Aerie on Dec 14 2026; the idea of a per-turn token ledger came from Sidney's
// Thornvale (see NOTICE).

import { getDb } from './state.js';
import { getAerieConfig } from '../../config.js';
import type { UsageEvent, UsageBucket, UsageToolRow } from '@aerie/shared';
export type { UsageEvent, UsageBucket, UsageToolRow } from '@aerie/shared';

export interface UsageEventInput {
  id: string;
  createdAt: string;
  threadId?: string | null;
  messageId?: string | null;
  companionId?: string | null;
  platform?: string | null;
  mode: 'interactive' | 'autonomous';
  wakeType?: string | null;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  toolCalls?: Array<{ name: string; count: number }>;
  costUsd?: number | null;
  contextWindow?: number | null;
  contextTokens?: number | null;
  durationMs?: number | null;
}

export function recordUsageEvent(turn: UsageEventInput): void {
  const row: Record<string, unknown> = {
    id: turn.id,
    created_at: turn.createdAt,
    thread_id: turn.threadId ?? null,
    message_id: turn.messageId ?? null,
    companion_id: turn.companionId ?? null,
    platform: turn.platform ?? null,
    mode: turn.mode,
    wake_type: turn.wakeType ?? null,
    model: turn.model,
    input_tokens: turn.inputTokens,
    output_tokens: turn.outputTokens,
    cache_read_tokens: turn.cacheReadTokens ?? 0,
    cache_creation_tokens: turn.cacheCreationTokens ?? 0,
    tool_calls: turn.toolCalls ? JSON.stringify(turn.toolCalls) : null,
    cost_usd: turn.costUsd ?? null,
    duration_ms: turn.durationMs ?? null,
    context_window: turn.contextWindow ?? null,
    context_tokens: turn.contextTokens ?? null,
  };
  const columns = Object.keys(row);
  getDb()
    .prepare(`INSERT INTO usage_events (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
    .run(...Object.values(row));
}

/** A WHERE clause from the conditions that were actually given. */
function whereOf(conditions: Array<[sql: string, value: unknown]>, always: string[] = []): { sql: string; values: unknown[] } {
  const given = conditions.filter(([, value]) => value !== undefined && value !== null && value !== '');
  const parts = [...always, ...given.map(([sql]) => sql)];
  return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', values: given.map(([, value]) => value) };
}

/** Newest turns first, with the thread's name beside each. */
export function listUsageEvents(filter: {
  limit?: number;
  offset?: number;
  since?: string;
  until?: string;
  threadId?: string;
  platform?: string;
  mode?: 'interactive' | 'autonomous';
  model?: string;
}): UsageEvent[] {
  const where = whereOf([
    ['u.created_at >= ?', filter.since],
    ['u.created_at <= ?', filter.until],
    ['u.thread_id = ?', filter.threadId],
    ['u.platform = ?', filter.platform],
    ['u.mode = ?', filter.mode],
    ['u.model = ?', filter.model],
  ]);
  return getDb().prepare(
    `SELECT u.*, t.name AS thread_name FROM usage_events u LEFT JOIN threads t ON t.id = u.thread_id ${where.sql} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
  ).all(...where.values, filter.limit ?? 100, filter.offset ?? 0) as unknown as UsageEvent[];
}

// What each grouping sums by. Anything else, or none, is one bucket called 'all'.
const BUCKET_BY: Record<string, string> = {
  model: 'model',
  platform: 'platform',
  mode: 'mode',
  wake_type: 'wake_type',
  thread_id: 'thread_id',
  day: 'substr(created_at, 1, 10)',
};

/** Minutes the house's timezone sits from UTC right now, so a day bucket is the owner's day, not London's. */
function herOffsetMinutes(): number {
  try {
    const tz = getAerieConfig().identity.timezone || 'UTC';
    const now = new Date();
    const local = new Date(now.toLocaleString('en-US', { timeZone: tz }));
    const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }));
    return Math.round((local.getTime() - utc.getTime()) / 60_000);
  } catch {
    return 0;
  }
}

/** Token sums and a turn count per bucket, buckets in order. */
export function getUsageAggregate(filter: {
  since?: string;
  until?: string;
  groupBy?: 'model' | 'platform' | 'mode' | 'wake_type' | 'thread_id' | 'day';
}): UsageBucket[] {
  const bucket = filter.groupBy === 'day'
    ? `date(created_at, '${herOffsetMinutes()} minutes')`
    : (filter.groupBy && BUCKET_BY[filter.groupBy]) || "'all'";
  const where = whereOf([['created_at >= ?', filter.since], ['created_at <= ?', filter.until]]);
  const sum = (column: string) => `COALESCE(SUM(${column}), 0) AS ${column}`;
  return getDb().prepare(
    `SELECT ${bucket} AS bucket, ${['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_creation_tokens', 'cost_usd'].map(sum).join(', ')}, COUNT(*) AS request_count FROM usage_events ${where.sql} GROUP BY bucket ORDER BY bucket`,
  ).all(...where.values) as UsageBucket[];
}

/** Every tool's total calls, and in how many turns it was called, most used first. */
export function getToolCallAggregate(filter: { since?: string; until?: string }): UsageToolRow[] {
  const where = whereOf([['created_at >= ?', filter.since], ['created_at <= ?', filter.until]], ['tool_calls IS NOT NULL']);
  const rows = getDb().prepare(`SELECT tool_calls FROM usage_events ${where.sql}`).all(...where.values) as Array<{ tool_calls: string }>;
  const tally = new Map<string, UsageToolRow>();
  for (const { tool_calls } of rows) {
    let calls: Array<{ name: string; count: number }>;
    try { calls = JSON.parse(tool_calls); } catch { continue; } // an unreadable row is skipped
    if (!Array.isArray(calls)) continue;
    for (const { name, count } of calls) {
      const seen = tally.get(name) ?? { name, count: 0, request_count: 0 };
      seen.count += count;
      seen.request_count += 1;
      tally.set(name, seen);
    }
  }
  return [...tally.values()].sort((a, b) => b.count - a.count);
}
