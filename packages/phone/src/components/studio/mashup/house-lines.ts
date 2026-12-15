// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Where your own Mash-up lines are kept: on this device, and in the house so the phone and the laptop roll the same
// lists. The lines themselves, and how they join the library, are in lines.ts.
import { apiFetch } from '../../../aerie';
import { applyLines, cleanLines, type OwnLines } from './lines';

const KEEP = 'aerie-studio-mashup-lines';

export function readLocalLines(): OwnLines {
  try { return cleanLines(JSON.parse(localStorage.getItem(KEEP) || '{}')); } catch { return {}; }
}

function writeLocalLines(lines: OwnLines) {
  try { localStorage.setItem(KEEP, JSON.stringify(lines)); } catch { /* private mode: still right for this visit */ }
}

// Which picked Studio subjects are not people. Kept beside your
// lines, under a key that is not a slot, so the house's existing lines store carries it with no new door: the store
// keeps any lowercase key holding a list of words. Drawer slugs, so a renamed drawer stays marked.
const ANIMALS_KEY = 'not_people';
const KEEP_ANIMALS = 'aerie-studio-mashup-animals';
/** Until you mark anyone yourself, nobody is set as not a person. */
const FIRST_ANIMALS = [] as string[];
let animalsNow: string[] = readLocalAnimals();

function cleanAnimals(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.map((x) => String(x).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40)).filter(Boolean))] : [];
}

export function readLocalAnimals(): string[] {
  try { const raw = localStorage.getItem(KEEP_ANIMALS); return raw === null ? [...FIRST_ANIMALS] : cleanAnimals(JSON.parse(raw)); } catch { return [...FIRST_ANIMALS]; }
}

async function putStore(lines: OwnLines, animals: string[]): Promise<void> {
  try {
    await apiFetch('/api/studio/mashup/lines', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines: { ...lines, [ANIMALS_KEY]: animals } }) });
  } catch { /* the house catches up on the next save */ }
}

/** Your lines and your not-people from the house, or null if the house can't answer yet (an older backend answers its page instead). */
export async function fetchHouseStore(): Promise<{ lines: OwnLines; animals: string[] | null } | null> {
  try {
    const res = await apiFetch('/api/studio/mashup/lines');
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    const body = await res.json() as { lines?: Record<string, unknown> };
    if (!body || typeof body !== 'object' || !('lines' in body)) return null;
    const raw = body.lines ?? {};
    return { lines: cleanLines(raw), animals: ANIMALS_KEY in raw ? cleanAnimals(raw[ANIMALS_KEY]) : null };
  } catch { return null; }
}

/** The lines from the house, or null if the house can't answer yet. */
export async function fetchHouseLines(): Promise<OwnLines | null> {
  return (await fetchHouseStore())?.lines ?? null;
}

/** Keep the lines here and in the house. */
export async function saveLines(lines: OwnLines): Promise<void> {
  writeLocalLines(lines);
  applyLines(lines);
  await putStore(lines, animalsNow);
}

/** Keep which subjects are not people, here and in the house. */
export async function saveAnimals(animals: string[]): Promise<void> {
  animalsNow = cleanAnimals(animals);
  try { localStorage.setItem(KEEP_ANIMALS, JSON.stringify(animalsNow)); } catch { /* private mode */ }
  await putStore(readLocalLines(), animalsNow);
}

// The house's own lines are in from the first roll, with whatever you added on this device.
applyLines(readLocalLines());
