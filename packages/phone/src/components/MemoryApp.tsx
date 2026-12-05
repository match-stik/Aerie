// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useState } from 'react';
import { Brain } from 'lucide-react';
import { AppShell } from './AppShell';
import { CortexApp } from './CortexApp';
import { MemoryBlocksApp } from './MemoryBlocksApp';
import { SelfKnowledgeApp } from './SelfKnowledgeApp';
import { CompactionsApp } from './CompactionsApp';
import { MemoryImportTab } from './MemoryImportTab';
import { ConstellationMap } from './ConstellationMap';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';

interface MemoryAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

type Tab = 'cortex' | 'map' | 'blocks' | 'selfknowledge' | 'compactions' | 'import';
const TABS: { id: Tab; label: string }[] = [
  { id: 'cortex', label: 'Cortex' },
  { id: 'map', label: 'Map' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'selfknowledge', label: 'Self-Knowledge' },
  { id: 'compactions', label: 'Compactions' },
  { id: 'import', label: 'Import' },
];

// One roof over everything the house remembers: Cortex (the searchable
// archive, its own tabs intact), the live core-memory Blocks, and the
// Self-Knowledge drawers, the Compactions record, and Import (old chats and a
// Letta companion's memory), and the Map: all of it as one constellation
//. Each keeps its full flow — this shell only holds
// the doors. Journal deliberately stays its own app.
export function MemoryApp({ onClose, themeConfig, themeMode }: MemoryAppProps) {
  const colors = themeConfig[themeMode];
  const [tab, setTab] = useState<Tab>('cortex');

  return (
    <AppShell title="Memory" icon={Brain} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} bodyClassName={tab === 'map' ? 'aerie-wide-room' : undefined}>
      <div className={cn("overflow-hidden rounded-[var(--shape-control)] border backdrop-blur-md mb-4 flex justify-center", colors.panelBg, colors.panelBorder)}>
        <div className="aerie-tabscroll flex gap-1.5 overflow-x-auto scrollbar-hide p-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn('shrink-0 rounded-[var(--shape-chip)] px-3 py-1.5 text-xs font-medium transition-colors border', colors.panelBorder,)}
              style={tab === t.id ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: colors.accent } : undefined}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'cortex' && <CortexApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'map' && <ConstellationMap themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'blocks' && <MemoryBlocksApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'selfknowledge' && <SelfKnowledgeApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'compactions' && <CompactionsApp themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'import' && <MemoryImportTab themeConfig={themeConfig} themeMode={themeMode} />}
    </AppShell>
  );
}
