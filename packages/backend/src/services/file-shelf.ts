// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
//
// The holding shelf for Clear unused. A file nothing in the house uses
// is not deleted on the tap: it moves off the file store onto this shelf, stays
// visible and can be put back, and only goes for good once it has sat here for
// SHELF_DAYS. Nothing on the shelf is served at /api/files/<id>, so a shelved
// file is out of the house the moment it moves, the way a deleted one was.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'fs';
import { join } from 'path';
import { createHash } from 'crypto';
import { PROJECT_ROOT } from '../config.js';
import { NAME_SIDECAR_EXT, displayFilename, isNameSidecar, safeDisplayName } from './file-names.js';

export const SHELF_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const FILE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STORED_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.\w+)$/i;

export interface ShelfDirs { files: string; shelf: string }
const DEFAULT_DIRS: ShelfDirs = {
  files: join(PROJECT_ROOT, 'data/files'),
  shelf: join(PROJECT_ROOT, 'data/files-shelf'),
};

type ShelfIndex = Record<string, { shelvedAt: string }>;

export interface ShelfEntry {
  fileId: string;
  filename: string;
  ext: string;
  size: number;
  shelvedAt: string;
  /** When it goes for good. */
  goesAt: string;
  /** Whole days left before it goes, never below zero. */
  daysLeft: number;
  /** The id of a file still in the house with exactly these bytes, when there
   *  is one: this is a spare copy and nothing is lost by letting it go. */
  spareOf: string | null;
  /** When the file itself was made (a move keeps its modified time). */
  madeAt: string;
}

function indexPath(dirs: ShelfDirs): string {
  return join(dirs.shelf, 'index.json');
}

function readIndex(dirs: ShelfDirs): ShelfIndex {
  try {
    const raw = JSON.parse(readFileSync(indexPath(dirs), 'utf8'));
    return raw && typeof raw === 'object' ? raw as ShelfIndex : {};
  } catch {
    return {};
  }
}

function writeIndex(dirs: ShelfDirs, index: ShelfIndex): void {
  mkdirSync(dirs.shelf, { recursive: true });
  writeFileSync(indexPath(dirs), JSON.stringify(index, null, 2));
}

/** The stored names (file and name sidecar) that belong to one id, read off the folder itself. */
function namesFor(dir: string, fileId: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => {
    const m = n.match(STORED_RE);
    return !!m && m[1].toLowerCase() === fileId.toLowerCase();
  });
}

/** Move one file (and its name) onto the shelf. False when there is nothing to move. */
export function shelveFile(fileId: string, now = new Date(), dirs: ShelfDirs = DEFAULT_DIRS): boolean {
  if (!FILE_ID_RE.test(fileId)) return false;
  const names = namesFor(dirs.files, fileId);
  if (!names.some((n) => !isNameSidecar(n.slice(n.indexOf('.'))))) return false;
  mkdirSync(dirs.shelf, { recursive: true });
  for (const n of names) renameSync(join(dirs.files, n), join(dirs.shelf, n));
  const index = readIndex(dirs);
  index[fileId] = { shelvedAt: now.toISOString() };
  writeIndex(dirs, index);
  return true;
}

/** Put a shelved file back in the house, under the same id, so anything that named it finds it again. */
export function restoreFile(fileId: string, dirs: ShelfDirs = DEFAULT_DIRS): boolean {
  if (!FILE_ID_RE.test(fileId)) return false;
  const names = namesFor(dirs.shelf, fileId);
  if (!names.length) return false;
  mkdirSync(dirs.files, { recursive: true });
  for (const n of names) renameSync(join(dirs.shelf, n), join(dirs.files, n));
  const index = readIndex(dirs);
  delete index[fileId];
  writeIndex(dirs, index);
  return true;
}

/** Gone for good, now, from the shelf only. */
export function dropShelved(fileId: string, dirs: ShelfDirs = DEFAULT_DIRS): boolean {
  if (!FILE_ID_RE.test(fileId)) return false;
  const names = namesFor(dirs.shelf, fileId);
  for (const n of names) unlinkSync(join(dirs.shelf, n));
  const index = readIndex(dirs);
  const had = fileId in index;
  delete index[fileId];
  writeIndex(dirs, index);
  return names.length > 0 || had;
}

