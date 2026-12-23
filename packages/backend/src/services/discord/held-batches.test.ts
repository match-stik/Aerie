// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A message sent while the same person's last one was still being answered is held and run next, never dropped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeHeldBatches } from './index.js';
import type { MessageBatch } from './types.js';

const batch = (id: string, text: string): MessageBatch => ({
  messages: [{ id } as never], channelId: 'c', userId: 'u', guildId: null, combinedContent: text,
  firstMessage: { id } as never, lastMessage: { id } as never,
});

test('held batches run as one, in the order they came, nothing lost', () => {
  const merged = mergeHeldBatches([batch('a', 'one'), batch('b', ''), batch('c', 'three')]);
  assert.deepEqual(merged.messages.map((m) => (m as { id: string }).id), ['a', 'b', 'c']);
  assert.equal(merged.combinedContent, 'one\nthree');
  assert.equal((merged.firstMessage as { id: string }).id, 'a');
  assert.equal((merged.lastMessage as { id: string }).id, 'c');
});
