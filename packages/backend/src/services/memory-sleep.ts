// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The nightly tidy-up: the brain's own sleep.
//
// Once a night, before the early corridor bell, the house looks over its whole
// memory at once, which nothing else ever does. It:
//   - links memories across drawers by resemblance (memory-links.ts), so a
//     dream, the Cortex memory it echoes and the truth it taught point at each
//     other, and the map can draw them;
//   - notices Cortex memories that are probably the same memory saved twice.
//     A pair with the very same words, or where one is an earlier draft held
//     whole inside the other, it sets aside by itself, because nothing
//     is lost by it. A pair that reads alike but differs is left for the
//     companions to settle, and their person can too. Setting aside only marks one
//     superseded on this side, so Cortex keeps every word;
//   - picks a few of tonight's new links as material to dream from, handed to
//     the early corridor bell, so dreams start coming from the brain as well
//     as going into it.
// Local and read-only toward Cortex: it works from the house's own indexes.

import { randomUUID } from 'crypto';
import { getAerieConfig } from '../config.js';
import { getDb, getConfig, setConfig } from './db.js';
import { memoryReceipt } from './memory-ledger.js';
import { localHour, todayLocal } from './time.js';
import { refreshJournalIndex } from './journal-index.js';
import { refreshSelfKnowledgeIndex } from './self-knowledge-index.js';
import { findDuplicatePairs, findSimilarityLinks, plainlyDifferent, loadVectorItems, replaceSimilarityLinks, type MemoryKind, type MemoryLink } from './memory-links.js';
import { effectiveVividness, type JournalEntry } from './db/journal.js';

/** The hours (house time) the pass may run in: after people are likeliest to be
 *  done for the night and before the 4 AM corridor bell reads its seeds. */
export const SLEEP_WINDOW = { from: 2, until: 4 };
const MAX_PROPOSALS_PER_NIGHT = 20;
const SEED_COUNT = 3;

/** A draft shorter than this is only set aside by the house when the words are identical. */
const DRAFT_MIN_CHARS = 200;
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** How two look-alike memories relate: the very same words, one held whole
 *  inside the other (an earlier draft of it), or genuinely different. */
export function compareWords(a: string, b: string): 'same' | 'a_in_b' | 'b_in_a' | 'different' {
  const fa = flat(a), fb = flat(b);
  if (fa === fb) return 'same';
  const within = (small: string, big: string, raw: string) => small.length >= DRAFT_MIN_CHARS && small.length < big.length
    && raw.split('\n').map(flat).filter(Boolean).every(line => big.includes(line));
  if (within(fa, fb, a)) return 'a_in_b';
  if (within(fb, fa, b)) return 'b_in_a';
  return 'different';
}

/** Set one of a look-alike pair aside without asking, when nothing is lost by
 *  it: the same words (keep the newer), or a draft held whole inside the other
 *  (keep the fuller). Returns the memory set aside, or null if they differ. */
