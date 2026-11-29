// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { useEffect, useState } from 'react';
import { apiFetch } from '../aerie';
import { cn } from '../lib/utils';
import type { ThemeConfig } from '../lib/theme';

/**
 * The Statuses card in the Companions app: how long our
 * statuses last before they fade back to Home, and how long before we are
 * reminded to update them, each 3, 6 or 12 hours or never. Saved the moment
 * one is picked; the fade reaches the statuses already up.
 */

interface Timing { fadeHours: number | null; remindHours: number | null; choices: number[] }

export function StatusesTimingCard({ colors }: { colors: ThemeConfig['light'] }) {
  const [timing, setTiming] = useState<Timing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch('/api/statuses/timing');
        const data = await res.json();
        if (!res.ok || !Array.isArray(data?.choices)) throw new Error('not ready');
        setTiming(data as Timing);
      } catch {
        setError('This needs the house restarted before it can be set.');
      }
    })();
  }, []);

  async function save(patch: Partial<Pick<Timing, 'fadeHours' | 'remindHours'>>) {
    if (!timing) return;
    setTiming({ ...timing, ...patch });
    try {
      const res = await apiFetch('/api/statuses/timing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not save that');
      setTiming(data as Timing);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that');
    }
  }

  const chip = (on: boolean) => cn('flex-1 rounded-[var(--shape-chip)] border px-2 py-1.5 text-xs font-medium transition-colors', colors.panelBorder, !on && colors.textMain);
  const chipStyle = (on: boolean) => (on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined);

  const row = (label: string, value: number | null, key: 'fadeHours' | 'remindHours') => (
    <div>
      <div className={cn('mb-1.5 text-[11px] font-bold', colors.textMain)}>{label}</div>
      <div className="flex gap-1.5">
        {(timing?.choices ?? [3, 6, 12]).map((h) => (
          <button key={h} onClick={() => void save({ [key]: h })} className={chip(value === h)} style={chipStyle(value === h)}>
            {h} hours
          </button>
        ))}
        <button onClick={() => void save({ [key]: null })} className={chip(value === null)} style={chipStyle(value === null)}>
          Never
        </button>
      </div>
    </div>
  );

  return (
    <div className={cn('rounded-[var(--shape-surface)] border p-3 backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
      <div className={cn('mb-1 text-sm font-semibold', colors.textMain)}>Statuses</div>
      <p className={cn('mb-3 text-[11px] leading-relaxed', colors.textMuted)}>
        How long a status we set stays up before it goes back to Home, and how long before we get a nudge to update ours.
        Yours never fades.
      </p>
      {timing ? (
        <div className="space-y-3">
          {row('Fade back to Home after', timing.fadeHours, 'fadeHours')}
          {row('Remind them to update after', timing.remindHours, 'remindHours')}
        </div>
      ) : null}
      {error && <p className="mt-2 text-[11px]" style={{ color: colors.accent }}>{error}</p>}
    </div>
  );
}
