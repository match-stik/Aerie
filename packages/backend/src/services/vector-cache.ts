// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Every message vector held in memory, so a semantic search is a loop over
// numbers rather than a database read. It's filled once at start and kept up
// to date as messages are embedded; digest blocks can be added too. About 15 MB
// at ten thousand vectors.

// The connection is read straight from db/state.js, not through the db barrel:
// db/messages.ts imports this file, and going back through db.js made a
// circular import (cards.ts, then messages, then here, then the barrel, then
// solitaire, which arrived inside cards.ts while its registry wasn't ready).
import { getDb } from './db/state.js';
import { EMBEDDING_DIM } from './embeddings.js';

interface Held {
  messageId: string;
  threadId: string;
  threadName: string;
  role: string;
  createdAt: string;
}

export interface SearchFilter {
  threadId?: string;
  role?: string;
  after?: string;
  before?: string;
}

export interface SemanticSearchResult {
  messageId: string;
  threadId: string;
  threadName: string;
  role: string;
  createdAt: string;
  similarity: number;
}

/** What each vector belongs to; held[i] owns numbers i * EMBEDDING_DIM onward in `numbers`. */
let held: Held[] = [];
let numbers = new Float32Array(0);
let slotOf = new Map<string, number>();
let ready = false;

/** A stored vector's bytes as floats. */
function floatsOf(bytes: Buffer): Float32Array {
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

/** Reads every vector of a message that isn't deleted into memory. Called once at start. */
export function loadVectorCache(): void {
  const rows = getDb().prepare(
    `SELECT e.message_id, e.vector, m.thread_id, m.role, m.created_at, t.name AS thread_name
     FROM message_embeddings e JOIN messages m ON m.id = e.message_id JOIN threads t ON t.id = m.thread_id
     WHERE m.deleted_at IS NULL`,
  ).all() as Array<{ message_id: string; vector: Buffer; thread_id: string; role: string; created_at: string; thread_name: string }>;

  numbers = new Float32Array(rows.length * EMBEDDING_DIM);
  held = [];
  slotOf = new Map();
  rows.forEach((row, slot) => {
    numbers.set(floatsOf(row.vector), slot * EMBEDDING_DIM);
    held.push({ messageId: row.message_id, threadId: row.thread_id, threadName: row.thread_name, role: row.role, createdAt: row.created_at });
    slotOf.set(row.message_id, slot);
  });
  ready = true;
  console.log(`[vector-cache] Loaded ${rows.length} vectors (${(numbers.byteLength / 1024 / 1024).toFixed(1)} MB)`);
}

/** Puts one vector in memory under an id, replacing the one it had. Does nothing before the cache is loaded. */
function keep(id: string, vector: Float32Array, about: Held): void {
  if (!ready) return;
  const slot = slotOf.get(id);
  if (slot !== undefined) {
    numbers.set(vector, slot * EMBEDDING_DIM);
    held[slot] = about;
    return;
  }
  // Room for the next vector, doubling when full: copying the whole store for
  // every new message cost ~60 MB a message in a large house.
  const needed = (held.length + 1) * EMBEDDING_DIM;
  if (numbers.length < needed) {
    const grown = new Float32Array(Math.max(needed, numbers.length * 2));
    grown.set(numbers);
    numbers = grown;
  }
  numbers.set(vector, held.length * EMBEDDING_DIM);
  slotOf.set(id, held.length);
  held.push(about);
}

/** A message's vector, just embedded. */
export function cacheEmbedding(messageId: string, vector: Float32Array, meta: {
  threadId: string; threadName: string; role: string; createdAt: string;
}): void {
  keep(messageId, vector, { messageId, ...meta });
}

/** A digest block's vector, searchable with the messages under the role 'digest'. */
export function cacheDigestEmbedding(digestId: string, vector: Float32Array, meta: {
  date: string; content: string;
}): void {
  keep(digestId, vector, { messageId: digestId, threadId: '', threadName: `Digest ${meta.date}`, role: 'digest', createdAt: new Date().toISOString() });
}

function passes(item: Held, filter?: SearchFilter): boolean {
  if (!filter) return true;
  if (filter.threadId && item.threadId !== filter.threadId) return false;
  if (filter.role && item.role !== filter.role) return false;
  if (filter.after && item.createdAt < filter.after) return false;
  if (filter.before && item.createdAt > filter.before) return false;
  return true;
}

/**
 * The `limit` closest vectors to `query`, closest first, after the filter.
 * Vectors are unit length, so closeness is their dot product. The best so far
 * are kept in a small list sorted weakest first, so most vectors are turned
 * away by one comparison with its first entry.
 */
export function searchVectors(query: Float32Array, limit: number, filter?: SearchFilter): SemanticSearchResult[] {
  if (!ready || held.length === 0) return [];
  const best: SemanticSearchResult[] = [];
  let weakest = -Infinity;
  for (let slot = 0; slot < held.length; slot++) {
    const item = held[slot];
    if (!passes(item, filter)) continue;
    let similarity = 0;
    const start = slot * EMBEDDING_DIM;
    for (let d = 0; d < EMBEDDING_DIM; d++) similarity += query[d] * numbers[start + d];
    if (best.length < limit) {
      best.push({ ...item, similarity });
      if (best.length === limit) {
        best.sort((a, b) => a.similarity - b.similarity);
        weakest = best[0].similarity;
      }
    } else if (similarity > weakest) {
      best[0] = { ...item, similarity };
      best.sort((a, b) => a.similarity - b.similarity);
      weakest = best[0].similarity;
    }
  }
  return best.sort((a, b) => b.similarity - a.similarity);
}

export function getCacheStats(): { loaded: boolean; count: number; memoryMb: number } {
  return { loaded: ready, count: held.length, memoryMb: Math.round((held.length * EMBEDDING_DIM * 4 / 1024 / 1024) * 10) / 10 };
}
