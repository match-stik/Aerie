// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Side notes at the game tables. A line they say at a table while that table's own turn is running
// used to be turned away with 'They are already talking' and wait. Now it
// rides into the running turn the way a side note does in the main chat, and
// because the turn is the table's, the answer lands on the table's rail. A
// line said while a turn is running anywhere else still waits its turn: an
// answer from there would land in the wrong room (sideNoteTarget in
// heartbeat/supervisor.ts only hands a note to a turn in the same thread).
import crypto from 'crypto';
import { createMessage } from './db/messages.js';
import { deliverSideNoteToBusySession } from './heartbeat/supervisor.js';

export type DeliverNote = (text: string, messageId: string, threadId: string) => boolean;

/**
 * Hand them table line to the running turn on that table's thread, and keep
 * it on the rail as their message. False when no turn on that thread can take
 * it, and then nothing is stored, so the caller answers as it did before.
 */
export function tableSideNote(
  threadId: string,
  content: string,
  metadata: Record<string, unknown>,
  deliver: DeliverNote = (text, id, thread) => deliverSideNoteToBusySession(text, id, thread),
  store: typeof createMessage = createMessage,
): boolean {
  const text = String(content ?? '').trim();
  if (!text || !threadId) return false;
  const id = crypto.randomUUID();
  if (!deliver(text, id, threadId)) return false;
  store({ id, threadId, role: 'user', content: text, platform: 'api', metadata, createdAt: new Date().toISOString() });
  return true;
}
