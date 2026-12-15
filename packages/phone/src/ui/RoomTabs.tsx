// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The card of tabs at the top of a room (Status, Agent, Memory, Command Center and the rest). Each of those rooms
// used to carry its own copy of this row and the copies drifted, so they all draw it from here now, and the tabs
// themselves are the house's one tab look, SegmentedControl: no accent outline on the picked one. The row keeps
// aerie-tabscroll, which index.css tightens and wraps onto a second centered line instead of sliding sideways.
import { cn } from '../lib/utils';
import type { ThemeConfig } from '../lib/theme';
import { SegmentedControl } from './SegmentedControl';

type ThemeMode = 'light' | 'dark';

interface RoomTabsProps<T extends string> {
  tabs: ReadonlyArray<{ id: T; label: string; ink?: string; badge?: number | string }>;
  value: T;
  onChange: (value: T) => void;
  colors: ThemeConfig[ThemeMode];
  /** Extra classes for the row (e.g. 'flex-1 justify-center' when something sits beside it). */
  rowClassName?: string;
  /** Leave off the card around the row, for a room that already sits it inside one. */
  bare?: boolean;
}

export function RoomTabs<T extends string>({ tabs, value, onChange, colors, rowClassName, bare }: RoomTabsProps<T>) {
  const row = (
    <SegmentedControl<T>
      className={cn('aerie-tabscroll p-3 justify-center', rowClassName)}
      colors={colors}
      value={value}
      onChange={onChange}
      options={tabs.map((t) => ({ value: t.id, label: t.label, ink: t.ink, badge: t.badge }))}
    />
  );
  if (bare) return row;
  return (
    <div className={cn('overflow-hidden rounded-[var(--shape-control)] border backdrop-blur-md mb-4 flex justify-center', colors.panelBg, colors.panelBorder)}>
      {row}
    </div>
  );
}
