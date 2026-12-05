// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Familiar's egg. A new house starts with an egg rather than a finished pet: everyone tends it (their person on
// the phone, the companions through the internal door), it hatches after a few days of warmth, and what hatches is
// shaped by the ideas everyone drops in while they wait. At hatching the ideas become a picture prompt, a small text
// file anyone can carry to whatever image generator they use, or paint in the Studio.
//
// State is one JSON value in the config table, so there is no migration and a house can start over by clearing it.

import { getConfig, setConfig } from './config.js';
import { getDb } from './state.js';

export type EggAction = 'warm' | 'turn' | 'talk';
export const EGG_ACTIONS: EggAction[] = ['warm', 'turn', 'talk'];

export interface EggIdea { who: string; text: string; at: string }
export interface EggTend { who: string; action: EggAction; at: string }

export interface FamiliarEgg {
  stage: 'egg' | 'hatched';
  /** 0 to 100; it hatches at 100. */
  warmth: number;
  ideas: EggIdea[];
  /** The most recent tends, newest first. */
  tends: EggTend[];
  hatchedAt: string | null;
  /** The picture prompt written at hatching from the ideas. */
  prompt: string | null;
  /** Its picture once someone gives it one: a gallery or file URL. */
  picture: string | null;
}

const KEY = 'familiar.egg';

/** Warmth one tend gives, and the most a single day can add. Three days of tending hatch it; nobody can rush it in
 *  an afternoon, and a day with only one or two tends still moves it along. */
export const WARMTH_PER_TEND = 14;
export const WARMTH_PER_DAY = 35;
const MAX_IDEAS = 20;
const MAX_IDEA_CHARS = 140;
const KEEP_TENDS = 30;

function fresh(): FamiliarEgg {
  return { stage: 'egg', warmth: 0, ideas: [], tends: [], hatchedAt: null, prompt: null, picture: null };
}

/** A house that already had a pet before the egg existed keeps it: anything renamed, bonded or visited counts as
 *  long since hatched, so nobody's familiar turns back into an egg. */
function alreadyHasAPet(): boolean {
  try {
    const row = getDb().prepare('SELECT name, bond, visits FROM virtual_pet WHERE id = ?').get('primary') as { name: string; bond: number; visits: number } | undefined;
    return Boolean(row && (row.name !== 'Pet' || row.bond > 12 || row.visits > 1));
  } catch { return false; }
}

export function getEgg(): FamiliarEgg {
  const raw = getConfig(KEY);
  if (raw) {
    try { return { ...fresh(), ...(JSON.parse(raw) as Partial<FamiliarEgg>) }; } catch { /* a bad value starts over below */ }
  }
  const egg = fresh();
  if (alreadyHasAPet()) { egg.stage = 'hatched'; egg.warmth = 100; egg.hatchedAt = new Date().toISOString(); }
  saveEgg(egg);
  return egg;
}

function saveEgg(egg: FamiliarEgg): void {
  setConfig(KEY, JSON.stringify(egg));
}

/** How much warmth today's tends have already given, by the house's UTC day. */
function warmthToday(egg: FamiliarEgg, now: Date): number {
  const day = now.toISOString().slice(0, 10);
  return egg.tends.filter((t) => t.at.slice(0, 10) === day).length * WARMTH_PER_TEND;
}

export class EggError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** One tend from someone (their person's slug or a companion's). Returns the egg and whether this tend hatched it. */
export function tendEgg(who: string, action: EggAction, now = new Date()): { egg: FamiliarEgg; hatched: boolean; gave: number } {
  if (!EGG_ACTIONS.includes(action)) throw new EggError(`action must be one of ${EGG_ACTIONS.join(', ')}`);
  const egg = getEgg();
  if (egg.stage === 'hatched') throw new EggError('It has already hatched.', 409);
  const room = Math.max(0, WARMTH_PER_DAY - warmthToday(egg, now));
  const gave = Math.min(WARMTH_PER_TEND, room, 100 - egg.warmth);
  egg.warmth = Math.min(100, egg.warmth + gave);
  egg.tends = [{ who, action, at: now.toISOString() }, ...egg.tends].slice(0, KEEP_TENDS);
  let hatched = false;
  if (egg.warmth >= 100) {
    egg.stage = 'hatched';
    egg.hatchedAt = now.toISOString();
    egg.prompt = critterPrompt(egg.ideas);
    hatched = true;
  }
  saveEgg(egg);
  return { egg, hatched, gave };
}

