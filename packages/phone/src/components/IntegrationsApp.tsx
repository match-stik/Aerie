// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useState } from 'react';
import { Plug } from 'lucide-react';
import { AppShell } from './AppShell';
import { ProvidersApp } from './ProvidersApp';
import { DiscordApp } from './DiscordApp';
import { McpApp } from './McpApp';
import { SecretsManager } from './SecretsManager';
import { IntegrationsToggles } from './IntegrationsToggles';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';

interface IntegrationsAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

type Tab = 'models' | 'voice' | 'discord' | 'telegram' | 'mcp' | 'keys';
const TABS: { id: Tab; label: string }[] = [
  { id: 'models', label: 'Models' },
  { id: 'voice', label: 'Voice' },
  { id: 'discord', label: 'Discord' },
  { id: 'telegram', label: 'Telegram' },
  { id: 'mcp', label: 'MCP' },
  { id: 'keys', label: 'Extras' },
];

// The keys a tab of its own carries; Extras holds everything else. The
// model keys and the Discord bot token are not listed: Models and Discord have
// always kept those in their own rooms, and the keys card hides them.
const VOICE_KEYS = ['elevenlabs_api_key', 'groq_api_key'];
const TELEGRAM_KEYS = ['telegram_bot_token'];

// External-service plumbing, one tab per thing it plugs in: the switch that
// turns it on and the keys it needs sit together on its tab.
// The bells' on switch lives in the Orchestrator, with the bells.
export function IntegrationsApp({ onClose, themeConfig, themeMode }: IntegrationsAppProps) {
  const colors = themeConfig[themeMode];
  const [tab, setTab] = useState<Tab>('models');

  return (
    // aerie-settings: the small notes read a little larger on the laptop, as in Settings.
    <AppShell title="Integrations" icon={Plug} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} bodyClassName="aerie-settings">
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

      {tab === 'models' && <ProvidersApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'voice' && (
        <>
          <IntegrationsToggles themeConfig={themeConfig} themeMode={themeMode} keys={['voice', 'readActionsAloud']} title="Voice" />
          <SecretsManager themeConfig={themeConfig} themeMode={themeMode} only={VOICE_KEYS} heading="Voice keys" showOrphans />
          <p className={cn('text-[11px] mt-3 px-1 leading-relaxed', colors.textMuted)}>
            Each companion's own voice is chosen on their card in Companions.
          </p>
        </>
      )}
      {tab === 'discord' && <DiscordApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'telegram' && (
        <>
          <IntegrationsToggles themeConfig={themeConfig} themeMode={themeMode} keys={['telegram']} title="Telegram" />
          <SecretsManager themeConfig={themeConfig} themeMode={themeMode} only={TELEGRAM_KEYS} heading="Telegram key" />
        </>
      )}
      {tab === 'mcp' && <McpApp embedded onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} />}
      {tab === 'keys' && (
        <SecretsManager
          themeConfig={themeConfig}
          themeMode={themeMode}
          // The keys that live on their own tabs stay there, and this page no
          // longer lists where they are.
          exclude={[...VOICE_KEYS, ...TELEGRAM_KEYS, 'discord_bot_token']}
          showOrphans={false}
        />
      )}
    </AppShell>
  );
}
