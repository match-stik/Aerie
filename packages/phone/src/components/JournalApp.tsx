// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { themeInk } from '../lib/theme-ink';
import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { BookOpen, RefreshCw, Loader2, Moon, Anchor, HelpCircle } from 'lucide-react';
import { ReadAloudButton, journalEntryAloud } from './ReadAloudButton';
import { AppShell } from './AppShell';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { Paginator, usePaged } from './Paginator';
import { apiFetch } from '../aerie';
import { whispersToHeadings } from '../lib/whisper-lines';

interface JournalAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  embedded?: boolean;
}

interface JournalEntry {
  id: string;
  companion_id: string;
  entry_type: 'journal' | 'dream';
  content: string;
  dream_type: string | null;
  emerged_question: string | null;
  vividness: number | null;
  effective_vividness: number | null;
  anchored_at: string | null;
  created_at: string;
}

interface Companion {
  slug: string;
  display_name: string;
  color: string | null;
  avatar_url: string | null;
}

type Filter = 'all' | 'dreams' | string; // string = companion slug

function formatWhen(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return time;
  const sameYear = d.getFullYear() === now.getFullYear();
  const date = d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  return `${date}, ${time}`;
}

export function JournalApp({ onClose, themeConfig, themeMode, embedded }: JournalAppProps) {
  const colors = themeConfig[themeMode];
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  // Eight entries a page: ours run long, so twenty was a lot to scroll.
  const journalPage = usePaged(entries, 8);
  const [companions, setCompanions] = useState<Companion[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [recalling, setRecalling] = useState<string | null>(null);

  async function load(quiet = false) {
    if (!quiet) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter === 'dreams') params.set('type', 'dream');
      else if (filter !== 'all') params.set('companion', filter);
      params.set('limit', '100');
      const [journalRes, companionsRes] = await Promise.all([
        apiFetch(`/api/journal?${params}`).then((r) => (r.ok ? r.json() : { entries: [] })),
        apiFetch('/api/companions').then((r) => (r.ok ? r.json() : { companions: [] })),
      ]);
      setEntries(journalRes.entries || []);
      setCompanions(companionsRes.companions || []);
    } catch (err) {
      console.error('Failed to load journal:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  // A companion wrote while the Journal is open: re-read quietly, no spinner.
  useEffect(() => {
    const onUpdate = () => { void load(true); };
    window.addEventListener('aerie:journal-update', onUpdate);
    return () => window.removeEventListener('aerie:journal-update', onUpdate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  // Reading a dream from the phone counts as recalling it — vividness +15.
  async function recall(entry: JournalEntry) {
    if (entry.entry_type !== 'dream' || entry.anchored_at || recalling) return;
    setRecalling(entry.id);
    try {
      const res = await apiFetch(`/api/journal/${entry.id}/recall`, { method: 'POST' });
      if (res.ok) {
        const updated = await res.json();
        setEntries((prev) => prev.map((e) => (e.id === entry.id ? updated : e)));
      }
    } catch (err) {
      console.error('Failed to recall dream:', err);
    } finally {
      setRecalling(null);
    }
  }

  const companionOf = (slug: string) => companions.find((c) => c.slug === slug);

  function filterChip(value: Filter, label: string, accent?: string | null) {
    const active = filter === value;
    const chipAccent = accent || colors.accent;
    return (
      <button
        key={value}
        onClick={() => setFilter(value)}
        className={cn('shrink-0 rounded-[var(--shape-chip)] border px-3 py-1.5 text-xs font-medium transition-colors', colors.panelBorder,)}
        style={active
          ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: colors.accent }
          : { color: (accent && companions.some((c) => c.slug === value) ? themeInk(value, accent, colors, themeMode) : accent) || undefined }}
      >
        {label}
      </button>
    );
  }

  function vividnessBar(entry: JournalEntry) {
    const v = entry.effective_vividness ?? 0;
    return (
      <div className="flex items-center gap-2 mt-2">
        <div className="h-1.5 flex-1 rounded-full overflow-hidden" style={{ background: 'rgba(127,127,127,0.2)' }}>
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${v}%`, background: companionOf(entry.companion_id)?.color || colors.accent, opacity: 0.4 + (v / 100) * 0.6 }}
          />
        </div>
        <span className={cn('text-[10px] font-mono shrink-0', colors.textMuted)}>{v}%</span>
      </div>
    );
  }

  function entryCard(entry: JournalEntry) {
    const companion = companionOf(entry.companion_id);
    const accent = companion?.color || colors.accent;
    // Words in the companion's color read on the theme; the stripe and ring keep it raw.
    const ink = companion ? themeInk(companion.slug, companion.color, colors, themeMode) : accent;
    const isDream = entry.entry_type === 'dream';
    const faded = isDream && !entry.anchored_at && (entry.effective_vividness ?? 0) === 0;
    return (
      <div
        key={entry.id}
        onClick={() => recall(entry)}
        className={cn('rounded-2xl border p-3 mb-2 backdrop-blur-md', colors.panelBg, colors.panelBorder, isDream && !entry.anchored_at && 'cursor-pointer')}
        style={{ borderLeftWidth: 3, borderLeftColor: accent, opacity: faded ? 0.45 : 1 }}
      >
        <div className="flex items-center gap-2">
          {companion?.avatar_url ? (
            <img src={companion.avatar_url} alt="" className="h-6 w-6 rounded-full object-cover shrink-0" style={{ boxShadow: `0 0 0 1.5px ${accent}` }} />
          ) : (
            <div className="h-6 w-6 rounded-full shrink-0" style={{ background: accent }} />
          )}
          <span className={cn('text-xs font-semibold', colors.textMain)}>{companion?.display_name || entry.companion_id}</span>
          {isDream && (
            <span
              className="flex items-center gap-1 rounded-[var(--shape-control)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider"
              style={{ background: 'rgba(127,127,127,0.15)', color: ink }}
            >
              <Moon size={9} />
              {entry.dream_type || 'dream'}
            </span>
          )}
          {entry.anchored_at && (
            <span title="Anchored — permanent memory">
              <Anchor size={11} className={cn(colors.textMuted)} />
            </span>
          )}
          <span className={cn('ml-auto text-[10px] shrink-0', colors.textMuted)}>{formatWhen(entry.created_at)}</span>
          {/* Read aloud in the writer's own voice; a tap here never counts as recalling a dream. */}
          <ReadAloudButton load={journalEntryAloud(entry.id)} size={14} label={isDream ? 'Read this dream aloud' : 'Read this aloud'} />
        </div>
        <div className={cn('mt-2 text-sm leading-relaxed', colors.textMain, isDream && 'italic')}>
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkBreaks]}
            components={{
              p: ({ children }) => <span className="block">{children}</span>,
              // Discord-style "-# whisper" subtext (preprocessed to h6 below)
              h6: ({ children }) => <span className="block text-[11px] leading-snug text-[var(--aerie-text-subtle)] italic">{children}</span>,
            }}
          >
            {whispersToHeadings(entry.content)}
          </ReactMarkdown>
        </div>
        {entry.emerged_question && (
          <div className={cn('mt-2 flex items-start gap-1.5 text-xs italic', colors.textMuted)}>
            <HelpCircle size={12} className="mt-0.5 shrink-0" />
            {entry.emerged_question}
          </div>
        )}
        {isDream && vividnessBar(entry)}
        {recalling === entry.id && (
          <div className={cn('mt-1 text-[10px]', colors.textMuted)}>recalling…</div>
        )}
      </div>
    );
  }

  return (
    <AppShell
      embedded={embedded}
      title="Journal"
      icon={BookOpen}
      onClose={onClose}
      themeConfig={themeConfig}
      themeMode={themeMode}
      headerRight={
        <button
          onClick={() => load()}
          className={cn('rounded-full p-2 transition-colors hover:bg-black/10 dark:hover:bg-white/10', colors.textMuted)}
          title="Refresh"
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
        </button>
      }
    >
      <div className={cn('overflow-hidden rounded-[var(--shape-control)] border backdrop-blur-md mb-4 flex items-center', colors.panelBg, colors.panelBorder)}>
        <div className="aerie-tabscroll flex gap-1.5 overflow-x-auto scrollbar-hide p-3 flex-1">
          {filterChip('all', 'All')}
          {companions.map((c) => filterChip(c.slug, c.display_name, c.color))}
          {filterChip('dreams', 'Dreams')}
        </div>
      </div>

      {loading && entries.length === 0 ? (
        <div className={cn('rounded-2xl border py-6 text-center text-xs backdrop-blur-md', colors.panelBg, colors.panelBorder, colors.textMuted)}>Loading…</div>
      ) : entries.length === 0 ? (
        <div className={cn('rounded-2xl border py-6 text-center text-xs backdrop-blur-md', colors.panelBg, colors.panelBorder, colors.textMuted)}>
          No entries yet. The pages are waiting.
        </div>
      ) : (
        <>
          {journalPage.visible.map(entryCard)}
          <Paginator
            page={journalPage.page}
            pageCount={journalPage.pageCount}
            onPage={journalPage.setPage}
            colors={colors}
          />
        </>
      )}
    </AppShell>
  );
}
