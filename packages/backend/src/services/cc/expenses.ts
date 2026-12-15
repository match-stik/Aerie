// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Expenses: what was spent, on what, by whom, and the totals over a period.

import { today, uuid } from './helpers.js';
import { deleteById, insertRow, many, one, rowById, whereGiven } from './rows.js';

const DAY_MS = 86_400_000;
const LIST_LIMIT = 50;

export function addExpense(params: {
  amount: number;
  category?: string;
  description?: string;
  paid_by?: string;
  date?: string;
}): any {
  const id = uuid();
  insertRow('expenses', {
    id,
    amount: params.amount,
    category: params.category || 'other',
    description: params.description || null,
    paid_by: params.paid_by || null,
    date: params.date || today(),
  });
  return rowById('expenses', id);
}

/** Takes back an expense logged by mistake (there was no way to before Nov 15 2026, so a wrong entry sat in every total). */
export function deleteExpense(id: string): boolean {
  return deleteById('expenses', id);
}

export function listExpenses(params: {
  start_date?: string;
  end_date?: string;
  category?: string;
  paid_by?: string;
  limit?: number;
}): { expenses: any[]; total: number } {
  const { where, args } = whereGiven([
    ['date >= ?', params.start_date],
    ['date <= ?', params.end_date],
    ['category = ?', params.category],
    ['paid_by = ?', params.paid_by],
  ]);
  const expenses = many(`SELECT * FROM expenses ${where} ORDER BY date DESC LIMIT ?`, ...args, params.limit || LIST_LIMIT);
  const sum = one(`SELECT SUM(amount) AS total FROM expenses ${where}`, ...args);
  return { expenses, total: sum?.total || 0 };
}

/** The first day of the week (from Sunday), the year, or (for anything else) the month we're in. */
function periodStart(period: string, now: Date): string {
  if (period === 'week') {
    const sunday = new Date(now);
    sunday.setDate(sunday.getDate() - sunday.getDay());
    return sunday.toISOString().split('T')[0];
  }
  if (period === 'year') return `${now.getFullYear()}-01-01`;
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

export function getExpenseStats(period: string = 'month'): any {
  const now = new Date();
  const startDate = periodStart(period, now);
  const sum = one('SELECT SUM(amount) AS total, COUNT(*) AS count FROM expenses WHERE date >= ?', startDate);
  const days = Math.max(1, Math.round((now.getTime() - new Date(startDate).getTime()) / DAY_MS));
  return {
    period,
    startDate,
    total: sum?.total || 0,
    count: sum?.count || 0,
    dailyAverage: sum?.total ? Math.round((sum.total / days) * 100) / 100 : 0,
    byCategory: many('SELECT category, SUM(amount) AS total, COUNT(*) AS count FROM expenses WHERE date >= ? GROUP BY category ORDER BY total DESC', startDate),
    byPerson: many('SELECT paid_by, SUM(amount) AS total, COUNT(*) AS count FROM expenses WHERE date >= ? GROUP BY paid_by ORDER BY total DESC', startDate),
  };
}
