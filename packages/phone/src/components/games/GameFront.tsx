// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The opening page a game shows before a run. The choices that used to sit under or over the
// board (size, world, trail, place) live here, so once Start is tapped the
// game gets the whole screen with only a slim line on top.
import React from 'react';
import { Play } from 'lucide-react';
import { cn } from '../../lib/utils';
import { ACCENT_INK, EYEBROW, PANEL, PRIMARY, SELECTED } from './game-look';

export interface FrontColors {
  panelBg: string;
  panelBorder: string;
  textMain: string;
  textMuted: string;
  accent: string;
  accentText: string;
}

/** One row of choices on the opening page: a small heading and its chips. */
export function FrontChoice<T extends string>({ label, options, value, onChange, colors }: {
  label: string;
  options: { id: T; name: string; detail?: string; locked?: boolean }[];
  value: T;
  onChange: (id: T) => void;
  colors: FrontColors;
}) {
  return (
    <div className="w-full">
      <div className={cn(EYEBROW, 'mb-2 text-center')} style={{ color: ACCENT_INK }}>{label}</div>
      {/* Centred, in even columns, up to four to a row, so four worlds sit
          side by side instead of three and one left alone underneath (theirs,
          Nov 29 2026). */}
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, options.length === 5 || options.length === 6 ? 3 : options.length))}, minmax(0, 1fr))` }}
        role="radiogroup"
        aria-label={label}
      >
        {options.map((o) => {
          const on = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={o.locked}
              onClick={() => onChange(o.id)}
              // The house chip (Settings > Theme, Toys): picked wears the
              // two-tone fill, the rest sit on the panel in the accent ink.
              className={cn('min-h-10 px-2 py-1.5 rounded-[var(--shape-chip)] text-xs font-medium flex flex-col items-center justify-center text-center leading-tight transition-colors disabled:opacity-40', !on && PANEL)}
              style={on ? SELECTED : { borderColor: colors.panelBorder, color: ACCENT_INK }}
            >
              <span>{o.name}</span>
              {o.detail && <span className="text-[10px] opacity-70 tabular-nums">{o.detail}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function GameFront({ title, howTo, best, onStart, startLabel = 'Start', colors, children, className }: {
  title: string;
  howTo: string;
  /** Shown under the title, e.g. 'Best 1:42' or 'Best 1055'. */
  best?: string | null;
  onStart: () => void;
  startLabel?: string;
  colors: FrontColors;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    // Centred on the screen with my-auto, which still scrolls from the top
    // when the card is taller than the room (justify-center would cut its top off).
    <div className={cn('flex-1 min-h-0 w-full overflow-y-auto flex flex-col items-center p-4', className)}>
      <div
        className={cn('my-auto w-full max-w-[400px] rounded-[var(--shape-surface)] p-5 flex flex-col gap-5 text-center', PANEL)}
        style={{ borderColor: colors.panelBorder, color: colors.textMain }}
      >
        <div className="text-center">
          <div className="font-serif text-2xl" style={{ color: ACCENT_INK }}>{title}</div>
          <p className="text-xs mt-2 leading-relaxed" style={{ color: colors.textMuted }}>{howTo}</p>
          {/* A game that keeps a best always keeps the line, empty or not, so
              the card never shrinks when a mode has no best yet. */}
          {best !== undefined && (
            <div className={cn('text-[11px] mt-2 tabular-nums opacity-80', !best && 'invisible')} aria-hidden={!best || undefined}>{best || '\u00a0'}</div>
          )}
        </div>
        {children}
        <button
          type="button"
          onClick={onStart}
          className="min-h-12 w-full rounded-[var(--shape-control)] font-medium text-sm flex items-center justify-center gap-2 transition-transform hover:scale-[1.02] active:scale-95"
          style={PRIMARY}
        >
          <Play size={16} fill="currentColor" /> {startLabel}
        </button>
      </div>
    </div>
  );
}
