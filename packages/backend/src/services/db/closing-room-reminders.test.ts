// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A reminder still waiting in a room that closes goes to the home thread
// instead of vanishing with the room or firing into it unseen.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { loadConfig } = await import('../../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'closing-')), 'none.yaml'));
const { initDb } = await import('./init.js');
const { getDb } = await import('./state.js');
const { setConfig } = await import('./config.js');
const { createThread, archiveThread, deleteThread } = await import('./threads.js');
const { createTimer } = await import('./timers.js');
const { createTrigger } = await import('./triggers.js');
initDb(':memory:');

const at = '2026-12-24T12:00:00.000Z';
function fresh(home = 'home'): void {
  for (const t of ['timers', 'triggers', 'threads']) getDb().prepare(`DELETE FROM ${t}`).run();
  for (const id of ['home', 'side', 'older']) createThread({ id, name: id, type: 'named', createdAt: at });
  getDb().prepare("UPDATE threads SET last_activity_at = '2026-12-01T00:00:00.000Z' WHERE id = 'older'").run();
  setConfig('orchestrator.wake_thread_id', home);
  createTimer({ id: 'waiting', label: 'Ham', fireAt: at, threadId: 'side', createdAt: at });
  createTimer({ id: 'done', label: 'Tea', fireAt: at, threadId: 'side', createdAt: at });
  getDb().prepare("UPDATE timers SET status = 'fired' WHERE id = 'done'").run();
  createTrigger({ id: 'trig', kind: 'impulse', label: 'Hello', conditions: [], threadId: 'side', createdAt: at });
}
const room = (table: string, id: string) =>
  (getDb().prepare(`SELECT thread_id FROM ${table} WHERE id = ?`).get(id) as { thread_id: string } | undefined)?.thread_id;

test('deleting a room hands its waiting reminder and trigger to the home thread', () => {
  fresh();
  deleteThread('side');
  assert.equal(room('timers', 'waiting'), 'home');
  assert.equal(room('triggers', 'trig'), 'home');
  assert.equal(room('timers', 'done'), undefined, 'a finished one goes with the room');
});

test('archiving a room does the same, and its finished ones stay with it', () => {
  fresh();
  archiveThread('side', at);
  assert.equal(room('timers', 'waiting'), 'home');
  assert.equal(room('triggers', 'trig'), 'home');
  assert.equal(room('timers', 'done'), 'side');
});

test('with no home thread, or when the home thread is the one closing, they go to the latest open conversation', () => {
  fresh('');
  deleteThread('side');
  assert.equal(room('timers', 'waiting'), 'home');
  fresh('side');
  archiveThread('side', at);
  assert.equal(room('timers', 'waiting'), 'home');
});

test('when no other room is open, archiving leaves them where they are', () => {
  fresh('side');
  getDb().prepare("UPDATE threads SET archived_at = ? WHERE id != 'side'").run(at);
  archiveThread('side', at);
  assert.equal(room('timers', 'waiting'), 'side');
});
