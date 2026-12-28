// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A reply that misses its window reaches their person as soon as it lands: the lane
// watches for it, asks the house for a deliver-only turn, and that turn hands
// over the late words without saying anything to the lane.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentRuntimeEvent } from '../runtimes/types.js';

process.env.AERIE_HEARTBEAT_REPLY_TIMEOUT = '1';

const { InteractiveCliRuntime, onLateReply } = await import('./runtime.js');
const { PROJECT_ROOT } = await import('../../config.js');

interface InboxLine { turn: string }

class FakeHeartbeatSession {
  status = 'running' as const;
  lastError = '';
  dir = '/tmp/aerie-heartbeat-test';
  imagesDir = '/tmp/aerie-heartbeat-test/images';
  onIncident: ((text: string) => void) | null = null;
  lines: string[] = [];
  inbox: InboxLine[] = [];
  clearBusyCalls = 0;
  onAppend: ((line: InboxLine) => void) | null = null;

  sideNotes: string[] = [];
  sideNotesRead = '';
  orphanedRepliesPath = '';
  ensure() { return false; }
  sideNotesSize() { return this.sideNotes.length; }
  sideNotesReadMark() { return this.sideNotesRead; }
  readSideNotesFrom(offset: number) {
    const lines = this.sideNotes.slice(offset);
    const notes: Array<{ at: string; text: string }> = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed?.text) notes.push({ at: parsed.at ?? '', text: parsed.text });
      } catch { /* partial line */ }
    }
    return { notes, newOffset: this.sideNotes.length };
  }
  consumeFreshFlag() { return false; }
  outboxSize() { return this.lines.length; }
  activitySize() { return 0; }
  readActivityFrom() { return { lines: [], newOffset: 0 }; }
  busyMtime() { return 0; }
  clearBusy() { this.clearBusyCalls++; }
  requestRestart() {}
  interruptTurn() { return false; }
  appendInbox(line: InboxLine) {
    this.inbox.push(line);
    this.onAppend?.(line);
  }
  readOutboxFrom(offset: number) {
    return { lines: this.lines.slice(offset), newOffset: this.lines.length };
  }
}


const input = {
  prompt: 'hello',
  model: 'claude-opus-4-5',
  systemPrompt: 'test',
  cwd: PROJECT_ROOT,
  thinking: 'adaptive' as const,
  maxTurns: 1,
  isAutonomous: false,
};

async function collect(runtime: InstanceType<typeof InteractiveCliRuntime>, extra: Record<string, unknown> = {}) {
  const events: AgentRuntimeEvent[] = [];
  for await (const event of runtime.runTurn({ ...input, ...extra })) events.push(event);
  return events;
}

test('a late reply asks for a deliver-only turn, which hands it over and says nothing to the lane', async () => {
  const session = new FakeHeartbeatSession();
  const runtime = new InteractiveCliRuntime({
    sessionKey: `late-${Date.now()}`,
    sessionFactory: () => session as any,
    threadId: 'thread-late',
  });
  const asked: string[] = [];
  onLateReply((threadId) => asked.push(threadId));
  try {
    const timedOut = await collect(runtime);
    assert.ok(timedOut.some((e: any) => e.type === 'error' && e.code === 'heartbeat_timeout'));
    const owed = session.inbox[0].turn;
    const inboxBefore = session.inbox.length;

    // A first chunk alone is not the end of the reply.
    session.lines.push(JSON.stringify({ turn_id: owed, content: 'first half', more: true }));
    await new Promise((r) => setTimeout(r, 2600));
    assert.deepEqual(asked, []);

    session.lines.push(JSON.stringify({ turn_id: owed, content: 'second half', card: 'a thought' }));
    for (let i = 0; i < 30 && asked.length === 0; i++) await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(asked, ['thread-late']);

    const delivered = await collect(runtime, { lateOnly: true });
    const text = delivered.filter((e: any) => e.type === 'text_delta').map((e: any) => e.text);
    assert.deepEqual(text, ['first half', 'second half']);
    assert.equal((delivered.at(-1) as any)?.finishReason, 'complete');
    assert.equal(session.inbox.length, inboxBefore, 'nothing was sent to the lane');

    // Delivered once: a second deliver-only turn has nothing to hand over.
    const again = await collect(runtime, { lateOnly: true });
    assert.equal(again.filter((e: any) => e.type === 'text_delta').length, 0);
    assert.equal((again.at(-1) as any)?.finishReason, 'silent');
  } finally {
    onLateReply(null);
  }
});
