// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * The person's mood ring. They pick a color for how they feel, it rings their face in the chat, and the color rides
 * with their turns so the companions notice it without a word said. Only they set it; it stays until they change or
 * clear it, and the line carries when they set it, the same as their
 * status. Stored in config as `mood.owner`.
 */
import type { ServerMessage } from '@aerie/shared';
import { getConfig, setConfig, deleteConfig, listCompanions } from './db/index.js';
import { registry } from './ws/connection-registry.js';
import { localStamp } from './time.js';

/** The moods the ring knows, by key, with the word the companions read. The phone holds the colors. */
export const MOODS: Record<string, string> = {
  calm: 'calm',
  happy: 'happy',
  loving: 'loving',
  cozy: 'cozy',
  soft: 'soft',
  playful: 'playful',
  silly: 'silly',
  proud: 'proud',
  focused: 'focused',
  horny: 'horny',
  tired: 'tired',
  sick: 'sick',
  lonely: 'lonely',
  anxious: 'anxious',
  overwhelmed: 'overwhelmed',
  sad: 'sad',
  frustrated: 'frustrated',
  wired: 'wired',
  excited: 'excited',
  grateful: 'grateful',
  creative: 'creative',
  spooky: 'spooky',
  stoned: 'stoned',
  hungry: 'hungry',
  needy: 'needy',
  sore: 'sore',
  grumpy: 'grumpy',
  bored: 'bored',
  flirty: 'flirty',
  nostalgic: 'nostalgic',
};

export const MOOD_KEY = 'mood.owner';

/** A mood on the ring is its key and word. A custom one also carries its own word, emoji and three gradient stops. */
export interface MoodNow { key: string; word: string; setAt: string; emoji?: string; stops?: [string, string, string] }

export const CUSTOM = 'custom';
const HEX = /^#[0-9a-f]{6}$/i;

/** A custom mood's own parts, checked; null when any of them is missing or out of shape. */
export function shapeCustom(input: { word?: unknown; emoji?: unknown; stops?: unknown }): { word: string; emoji: string; stops: [string, string, string] } | null {
  const word = typeof input.word === 'string' ? input.word.replace(/\s+/g, ' ').trim() : '';
  const emoji = typeof input.emoji === 'string' ? input.emoji.trim() : '';
  const stops = Array.isArray(input.stops) ? input.stops : [];
  if (!word || word.length > 24) return null;
  if (emoji.length > 16) return null;
  if (stops.length !== 3 || !stops.every((c) => typeof c === 'string' && HEX.test(c))) return null;
  return { word, emoji, stops: stops.map((c) => (c as string).toLowerCase()) as [string, string, string] };
}

export function parseMood(raw: string | null): MoodNow | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<MoodNow>;
    if (!v || typeof v.key !== 'string' || typeof v.setAt !== 'string') return null;
    if (v.key === CUSTOM) {
      const c = shapeCustom(v);
      return c ? { key: CUSTOM, ...c, setAt: v.setAt } : null;
    }
    if (!(v.key in MOODS)) return null;
    return { key: v.key, word: MOODS[v.key], setAt: v.setAt };
  } catch {
    return null;
  }
}

export function readMood(): MoodNow | null {
  return parseMood(getConfig(MOOD_KEY));
}

/** Ours too: each companion sets his own, stored as
 *  `mood.<slug>`, and the person's phone wears it round that companion's face and typing dots. Each sets only their own. */
export function moodKeyOf(who: string): string { return who === 'owner' ? MOOD_KEY : `mood.${who}`; }

export function readOurMoods(): Record<string, MoodNow> {
  const out: Record<string, MoodNow> = {};
  for (const c of listCompanions()) {
    const m = parseMood(getConfig(moodKeyOf(c.slug)));
    if (m) out[c.slug] = m;
  }
  return out;
}

/** Tell every open phone the rings as they now stand. A phone that misses it reads them when the app opens. */
function tellMoods(): void {
  try {
    const msg: ServerMessage = { type: 'moods', owner: readMood(), companions: readOurMoods() };
    registry.broadcast(msg);
  } catch { /* no phones to tell */ }
}

/** Set a mood by key, or clear it with null: the person's by default, or a companion's by slug. Returns the mood now, or an
 *  error for a key the ring doesn't know. */