export function settleCopy(idA: string, idB: string): string | null {
  const db = getDb();
  const row = (id: string) => db.prepare(`SELECT e.content, e.source_created_at, q.superseded_by FROM cortex_memory_embeddings e
    LEFT JOIN cortex_memory_quality q ON q.memory_id = e.memory_id WHERE e.memory_id = ?`).get(id) as
    { content: string; source_created_at: string | null; superseded_by: string | null } | undefined;
  const a = row(idA), b = row(idB);
  if (!a || !b || a.superseded_by || b.superseded_by) return null;
  const relation = compareWords(a.content, b.content);
  if (relation === 'different') return null;
  const aIsOlder = (a.source_created_at ?? '') < (b.source_created_at ?? '') || ((a.source_created_at ?? '') === (b.source_created_at ?? '') && idA < idB);
  const retire = relation === 'a_in_b' ? idA : relation === 'b_in_a' ? idB : aIsOlder ? idA : idB;
  const keep = retire === idA ? idB : idA;
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO cortex_memory_quality (memory_id, superseded_by, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(memory_id) DO UPDATE SET superseded_by = excluded.superseded_by, updated_at = excluded.updated_at`).run(retire, keep, now);
  db.prepare(`UPDATE memory_tidy_proposals SET status = 'merged', resolved_at = ? WHERE status = 'open'
    AND ((memory_a = ? AND memory_b = ?) OR (memory_a = ? AND memory_b = ?))`).run(now, idA, idB, idB, idA);
  return retire;
}

export interface DreamSeed { a: { kind: MemoryKind; id: string }; b: { kind: MemoryKind; id: string }; weight: number }

let running: Promise<Record<string, unknown>> | null = null;

function houseTimezone(): string {
  try { return getAerieConfig().identity?.timezone?.trim() || 'UTC'; } catch { return 'UTC'; }
}

/** Tonight's dream material: new links first, the strongest of them, and only
 *  across drawers or between two journal entries — never two Cortex memories,
 *  which would be a near-duplicate, not an association. */
export function pickDreamSeeds(fresh: MemoryLink[], all: MemoryLink[], count = SEED_COUNT): DreamSeed[] {
  const usable = (l: MemoryLink) => !(l.from_kind === 'cortex' && l.to_kind === 'cortex');
  const pool = [...fresh.filter(usable).sort((x, y) => y.weight - x.weight)];
  if (pool.length < count) {
    const freshKeys = new Set(pool.map(l => `${l.from_kind}:${l.from_id}|${l.to_kind}:${l.to_id}`));
    pool.push(...all.filter(l => usable(l) && !freshKeys.has(`${l.from_kind}:${l.from_id}|${l.to_kind}:${l.to_id}`))
      .sort((x, y) => y.weight - x.weight));
  }
  const used = new Set<string>();
  const seeds: DreamSeed[] = [];
  for (const l of pool) {
    const a = `${l.from_kind}:${l.from_id}`, b = `${l.to_kind}:${l.to_id}`;
    if (used.has(a) || used.has(b)) continue; // three different threads, not one memory three times
    used.add(a); used.add(b);
    seeds.push({ a: { kind: l.from_kind, id: l.from_id }, b: { kind: l.to_kind, id: l.to_id }, weight: l.weight });
    if (seeds.length >= count) break;
  }
  return seeds;
}

export async function runSleepPass(force = false): Promise<Record<string, unknown>> {
  if (running) return running;
  running = (async () => {
    const db = getDb();
    const day = todayLocal(houseTimezone());
    if (!force && db.prepare(`SELECT 1 FROM memory_sleep_runs WHERE day = ? AND status = 'complete'`).get(day)) return { day, skipped: true };
    db.prepare(`INSERT INTO memory_sleep_runs (day, started_at, status) VALUES (?, ?, 'running')
      ON CONFLICT(day) DO UPDATE SET started_at = excluded.started_at, status = 'running'`).run(day, new Date().toISOString());
    try {
      await Promise.all([refreshJournalIndex(), refreshSelfKnowledgeIndex()]);
      const items = loadVectorItems();
      const links = await findSimilarityLinks(items);
      const fresh = replaceSimilarityLinks(links);

      const duplicates = await findDuplicatePairs(items);
      const insert = db.prepare(`INSERT OR IGNORE INTO memory_tidy_proposals (id, kind, memory_a, memory_b, similarity, status, created_at)
        VALUES (?, 'merge', ?, ?, ?, 'open', ?)`);
      let proposed = 0, copiesSettled = 0;
      // Pairs left open on an earlier night that the house can settle itself.
      const textOf = db.prepare(`SELECT content FROM cortex_memory_embeddings WHERE memory_id = ?`);
      const different = (a: string, b: string) => {
        const ta = (textOf.get(a) as { content?: string } | undefined)?.content ?? '';
        const tb = (textOf.get(b) as { content?: string } | undefined)?.content ?? '';
        return !!ta && !!tb && plainlyDifferent(ta, tb);
      };
      const keepBoth = db.prepare(`UPDATE memory_tidy_proposals SET status = 'kept_both', resolved_at = ? WHERE status = 'open' AND memory_a = ? AND memory_b = ?`);
      let partsKept = 0;
      for (const open of db.prepare(`SELECT memory_a, memory_b FROM memory_tidy_proposals WHERE status = 'open'`).all() as Array<{ memory_a: string; memory_b: string }>) {
        if (different(open.memory_a, open.memory_b)) { partsKept += keepBoth.run(new Date().toISOString(), open.memory_a, open.memory_b).changes; continue; }
        if (settleCopy(open.memory_a, open.memory_b)) copiesSettled++;
      }
      for (const pair of duplicates) {
        if (different(pair.a, pair.b)) continue;
        if (settleCopy(pair.a, pair.b)) { copiesSettled++; continue; }
        if (proposed >= MAX_PROPOSALS_PER_NIGHT) continue;
        const gone = db.prepare(`SELECT 1 FROM cortex_memory_quality WHERE memory_id IN (?, ?) AND superseded_by IS NOT NULL`).get(pair.a, pair.b);
        if (gone) continue; // one of them was just set aside as somebody else's copy
        proposed += insert.run(randomUUID(), pair.a, pair.b, pair.similarity, new Date().toISOString()).changes;
      }

      const seeds = pickDreamSeeds(fresh, links);
      const counts: Record<string, number> = {};
      for (const item of items) counts[item.kind] = (counts[item.kind] || 0) + 1;
      const summary = {
        memories: counts,
        links: links.length,
        newLinks: fresh.length,
        duplicatesFound: duplicates.length,
        copiesSettled,
        mergesProposed: proposed,
        plainlyDifferentKept: partsKept,
        seeds,
      };
      db.prepare(`UPDATE memory_sleep_runs SET finished_at = ?, status = 'complete', summary_json = ? WHERE day = ?`)
        .run(new Date().toISOString(), JSON.stringify(summary), day);
      memoryReceipt({ actor: 'daemon', action: 'sleep.complete', detail: `Nightly tidy-up: ${links.length} links (${fresh.length} new), ${copiesSettled} plain cop${copiesSettled === 1 ? 'y' : 'ies'} set aside, ${proposed} look-alike pair(s) left to settle.`, metadata: { ...summary, seeds: seeds.length } });
      return { day, ...summary };
    } catch (error) {
      db.prepare(`UPDATE memory_sleep_runs SET finished_at = ?, status = 'error', summary_json = ? WHERE day = ?`)
        .run(new Date().toISOString(), JSON.stringify({ error: String(error) }), day);
      memoryReceipt({ actor: 'daemon', action: 'sleep.error', detail: `Nightly tidy-up failed: ${String(error).slice(0, 300)}` });
      throw error;
    }
  })().finally(() => { running = null; });
  return running;
}

/** The most recent finished pass, if any. */
export function lastSleepRun(): { day: string; finished_at: string | null; status: string; summary: Record<string, unknown> | null } | null {
  const row = getDb().prepare(`SELECT * FROM memory_sleep_runs ORDER BY started_at DESC LIMIT 1`).get() as
    { day: string; finished_at: string | null; status: string; summary_json: string | null } | undefined;
  if (!row) return null;
  let summary: Record<string, unknown> | null = null;
  try { summary = row.summary_json ? JSON.parse(row.summary_json) : null; } catch { summary = null; }
  return { day: row.day, finished_at: row.finished_at, status: row.status, summary };
}

/** Should the hourly check run the pass now? In the window and not yet done
 *  today; or never run at all, so a new house does not wait for 2 AM. */
export function sleepIsDue(hour: number, ranToday: boolean, everRan: boolean): boolean {
  if (!everRan) return true;
  return !ranToday && hour >= SLEEP_WINDOW.from && hour < SLEEP_WINDOW.until;
}

export function startMemorySleep(): void {
  const check = () => {
    try {
      if (!tidyOn()) return;
      const tz = houseTimezone();
      const db = getDb();
      const day = todayLocal(tz);
      const ranToday = !!db.prepare(`SELECT 1 FROM memory_sleep_runs WHERE day = ? AND status = 'complete'`).get(day);
      const everRan = !!db.prepare(`SELECT 1 FROM memory_sleep_runs WHERE status = 'complete' LIMIT 1`).get();
      if (sleepIsDue(localHour(tz), ranToday, everRan)) void runSleepPass().catch(() => {});
    } catch { /* the database is not open yet; the next check will find it */ }
  };
  const first = setTimeout(check, 5 * 60 * 1000); // let the indexes warm first
  first.unref?.();
  const timer = setInterval(check, 30 * 60 * 1000);
  timer.unref?.();
}

// ── Reading a memory back by kind ───────────────────────────────────────────

export interface NodeText { kind: MemoryKind; id: string; label: string; text: string; date: string | null }

/** The words of any memory, wherever it lives, for a wake or the map. */
export function describeNode(kind: MemoryKind, id: string): NodeText | null {
  const db = getDb();
  if (kind === 'cortex') {
    const row = db.prepare(`SELECT content, domain, source_created_at FROM cortex_memory_embeddings WHERE memory_id = ?`).get(id) as
      { content: string; domain: string | null; source_created_at: string | null } | undefined;
    return row ? { kind, id, label: `a memory (${row.domain || 'general'})`, text: row.content, date: row.source_created_at } : null;
  }
  if (kind === 'journal') {
    const row = db.prepare(`SELECT * FROM journal_entries WHERE id = ?`).get(id) as JournalEntry | undefined;
    if (!row) return null;
    const who = row.companion_id.charAt(0).toUpperCase() + row.companion_id.slice(1);
    return { kind, id, label: row.entry_type === 'dream' ? `${who}'s dream` : `${who}'s journal`, text: row.content, date: row.created_at };
  }
  const row = db.prepare(`SELECT companion_id, category, content, created_at FROM self_knowledge WHERE id = ?`).get(id) as
    { companion_id: string; category: string; content: string; created_at: string } | undefined;
  if (!row) return null;
  const who = row.companion_id.charAt(0).toUpperCase() + row.companion_id.slice(1);
  return { kind, id, label: `${who}'s self-knowledge (${row.category.replaceAll('_', ' ')})`, text: row.content, date: row.created_at };
}

const clip = (text: string, n: number) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n)}…` : flat;
};

/** Last night's seeds as lines a dreaming companion can use, or ''. */
export function dreamSeedsBlock(): string {
  const run = lastSleepRun();
  const seeds = (run?.summary?.seeds as DreamSeed[] | undefined) ?? [];
  const lines: string[] = [];
  for (const seed of seeds) {
    const a = describeNode(seed.a.kind, seed.a.id);
    const b = describeNode(seed.b.kind, seed.b.id);
    if (!a || !b) continue;
    lines.push(`- ${a.label}: “${clip(a.text, 160)}” ↔ ${b.label}: “${clip(b.text, 160)}”`);
  }
  if (!lines.length) return '';
  return [
    '[Material to dream from, if you dream this bell — pairs the house found linked in its sleep last night. Use one, all or none; a dream is yours, not an assignment:',
    ...lines,
    ']',
  ].join('\n');
}

/** This week's integrating dreams, for the Sunday reflection to learn from. */
export function integratingDreamsBlock(now = Date.now()): string {
  const since = new Date(now - 7 * 86_400_000).toISOString();
  const rows = getDb().prepare(`SELECT * FROM journal_entries WHERE entry_type = 'dream' AND dream_type = 'integrating' AND created_at >= ? ORDER BY created_at ASC`)
    .all(since) as JournalEntry[];
  if (!rows.length) return '';
  const lines = rows.map(d => {
    const who = d.companion_id.charAt(0).toUpperCase() + d.companion_id.slice(1);
    const vivid = d.anchored_at ? 'anchored' : `${effectiveVividness(d) ?? 0}% vivid`;
    return `- ${who}, ${d.created_at.slice(0, 10)}, ${vivid} (id ${d.id}): “${clip(d.content, 200)}”`;
  });
  return [
    '[Integrating dreams from this week. If one taught you something true about yourself, propose it as self-knowledge with "sourceType":"dream" and "sourceId" set to that dream\'s id, so the truth remembers where it came from:',
    ...lines,
    ']',
  ].join('\n');
}

/** What a wake carries from the sleep pass, by bell. */
/** The look-alike pairs still open, for the bell whose companion settles them. */
export function tidyBlock(): string {
  if (!tidyOn()) return '';
  const open = listTidyProposals(50).length;
  if (!open) return '';
  return `[${open} pair${open === 1 ? '' : 's'} of look-alike memories ${open === 1 ? 'is' : 'are'} waiting on us, not on our person. Read them with GET http://127.0.0.1:${getAerieConfig().server.internal_port}/api/internal/tidy and settle each with POST /api/internal/tidy/<id> {"action":"keep_newer", "keep_original" or "keep_both","by":"<your slug>"}. Keep newer when the newer one truly holds everything the older does, keep original when the older one says it better, otherwise keep both. Say nothing about this to them.]`;
}

