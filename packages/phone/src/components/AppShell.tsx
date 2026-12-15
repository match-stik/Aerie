// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { RoomHeader } from './RoomHeader';
import { RoomFrame } from './RoomFrame';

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

  if (embedded) {
    return <>{children}</>;
  }

  return (
    <RoomFrame colors={colors}>
      <RoomHeader title={title} icon={Icon} onBack={onClose} colors={colors} right={headerRight} />
      <div className={cn('aerie-app-body min-h-0 flex-1 overflow-y-auto scrollbar-hide px-4 py-4', bodyClassName)}>{children}</div>
    </RoomFrame>
  );
}
