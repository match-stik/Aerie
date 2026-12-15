// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Care entries: one reading a day per person per kind of care (water, meds,
// sleep and so on). Saying it again the same day fills in what was given and
// keeps what wasn't.

import { getAerieConfig } from '../../config.js';
import { today, uuid } from './helpers.js';
import { deleteById, many, one, change } from './rows.js';

export interface CareEntry {
  id: string;
  date: string;
  person: string;
  category: string;
  value: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export function upsertCareEntry(params: {
  id?: string;
  date?: string;
  person?: string;
  category: string;
  value?: string;
  note?: string;
}): CareEntry {
  const date = params.date || today();
  const person = params.person || getAerieConfig().command_center.default_person;
  change(
    `INSERT INTO care_entries (id, date, person, category, value, note) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(date, person, category) DO UPDATE SET
       value = COALESCE(excluded.value, value),
       note = COALESCE(excluded.note, note),
       updated_at = datetime('now')`,
    params.id || uuid(), date, person, params.category, params.value || null, params.note || null,
  );
  return one<CareEntry>('SELECT * FROM care_entries WHERE date = ? AND person = ? AND category = ?', date, person, params.category)!;
}

/** A day's entries, for one person or everyone. */
export function getCareEntries(date: string, person?: string): CareEntry[] {
  return person
    ? many<CareEntry>('SELECT * FROM care_entries WHERE date = ? AND person = ? ORDER BY category', date, person)
    : many<CareEntry>('SELECT * FROM care_entries WHERE date = ? ORDER BY person, category', date);
}

/** One person's entries from the last `days` days, newest first. */
export function getCareHistory(person: string, days = 7): CareEntry[] {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  return many<CareEntry>('SELECT * FROM care_entries WHERE person = ? AND date >= ? ORDER BY date DESC, category', person, since);
}

export function deleteCareEntry(id: string): boolean {
  return deleteById('care_entries', id);
}
