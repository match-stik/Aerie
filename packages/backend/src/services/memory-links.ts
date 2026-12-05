// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Links between memories across the house's drawers.
//
// Cortex memories, journal entries and dreams, and self-knowledge were five
// separate drawers that never pointed at each other. This module
// finds the resemblances between them from the three semantic indexes the
// house already keeps, and stores them as `similar` links. The links that are
// facts are not copied here: a truth's source entry stays on self_knowledge,
// an anchored entry's Cortex memory on journal_entries, co-retrieval in
// cortex_memory_edges. linksFor() joins them all at read time.

import { getDb } from './db.js';
import { bufferToVector, cosineSimilarity } from './embeddings.js';
import { isArchiveRecord } from './archive-artifact.js';

export type MemoryKind = 'cortex' | 'journal' | 'self_knowledge';
export type LinkKind = 'similar' | 'became' | 'source' | 'recalled_together';

export interface VectorItem {
  kind: MemoryKind;
  id: string;
  vector: Float32Array;
}

/**
 * Two memories that look alike to the embedder but are plainly two different things. Different parts of one series are never
 * copies, and neither are two texts that share a heading but not most of their words.
 */
export function plainlyDifferent(a: string, b: string): boolean {
  const part = (t: string) => /\bpart\s+(\d+)\s+of\s+(\d+)\b/i.exec(t) ?? /\((\d+)\s*\/\s*(\d+)\)/.exec(t);
  const pa = part(a), pb = part(b);
  if (pa && pb && pa[2] === pb[2] && pa[1] !== pb[1]) return true;
  const words = (t: string) => new Set(t.toLowerCase().match(/[a-z0-9']{3,}/g) ?? []);
  const wa = words(a), wb = words(b);
  const [small, big] = wa.size <= wb.size ? [wa, wb] : [wb, wa];
  if (small.size < 8) return false;
  let shared = 0;
  for (const w of small) if (big.has(w)) shared++;
  return shared / small.size < 0.6;
}

export interface MemoryLink {
  from_kind: MemoryKind;
  from_id: string;
  to_kind: MemoryKind;
  to_id: string;
  kind: LinkKind;
  weight: number;
}

/** Two memories this close, in different drawers, are about the same thing. */
export const SIMILAR_THRESHOLD = 0.6;
/** Each memory keeps at most this many resemblance links, its closest. */
export const SIMILAR_PER_ITEM = 3;
/** Two Cortex memories this close are probably the same memory twice. Same bar
 *  the save-time duplicate warning uses (cortex-memory-quality.ts). */
export const DUPLICATE_THRESHOLD = 0.88;

const yieldNow = () => new Promise<void>(resolve => setImmediate(resolve));

/** A pair in one order every time, so the same link is never stored twice. */
function canonical(a: VectorItem, b: VectorItem): [VectorItem, VectorItem] {
  return `${a.kind}:${a.id}` <= `${b.kind}:${b.id}` ? [a, b] : [b, a];
}

export function linkKey(link: Pick<MemoryLink, 'from_kind' | 'from_id' | 'to_kind' | 'to_id' | 'kind'>): string {
  return `${link.kind}|${link.from_kind}:${link.from_id}|${link.to_kind}:${link.to_id}`;
}

/** Which pairs are worth comparing for resemblance. Cortex against Cortex is
 *  left to co-retrieval and the duplicate check: thousands of near neighbours
 *  in one drawer would drown the links between drawers, which are the point. */
function comparable(a: VectorItem, b: VectorItem): boolean {
  if (a.kind === 'cortex' && b.kind === 'cortex') return false;
  return !(a.kind === b.kind && a.id === b.id);
}

/**
 * Resemblance links across drawers: every pair above the threshold, then each
 * memory keeps only its closest few. A pair survives if either end keeps it,
 * so a dream with one strong match is not starved by a busy memory.
 */
export async function findSimilarityLinks(
  items: VectorItem[],
  opts: { threshold?: number; perItem?: number } = {},
): Promise<MemoryLink[]> {
  const threshold = opts.threshold ?? SIMILAR_THRESHOLD;
  const perItem = opts.perItem ?? SIMILAR_PER_ITEM;
  const best = new Map<string, Array<{ other: number; similarity: number }>>();
  const keep = (i: number, other: number, similarity: number) => {
    const key = String(i);
    const list = best.get(key) ?? [];
    list.push({ other, similarity });
    list.sort((x, y) => y.similarity - x.similarity);
    if (list.length > perItem) list.length = perItem;
    best.set(key, list);
  };
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (!comparable(items[i], items[j])) continue;
      const similarity = cosineSimilarity(items[i].vector, items[j].vector);
      if (similarity < threshold) continue;
      keep(i, j, similarity);
      keep(j, i, similarity);
    }
    if (i % 200 === 199) await yieldNow();
  }
  const links = new Map<string, MemoryLink>();
  for (const [key, list] of best) {
    const i = Number(key);
    for (const { other, similarity } of list) {
      const [a, b] = canonical(items[i], items[other]);
      const link: MemoryLink = { from_kind: a.kind, from_id: a.id, to_kind: b.kind, to_id: b.id, kind: 'similar', weight: Math.round(similarity * 1000) / 1000 };
      links.set(linkKey(link), link);
    }
  }
  return [...links.values()];
}

/** Cortex memories that are probably the same memory saved twice. */
export async function findDuplicatePairs(
  items: VectorItem[],
  threshold = DUPLICATE_THRESHOLD,
): Promise<Array<{ a: string; b: string; similarity: number }>> {
  const cortexItems = items.filter(item => item.kind === 'cortex');
  const pairs: Array<{ a: string; b: string; similarity: number }> = [];
  for (let i = 0; i < cortexItems.length; i++) {
    for (let j = i + 1; j < cortexItems.length; j++) {
      const similarity = cosineSimilarity(cortexItems[i].vector, cortexItems[j].vector);
      if (similarity < threshold) continue;
      const [a, b] = [cortexItems[i].id, cortexItems[j].id].sort();
      pairs.push({ a, b, similarity: Math.round(similarity * 1000) / 1000 });
    }
    if (i % 200 === 199) await yieldNow();
  }
  return pairs.sort((x, y) => y.similarity - x.similarity);
}

/** Every memory the house can compare, from the three semantic indexes. A
 *  superseded or expired Cortex memory and the archive plumbing are left out. */
export function loadVectorItems(): VectorItem[] {
  const db = getDb();
  const items: VectorItem[] = [];
  const cortexRows = db.prepare(`
    SELECT e.memory_id, e.content, e.domain, e.vector FROM cortex_memory_embeddings e
    LEFT JOIN cortex_memory_quality q ON q.memory_id = e.memory_id
    WHERE q.superseded_by IS NULL
      AND (q.valid_until IS NULL OR julianday(q.valid_until) > julianday('now'))
  `).all() as Array<{ memory_id: string; content: string; domain: string | null; vector: Buffer }>;
  for (const row of cortexRows) {
    if (isArchiveRecord({ content: row.content, domain: row.domain ?? undefined })) continue;
    items.push({ kind: 'cortex', id: row.memory_id, vector: bufferToVector(row.vector) });
  }
  const journalRows = db.prepare(`
    SELECT e.journal_id, e.vector FROM journal_embeddings e JOIN journal_entries j ON j.id = e.journal_id
  `).all() as Array<{ journal_id: string; vector: Buffer }>;
  for (const row of journalRows) items.push({ kind: 'journal', id: row.journal_id, vector: bufferToVector(row.vector) });
  const skRows = db.prepare(`
    SELECT e.self_knowledge_id, e.vector FROM self_knowledge_embeddings e
    JOIN self_knowledge sk ON sk.id = e.self_knowledge_id
    WHERE sk.status IN ('accepted', 'proposed')
  `).all() as Array<{ self_knowledge_id: string; vector: Buffer }>;
  for (const row of skRows) items.push({ kind: 'self_knowledge', id: row.self_knowledge_id, vector: bufferToVector(row.vector) });
  return items;
}

/**
 * Replace the stored resemblance links with tonight's, keeping each surviving
 * link's first-seen date. Returns the links that are new tonight.
 */
export function replaceSimilarityLinks(links: MemoryLink[], now = new Date().toISOString()): MemoryLink[] {
  const db = getDb();
  const before = new Map((db.prepare(`SELECT * FROM memory_links WHERE kind = 'similar'`).all() as Array<MemoryLink & { created_at: string }>)
    .map(row => [linkKey(row), row.created_at]));
  const fresh: MemoryLink[] = [];
  const insert = db.prepare(`
    INSERT INTO memory_links (from_kind, from_id, to_kind, to_id, kind, weight, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.transaction(() => {
    db.prepare(`DELETE FROM memory_links WHERE kind = 'similar'`).run();
    for (const link of links) {
      const first = before.get(linkKey(link));
      if (!first) fresh.push(link);
      insert.run(link.from_kind, link.from_id, link.to_kind, link.to_id, link.kind, link.weight, first ?? now, now);
    }
  })();
  return fresh;
}

/**
 * Every link the house knows about, from wherever each kind is kept. Optional
 * `around` narrows to the links touching those nodes (as "kind:id").
 */
export function allLinks(opts: { around?: Set<string> } = {}): MemoryLink[] {
  const db = getDb();
  const links: MemoryLink[] = [];
  links.push(...(db.prepare(`SELECT from_kind, from_id, to_kind, to_id, kind, weight FROM memory_links`).all() as MemoryLink[]));
  for (const row of db.prepare(`SELECT id, cortex_memory_id FROM journal_entries WHERE cortex_memory_id IS NOT NULL`).all() as Array<{ id: string; cortex_memory_id: string }>) {
    links.push({ from_kind: 'journal', from_id: row.id, to_kind: 'cortex', to_id: row.cortex_memory_id, kind: 'became', weight: 1 });
  }
  for (const row of db.prepare(`SELECT id, source_id FROM self_knowledge WHERE source_id IS NOT NULL AND source_type IN ('journal', 'dream')`).all() as Array<{ id: string; source_id: string }>) {
    links.push({ from_kind: 'journal', from_id: row.source_id, to_kind: 'self_knowledge', to_id: row.id, kind: 'source', weight: 1 });
  }
  for (const row of db.prepare(`SELECT memory_a, memory_b, weight FROM cortex_memory_edges`).all() as Array<{ memory_a: string; memory_b: string; weight: number }>) {
    links.push({ from_kind: 'cortex', from_id: row.memory_a, to_kind: 'cortex', to_id: row.memory_b, kind: 'recalled_together', weight: row.weight });
  }
  if (!opts.around) return links;
  const around = opts.around;
  return links.filter(link => around.has(`${link.from_kind}:${link.from_id}`) || around.has(`${link.to_kind}:${link.to_id}`));
}

/** Two Cortex memories that came up together in the Whisper, ever. */
export function recalledTogether(a: string, b: string): boolean {
  const [x, y] = [a, b].sort();
  return !!getDb().prepare('SELECT 1 FROM cortex_memory_edges WHERE memory_a = ? AND memory_b = ?').get(x, y);
}
