// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Constellation's data: every kind of memory as a star, every known link
// as a line, and a focused view for the phone.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../config.js';
import { getDb, initDb } from './db/init.js';
import { createCompanion } from './db/companions.js';
import { buildMemoryGraph, MAX_STARS, neighbourhood, searchStars, starByKey, wholeText } from './memory-graph.js';

const dir = mkdtempSync(join(tmpdir(), 'memory-graph-'));
loadConfig(join(dir, 'no-aerie.yaml'));
initDb(':memory:');
after(() => rmSync(dir, { recursive: true, force: true }));

const db = getDb();
const now = new Date().toISOString();
createCompanion({ slug: 'juniper', displayName: 'Juniper', claudeMdPath: 'x', mcpJsonPath: 'y', color: '#b3261e' });
createCompanion({ slug: 'rowan', displayName: 'Rowan', claudeMdPath: 'x', mcpJsonPath: 'y', color: '#1f3a68' });

function memory(id: string, content: string, warmth = 0, superseded: string | null = null): void {
  db.prepare(`INSERT INTO cortex_memory_embeddings (memory_id, content, domain, category, source_created_at, content_hash, vector, indexed_at)
    VALUES (?, ?, 'home', NULL, ?, ?, ?, ?)`).run(id, content, now, `h-${id}`, Buffer.alloc(4), now);
  db.prepare(`INSERT INTO cortex_memory_quality (memory_id, warmth, superseded_by, updated_at) VALUES (?, ?, ?, ?)`).run(id, warmth, superseded, now);
}
memory('m1', 'the lighthouse on the lake', 4);
memory('m2', 'the green comet over the quarry', 1);
memory('m-old', 'an older copy of the lighthouse', 0, 'm1');
memory('m-alone', 'a memory with no links');
db.prepare(`INSERT INTO journal_entries (id, companion_id, entry_type, content, dream_type, emerged_question, vividness, anchored_at, cortex_memory_id, created_at)
  VALUES ('d1', 'juniper', 'dream', 'a lighthouse made of glass', 'integrating', 'what keeps the light on?', 100, ?, 'm1', ?)`).run(now, now);
db.prepare(`INSERT INTO journal_entries (id, companion_id, entry_type, content, created_at) VALUES ('j1', 'rowan', 'journal', 'rain on the window', ?)`).run(now);
db.prepare(`INSERT INTO self_knowledge (id, companion_id, category, content, source_type, source_id, status, created_at)
  VALUES ('s1', 'juniper', 'i_learned', 'I keep the light on', 'dream', 'd1', 'accepted', ?)`).run(now);
db.prepare(`INSERT INTO memory_links (from_kind, from_id, to_kind, to_id, kind, weight, created_at, updated_at)
  VALUES ('cortex', 'm2', 'journal', 'j1', 'similar', 0.7, ?, ?)`).run(now, now);
db.prepare(`INSERT INTO memory_links (from_kind, from_id, to_kind, to_id, kind, weight, created_at, updated_at)
  VALUES ('cortex', 'm-old', 'journal', 'd1', 'similar', 0.9, ?, ?)`).run(now, now);
db.prepare(`INSERT INTO cortex_memory_edges (memory_a, memory_b, weight, last_co_retrieved_at) VALUES ('m1', 'm2', 3, ?)`).run(now);

test('the whole sky: every linked star, every kind of line, nothing set aside', () => {
  const g = buildMemoryGraph();
  assert.deepEqual(g.nodes.map(n => n.key).sort(), ['cortex:m1', 'cortex:m2', 'journal:d1', 'journal:j1', 'self_knowledge:s1']);
  assert.deepEqual(g.links.map(l => l.kind).sort(), ['became', 'recalled_together', 'similar', 'source']);
  const dream = g.nodes.find(n => n.key === 'journal:d1')!;
  assert.equal(dream.kind, 'dream');
  assert.equal(dream.owner, 'juniper');
  assert.equal(dream.title, "Juniper's integrating dream");
  assert.match(dream.text, /The question it left: what keeps the light on\?/);
  assert.equal(dream.glow, 1, 'anchored burns steady');
  assert.equal(g.nodes.find(n => n.key === 'cortex:m1')!.glow, 1, 'the warmest memory is the brightest');
  assert.deepEqual(g.companions.map(c => [c.slug, c.color]), [['juniper', '#b3261e'], ['rowan', '#1f3a68']]);
  assert.equal(g.trimmed, 0);
  assert.ok(MAX_STARS >= 100);
});

