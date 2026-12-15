// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A color you can tap: the swatch opens the same themed picker Companions uses
// (a wheel, a hex box and Done) instead of the device's grey color dialog. The
// color changes live while you drag; Done, a tap outside, back or Esc close it.
// It sits above every sheet (z 100), since the mood ring opens it from inside one.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { HexColorInput, HexColorPicker } from 'react-colorful';
import { cn } from '../lib/utils';
import { contrastTextColor } from '../lib/theme';
import { useBackHandler } from '../lib/use-back-handler';
import { surface } from '../ui/surface';

interface ColorSwatchProps {
  value: string;
  onChange: (hex: string) => void;
  /** What the color is for, read aloud and shown over the picker. */
  label: string;
  colors: { panelBg: string; panelBorder: string; textMain: string; textMuted: string };
  className?: string;
  style?: React.CSSProperties;
  /** Shown inside the swatch, like a word beside it. */
  children?: React.ReactNode;
}

const HEX = /^#[0-9a-f]{6}$/i;

export function ColorSwatch({ value, onChange, label, colors, className, style, children }: ColorSwatchProps) {
  const [open, setOpen] = useState(false);
  // The wheel needs a whole hex; a half-typed one shows as black till it's done.
  const shown = HEX.test(value) ? value : '#000000';
  useBackHandler(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Handled here, so the app's own Esc doesn't also close the screen behind.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${label}: ${shown}. Tap to change`}
        title={label}
        className={cn('cursor-pointer border', colors.panelBorder, className)}
        style={{ backgroundColor: shown, ...style }}
      >
        {children}
      </button>
      {open && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-label={label}
            className={surface(colors, 'w-[248px] p-4 shadow-xl')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={cn('mb-3 text-xs font-semibold', colors.textMain)}>{label}</div>
            <HexColorPicker color={shown} onChange={onChange} style={{ width: '100%' }} />
            <div className="mt-3 flex items-center gap-2">
              <span className={cn('text-xs', colors.textMuted)}>Hex</span>
              <HexColorInput
                color={shown}
                onChange={onChange}
                prefixed
                aria-label={`${label} as a hex code`}
                className={cn('w-0 flex-1 min-h-[36px] px-2 rounded-lg border bg-transparent font-mono text-sm uppercase', colors.panelBorder, colors.textMain)}
              />
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="w-full mt-3 min-h-[40px] rounded-lg text-sm font-medium"
              style={{ backgroundColor: shown, color: contrastTextColor(shown) }}
            >
              Done
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