const hashCache = new Map<string, string>();
function hashOf(path: string, size: number, mtimeMs: number): string {
  const key = `${path}:${size}:${mtimeMs}`;
  let h = hashCache.get(key);
  if (!h) {
    h = createHash('sha256').update(readFileSync(path)).digest('hex');
    hashCache.set(key, h);
  }
  return h;
}

/** Stored files in the house by size, for finding a shelved file's twin. */
function houseBySize(dirs: ShelfDirs): Map<number, Array<{ fileId: string; path: string; mtimeMs: number }>> {
  const out = new Map<number, Array<{ fileId: string; path: string; mtimeMs: number }>>();
  if (!existsSync(dirs.files)) return out;
  for (const n of readdirSync(dirs.files)) {
    const m = n.match(STORED_RE);
    if (!m || isNameSidecar(m[2])) continue;
    try {
      const st = statSync(join(dirs.files, n));
      const list = out.get(st.size) ?? [];
      list.push({ fileId: m[1], path: join(dirs.files, n), mtimeMs: st.mtimeMs });
      out.set(st.size, list);
    } catch { /* gone between the listing and the look */ }
  }
  return out;
}

/** What is on the shelf, newest first. Anything past its days is let go first. */
export function listShelf(now = new Date(), dirs: ShelfDirs = DEFAULT_DIRS): ShelfEntry[] {
  sweepShelf(now, dirs);
  const house = houseBySize(dirs);
  const index = readIndex(dirs);
  const out: ShelfEntry[] = [];
  if (!existsSync(dirs.shelf)) return out;
  for (const n of readdirSync(dirs.shelf)) {
    const m = n.match(STORED_RE);
    if (!m || isNameSidecar(m[2])) continue;
    const fileId = m[1];
    let shelvedAt = index[fileId]?.shelvedAt;
    let size = 0;
    let spareOf: string | null = null;
    let madeAt = '';
    try {
      const st = statSync(join(dirs.shelf, n));
      size = st.size;
      madeAt = new Date(st.mtimeMs).toISOString();
      // A twin is the same bytes still in the house: same size first, then the hash.
      const same = house.get(st.size);
      if (same?.length) {
        const mine = hashOf(join(dirs.shelf, n), st.size, st.mtimeMs);
        spareOf = same.find((h) => hashOf(h.path, st.size, h.mtimeMs) === mine)?.fileId ?? null;
      }
      // A file with no index line (the index was lost) counts from when it moved.
      if (!shelvedAt) shelvedAt = new Date(st.ctimeMs).toISOString();
    } catch {
      continue;
    }
    let given: string | null = null;
    try { given = safeDisplayName(readFileSync(join(dirs.shelf, `${fileId}${NAME_SIDECAR_EXT}`), 'utf8')) || null; } catch {}
    const goes = new Date(new Date(shelvedAt).getTime() + SHELF_DAYS * DAY_MS);
    out.push({
      fileId,
      filename: displayFilename(given, n),
      ext: m[2],
      size,
      shelvedAt,
      goesAt: goes.toISOString(),
      daysLeft: Math.max(0, Math.ceil((goes.getTime() - now.getTime()) / DAY_MS)),
      spareOf,
      madeAt,
    });
  }
  out.sort((a, b) => b.shelvedAt.localeCompare(a.shelvedAt));
  return out;
}

/** Let go of everything that has sat on the shelf SHELF_DAYS or more. Returns how many went. */
export function sweepShelf(now = new Date(), dirs: ShelfDirs = DEFAULT_DIRS): number {
  const index = readIndex(dirs);
  let gone = 0;
  for (const [fileId, { shelvedAt }] of Object.entries(index)) {
    if (now.getTime() - new Date(shelvedAt).getTime() >= SHELF_DAYS * DAY_MS) {
      if (dropShelved(fileId, dirs)) gone++;
    }
  }
  return gone;
}

/** The stored path of a shelved file, for looking at it before deciding. */
export function shelvedPath(fileId: string, dirs: ShelfDirs = DEFAULT_DIRS): { path: string; ext: string } | null {
  if (!FILE_ID_RE.test(fileId)) return null;
  const n = namesFor(dirs.shelf, fileId).find((x) => !isNameSidecar(x.slice(x.indexOf('.'))));
  return n ? { path: join(dirs.shelf, n), ext: n.slice(n.indexOf('.')) } : null;
}
