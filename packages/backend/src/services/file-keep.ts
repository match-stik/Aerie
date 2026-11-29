// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
//
// Files they have said they want, whatever names them. A file dropped
// through the Inbox, or put back off the holding shelf, is kept: Clear unused
// leaves it where it is. One config row, a comma list of file ids.
import type Database from 'better-sqlite3';
import { getConfig, setConfig } from './db.js';

const KEY = 'files.kept';
const FILE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parse(value: string | null | undefined): Set<string> {
  return new Set((value || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => FILE_ID_RE.test(s)));
}

/** Mark files as kept. Anything that is not a file id is ignored. */
export function keepFiles(ids: string[]): void {
  const kept = parse(getConfig(KEY));
  let changed = false;
  for (const id of ids) {
    const k = id.toLowerCase();
    if (FILE_ID_RE.test(k) && !kept.has(k)) { kept.add(k); changed = true; }
  }
  if (changed) setConfig(KEY, [...kept].join(','));
}

/** The kept ids, read through a handle (fileIdsInUse is handed one). */
export function keptIdsFrom(db: Database.Database): Set<string> {
  const row = db.prepare('SELECT value FROM config WHERE key = ?').get(KEY) as { value: string } | undefined;
  return parse(row?.value);
}
