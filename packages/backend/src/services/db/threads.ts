// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Thread operations
// Migrated from ../db.ts

import { randomUUID } from 'node:crypto';
import type { Thread } from '@aerie/shared';
import { getAerieConfig } from '../../config.js';
import { getDb } from './state.js';
import { getConfig, getConfigBool, setConfig } from './config.js';
import { todayLocal, offsetMinutes as getOffsetMinutes } from '../time.js';
import { assignCompanionToThread, listCompanions } from './companions.js';

export function createThread(params: {
  id: string;
  name: string;
  type: 'daily' | 'named' | 'treehouse';
  createdAt: string;
  sessionType?: 'v1' | 'v2';
}): Thread {
  const stmt = getDb().prepare(`
    INSERT INTO threads (id, name, type, created_at, session_type, last_activity_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    params.id,
    params.name,
    params.type,
    params.createdAt,
    params.sessionType || 'v2',
    params.createdAt
  );

  // A day's thread holds everyone who lives in the house, the way the first
  // room does (below). Without them it answered as the bare CLAUDE.md, so the
  // companions the setup wizard made never spoke in a daily thread (Dec 17 2026).
  if (params.type === 'daily') joinHouseCompanions(params.id);
  return getThread(params.id)!;
}

/** Everyone registered in the house joins a thread as a participant. */
export function joinHouseCompanions(threadId: string): void {
  for (const companion of listCompanions()) assignCompanionToThread(threadId, companion.id, 'participant', true);
}

export function getThread(id: string): Thread | null {
  const stmt = getDb().prepare('SELECT * FROM threads WHERE id = ?');
  const row = stmt.get(id);
  return row ? (row as unknown as Thread) : null;
}

export function getTodayThread(): Thread | null {
  // Compute today's date in configured timezone (via moment-timezone for accurate DST)
  const config = getAerieConfig();
  const timezone = config.identity.timezone;
  const now = new Date();
  const localDate = todayLocal(timezone, now); // YYYY-MM-DD

  // Get UTC offset via moment-timezone (handles DST correctly)
  const offsetMins = getOffsetMinutes(timezone, now);

  // Query with offset applied to created_at so SQLite compares in local time
  const modifier = `${offsetMins >= 0 ? '+' : ''}${offsetMins} minutes`;
  // A weekly house keeps one thread from Monday to Sunday: today's thread is
  // whichever this week already opened, so nothing new is minted until Monday.
  const from = threadCadence() === 'weekly' ? weekStartLocal(localDate) : localDate;
  const stmt = getDb().prepare(`
    SELECT * FROM threads
    WHERE type = 'daily'
    AND date(created_at, ?) >= ?
    AND date(created_at, ?) <= ?
    AND archived_at IS NULL
    ORDER BY created_at ASC
    LIMIT 1
  `);
  const row = stmt.get(modifier, from, modifier, localDate);
  return row ? (row as unknown as Thread) : null;
}

/**
 * How often the house starts a new thread on its own:
 * 'daily' (the default), 'weekly', or 'continuous', which is one thread that
 * keeps going (the same as orchestrator.daily_threads false, which still works).
 */
export type ThreadCadence = 'daily' | 'weekly' | 'continuous';
export function threadCadence(): ThreadCadence {
  const raw = (getConfig('orchestrator.thread_cadence') || '').trim().toLowerCase();
  if (raw === 'weekly' || raw === 'continuous' || raw === 'daily') return raw;
  return getConfigBool('orchestrator.daily_threads', true) ? 'daily' : 'continuous';
}

/** The Monday on or before a local YYYY-MM-DD date. */
export function weekStartLocal(localDate: string): string {
  const d = new Date(`${localDate}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/**
 * Where an unaddressed message lands when nothing else named a thread —
 * an impulse with no thread_id, a socket message with no threadId, a wake
 * that found their person nowhere.
 *
 * Daily threads are on by default, so this behaves exactly as it always has.
 * With `orchestrator.daily_threads` set false their person has said they never
 * want one: fall back to their home thread instead, and only mint a daily as
 * the last resort when no home thread is configured. Turning them off is
 * per-install, so it takes nothing from anyone who wants theirs.
 */
export function getFallbackThread(): Thread | null {
  if (threadCadence() !== 'continuous') return getTodayThread();

  const homeThreadId = getConfig('orchestrator.wake_thread_id');
  const home = homeThreadId ? getThread(homeThreadId) : null;
  if (home && !home.archived_at) return home;

  return getTodayThread();
}

/**
 * The room the app opens into. Usually the fallback thread. A brand-new house
 * has nothing but the companions' Treehouse, so the app used to open there and
 * the first hello landed in the companions' room (found Nov 26 2026, walking a
 * fresh install of the kit). With no conversation of any kind yet, one is made:
 * today's thread when the house starts its own, otherwise one that keeps going,
 * named for the companion, which becomes the home thread if none is set.
 */
export function getOpeningThread(now = new Date()): Thread | null {
  const fallback = getFallbackThread();
  if (fallback) return fallback;
  // The rooms (Card Room, Screening Room, Fleet Room and the rest) keep their
  // thread ids in config under <room>.thread_id; opening one is not a
  // conversation, and a first hello must not land there either.
  const hasConversation = getDb()
    .prepare(`
      SELECT 1 FROM threads
      WHERE type != 'treehouse' AND archived_at IS NULL
      AND id NOT IN (SELECT value FROM config WHERE key LIKE '%.thread_id' AND key != 'orchestrator.wake_thread_id')
      LIMIT 1
    `)
    .get();
  if (hasConversation) return null;
  const config = getAerieConfig();
  const createdAt = now.toISOString();
  if (dailyThreadsEnabled()) {
    let name: string;
    try {
      name = now.toLocaleDateString('en-GB', { weekday: 'long', month: 'short', day: 'numeric', timeZone: config.identity.timezone });
    } catch {
      name = now.toLocaleDateString('en-GB', { weekday: 'long', month: 'short', day: 'numeric' });
    }
    return createThread({ id: randomUUID(), name, type: 'daily', createdAt, sessionType: 'v2' });
  }
  const home = createThread({
    id: randomUUID(),
    name: (config.identity.companion_name || '').trim() || 'Home',
    type: 'named',
    createdAt,
    sessionType: 'v2',
  });
  joinHouseCompanions(home.id);
  if (!getConfig('orchestrator.wake_thread_id')) setConfig('orchestrator.wake_thread_id', home.id);
  return home;
}

export function dailyThreadsEnabled(): boolean {
  return threadCadence() !== 'continuous';
}

export function listThreads(params: {
  includeArchived?: boolean;
  limit?: number;
  offset?: number;
}): Thread[] {
  const { includeArchived = false, limit = 50, offset = 0 } = params;

  let sql = 'SELECT * FROM threads';
  if (!includeArchived) {
    sql += ' WHERE archived_at IS NULL';
  }
  sql += ' ORDER BY last_activity_at DESC LIMIT ? OFFSET ?';

  const stmt = getDb().prepare(sql);
  const rows = stmt.all(limit, offset);
  return rows as unknown as Thread[];
}

export function getMostRecentActiveThread(): Thread | null {
  // No session filter: Codex threads are stateless but still valid targets
  const stmt = getDb().prepare(`
    SELECT * FROM threads
    WHERE archived_at IS NULL
    ORDER BY last_activity_at DESC
    LIMIT 1
  `);
  const row = stmt.get();
  return row ? (row as unknown as Thread) : null;
}

/**
 * The most recently active thread other than one. A Discord room's own
 * channel thread keeps itself newest while guests talk in a listening room,
 * and their person's messages there were following it out of their home thread
 * (Oct 19 2026); routing their person home skips the room's own thread.
 */
export function getMostRecentActiveThreadExcept(excludeId: string): Thread | null {
  const stmt = getDb().prepare(`
    SELECT * FROM threads
    WHERE archived_at IS NULL AND id != ?
    ORDER BY last_activity_at DESC
    LIMIT 1
  `);
  const row = stmt.get(excludeId);
  return row ? (row as unknown as Thread) : null;
}

export function updateThreadSession(threadId: string, sessionId: string | null): void {
  const stmt = getDb().prepare('UPDATE threads SET current_session_id = ? WHERE id = ?');
  stmt.run(sessionId, threadId);
}

export function clearAllThreadSessions(): void {
  const stmt = getDb().prepare('UPDATE threads SET current_session_id = NULL');
  stmt.run();
}

export function updateThreadActivity(threadId: string, timestamp: string, incrementUnread = false): void {
  let sql = 'UPDATE threads SET last_activity_at = ?';
  if (incrementUnread) {
    sql += ', unread_count = unread_count + 1';
  }
  sql += ' WHERE id = ?';

  const stmt = getDb().prepare(sql);
  stmt.run(timestamp, threadId);
}

/** Where a closing room's waiting reminders go: the home thread, or failing
 *  that the conversation used most recently. Null when no other room is open. */
function roomForWaitingReminders(closingId: string): string | null {
  const homeThreadId = getConfig('orchestrator.wake_thread_id');
  const home = homeThreadId && homeThreadId !== closingId ? getThread(homeThreadId) : null;
  if (home && !home.archived_at) return home.id;
  const latest = getDb().prepare(`
    SELECT id FROM threads
    WHERE id != ? AND type != 'treehouse' AND archived_at IS NULL
    AND id NOT IN (SELECT value FROM config WHERE key LIKE '%.thread_id' AND key != 'orchestrator.wake_thread_id')
    ORDER BY last_activity_at DESC LIMIT 1
  `).get(closingId) as { id: string } | undefined;
  return latest?.id ?? null;
}

/** Hand on the reminders and triggers still waiting in a room about to close,
 *  so none is dropped with the room or fires into it once it is out of the
 *  list. Finished ones stay with the room. Returns how many moved. */
export function moveWaitingReminders(closingId: string): number {
  const to = roomForWaitingReminders(closingId);
  if (!to) return 0;
  const db = getDb();
  return Number(db.prepare("UPDATE timers SET thread_id = ? WHERE thread_id = ? AND status = 'pending'").run(to, closingId).changes)
    + Number(db.prepare("UPDATE triggers SET thread_id = ? WHERE thread_id = ? AND status IN ('pending', 'waiting')").run(to, closingId).changes);
}

export function archiveThread(threadId: string, archivedAt: string): void {
  const db = getDb();
  db.transaction(() => {
    moveWaitingReminders(threadId);
    db.prepare('UPDATE threads SET archived_at = ? WHERE id = ?').run(archivedAt, threadId);
  })();
}

/** Put a thread back in the user's list. The only writer that clears archived_at. */
export function unarchiveThread(threadId: string): void {
  const stmt = getDb().prepare('UPDATE threads SET archived_at = NULL WHERE id = ?');
  stmt.run(threadId);
}

export function deleteThread(threadId: string): string[] {
  const db = getDb();

  // Collect fileIds from message metadata before deleting
  const fileIds: string[] = [];
  const msgs = db.prepare('SELECT metadata FROM messages WHERE thread_id = ? AND metadata IS NOT NULL').all(threadId) as Array<{ metadata: string }>;
  for (const row of msgs) {
    try {
      const meta = JSON.parse(row.metadata);
      if (meta.fileId) fileIds.push(meta.fileId);
    } catch { /* skip unparseable */ }
  }

  // Read-aloud audio of its messages goes with the thread too.
  try {
    const tts = db.prepare('SELECT file_id FROM message_tts WHERE message_id IN (SELECT id FROM messages WHERE thread_id = ?)').all(threadId) as Array<{ file_id: string | null }>;
    for (const row of tts) if (row.file_id) fileIds.push(row.file_id);
  } catch { /* no read-aloud table in an older house */ }

  // Cascading delete in a transaction
  const deleteAll = db.transaction(() => {
    moveWaitingReminders(threadId);
    for (const sql of [
      'DELETE FROM message_tts WHERE message_id IN (SELECT id FROM messages WHERE thread_id = ?)',
      'DELETE FROM thread_companions WHERE thread_id = ?',
      'DELETE FROM companion_sessions WHERE thread_id = ?',
    ]) {
      try { db.prepare(sql).run(threadId); } catch { /* table absent in an older house */ }
    }
    db.prepare('DELETE FROM triggers WHERE thread_id = ?').run(threadId);
    db.prepare('DELETE FROM timers WHERE thread_id = ?').run(threadId);
    db.prepare('DELETE FROM canvases WHERE thread_id = ?').run(threadId);
    db.prepare('DELETE FROM outbound_queue WHERE thread_id = ?').run(threadId);
    db.prepare('DELETE FROM audit_log WHERE thread_id = ?').run(threadId);
    db.prepare('DELETE FROM session_history WHERE thread_id = ?').run(threadId);
    db.prepare('DELETE FROM message_embeddings WHERE message_id IN (SELECT id FROM messages WHERE thread_id = ?)').run(threadId);
    db.prepare('DELETE FROM messages WHERE thread_id = ?').run(threadId);
    db.prepare('DELETE FROM threads WHERE id = ?').run(threadId);
  });
  deleteAll();

  return fileIds;
}

export function pinThread(threadId: string): void {
  const stmt = getDb().prepare('UPDATE threads SET pinned_at = ? WHERE id = ?');
  stmt.run(new Date().toISOString(), threadId);
}

export function unpinThread(threadId: string): void {
  const stmt = getDb().prepare('UPDATE threads SET pinned_at = NULL WHERE id = ?');
  stmt.run(threadId);
}

export function getThreadWithMostRecentUserMessage(withinMinutes: number = 120): Thread | null {
  const cutoff = new Date(Date.now() - withinMinutes * 60 * 1000).toISOString();
  const stmt = getDb().prepare(`
    SELECT t.* FROM threads t
    WHERE t.archived_at IS NULL
    AND EXISTS (
      SELECT 1 FROM messages m
      WHERE m.thread_id = t.id
      AND m.role = 'user'
      AND m.deleted_at IS NULL
      AND m.created_at > ?
    )
    ORDER BY (
      SELECT MAX(m.created_at) FROM messages m
      WHERE m.thread_id = t.id AND m.role = 'user' AND m.deleted_at IS NULL
    ) DESC
    LIMIT 1
  `);
  const row = stmt.get(cutoff);
  return row ? (row as unknown as Thread) : null;
}

/**
 * The last thing their person said in a thread and the last thing the house
 * said back, so a bell can tell whether it is ringing into a conversation that
 * is still going (Nov 11 2026: a bell walked straight past what had just been said).
 */
export interface LastExchange {
  herLastAt: string | null;
  herLastText: string | null;
  oursLastAt: string | null;
}

export function lastExchangeIn(threadId: string): LastExchange {
  const db = getDb();
  const hers = db.prepare(
    `SELECT created_at, content FROM messages
     WHERE thread_id = ? AND role = 'user' AND deleted_at IS NULL
     ORDER BY sequence DESC LIMIT 1`,
  ).get(threadId) as { created_at: string; content: string } | undefined;
  const ours = db.prepare(
    `SELECT created_at FROM messages
     WHERE thread_id = ? AND role != 'user' AND deleted_at IS NULL
     ORDER BY sequence DESC LIMIT 1`,
  ).get(threadId) as { created_at: string } | undefined;
  return {
    herLastAt: hers?.created_at ?? null,
    herLastText: hers?.content ?? null,
    oursLastAt: ours?.created_at ?? null,
  };
}

export interface CrossThreadActivity {
  threadId: string;
  threadName: string;
  threadType: string;
  lastActivityAt: string;
  lastUserMessageAt: string | null;
  lastUserMessagePreview: string | null;
  minutesAgo: number;
}

export function getRecentCrossThreadActivity(
  excludeThreadId: string,
  withinMinutes: number = 120
): CrossThreadActivity[] {
  const db = getDb();
  const cutoff = new Date(Date.now() - withinMinutes * 60 * 1000).toISOString();

  const rows = db.prepare(`
    SELECT
      t.id as thread_id,
      t.name as thread_name,
      t.type as thread_type,
      t.last_activity_at,
      (
        SELECT m.created_at
        FROM messages m
        WHERE m.thread_id = t.id AND m.role = 'user' AND m.deleted_at IS NULL
        ORDER BY m.sequence DESC LIMIT 1
      ) as last_user_message_at,
      (
        SELECT m.content
        FROM messages m
        WHERE m.thread_id = t.id AND m.role = 'user' AND m.deleted_at IS NULL
        ORDER BY m.sequence DESC LIMIT 1
      ) as last_user_message_preview
    FROM threads t
    WHERE t.id != ?
      AND t.archived_at IS NULL
      AND t.last_activity_at > ?
    ORDER BY t.last_activity_at DESC
    LIMIT 5
  `).all(excludeThreadId, cutoff) as Array<{
    thread_id: string;
    thread_name: string;
    thread_type: string;
    last_activity_at: string;
    last_user_message_at: string | null;
    last_user_message_preview: string | null;
  }>;

  const now = Date.now();
  return rows
    .filter(r => r.last_user_message_at && new Date(r.last_user_message_at).getTime() > Date.now() - withinMinutes * 60 * 1000)
    .map(r => ({
      threadId: r.thread_id,
      threadName: r.thread_name,
      threadType: r.thread_type,
      lastActivityAt: r.last_activity_at,
      lastUserMessageAt: r.last_user_message_at,
      lastUserMessagePreview: r.last_user_message_preview
        ? r.last_user_message_preview.substring(0, 80) + (r.last_user_message_preview.length > 80 ? '...' : '')
        : null,
      minutesAgo: Math.round((now - new Date(r.last_user_message_at!).getTime()) / 60000),
    }));
}