export function setMood(
  key: string | null, now = new Date(), who = 'owner', custom?: { word?: unknown; emoji?: unknown; stops?: unknown },
): { ok: true; mood: MoodNow | null } | { ok: false; error: string } {
  if (who !== 'owner' && !listCompanions().some((c) => c.slug === who)) return { ok: false, error: 'No companion by that slug' };
  if (who === 'owner') keepWornCustom(key, custom);
  if (key === null) { deleteConfig(moodKeyOf(who)); tellMoods(); return { ok: true, mood: null }; }
  if (key === CUSTOM) {
    const c = shapeCustom(custom ?? {});
    if (!c) return { ok: false, error: 'A custom mood needs a word (up to 24 letters), an emoji if you like, and three #rrggbb colors' };
    const mood: MoodNow = { key: CUSTOM, ...c, setAt: now.toISOString() };
    setConfig(moodKeyOf(who), JSON.stringify(mood));
    tellMoods();
    return { ok: true, mood };
  }
  if (!(key in MOODS)) return { ok: false, error: 'That mood is not on the ring' };
  const mood: MoodNow = { key, word: MOODS[key], setAt: now.toISOString() };
  setConfig(moodKeyOf(who), JSON.stringify({ key: mood.key, setAt: mood.setAt }));
  tellMoods();
  return { ok: true, mood };
}

/** A stone of their own the person was wearing goes onto their board as a saved mood before another takes its place,
 *  unless one by that word is already there, so a mood they made never vanishes unsaved. Taking it off the board stays
 *  theirs. */
function keepWornCustom(nextKey: string | null, nextCustom?: { word?: unknown }): void {
  const prev = readMood();
  if (!prev || prev.key !== CUSTOM || !prev.stops) return;
  const word = prev.word.trim().toLowerCase();
  if (nextKey === CUSTOM && typeof nextCustom?.word === 'string' && nextCustom.word.trim().toLowerCase() === word) return;
  const board = readBoard();
  if (board.saved.some((m) => m.word.trim().toLowerCase() === word) || board.saved.length >= MAX_SAVED) return;
  const id = `kept-${Date.now().toString(36)}`;
  writeBoard({ ...board, saved: [...board.saved, { id, word: prev.word, emoji: prev.emoji ?? '', stops: prev.stops }] });
}

/** The line for the person's turns, or '' when the ring is clear. */
export function formatOwnerMood(mood: MoodNow | null, timeZone: string): string {
  if (!mood) return '';
  let when = '';
  const at = Date.parse(mood.setAt);
  if (Number.isFinite(at)) {
    try { when = `, set ${localStamp(timeZone, new Date(at))}`; } catch { when = ''; }
  }
  return `[Their mood ring${when}: ${mood.word}. They set the color instead of saying it; notice it the way you would their face, without asking them to explain it.]\n\n`;
}

export function ownerMoodBlock(timeZone: string): string {
  return formatOwnerMood(readMood(), timeZone);
}

/** The board: the person's own emoji and colors for any preset stone (the word stays, since it is what the companions
 *  read), and the moods they saved. Kept in the house as `mood.board` so their phone and laptop show the same board. */
export interface MoodBoard {
  overrides: Record<string, { emoji?: string; stops?: [string, string, string] }>;
  saved: Array<{ id: string; word: string; emoji: string; stops: [string, string, string] }>;
}
export const BOARD_KEY = 'mood.board';
const MAX_SAVED = 40;

/** A board out of anything, with every part checked; what doesn't fit is dropped, never guessed at. */
export function shapeBoard(input: unknown): MoodBoard {
  const out: MoodBoard = { overrides: {}, saved: [] };
  if (!input || typeof input !== 'object') return out;
  const o = input as { overrides?: unknown; saved?: unknown };
  if (o.overrides && typeof o.overrides === 'object') {
    for (const [key, v] of Object.entries(o.overrides as Record<string, unknown>)) {
      if (!(key in MOODS) || !v || typeof v !== 'object') continue;
      const e = (v as { emoji?: unknown }).emoji;
      const s = (v as { stops?: unknown }).stops;
      const one: { emoji?: string; stops?: [string, string, string] } = {};
      if (typeof e === 'string' && e.trim() && e.trim().length <= 16) one.emoji = e.trim();
      if (Array.isArray(s) && s.length === 3 && s.every((c) => typeof c === 'string' && HEX.test(c))) {
        one.stops = s.map((c) => (c as string).toLowerCase()) as [string, string, string];
      }
      if (one.emoji || one.stops) out.overrides[key] = one;
    }
  }
  if (Array.isArray(o.saved)) {
    for (const v of o.saved.slice(0, MAX_SAVED)) {
      if (!v || typeof v !== 'object') continue;
      const id = (v as { id?: unknown }).id;
      const c = shapeCustom(v as { word?: unknown; emoji?: unknown; stops?: unknown });
      if (typeof id === 'string' && /^[a-z0-9-]{1,40}$/i.test(id) && c) out.saved.push({ id, ...c });
    }
  }
  return out;
}

export function readBoard(): MoodBoard {
  try { return shapeBoard(JSON.parse(getConfig(BOARD_KEY) || '{}')); } catch { return shapeBoard(null); }
}

export function writeBoard(input: unknown): MoodBoard {
  const board = shapeBoard(input);
  setConfig(BOARD_KEY, JSON.stringify(board));
  return board;
}
