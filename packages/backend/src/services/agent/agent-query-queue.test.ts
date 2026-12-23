// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A message of theirs that queues behind a running turn (a picture, a sticker,
// or a note while a bell rings in another room) waits the turn out rather than
// being answered with the timeout string and no turn at all.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QueryQueue, QUEUE_TIMEOUT_MESSAGE, queueTimeoutFor, turnNeverRan } from './agent-query-queue.js';

function deferred() {
  let resolve!: (v: string) => void;
  const promise = new Promise<string>((r) => { resolve = r; });
  return { promise, resolve };
}

async function waitedBehindLongTurn(timeoutMs: number): Promise<string> {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const queue = new QueryQueue();
    const bell = deferred();
    const running = queue.enqueue(3, () => bell.promise);
    const theirs = queue.enqueue(0, async () => 'answered', timeoutMs);
    now += 5 * 60_000; // the bell runs five minutes
    bell.resolve('bell done');
    await running;
    return await theirs;
  } finally {
    Date.now = realNow;
  }
}

test('their phone message queued behind a five-minute bell still gets its turn', async () => {
  assert.equal(await waitedBehindLongTurn(queueTimeoutFor('web')), 'answered');
});

test('a Telegram message of theirs waits too', async () => {
  assert.equal(await waitedBehindLongTurn(queueTimeoutFor('telegram')), 'answered');
});

test('other platforms keep the short wait', async () => {
  assert.equal(await waitedBehindLongTurn(queueTimeoutFor('discord')), QUEUE_TIMEOUT_MESSAGE);
});

test('a line said in a side room waits out an ordinary long answer', async () => {
  assert.equal(await waitedBehindLongTurn(queueTimeoutFor('api')), 'answered');
});

test('the queue speaking for itself is never taken for an answer', () => {
  assert.equal(turnNeverRan(QUEUE_TIMEOUT_MESSAGE), true);
  assert.equal(turnNeverRan('[Juniper is busy — please try again in a moment]'), true);
  assert.equal(turnNeverRan('They said the timeout was [Request timed out in queue] once.'), false);
  assert.equal(turnNeverRan(undefined), false);
});

test('every room that asks for a turn notices when none ran', () => {
  for (const room of ['battleship', 'bingo', 'cards', 'screening', 'videos']) {
    const source = readFileSync(new URL(`../../routes/${room}.ts`, import.meta.url), 'utf8');
    const asks = source.match(/agentService\.processMessage\(/g)?.length ?? 0;
    const checks = source.match(/turnNeverRan\(answer\)/g)?.length ?? 0;
    assert.ok(asks > 0, `${room} asks for a turn`);
    assert.equal(checks, asks, `${room} goes quiet when its turn never ran`);
  }
});