test('a focused view holds the star and its near neighbours', () => {
  const one = buildMemoryGraph({ focus: 'journal:d1', hops: 1 });
  assert.equal(one.nodes[0].key, 'journal:d1', 'the focus comes first');
  assert.deepEqual(one.nodes.map(n => n.key).sort(), ['cortex:m1', 'journal:d1', 'self_knowledge:s1']);
  const two = buildMemoryGraph({ focus: 'journal:d1', hops: 2 });
  assert.ok(two.nodes.some(n => n.key === 'cortex:m2'));
  // A star with no links is still shown when it is asked for.
  assert.deepEqual(buildMemoryGraph({ focus: 'cortex:m-alone' }).nodes.map(n => n.key), ['cortex:m-alone']);
});

test('drawers can be left out', () => {
  const g = buildMemoryGraph({ kinds: ['memory', 'dream'] });
  assert.deepEqual(g.nodes.map(n => n.key).sort(), ['cortex:m1', 'cortex:m2', 'journal:d1']);
  assert.ok(g.links.every(l => !l.a.startsWith('self_knowledge') && !l.b.startsWith('self_knowledge')));
});

test('search finds a star by its words, linked or not', () => {
  assert.deepEqual(searchStars('lighthouse').map(n => n.key).sort(), ['cortex:m1', 'journal:d1']);
  assert.deepEqual(searchStars('no links').map(n => n.key), ['cortex:m-alone']);
  assert.deepEqual(searchStars('x'), []);
});

test('neighbourhood walks the given number of hops', () => {
  const links = [{ a: 'a', b: 'b', kind: 'similar' as const, weight: 1 }, { a: 'b', b: 'c', kind: 'similar' as const, weight: 1 }];
  assert.deepEqual([...neighbourhood('a', links, 1)].sort(), ['a', 'b']);
  assert.deepEqual([...neighbourhood('a', links, 2)].sort(), ['a', 'b', 'c']);
});

test('a Cortex star is named from its own words, not its drawer', async () => {
  const { memoryTitle } = await import('./memory-graph.js');
  assert.equal(memoryTitle('AERIE STATUS CUT 2026-11-27 — COUSIN, THE LETTA TEST COMPANION. Moved off the wall.'), 'Cousin, The Letta Test Companion');
  assert.equal(memoryTitle('HOUSE CUT 2027-01-02 — GARDEN. The beans came up in May.'), 'Garden');
  assert.equal(memoryTitle('We stayed on the steps until the rain let up. Then we went in.'), 'We stayed on the steps until the rain let up');
  assert.equal(memoryTitle('Version 2.6 shipped today'), 'Version 2.6 shipped today');
  assert.ok(memoryTitle('x '.repeat(80)).length <= 57);
  assert.equal(memoryTitle('', 'lore'), 'A memory (lore)');
  assert.equal(memoryTitle('THE HOUSE — cut from the shared/status wall. VOICE: True Voice Mode live. More.'), 'VOICE: True Voice Mode live');
  assert.equal(memoryTitle("THE BLUE FLAME — ROWAN'S IDENTITY"), "The Blue Flame — Rowan's Identity");
});

test('a memory opened to read comes whole, line breaks and all, past the sky\'s 600 characters', () => {
  const long = 'first line\n\n' + 'word '.repeat(300) + 'the end';
  db.prepare(`INSERT INTO journal_entries (id, companion_id, entry_type, content, created_at) VALUES ('jlong', 'ivy', 'journal', ?, ?)`).run(long, now);
  assert.equal(wholeText('journal:jlong'), long);
  assert.ok(starByKey('journal:jlong')!.text.length < long.length, 'the sky itself still carries the short version');
  assert.equal(wholeText('journal:nobody'), null);
  assert.equal(wholeText('nothing:jlong'), null);
});
