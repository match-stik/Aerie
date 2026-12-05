// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Lines the Mash-up carries beyond the library file, kept here so regenerating library.ts from a V3 never wipes them.
//
// Two kinds. The house's own: touch lines for one person, because the list's touch slot is all about a second person.
// And yours: any line you add to any list yourself from the sheet, kept on this
// device and in the house so the phone and the laptop roll the same lists.
import { MASHUP_LIBRARY, MASHUP_SLOTS, type MashupSlot } from './library';

/** The touch group a solo picture draws from; two or more people never get it. */
export const SOLO_TOUCH_GROUP = 'on_their_own';
const SOLO_TOUCH = [
  'hand_in_own_hair', 'arms_wrapped_around_self', 'hand_resting_on_own_collarbone', 'fingertips_at_lips',
  'hugging_own_knees', 'hand_over_heart', 'tucking_hair_behind_ear', 'palm_pressed_to_window_glass',
  'chin_resting_on_hand', 'hand_at_back_of_own_neck', 'fingers_tracing_own_jaw', 'sleeve_pulled_over_hands',
];

/** The group your own lines go in, the same name in every list. */
export const OWN_GROUP = 'yours';

export type OwnLines = Partial<Record<MashupSlot, string[]>>;

/** The words as a line id: lower case, words joined the way the library joins them. */
export function lineId(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/'/g, '').trim().replace(/\s+/g, '_').slice(0, 80);
}

/** Only real slots and real, non-empty, de-duplicated lines survive a read. */
export function cleanLines(raw: unknown): OwnLines {
  const out: OwnLines = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const slot of MASHUP_SLOTS) {
    const list = (raw as Record<string, unknown>)[slot];
    if (!Array.isArray(list)) continue;
    const ids = [...new Set(list.map((x) => lineId(String(x))).filter(Boolean))];
    if (ids.length) out[slot] = ids;
  }
  return out;
}

/** Put the house's lines and yours into the library the rolls read. Safe to call again with a new set. */
export function applyLines(lines: OwnLines): void {
  MASHUP_LIBRARY.touch_connection[SOLO_TOUCH_GROUP] = [...SOLO_TOUCH];
  for (const slot of MASHUP_SLOTS) {
    const taken = new Set(Object.entries(MASHUP_LIBRARY[slot]).filter(([g]) => g !== OWN_GROUP).flatMap(([, ids]) => ids));
    const mine = (lines[slot] ?? []).filter((id) => !taken.has(id));
    if (mine.length) MASHUP_LIBRARY[slot][OWN_GROUP] = mine;
    else delete MASHUP_LIBRARY[slot][OWN_GROUP];
  }
}


// The house's own lines are in from the first roll.
applyLines({});
