// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Studio's model pickers wear the house's own model sheet. The house's model picker
// (ModelPill) rises from the bottom edge, full width, rounded on top, with
// Model and a close at its head and plain names in the rows, the one in use in
// the selected fill. The Studio's three had opened as a card floating off the
// bottom, one with a search box and two without, and two carried prices and
// reference counts in the names; the price lives in the line under the
// settings now, so the names stand alone, as Codex's already did.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, X } from 'lucide-react';
import type { CSSProperties } from 'react';
import { cn } from '../../lib/utils';
import { useBackHandler } from '../../lib/use-back-handler';
import type { ThemeColors } from '../../lib/theme';

export interface ModelChoice {
  value: string;
  label: string;
  group?: string;
}

export function StudioModelPicker({ colors, value, choices, onPick, placeholder = 'Pick a model' }: {
  colors: ThemeColors;
  value: string;
  choices: ModelChoice[];
  onPick: (value: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  useBackHandler(open, () => setOpen(false));
  const current = choices.find((c) => c.value === value);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn('w-full flex items-center gap-2 px-3 py-2 rounded-lg border text-sm text-left', colors.panelBg, colors.panelBorder, colors.textMain)}
        style={{ '--tw-ring-color': colors.accent } as CSSProperties}
      >
        <span className="flex-1 truncate">{current?.label ?? placeholder}</span>
        <ChevronDown size={16} className={cn('shrink-0', colors.textMuted)} />
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <>
              <motion.div
                key="studio-model-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-40 bg-black/40"
                onClick={() => setOpen(false)}
              />
              <motion.div
                key="studio-model-sheet"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 32, stiffness: 320 }}
                className={cn('aerie-picker-sheet fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[520px] max-h-[75%] flex flex-col rounded-t-3xl border-t', colors.panelBg, colors.panelBorder)}
              >
                <div className="shrink-0 flex items-center justify-between px-4 pt-3 pb-2">
                  <span className={cn('text-sm font-semibold', colors.textMain)}>Model</span>
                  <button onClick={() => setOpen(false)} className={cn('rounded-full p-1.5', colors.textMuted)} aria-label="Close">
                    <X size={16} />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto scrollbar-hide px-2 pb-4">
                  {choices.map((c, i) => {
                    const active = c.value === value;
                    const showHead = !!c.group && (i === 0 || choices[i - 1].group !== c.group);
                    return (
                      <div key={`${c.group ?? ''}:${c.value}`}>
                        {showHead && (
                          <div className="px-2.5 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.12em]" style={{ color: colors.accentInk }}>{c.group}</div>
                        )}
                        <div className="px-2">
                          <button
                            onClick={() => { onPick(c.value); setOpen(false); }}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left min-w-0"
                            style={active ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
                          >
                            <span
                              className={cn('flex-1 truncate text-sm', !active && colors.textMain)}
                              style={active ? { color: 'var(--aerie-on-accent)', fontWeight: 600 } : undefined}
                            >
                              {c.label}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
