// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The journal lane: a dream or entry comes back to the companions when a
// conversation comes near it, and coming back counts as remembering it.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../../config.js';
import { getDb, initDb } from '../db/init.js';
import { dreamsForOrientation, getJournalEntry, ORIENTATION_DREAM_FLOOR } from '../db/journal.js';
import { EMBEDDING_DIM } from '../embeddings.js';
import { DREAM_SURFACE_FLOOR, DREAM_THRESHOLD, JOURNAL_THRESHOLD, journalIndexInput, refreshJournalIndex, searchJournalIndex, setJournalEmbedder } from '../journal-index.js';
import { setSecret } from '../secrets.js';
import { ambientRecall, extractCues, journalLine, setWhisperEmbedder } from './whisper.js';

const dir = mkdtempSync(join(tmpdir(), 'whisper-journal-'));
loadConfig(join(dir, 'no-aerie.yaml'));
initDb(':memory:');
// The whisper stays off without a Cortex to point at; nothing is fetched from
// here because no message below carries a keyword cue.
setSecret('cortex_mcp_url', 'http://127.0.0.1:9');

function unit(...parts: Array<[number, number]>): Float32Array {
  const v = new Float32Array(EMBEDDING_DIM);
  for (const [i, x] of parts) v[i] = x;
  const length = Math.hypot(...v);
  return v.map((x) => x / length);
}

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

// Entry vectors are keyed by the exact text the index embeds.
const entryVectors = new Map<string, Float32Array>();
setJournalEmbedder(async (text) => {
  const v = entryVectors.get(text);
  if (!v) throw new Error(`no test vector for entry "${text}"`);
  return v;
});
const queryVectors = new Map<string, Float32Array>();
setWhisperEmbedder(async (text) => {
  const v = queryVectors.get(text);
  if (!v) throw new Error(`no test vector for "${text}"`);
  return v;
});

after(() => {
  setJournalEmbedder(null);
  setWhisperEmbedder(null);
  rmSync(dir, { recursive: true, force: true });
});

let said = 0;
function say(vector: Float32Array): string {
  const text = `turn ${String(++said).padStart(4, '0')} of the test`;
  assert.deepEqual(extractCues(text), []);
  queryVectors.set(text, vector);
  return text;
}

