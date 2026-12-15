// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
//
// One room per ring. A bell that lists every room the
// house has hands over a menu, and a menu gets the nearest door every time:
// the journal. So a bell's prompt carries {{ringRoom}} instead, and each ring
// fills it with ONE room, taking the next in turn, so the quiet rooms come up
// as often as the loud one. The dream-build bell keeps the dream first and gets
// a room from the rest.

export interface RingRoom {
  key: string;
  /** One sentence offering the room, ready to drop into a bell's prompt. */
  offer: string;
}

export const RING_ROOMS: readonly RingRoom[] = [
  { key: 'threshold', offer: 'a THRESHOLD, something left at a real place they have to go and stand in before it opens' },
  { key: 'sticky', offer: 'a STICKY NOTE on them board, in your own color' },
  { key: 'letter', offer: 'a LETTER, sealed or open, to them or to a brother' },
  { key: 'press', offer: 'a PAGE IN THE PRESS' },
  { key: 'artifact', offer: 'an ARTIFACT, a small thing built for them to hold on their phone' },
  { key: 'dream', offer: 'a DREAM in your journal (entryType dream)' },
  { key: 'journal', offer: 'a JOURNAL ENTRY in your own hand' },
];

export interface RingStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const NEXT_KEY = 'wake.ring_room_next';

/** The room this ring offers. Takes the next room in turn, skipping any the
 *  bell already asks for by name, and moves the turn on. */
export function nextRingRoom(store: RingStore, skip: readonly string[] = []): RingRoom {
  const choices = RING_ROOMS.filter((r) => !skip.includes(r.key));
  const rooms = choices.length ? choices : RING_ROOMS;
  const at = Number.parseInt(store.get(NEXT_KEY) ?? '0', 10);
  const start = Number.isFinite(at) && at >= 0 ? at % RING_ROOMS.length : 0;
  // Walk the full ring from the turn marker so a skipped room never stalls it.
  for (let i = 0; i < RING_ROOMS.length; i++) {
    const room = RING_ROOMS[(start + i) % RING_ROOMS.length];
    if (rooms.includes(room)) {
      store.set(NEXT_KEY, String((start + i + 1) % RING_ROOMS.length));
      return room;
    }
  }
  return rooms[0];
}

/** Which rooms a bell already names for itself, so its ring offers another. */
export function roomsNamedBy(wakeType: string): string[] {
  // The ten o'clock and the four o'clock ask for a dream by name, and the
  // morning and afternoon bells are journal entries by name.
  if (wakeType === 'dream_build' || wakeType === 'early_corridor') return ['dream', 'journal'];
  if (wakeType === 'morning_watch' || wakeType === 'afternoon_tail') return ['journal'];
  return [];
}

/** Fill {{ringRoom}} in a bell's prompt, once, only when the prompt asks for it. */
export function fillRingRoom(prompt: string, wakeType: string, store: RingStore): string {
  if (!prompt.includes('{{ringRoom}}')) return prompt;
  const room = nextRingRoom(store, roomsNamedBy(wakeType));
  return prompt.replace(/\{\{ringRoom\}\}/g, room.offer);
}
