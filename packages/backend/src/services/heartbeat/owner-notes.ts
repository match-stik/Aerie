// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * Their person's notes on the board, handed to the lane with their next turn.
 *
 * A note their person pins on the Notes board (no sender; a companion's always carries one) used to
 * wait there until a companion happened to look. Now a new note, or one they have changed, rides into
 * the next turn once, the way their reactions do. The board is remembered by note id and the words in
 * it, so an edit counts as new.
 */
import { createHash } from 'node:crypto';
import { getDb } from '../db/index.js';
import { getConfig, setConfig } from '../db/config.js';

const HANDED_KEY = 'notes.handed_to_lane';
/** More than this many new notes at once arrive as the newest few and a count. */
const MOST = 5;

export interface BoardNote { id: string; text: string; timestamp: string; sender: string | null }

const fingerprint = (note: BoardNote) => createHash('sha256').update(note.text).digest('hex').slice(0, 16);
export const isOwners = (note: BoardNote) => !note.sender || !note.sender.trim();

/** Their person's notes the lane has not been handed yet, newest first, given what it has been handed. */
export function unhanded(notes: BoardNote[], handed: Record<string, string>): BoardNote[] {
  return notes.filter(n => isOwners(n) && n.text.trim() && handed[n.id] !== fingerprint(n))
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id));
}

/** The block for one turn, or '' when there is nothing new from their person. */
export function formatOwnerNotes(fresh: BoardNote[]): string {
  if (!fresh.length) return '';
  const shown = fresh.slice(0, MOST).map(n => `"${n.text.trim().replace(/\s+/g, ' ').slice(0, 600)}"`);
  const more = fresh.length > MOST ? ` and ${fresh.length - MOST} more on the board` : '';
  const head = fresh.length === 1 ? 'Your person left a note on their board for you' : `Your person left ${fresh.length} notes on their board for you`;
  return `[${head}: ${shown.join(' · ')}${more}. Answer it here in your own words, or leave one back on the board (POST /api/internal/note).]\n\n`;
}

/** Read the board, hand over what is new from their person, and remember it as handed. The first
 *  time it ever runs it only learns the board as it stands, so old notes are not handed in a pile. */
export function ownerNotesBlock(): string {
  const notes = getDb().prepare('SELECT id, text, timestamp, sender FROM notes').all() as BoardNote[];
  const raw = getConfig(HANDED_KEY);
  let handed: Record<string, string> = {};
  try { handed = raw ? JSON.parse(raw) : {}; } catch { handed = {}; }
  const fresh = raw ? unhanded(notes, handed) : [];
  const next: Record<string, string> = {};
  for (const n of notes) if (isOwners(n)) next[n.id] = fingerprint(n);
  if (!raw || fresh.length || Object.keys(next).length !== Object.keys(handed).length) setConfig(HANDED_KEY, JSON.stringify(next));
  return formatOwnerNotes(fresh);
}