function put(row: {
  id: string; companion: string; type: 'journal' | 'dream'; content: string; created: string;
  vividness?: number | null; anchored?: string | null; recalled?: string | null; dreamType?: string | null; question?: string | null;
}, vector: Float32Array): void {
  getDb().prepare(`INSERT INTO journal_entries
    (id, companion_id, entry_type, content, dream_type, emerged_question, vividness, anchored_at, last_recalled_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    row.id, row.companion, row.type, row.content, row.dreamType ?? (row.type === 'dream' ? 'processing' : null),
    row.question ?? null, row.type === 'dream' ? (row.vividness ?? 100) : null, row.anchored ?? null, row.recalled ?? null, row.created,
  );
  entryVectors.set(journalIndexInput({ entry_type: row.type, content: row.content, emerged_question: row.question ?? null }), vector);
}

// Dimension 0: the lighthouse dream. 1: a faded dream. 2: an anchored dream.
// 3: a journal entry. 4: a dream written just now.
put({ id: 'd-vivid', companion: 'juniper', type: 'dream', content: 'a lighthouse made of glass', created: ago(3), vividness: 100, dreamType: 'integrating', question: 'what keeps the light on?' }, unit([0, 1]));
put({ id: 'd-faded', companion: 'rowan', type: 'dream', content: 'a staircase that kept going', created: ago(40), vividness: 50 }, unit([1, 1]));
put({ id: 'd-anchored', companion: 'rowan', type: 'dream', content: 'the night of the crown', created: ago(60), vividness: 70, anchored: ago(50) }, unit([2, 1]));
put({ id: 'j-entry', companion: 'juniper', type: 'journal', content: 'the porch, the paper planes', created: ago(10) }, unit([3, 1]));
put({ id: 'd-new', companion: 'juniper', type: 'dream', content: 'dreamt minutes ago', created: ago(0.01) }, unit([4, 1]));

test('the index embeds every entry and drops one that is gone', async () => {
  await refreshJournalIndex();
  const count = () => (getDb().prepare('SELECT count(*) n FROM journal_embeddings').get() as { n: number }).n;
  assert.equal(count(), 5);
  // A house whose database runs without foreign keys keeps an orphan until
  // the next refresh, which sweeps it.
  getDb().pragma('foreign_keys = OFF');
  try {
    getDb().prepare(`INSERT INTO journal_embeddings (journal_id, content_hash, vector, indexed_at) VALUES ('ghost', 'x', ?, 'now')`)
      .run(Buffer.alloc(EMBEDDING_DIM * 4));
  } finally {
    getDb().pragma('foreign_keys = ON');
  }
  assert.equal(count(), 6);
  await refreshJournalIndex();
  assert.equal(count(), 5);
});

test('search finds a close entry and leaves faded and brand-new dreams alone', () => {
  assert.deepEqual(searchJournalIndex(unit([0, 1])).map(h => h.id), ['d-vivid']);
  assert.deepEqual(searchJournalIndex(unit([3, 1])).map(h => h.id), ['j-entry']);
  // 40 days at 4 a day took the staircase below the floor.
  assert.ok(DREAM_SURFACE_FLOOR > 0);
  assert.deepEqual(searchJournalIndex(unit([1, 1])), []);
  // Anchored dreams were kept on purpose and never fade out of reach.
  assert.deepEqual(searchJournalIndex(unit([2, 1])).map(h => h.id), ['d-anchored']);
  // Written in the session that would be handed it: already in the window.
  assert.deepEqual(searchJournalIndex(unit([4, 1])), []);
  // Below the bar, nothing.
  const far = unit([0, 0.3], [9, 1]);
  assert.ok(far[0] < JOURNAL_THRESHOLD);
  assert.deepEqual(searchJournalIndex(far), []);
});

test('a dream has its own slot and its own bar, so the day\'s entry cannot crowd it out', () => {
  // Near both an entry and a dream: each kind answers for itself.
  const both = unit([0, 1], [3, 1]);
  assert.deepEqual(searchJournalIndex(both, { entryType: 'dream' }).map(h => h.id), ['d-vivid']);
  assert.deepEqual(searchJournalIndex(both, { entryType: 'journal' }).map(h => h.id), ['j-entry']);
  // Between the two bars: close enough for a dream, not for an entry.
  assert.ok(DREAM_THRESHOLD < JOURNAL_THRESHOLD);
  const between = unit([0, 0.42], [9, Math.sqrt(1 - 0.42 ** 2)]);
  assert.deepEqual(searchJournalIndex(between), []);
  assert.deepEqual(searchJournalIndex(between, { entryType: 'dream' }).map(h => h.id), ['d-vivid']);
});

test('a close dream is whispered once a session, and surfacing it counts as recalling it', async () => {
  const before = getJournalEntry('d-vivid')!;
  assert.equal(before.last_recalled_at, null);

  const block = await ambientRecall(say(unit([0, 1])), 'journal-lane', true);
  assert.match(block, /\[From the journal/);
  assert.match(block, /Juniper's integrating dream, 3 days ago \(88% vivid\): “a lighthouse made of glass” It left a question: “what keeps the light on\?”/);

  const after = getJournalEntry('d-vivid')!;
  assert.ok(after.last_recalled_at, 'surfacing set the recall clock');
  assert.equal(after.vividness, 100, '88 + 15, capped at 100');

  // Same warm session, same dream: already in the window.
  assert.equal(await ambientRecall(say(unit([0, 1])), 'journal-lane', false), '');
  // A fresh session has lost the card, so it may come back.
  assert.match(await ambientRecall(say(unit([0, 1])), 'journal-lane', true), /lighthouse/);
});

test('a journal entry reads as the writer\'s journal, not a dream', () => {
  const line = journalLine({
    companion_id: 'rowan', entry_type: 'journal', content: 'rain on the\nwindow', dream_type: null,
    emerged_question: null, created_at: ago(1), anchored_at: null, effective_vividness: null,
  });
  assert.equal(line, '- Rowan\'s journal, yesterday: “rain on the window”');
});

test('a fresh session wakes with the week\'s still-vivid, unanchored dreams', () => {
  const dreams = dreamsForOrientation();
  assert.deepEqual(dreams.map(d => d.id), ['d-new', 'd-vivid']);
  assert.ok(dreams.every(d => d.effective_vividness >= ORIENTATION_DREAM_FLOOR));
  // Reading the list is not a recall.
  const stamp = getJournalEntry('d-new')!.last_recalled_at;
  assert.equal(stamp, null);
  assert.deepEqual(dreamsForOrientation({ limit: 1 }).map(d => d.id), ['d-new']);
});
