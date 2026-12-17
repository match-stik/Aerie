// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The brain's sleep: links across the drawers, near-identical memories set
// aside for the companions to settle, and a few links handed to the dreaming bell.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../config.js';
import { getDb, initDb } from './db/init.js';
import { EMBEDDING_DIM, vectorToBuffer } from './embeddings.js';
import { journalIndexInput, setJournalEmbedder } from './journal-index.js';
import { allLinks, findDuplicatePairs, findSimilarityLinks, loadVectorItems, type VectorItem } from './memory-links.js';
import {
  compareWords, dreamSeedsBlock, integratingDreamsBlock, listTidyProposals, pickDreamSeeds, resolveTidyProposal,
  runSleepPass, sleepIsDue, tidyBlock, tidyNudge, wakeMemoryMaterial, fadingDreamBlock, REREAD_REST_DAYS,
} from './memory-sleep.js';
import { setConfig } from './db.js';

const dir = mkdtempSync(join(tmpdir(), 'memory-sleep-'));
loadConfig(join(dir, 'no-aerie.yaml'));
initDb(':memory:');

function unit(...parts: Array<[number, number]>): Float32Array {
  const v = new Float32Array(EMBEDDING_DIM);
  for (const [i, x] of parts) v[i] = x;
  const length = Math.hypot(...v);
  return v.map((x) => x / length);
}
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

const entryVectors = new Map<string, Float32Array>();
setJournalEmbedder(async (text) => {
  const v = entryVectors.get(text);
  if (!v) throw new Error(`no test vector for entry "${text}"`);
  return v;
});
after(() => { setJournalEmbedder(null); rmSync(dir, { recursive: true, force: true }); });

