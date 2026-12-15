// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The board: the person's own emoji and colors for any preset stone, and the moods they saved. The house keeps it
// (GET/PUT /api/mood/board) so their phone and laptop agree; the phone keeps a copy so the board is right before the
// house answers, and so it still works on a house that hasn't restarted onto the board yet.
import { apiFetch } from '../aerie';

import { cacheBoard, cachedBoard, shapeBoard, type MoodBoard } from './mood-board-store';
export * from './mood-board-store';

/** The house's board, cached; the cached one when the house has none yet (an older house answers with the app page). */
export async function loadBoard(): Promise<MoodBoard> {
  try {
    const r = await apiFetch('/api/mood/board');
    const body = r.ok ? await r.json().catch(() => undefined) : undefined;
    if (body && typeof body === 'object' && 'board' in body) {
      const fromHouse = shapeBoard((body as { board: unknown }).board);
      const local = cachedBoard();
      // A board made on this phone before the house learned to keep one goes up once instead of being lost.
      const houseEmpty = !fromHouse.saved.length && !Object.keys(fromHouse.overrides).length;
      if (houseEmpty && (local.saved.length || Object.keys(local.overrides).length)) { await saveBoard(local); return local; }
      cacheBoard(fromHouse);
      return fromHouse;
    }
  } catch { /* offline: the copy */ }
  return cachedBoard();
}

/** Keep the board here at once and send it to the house; true when the house took it. */
export async function saveBoard(b: MoodBoard): Promise<boolean> {
  cacheBoard(b);
  try {
    const r = await apiFetch('/api/mood/board', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ board: b }) });
    const body = r.ok ? await r.json().catch(() => undefined) : undefined;
    return !!(body && typeof body === 'object' && 'board' in body);
  } catch { return false; }
}

export function newSavedId(): string {
  return `m${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}
