// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { collectCodexMcpStatus, notificationBelongsToCodexThread } from './codex-daemon.js';

test('Codex activity follows the subscribed thread across provider turns', () => {
  const threadId = 'thread-live';

  assert.equal(notificationBelongsToCodexThread({
    threadId,
    turnId: 'turn-that-was-already-running',
  }, threadId), true);
  assert.equal(notificationBelongsToCodexThread({
    threadId,
    turnId: 'turn-returned-by-latest-start',
  }, threadId), true);
});

test('Codex activity from another thread cannot rearm this turn', () => {
  assert.equal(notificationBelongsToCodexThread({
    threadId: 'thread-other',
    turnId: 'turn-other',
  }, 'thread-live'), false);
  assert.equal(notificationBelongsToCodexThread({}, 'thread-live'), false);
  assert.equal(notificationBelongsToCodexThread({ threadId: 'thread-live' }, null), false);
});

test('a stale persisted thread scope falls back to the live daemon-wide MCP catalog', async () => {
  const calls: Record<string, unknown>[] = [];
  const rows = await collectCodexMcpStatus(async (params) => {
    calls.push(params);
    if (params.threadId) {
      return { error: { message: `thread not found: ${params.threadId}` } };
    }
    return {
      result: {
        data: [{
          name: 'codex_apps',
          serverInfo: { name: 'plugin-runtime', version: '1' },
          tools: {},
          authStatus: 'bearerToken',
        }],
        nextCursor: null,
      },
    };
  }, 'thread-from-before-restart');

  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'codex_apps');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].threadId, 'thread-from-before-restart');
  assert.equal('threadId' in calls[1], false, 'the retry must ask the daemon itself, not repeat the stale scope');
});

test('an MCP read error unrelated to thread attachment is not disguised by a fallback', async () => {
  let calls = 0;
  await assert.rejects(
    collectCodexMcpStatus(async () => {
      calls++;
      return { error: { message: 'transport unavailable' } };
    }, 'thread-live'),
    /transport unavailable/,
  );
  assert.equal(calls, 1);
});

test('a disconnect on the last poll recovers only the exact completed turn, without replay', async () => {
  const { pollCodexTurn } = await import('./codex-daemon.js');
  const closed = new Error('Connection closed');
  const lost = async () => { throw closed; };
  const saved = (id = 'turn', status = 'completed', threadId = 'room') => ({
    result: { thread: { id: threadId, turns: [{ id, status, items: [
      { type: 'agentMessage', phase: 'final_answer', text: 'Here.' },
    ] }] } },
  });
  const reply = saved();
  let attempts = 0;
  const recover = async () => { attempts++; return reply; };
  assert.equal(await pollCodexTurn(async () => reply, recover, 'room', 'turn'), reply);
  assert.equal(attempts, 0);
  assert.equal(await pollCodexTurn(lost, recover, 'room', 'turn'), reply);
  assert.equal(attempts, 1);
  for (const other of [saved('other'), saved('turn', 'inProgress'), saved('turn', 'completed', 'other'), {}]) {
    await assert.rejects(pollCodexTurn(lost, async () => other, 'room', 'turn'), closed);
  }
  await assert.rejects(pollCodexTurn(lost, recover, 'room', null), closed);
  await assert.rejects(pollCodexTurn(async () => { throw new Error('unrelated'); }, recover, 'room', 'turn'), /unrelated/);
  assert.equal(attempts, 1);
});

test('an interrupted read right as a turn finishes is not the end of it; one that holds is', async () => {
  const { codexTurnIsOver } = await import('./codex-daemon.js');
  // Dec 28 2026: the read came back interrupted 24 to 52 ms after the reply was finished.
  assert.equal(codexTurnIsOver('interrupted', 1000, 1000), false);
  assert.equal(codexTurnIsOver('interrupted', 1000, 1300), false);
  assert.equal(codexTurnIsOver('completed', null, 1600), false, 'completed goes on to the reply');
  assert.equal(codexTurnIsOver('interrupted', 1000, 4000), true, 'a real interruption still ends the turn');
  assert.equal(codexTurnIsOver('failed', null, 1000), true, 'a failure ends it at once');
});
