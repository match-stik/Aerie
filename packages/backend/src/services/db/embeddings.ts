// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Message embeddings: one vector per message, kept for semantic search. Only
// a message worth searching gets one: text, not from the system, not deleted,
// and longer than ten characters.

import { getDb } from './state.js';

interface StoredEmbedding {
  message_id: string;
  vector: Buffer;
  thread_id: string;
  role: string;
  content: string;
  created_at: string;
  thread_name: string;
}

interface WaitingMessage {
  id: string;
  content: string;
  role: string;
  content_type: string;
}

/** The messages that deserve a vector, as a WHERE clause over messages aliased m. */
const SEARCHABLE = "m.deleted_at IS NULL AND m.role != 'system' AND m.content_type = 'text' AND length(m.content) > 10";

/** A message's vector, replacing any it had. */
export function saveEmbedding(messageId: string, vector: Buffer): void {
  getDb().prepare('INSERT OR REPLACE INTO message_embeddings (message_id, vector, created_at) VALUES (?, ?, ?)')
    .run(messageId, vector, new Date().toISOString());
}

/** Every stored vector with its message and thread, leaving out deleted messages; one thread's when given. */
export function getAllEmbeddings(threadId?: string): StoredEmbedding[] {
  const sql = `SELECT e.message_id, e.vector, m.thread_id, m.role, m.content, m.created_at, t.name AS thread_name
    FROM message_embeddings e JOIN messages m ON m.id = e.message_id JOIN threads t ON t.id = m.thread_id
    WHERE m.deleted_at IS NULL${threadId ? ' AND m.thread_id = ?' : ''}`;
  return getDb().prepare(sql).all(...(threadId ? [threadId] : [])) as StoredEmbedding[];
}

/** Searchable messages that have no vector yet, newest first. */
export function getUnembeddedMessages(limit: number = 50): WaitingMessage[] {
  return getDb().prepare(
    `SELECT m.id, m.content, m.role, m.content_type FROM messages m
     LEFT JOIN message_embeddings e ON e.message_id = m.id
     WHERE e.message_id IS NULL AND ${SEARCHABLE}
     ORDER BY m.created_at DESC LIMIT ?`,
  ).all(limit) as WaitingMessage[];
}

/** How many vectors are stored, against how many messages deserve one. */
export function getEmbeddingCount(): { embedded: number; total: number } {
  const count = (sql: string) => (getDb().prepare(sql).get() as { c: number }).c;
  return {
    embedded: count('SELECT COUNT(*) AS c FROM message_embeddings'),
    total: count(`SELECT COUNT(*) AS c FROM messages m WHERE ${SEARCHABLE}`),
  };
}
