// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Constellation: the house's memory as one picture.
//
// Every memory the house keeps is a star (a Cortex memory, a
// dream, a journal entry, a piece of self-knowledge) and every link that
// memory-links.ts knows is a line between two. This module only gathers and
// shapes; the phone draws it. Read-only, and local: it answers from the
// house's own tables, so the map works even when Cortex itself is away.

import { getDb } from './db.js';
import { allLinks, type LinkKind } from './memory-links.js';
import { isArchiveRecord } from './archive-artifact.js';
import { effectiveVividness, type JournalEntry } from './db/journal.js';
import { effectiveHeat, type SelfKnowledgeEntry } from './db/self-knowledge.js';

/** A star's name, from the memory's own words.
 *  A filed cut or fold leads with its label, "AERIE STATUS CUT 2026-11-27 — NAME.",
 *  so its name is the part after the dash; anything else is named by its first
 *  line, trimmed at a word. All-capital names are softened to title case. */
export function memoryTitle(content: string, domain?: string | null): string {
  const text = (content || '').replace(/^[#>*\s-]+/, '').trim();
  const head = text.split('\n')[0];
  const labelled = head.match(/^[^—–]{3,80}?\b(?:CUT|FOLD|CARRIED HOME|CATCH-UP)\b[^—–]*[—–]\s*(.+)$/);
  // The August copies lead "THE HOUSE — cut from the shared/status wall." and
  // only then say what they are, so the name is the next sentence.
  const unlabelled = head.match(/^[A-Z][A-Z'’ /-]{2,40}\s[—–]\s(?:cut|from)\b[^.]*\.\s*(.+)$/);
  let name = (labelled ? labelled[1] : unlabelled ? unlabelled[1] : head).split(/[.!?](?=\s|$)/)[0];
  name = name.replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim().replace(/[.:;,\s—–-]+$/, '');
  if (name.length > 56) name = name.slice(0, 56).replace(/\s+\S*$/, '') + '…';
  if (name && name === name.toUpperCase() && /[A-Z]{3}/.test(name)) {
    name = name.toLowerCase().replace(/(^|[\s(“"-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
  }
  return name || `A memory${domain ? ` (${domain})` : ''}`;
}

/** What a star is, for colouring: a dream is its own kind on the map. */
export type StarKind = 'memory' | 'dream' | 'journal' | 'self_knowledge';

export interface GraphNode {
  /** "kind:id", the same key the links use. */
  key: string;
  kind: StarKind;
  id: string;
  /** Companion slug for a journal entry, dream or truth; null for a Cortex memory. */
  owner: string | null;
  title: string;
  text: string;
  date: string | null;
  /** 0 to 1: how bright the star is. Vividness, heat or warmth by kind. */
  glow: number;
  anchored: boolean;
  /** dream type, self-knowledge category or Cortex domain. */
  tag: string | null;
}

export interface GraphLink { a: string; b: string; kind: LinkKind; weight: number }

export interface Graph {
  nodes: GraphNode[];
  links: GraphLink[];
  companions: Array<{ slug: string; name: string; color: string | null }>;
  /** Stars left out to keep the picture drawable, so the phone can say so. */
  trimmed: number;
}

/** The most stars drawn at once. Past this the phone slows and the picture is soup. */
export const MAX_STARS = 400;
const TEXT_CHARS = 600;

const clip = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > TEXT_CHARS ? `${flat.slice(0, TEXT_CHARS)}…` : flat;
};
const name = (slug: string) => slug.charAt(0).toUpperCase() + slug.slice(1);

/** Every star the house could draw, keyed "kind:id". */
function allStars(): Map<string, GraphNode> {
  const db = getDb();
  const stars = new Map<string, GraphNode>();
  // A Cortex memory filed in a companion's own drawer (domain = his slug) is
  // his star; everything else in Cortex is shared, the overlap between them.
  const slugs = new Set((db.prepare(`SELECT slug FROM companions`).all() as Array<{ slug: string }>).map(c => c.slug));

  const cortex = db.prepare(`
    SELECT e.memory_id, e.content, e.domain, e.source_created_at, COALESCE(q.warmth, 0) AS warmth
    FROM cortex_memory_embeddings e LEFT JOIN cortex_memory_quality q ON q.memory_id = e.memory_id
    WHERE q.superseded_by IS NULL AND (q.valid_until IS NULL OR julianday(q.valid_until) > julianday('now'))
  `).all() as Array<{ memory_id: string; content: string; domain: string | null; source_created_at: string | null; warmth: number }>;
  const warmest = Math.max(1, ...cortex.map(r => r.warmth));
  for (const r of cortex) {
    if (isArchiveRecord({ content: r.content, domain: r.domain ?? undefined })) continue;
    stars.set(`cortex:${r.memory_id}`, {
      key: `cortex:${r.memory_id}`, kind: 'memory', id: r.memory_id, owner: r.domain && slugs.has(r.domain) ? r.domain : null,
      title: memoryTitle(r.content, r.domain), text: clip(r.content), date: r.source_created_at,
      glow: 0.35 + 0.65 * (r.warmth / warmest), anchored: false, tag: r.domain,
    });
  }

  for (const e of db.prepare(`SELECT * FROM journal_entries`).all() as JournalEntry[]) {
    const dream = e.entry_type === 'dream';
    const vivid = effectiveVividness(e);
    stars.set(`journal:${e.id}`, {
      key: `journal:${e.id}`, kind: dream ? 'dream' : 'journal', id: e.id, owner: e.companion_id,
      title: dream ? `${name(e.companion_id)}'s ${e.dream_type ? `${e.dream_type} ` : ''}dream` : `${name(e.companion_id)}'s journal`,
      text: clip(e.emerged_question ? `${e.content}\n\nThe question it left: ${e.emerged_question}` : e.content),
      date: e.created_at, glow: dream ? (e.anchored_at ? 1 : Math.max(0.15, (vivid ?? 0) / 100)) : 0.7,
      anchored: !!e.anchored_at, tag: dream ? e.dream_type : null,
    });
  }

  for (const s of db.prepare(`SELECT * FROM self_knowledge WHERE status IN ('accepted', 'proposed')`).all() as SelfKnowledgeEntry[]) {
    stars.set(`self_knowledge:${s.id}`, {
      key: `self_knowledge:${s.id}`, kind: 'self_knowledge', id: s.id, owner: s.companion_id,
      title: `${name(s.companion_id)}: ${s.category.replaceAll('_', ' ')}${s.status === 'proposed' ? ' (proposed)' : ''}`,
      text: clip(s.content), date: s.created_at,
      glow: Math.max(0.2, Math.min(1, effectiveHeat(s))), anchored: false, tag: s.category,
    });
  }
  return stars;
}

/** Keys within `hops` links of `focus`, the focus included. */
export function neighbourhood(focus: string, links: GraphLink[], hops: number): Set<string> {
  const adjacent = new Map<string, string[]>();
  for (const l of links) {
    (adjacent.get(l.a) ?? adjacent.set(l.a, []).get(l.a)!).push(l.b);
    (adjacent.get(l.b) ?? adjacent.set(l.b, []).get(l.b)!).push(l.a);
  }
  const seen = new Set([focus]);
  let edge = [focus];
  for (let i = 0; i < hops; i++) {
    const next: string[] = [];
    for (const key of edge) for (const other of adjacent.get(key) ?? []) {
      if (!seen.has(other)) { seen.add(other); next.push(other); }
    }
    edge = next;
  }
  return seen;
}

/**
 * The constellation. With a focus, that star and everything within `hops`
 * links of it. Without, every star that has at least one link, the best
 * connected first, up to MAX_STARS. `kinds` narrows to the drawers asked for.
 */
export function buildMemoryGraph(opts: { focus?: string; hops?: number; kinds?: StarKind[]; sky?: boolean } = {}): Graph {
  if (opts.sky) return buildWholeSky(opts.kinds);
  const stars = allStars();
  const wanted = opts.kinds?.length ? new Set(opts.kinds) : null;
  const visible = (key: string) => {
    const star = stars.get(key);
    return !!star && (!wanted || wanted.has(star.kind));
  };

  // One line per pair and kind, both ends drawn.
  const seenLink = new Set<string>();
  let links: GraphLink[] = [];
  for (const l of allLinks()) {
    const a = `${l.from_kind}:${l.from_id}`, b = `${l.to_kind}:${l.to_id}`;
    if (a === b || !visible(a) || !visible(b)) continue;
    const key = `${l.kind}|${a < b ? `${a}|${b}` : `${b}|${a}`}`;
    if (seenLink.has(key)) continue;
    seenLink.add(key);
    links.push({ a, b, kind: l.kind, weight: l.weight });
  }

  let keys: string[];
  if (opts.focus && visible(opts.focus)) {
    const near = neighbourhood(opts.focus, links, Math.max(1, Math.min(4, opts.hops ?? 2)));
    keys = [...near];
  } else {
    const degree = new Map<string, number>();
    for (const l of links) {
      degree.set(l.a, (degree.get(l.a) ?? 0) + 1);
      degree.set(l.b, (degree.get(l.b) ?? 0) + 1);
    }
    keys = [...degree.keys()];
    // The best connected first; among equals, the newest.
    keys.sort((x, y) => (degree.get(y)! - degree.get(x)!) || String(stars.get(y)?.date ?? '').localeCompare(String(stars.get(x)?.date ?? '')));
  }
  const trimmed = Math.max(0, keys.length - MAX_STARS);
  if (opts.focus && keys.includes(opts.focus)) keys = [opts.focus, ...keys.filter(k => k !== opts.focus)];
  const kept = new Set(keys.slice(0, MAX_STARS));
  links = links.filter(l => kept.has(l.a) && kept.has(l.b));

  const companions = (getDb().prepare(`SELECT slug, display_name, color FROM companions ORDER BY sort_order, display_name`).all() as
    Array<{ slug: string; display_name: string; color: string | null }>)
    .map(c => ({ slug: c.slug, name: c.display_name, color: c.color }));

  return { nodes: [...kept].map(k => stars.get(k)!), links, companions, trimmed };
}

/** Stars whose words match, for the map's search, linked or not. */
export function searchStars(query: string, limit = 12): GraphNode[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hits: GraphNode[] = [];
  for (const star of allStars().values()) {
    if (star.text.toLowerCase().includes(q) || star.title.toLowerCase().includes(q)) hits.push(star);
  }
  return hits
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))
    .slice(0, limit);
}

/** Every link once, both ends drawn, narrowed to the stars wanted. */
function linksAmong(stars: Map<string, GraphNode>, visible: (key: string) => boolean): GraphLink[] {
  const seen = new Set<string>();
  const out: GraphLink[] = [];
  for (const l of allLinks()) {
    const a = `${l.from_kind}:${l.from_id}`, b = `${l.to_kind}:${l.to_id}`;
    if (a === b || !visible(a) || !visible(b)) continue;
    const key = `${l.kind}|${a < b ? `${a}|${b}` : `${b}|${a}`}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ a, b, kind: l.kind, weight: l.weight });
  }
  return out;
}

/**
 * The whole sky for the turning map: every star, linked or not, with only
 * the first few words of each so thousands of them travel light. A star's
 * whole words come from starByKey when it is picked.
 */
export function buildWholeSky(kinds?: StarKind[]): Graph {
  const stars = allStars();
  const wanted = kinds?.length ? new Set(kinds) : null;
  const visible = (key: string) => {
    const star = stars.get(key);
    return !!star && (!wanted || wanted.has(star.kind));
  };
  const nodes = [...stars.values()].filter(s => visible(s.key)).map(s => ({ ...s, text: s.text.length > 90 ? `${s.text.slice(0, 90)}…` : s.text }));
  const companions = (getDb().prepare(`SELECT slug, display_name, color FROM companions ORDER BY sort_order, display_name`).all() as
    Array<{ slug: string; display_name: string; color: string | null }>)
    .map(c => ({ slug: c.slug, name: c.display_name, color: c.color }));
  return { nodes, links: linksAmong(stars, visible), companions, trimmed: 0 };
}

/** One star with its words, for the card when it is picked. */
export function starByKey(key: string): GraphNode | null {
  return allStars().get(key) ?? null;
}

/** A memory's whole words, line breaks and all, for reading it in full (the sky carries 600
 *  characters of each, flattened). A linked memory opens whole. */
export function wholeText(key: string): string | null {
  const [kind, ...rest] = key.split(':');
  const id = rest.join(':');
  if (!id) return null;
  const db = getDb();
  if (kind === 'cortex') {
    const row = db.prepare(`SELECT content FROM cortex_memory_embeddings WHERE memory_id = ?`).get(id) as { content: string } | undefined;
    return row?.content ?? null;
  }
  if (kind === 'journal') {
    const row = db.prepare(`SELECT content, emerged_question FROM journal_entries WHERE id = ?`).get(id) as { content: string; emerged_question: string | null } | undefined;
    return row ? (row.emerged_question ? `${row.content}\n\nThe question it left: ${row.emerged_question}` : row.content) : null;
  }
  if (kind === 'self_knowledge') {
    const row = db.prepare(`SELECT content FROM self_knowledge WHERE id = ?`).get(id) as { content: string } | undefined;
    return row?.content ?? null;
  }
  return null;
}