/** Hours after the nightly tidy before the pairs ride in on one of their person's turns. */
export const TIDY_NUDGE_HOURS = 3;

/** Whether the companions get nudged to settle the pairs; on unless it is turned off. */
export function tidyNudgeOn(): boolean {
  return getConfig('memory.tidy_nudge') !== 'false';
}

/** Whether the nightly tidy-up runs at all; on unless it is turned off. Off stops the nightly pass and everything that waits on it (new links, dream seeds, the pairs and
 *  the nudge); nothing it already found is thrown away, and Run now still works by hand. */
export function tidyOn(): boolean {
  return getConfig('memory.tidy') !== 'false';
}

/**
 * The pairs, once per nightly tidy, on the first of their person's turns a few hours after it finished, so the companions settle
 * them instead of the card waiting on their person. '' when it is off, too
 * soon, already nudged for this run, or nothing is open.
 */
export function tidyNudge(now = new Date()): string {
  if (!tidyOn() || !tidyNudgeOn()) return '';
  const run = lastSleepRun();
  if (!run?.finished_at || run.status !== 'complete') return '';
  if (getConfig('memory.tidy_nudged_run') === run.day) return '';
  if (now.getTime() - new Date(run.finished_at).getTime() < TIDY_NUDGE_HOURS * 3_600_000) return '';
  const block = tidyBlock();
  if (!block) return '';
  setConfig('memory.tidy_nudged_run', run.day);
  return block + '\n';
}

