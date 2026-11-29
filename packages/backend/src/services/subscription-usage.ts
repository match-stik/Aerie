// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * Claude + Codex subscription usage — the two meters the house couldn't
 * read until Jul 22, 2026. Both are borrowed read-only views:
 *
 * - Claude: the numbers Claude Code hands its own status line (side-door fix
 *   1). The lanes' status-line hook (statusLineHookSource
 *   in heartbeat/provision.ts) writes the plan's 5-hour and weekly use, with
 *   the time, to data/usage/claude-status-line.json, and the meter reads that
 *   file. It used to read Claude Code's login off disk and call the usage
 *   endpoint with it, and could rotate that token; Anthropic's terms bar an
 *   app from using a subscription login on anybody's behalf, so the house no
 *   longer touches it. The status line carries only those two numbers, so the
 *   per-model weekly, extra usage and the plan name are no longer known here.
 *   After a restart the meter shows the last reading with its time until a
 *   lane's next reply writes a fresh one.
 * - Codex: the same usage endpoint Codex's own /status reads, with the access
 *   token on disk and never the refresh token. The daemon also stamps
 *   rate-limit state into every session transcript's token_count events, but
 *   only when a Codex turn runs, so on a quiet day the newest stamp can be from
 *   a window that has already reset. The stamp is now only the fallback.
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROJECT_ROOT } from '../config.js';

export const CLAUDE_STATUS_LINE_FILE = path.join(PROJECT_ROOT, 'data', 'usage', 'claude-status-line.json');
const CODEX_SESSIONS_DIR = path.join(os.homedir(), '.codex', 'sessions');
const CODEX_AUTH_PATH = path.join(os.homedir(), '.codex', 'auth.json');
const CODEX_USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
const CODEX_USAGE_TIMEOUT_MS = 10_000;
const USAGE_CACHE_MS = 60_000;
// How many of the newest transcripts to scan before concluding there is no
// rate-limit stamp — a just-started session may not have one yet.
const CODEX_SCAN_FILES = 10;

export interface ClaudeLimit {
  kind: string;
  label: string;
  percent: number;
  severity: string;
  resetsAt: string | null;
  isActive: boolean;
}

export interface ClaudeExtraUsage {
  enabled: boolean;
  utilization: number | null;
  monthlyLimit: number | null;
  usedCredits: number | null;
  disabledReason: string | null;
}

export interface ClaudeSpend {
  usedFormatted: string | null;
  limitFormatted: string | null;
  percent: number | null;
  enabled: boolean;
  canPurchaseCredits: boolean;
}

export interface ClaudeUsage {
  fiveHourPercent: number;
  fiveHourResetsAt: string | null;
  weeklyPercent: number;
  weeklyResetsAt: string | null;
  modelWeeklyPercent: number | null;
  modelWeeklyLabel: string | null;
  modelWeeklyResetsAt: string | null;
  extraUsageEnabled: boolean;
  subscriptionType: string;
  limits: ClaudeLimit[];
  /** Null when it is not known (a status-line reading never knows it). */
  extraUsage: ClaudeExtraUsage | null;
  spend: ClaudeSpend | null;
  /**
   * Set only when the live read failed and this is the last good reading:
   * when it was taken and why the fresh one could not be. At the cap is
   * exactly when the read tends to fail and exactly when their person most needs the
   * reset time, so a failure hands back what we last knew, labelled, rather
   * than nothing (Oct 22 2026: the card showed their person a 502 for the whole wait).
   */
  stale?: { readAt: string; reason: string };
  /** When this reading was taken, and where from. 'status-line' readings
   *  know only the 5-hour and weekly numbers. */
  readAt?: string;
  source?: 'status-line';
}

export interface CodexWindow {
  usedPercent: number;
  windowMinutes: number | null;
  resetsAt: string | null;
}

export interface CodexUsage {
  usedPercent: number;
  windowMinutes: number | null;
  resetsAt: string | null;
  planType: string;
  capturedAt: string | null;
  secondary: CodexWindow | null;
  creditsBalance: string | null;
  creditsUnlimited: boolean;
  hasCredits: boolean;
  limitReached: string | null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isoOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export interface StatusLineWindow { percent: number; resetsAt: string | null }
export interface StatusLineReading { readAt: string; fiveHour: StatusLineWindow | null; sevenDay: StatusLineWindow | null }

function statusWindow(value: unknown): StatusLineWindow | null {
  if (!value || typeof value !== 'object') return null;
  const w = value as Record<string, unknown>;
  const percent = num(w.percent);
  return percent === null ? null : { percent, resetsAt: isoOrNull(w.resetsAt) };
}

/** The status-line hook's file, or null when it holds no usable reading. */
export function parseStatusLineReading(raw: unknown): StatusLineReading | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const readAt = isoOrNull(r.readAt);
  const fiveHour = statusWindow(r.fiveHour);
  const sevenDay = statusWindow(r.sevenDay);
  if (!readAt || (!fiveHour && !sevenDay)) return null;
  return { readAt, fiveHour, sevenDay };
}

