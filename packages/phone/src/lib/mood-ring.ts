// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The mood ring's colors. The house keeps the word (services/mood.ts); the phone keeps the color,
// tints itself with it, and remembers the last one so the tint is there before the house answers.

/** A mood: its word, the color it shows as one color, an emoji, and three stops for its gradient. `color` is the middle stop, kept for anything that
 *  wants one color. */
import { cachedBoard } from './mood-board-store';

export interface Mood { key: string; word: string; color: string; emoji: string; stops: [string, string, string] }

const mood = (key: string, word: string, emoji: string, stops: [string, string, string]): Mood =>
  ({ key, word, emoji, stops, color: stops[1] });

export const MOODS: Mood[] = [
  mood('calm', 'Calm', '🍃', ['#8fd3e8', '#6fa8dc', '#5b7fc9']),
  mood('happy', 'Happy', '☀️', ['#ffd36b', '#f5a142', '#f27a52']),
  mood('loving', 'Loving', '💗', ['#ffb3c7', '#f08fb0', '#d65f9a']),
  mood('cozy', 'Cozy', '☕', ['#e3b27a', '#c08552', '#8f5a3a']),
  mood('soft', 'Soft', '🧸', ['#f4dcd2', '#d9b8c4', '#b9a3c9']),
  mood('playful', 'Playful', '✨', ['#f29bd4', '#b07ce8', '#7d8cf0']),
  mood('silly', 'Silly', '🤪', ['#9be36b', '#f5d040', '#f2884b']),
  mood('proud', 'Proud', '🏆', ['#ffe08a', '#e0b23c', '#c2843a']),
  mood('focused', 'Focused', '🎯', ['#7fe0c2', '#3fb5a0', '#2f7f9a']),
  mood('horny', 'Horny', '🔥', ['#ff7a8a', '#d9346a', '#8e2a7a']),
  mood('tired', 'Tired', '🌙', ['#b3a9cf', '#8f88a8', '#5f5a7d']),
  mood('sick', 'Sick', '🤒', ['#c9dc8a', '#9fb86a', '#6f8f5a']),
  mood('lonely', 'Lonely', '🥀', ['#a3b8d6', '#7d8fb3', '#5a6488']),
  mood('anxious', 'Anxious', '🌀', ['#e8e07a', '#c9c24a', '#8fa04a']),
  mood('overwhelmed', 'Overwhelmed', '😵‍💫', ['#c9a0d6', '#9b6fb5', '#5f4f8a']),
  mood('sad', 'Sad', '🌧️', ['#7d9ccf', '#4a6fa5', '#33507a']),
  mood('frustrated', 'Frustrated', '😤', ['#f2884b', '#d9534f', '#a8323a']),
  mood('wired', 'Wired', '⚡', ['#a6f5e6', '#2fd3c4', '#3a8ff2']),
  mood('excited', 'Excited', '🤩', ['#ffe27a', '#ffb347', '#ff6f91']),
  mood('grateful', 'Grateful', '🥹', ['#ffd9b8', '#f2b48c', '#d98c7a']),
  mood('creative', 'Creative', '🎨', ['#7fd6f2', '#a78bfa', '#f472b6']),
  mood('spooky', 'Spooky', '👻', ['#b8a6d9', '#6d5a99', '#2e2647']),
  mood('stoned', 'Stoned', '🌿', ['#b7e08a', '#7fbf6a', '#4f8f6f']),
  mood('hungry', 'Hungry', '🍕', ['#ffd28a', '#f29a4a', '#c96a3a']),
  mood('needy', 'Needy', '🥺', ['#ffc4d6', '#f59ab8', '#c77dab']),
  mood('sore', 'Sore', '🩹', ['#f2c4a8', '#d99a86', '#a8726a']),
  mood('grumpy', 'Grumpy', '😾', ['#c9b6a0', '#9a8470', '#6b5a4c']),
  mood('bored', 'Bored', '😑', ['#c9ccd6', '#9aa0ad', '#6b7080']),
  mood('flirty', 'Flirty', '😏', ['#ffb3a7', '#f2789a', '#c2508f']),
  mood('nostalgic', 'Nostalgic', '📼', ['#e8d3a8', '#c9a77a', '#8f7a5f']),
];

