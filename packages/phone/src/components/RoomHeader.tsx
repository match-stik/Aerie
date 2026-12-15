// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The top bar of a room: back arrow, an optional icon, the room's name, and whatever sits at the right. AppShell
// draws it, and so does every room that keeps its own body (Weather, Radar, Artifacts, Studio, the GIF Lab, the
// Treehouse), so there is one header in the house to change instead of seven that drift apart.
import React from 'react';
import { ChevronLeft } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';

interface RoomHeaderProps {
  title: React.ReactNode;
  onBack: () => void;
  colors: ThemeConfig['light'];
  icon?: LucideIcon;
  /** Drawn in the accent ink instead of muted, for a room whose icon is part of its name. */
  accentIcon?: boolean;
  /** Something under the title (a count, a status), small and muted. */
  subtitle?: React.ReactNode;
  /** Drawn between the back arrow and the title, for a room with faces at the top (the Treehouse). */
  lead?: React.ReactNode;
  right?: React.ReactNode;
  backLabel?: string;
  style?: React.CSSProperties;
}

export function RoomHeader({ title, onBack, colors, icon: Icon, accentIcon, subtitle, lead, right, backLabel = 'Back', style }: RoomHeaderProps) {
  return (
    <header
      className={cn('aerie-shell-header flex items-center gap-2 px-3 pb-3', colors.pageBg)}
      style={{ paddingTop: 'calc(var(--sat) + 0.75rem)', ...style }}
    >
      <button
        type="button"
        aria-label={backLabel}
        onClick={onBack}
        className={cn('rounded-full p-2 -ml-1 transition-colors hover:bg-black/10 dark:hover:bg-white/10', colors.textMuted)}
      >
        <ChevronLeft size={20} />
      </button>
      {lead}
      {Icon && <Icon size={18} className={accentIcon ? undefined : colors.textMuted} style={accentIcon ? { color: colors.accentInk } : undefined} />}
      <div className="min-w-0">
        <h1 className={cn('truncate text-base font-semibold', colors.textMain)}>{title}</h1>
        {subtitle != null && <p className={cn('text-xs', colors.textMuted)}>{subtitle}</p>}
      </div>
      <div className="ml-auto flex items-center gap-1">{right}</div>
    </header>
  );
}