/** A status-line reading as the meter's card wants it. Only what the status
 *  line carries is filled; the rest says plainly it is not known. */
export function claudeUsageFromStatusLine(reading: StatusLineReading): ClaudeUsage {
  const limits: ClaudeLimit[] = [];
  if (reading.fiveHour) {
    limits.push({ kind: 'session', label: '5-hour window', percent: reading.fiveHour.percent, severity: 'normal', resetsAt: reading.fiveHour.resetsAt, isActive: true });
  }
  if (reading.sevenDay) {
    limits.push({ kind: 'weekly_all', label: 'weekly · all models', percent: reading.sevenDay.percent, severity: 'normal', resetsAt: reading.sevenDay.resetsAt, isActive: !reading.fiveHour });
  }
  return {
    fiveHourPercent: reading.fiveHour?.percent ?? 0,
    fiveHourResetsAt: reading.fiveHour?.resetsAt ?? null,
    weeklyPercent: reading.sevenDay?.percent ?? 0,
    weeklyResetsAt: reading.sevenDay?.resetsAt ?? null,
    modelWeeklyPercent: null,
    modelWeeklyLabel: null,
    modelWeeklyResetsAt: null,
    extraUsageEnabled: false,
    subscriptionType: 'unknown',
    limits,
    extraUsage: null,
    spend: null,
    readAt: reading.readAt,
    source: 'status-line',
  };
}

/**
 * Pull the rate-limit stamp out of one parsed transcript line, or null if
 * the line isn't a token_count event carrying one.
 */
function parseCodexWindow(value: unknown): CodexWindow | null {
  if (!value || typeof value !== 'object') return null;
  const window = value as Record<string, unknown>;
  const usedPercent = num(window.used_percent);
  if (usedPercent === null) return null;
  const resetsUnix = num(window.resets_at);
  return {
    usedPercent,
    windowMinutes: num(window.window_minutes),
    resetsAt: resetsUnix ? new Date(resetsUnix * 1000).toISOString() : null,
  };
}

export function parseCodexTokenCountLine(line: Record<string, unknown>): CodexUsage | null {
  const payload = (line.payload ?? {}) as Record<string, unknown>;
  if (payload.type !== 'token_count') return null;
  const rateLimits = payload.rate_limits as Record<string, unknown> | undefined;
  if (!rateLimits || typeof rateLimits !== 'object') return null;
  const primary = parseCodexWindow(rateLimits.primary);
  if (!primary) return null;
  const credits = (rateLimits.credits ?? {}) as Record<string, unknown>;
  return {
    usedPercent: primary.usedPercent,
    windowMinutes: primary.windowMinutes,
    resetsAt: primary.resetsAt,
    planType: typeof rateLimits.plan_type === 'string' ? rateLimits.plan_type : 'unknown',
    capturedAt: isoOrNull(line.timestamp),
    secondary: parseCodexWindow(rateLimits.secondary),
    creditsBalance: typeof credits.balance === 'string' ? credits.balance : null,
    creditsUnlimited: credits.unlimited === true,
    hasCredits: credits.has_credits === true,
    limitReached:
      typeof rateLimits.rate_limit_reached_type === 'string'
        ? rateLimits.rate_limit_reached_type
        : null,
  };
}

function parseCodexLiveWindow(value: unknown): CodexWindow | null {
  if (!value || typeof value !== 'object') return null;
  const window = value as Record<string, unknown>;
  const usedPercent = num(window.used_percent);
  if (usedPercent === null) return null;
  const seconds = num(window.limit_window_seconds);
  const resetsUnix = num(window.reset_at);
  return {
    usedPercent,
    windowMinutes: seconds === null ? null : Math.round(seconds / 60),
    resetsAt: resetsUnix ? new Date(resetsUnix * 1000).toISOString() : null,
  };
}

