// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Digest embeddings: a vector for each block of a day's digest, for search.

import { getDb } from './state.js';

interface DigestEmbedding {
  digest_id: string;
  date: string;
  block_index: number;
  vector: Buffer;
  content: string;
  created_at: string;
}

/** One block's vector, replacing any that block had. */
export function saveDigestEmbedding(digestId: string, date: string, blockIndex: number, vector: Buffer, content: string): void {
  getDb().prepare(
    'INSERT OR REPLACE INTO digest_embeddings (digest_id, date, block_index, vector, content, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(digestId, date, blockIndex, vector, content, new Date().toISOString());
}

/** Every block's vector, newest day first and each day's blocks in order. */
export function getAllDigestEmbeddings(): DigestEmbedding[] {
  return getDb().prepare('SELECT * FROM digest_embeddings ORDER BY date DESC, block_index ASC').all() as DigestEmbedding[];
}
