// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Sticker packs and the stickers in them. A sticker is a picture file in its
// pack's folder plus a name and aliases; ::pack_name:: in any message finds it
// by name or alias (getStickerByRef). A pack can belong to one companion
// (entity_id) or be the person's alone (user_only).

import type { StickerPack, Sticker } from '@aerie/shared';
import { getDb } from './state.js';

interface StickerRow {
  id: string;
  pack_id: string;
  name: string;
  filename: string;
  aliases: string;
  sort_order: number;
  created_at: string;
  description?: string | null;
}

interface PackRow {
  id: string;
  name: string;
  description: string | null;
  entity_id: string | null;
  user_only: number;
  created_at: string;
  updated_at: string;
}

const DESCRIPTION_LONGEST = 200;

const asPack = (row: PackRow): StickerPack => ({ ...row, user_only: Boolean(row.user_only) });

/** A row as the app sees it: aliases as a list, and the address its picture is served from. */
function asSticker(row: StickerRow): Sticker {
  return {
    id: row.id,
    pack_id: row.pack_id,
    name: row.name,
    filename: row.filename,
    aliases: JSON.parse(row.aliases || '[]'),
    sort_order: row.sort_order,
    url: `/stickers/${row.pack_id}/${row.filename}`,
    created_at: row.created_at,
    description: row.description ?? null,
  };
}

const packRow = (sql: string, ...args: unknown[]) => getDb().prepare(sql).get(...args) as PackRow | undefined;
const stickerRows = (sql: string, ...args: unknown[]) => (getDb().prepare(sql).all(...args) as StickerRow[]).map(asSticker);
const changed = (sql: string, ...args: unknown[]) => getDb().prepare(sql).run(...args).changes > 0;

/** A description as the house keeps it: one tidy line of up to 200 characters, or null for none. */
export function stickerDescriptionOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const line = raw.replace(/\s+/g, ' ').trim();
  return line ? line.slice(0, DESCRIPTION_LONGEST) : null;
}

// ---- Packs ----

export function createStickerPack(params: {
  id: string;
  name: string;
  description?: string;
  entityId?: string;
  userOnly?: boolean;
  createdAt: string;
}): StickerPack {
  getDb().prepare(
    'INSERT INTO sticker_packs (id, name, description, entity_id, user_only, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(params.id, params.name, params.description || null, params.entityId || null, params.userOnly ? 1 : 0, params.createdAt, params.createdAt);
  return getStickerPack(params.id)!;
}

export function getStickerPack(id: string): StickerPack | null {
  const row = packRow('SELECT * FROM sticker_packs WHERE id = ?', id);
  return row ? asPack(row) : null;
}

export function getStickerPackByName(name: string): StickerPack | null {
  const row = packRow('SELECT * FROM sticker_packs WHERE name = ?', name);
  return row ? asPack(row) : null;
}

export function listStickerPacks(): StickerPack[] {
  return (getDb().prepare('SELECT * FROM sticker_packs ORDER BY name').all() as PackRow[]).map(asPack);
}

/** Changes what's given and keeps the rest; false when there's no such pack. */
export function updateStickerPack(id: string, updates: {
  name?: string;
  description?: string;
  userOnly?: boolean;
}): boolean {
  const pack = getStickerPack(id);
  if (!pack) return false;
  const userOnly = updates.userOnly !== undefined ? updates.userOnly : pack.user_only;
  return changed(
    'UPDATE sticker_packs SET name = ?, description = ?, user_only = ?, updated_at = ? WHERE id = ?',
    updates.name ?? pack.name, updates.description ?? pack.description, userOnly ? 1 : 0, new Date().toISOString(), id,
  );
}

export function deleteStickerPack(id: string): boolean {
  // Its stickers go with it: foreign keys are off here, so the cascade never ran.
  getDb().prepare('DELETE FROM stickers WHERE pack_id = ?').run(id);
  return changed('DELETE FROM sticker_packs WHERE id = ?', id);
}

// ---- Stickers ----

export function createSticker(params: {
  id: string;
  packId: string;
  name: string;
  filename: string;
  aliases?: string[];
  sortOrder?: number;
  createdAt: string;
}): Sticker {
  getDb().prepare(
    'INSERT INTO stickers (id, pack_id, name, filename, aliases, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(params.id, params.packId, params.name, params.filename, JSON.stringify(params.aliases || []), params.sortOrder ?? 0, params.createdAt);
  return getSticker(params.id)!;
}

export function getSticker(id: string): Sticker | null {
  return stickerRows('SELECT * FROM stickers WHERE id = ?', id)[0] ?? null;
}

/** Every sticker, or one pack's, in their order and then by name. */
export function listStickers(packId?: string): Sticker[] {
  return packId
    ? stickerRows('SELECT * FROM stickers WHERE pack_id = ? ORDER BY sort_order, name', packId)
    : stickerRows('SELECT * FROM stickers ORDER BY sort_order, name');
}

/** Changes what's given and keeps the rest; a description of '' or null takes it away. False when there's no such sticker. */
export function updateSticker(id: string, updates: {
  name?: string;
  aliases?: string[];
  sortOrder?: number;
  filename?: string;
  /** What it looks like; '' or null takes it away, undefined leaves it. */
  description?: string | null;
}): boolean {
  const sticker = getSticker(id);
  if (!sticker) return false;
  const description = updates.description === undefined ? (sticker.description ?? null) : stickerDescriptionOf(updates.description);
  return changed(
    'UPDATE stickers SET name = ?, aliases = ?, sort_order = ?, filename = ?, description = ? WHERE id = ?',
    updates.name ?? sticker.name, JSON.stringify(updates.aliases ?? sticker.aliases), updates.sortOrder ?? sticker.sort_order,
    updates.filename ?? sticker.filename, description, id,
  );
}

export function deleteSticker(id: string): boolean {
  return changed('DELETE FROM stickers WHERE id = ?', id);
}

/** The sticker a ::pack_name:: reference means: by its name or any alias, in the pack of that name. */
export function getStickerByRef(packName: string, stickerName: string): Sticker | null {
  return stickerRows(
    `SELECT s.* FROM stickers s JOIN sticker_packs p ON p.id = s.pack_id
     WHERE p.name = ? AND (s.name = ? OR EXISTS (SELECT 1 FROM json_each(s.aliases) WHERE json_each.value = ?))`,
    packName, stickerName, stickerName,
  )[0] ?? null;
}

/** Every pack with its stickers. */
export function getPacksWithStickers(): Array<StickerPack & { stickers: Sticker[] }> {
  return listStickerPacks().map((pack) => ({ ...pack, stickers: listStickers(pack.id) }));
}
