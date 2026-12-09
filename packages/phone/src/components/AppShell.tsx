// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from 'react';
import { motion, useIsPresent } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { RoomHeader } from './RoomHeader';

interface AppShellProps {
  title: string;
  icon?: LucideIcon;
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  headerRight?: React.ReactNode;
  bodyClassName?: string;
  children: React.ReactNode;
  /**
   * When true, render only the body content (no outer chrome, header, or
   * scroll container). Used by grouped wrapper apps (Status, Integrations,
   * Agent) that supply their own AppShell + tab strip and embed several
   * standalone apps inside.
   */
  embedded?: boolean;
}

// Shared chrome for feature-apps: a back-button header and a scrollable body.
export function AppShell({ title, icon: Icon, onClose, themeConfig, themeMode, headerRight, bodyClassName, children, embedded }: AppShellProps) {
  const colors = themeConfig[themeMode];
  // False for the whole of the exit animation, while this is still mounted.
  const present = useIsPresent();

  if (embedded) {
    return <>{children}</>;
  }

  return (
    // No opaque surface here — the wallpaper (App.tsx z-0) shows through
    // app bodies by design; only the drawer paints its own background.
    <motion.div
      className={cn('aerie-room absolute inset-0 z-40 flex flex-col', colors.textMain)}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.03, transition: { duration: 0.25 } }}
      // Still mounted at z-40 through the fade, over a Messages app at z-10
      // that is already painted and tappable. Leaving means leaving.
      style={{ pointerEvents: present ? undefined : 'none' }}
    >
      <RoomHeader title={title} icon={Icon} onBack={onClose} colors={colors} right={headerRight} />
      <div className={cn('aerie-app-body min-h-0 flex-1 overflow-y-auto scrollbar-hide px-4 py-4', bodyClassName)}>{children}</div>
    </motion.div>
  );
}
