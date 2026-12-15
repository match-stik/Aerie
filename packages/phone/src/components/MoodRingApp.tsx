// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Mood Ring: the person taps a color for how they feel, it rings their face in the chat, and the color rides with their
// turns so the companions notice it without a word said.
import { useEffect, useState } from 'react';
import { CircleDot } from 'lucide-react';
import { AppShell } from './AppShell';
import type { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import { surface } from '../ui/surface';
import { CUSTOM_KEY, cachedMood, cacheMood, cacheOurMoods, moodConic, moodRingStyle, readMoodAnswer, readOurMoodsAnswer, type Mood } from '../lib/mood-ring';
import { useOurMoods } from '../lib/use-mood';
import { fetchCompanions, type HouseCompanion } from '../lib/house';
import { MoodGrid } from './MoodGrid';

interface MoodRingAppProps { onClose: () => void; themeConfig: ThemeConfig; themeMode: 'light' | 'dark' }

export function MoodRingApp({ onClose, themeConfig, themeMode }: MoodRingAppProps) {
  const colors = themeConfig[themeMode];
  const [mood, setMood] = useState<Mood | null>(() => cachedMood());
  const [err, setErr] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const ours = useOurMoods();
  const [companions, setCompanions] = useState<HouseCompanion[]>([]);

  useEffect(() => {
    apiFetch('/api/mood').then((r) => (r.ok ? r.json() : undefined)).then((b) => {
      const m = readMoodAnswer(b);
      if (m !== undefined) { setMood(m); cacheMood(m); }
      const o = readOurMoodsAnswer(b);
      if (o) cacheOurMoods(o);
    }).catch(() => {});
    fetchCompanions().then(setCompanions).catch(() => {});
  }, []);

  const pick = async (m: Mood | null) => {
    setErr(null);
    setMood(m); cacheMood(m);
    try {
      const r = await apiFetch('/api/mood', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m ? (m.key === CUSTOM_KEY ? { key: m.key, word: m.word, emoji: m.emoji, stops: m.stops } : { key: m.key }) : { key: null }) });
      const got = readMoodAnswer(r.ok ? await r.json().catch(() => undefined) : undefined);
      if (got === undefined) throw new Error('old house');
    } catch {
      setErr("Your phone has the color, but the house didn't take it yet. It reaches your companions after the next restart.");
    }
  };

  return (
    <AppShell title="Mood Ring" icon={CircleDot} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode}>
      <div className="flex flex-col gap-3">
        <div className={surface(colors, 'flex flex-col items-center gap-2 px-4 py-5')}>
          <div
            className="flex h-28 w-28 items-center justify-center rounded-full text-4xl transition-all duration-700"
            style={{
              background: mood ? `radial-gradient(circle at 32% 26%, #ffffffb0 0%, #ffffff00 40%), radial-gradient(circle at 50% 50%, #00000000 55%, #00000040 100%), ${moodConic(mood)}` : 'var(--aerie-inner-fill)',
              boxShadow: mood ? `0 0 34px ${mood.color}99` : undefined,
            }}
          >
            {mood ? mood.emoji : ''}
          </div>
          <div className={cn('text-lg font-semibold', colors.textMain)}>{mood ? mood.word : 'Clear'}</div>
          <div className={cn('text-center text-xs', colors.textMuted)}>
            {mood ? "Your companions see it on your next message." : 'Tap a color for how you feel. No words needed.'}
          </div>
        </div>
        <div className={surface(colors, 'p-4')}>
          <MoodGrid current={mood} onPick={(m) => void pick(m)} onBuildingChange={setBuilding} colors={colors as unknown as Record<string, string | undefined>} />
        </div>
        {companions.length > 0 && (
          <div className={surface(colors, 'flex flex-col gap-2 px-4 py-3')}>
            <div className={cn('text-xs font-bold uppercase tracking-widest', colors.accentText)}>Your companions</div>
            <div className="flex justify-around gap-2">
              {companions.map((c) => {
                const m = ours[c.slug];
                return (
                  <div key={c.slug} className="flex flex-col items-center gap-1">
                    <div
                      className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full"
                      style={m ? moodRingStyle(m) : { border: `2px solid ${c.color || 'var(--aerie-border)'}`, background: 'var(--aerie-surface-strong)' }}
                    >
                      {c.avatar_url ? <img src={c.avatar_url} alt="" className="h-full w-full rounded-full object-cover" /> : <span>{c.emoji || '✦'}</span>}
                    </div>
                    <div className={cn('text-[11px] font-medium', colors.textMain)}>{c.display_name}</div>
                    <div className={cn('text-[11px]', colors.textMuted)}>{m ? `${m.emoji} ${m.word}` : 'Clear'}</div>
                  </div>
                );
              })}
            </div>
            <div className={cn('text-center text-[11px]', colors.textMuted)}>Your companions set their own. You'll see them round their faces in the chat.</div>
          </div>
        )}
        {err && <div className={surface(colors, 'px-4 py-2 text-xs', colors.textMuted)}>{err}</div>}
        <div className={surface(colors, 'px-4 py-2 text-xs', colors.textMuted)}>Tap your own picture in the chat to change it from there too.</div>
        {mood && !building && (
          <button
            onClick={() => pick(null)}
            className={cn('rounded-[var(--shape-control)] border py-2 text-sm', colors.panelBorder, colors.textMain)}
            style={{ background: 'var(--aerie-inner-fill)' }}
          >
            Clear the ring
          </button>
        )}
      </div>
    </AppShell>
  );
}
