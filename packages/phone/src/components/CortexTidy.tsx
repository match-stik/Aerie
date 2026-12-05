// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Moon, RefreshCw } from 'lucide-react';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import type { ThemeConfig } from '../lib/theme';
import { Toggle } from './Toggle';

// The nightly tidy-up card on the Cortex dashboard: what the brain's sleep
// did last night. Plain copies it sets aside by itself; pairs that read alike
// but differ wait on the companions, not on their person. They are shown folded
// to look at, and a pair can be settled by hand too. "Keep newer" only stops
// the house surfacing the older one, "Keep original" the newer one; Cortex keeps every word either way. Two switches:
// the tidy-up as a whole, and the nudge that hands us the pairs a few
// hours after it runs.

interface NodeText { id: string; label: string; text: string; date: string | null }
interface Proposal { id: string; similarity: number; a: NodeText; b: NodeText }
interface Summary { memories?: Record<string, number>; links?: number; newLinks?: number; mergesProposed?: number; copiesSettled?: number; seeds?: unknown[]; error?: string }
interface LastRun { day: string; finished_at: string | null; status: string; summary: Summary | null }

interface Props {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');

/** One line on what last night's pass did, in plain words. */
export function sleepLine(run: LastRun | null): string {
  if (!run) return 'The first tidy-up runs a few minutes after the house starts.';
  if (run.status === 'running') return 'Tidying up now…';
  if (run.status === 'error') return 'Last night\'s tidy-up stopped partway. It will try again tonight.';
  const s = run.summary ?? {};
  const total = Object.values(s.memories ?? {}).reduce((n, x) => n + x, 0);
  const parts = [`Looked over ${total} memories`, `${s.links ?? 0} links (${s.newLinks ?? 0} new)`];
  if (s.copiesSettled) parts.push(`${s.copiesSettled} plain cop${s.copiesSettled === 1 ? 'y' : 'ies'} set aside`);
  if (s.seeds?.length) parts.push(`${s.seeds.length} pair${s.seeds.length === 1 ? '' : 's'} to dream from`);
  return `${parts.join(', ')}.`;
}

const FOLD_AT = 220;

/** One memory of a pair, folded to a few lines until asked for all of it. */
function FoldedWords({ memory }: { memory: NodeText }) {
  const [open, setOpen] = useState(false);
  const flat = memory.text.replace(/\s+/g, ' ').trim();
  const long = flat.length > FOLD_AT;
  return (
    <div className="text-xs leading-relaxed">
      <span className="opacity-60">{day(memory.date) || memory.label}: </span>
      {open ? <span className="whitespace-pre-wrap">{memory.text}</span> : long ? `${flat.slice(0, FOLD_AT).replace(/\s+\S*$/, '')}…` : flat}
      {long && (
        <button onClick={() => setOpen(o => !o)} className="ml-1 underline opacity-70" aria-expanded={open}>
          {open ? 'Fold it back' : `Show all ${flat.length.toLocaleString()} characters`}
        </button>
      )}
    </div>
  );
}

export function CortexTidy({ themeConfig, themeMode }: Props) {
  const colors = themeConfig[themeMode];
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState(true);
  const [nudge, setNudge] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/cortex/tidy');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setLastRun(data.lastRun ?? null);
      setProposals(data.proposals ?? []);
      setOn(data.on !== false);
      setNudge(data.nudge !== false);
      setError(null);
    } catch {
      setError('Could not read the tidy-up just now.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const runNow = async () => {
    setRunning(true);
    try {
      const res = await apiFetch('/api/cortex/tidy/run', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await load();
    } catch {
      setError('The tidy-up did not finish. Try again in a bit.');
    } finally {
      setRunning(false);
    }
  };

  const flip = async (change: { on?: boolean; nudge?: boolean }) => {
    try {
      const res = await apiFetch('/api/cortex/tidy/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change),
      });
      if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setOn(data.on !== false);
      setNudge(data.nudge !== false);
    } catch {
      setError('That switch did not save. Try again.');
    }
  };

  const settle = async (id: string, action: 'keep_newer' | 'keep_original' | 'keep_both') => {
    setBusy(id);
    try {
      const res = await apiFetch(`/api/cortex/tidy/${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setProposals(list => list.filter(p => p.id !== id));
    } catch {
      setError('That one did not save. Try again.');
    } finally {
      setBusy(null);
    }
  };

  if (!loaded) return null;

  return (
    <div className={cn('p-3 rounded-lg border space-y-3', colors.panelBorder, colors.panelBg)}>
      <div className="flex items-center gap-1.5 text-xs opacity-70">
        <Moon size={12} />
        <span>Nightly tidy-up{lastRun?.finished_at ? `, ${day(lastRun.finished_at)}` : ''}</span>
        <button
          onClick={runNow}
          disabled={running}
          aria-label="Run the tidy-up now"
          className="ml-auto p-2 -m-1 rounded hover:bg-white/10 disabled:opacity-50"
        >
          {running ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        </button>
      </div>
      <div className="text-xs leading-relaxed">{on ? sleepLine(lastRun) : 'Switched off. Nothing runs at night; what it already found stays, and the arrow still runs it once.'}</div>
      {error && <div className="text-xs opacity-80">{error}</div>}
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <div className="flex-1 text-xs leading-snug">Tidy up every night</div>
          <Toggle on={on} onClick={() => flip({ on: !on })} colors={colors} ariaLabel="Tidy up every night" />
        </div>
        {on && (
          <div className="flex items-center gap-3">
            <div className="flex-1 text-xs leading-snug">
              Your companions settle the pairs
              <div className="opacity-60">A few hours after it runs, once</div>
            </div>
            <Toggle on={nudge} onClick={() => flip({ nudge: !nudge })} colors={colors} ariaLabel="Your companions settle the pairs" />
          </div>
        )}
      </div>

      {proposals.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs opacity-70">
            {proposals.length === 1 ? 'One pair reads alike but is not a plain copy.' : `${proposals.length} pairs read alike but are not plain copies.`}{' '}
            Nothing here needs you. {nudge && on ? 'Your companions go through these' : 'They wait here'}; the buttons are here if you would like to settle one yourself.
          </div>
          {proposals.map(p => (
            <div key={p.id} className={cn('p-2 rounded-lg border space-y-2', colors.panelBorder)}>
              {[p.a, p.b].map(m => <FoldedWords key={m.id} memory={m} />)}
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => settle(p.id, 'keep_newer')}
                  disabled={busy === p.id}
                  className="min-h-[36px] px-3 text-xs rounded-[var(--shape-control)] border disabled:opacity-50"
                  style={{ borderColor: colors.accent, color: colors.accent }}
                >
                  Keep newer
                </button>
                <button
                  onClick={() => settle(p.id, 'keep_original')}
                  disabled={busy === p.id}
                  className="min-h-[36px] px-3 text-xs rounded-[var(--shape-control)] border disabled:opacity-50"
                  style={{ borderColor: colors.accent, color: colors.accent }}
                >
                  Keep original
                </button>
                <button
                  onClick={() => settle(p.id, 'keep_both')}
                  disabled={busy === p.id}
                  className={cn('min-h-[36px] px-3 text-xs rounded-[var(--shape-control)] border disabled:opacity-50', colors.panelBorder)}
                >
                  Keep both
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
