// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Daily wins: one line a day for each person, said again to replace it.

import { getAerieConfig } from '../../config.js';
import { today, uuid } from './helpers.js';
import { change, many, one } from './rows.js';

export function upsertDailyWin(params: { text: string; who?: string; date?: string }): any {
  const date = params.date || today();
  const who = (params.who || getAerieConfig().command_center.default_person).toLowerCase();
  change(
    'INSERT INTO daily_wins (id, date, who, text) VALUES (?, ?, ?, ?) ON CONFLICT(date, who) DO UPDATE SET text = excluded.text',
    uuid(), date, who, params.text,
  );
  return one('SELECT * FROM daily_wins WHERE date = ? AND who = ?', date, who);
}

export function getDailyWins(date?: string): any[] {
  return many('SELECT * FROM daily_wins WHERE date = ?', date || today());
}
