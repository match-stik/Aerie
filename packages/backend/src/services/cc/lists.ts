// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Lists: shopping, errands, anything with things to tick off.

import { uuid, resolveListId } from './helpers.js';
import { change, deleteById, insertRow, many, one, rowById } from './rows.js';

export function createList(params: { name: string; icon?: string; color?: string }): any {
  const id = uuid();
  const last = one<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM lists')?.m || 0;
  insertRow('lists', { id, name: params.name, icon: params.icon || null, color: params.color || null, sort_order: last + 1 });
  return rowById('lists', id);
}

/** A list and everything on it. */
export function deleteList(id: string): boolean {
  change('DELETE FROM list_items WHERE list_id = ?', id);
  return deleteById('lists', id);
}

/** The old misspelled name, still answered. */
export const deleteLst = deleteList;

/** Puts each item on the list as given; how many went on. */
export function addListItems(listId: string, items: string[], addedBy?: string): number {
  for (const item of items) insertRow('list_items', { id: uuid(), list_id: listId, text: item, added_by: addedBy || null });
  return items.length;
}

export function checkListItem(itemId: string, checked = true): boolean {
  return change('UPDATE list_items SET checked = ? WHERE id = ?', checked ? 1 : 0, itemId) > 0;
}

/** A list with its items (unticked first), by id or name; null when there's no such name. */
export function getListWithItems(listId?: string, listName?: string): any {
  const id = resolveListId(listId, listName);
  if (!id) return null;
  return { ...rowById('lists', id), items: many('SELECT * FROM list_items WHERE list_id = ? ORDER BY checked ASC, created_at', id) };
}

/** Every list in order, with how many things are on it and how many are still to tick. */
export function getAllLists(): any[] {
  return many('SELECT * FROM lists ORDER BY sort_order').map((list) => ({
    ...list,
    item_count: one<{ c: number }>('SELECT COUNT(*) AS c FROM list_items WHERE list_id = ?', list.id)!.c,
    unchecked_count: one<{ c: number }>('SELECT COUNT(*) AS c FROM list_items WHERE list_id = ? AND checked = 0', list.id)!.c,
  }));
}

/** Clears the ticked things off a list, or with `all` everything; how many went. */
export function clearListItems(listId: string, all = false): number {
  return all
    ? change('DELETE FROM list_items WHERE list_id = ?', listId)
    : change('DELETE FROM list_items WHERE list_id = ? AND checked = 1', listId);
}
