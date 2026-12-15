// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from 'react';
import { Home, LayoutGrid, Lock, Settings } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAppName, type AppDef } from '../lib/apps';
import { AppLabel } from './AppLabel';
import { cn } from '../lib/utils';

interface DeskRailProps {
  /** Their dock apps, in their order (the same list the home dock draws). */
  apps: AppDef[];
  /** The screen on the stage, so its tile can say so. */
  current: string;
  onOpenApp: (app: AppDef) => void;
  onHome: () => void;
  onOpenDrawer: () => void;
  onLock: () => void;
  /** Settings, always there beside Apps and Lock. */
  onOpenSettings?: () => void;
  /** Unread on the Messages tile; only worth drawing while the conversation is tucked away. */
  messagesBadge?: number;
  /** Their dock switches from Home, so the rail wears what the dock wears. */
  cardBacks: boolean;
  iconCards: boolean;
  accentIcons: boolean;
  /** Bottom stands the rail on its side along the foot of every room. */
  /** Down the left, or a bar along the bottom or the top. */
  orient?: 'left' | 'bottom' | 'top';
}

// The dock, stood on its end for a wide screen (lib/desk.ts). On the phone the dock lives on the home screen and every room is a
// step away from it; here it stays down the left of every room, so going from
// Notes to the Treehouse is one click and not a trip home. It is built from
// the dock's own pieces (.aerie-dock, its buttons, tiles and labels), so them
// palette, their card switches and their accent icons all reach it untouched.
export function DeskRail({ apps, current, onOpenApp, onHome, onOpenDrawer, onLock, onOpenSettings, messagesBadge = 0, cardBacks, iconCards, accentIcons, orient = 'left' }: DeskRailProps) {
  const bottom = orient !== 'left';
  const nameOf = useAppName();

  const tile = (key: string, label: string, Icon: LucideIcon, on: boolean, onClick: () => void, badge?: React.ReactNode) => (
    <button
      key={key}
      onClick={onClick}
      // A long name (Screening Room) takes two lines and shrinks a little to
      // fit, as on the phone; the row lines up at the top so its icon stays
      // level with the others.
      className={cn("aerie-dock-button relative flex flex-col items-center gap-1", bottom ? "w-[4.25rem] min-w-[3rem] shrink" : "w-14 shrink-0")}
      data-current={on ? '' : undefined}
      aria-current={on ? 'page' : undefined}
      title={label}
    >
      <div className="aerie-dock-tile flex h-10 w-10 items-center justify-center rounded-xl" data-current={on ? '' : undefined}>
        <Icon className="h-5 w-5" />
      </div>
      {badge}
      {/* Never under 10px, the floor all small print keeps (index.css); a long name
          spills a little either side of its tile rather than shrinking to 6px. */}
      {/* Along the top the tiles sit side by side, so the wide letter spacing
          that reads well down the side ran neighbors into each other once the
          names stopped shrinking. */}
      <AppLabel basePx={10} minPx={bottom ? 8 : 10} className={cn('aerie-dock-label uppercase leading-[1.1] opacity-80', bottom ? 'tracking-[0.02em]' : 'tracking-[0.12em]')}>{label}</AppLabel>
    </button>
  );

  return (
    <nav
      aria-label="Dock"
      className="aerie-desk-rail"
      data-orient={bottom ? orient : undefined}
      data-dock-floating={cardBacks ? undefined : ''}
      data-dock-icon-cards={iconCards ? '' : undefined}
      data-dock-accent-icons={accentIcons ? '' : undefined}
    >
      <div className={bottom ? "aerie-dock flex h-full max-w-full flex-row items-start justify-center gap-1.5 overflow-x-auto scrollbar-hide rounded-[var(--shape-surface)] px-4" : "aerie-dock flex h-full flex-col items-center gap-3 overflow-y-auto scrollbar-hide rounded-[var(--shape-surface)] py-4"}>
        {tile('home', 'Home', Home, current === 'home', onHome)}
        {apps.filter((app) => !(onOpenSettings && app.id === 'settings')).map((app) => tile(
          `dock-${app.id}`,
          nameOf(app),
          app.icon,
          !!app.screen && app.screen === current,
          () => onOpenApp(app),
          app.id === 'messages' && messagesBadge > 0 ? (
            <span
              className="absolute -top-1 right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 px-1 text-[10px] font-bold"
              style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: 'var(--aerie-surface-strong)' }}
            >
              {messagesBadge}
            </span>
          ) : undefined,
        ))}
        <span className={bottom ? "min-w-2" : "min-h-2 flex-1"} aria-hidden="true" />
        {tile('apps', 'Apps', LayoutGrid, current === 'appdrawer', onOpenDrawer)}
        {onOpenSettings && tile('settings', 'Settings', Settings, current === 'settings', onOpenSettings)}
        {tile('lock', 'Lock', Lock, false, onLock)}
      </div>
    </nav>
  );
}