/** The stones by kind, shown as plain rows in this
 *  order with no headings. Every mood is in exactly one group; mood-ring.test.ts holds that. */
export const MOOD_GROUPS: Array<{ name: string; keys: string[] }> = [
  { name: 'Bright', keys: ['happy', 'excited', 'proud', 'playful', 'silly', 'grateful', 'creative'] },
  { name: 'Cozy', keys: ['calm', 'cozy', 'soft', 'loving', 'nostalgic'] },
  { name: 'Spicy', keys: ['flirty', 'horny', 'needy'] },
  { name: 'Low', keys: ['tired', 'bored', 'lonely', 'sad', 'sick', 'sore'] },
  { name: 'Stormy', keys: ['anxious', 'overwhelmed', 'frustrated', 'grumpy', 'wired'] },
  { name: 'Everything else', keys: ['focused', 'hungry', 'stoned', 'spooky'] },
];

/** The board's groups with their moods, in order. */
export function moodGroups(): Array<{ name: string; moods: Mood[] }> {
  return MOOD_GROUPS.map((g) => ({ name: g.name, moods: g.keys.map((k) => moodByKey(k)).filter((m): m is Mood => !!m) }));
}

/** The mood's gradient across a shape, for a swatch, a dot or the big ring. */
export function moodGradient(m: Pick<Mood, 'stops'>, angle = 135): string {
  // A round stone only shows the middle of a square's diagonal, so the outer stops sit in from the corners; at 0 and
  // 100% they landed in the cut-off corners and the middle color took the stone.
  // The deep stop also sits a little early: a dark color against the dark room reads smaller than it is.
  return `linear-gradient(${angle}deg, ${m.stops[0]} 15%, ${m.stops[1]} 45%, ${m.stops[2]} 75%)`;
}

/** The mood along a bar or a button: each color holds a little of its own space before it blends, so the three read
 *  as equal thirds and the dark one isn't lost in a long muddy blend. */
export function moodBand(m: Pick<Mood, 'stops'>, angle = 90): string {
  const [a, b, c] = m.stops;
  return `linear-gradient(${angle}deg, ${a} 0%, ${a} 10%, ${b} 42%, ${b} 58%, ${c} 90%, ${c} 100%)`;
}

/** The mood all the way round a circle, the way a ring catches light. */
export function moodConic(m: Pick<Mood, 'stops'>): string {
  // Each color a third of the way round, blending into the next and back to the first, so the last one gets as
  // much ring as the others (it had half, because the first two ran twice).
  return `conic-gradient(from 200deg, ${m.stops[0]}, ${m.stops[1]} 33%, ${m.stops[2]} 67%, ${m.stops[0]})`;
}

/** The style for a face wearing a mood as its ring: the border is the gradient, the inside stays the face's own. */
export function moodRingStyle(m: Pick<Mood, 'stops'>, fill = 'var(--aerie-surface-strong)'): Record<string, string> {
  return {
    border: '2px solid transparent',
    background: `linear-gradient(${fill}, ${fill}) padding-box, ${moodConic(m)} border-box`,
  };
}

export const MOOD_CACHE_KEY = 'aerie.mood.v1';
/** The companions', by slug. They set them; the person's phone wears them. */
export const OUR_MOODS_CACHE_KEY = 'aerie.moods.ours.v1';
export const MOOD_EVENT = 'aerie-mood';

/** The preset as the person has it: their own emoji and colors over the house's, the word left alone (the house reads it). */
export function withOverride(m: Mood): Mood {
  const o = cachedBoard().overrides[m.key];
  if (!o) return m;
  const stops = o.stops ?? m.stops;
  return { ...m, emoji: o.emoji ?? m.emoji, stops, color: stops[1] };
}

export function moodByKey(key: string | null | undefined): Mood | null {
  const m = MOODS.find((x) => x.key === key);
  return m ? withOverride(m) : null;
}

/** The stones in board order (kinds together, in plain rows with no headings), as the person has them. */
export function boardMoods(): Mood[] {
  return MOOD_GROUPS.flatMap((g) => g.keys).map((k) => moodByKey(k)).filter((m): m is Mood => !!m);
}

/** A one-off mood of the person's own: their word,
 *  their emoji, their three colors. Not saved anywhere but the ring it's on. */