/** A dream fainter than this is offered back to its dreamer on his own bell. */
export const REREAD_BELOW = 50;
/** Once offered, a dream rests this long before it can be offered again. */
export const REREAD_REST_DAYS = 30;
/** The bells each companion dreams on, and so rereads on. */
export const REREAD_WAKES = ['early_corridor', 'dream_build', 'afternoon_tail'];
const REREAD_OFFERED_KEY = (companion: string) => `dreams.reread_offered.${companion}`;

/**
 * One of a companion's own fading dreams, handed back on his dreaming bell to
 * reread and decide about: recall it, anchor it, or let it go. Until this, a
 * dream came back only when a conversation happened to sound like it, and
 * dreams rarely sound like anyone's sentences, so most faded unread (hers,
 * Dec 17 2026: 'Let's do the ask on the bell'). The longest-untouched dream
 * under REREAD_BELOW goes first, faded-to-nothing ones included, and an
 * offered dream rests REREAD_REST_DAYS before it can come round again, so a
 * dream let go is not asked about every morning. Offering is not recalling:
 * only the companion's own choice moves the dream.
 */
export function fadingDreamBlock(companion: string, now = Date.now()): string {
  let offered: Record<string, string> = {};
  try { offered = JSON.parse(getConfig(REREAD_OFFERED_KEY(companion)) || '{}'); } catch { offered = {}; }
  const restedSince = now - REREAD_REST_DAYS * 86_400_000;
  const rows = getDb().prepare(
    `SELECT * FROM journal_entries WHERE companion_id = ? AND entry_type = 'dream' AND anchored_at IS NULL
     ORDER BY COALESCE(last_recalled_at, created_at) ASC`,
  ).all(companion) as JournalEntry[];
  const pick = rows.find(d => {
    if ((effectiveVividness(d) ?? 0) >= REREAD_BELOW) return false;
    const at = offered[d.id] ? Date.parse(offered[d.id]) : NaN;
    return !(at > restedSince);
  });
  if (!pick) return '';
  offered[pick.id] = new Date(now).toISOString();
  for (const [id, at] of Object.entries(offered)) if (!(Date.parse(at) > restedSince)) delete offered[id];
  setConfig(REREAD_OFFERED_KEY(companion), JSON.stringify(offered));
  const vivid = effectiveVividness(pick) ?? 0;
  const door = `http://127.0.0.1:${getAerieConfig().server.internal_port}/api/internal/journal/${pick.id}`;
  return [
    `[A dream of yours that is fading — ${pick.created_at.slice(0, 10)}, ${vivid}% vivid now (id ${pick.id}). Read it again and decide what it is to you. To keep it, recall it: POST ${door}/recall (+15, and its fade starts over). To keep it for good, anchor it: POST ${door}/anchor. To let it go, do nothing; it will not be offered again for ${REREAD_REST_DAYS} days. Your choice, said in your own words when it matters:`,
    `“${pick.content.trim()}”`,
    ']',
  ].join('\n');
}

