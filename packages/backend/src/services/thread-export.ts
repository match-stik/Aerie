// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A whole thread as one text file, from the house. The phone used to export only
// the messages it had loaded, the newest fifty plus whatever they had scrolled
// through. This reads every message the thread holds, oldest first, a page at
// a time so a thread of many thousands never sits in memory at once, and names
// each attachment with the address it can be fetched from.
import { getDb } from './db.js';
import { getCompanion } from './db/companions.js';
import { getFile } from './files.js';

interface Row {
  sequence: number;
  role: string;
  content: string;
  created_at: string;
  companion_id: string | null;
  metadata: string | null;
}

const PAGE = 500;

type Attachment = { fileId?: string; filename?: string; url?: string; contentType?: string };

/** A file a zip export carries: where it is on disk, and its name inside the zip. */
export interface ExportedFile { path: string; name: string }

function attachmentsOf(metadata: string | null): Attachment[] {
  if (!metadata) return [];
  try {
    return (JSON.parse(metadata) as { attachments?: Attachment[] }).attachments ?? [];
  } catch {
    return [];
  }
}

function safeName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120) || 'file';
}

/** Write the whole thread through `write`, oldest first. Answers how many messages. */
export function writeThreadExport(
  threadId: string,
  opts: {
    userName: string;
    companionsName: string;
    origin: string;
    /** Only messages on or after this ISO date or time. */
    from?: string;
    /** Only messages before the end of this ISO date or time. */
    to?: string;
    /** For a zip: called with each attachment found on disk; the text then
     *  names its place in the zip instead of a link. */
    onFile?: (file: ExportedFile) => void;
    /** Markdown instead of plain text:
     *  each speaker bold with the time, and in a zip every picture embedded
     *  where it was sent, the way Obsidian shows it. */
    markdown?: boolean;
    /** Where an attachment lives on disk; the house's file store unless a test says otherwise. */
    resolveFile?: (fileId: string) => { path: string; filename: string } | null;
  },
  write: (chunk: string) => void,
): number {
  const db = getDb();
  const page = db.prepare(`
    SELECT sequence, role, content, created_at, companion_id, metadata
    FROM messages
    WHERE thread_id = ? AND deleted_at IS NULL AND sequence > ?
    ORDER BY sequence ASC
    LIMIT ?
  `);
  const names = new Map<string, string>();
  const nameOf = (id: string | null): string => {
    if (!id) return opts.companionsName;
    if (!names.has(id)) names.set(id, getCompanion(id)?.display_name || opts.companionsName);
    return names.get(id)!;
  };
  // Every name in a zip has to be its own: a phone's unzipper refuses an
  // archive holding two files under one name, and two photos off a phone in
  // one message are both image.jpg. The same file attached twice goes in once.
  const placed = new Map<string, string>();
  const taken = new Set<string>();
  const uniqueName = (wanted: string): string => {
    if (!taken.has(wanted)) return wanted;
    const dot = wanted.lastIndexOf('.');
    const stem = dot > wanted.lastIndexOf('/') ? wanted.slice(0, dot) : wanted;
    const ext = dot > wanted.lastIndexOf('/') ? wanted.slice(dot) : '';
    for (let n = 2; ; n++) if (!taken.has(`${stem}-${n}${ext}`)) return `${stem}-${n}${ext}`;
  };
  let after = -1;
  let count = 0;
  for (;;) {
    const rows = page.all(threadId, after, PAGE) as unknown as Row[];
    if (rows.length === 0) break;
    for (const r of rows) {
      if (opts.from && r.created_at < opts.from) continue;
      if (opts.to && r.created_at >= opts.to) continue;
      const who = r.role === 'user' ? opts.userName : r.role === 'system' ? 'House' : nameOf(r.companion_id);
      const when = new Date(r.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
      const lines = attachmentsOf(r.metadata).map((a) => {
        const kind = a.contentType === 'image' ? 'Picture' : 'File';
        const md = opts.markdown === true;
        const label = a.filename ?? 'attachment';
        if (opts.onFile && a.fileId) {
          const disk = (opts.resolveFile ?? getFile)(a.fileId);
          if (disk) {
            let name = placed.get(a.fileId);
            if (!name) {
              name = uniqueName(`pictures/${r.sequence}-${safeName(a.filename ?? disk.filename)}`);
              taken.add(name);
              placed.set(a.fileId, name);
              opts.onFile({ path: disk.path, name });
            }
            if (md) return kind === 'Picture' ? `![${label.replace(/[\[\]]/g, '')}](${name})` : `[${label.replace(/[\[\]]/g, '')}](${name})`;
            return `[${kind}: ${name}]`;
          }
        }
        const url = a.url ? (a.url.startsWith('/') ? opts.origin + a.url : a.url) : '';
        if (md && url) return kind === 'Picture' ? `![${label.replace(/[\[\]]/g, '')}](${url})` : `[${label.replace(/[\[\]]/g, '')}](${url})`;
        return `[${kind}: ${label}]${url ? ` ${url}` : ''}`;
      });
      const body = [r.content.trim(), ...lines].filter(Boolean).join(opts.markdown ? '\n\n' : '\n');
      write(opts.markdown ? `**${who}** · ${when}\n\n${body}\n\n` : `[${when}] ${who}:\n${body}\n\n`);
      count++;
    }
    after = rows[rows.length - 1].sequence;
    if (rows.length < PAGE) break;
  }
  return count;
}

/**
 * The instants an export runs between. The phone sends the days she picked as
 * dates and, beside them, the exact instants those days start and end on her
 * own clock (fromAt / toAt), because a bare date read as midnight UTC is the
 * evening before anywhere west of Greenwich: 'This month' was dropping the
 * last evening of its final day and taking in the last evening of the month
 * before. An instant wins when it is a
 * real one; a bare date keeps the old UTC reading for any caller that sends
 * only dates.
 */
export function exportBounds(q: { from?: unknown; to?: unknown; fromAt?: unknown; toAt?: unknown }): { from?: string; to?: string } {
  const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const instant = (v: unknown): string | undefined => {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return undefined;
    const t = Date.parse(v);
    return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
  };
  const from = instant(q.fromAt) ?? (isDay(q.from) ? `${q.from}T00:00:00.000Z` : undefined);
  const to = instant(q.toAt)
    ?? (isDay(q.to) ? new Date(Date.parse(`${q.to}T00:00:00.000Z`) + 86_400_000).toISOString() : undefined);
  return { from, to };
}
