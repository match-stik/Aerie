// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The scratchpad: loose notes for the day, and the page that gathers them with
// the tasks that have no project or date yet and today's events.

import { getAerieConfig } from '../../config.js';
import { today, uuid } from './helpers.js';
import { change, deleteById, insertRow, many, rowById } from './rows.js';

const NOTES_IN_ORDER = 'SELECT * FROM scratchpad_notes ORDER BY created_at ASC';

export function addScratchpadNote(text: string, created_by?: string): any {
  const id = uuid();
  insertRow('scratchpad_notes', {
    id,
    text,
    date: today(),
    created_by: created_by || getAerieConfig().command_center.default_person,
  });
  return rowById('scratchpad_notes', id);
}

export function listScratchpadNotes(): any[] {
  return many(NOTES_IN_ORDER);
}

export function updateScratchpadNote(id: string, text: string): any {
  if (!change("UPDATE scratchpad_notes SET text = ?, updated_at = datetime('now') WHERE id = ?", text, id)) {
    throw new Error('Note not found');
  }
  return rowById('scratchpad_notes', id);
}

export function deleteScratchpadNote(id: string): boolean {
  return deleteById('scratchpad_notes', id);
}

/** Empties the pad; how many notes went. */
export function clearScratchpadNotes(): number {
  return change('DELETE FROM scratchpad_notes');
}

export function getScratchpad(): any {
  const notes = many(NOTES_IN_ORDER);
  // Loose tasks: still active, in no project and on no day.
  const tasks = many(
    `SELECT t.*, p.name AS project_name FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
     WHERE t.status = 'active' AND t.project_id IS NULL AND t.date IS NULL
     ORDER BY t.sort_order ASC, t.created_at ASC`,
  );
  const events = many('SELECT * FROM events WHERE start_date = ? ORDER BY all_day DESC, start_time ASC', today());
  return { notes, tasks, events, counts: { notes: notes.length, tasks: tasks.length, events: events.length } };
}
