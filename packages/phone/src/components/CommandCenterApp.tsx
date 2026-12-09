// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useState } from 'react';
import { LayoutDashboard } from 'lucide-react';
import { AppShell } from './AppShell';
import { RoomTabs } from '../ui/RoomTabs';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { CcStats } from './cc/CcStats';
import { CcFinances } from './cc/CcFinances';
import { CcLists } from './cc/CcLists';
import { CcPets } from './cc/CcPets';
import { CcCalendar } from './cc/CcCalendar';
import { CcCare } from './cc/CcCare';
import { CcPlanner } from './cc/CcPlanner';
import { CcOverview } from './cc/CcOverview';

interface CommandCenterAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

type Tab = 'overview' | 'planner' | 'calendar' | 'lists' | 'care' | 'pets' | 'finances' | 'stats';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'planner', label: 'Planner' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'lists', label: 'Lists' },
  { id: 'care', label: 'Care' },
  { id: 'pets', label: 'Pets' },
  { id: 'finances', label: 'Finances' },
  { id: 'stats', label: 'Stats' },
];

// Command Center — household management, ported from the Svelte cc/* routes.
// Sub-pages live in components/cc/; more are added as they are ported.
export function CommandCenterApp({ onClose, themeConfig, themeMode }: CommandCenterAppProps) {
  const colors = themeConfig[themeMode];
  const [tab, setTab] = useState<Tab>('overview');

  return (
    <AppShell title="Command Center" icon={LayoutDashboard} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode}>
      <RoomTabs<Tab> tabs={TABS} value={tab} onChange={setTab} colors={colors} />

      {tab === 'overview' && <CcOverview themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'planner' && <CcPlanner themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'calendar' && <CcCalendar themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'lists' && <CcLists themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'care' && <CcCare themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'pets' && <CcPets themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'finances' && <CcFinances themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'stats' && <CcStats themeConfig={themeConfig} themeMode={themeMode} />}
    </AppShell>
  );
}
