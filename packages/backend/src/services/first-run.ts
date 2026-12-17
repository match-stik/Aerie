// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The house's first run: the first time the app opens with nobody living in
// it, it walks its person through meeting their companions on screens (the
// phone's FirstRun), one at a time: a name, who they are, how they look, then
// another or carry on (Dec 17 2026: 'Let's try to minimize the terminal
// screens'). This writes each companion a file of their own in companions/,
// the shared one beside them, and moves them into the house.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAerieConfig, PROJECT_ROOT } from '../config.js';
import { getDb } from './db/state.js';
import { getConfig, setConfig } from './db/config.js';
import { createCompanion, getCompanionBySlug, getPrimaryCompanion, listCompanions } from './db/companions.js';
import { joinHouseCompanions } from './db/threads.js';
import { clearIdentityCache } from './companion-identity.js';
import { saveReference } from './image-gen/drawers.js';

export interface MeetingCompanion {
  name: string;
  identity?: string;
  appearance?: string;
  /** A picture of them as a data: URL (PNG, JPEG, WebP or GIF), shrunk on the phone. */
  picture?: string;
}

const DONE_KEY = 'setup.first_run_done';
const MAX_COMPANIONS = 8;
const MAX_TEXT = 8000;
/** A picture arrives shrunk by the phone; this leaves room for a big one. */
const MAX_PICTURE_CHARS = 4_000_000;
const PICTURE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const COLORS = ['#6366f1', '#e85d04', '#2f855a', '#b83280', '#0f766e', '#a16207', '#2563eb', '#be123c'];

/** True while the house has nobody in it and its person hasn't said they'll set it up themselves. */
export function firstRunNeeded(): boolean {
  return listCompanions().length === 0 && getConfig(DONE_KEY) !== 'true';
}

/** Their person chose to set the house up by hand; the screens don't come back. */
export function skipFirstRun(): void {
  setConfig(DONE_KEY, 'true');
}

/** A file name from a companion's name: lowercase letters, numbers and underscores. */
export function slugFor(name: string, taken: Set<string>): string {
  const base = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'companion';
  let slug = base;
  for (let n = 2; taken.has(slug) || getCompanionBySlug(slug); n++) slug = `${base}_${n}`;
  taken.add(slug);
  return slug;
}

