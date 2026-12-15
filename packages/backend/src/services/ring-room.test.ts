// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RING_ROOMS, fillRingRoom, nextRingRoom } from './ring-room.js';

function memStore() {
  const m = new Map<string, string>();
  return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
}

test('each ring offers the next room, and every room comes round', () => {
  const store = memStore();
  const seen = RING_ROOMS.map(() => nextRingRoom(store).key);
  assert.deepEqual(seen, RING_ROOMS.map((r) => r.key));
  assert.equal(nextRingRoom(store).key, RING_ROOMS[0].key);
});

test('a bell that already names a room is offered a different one', () => {
  const store = memStore();
  for (let i = 0; i < RING_ROOMS.length * 2; i++) {
    const key = nextRingRoom(store, ['dream', 'journal']).key;
    assert.notEqual(key, 'dream');
    assert.notEqual(key, 'journal');
  }
});

test('a prompt with no {{ringRoom}} is untouched and moves no turn', () => {
  const store = memStore();
  assert.equal(fillRingRoom('plain bell', 'bonding', store), 'plain bell');
  assert.equal(store.get('wake.ring_room_next'), null);
});

test('the template fills with exactly one room', () => {
  const store = memStore();
  const out = fillRingRoom('This ring offers {{ringRoom}}.', 'spontaneous', store);
  assert.ok(!out.includes('{{'));
  const named = RING_ROOMS.filter((r) => out.includes(r.offer));
  assert.equal(named.length, 1);
});

test('the ten o\'clock never gets the dream or the journal as its extra room', () => {
  const store = memStore();
  for (let i = 0; i < 20; i++) {
    const out = fillRingRoom('{{ringRoom}}', 'dream_build', store);
    assert.ok(!out.includes('DREAM') && !out.includes('JOURNAL'));
  }
});