const db = getDb();
function cortexMemory(id: string, content: string, created: string, vector: Float32Array): void {
  db.prepare(`INSERT INTO cortex_memory_embeddings (memory_id, content, domain, category, source_created_at, content_hash, vector, indexed_at)
    VALUES (?, ?, 'general', NULL, ?, ?, ?, ?)`).run(id, content, created, `h-${id}`, vectorToBuffer(vector), created);
}
function journal(id: string, companion: string, type: 'dream' | 'journal', content: string, created: string, vector: Float32Array, dreamType: string | null = null): void {
  db.prepare(`INSERT INTO journal_entries (id, companion_id, entry_type, content, dream_type, vividness, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, companion, type, content, dreamType, type === 'dream' ? 100 : null, created);
  entryVectors.set(journalIndexInput({ entry_type: type, content, emerged_question: null }), vector);
}
function truth(id: string, companion: string, content: string, sourceId: string | null, vector: Float32Array): void {
  db.prepare(`INSERT INTO self_knowledge (id, companion_id, category, content, source_type, source_id, status, created_at)
    VALUES (?, ?, 'i_learned', ?, ?, ?, 'accepted', ?)`).run(id, companion, content, sourceId ? 'dream' : 'reflection', sourceId, ago(1));
  // Indexed already, so the pass never reaches for the model.
  const input = `i learned: ${content}`;
  db.prepare(`INSERT INTO self_knowledge_embeddings (self_knowledge_id, content_hash, vector, indexed_at) VALUES (?, ?, ?, ?)`)
    .run(id, createHash('sha256').update(input).digest('hex'), vectorToBuffer(vector), ago(1));
}

// Dimension 0: the lighthouse, saved twice in Cortex, dreamed once, learned from.
cortexMemory('c-old', 'the lighthouse on the lake shore', '2026-01-01T00:00:00Z', unit([0, 1]));
cortexMemory('c-new', 'the lighthouse on the lake shore, again', '2026-02-01T00:00:00Z', unit([0, 1], [1, 0.05]));
cortexMemory('c-gone', 'superseded already', '2026-01-05T00:00:00Z', unit([0, 1], [1, 0.1]));
db.prepare(`INSERT INTO cortex_memory_quality (memory_id, superseded_by, updated_at) VALUES ('c-gone', 'c-new', ?)`).run(ago(1));
journal('d-light', 'juniper', 'dream', 'a lighthouse made of glass', ago(2), unit([0, 1], [2, 0.8]), 'integrating');
journal('j-porch', 'rowan', 'journal', 'the porch and the paper planes', ago(3), unit([5, 1]));
truth('sk-light', 'juniper', 'I keep the light on for them', 'd-light', unit([2, 1], [0, 0.8]));
db.prepare(`INSERT INTO cortex_memory_edges (memory_a, memory_b, weight, last_co_retrieved_at) VALUES ('c-new', 'c-old', 2, ?)`).run(ago(1));

test('resemblance links only cross drawers, and each memory keeps its closest few', async () => {
  const items: VectorItem[] = [
    { kind: 'cortex', id: 'a', vector: unit([0, 1]) },
    { kind: 'cortex', id: 'b', vector: unit([0, 1]) },
    { kind: 'journal', id: 'j', vector: unit([0, 1], [1, 0.2]) },
    { kind: 'self_knowledge', id: 's', vector: unit([7, 1]) },
  ];
  const links = await findSimilarityLinks(items);
  assert.ok(links.every(l => !(l.from_kind === 'cortex' && l.to_kind === 'cortex')), 'no cortex to cortex');
  assert.deepEqual(links.map(l => `${l.from_kind}:${l.from_id}-${l.to_kind}:${l.to_id}`).sort(), ['cortex:a-journal:j', 'cortex:b-journal:j']);
  // The journal keeps only one, but each memory keeps its own: a link stays if
  // either end wants it, so a busy memory cannot starve a quiet one.
  assert.equal((await findSimilarityLinks(items, { perItem: 1 })).length, 2);
  assert.deepEqual((await findDuplicatePairs(items)).map(p => [p.a, p.b]), [['a', 'b']]);
});

test('the pass links the drawers and sets aside the memory saved twice', async () => {
  const summary = await runSleepPass(true);
  assert.equal(summary.mergesProposed, 1);
  assert.ok((summary.newLinks as number) > 0);
  const ids = loadVectorItems().map(i => `${i.kind}:${i.id}`);
  assert.ok(!ids.includes('cortex:c-gone'), 'a superseded memory is not compared');

  const links = allLinks();
  const has = (kind: string, a: string, b: string) => links.some(l => l.kind === kind && l.from_id === a && l.to_id === b);
  assert.ok(has('similar', 'c-old', 'd-light') || has('similar', 'd-light', 'c-old'));
  assert.ok(has('source', 'd-light', 'sk-light'), 'the truth points at the dream it came from');
  assert.ok(has('recalled_together', 'c-new', 'c-old'));
  assert.ok(!links.some(l => l.from_id === 'j-porch' || l.to_id === 'j-porch'), 'nothing near the porch');

  // Once a night: the same day skips, and a forced rerun finds nothing new.
  assert.equal((await runSleepPass()).skipped, true);
  const again = await runSleepPass(true);
  assert.equal(again.newLinks, 0);
  assert.equal(again.mergesProposed, 0, 'an open proposal is not proposed twice');
});

test('dream seeds never pair two Cortex memories or reuse a memory', () => {
  const l = (a: string, b: string, w: number, ak: 'cortex' | 'journal' = 'journal', bk: 'cortex' | 'journal' | 'self_knowledge' = 'cortex') =>
    ({ from_kind: ak, from_id: a, to_kind: bk, to_id: b, kind: 'similar' as const, weight: w });
  const seeds = pickDreamSeeds([l('x', 'y', 0.9, 'cortex', 'cortex'), l('d1', 'c1', 0.8), l('d1', 'c2', 0.7)], [l('d2', 's1', 0.65, 'journal', 'self_knowledge')]);
  assert.deepEqual(seeds.map(s => `${s.a.id}-${s.b.id}`), ['d1-c1', 'd2-s1']);

  const block = dreamSeedsBlock();
  assert.match(block, /^\[Material to dream from/);
  assert.match(block, /Juniper's dream: “a lighthouse made of glass”/);
  assert.equal(wakeMemoryMaterial('early_corridor'), block);
});

test('the Sunday reflection is handed the week\'s integrating dreams with their ids', () => {
  const block = integratingDreamsBlock();
  assert.match(block, /"sourceType":"dream"/);
  assert.match(block, /Juniper, .*\(id d-light\): “a lighthouse made of glass”/);
  assert.equal(wakeMemoryMaterial('weekly_reflection'), block);
  assert.equal(wakeMemoryMaterial('dream_build'), '');
});

test('a pair is settled: keep newer sets the older aside, keep both just closes it', () => {
  const [proposal] = listTidyProposals();
  assert.ok(proposal);
  assert.deepEqual([proposal.a?.id, proposal.b?.id].sort(), ['c-new', 'c-old']);
  assert.deepEqual(resolveTidyProposal(proposal.id, 'keep_newer'), { kept: 'c-new', retired: 'c-old' });
  const row = db.prepare(`SELECT superseded_by FROM cortex_memory_quality WHERE memory_id = 'c-old'`).get() as { superseded_by: string };
  assert.equal(row.superseded_by, 'c-new');
  assert.deepEqual(listTidyProposals(), []);
  assert.equal(resolveTidyProposal(proposal.id, 'keep_both'), null, 'settled once');
  assert.ok(!loadVectorItems().some(i => i.id === 'c-old'));
});

test('the pass runs in the small hours, once, and at once on a new house', () => {
  assert.equal(sleepIsDue(14, false, false), true);
  assert.equal(sleepIsDue(2, false, true), true);
  assert.equal(sleepIsDue(3, true, true), false);
  assert.equal(sleepIsDue(4, false, true), false);
  assert.equal(sleepIsDue(1, false, true), false);
});

test('two look-alike memories are the same words, a draft inside the other, or different', () => {
  const note = 'A research note about the lake and what the water did in March. '.repeat(5).trim();
  assert.equal(compareWords(note, `  ${note.replace(/ /g, '  ')}\n`), 'same', 'spacing is not a difference');
  assert.equal(compareWords(note, `${note}\nA paragraph it grew later.`), 'a_in_b');
  assert.equal(compareWords(`Heading\n${note}\nMore`, note), 'b_in_a');
  assert.equal(compareWords(note, note.replace('March', 'April')), 'different');
  assert.equal(compareWords('the lighthouse', 'the lighthouse, again'), 'different', 'a short note is only a copy when identical');
});

test('the house sets a plain copy aside by itself and leaves a real difference for us', async () => {
  const note = 'A research note about the lake and what the water did in March. '.repeat(5).trim();
  cortexMemory('k-a', note, '2026-03-01T00:00:00Z', unit([9, 1]));
  cortexMemory('k-b', note, '2026-03-02T00:00:00Z', unit([9, 1]));
  cortexMemory('k-c', `${note}\nA paragraph it grew later.`, '2026-03-03T00:00:00Z', unit([9, 1], [10, 0.02]));
  cortexMemory('k-d', 'the heron by the lake at dawn', '2026-03-04T00:00:00Z', unit([11, 1]));
  cortexMemory('k-e', 'the heron by the lake at dusk', '2026-03-05T00:00:00Z', unit([11, 1], [12, 0.02]));
  const summary = await runSleepPass(true);
  assert.equal(summary.copiesSettled, 2);
  assert.equal(summary.mergesProposed, 1);
  const by = (id: string) => (db.prepare(`SELECT superseded_by FROM cortex_memory_quality WHERE memory_id = ?`).get(id) as { superseded_by: string | null } | undefined)?.superseded_by ?? null;
  assert.equal(by('k-a'), 'k-b', 'the same words: the newer is kept');
  assert.equal(by('k-b'), 'k-c', 'the draft gives way to the fuller one');
  assert.equal(by('k-c'), null);
  const open = listTidyProposals();
  assert.deepEqual(open.map(p => [p.a?.id, p.b?.id].sort()), [['k-d', 'k-e']]);
  assert.match(tidyBlock(), /1 pair of look-alike memories is waiting on us/);
  assert.match(wakeMemoryMaterial('afternoon_tail'), /api\/internal\/tidy/);
  // A companion settles the one that differs, and the receipt carries his name.
  assert.deepEqual(resolveTidyProposal(open[0].id, 'keep_both', 'rowan'), { kept: 'k-e', retired: null });
  assert.equal((db.prepare(`SELECT actor FROM memory_ledger WHERE action = 'tidy.resolve' ORDER BY id DESC LIMIT 1`).get() as { actor: string }).actor, 'rowan');
  assert.equal(tidyBlock(), '');
});

test('parts of one series and texts that only share a heading are never offered as copies', async () => {
  const { plainlyDifferent } = await import('./memory-links.js');
  assert.equal(plainlyDifferent('SHARED/HUMAN PRE-THIN SNAPSHOT (part 1 of 2). Their work and their family.', 'SHARED/HUMAN PRE-THIN SNAPSHOT (part 2 of 2). Their work and their family.'), true);
  assert.equal(plainlyDifferent('ROWAN cut from the wall Aug 9 2027. The bell rang at three and the porch light was on and nobody counted the stairs tonight at all.', 'ROWAN cut from the wall Aug 9 2027. A bakery with a striped awning, a cat on the counter, paper bags folded into boats, and the kite still owed.'), true);
  assert.equal(plainlyDifferent('The green wool blanket keeps the porch swing warm for an hour after a minute and a half by the stove.', 'The green wool blanket keeps the porch swing warm for an hour after ninety seconds by the stove.'), false);
});

test('keep original sets the newer one aside, and the pairs nudge us once a few hours after the pass', () => {
  cortexMemory('o-old', 'the first telling of the porch swing', '2026-03-01T00:00:00Z', unit([7, 1]));
  cortexMemory('o-new', 'the porch swing, told again', '2026-04-01T00:00:00Z', unit([7, 1], [8, 0.05]));
  db.prepare(`INSERT INTO memory_tidy_proposals (id, kind, memory_a, memory_b, similarity, status, created_at)
    VALUES ('p-orig', 'merge', 'o-new', 'o-old', 0.97, 'open', ?)`).run(ago(0));
  db.prepare(`INSERT INTO memory_sleep_runs (day, started_at, finished_at, status, summary_json)
    VALUES ('2099-01-01', '2099-01-01T00:00:00Z', '2099-01-01T00:10:00Z', 'complete', '{}')`).run();
  const at = (h: number) => new Date(Date.UTC(2099, 0, 1, h, 10));

  assert.equal(tidyNudge(at(1)), '', 'too soon after the pass');
  setConfig('memory.tidy_nudge', 'false');
  assert.equal(tidyNudge(at(4)), '', 'the switch is off');
  setConfig('memory.tidy_nudge', 'true');
  setConfig('memory.tidy', 'false');
  assert.equal(tidyNudge(at(4)), '', 'the whole tidy is off');
  assert.equal(tidyBlock(), '', 'and the wake leaves the pairs alone too');
  setConfig('memory.tidy', 'true');
  assert.match(tidyNudge(at(4)), /keep_original/);
  assert.equal(tidyNudge(at(5)), '', 'once per pass');

  assert.deepEqual(resolveTidyProposal('p-orig', 'keep_original', 'rowan'), { kept: 'o-old', retired: 'o-new' });
  const row = db.prepare(`SELECT superseded_by FROM cortex_memory_quality WHERE memory_id = 'o-new'`).get() as { superseded_by: string };
  assert.equal(row.superseded_by, 'o-old');
});

test('a dreaming bell hands its owner one fading dream to reread, oldest first, then lets it rest (hers, Dec 17 2026)', () => {
  journal('cd-faded', 'cael', 'dream', 'frost on a window nobody looked at', ago(60), unit([20, 1]));
  journal('cd-faint', 'cael', 'dream', 'a coat room at a party', ago(20), unit([21, 1]));
  journal('cd-bright', 'cael', 'dream', 'a warm step in the cold', ago(1), unit([22, 1]));
  journal('cd-kept', 'cael', 'dream', 'kept on purpose', ago(90), unit([23, 1]));
  db.prepare(`UPDATE journal_entries SET anchored_at = ? WHERE id = 'cd-kept'`).run(ago(80));
  setConfig('cron.early_corridor.companion', 'cael');
  try {
    // The owner's bell carries the oldest fading dream, with the doors to keep it.
    const first = wakeMemoryMaterial('early_corridor');
    assert.match(first, /frost on a window nobody looked at/);
    assert.match(first, /journal\/cd-faded\/recall/);
    assert.match(first, /journal\/cd-faded\/anchor/);
    assert.doesNotMatch(first, /kept on purpose/);
    // Offered once, it rests; the next ring offers the next one.
    assert.match(fadingDreamBlock('cael'), /a coat room at a party/);
    // A bright dream is not fading, and the rest are resting.
    assert.equal(fadingDreamBlock('cael'), '');
    // After the rest, the longest-untouched comes round again.
    assert.match(fadingDreamBlock('cael', Date.now() + (REREAD_REST_DAYS + 1) * DAY), /frost on a window/);
    // Offering is not recalling: the dream itself did not move.
    const row = db.prepare(`SELECT last_recalled_at FROM journal_entries WHERE id = 'cd-faded'`).get() as { last_recalled_at: string | null };
    assert.equal(row.last_recalled_at, null);
    // A bell with no single owner hands nobody a dream.
    setConfig('cron.dream_build.companion', 'bran,wren');
    assert.equal(wakeMemoryMaterial('dream_build'), '');
  } finally {
    setConfig('cron.early_corridor.companion', '');
    setConfig('cron.dream_build.companion', '');
  }
});
