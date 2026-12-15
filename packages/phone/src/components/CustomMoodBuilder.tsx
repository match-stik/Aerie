// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A mood of the person's own, one-off: their word, an emoji, and three colors that
// make the stone's gradient, with the stone drawn live as they pick. Shared by the picker sheet and the Mood Ring app.
import { useState } from 'react';
import { ChevronLeft, Shuffle, Smile } from 'lucide-react';
import { CUSTOM_KEY, customMood, moodGradient, type Mood, moodBand } from '../lib/mood-ring';
import { MoodSwatch, MoodWord } from './MoodSwatch';
import { cn } from '../lib/utils';
import { ColorSwatch } from './ColorSwatch';
import { EmojiBrowser } from './EmojiBrowser';
import { useBackHandler } from '../lib/use-back-handler';
import type { ThemeColors } from '../lib/theme';

const START: [string, string, string] = ['#ffb3c7', '#b07ce8', '#6fa8dc'];


function randomStops(): [string, string, string] {
  const h = Math.floor(Math.random() * 360);
  const at = (dh: number, l: number) => {
    const hue = (h + dh + 360) % 360;
    // hsl to hex, saturation 70%
    const s = 0.7, light = l;
    const k = (n: number) => (n + hue / 30) % 12;
    const a = s * Math.min(light, 1 - light);
    const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
  };
  return [at(-30, 0.75), at(0, 0.6), at(40, 0.45)];
}

/** What the builder is making: a new mood of their own, one of the preset stones re-dressed, or a saved one. */
export type BuilderMode = 'new' | 'preset' | 'saved';

