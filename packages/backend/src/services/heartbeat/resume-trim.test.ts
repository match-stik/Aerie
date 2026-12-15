// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * Trimming the stale house out of a reopened room.
 *
 * A session start injects the whole CLAUDE.md as one attachment record and the
 * old copies never leave. Measured Sep 9 2026 on the live lane: three copies,
 * 1.1 MB of a 2.5 MB transcript, ~92k tokens each. Resume does not ADD the
 * room, it declines to throw it away, so the only NEW thing a restart injects
 * is another instruction copy.
 *
 * The delicate part is not the dropping, it is the RE-LINKING: every record
 * names its parent, so cutting one out of the middle orphans its child. These
 * pin that, including the consecutive case, because a chain of instruction
 * blocks is exactly what a twice-resumed transcript has in it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { mkdirSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import {
  stripStaleInstructions, projectSlugFor, transcriptPathFor, prepareResumeTranscript,
} from './supervisor.js';

const instr = (uuid: string, parent?: string) => ({
  type: 'attachment', uuid, parentUuid: parent, attachment: { type: 'instructions', files: [] },
});
const other = (uuid: string, parent?: string, sub = 'total_tokens_reminder') => ({
  type: 'attachment', uuid, parentUuid: parent, attachment: { type: sub },
});
const said = (uuid: string, parent?: string) => ({
  type: 'assistant', uuid, parentUuid: parent, message: { content: [{ type: 'text', text: 'hi' }] },
});

test('the instruction copies come out and nothing else does', () => {
  const rows = [said('a'), instr('b', 'a'), other('c', 'b'), said('d', 'c')];
  const { rows: kept, dropped } = stripStaleInstructions(rows);
  assert.equal(dropped, 1);
  assert.deepEqual(kept.map(r => r.uuid), ['a', 'c', 'd']);
});

test('a record orphaned by the cut inherits the surviving parent', () => {
  const rows = [said('a'), instr('b', 'a'), said('c', 'b')];
  const { rows: kept } = stripStaleInstructions(rows);
  assert.equal(kept.find(r => r.uuid === 'c')?.parentUuid, 'a');
});

test('consecutive instruction blocks are walked, not stepped over once', () => {
  // A twice-resumed transcript has these back to back. Re-linking to the
  // immediate parent would point the survivor at another dropped record.
  const rows = [said('a'), instr('b', 'a'), instr('c', 'b'), instr('d', 'c'), said('e', 'd')];
  const { rows: kept, dropped } = stripStaleInstructions(rows);
  assert.equal(dropped, 3);
  assert.deepEqual(kept.map(r => r.uuid), ['a', 'e']);
  assert.equal(kept.find(r => r.uuid === 'e')?.parentUuid, 'a');
});

test('a transcript with nothing to trim is handed back untouched', () => {
  // prepareResumeTranscript reads this as "do not write a copy at all".
  const rows = [said('a'), other('b', 'a')];
  const { rows: kept, dropped } = stripStaleInstructions(rows);
  assert.equal(dropped, 0);
  assert.equal(kept, rows, 'same array, not a rebuilt one');
});

test('the other attachment kinds are never mistaken for instructions', () => {
  const rows = [
    other('a', undefined, 'prompt_snapshot'),
    other('b', 'a', 'deferred_tools_delta'),
    other('c', 'b', 'session_context'),
  ];
  assert.equal(stripStaleInstructions(rows).dropped, 0);
});

test('a transcript past the size ceiling is reopened untrimmed rather than read whole', () => {
  // A throwaway lane, so the transcript lands in a project folder nothing
  // else owns — and that folder goes at the end, whatever the assertions did.
  const lane = join(tmpdir(), `aerie-trim-test-${randomUUID()}`);
  const id = randomUUID();
  const src = transcriptPathFor(lane, id);
  mkdirSync(dirname(src), { recursive: true });
  try {
    // Two instruction copies, so there IS something to trim.
    const rows = [instr('a'), said('b', 'a'), instr('c', 'b'), said('d', 'c')]
      .map((r) => ({ ...r, sessionId: id }));
    writeFileSync(src, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    // Over the ceiling: no copy written, the untrimmed id stands.
    assert.equal(prepareResumeTranscript(lane, id, 10), null);
    assert.deepEqual(readdirSync(dirname(src)), [`${id}.jsonl`]);

    // Under it: the trim runs exactly as before.
    const trimmed = prepareResumeTranscript(lane, id);
    assert.ok(trimmed && trimmed !== id);
    assert.equal(existsSync(transcriptPathFor(lane, trimmed)), true);
  } finally {
    rmSync(dirname(src), { recursive: true, force: true });
  }
});

test('the project slug matches this box own folder naming', () => {
  // BUILT from the environment, never written down — a tracked file must not
  // carry their person's home directory, and privacy-strings.test.ts fails if it
  // does. The expectation is spelled out here independently of the function
  // under test: every non-alphanumeric becomes a dash, which is why an
  // underscore in a username lands as one.
  const lane = join(homedir(), 'aerie', 'data', 'heartbeat', 'primary');
  const expected = lane.replace(/[^a-zA-Z0-9]/g, '-');
  // From / on Linux and macOS, from a drive letter (C:\Users becomes C--Users) on Windows.
  assert.match(expected, /^(-|[A-Za-z]--).+-aerie-data-heartbeat-primary$/);
  assert.equal(projectSlugFor(lane), expected);
  assert.equal(
    transcriptPathFor(lane, 'abc').endsWith(join('.claude', 'projects', expected, 'abc.jsonl')),
    true,
  );
});
