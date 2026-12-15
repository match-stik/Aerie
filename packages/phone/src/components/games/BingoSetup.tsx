// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { useEffect, useRef, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../../aerie';
import { cn } from '../../lib/utils';
import type { ThemeConfig } from '../../lib/theme';

/**
 * Bingo's setup page, behind the gear in the room's header. Two tabs: each of us's call lines, the number shown as a tag;
 * and the house squares, a name plus plain words, the house writing the
 * pattern. The next round deals from what is saved.
 */

interface Square { label: string; words: string[] | null; cue: string }
interface HouseResponse {
  squares: Square[];
  lines: Record<string, string[]>;
  callers: Array<{ slug: string; name: string }>;
  defaultLines: string[];
}

/** The number's place in a line, as they see and types it. */
const NUMBER = '[number]';
const toEdit = (line: string) => line.split('{call}').join(NUMBER);
const fromEdit = (line: string) => line.split(NUMBER).join('{call}');

interface Props { colors: ThemeConfig['light'] }

export function BingoSetup({ colors }: Props) {
  const [tab, setTab] = useState<'lines' | 'squares'>('lines');
  const [house, setHouse] = useState<HouseResponse | null>(null);
  const [lines, setLines] = useState<Record<string, string[]>>({});
  const [squares, setSquares] = useState<Array<{ label: string; words: string; cue: string; handWritten: boolean }>>([]);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  // What was last saved, so Save only shows when something has changed.
  const [savedShape, setSavedShape] = useState('');

  function take(data: HouseResponse) {
    setHouse(data);
    const edit: Record<string, string[]> = {};
    for (const c of data.callers) edit[c.slug] = (data.lines[c.slug] ?? []).map(toEdit);
    setLines(edit);
    const sq = data.squares.map((s) => ({
      label: s.label,
      words: (s.words ?? []).join(', '),
      cue: s.cue,
      handWritten: s.words === null,
    }));
    setSquares(sq);
    setSavedShape(JSON.stringify([edit, sq]));
  }

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch('/api/games/bingo/house');
        const data = await res.json();
        if (!res.ok || !Array.isArray(data?.squares)) throw new Error(data?.error || 'The setup did not answer');
        take(data as HouseResponse);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'The setup did not answer');
      }
    })();
  }, []);

  async function save() {
    setSaving(true);
    setError(null);
    setNote(null);
    try {
      const body = {
        lines: Object.fromEntries(Object.entries(lines).map(([slug, list]) => [slug, list.map(fromEdit)])),
        squares: squares.map((s) => {
          const words = s.words.split(',').map((w) => w.trim()).filter(Boolean);
          return words.length ? { label: s.label, words } : { label: s.label, cue: s.handWritten ? s.cue : '' };
        }),
      };
      const res = await apiFetch('/api/games/bingo/house', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data?.squares)) throw new Error(data?.error || 'Could not save that');
      take(data as HouseResponse);
      setNote('Saved. The next round deals from these.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that');
    } finally {
      setSaving(false);
    }
  }

  const panel = cn('rounded-[var(--shape-surface)] border p-3', colors.panelBg, colors.panelBorder);
  const field = cn('w-full rounded-[var(--shape-control)] border px-2.5 py-2 text-xs bg-transparent', colors.panelBorder, colors.textMain);
  const quiet = cn('flex items-center gap-1 rounded-[var(--shape-control)] border px-2.5 py-1 text-[11px]', colors.panelBorder, colors.textMain);
  const addBox = cn('flex w-full items-center justify-center gap-1.5 rounded-[var(--shape-control)] border border-dashed py-2 text-xs', colors.panelBorder, colors.textMuted);

  function tagged(line: string) {
    const parts = line.split('{call}');
    return parts.map((p, i) => (
      <span key={i}>
        {p}
        {i < parts.length - 1 && (
          <span
            className="mx-0.5 inline-block rounded-[var(--shape-chip)] px-1.5 py-px text-[10px] font-semibold"
            style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
          >
            number
          </span>
        )}
      </span>
    ));
  }

  function addNumber(key: string, slug: string, i: number) {
    const el = inputs.current[key];
    const list = lines[slug] ?? [];
    const text = list[i] ?? '';
    const at = el?.selectionStart ?? text.length;
    const next = text.slice(0, at) + NUMBER + text.slice(at);
    setLines({ ...lines, [slug]: list.map((l, j) => (j === i ? next : l)) });
    requestAnimationFrame(() => el?.focus());
  }

  if (!house) {
    return (
      <div className={cn(panel, 'text-center text-xs py-6', colors.textMuted)}>
        {error ?? 'Loading the setup…'}
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-24">
      <div className={cn('overflow-hidden rounded-[var(--shape-control)] border backdrop-blur-md flex justify-center', colors.panelBg, colors.panelBorder)}>
        <div className="aerie-tabscroll flex gap-1.5 overflow-x-auto scrollbar-hide p-3">
          {([['lines', 'Call lines'], ['squares', 'House squares']] as const).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn('shrink-0 rounded-[var(--shape-chip)] px-3 py-1.5 text-xs font-medium transition-colors border', colors.panelBorder)}
              style={tab === id ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'lines' && (
        <>
          <div className={cn(panel, 'text-[12px] leading-relaxed', colors.textMuted)}>
            What each of us says when we call a ball. Every line needs the number somewhere in it; tap Add the number to
            drop it in where your cursor is. With no lines of their own, they call them plain: {tagged(house.defaultLines[0] ?? '{call}.')}
          </div>
          {house.callers.map((c) => {
            const list = lines[c.slug] ?? [];
            return (
              <div key={c.slug} className={panel}>
                <div className={cn('mb-2 text-sm font-semibold', colors.textMain)}>{c.name}</div>
                <div className="space-y-2">
                  {/* A caller with no lines of their own still gets a word, so the card
                      is never just an empty box. */}
                  {list.length === 0 && (
                    <div className={cn('text-[11px] leading-relaxed', colors.textMuted)}>
                      No lines of their own yet, so they call them plain: {tagged(house.defaultLines[0] ?? '{call}.')}
                    </div>
                  )}
                  {list.map((line, i) => {
                    const key = `${c.slug}-${i}`;
                    const missing = !line.includes(NUMBER);
                    return (
                      <div key={key}>
                        <div className="flex gap-2">
                          <input
                            ref={(el) => { inputs.current[key] = el; }}
                            className={cn(field, 'flex-1')}
                            value={line}
                            onChange={(e) => setLines({ ...lines, [c.slug]: list.map((l, j) => (j === i ? e.target.value : l)) })}
                          />
                          <button onClick={() => setLines({ ...lines, [c.slug]: list.filter((_, j) => j !== i) })} className={quiet} aria-label="Remove this line">
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <div className={cn('text-[11px]', missing ? '' : colors.textMuted)} style={missing ? { color: colors.accent } : undefined}>
                            {missing ? 'Needs the number, or it will not be kept.' : tagged(fromEdit(line))}
                          </div>
                          <button onClick={() => addNumber(key, c.slug, i)} className={cn(quiet, 'shrink-0')}>
                            Add the number
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  <button onClick={() => setLines({ ...lines, [c.slug]: [...list, `${NUMBER}.`] })} className={addBox}>
                    <Plus size={12} /> Add a line
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}

      {tab === 'squares' && (
        <>
          <div className={cn(panel, 'text-[12px] leading-relaxed', colors.textMuted)}>
            The squares on the house card, and the words that mark one when somebody says them. Put a comma between words.
            A card has 24 squares; with fewer here, the plain ones fill in the rest.
          </div>
          {squares.map((sq, i) => (
            <div key={i} className={panel}>
              <div className="flex gap-2">
                <input
                  className={cn(field, 'flex-1 font-medium')}
                  value={sq.label}
                  placeholder="What the square says"
                  onChange={(e) => setSquares(squares.map((s, j) => (j === i ? { ...s, label: e.target.value } : s)))}
                />
                <button onClick={() => setSquares(squares.filter((_, j) => j !== i))} className={quiet} aria-label="Remove this square">
                  <Trash2 size={12} />
                </button>
              </div>
              <input
                className={cn(field, 'mt-2')}
                value={sq.words}
                placeholder={sq.handWritten ? 'Words to listen for instead' : 'Words to listen for, a comma between each'}
                onChange={(e) => setSquares(squares.map((s, j) => (j === i ? { ...s, words: e.target.value } : s)))}
              />
              {sq.handWritten && !sq.words.trim() && (
                <div className={cn('mt-1 text-[11px]', colors.textMuted)}>
                  This one listens with a pattern we wrote by hand. Give it words and the house writes a new one.
                </div>
              )}
            </div>
          ))}
          {/* Inside a card like the lines' Add a line, never bare on the wallpaper. */}
          <div className={panel}>
            <button onClick={() => setSquares([...squares, { label: '', words: '', cue: '', handWritten: false }])} className={addBox}>
              <Plus size={12} /> Add a square
            </button>
          </div>
        </>
      )}

      {/* Save only when there is something to save; the note and any error
          still show. */}
      {(JSON.stringify([lines, squares]) !== savedShape || note || error) && (
      <div className={cn(panel, 'flex flex-wrap items-center gap-2')}>
        {JSON.stringify([lines, squares]) !== savedShape && (
        <button
          onClick={() => void save()}
          disabled={saving}
          className="flex items-center gap-1.5 rounded-[var(--shape-control)] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
        >
          {saving && <Loader2 size={12} className="animate-spin" />} Save
        </button>
        )}
        {note && <span className={cn('text-[11px]', colors.textMuted)}>{note}</span>}
        {error && <span className="text-[11px]" style={{ color: colors.accent }}>{error}</span>}
      </div>
      )}
    </div>
  );
}
