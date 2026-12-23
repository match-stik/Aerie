// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * Claude Code's own /usage screen, read for the meter.
 *
 * The house no longer reads Claude Code's sign-in, and Claude Code only hands
 * the plan's numbers to things it draws on a screen. Its /usage command looks
 * them up itself and asks the model nothing: it reports its own cost as $0 and
 * no time spent with the API. So when the meter is open and its last reading
 * is old, the house opens one throwaway Claude Code inside a pretend terminal
 * (`script`), types /usage, reads the bars off the screen, and closes it. No
 * model speaks, no MCP server starts (--strict-mcp-config with none given),
 * and the clock inside it is UTC so the reset times parse the same everywhere.
 *
 * Needs `script` (util-linux), so a Windows house simply never gets a fresh
 * reading here and the meter says how old its last one is.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config.js';

export const USAGE_SCREEN_FILE = path.join(PROJECT_ROOT, 'data', 'usage', 'claude-usage-screen.json');
const READER_DIR = path.join(PROJECT_ROOT, 'data', 'usage', 'reader');
const TYPE_AFTER_MS = 7_000;
const SETTLE_MS = 4_000;
const GIVE_UP_MS = 40_000;

export interface UsageBar {
  percent: number;
  resetsAt: string | null;
}

export interface UsageScreenReading {
  readAt: string;
  session: UsageBar | null;
  week: UsageBar | null;
  /** The per-model weekly bar, when the plan has one: its name and its bar. */
  model: (UsageBar & { label: string }) | null;
  /** "Usage credits are on/off": whether going past a limit bills credits. Null when the screen didn't say. */
  creditsOn?: boolean | null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * "3pm", "Dec 1, 12pm" or "Dec 1, 11:59am", all UTC because the reader runs
 * with TZ=UTC. A bare time is today's, or tomorrow's if it has already passed;
 * a date without a year is this year's, or next year's if it has passed.
 */
export function parseResetUtc(text: string, now: Date = new Date()): string | null {
  const m = text.trim().match(/^(?:([A-Za-z]{2,})\s+(\d{1,2}),\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (!m) return null;
  let hour = Number(m[3]) % 12;
  if (m[5].toLowerCase() === 'pm') hour += 12;
  const minute = m[4] ? Number(m[4]) : 0;
  if (m[1]) {
    // The screen repaints by moving the cursor, so a letter it already drew can be
    // missing from what we read ('De 22' for 'Dec 22'); a unique start is enough.
    const word = m[1].toLowerCase();
    const matches = MONTHS.filter((mo) => mo.startsWith(word.slice(0, 3)));
    const month = matches.length === 1 ? MONTHS.indexOf(matches[0]) : -1;
    if (month < 0) return null;
    let at = Date.UTC(now.getUTCFullYear(), month, Number(m[2]), hour, minute);
    if (at < now.getTime() - 86_400_000) at = Date.UTC(now.getUTCFullYear() + 1, month, Number(m[2]), hour, minute);
    return new Date(at).toISOString();
  }
  let at = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, minute);
  if (at < now.getTime()) at += 86_400_000;
  return new Date(at).toISOString();
}

/** Terminal output with its colour and cursor codes taken out, one line per row. */
export function screenLines(raw: string): string[] {
  const text = raw
    .replace(/\x1b\[(\d*)C/g, (_m, n: string) => ' '.repeat(Number(n || 1)))
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[\]P][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b./g, '');
  return text.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
}

/**
 * The bars on the /usage screen: "Current session", "Current week (all
 * models)" and any other "Current week (<model>)". Each heading is followed by
 * a bar line ending in "NN% used" and a "Resets ..." line. The screen repaints
 * as it refreshes, so the LAST reading of each heading wins.
 */
export function parseUsageScreen(raw: string, now: Date = new Date()): UsageScreenReading | null {
  const lines = screenLines(raw);
  let session: UsageBar | null = null;
  let week: UsageBar | null = null;
  let model: (UsageBar & { label: string }) | null = null;
  for (let i = 0; i < lines.length; i++) {
    // A heading may carry a note after it ('Current session · 2x' during the holiday double-usage deal),
    // which the old end-of-line anchor read as no heading at all, so the meter kept its last reading.
    const heading = lines[i].match(/^Current (session|week)(?:\s*\(([^)]+)\))?(?:\s*·.*)?$/i);
    if (!heading) continue;
    let percent: number | null = null;
    let resetsAt: string | null = null;
    for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
      if (/^Current (session|week)/i.test(lines[j])) break;
      const pct = lines[j].match(/(\d{1,3})%\s*used/i);
      if (pct && percent === null) percent = Number(pct[1]);
      // Claude Code now adds how far into the window it is after the time ("Resets 6:20am (UTC) · 1h 31m of 5h"),
      // and the old end-of-line anchor read that as no reset at all.
      const reset = lines[j].match(/^Resets\s+(.+?)\s*\((?:UTC|GMT)\)(?:\s*·.*)?$/i);
      if (reset && resetsAt === null) resetsAt = parseResetUtc(reset[1], now);
    }
    if (percent === null) continue;
    const bar = { percent, resetsAt };
    if (heading[1].toLowerCase() === 'session') session = bar;
    else if (!heading[2] || /all models/i.test(heading[2])) week = bar;
    else model = { ...bar, label: heading[2].trim() };
  }
  if (!session && !week) return null;
  let creditsOn: boolean | null = null;
  for (const line of lines) {
    const credits = line.match(/Usage\s*credits\s*are\s*(on|off)/i);
    if (credits) creditsOn = credits[1].toLowerCase() === 'on';
  }
  return { readAt: now.toISOString(), session, week, model, creditsOn };
}