export const CUSTOM_KEY = 'custom';
const HEX = /^#[0-9a-f]{6}$/i;

export function customMood(word: string, emoji: string, stops: [string, string, string]): Mood {
  const s = stops.map((c) => c.toLowerCase()) as [string, string, string];
  return { key: CUSTOM_KEY, word: word.trim(), emoji: emoji.trim(), stops: s, color: s[1] };
}

/** A mood out of anything shaped like one: a key on the ring, or a custom one with its own parts. */
export function moodFromLine(v: unknown): Mood | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { key?: unknown; word?: unknown; emoji?: unknown; stops?: unknown };
  if (o.key === CUSTOM_KEY) {
    const stops = Array.isArray(o.stops) ? o.stops : [];
    if (typeof o.word !== 'string' || !o.word.trim() || stops.length !== 3 || !stops.every((c) => typeof c === 'string' && HEX.test(c))) return null;
    return customMood(o.word, typeof o.emoji === 'string' ? o.emoji : '', stops as [string, string, string]);
  }
  return typeof o.key === 'string' ? moodByKey(o.key) : null;
}

/** What goes in the phone's store for a mood: a ring key as itself, a custom one whole. */
function storeForm(m: Mood): string | { key: string; word: string; emoji: string; stops: [string, string, string] } {
  return m.key === CUSTOM_KEY ? { key: m.key, word: m.word, emoji: m.emoji, stops: m.stops } : m.key;
}
function fromStore(v: unknown): Mood | null {
  return typeof v === 'string' ? moodByKey(v) : moodFromLine(v);
}

/** The house's answer, if it is one: a mood whose key the ring knows, or a clear ring. Anything else (an old house
 *  answering with the app's own page) is undefined, so the caller keeps what it had. */
export function readMoodAnswer(body: unknown): Mood | null | undefined {
  if (!body || typeof body !== 'object' || !('mood' in body)) return undefined;
  const m = (body as { mood: unknown }).mood;
  if (m === null) return null;
  return moodFromLine(m) ?? undefined;
}

export function cachedMood(): Mood | null {
  try {
    const raw = localStorage.getItem(MOOD_CACHE_KEY);
    if (!raw) return null;
    return raw.startsWith('{') ? fromStore(JSON.parse(raw)) : moodByKey(raw);
  } catch { return null; }
}

export function cacheMood(m: Mood | null): void {
  try {
    if (m) { const f = storeForm(m); localStorage.setItem(MOOD_CACHE_KEY, typeof f === 'string' ? f : JSON.stringify(f)); }
    else localStorage.removeItem(MOOD_CACHE_KEY);
    window.dispatchEvent(new CustomEvent(MOOD_EVENT));
  } catch { /* storage off */ }
}

/** Fired to open the mood picker from wherever their avatar is. */
export const MOOD_PICK_EVENT = 'aerie-mood-pick';

/** The companions' rings out of the house's answer: slug to mood, unknown keys dropped. Undefined when the answer has none. */
export function readOurMoodsAnswer(body: unknown): Record<string, Mood> | undefined {
  if (!body || typeof body !== 'object' || !('companions' in body)) return undefined;
  const raw = (body as { companions: unknown }).companions;
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, Mood> = {};
  for (const [slug, v] of Object.entries(raw as Record<string, unknown>)) {
    const m = moodFromLine(v);
    if (m) out[slug] = m;
  }
  return out;
}

export function cachedOurMoods(): Record<string, Mood> {
  try {
    const raw = JSON.parse(localStorage.getItem(OUR_MOODS_CACHE_KEY) || '{}') as Record<string, unknown>;
    const out: Record<string, Mood> = {};
    for (const [slug, v] of Object.entries(raw)) { const m = fromStore(v); if (m) out[slug] = m; }
    return out;
  } catch { return {}; }
}

export function cacheOurMoods(moods: Record<string, Mood>): void {
  try {
    localStorage.setItem(OUR_MOODS_CACHE_KEY, JSON.stringify(Object.fromEntries(Object.entries(moods).map(([s, m]) => [s, storeForm(m)]))));
    window.dispatchEvent(new CustomEvent(MOOD_EVENT));
  } catch { /* storage off */ }
}
