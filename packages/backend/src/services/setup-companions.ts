// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The companions the setup wizard asked about, registered on the house's first
// start. The wizard can't reach the database (it doesn't exist until the house
// runs), so it writes each companion's file to companions/<slug>.md and a short
// list beside them, companions/setup.json; this reads the list once, adds
// whoever isn't in the house yet, and renames the list so a companion deleted
// later in the Companions app never comes back on a restart (Dec 17 2026: a
// new house shouldn't need a hand-made CLAUDE.md before it can start).
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createCompanion, getCompanionBySlug, getPrimaryCompanion } from './db/companions.js';

export interface SetupCompanion {
  slug: string;
  name: string;
  emoji?: string;
  color?: string;
}

const SLUG_RE = /^[a-z0-9_]{1,40}$/;

/** The list the wizard wrote, cleaned; a malformed entry is skipped, never guessed at. */
export function readSetupList(raw: string): SetupCompanion[] {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  const list = Array.isArray(parsed) ? parsed : (parsed as { companions?: unknown })?.companions;
  if (!Array.isArray(list)) return [];
  const out: SetupCompanion[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const { slug, name, emoji, color } = item as Record<string, unknown>;
    if (typeof slug !== 'string' || !SLUG_RE.test(slug) || seen.has(slug)) continue;
    if (typeof name !== 'string' || !name.trim()) continue;
    seen.add(slug);
    out.push({
      slug,
      name: name.trim().slice(0, 60),
      emoji: typeof emoji === 'string' && emoji.trim() ? emoji.trim().slice(0, 16) : undefined,
      color: typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : undefined,
    });
  }
  return out;
}

/**
 * Register the wizard's companions once. Returns the slugs added. The first
 * one becomes the house's main companion when it has none yet.
 */
export function seedSetupCompanions(companionsDir: string, mcpJsonPath: string): string[] {
  const listPath = join(companionsDir, 'setup.json');
  if (!existsSync(listPath)) return [];
  const list = readSetupList(readFileSync(listPath, 'utf8'));
  const added: string[] = [];
  let hasPrimary = !!getPrimaryCompanion();
  for (const c of list) {
    if (getCompanionBySlug(c.slug)) continue;
    const file = join(companionsDir, `${c.slug}.md`);
    if (!existsSync(file)) continue;
    createCompanion({
      slug: c.slug,
      displayName: c.name,
      claudeMdPath: `./companions/${c.slug}.md`,
      mcpJsonPath,
      emoji: c.emoji,
      color: c.color,
      isPrimary: !hasPrimary,
    });
    hasPrimary = true;
    added.push(c.slug);
  }
  renameSync(listPath, join(companionsDir, 'setup.done.json'));
  return added;
}
