// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The way back through the memory map. Following a link remembers where you came
// from; stepping back remembers where you were, so you can go forward again. Closing forgets both.

export interface Trail { back: string[]; ahead: string[] }
export const EMPTY_TRAIL: Trail = { back: [], ahead: [] };
const KEEP = 40;

/** Moving from one memory to another by choice: a tap or a link. Closing (to is null) clears the trail. */
export function visit(trail: Trail, from: string | null, to: string | null): Trail {
  if (!to) return EMPTY_TRAIL;
  if (!from || from === to) return trail;
  return { back: [...trail.back, from].slice(-KEEP), ahead: [] };
}

/** One step back along the way you came, or null at the start. */
export function stepBack(trail: Trail, current: string | null): { trail: Trail; to: string } | null {
  const to = trail.back[trail.back.length - 1];
  if (!to || !current) return null;
  return { to, trail: { back: trail.back.slice(0, -1), ahead: [current, ...trail.ahead].slice(0, KEEP) } };
}

/** One step forward again after stepping back, or null at the end. */
export function stepAhead(trail: Trail, current: string | null): { trail: Trail; to: string } | null {
  const to = trail.ahead[0];
  if (!to || !current) return null;
  return { to, trail: { back: [...trail.back, current].slice(-KEEP), ahead: trail.ahead.slice(1) } };
}

/** Drop memories a filter has taken off the map, so a step never lands on nothing. */
export function keepOnMap(trail: Trail, onMap: (key: string) => boolean): Trail {
  const back = trail.back.filter(onMap), ahead = trail.ahead.filter(onMap);
  return back.length === trail.back.length && ahead.length === trail.ahead.length ? trail : { back, ahead };
}
