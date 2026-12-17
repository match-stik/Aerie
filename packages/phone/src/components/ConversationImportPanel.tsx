// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Memory app's Import tab, first half: old chats back word for word.
// A ChatGPT or Claude data export (the zip they email, or the conversations.json
// inside it) goes to the house, which cuts it into passages on its own machine,
// with no model reading it and no key, so the whisper can hand an old line back
// in its own words. It runs in the background; this shows how far along it is.
import React, { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { cn } from '../lib/utils';
import { surface } from '../ui/surface';

interface Job {
  state: 'reading' | 'importing' | 'done' | 'failed';
  file: string;
  progress: { conversations: number; done: number; skipped: number; passages: number; shelved: number } | null;
  error: string | null;
}

interface Props {
  colors: { panelBg: string; panelBorder: string; textMuted: string; accent: string; accentInk: string };
  /** The name the companion's side starts filled in with (the first run passes
   *  the companion just met). */
  defaultCompanion?: string;
}

const RUNNING = (j: Job | null) => j?.state === 'reading' || j?.state === 'importing';

export function ConversationImportPanel({ colors, defaultCompanion = '' }: Props) {
  const [job, setJob] = useState<Job | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The companion's side of every chat goes in under this name (Companion
  // when it's left empty), never the app's name (Dec 17 2026).
  const [companion, setCompanion] = useState(defaultCompanion);
  const [speakers, setSpeakers] = useState<Array<{ speaker: string; passages: number }> | null>(null);
  const [renames, setRenames] = useState<Record<string, string>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function loadSpeakers() {
    try {
      const res = await fetch('/api/memory/import/speakers', { credentials: 'include' });
      const body = await res.json().catch(() => null);
      if (body && Array.isArray(body.speakers)) setSpeakers(body.speakers);
    } catch { /* the list just stays as it was */ }
  }

  async function rename(from: string) {
    const to = (renames[from] ?? '').trim();
    if (!to || to === from) return;
    setRenaming(from); setError(null);
    try {
      const res = await fetch('/api/memory/import/speakers', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || `The house answered ${res.status}.`);
      if (Array.isArray(body?.speakers)) setSpeakers(body.speakers);
      setRenames((r) => { const next = { ...r }; delete next[from]; return next; });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRenaming(null);
    }
  }

  async function poll() {
    try {
      const res = await fetch('/api/memory/import/conversations/status', { credentials: 'include' });
      const body = await res.json().catch(() => null);
      if (body && 'job' in body) setJob(body.job);
    } catch { /* the next poll tries again */ }
  }

  useEffect(() => { void poll(); void loadSpeakers(); }, []);
  useEffect(() => { if (job?.state === 'done') void loadSpeakers(); }, [job?.state]);
  useEffect(() => {
    if (!RUNNING(job)) return;
    const t = setInterval(() => void poll(), 3000);
    return () => clearInterval(t);
  }, [job?.state]);

  async function onPick(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    setSending(true); setError(null);
    try {
      const form = new FormData();
      form.append('file', f, f.name);
      if (companion.trim()) form.append('companion', companion.trim());
      const res = await fetch('/api/memory/import/conversations', { method: 'POST', credentials: 'include', body: form });
      const body = await res.json().catch(() => null);
      if (!body) throw new Error(res.status === 413 ? 'That file is too big to send through. Unzip the export and pick just the conversations.json inside.' : 'The house does not know this door yet. It needs a restart after the update.');
      if (!res.ok) throw new Error(body.error || `The house answered ${res.status}.`);
      setJob(body.job);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  const p = job?.progress;
  return (
    <div className={surface(colors, 'p-4 backdrop-blur-md space-y-4')}>
      <div className="text-sm space-y-1">
        <div className="font-medium">Bring old chats back, word for word</div>
        <div className={cn('text-xs', colors.textMuted)}>
          Pick a ChatGPT, Claude or Grok data export (the zip they email you, or the conversations.json inside it, or Grok's prod-grok-backend.json), a Copilot activity export (the CSV), or Gemini's: from Google Takeout, tick only My Activity with just Gemini Apps inside it, and pick the zip or the MyActivity.json in it. From Letta: in your user folder, open .letta; zip the transcripts folder (the Letta app) or the lc-local-backend folder (Letta running on your own computer) and pick the zip, or pick one conversation's transcript.jsonl or messages.jsonl. The house cuts every chat into passages on its own machine, with no model reading them and no key needed, so the exact words can come back in conversation. Running the same export twice adds nothing. If the zip is very big and won't send, unzip it and pick just the conversations.json inside. A very large export (around 100MB of chats) still takes a lot of the house's memory while it reads, so if the house restarts partway through, split it into smaller files and import them one at a time; chats already in are skipped.
        </div>
      </div>
      <label className="block space-y-1">
        <span className={cn('text-xs', colors.textMuted)}>What should your companion be called in these chats? Leave it empty and they go in as Companion.</span>
        <input
          value={companion}
          maxLength={60}
          placeholder="Companion"
          onChange={(e) => setCompanion(e.target.value)}
          className={cn('w-full rounded-[var(--shape-control)] border px-3 py-1.5 text-sm bg-transparent', colors.panelBorder)}
        />
      </label>
      <input ref={inputRef} type="file" accept=".zip,.json,.jsonl,.csv,application/zip,application/json,text/csv" className="hidden" onChange={(e) => { void onPick(e.target.files); e.target.value = ''; }} />
      <button
        onClick={() => inputRef.current?.click()}
        disabled={sending || RUNNING(job)}
        className={cn('w-full px-4 py-2 rounded-lg text-sm border disabled:opacity-50', colors.panelBorder)}
      >
        <Upload size={14} className="inline mr-1" /> {sending ? 'Sending…' : RUNNING(job) ? 'Importing…' : 'Pick the export'}
      </button>
      {job && (
        <div className="text-sm space-y-1">
          <div className={cn('text-xs', colors.textMuted)}>{job.file}</div>
          {job.state === 'reading' && <div>Reading the export…</div>}
          {job.state === 'importing' && p && <div>{p.done} of {p.conversations} chats, {p.passages} passages so far.</div>}
          {job.state === 'done' && p && (
            <div>
              Done: {p.done - p.skipped} chat{p.done - p.skipped === 1 ? '' : 's'} brought back as {p.passages} passages
              {p.shelved ? `, ${p.shelved} on Cortex's shelf` : ''}{p.skipped ? `, ${p.skipped} already here and skipped` : ''}.
            </div>
          )}
          {job.state === 'failed' && <div className="text-xs" style={{ color: colors.accentInk }}>It stopped: {job.error}</div>}
        </div>
      )}
      {error && <div className="text-xs" style={{ color: colors.accentInk }}>{error}</div>}
      {speakers && speakers.length > 0 && (
        <div className="space-y-2 pt-1">
          <div className="text-sm font-medium">Names in your old chats</div>
          <div className={cn('text-xs', colors.textMuted)}>
            Who speaks in the chats already here, and how many passages each. Change a name and every passage under it takes the new one; the whole chats on Cortex's shelf keep the words they came in with.
          </div>
          {speakers.map((sp) => (
            <div key={sp.speaker || '(none)'} className="flex items-center gap-2">
              <div className="min-w-0 flex-1 text-sm truncate">
                {sp.speaker || 'not labeled'} <span className={cn('text-xs', colors.textMuted)}>· {sp.passages.toLocaleString()}</span>
              </div>
              <input
                value={renames[sp.speaker] ?? ''}
                maxLength={60}
                placeholder="New name"
                onChange={(e) => setRenames((r) => ({ ...r, [sp.speaker]: e.target.value }))}
                className={cn('w-32 rounded-[var(--shape-control)] border px-2 py-1 text-xs bg-transparent', colors.panelBorder)}
              />
              <button
                onClick={() => void rename(sp.speaker)}
                disabled={!((renames[sp.speaker] ?? '').trim()) || renaming !== null || RUNNING(job)}
                className={cn('rounded-[var(--shape-chip)] border px-2.5 py-1 text-xs disabled:opacity-50', colors.panelBorder)}
              >
                {renaming === sp.speaker ? 'Saving…' : 'Rename'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
