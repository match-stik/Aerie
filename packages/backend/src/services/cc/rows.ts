// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The few ways Command Center talks to its tables, written once so each room's
// file says what it keeps rather than how SQLite is spoken to. Table and
// column names here always come from this code, never from a caller; values
// always travel as parameters.

import { getDb } from '../db.js';

export type Row = Record<string, any>;

/** The first row a query finds, or undefined. */
export function one<T = Row>(sql: string, ...args: unknown[]): T | undefined {
  return getDb().prepare(sql).get(...args) as T | undefined;
}

/** Every row a query finds. */
export function many<T = Row>(sql: string, ...args: unknown[]): T[] {
  return getDb().prepare(sql).all(...args) as T[];
}

/** Run a statement; how many rows it changed. */
export function change(sql: string, ...args: unknown[]): number {
  return getDb().prepare(sql).run(...args).changes;
}

/** A new row from a record of column to value. */
export function insertRow(table: string, values: Row): void {
  const columns = Object.keys(values);
  change(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ...columns.map((column) => values[column]),
  );
}

/** One row by its id. */
export function rowById<T = Row>(table: string, id: unknown): T | undefined {
  return one<T>(`SELECT * FROM ${table} WHERE id = ?`, id);
}

/** Delete one row by its id; whether there was one. */
export function deleteById(table: string, id: unknown): boolean {
  return change(`DELETE FROM ${table} WHERE id = ?`, id) > 0;
}

/**
 * Update the named columns of one row, only those present in `fields` (an
 * undefined value is left alone). With `stamp`, updated_at moves to now even
 * when nothing else is given. Returns how many rows changed.
 */
export function patchRow(table: string, id: unknown, fields: Row, columns: readonly string[], stamp = true): number {
  const given = columns.filter((column) => fields[column] !== undefined);
  const sets = given.map((column) => `${column} = ?`);
  if (stamp) sets.unshift("updated_at = datetime('now')");
  if (!sets.length) return 0;
  return change(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, ...given.map((column) => fields[column]), id);
}

/** "WHERE a = ? AND b >= ?" from the conditions whose value was given (empty, zero or missing count as not); empty when none were. */
export function whereGiven(conditions: Array<[clause: string, value: unknown]>): { where: string; args: unknown[] } {
  const kept = conditions.filter(([, value]) => Boolean(value));
  return {
    where: kept.length ? 'WHERE ' + kept.map(([clause]) => clause).join(' AND ') : '',
    args: kept.map(([, value]) => value),
  };
}
