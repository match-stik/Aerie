// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// One tap to put the clipboard into a field: a link, a sign-in code. Saves the
// long-press, Paste dance on a phone. Where the browser won't hand the
// clipboard over (no permission, an old WebView), it says so in its title and
// the field still takes a paste by hand.
import React, { useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { cn } from '../lib/utils';

interface PasteButtonProps {
  onPaste: (text: string) => void;
  className?: string;
  label?: string;
}

export function PasteButton({ onPaste, className, label = 'Paste' }: PasteButtonProps) {
  const [refused, setRefused] = useState(false);
  const can = typeof navigator !== 'undefined' && !!navigator.clipboard?.readText;
  if (!can) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          const text = (await navigator.clipboard.readText()).trim();
          if (text) onPaste(text);
          setRefused(false);
        } catch {
          setRefused(true);
        }
      }}
      title={refused ? 'The clipboard is closed to this app. Long-press the field to paste.' : 'Paste from the clipboard'}
      className={cn('inline-flex items-center justify-center gap-1.5 min-h-[36px]', className)}
    >
      <ClipboardPaste size={14} aria-hidden />
      <span>{refused ? 'Paste by hand' : label}</span>
    </button>
  );
}