/** The live usage endpoint's answer, in the shape the transcript stamp gives. */
export function parseCodexLiveUsage(body: Record<string, unknown>, readAt: Date): CodexUsage | null {
  const rateLimit = body.rate_limit as Record<string, unknown> | undefined;
  if (!rateLimit || typeof rateLimit !== 'object') return null;
  const primary = parseCodexLiveWindow(rateLimit.primary_window);
  if (!primary) return null;
  const credits = (body.credits ?? {}) as Record<string, unknown>;
  return {
    usedPercent: primary.usedPercent,
    windowMinutes: primary.windowMinutes,
    resetsAt: primary.resetsAt,
    planType: typeof body.plan_type === 'string' ? body.plan_type : 'unknown',
    capturedAt: readAt.toISOString(),
    secondary: parseCodexLiveWindow(rateLimit.secondary_window),
    creditsBalance: typeof credits.balance === 'string' ? credits.balance : null,
    creditsUnlimited: credits.unlimited === true,
    hasCredits: credits.has_credits === true,
    limitReached: rateLimit.limit_reached === true ? 'limit_reached' : null,
  };
}

/** Null on any failure: the caller falls back to the newest transcript stamp. */
async function fetchCodexLiveUsage(): Promise<CodexUsage | null> {
  try {
    const auth = JSON.parse(await fs.readFile(CODEX_AUTH_PATH, 'utf8')) as {
      tokens?: { access_token?: unknown; account_id?: unknown };
    };
    const token = auth.tokens?.access_token;
    if (typeof token !== 'string' || !token) return null;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'User-Agent': 'codex_cli_rs',
    };
    if (typeof auth.tokens?.account_id === 'string') headers['ChatGPT-Account-Id'] = auth.tokens.account_id;
    const res = await fetch(CODEX_USAGE_URL, { headers, signal: AbortSignal.timeout(CODEX_USAGE_TIMEOUT_MS) });
    if (!res.ok) return null;
    return parseCodexLiveUsage(await res.json() as Record<string, unknown>, new Date());
  } catch {
    return null;
  }
}

/**
 * The last reading a lane's status line wrote. Read off the file every time,
 * which is cheap; there is nothing to call and nothing to refresh. No file yet
 * (a fresh house, or no reply since the hook went in) is said plainly.
 */
export async function getClaudeUsage(file: string = CLAUDE_STATUS_LINE_FILE): Promise<ClaudeUsage> {
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    throw new Error('No reading yet: it fills in after the next reply from a Claude lane');
  }
  const reading = parseStatusLineReading(raw);
  if (!reading) throw new Error('No reading yet: it fills in after the next reply from a Claude lane');
  return claudeUsageFromStatusLine(reading);
}

/** Newest-first transcript paths, bounded — sessions nest as YYYY/MM/DD/. */
async function newestCodexTranscripts(limit: number): Promise<string[]> {
  const files: { path: string; mtimeMs: number }[] = [];
  let dayDirs: string[] = [];
  try {
    const years = (await fs.readdir(CODEX_SESSIONS_DIR)).sort().reverse().slice(0, 2);
    for (const year of years) {
      const yearDir = path.join(CODEX_SESSIONS_DIR, year);
      const months = (await fs.readdir(yearDir)).sort().reverse().slice(0, 2);
      for (const month of months) {
        const monthDir = path.join(yearDir, month);
        const days = (await fs.readdir(monthDir)).sort().reverse().slice(0, 7);
        dayDirs.push(...days.map((day) => path.join(monthDir, day)));
      }
    }
  } catch {
    return [];
  }
  dayDirs = dayDirs.slice(0, 7);
  for (const dayDir of dayDirs) {
    let names: string[] = [];
    try {
      names = await fs.readdir(dayDir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith('.jsonl')) continue;
      const filePath = path.join(dayDir, name);
      try {
        files.push({ path: filePath, mtimeMs: (await fs.stat(filePath)).mtimeMs });
      } catch {
        // File vanished mid-scan; skip it.
      }
    }
  }
  return files.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, limit).map((f) => f.path);
}

let codexCache: { at: number; data: CodexUsage } | null = null;

export async function getCodexUsage(): Promise<CodexUsage> {
  if (codexCache && Date.now() - codexCache.at < USAGE_CACHE_MS) {
    return codexCache.data;
  }
  const live = await fetchCodexLiveUsage();
  if (live) {
    codexCache = { at: Date.now(), data: live };
    return live;
  }
  for (const filePath of await newestCodexTranscripts(CODEX_SCAN_FILES)) {
    let content: string;
    try {
      content = await fs.readFile(filePath, 'utf8');
    } catch {
      continue;
    }
    // Last stamp in the file is the freshest; walk backwards.
    const lines = content.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line || !line.includes('rate_limits')) continue;
      try {
        const usage = parseCodexTokenCountLine(JSON.parse(line) as Record<string, unknown>);
        if (usage) {
          codexCache = { at: Date.now(), data: usage };
          return usage;
        }
      } catch {
        // Torn line from an in-flight write; keep walking.
      }
    }
  }
  throw new Error('No Codex rate-limit stamp found in recent sessions');
}
