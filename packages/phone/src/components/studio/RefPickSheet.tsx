// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Which photos of one person go with a picture. Up to two, in the order they are tapped, the most any painter
// is sent per person; none picked means the drawer sends as it always has.
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeConfig } from '../../lib/theme';
import type { RefDrawer } from './types';

export const MAX_PICKS = 2;

export function RefPickSheet({ colors, drawer, picks, onPicks, onClose }: {
  colors: ThemeConfig['dark'];
  drawer: RefDrawer;
  picks: string[];
  onPicks: (names: string[]) => void;
  onClose: () => void;
}) {
  const toggle = (name: string) => {
    if (picks.includes(name)) onPicks(picks.filter((p) => p !== name));
    else onPicks([...picks, name].slice(-MAX_PICKS));
  };
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50" onClick={onClose}>
      <div
        className={cn('mx-4 my-3 w-[calc(100%-2rem)] max-w-md space-y-3 rounded-[var(--shape-surface)] border p-4', colors.panelBorder)}
        style={{ background: 'var(--aerie-panel-solid, #151014)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <div className={cn('flex-1 text-sm font-semibold', colors.textMain)}>{drawer.label}'s photos</div>
          <button onClick={onClose} className={cn('rounded-full p-1', colors.textMuted)} aria-label="Close"><X size={16} /></button>
        </div>
        <p className={cn('text-xs', colors.textMuted)}>
          Tap up to {MAX_PICKS} to send with this picture. With none picked, the drawer sends its first ones, as before.
        </p>
        <div className="grid grid-cols-3 gap-2">
          {drawer.refs.map((r) => {
            const n = picks.indexOf(r.filename);
            return (
              <button
                key={r.filename}
                onClick={() => toggle(r.filename)}
                className={cn('relative aspect-square overflow-hidden rounded-[var(--shape-control)] border', n >= 0 ? 'border-transparent' : colors.panelBorder)}
                style={n >= 0 ? { boxShadow: '0 0 0 2px var(--aerie-accent)' } : undefined}
                aria-pressed={n >= 0}
                aria-label={`${drawer.label} photo ${r.filename}${n >= 0 ? `, picked ${n + 1}` : ''}`}
              >
                <img src={r.url} alt="" className="h-full w-full object-cover" />
                {n >= 0 && (
                  <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold"
                    style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}>
                    {n + 1}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <button onClick={() => onPicks([])} className={cn('flex-1 rounded-[var(--shape-control)] border py-2 text-sm', colors.panelBorder, colors.textMuted)}>
            Send as before
          </button>
          <button
            onClick={onClose}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-[var(--shape-control)] py-2 text-sm font-semibold"
            style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
          >
            <Check size={14} /> Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
