// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Countdowns: a date to look forward to, and how many days are left.

import { today, uuid } from './helpers.js';
import { deleteById, insertRow, many, rowById } from './rows.js';

const DAY_MS = 86_400_000;

export function addCountdown(params: { title: string; target_date: string; emoji?: string; color?: string }): any {
  const id = uuid();
  insertRow('countdowns', {
    id,
    title: params.title,
    target_date: params.target_date,
    emoji: params.emoji || null,
    color: params.color || null,
  });
  return rowById('countdowns', id);
}

/** Every countdown, soonest first, each with days_until (negative once it has passed). */
export function listCountdowns(): any[] {
  const from = new Date(today()).getTime();
  return many('SELECT * FROM countdowns ORDER BY target_date').map((row) => ({
    ...row,
    days_until: Math.round((new Date(row.target_date).getTime() - from) / DAY_MS),
  }));
}

export function deleteCountdown(id: string): boolean {
  return deleteById('countdowns', id);
}