export async function readUsageScreenFile(file: string = USAGE_SCREEN_FILE): Promise<UsageScreenReading | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as UsageScreenReading;
    return typeof parsed?.readAt === 'string' && (parsed.session || parsed.week) ? parsed : null;
  } catch {
    return null;
  }
}

function hasScript(): boolean {
  return process.platform !== 'win32' && (existsSync('/usr/bin/script') || existsSync('/bin/script'));
}

let inFlight: Promise<UsageScreenReading | null> | null = null;
let lastError: string | null = null;

export function usageScreenError(): string | null {
  return lastError;
}

/** One throwaway Claude Code, /usage typed, the bars read, the program closed. Never two at once. */
export function refreshUsageScreen(): Promise<UsageScreenReading | null> {
  if (inFlight) return inFlight;
  if (!hasScript()) {
    lastError = 'this computer has no pretend terminal (script) to open Claude Code in';
    return Promise.resolve(null);
  }
  inFlight = new Promise<UsageScreenReading | null>((resolve) => {
    try { mkdirSync(READER_DIR, { recursive: true }); } catch { /* spawn will say */ }
    let out = '';
    let done = false;
    let parsedAt = 0;
    const child = spawn('script', ['-qfec', 'claude --model claude-haiku-5-5 --strict-mcp-config', '/dev/null'], {
      cwd: READER_DIR,
      env: { ...process.env, TERM: 'xterm-256color', COLUMNS: '120', LINES: '40', TZ: 'UTC' },
      stdio: ['pipe', 'pipe', 'pipe'],
      // Its own process group, so closing it takes Claude Code down with the
      // pretend terminal; killing script alone left claude running (seen
      // in the first live test, Nov 30 2026).
      detached: true,
    });
    const killGroup = (signal: NodeJS.Signals) => {
      try { if (child.pid) process.kill(-child.pid, signal); } catch { /* already gone */ }
    };
    const timers: NodeJS.Timeout[] = [];
    const finish = (reading: UsageScreenReading | null, error: string | null) => {
      if (done) return;
      done = true;
      for (const t of timers) clearTimeout(t);
      clearInterval(poll);
      lastError = error;
      try { child.stdin.write('\x1b'); child.stdin.write('\x03'); child.stdin.write('\x03'); } catch { /* already gone */ }
      setTimeout(() => killGroup('SIGTERM'), 1_000);
      setTimeout(() => killGroup('SIGKILL'), 4_000);
      resolve(reading);
    };
    child.stdout.on('data', (d: Buffer) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d: Buffer) => { out += d.toString('utf8'); });
    child.on('error', (err) => finish(null, `could not open Claude Code: ${err.message}`));
    child.on('exit', () => {
      if (!done) finish(parseUsageScreen(out), parseUsageScreen(out) ? null : 'Claude Code closed before showing its usage');
    });
    timers.push(setTimeout(() => {
      try { child.stdin.write('/usage'); } catch { /* exit handles it */ }
      timers.push(setTimeout(() => { try { child.stdin.write('\r'); } catch { /* exit handles it */ } }, 800));
    }, TYPE_AFTER_MS));
    const poll = setInterval(() => {
      const reading = parseUsageScreen(out);
      if (!reading) return;
      if (!parsedAt) parsedAt = Date.now();
      // Let it finish repainting (it refreshes, then draws the per-model bar).
      if (Date.now() - parsedAt >= SETTLE_MS) finish(reading, null);
    }, 500);
    timers.push(setTimeout(() => {
      const reading = parseUsageScreen(out);
      finish(reading, reading ? null : /trust/i.test(out) ? 'Claude Code is asking whether to trust its folder' : 'Claude Code did not show its usage in time');
    }, GIVE_UP_MS));
  })
    .then(async (reading) => {
      if (reading) {
        try {
          await fs.mkdir(path.dirname(USAGE_SCREEN_FILE), { recursive: true });
          const tmp = `${USAGE_SCREEN_FILE}.${process.pid}.tmp`;
          await fs.writeFile(tmp, JSON.stringify(reading));
          await fs.rename(tmp, USAGE_SCREEN_FILE);
        } catch { /* the reading still answers this time */ }
      }
      return reading;
    })
    .finally(() => { inFlight = null; });
  return inFlight;
}

export function usageScreenRefreshing(): boolean {
  return inFlight !== null;
}
