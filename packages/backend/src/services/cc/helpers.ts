// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Small things every Command Center room leans on: today's date in the
// house's timezone, a fresh id, finding a pet or a list by name, and the next
// due date for something that repeats.

import crypto from 'crypto';
import { getAerieConfig } from '../../config.js';
import { todayLocal } from '../time.js';
import { one } from './rows.js';

export function today(): string {
  return todayLocal(getAerieConfig().identity.timezone);
}

export function uuid(): string {
  return crypto.randomUUID();
}

/** The id given, or the id of the one whose name matches regardless of case, or null. */
function idOrNamed(table: 'pets' | 'lists', id?: string, name?: string): string | null {
  if (id) return id;
  if (!name) return null;
  return one<{ id: string }>(`SELECT id FROM ${table} WHERE LOWER(name) = LOWER(?)`, name)?.id || null;
}

export function resolvePetId(petId?: string, petName?: string): string | null {
  return idOrNamed('pets', petId, petName);
}

export function resolveListId(listId?: string, listName?: string): string | null {
  return idOrNamed('lists', listId, listName);
}

/** How far each repeating frequency steps a date. 'as_needed' and anything unknown have no next date. */
const STEP: Record<string, (date: Date) => void> = {
  daily: (date) => date.setDate(date.getDate() + 1),
  weekly: (date) => date.setDate(date.getDate() + 7),
  monthly: (date) => date.setMonth(date.getMonth() + 1),
  quarterly: (date) => date.setMonth(date.getMonth() + 3),
  yearly: (date) => date.setFullYear(date.getFullYear() + 1),
};

/** The date one step of `frequency` after `fromDate` (YYYY-MM-DD both), or null if it doesn't repeat on its own. */
export function calculateNextDue(fromDate: string, frequency: string): string | null {
  const step = Object.hasOwn(STEP, frequency) ? STEP[frequency] : undefined;
  if (!step) return null;
  const date = new Date(fromDate);
  step(date);
  return date.toISOString().split('T')[0];
}