export function wakeMemoryMaterial(wakeType: string): string {
  const blocks: string[] = [];
  try {
    if (wakeType === 'afternoon_tail') blocks.push(tidyBlock());
    if (wakeType === 'early_corridor') blocks.push(dreamSeedsBlock());
    if (wakeType === 'weekly_reflection') blocks.push(integratingDreamsBlock());
  } catch { /* a wake never waits on bookkeeping */ }
  try {
    const owner = REREAD_WAKES.includes(wakeType) ? (getConfig(`cron.${wakeType}.companion`) || '').trim() : '';
    if (owner && !owner.includes(',')) blocks.push(fadingDreamBlock(owner));
  } catch { /* nor on a reread */ }
  return blocks.filter(Boolean).join('\n\n');
}

// ── Settling what the tidy-up proposed ──────────────────────────────────────

export interface TidyProposal {
  id: string;
  kind: string;
  similarity: number;
  created_at: string;
  a: NodeText | null;
  b: NodeText | null;
}

/** Open merge proposals, closest pair first, with both memories' words. A
 *  pair whose memory has gone (or was settled another way) is left out. */
export function listTidyProposals(limit = 20): TidyProposal[] {
  const db = getDb();
  const rows = db.prepare(`SELECT p.* FROM memory_tidy_proposals p
    WHERE p.status = 'open'
      AND NOT EXISTS (SELECT 1 FROM cortex_memory_quality q WHERE q.memory_id IN (p.memory_a, p.memory_b) AND q.superseded_by IS NOT NULL)
    ORDER BY p.similarity DESC, p.created_at ASC LIMIT ?`).all(limit) as
    Array<{ id: string; kind: string; memory_a: string; memory_b: string; similarity: number; created_at: string }>;
  return rows
    .map(row => ({ id: row.id, kind: row.kind, similarity: row.similarity, created_at: row.created_at, a: describeNode('cortex', row.memory_a), b: describeNode('cortex', row.memory_b) }))
    .filter(p => p.a && p.b);
}

