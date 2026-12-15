// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// How a Passcode guess is marked. Greens are placed first; each yellow then
// takes one of the key's leftover copies of that letter, left to right, so a
// letter guessed twice against a key that holds it once is marked once.

export type LetterStatus = 'correct' | 'present' | 'absent';

export function scoreGuess(guess: string, target: string): LetterStatus[] {
  const marks: LetterStatus[] = Array.from(guess, () => 'absent');
  const left = new Map<string, number>();
  for (let i = 0; i < target.length; i++) {
    if (guess[i] === target[i]) marks[i] = 'correct';
    else left.set(target[i], (left.get(target[i]) ?? 0) + 1);
  }
  for (let i = 0; i < guess.length; i++) {
    if (marks[i] === 'correct') continue;
    const n = left.get(guess[i]) ?? 0;
    if (n > 0) {
      marks[i] = 'present';
      left.set(guess[i], n - 1);
    }
  }
  return marks;
}

const RANK: Record<LetterStatus | 'unused', number> = { unused: 0, absent: 1, present: 2, correct: 3 };

/** A keyboard key shows the best mark its letter has earned in any guess so far. */
export function keyStatus(key: string, guesses: string[], target: string): LetterStatus | 'unused' {
  let best: LetterStatus | 'unused' = 'unused';
  for (const guess of guesses) {
    const marks = scoreGuess(guess, target);
    for (let i = 0; i < guess.length; i++) {
      if (guess[i] === key && RANK[marks[i]] > RANK[best]) best = marks[i];
    }
  }
  return best;
}

// --- Word packs, the daily key and the stats. A pack is this game's
// world: the words it draws from.

export type PackId = 'tech' | 'night';

export interface Pack { id: PackId; name: string; words: string[] }

export const PACKS: Pack[] = [
  {
    id: 'tech', name: 'Tech',
    words: [
      'RADAR', 'PROXY', 'CACHE', 'LOGIC', 'BOARD', 'PANEL', 'DRIVE', 'PIXEL', 'FRAME', 'MACRO', 'MICRO', 'CLOUD',
      'TOKEN', 'VIRUS', 'DEBUG', 'CRASH', 'RESET', 'POWER', 'INPUT', 'STACK', 'QUEUE', 'ARRAY', 'BYTES', 'QUERY',
      'SHELL', 'LINUX', 'ADMIN', 'ROOTS', 'NODES', 'PORTS', 'GATES', 'CHIPS', 'ROUTE', 'PATCH', 'MERGE', 'FETCH',
      'PARSE', 'CLONE', 'LOGIN', 'CODEC', 'LASER', 'RELAY', 'BATCH', 'FLASH', 'GUARD', 'MOUSE', 'ALERT', 'AUDIO',
      'BLOCK', 'BUILD', 'CABLE', 'CLICK', 'DELTA', 'EMAIL', 'ERROR', 'FIBER', 'GRAPH', 'LAYER', 'MODEM', 'PHONE',
      'PRINT', 'RADIO', 'ROBOT', 'SCOPE', 'SPEED', 'STORE', 'TABLE', 'TIMER', 'TRACE', 'VIDEO',
    ],
  },
  {
    id: 'night', name: 'After dark',
    words: [
      'EMBER', 'FLAME', 'SMOKE', 'RAVEN', 'QUILL', 'STARS', 'NIGHT', 'DREAM', 'CHARM', 'SPELL', 'HAUNT', 'CROWN',
      'LUNAR', 'COMET', 'FROST', 'CRYPT', 'SHADE', 'SPARK', 'HEART', 'BLOOM', 'THORN', 'ROSES', 'WINGS', 'ASHES',
      'BLAZE', 'GLOOM', 'GLINT', 'MAGIC', 'VIGIL', 'TAROT', 'AMBER', 'OPALS', 'CLOAK', 'MISTY', 'TORCH', 'SIREN',
      'VAULT', 'ORBIT', 'GHOST', 'SWORD',
    ],
  },
];

export function packFor(id: string | null | undefined): Pack {
  return PACKS.find((p) => p.id === id) ?? PACKS[0];
}

/** The local date as YYYY-MM-DD, the daily key's seed. */
export function dayKey(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** The same word for everyone on the same day and pack, a new one tomorrow. */
export function dailyWord(pack: Pack, day: string): string {
  let h = 2166136261;
  for (const ch of `${pack.id}:${day}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return pack.words[h % pack.words.length];
}

export const MAX_GUESSES = 6;

export interface PasscodeStats {
  played: number;
  won: number;
  streak: number;
  bestStreak: number;
  /** How many wins took 1, 2 … 6 guesses. */
  spread: number[];
  /** The day of the last daily key finished, per pack. */
  dailyDone: Partial<Record<PackId, string>>;
}

export function emptyStats(): PasscodeStats {
  return { played: 0, won: 0, streak: 0, bestStreak: 0, spread: [0, 0, 0, 0, 0, 0], dailyDone: {} };
}

/** Reads saved stats, falling back to fresh ones for anything missing or broken. */
export function parseStats(raw: string | null): PasscodeStats {
  const base = emptyStats();
  if (!raw) return base;
  try {
    const s = JSON.parse(raw);
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    const spread = Array.isArray(s?.spread) && s.spread.length === MAX_GUESSES ? s.spread.map(num) : base.spread;
    const dailyDone: PasscodeStats['dailyDone'] = {};
    for (const p of PACKS) if (typeof s?.dailyDone?.[p.id] === 'string') dailyDone[p.id] = s.dailyDone[p.id];
    return { played: num(s?.played), won: num(s?.won), streak: num(s?.streak), bestStreak: num(s?.bestStreak), spread, dailyDone };
  } catch {
    return base;
  }
}

/** Stats after one finished game. `guesses` counts the guesses it took. */
export function recordGame(
  stats: PasscodeStats,
  won: boolean,
  guesses: number,
  daily?: { pack: PackId; day: string },
): PasscodeStats {
  const spread = stats.spread.slice();
  if (won && guesses >= 1 && guesses <= MAX_GUESSES) spread[guesses - 1] += 1;
  const streak = won ? stats.streak + 1 : 0;
  return {
    played: stats.played + 1,
    won: stats.won + (won ? 1 : 0),
    streak,
    bestStreak: Math.max(stats.bestStreak, streak),
    spread,
    dailyDone: daily ? { ...stats.dailyDone, [daily.pack]: daily.day } : stats.dailyDone,
  };
}

export const STATS_KEY = 'passcode_stats';
export const PACK_KEY = 'passcode_pack';
