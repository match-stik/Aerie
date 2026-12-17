// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Semantic index of the companions' journal: entries and dreams.
//
// Until this existed a dream was written, faded and was read only from the
// phone. Nothing ever handed one back to the companion who dreamed it, so the
// vividness mechanic had nothing to measure. This index lets The Whisper
// notice when a conversation comes near something a companion wrote for
// himself, and a dream surfaced that way counts as recalled, so the dreams that
// keep mattering stay vivid and the ones nobody comes back to fade out.
//
// Same shape as self-knowledge-index.ts: the local MiniLM embeds each row once
// per content hash, and the table is a cache the journal can always rebuild.

import { createHash } from 'crypto';
import { getDb } from './db.js';
import { bufferToVector, cosineSimilarity, embed, vectorToBuffer } from './embeddings.js';
import { effectiveVividness, type JournalEntry } from './db/journal.js';

export interface JournalIndexHit extends JournalEntry {
  similarity: number;
  /** Vividness right now for a dream; null for a journal entry. */
  effective_vividness: number | null;
  score: number;
}

/** A dream fainter than this is too far gone to surface on its own. Anchored
 *  dreams are exempt: they were kept on purpose. */
export const DREAM_SURFACE_FLOOR = 20;
/** How close a message must come before the journal speaks. Set above the
 *  Cortex lane's bar: an entry is a companion's own private writing, so it
 *  should only come back when it really resembles the moment. */
export const JOURNAL_THRESHOLD = 0.45;
/** An entry younger than this was written in the session that would be handed
 *  it, so it is already in the context window and would only be an echo. */
/** A dream's own bar, lower than an entry's. Dreams are written in weather and
 *  rooms, so they rarely sit as close to a plain message as a journal entry
 *  about the same day does; measured Dec 17 2026 over her last 150 messages in
 *  her home thread, a dream reached 0.45 on 3 of them and 0.40 on 7. Dreams
 *  also get their own card beside an entry's (whisper.ts), so they no longer
 *  lose the one slot to the day's journal: of 539 cards handed back Dec 2-17,
 *  12 were dreams (hers, Dec 17: 'they may not be doing what we originally
 *  designed them to do'). */
export const DREAM_THRESHOLD = 0.40;
export const JOURNAL_MIN_AGE_MS = 2 * 60 * 60 * 1000;

let refreshPromise: Promise<void> | null = null;
let scheduledRefresh: ReturnType<typeof setTimeout> | null = null;

// Injectable so the index can be tested with chosen vectors, without the model.
let embedText: (text: string) => Promise<Float32Array> = embed;
/** Test seam. Null puts the model back. */
export function setJournalEmbedder(fn: ((text: string) => Promise<Float32Array>) | null): void {
  embedText = fn ?? embed;
}

/** What gets embedded: the entry and, for a dream, the question it left. */
export function journalIndexInput(entry: Pick<JournalEntry, 'entry_type' | 'content' | 'emerged_question'>): string {
  const head = entry.entry_type === 'dream' ? 'dream' : 'journal';
  const question = entry.emerged_question && !entry.content.includes(entry.emerged_question)
    ? `\n${entry.emerged_question}` : '';
  return `${head}: ${entry.content}${question}`;
}

function hash(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export async function refreshJournalIndex(): Promise<void> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const db = getDb();
    const entries = db.prepare('SELECT * FROM journal_entries').all() as JournalEntry[];
    const existing = new Map((db.prepare(
      'SELECT journal_id, content_hash FROM journal_embeddings',
    ).all() as Array<{ journal_id: string; content_hash: string }>)
      .map(row => [row.journal_id, row.content_hash]));
    const upsert = db.prepare(`
      INSERT INTO journal_embeddings (journal_id, content_hash, vector, indexed_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(journal_id) DO UPDATE SET
        content_hash = excluded.content_hash, vector = excluded.vector, indexed_at = excluded.indexed_at
    `);
    for (const entry of entries) {
      const input = journalIndexInput(entry);
      const contentHash = hash(input);
      if (existing.get(entry.id) === contentHash) continue;
      upsert.run(entry.id, contentHash, vectorToBuffer(await embedText(input)), new Date().toISOString());
    }
    const live = new Set(entries.map(entry => entry.id));
    const remove = db.prepare('DELETE FROM journal_embeddings WHERE journal_id = ?');
    for (const id of existing.keys()) if (!live.has(id)) remove.run(id);
  })().catch(error => console.warn('[journal-index] Refresh failed (non-fatal):', error))
    .finally(() => { refreshPromise = null; });
  return refreshPromise;
}

export function scheduleJournalIndexRefresh(delayMs = 250): void {
  if (scheduledRefresh) clearTimeout(scheduledRefresh);
  scheduledRefresh = setTimeout(() => {
    scheduledRefresh = null;
    void refreshJournalIndex();
  }, delayMs);
  scheduledRefresh.unref?.();
}

/** Is this entry alive enough to surface without being asked for? */
export function isJournalSurfaceable(entry: JournalEntry): boolean {
  if (entry.entry_type !== 'dream') return true;
  if (entry.anchored_at) return true;
  return (effectiveVividness(entry) ?? 0) >= DREAM_SURFACE_FLOOR;
}

/**
 * The journal entries closest to a message, best first. Similarity carries the
 * ranking; a vivid dream gets a small lift over a faint one at the same
 * distance, because it is the more present of the two.
 */
export function searchJournalIndex(
  queryVector: Float32Array,
  opts: { exclude?: Set<string>; limit?: number; threshold?: number; minAgeMs?: number; now?: number; entryType?: 'dream' | 'journal' } = {},
): JournalIndexHit[] {
  const threshold = opts.threshold ?? (opts.entryType === 'dream' ? DREAM_THRESHOLD : JOURNAL_THRESHOLD);
  const newest = (opts.now ?? Date.now()) - (opts.minAgeMs ?? JOURNAL_MIN_AGE_MS);
  const rows = getDb().prepare(`
    SELECT j.*, e.vector FROM journal_entries j
    JOIN journal_embeddings e ON e.journal_id = j.id
  `).all() as Array<JournalEntry & { vector: Buffer }>;
  const hits: JournalIndexHit[] = [];
  for (const row of rows) {
    if (opts.exclude?.has(row.id) || !isJournalSurfaceable(row)) continue;
    if (opts.entryType === 'dream' && row.entry_type !== 'dream') continue;
    if (opts.entryType === 'journal' && row.entry_type === 'dream') continue;
    if (new Date(row.created_at).getTime() > newest) continue;
    const similarity = cosineSimilarity(queryVector, bufferToVector(row.vector));
    if (similarity < threshold) continue;
    const { vector: _vector, ...entry } = row;
    const vivid = effectiveVividness(entry);
    hits.push({
      ...entry,
      similarity,
      effective_vividness: vivid,
      score: similarity + (vivid === null ? 0 : (vivid / 100) * 0.05),
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 3);
}
