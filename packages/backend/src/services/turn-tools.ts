// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * Which tools a thread's turn called, kept just long enough for the bell that
 * asked to read it back (see bell-needs.ts). One list per thread, opened by
 * the orchestrator before a bell and taken once the bell is done; a thread
 * with no open list records nothing, so ordinary turns cost nothing here.
 */
const open = new Map<string, string[]>();

export function beginTurnTools(threadId: string): void {
  open.set(threadId, []);
}

export function recordTurnTool(threadId: string, name: string, detail: string): void {
  const list = open.get(threadId);
  if (list) list.push(`${name} ${detail}`.trim());
}

export function takeTurnTools(threadId: string): string[] {
  const list = open.get(threadId) ?? [];
  open.delete(threadId);
  return list;
}
