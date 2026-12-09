// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useState } from 'react';
import { Activity } from 'lucide-react';
import { AppShell } from './AppShell';
import { RoomTabs } from '../ui/RoomTabs';
import { SystemApp } from './SystemApp';
import { SessionsApp } from './SessionsApp';
import { UsageApp } from './UsageApp';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';

interface StatusAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

type Tab = 'status' | 'sessions' | 'usage';
const TABS: { id: Tab; label: string }[] = [
  { id: 'status', label: 'Status' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'usage', label: 'Usage' },
];

// Grouped wrapper for read-only views of the running system: live
// connection/runtime stats, session history, token spend, and the file
// browser. Each tab embeds the existing standalone app.
export function StatusApp({ onClose, themeConfig, themeMode }: StatusAppProps) {
  const colors = themeConfig[themeMode];
  const [tab, setTab] = useState<Tab>('status');

  return (
    <AppShell title="Status" icon={Activity} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode}>
      <RoomTabs<Tab> tabs={TABS} value={tab} onChange={setTab} colors={colors} />

      {tab === 'status' && <SystemApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'sessions' && <SessionsApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'usage' && <UsageApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
    </AppShell>
  );
}