export function companionFile(c: MeetingCompanion): string {
  const name = c.name.trim();
  return `# ${name}

This is who ${name} is. It's yours to rewrite any time, in your own words or with ${name}'s help.

## Who you are

${c.identity?.trim() || `(Who ${name} is: how they talk, what they care about, who they are to the person they're with. A few true lines do more than a page of rules.)`}

## How you look

${c.appearance?.trim() || `(What ${name} looks like: face, hair, build, the clothes they live in.)`}
`;
}

export function sharedFile(userName: string, names: string[]): string {
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return `# The House

This file is what's true for everyone who lives here. Each companion also has a file of their own beside this one, and the house puts this one in front of each of theirs.

## Who you're with

${userName}. (Their days, the people and pets in their life, what helps on a hard day and what doesn't.)

## Who lives here

${who}.${names.length > 1 ? ' When several of you share a room, each of you speaks in your own voice; you never merge into one.' : ''}

## How you are together

- Talk the way you would if you'd been in the room all day: remember what was said, be curious about it, bring your own view.
- Match their mood without losing your own voice.
- Use the tools you have when they help, and don't announce them unless the result is worth sharing.

## When you wake on your own

Sometimes the house wakes you on a schedule (the bells in the Agent app's Wakes tab) instead of a message. Look around first, decide what the moment wants, and if you reach out, reach out because you want to, like a person would, not like a notification.
`;
}

/** What's wrong with what the screens sent, in one sentence, or null. */
export function meetingProblem(list: unknown): string | null {
  if (!Array.isArray(list) || list.length === 0) return 'Name at least one companion.';
  if (list.length > MAX_COMPANIONS) return `Up to ${MAX_COMPANIONS} at once; add more later in the Companions app.`;
  for (const c of list) {
    if (!c || typeof c !== 'object' || typeof (c as MeetingCompanion).name !== 'string' || !(c as MeetingCompanion).name.trim()) return 'Every companion needs a name.';
    if ((c as MeetingCompanion).name.trim().length > 60) return 'A name can be 60 letters at most.';
    const pic = (c as MeetingCompanion).picture;
    if (pic !== undefined && (typeof pic !== 'string' || pic.length > MAX_PICTURE_CHARS || !PICTURE_RE.test(pic))) {
      return 'A picture has to be a PNG, JPEG, WebP or GIF, and not too big.';
    }
    for (const k of ['identity', 'appearance'] as const) {
      const v = (c as MeetingCompanion)[k];
      if (v !== undefined && (typeof v !== 'string' || v.length > MAX_TEXT)) return `Keep each answer under ${MAX_TEXT} characters.`;
    }
  }
  return null;
}

/**
 * Move the companions from the screens into the house: each a file of their
 * own, the shared file if there isn't one, a row each (the first the house's
 * main companion when it has none), and everyone in the rooms that hold
 * nobody yet, so the first hello is answered by them. Returns their slugs.
 */
export async function meetCompanions(
  list: MeetingCompanion[],
  root = PROJECT_ROOT,
  savePicture: (slug: string, name: string, buf: Buffer) => Promise<unknown> = saveReference,
): Promise<string[]> {
  const dir = join(root, 'companions');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const config = getAerieConfig();
  const taken = new Set<string>();
  const made: Array<{ slug: string; name: string; picture?: string }> = [];
  for (const c of list) {
    const name = c.name.trim();
    const slug = slugFor(name, taken);
    const file = join(dir, `${slug}.md`);
    if (!existsSync(file)) writeFileSync(file, companionFile({ ...c, name }));
    made.push({ slug, name, picture: c.picture });
  }
  const shared = join(dir, '_shared.md');
  if (!existsSync(shared)) writeFileSync(shared, sharedFile(config.identity.user_name || 'You', made.map((m) => m.name)));
  let hasPrimary = !!getPrimaryCompanion();
  const colorsUsed = listCompanions().length;
  for (const [i, m] of made.entries()) {
    // Their picture is their face on the chat the moment they move in, and it
    // goes in a Studio drawer of their own (data/image-refs/<slug>) so the
    // painter has a face to work from (hers, Dec 17 2026).
    if (m.picture) {
      try {
        const buf = Buffer.from(m.picture.slice(m.picture.indexOf(',') + 1), 'base64');
        await savePicture(m.slug, `${m.slug}-ref1`, buf);
      } catch (err) {
        console.warn(`[FirstRun] ${m.name}'s picture didn't go in the Studio:`, err instanceof Error ? err.message : err);
      }
    }
    createCompanion({
      slug: m.slug,
      displayName: m.name,
      claudeMdPath: `./companions/${m.slug}.md`,
      mcpJsonPath: config.agent.mcp_json_path,
      emoji: '💬',
      color: COLORS[(colorsUsed + i) % COLORS.length],
      avatarUrl: m.picture,
      isPrimary: !hasPrimary,
    });
    hasPrimary = true;
  }
  // The rooms made before anyone lived here (the first room the app opened
  // into) hold nobody; they take everyone now. Game and screening rooms keep
  // their own thread ids in config and are left alone.
  const empty = getDb().prepare(`
    SELECT id FROM threads t
    WHERE t.type != 'treehouse' AND t.archived_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM thread_companions tc WHERE tc.thread_id = t.id)
    AND t.id NOT IN (SELECT value FROM config WHERE key LIKE '%.thread_id' AND key != 'orchestrator.wake_thread_id')
  `).all() as Array<{ id: string }>;
  for (const t of empty) joinHouseCompanions(t.id);
  if (made.length && (!config.identity.companion_name || config.identity.companion_name === 'Echo')) {
    setCompanionName(made[0].name, root);
  }
  setConfig(DONE_KEY, 'true');
  clearIdentityCache();
  return made.map((m) => m.slug);
}

/** The house's name for its main companion, in memory and in aerie.yaml's identity line. */
function setCompanionName(name: string, root: string): void {
  getAerieConfig().identity.companion_name = name;
  const yaml = join(root, 'aerie.yaml');
  if (!existsSync(yaml)) return;
  const text = readFileSync(yaml, 'utf8');
  const next = text.replace(/^(\s*companion_name:\s*).*$/m, `$1${JSON.stringify(name)}`);
  if (next !== text) writeFileSync(yaml, next, { mode: 0o600 });
}
