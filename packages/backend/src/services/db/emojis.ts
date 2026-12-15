// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Custom emoji and the packs they sit in. An emoji is a small picture file
// with a name and aliases, written :name: in a message; unlike a sticker its
// name is unique across every pack, and an emoji needn't be in a pack at all.

import { getDb } from './state.js';

export interface EmojiPack {
  id: string;
  name: string;
  description?: string;
  user_only: boolean;
  created_at: string;
}

export interface Emoji {
  id: string;
  name: string;
  filename: string;
  aliases: string[];
  url: string;
  pack_id: string | null;
  created_at: string;
}

interface EmojiPackRow {
  id: string;
  name: string;
  description: string | null;
  user_only: number;
  created_at: string;
}

interface EmojiRow {
  id: string;
  name: string;
  filename: string;
  aliases: string;
  pack_id: string | null;
  created_at: string;
}

/** A pack as the app sees it; an empty description is left off. */
const asPack = (row: EmojiPackRow): EmojiPack => ({
  id: row.id,
  name: row.name,
  description: row.description || undefined,
  user_only: Boolean(row.user_only),
  created_at: row.created_at,
});

/** An emoji with its aliases as a list and the address its picture is served from. */
const asEmoji = (row: EmojiRow): Emoji => ({
  id: row.id,
  name: row.name,
  filename: row.filename,
  aliases: JSON.parse(row.aliases || '[]'),
  url: `/emojis/${row.filename}`,
  pack_id: row.pack_id,
  created_at: row.created_at,
});

const packs = (sql: string, ...args: unknown[]) => (getDb().prepare(sql).all(...args) as EmojiPackRow[]).map(asPack);
const emojis = (sql: string, ...args: unknown[]) => (getDb().prepare(sql).all(...args) as EmojiRow[]).map(asEmoji);
const changed = (sql: string, ...args: unknown[]) => getDb().prepare(sql).run(...args).changes > 0;

// ---- Packs ----

export function createEmojiPack(params: {
  id: string;
  name: string;
  description?: string;
  userOnly?: boolean;
  createdAt: string;
}): EmojiPack {
  getDb().prepare('INSERT INTO emoji_packs (id, name, description, user_only, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(params.id, params.name, params.description || null, params.userOnly ? 1 : 0, params.createdAt);
  return getEmojiPack(params.id)!;
}

export function getEmojiPack(id: string): EmojiPack | null {
  return packs('SELECT * FROM emoji_packs WHERE id = ?', id)[0] ?? null;
}

/** A pack by name, matched the way pack names are kept: lowercase letters and digits only. */
export function getEmojiPackByName(name: string): EmojiPack | null {
  return packs('SELECT * FROM emoji_packs WHERE name = ?', name.toLowerCase().replace(/[^a-z0-9]/g, ''))[0] ?? null;
}

export function listEmojiPacks(): EmojiPack[] {
  return packs('SELECT * FROM emoji_packs ORDER BY name');
}

/** Changes what's given and keeps the rest; false when there's no such pack. */
export function updateEmojiPack(id: string, updates: {
  name?: string;
  description?: string;
  userOnly?: boolean;
}): boolean {
  const pack = getEmojiPack(id);
  if (!pack) return false;
  const userOnly = updates.userOnly !== undefined ? updates.userOnly : pack.user_only;
  return changed(
    'UPDATE emoji_packs SET name = ?, description = ?, user_only = ? WHERE id = ?',
    updates.name ?? pack.name, updates.description ?? pack.description ?? null, userOnly ? 1 : 0, id,
  );
}

/** A pack and every emoji in it. */
export function deleteEmojiPack(id: string): boolean {
  getDb().prepare('DELETE FROM emojis WHERE pack_id = ?').run(id);
  return changed('DELETE FROM emoji_packs WHERE id = ?', id);
}

export function getPacksWithEmojis(): (EmojiPack & { emojis: Emoji[] })[] {
  return listEmojiPacks().map((pack) => ({ ...pack, emojis: listEmojis(pack.id) }));
}

// ---- Emoji ----

export function createEmoji(params: {
  id: string;
  name: string;
  filename: string;
  aliases?: string[];
  packId?: string | null;
  createdAt: string;
}): Emoji {
  getDb().prepare('INSERT INTO emojis (id, name, filename, aliases, pack_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(params.id, params.name, params.filename, JSON.stringify(params.aliases || []), params.packId || null, params.createdAt);
  return getEmoji(params.id)!;
}

export function getEmoji(id: string): Emoji | null {
  return emojis('SELECT * FROM emojis WHERE id = ?', id)[0] ?? null;
}

/** The emoji a :name: means, by its name or any alias. */
export function getEmojiByName(name: string): Emoji | null {
  return emojis('SELECT * FROM emojis WHERE name = ? OR EXISTS (SELECT 1 FROM json_each(aliases) WHERE json_each.value = ?)', name, name)[0] ?? null;
}

/** Every emoji, or one pack's, by name. */
export function listEmojis(packId?: string): Emoji[] {
  return packId ? emojis('SELECT * FROM emojis WHERE pack_id = ? ORDER BY name', packId) : emojis('SELECT * FROM emojis ORDER BY name');
}

/** A new name or aliases; false when there's no such emoji. */
export function updateEmoji(id: string, updates: {
  name?: string;
  aliases?: string[];
}): boolean {
  const emoji = getEmoji(id);
  if (!emoji) return false;
  return changed('UPDATE emojis SET name = ?, aliases = ? WHERE id = ?', updates.name ?? emoji.name, JSON.stringify(updates.aliases ?? emoji.aliases), id);
}

export function deleteEmoji(id: string): boolean {
  return changed('DELETE FROM emojis WHERE id = ?', id);
}
