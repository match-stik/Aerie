// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Calendar events.

import { today, uuid } from './helpers.js';
import { deleteById, insertRow, many, patchRow, rowById } from './rows.js';

export interface CcEvent {
  id: string;
  title: string;
  description: string | null;
  start_date: string;
  start_time: string | null;
  end_date: string | null;
  end_time: string | null;
  all_day: number;
  category: string;
  color: string | null;
  recurrence: string | null;
  reminder_minutes: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** How far ahead the calendar reads when no end is asked for. */
const DEFAULT_SPAN_DAYS = 30;

export function addEvent(params: {
  title: string;
  start_date: string;
  start_time?: string;
  end_date?: string;
  end_time?: string;
  all_day?: boolean;
  description?: string;
  category?: string;
  color?: string;
  recurrence?: string;
  reminder_minutes?: number;
  created_by?: string;
}): CcEvent {
  const id = uuid();
  insertRow('events', {
    id,
    title: params.title,
    description: params.description || null,
    start_date: params.start_date,
    start_time: params.start_time || null,
    end_date: params.end_date || null,
    end_time: params.end_time || null,
    all_day: params.all_day ? 1 : 0,
    category: params.category || 'default',
    color: params.color || null,
    recurrence: params.recurrence || null,
    reminder_minutes: params.reminder_minutes ?? null,
    created_by: params.created_by || null,
  });
  return rowById<CcEvent>('events', id)!;
}

/** The events starting between two days: today and thirty days on, by default. */
export function listEvents(params: {
  start_date?: string;
  end_date?: string;
  category?: string;
}): CcEvent[] {
  const from = params.start_date || today();
  const to = params.end_date || new Date(Date.now() + DEFAULT_SPAN_DAYS * 86_400_000).toISOString().split('T')[0];
  const args: unknown[] = [from, to];
  let where = 'start_date >= ? AND start_date <= ?';
  if (params.category) {
    where += ' AND category = ?';
    args.push(params.category);
  }
  return many<CcEvent>(`SELECT * FROM events WHERE ${where} ORDER BY start_date, start_time`, ...args);
}

const EDITABLE = ['title', 'description', 'start_date', 'start_time', 'end_date', 'end_time', 'all_day', 'category', 'color', 'recurrence', 'reminder_minutes'] as const;

export function updateEvent(id: string, updates: Partial<{
  title: string;
  description: string;
  start_date: string;
  start_time: string;
  end_date: string;
  end_time: string;
  all_day: boolean;
  category: string;
  color: string;
  recurrence: string;
  reminder_minutes: number;
}>): boolean {
  const fields: Record<string, unknown> = { ...updates };
  if (updates.all_day !== undefined) fields.all_day = updates.all_day ? 1 : 0;
  return patchRow('events', id, fields, EDITABLE) > 0;
}

export function deleteEvent(id: string): boolean {
  return deleteById('events', id);
}
