// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from 'react';
import { CircleAlert, CircleCheck, ExternalLink, Loader2 } from 'lucide-react';
import type { ThemeColors } from '../lib/theme';
import type { KeyCheckResult } from '../lib/key-check';
import { openExternal } from '../lib/open-external';
import { cn } from '../lib/utils';

type Colors = Pick<ThemeColors, 'accent' | 'textMain' | 'textMuted' | 'panelBorder'>;

/** The answer from a key test, in one line under the field. */
export function KeyCheckLine({ result, checking, colors }: { result: KeyCheckResult | null; checking: boolean; colors: Colors }) {
  if (checking) {
    return (
      <p className={cn('mt-2 flex items-center gap-1.5 text-[11px]', colors.textMuted)} role="status" aria-live="polite">
        <Loader2 size={12} className="animate-spin shrink-0" /> Testing…
      </p>
    );
  }
  if (!result) return null;
  const good = result.status === 'ok';
  return (
    <p
      className={cn('mt-2 flex items-start gap-1.5 text-[11px] leading-snug', good ? undefined : colors.textMain)}
      style={good ? { color: colors.accent } : undefined}
      role="status"
      aria-live="polite"
    >
      {good
        ? <CircleCheck size={13} className="mt-px shrink-0" />
        : <CircleAlert size={13} className="mt-px shrink-0" style={{ color: colors.accent }} />}
      <span>{result.detail}</span>
    </p>
  );
}

/** "Get a key", opened over the app on the phone and in a new tab on the laptop. */
export function GetKeyLink({ url, colors, label = 'Get a key' }: { url?: string; colors: Colors; label?: string }) {
  if (!url) return null;
  return (
    <button
      type="button"
      onClick={() => void openExternal(url)}
      className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-1 text-[11px] font-medium"
      style={{ color: colors.accent }}
    >
      {label} <ExternalLink size={11} />
    </button>
  );
}