export function CustomMoodBuilder({ initial, mode = 'new', onSet, onSave, original, onDelete, onCancel, colors }: {
  initial?: Mood | null;
  mode?: BuilderMode;
  /** Wear it now. */
  onSet?: (m: Mood) => void;
  /** Keep it on the board (a new or saved mood), or keep a preset's new look. */
  onSave?: (m: Mood) => void;
  /** A preset's own colors and emoji, for Original: it puts them back in the builder and leaves them editing. */
  original?: { emoji: string; stops: [string, string, string] };
  /** A saved mood off the board. */
  onDelete?: () => void;
  onCancel: () => void;
  colors: Record<string, string | undefined>;
}) {
  const start = mode === 'new' ? (initial?.key === CUSTOM_KEY ? initial : null) : initial ?? null;
  const [word, setWord] = useState(start?.word ?? '');
  const [emoji, setEmoji] = useState(start?.emoji ?? '');
  const [stops, setStops] = useState<[string, string, string]>(start?.stops ?? START);
  const [picking, setPicking] = useState(false);
  // The phone's back steps out of the emoji tray first, then out of the builder, never the whole sheet.
  useBackHandler(true, () => (picking ? setPicking(false) : onCancel()));
  const preview = mode === 'preset' && initial ? { ...initial, emoji, stops, color: stops[1] } : customMood(word.trim() || 'Mine', emoji, stops);
  const setStop = (i: number, c: string) => setStops((s) => s.map((x, j) => (j === i ? c : x)) as [string, string, string]);
  const ready = (mode === 'preset' || !!word.trim()) && stops.every((c) => /^#[0-9a-f]{6}$/i.test(c));
  const made = (): Mood => (mode === 'preset' && initial ? { ...initial, emoji: emoji.trim() || initial.emoji, stops, color: stops[1] } : customMood(word, emoji, stops));
  const field = cn('w-full rounded-[var(--shape-control)] border px-3 py-2 text-sm outline-none', colors.panelBorder, colors.textMain);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-3">
      <button type="button" onClick={onCancel} className={cn('-mb-1 flex items-center gap-1 self-start rounded-full py-1 pr-2 text-xs', colors.textMuted)}>
        <ChevronLeft size={16} />
        {mode === 'preset' ? 'Back to the stones' : 'Back'}
      </button>
      <div className="flex items-center gap-4">
        <div className="flex w-20 flex-col items-center gap-1">
          <MoodSwatch mood={preview} size={64} />
          <MoodWord word={preview.word} className={colors.textMuted} />
        </div>
        <div className="flex flex-1 flex-col gap-2">
          {mode === 'preset'
            ? <div className={cn('px-1 text-sm font-semibold', colors.textMain)}>{initial?.word}<span className={cn('ml-2 text-[11px] font-normal', colors.textMuted)}>the word stays, it's what your companions read</span></div>
            : <input className={field} style={{ background: 'var(--aerie-inner-fill)' }} placeholder="Your word" maxLength={24} value={word} onChange={(e) => setWord(e.target.value)} />}
          <button type="button" onClick={() => setPicking((v) => !v)} className={cn(field, 'flex items-center gap-2 text-left')} style={{ background: 'var(--aerie-inner-fill)' }} aria-expanded={picking}>
            {emoji ? <span className="text-lg leading-none">{emoji}</span> : <Smile size={16} className={colors.textMuted} />}
            <span className={colors.textMuted}>{emoji ? 'Change the emoji' : 'Pick an emoji'}</span>
          </button>
        </div>
      </div>
      {picking && (
        <div className="rounded-[var(--shape-control)] p-2" style={{ background: 'var(--aerie-inner-fill)' }}>
          {/* The house's own emoji tray, every section, the same one statuses and companions use. */}
          <EmojiBrowser onSelect={(e) => { setEmoji(e); setPicking(false); }} colors={colors as unknown as ThemeColors} gridClassName="max-h-48" />
        </div>
      )}
      <div className="flex items-center gap-3">
        <div className="h-3 flex-1 rounded-full" style={{ background: moodBand({ stops }) }} />
        <button type="button" onClick={() => setStops(randomStops())} className={cn('rounded-full p-2 opacity-80 hover:opacity-100', colors.textMuted)} aria-label="Surprise me">
          <Shuffle size={16} />
        </button>
      </div>
      <div className="flex justify-around">
        {(['Light', 'Middle', 'Deep'] as const).map((label, i) => (
          <div key={label} className="flex flex-col items-center gap-1">
            {/* The house's own color picker (a wheel and a hex box), not the device's grey dialog. */}
            <ColorSwatch
              value={stops[i]}
              onChange={(c) => setStop(i, c.toLowerCase())}
              label={`${label} color`}
              colors={{ panelBg: colors.panelBg ?? '', panelBorder: colors.panelBorder ?? '', textMain: colors.textMain ?? '', textMuted: colors.textMuted ?? '' }}
              className="h-11 w-11 rounded-full"
            />
            <span className={cn('text-[11px]', colors.textMuted)}>{label}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {mode === 'preset' && original && (
          <button type="button" onClick={() => { setEmoji(original.emoji); setStops(original.stops); }} className={cn('flex-1 rounded-[var(--shape-control)] border py-2 text-sm', colors.panelBorder, colors.textMain)} style={{ background: 'var(--aerie-inner-fill)' }}>
            Original
          </button>
        )}
        {mode === 'saved' && onDelete && (
          <button type="button" onClick={onDelete} className={cn('flex-1 rounded-[var(--shape-control)] border py-2 text-sm', colors.panelBorder, colors.textMain)} style={{ background: 'var(--aerie-inner-fill)' }}>
            Delete
          </button>
        )}
        {onSave && (
          <button type="button" disabled={!ready} onClick={() => onSave(made())}
            className={cn('flex-1 rounded-[var(--shape-control)] border py-2 text-sm font-semibold disabled:opacity-40', colors.panelBorder, colors.textMain)} style={{ background: 'var(--aerie-inner-fill)' }}>
            {mode === 'new' ? 'Save it' : 'Save'}
          </button>
        )}
        {onSet && (
          <button
            type="button"
            disabled={!ready}
            onClick={() => onSet(made())}
            className="flex-1 rounded-[var(--shape-control)] py-2 text-sm font-semibold text-white disabled:opacity-40"
            style={{ background: moodBand({ stops }) }}
          >
            Wear it
          </button>
        )}
      </div>
    </div>
  );
}

/** The last stone on the board: a one-off mood being worn that hasn't been saved, otherwise a rainbow with a plus. */
export function CustomMoodTile({ current, onOpen, colors, savedWords = [] }: { current: Mood | null; onOpen: () => void; colors: Record<string, string | undefined>; savedWords?: string[] }) {
  const mine = current?.key === CUSTOM_KEY && !savedWords.includes(current.word) ? current : null;
  return (
    <button type="button" onClick={onOpen} className="flex min-w-0 flex-col items-center gap-1" aria-label="Make your own mood">
      {mine ? <MoodSwatch mood={mine} selected /> : (
        <span className="flex h-11 w-11 items-center justify-center rounded-full text-xl font-bold text-white"
          style={{ background: 'conic-gradient(from 0deg, #f87171, #fbbf24, #34d399, #60a5fa, #a78bfa, #f472b6, #f87171)', boxShadow: '0 0 6px #ffffff33', textShadow: '0 0 2px rgba(0,0,0,0.7)' }}>
          +
        </span>
      )}
      <MoodWord word={mine ? mine.word : 'New'} className={colors.textMuted} />
    </button>
  );
}
