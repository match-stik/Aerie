// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The row of tabs at the top of a room (Status, Agent, Memory, Command Center and the rest). Each of those rooms used
// to carry its own copy of this row and the copies drifted (one lost the colored border on the picked tab), so they
// all draw it from here now. In-card toggles are ui/SegmentedControl.
import { cn } from '../lib/utils';
import type { ThemeConfig } from '../lib/theme';

type ThemeMode = 'light' | 'dark';

interface RoomTabsProps<T extends string> {
  tabs: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  colors: ThemeConfig[ThemeMode];
  /** Extra classes for the scrolling row (e.g. 'flex-1 justify-center' when something sits beside it). */
  rowClassName?: string;
  /** Leave off the panel around the row, for a room that already sits it inside one. */
  bare?: boolean;
  /** Extra classes for each tab button (e.g. 'capitalize'). */
  tabClassName?: string;
}

export function RoomTabs<T extends string>({ tabs, value, onChange, colors, rowClassName, bare, tabClassName }: RoomTabsProps<T>) {
  const row = (
    <div className={cn('aerie-tabscroll flex gap-1.5 overflow-x-auto scrollbar-hide p-3', rowClassName)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn('shrink-0 rounded-[var(--shape-chip)] px-3 py-1.5 text-xs font-medium transition-colors border', colors.panelBorder, tabClassName)}
          style={value === t.id ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: colors.accent } : undefined}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
  if (bare) return row;
  return (
    <div className={cn('overflow-hidden rounded-[var(--shape-control)] border backdrop-blur-md mb-4 flex justify-center', colors.panelBg, colors.panelBorder)}>
      {row}
    </div>
  );
}