export function addEggIdea(who: string, text: string, now = new Date()): FamiliarEgg {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, MAX_IDEA_CHARS);
  if (!clean) throw new EggError('An idea needs some words.');
  const egg = getEgg();
  if (egg.stage === 'hatched') throw new EggError('It has already hatched.', 409);
  if (egg.ideas.length >= MAX_IDEAS) throw new EggError(`The egg holds ${MAX_IDEAS} ideas; take one out first.`);
  egg.ideas = [...egg.ideas, { who, text: clean, at: now.toISOString() }];
  saveEgg(egg);
  return egg;
}

export function removeEggIdea(index: number): FamiliarEgg {
  const egg = getEgg();
  if (egg.stage === 'hatched') throw new EggError('It has already hatched.', 409);
  if (!Number.isInteger(index) || index < 0 || index >= egg.ideas.length) throw new EggError('No idea at that place.', 404);
  egg.ideas = egg.ideas.filter((_, i) => i !== index);
  saveEgg(egg);
  return egg;
}

/** Give the hatched familiar its picture, or take it away with null. */
export function setFamiliarPicture(url: string | null): FamiliarEgg {
  const egg = getEgg();
  if (url !== null && !/^(\/api\/|https:\/\/)/.test(url)) throw new EggError('A picture is a house file or an https address.');
  egg.picture = url;
  saveEgg(egg);
  return egg;
}

/** Replace the hatch prompt, after it has been written up in the house's own words. */
export function setEggPrompt(prompt: string): FamiliarEgg {
  const egg = getEgg();
  if (egg.stage !== 'hatched') throw new EggError('It has not hatched yet.', 409);
  const clean = prompt.trim().slice(0, 4000);
  if (!clean) throw new EggError('A prompt needs some words.');
  egg.prompt = clean;
  saveEgg(egg);
  return egg;
}

/** Back to a fresh egg, for a house that wants to hatch a new one. */
export function resetEgg(): FamiliarEgg {
  const egg = fresh();
  saveEgg(egg);
  return egg;
}

/** The picture prompt the ideas add up to. Deliberately plain, so it works pasted into any image generator. */
export function critterPrompt(ideas: EggIdea[]): string {
  const said = ideas.map((i) => i.text.replace(/[.\s]+$/, '')).filter(Boolean);
  const what = said.length
    ? `It is ${said.join('; ')}.`
    : 'Nobody said what it should be, so it is a surprise: a small, friendly creature nobody has seen before.';
  return [
    'A newly hatched familiar, small and friendly, just out of its egg, with a little of the eggshell still beside it.',
    what,
    'One creature, the whole body in view, sitting in a cozy spot, looking at the viewer with curious eyes.',
    'Soft warm light, gentle shadows, rich detail, no text, no words, no people.',
  ].join(' ');
}

/** The prompt as a small text file to download and carry to any generator. */
export function critterPromptFile(egg: FamiliarEgg): string {
  const prompt = egg.prompt ?? critterPrompt(egg.ideas);
  const lines = [
    'Familiar picture prompt',
    '',
    'Paste the paragraph below into any image generator. Square or portrait both work.',
    '',
    prompt,
    '',
  ];
  if (egg.ideas.length) {
    lines.push('The ideas it came from:', ...egg.ideas.map((i) => `- ${i.text} (${i.who})`), '');
  }
  return lines.join('\n');
}