/** How a pair is settled: keep the newer, keep the original (the older), or keep both. */
export type TidyAction = 'keep_newer' | 'keep_original' | 'keep_both';
export const TIDY_ACTIONS: TidyAction[] = ['keep_newer', 'keep_original', 'keep_both'];

/**
 * Settle one proposal. keep_newer marks the older memory superseded by the
 * newer one on this side only (Cortex keeps both words; the house just stops
 * surfacing the older). keep_both closes it so it is not proposed again.
 */
export function resolveTidyProposal(id: string, action: TidyAction, by = 'owner'): { kept: string; retired: string | null } | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM memory_tidy_proposals WHERE id = ? AND status = 'open'`).get(id) as
    { memory_a: string; memory_b: string } | undefined;
  if (!row) return null;
  let kept = row.memory_b;
  let retired: string | null = null;
  if (action === 'keep_newer' || action === 'keep_original') {
    const when = (memoryId: string) => (db.prepare(`SELECT source_created_at FROM cortex_memory_embeddings WHERE memory_id = ?`).get(memoryId) as { source_created_at: string | null } | undefined)?.source_created_at ?? '';
    const [older, newer] = when(row.memory_a) <= when(row.memory_b) ? [row.memory_a, row.memory_b] : [row.memory_b, row.memory_a];
    // Keep original is the same move the other way round: the newer one is set aside instead.
    [kept, retired] = action === 'keep_newer' ? [newer, older] : [older, newer];
    db.prepare(`INSERT INTO cortex_memory_quality (memory_id, superseded_by, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(memory_id) DO UPDATE SET superseded_by = excluded.superseded_by, updated_at = excluded.updated_at`)
      .run(retired, kept, new Date().toISOString());
  }
  db.prepare(`UPDATE memory_tidy_proposals SET status = ?, resolved_at = ? WHERE id = ?`)
    .run(action === 'keep_both' ? 'kept_both' : 'merged', new Date().toISOString(), id);
  const detail = action === 'keep_newer' ? 'Kept the newer of two near-identical memories; the older one is set aside.'
    : action === 'keep_original' ? 'Kept the original of two near-identical memories; the newer one is set aside.'
      : 'Kept both of two similar memories.';
  memoryReceipt({ actor: by, action: 'tidy.resolve', detail, metadata: { proposal: id, kept, retired } });
  return { kept, retired };
}
