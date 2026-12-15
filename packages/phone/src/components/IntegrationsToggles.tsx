// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useState } from 'react';
import { Toggle } from './Toggle';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import { surface } from '../ui/surface';

export type ServiceKey = 'orchestrator' | 'voice' | 'discord' | 'telegram' | 'readActionsAloud' | 'assistedListening';
type Key = ServiceKey;

interface IntegrationsTogglesProps {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  /** The switches this card shows, in order. Each tab carries the switches for its own thing. */
  keys: Key[];
  /** The small heading over the card. */
  title?: string;
  /** A line about where something related lives, kept inside the card rather than loose below it. */
  note?: string;
}

// readActionsAloud is not a service, it is a preference about how the voice
// reads a message. Off, a stage direction becomes a delivery cue the voice
// performs and an aside is spoken; on, the directions are read out as words
// too. There is no position that drops an aside, which is why the label can be
// plain again.
const ROWS: Record<Key, { label: string; hint?: string }> = {
  orchestrator: { label: 'Bells on', hint: 'Scheduled wakes, check-ins, failsafe, triggers' },
  voice: { label: 'Voice on', hint: 'Spoken replies and voice recording' },
  discord: { label: 'Discord on', hint: 'The bot relay' },
  telegram: { label: 'Telegram on', hint: 'The bot relay. Needs its bot token saved below first' },
  assistedListening: { label: 'Assisted listening', hint: 'For chat models without audio, send recordings to Astra 6.3 on your Codex plan for listening notes. Off keeps the transcript. Native audio and calls are unchanged.' },
  readActionsAloud: { label: 'Read actions aloud', hint: 'Off, actions are performed and only the words are read' },
};

// Top-level start/stop flags for the long-running services. Each toggle
// hits a service-specific /toggle endpoint that actually starts or stops
// the running service AND persists the flag — flipping a toggle takes
// effect immediately rather than waiting for the next server restart.
// (Telegram needs a bot token in secrets to have been initialized at
// boot; if it wasn't, the toggle returns 400.)
const TOGGLE_ENDPOINT: Record<Key, string> = {
  orchestrator: '/api/orchestrator/toggle',
  voice: '/api/voice/toggle',
  discord: '/api/discord/toggle',
  telegram: '/api/telegram/toggle',
  assistedListening: '/api/voice/assisted-listening/toggle',
  readActionsAloud: '/api/voice/read-actions-aloud/toggle',
};

export function IntegrationsToggles({ themeConfig, themeMode, keys, title = 'Switches', note }: IntegrationsTogglesProps) {
  const colors = themeConfig[themeMode];
  const [audioAvailable, setAudioAvailable] = useState(false);
  const [savingAudio, setSavingAudio] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<Record<Key, boolean>>({
    orchestrator: true,
    voice: false,
    discord: false,
    telegram: false,
    readActionsAloud: false,
    assistedListening: false,
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch('/api/preferences');
        if (!res.ok) throw new Error('load failed');
        const p = await res.json();
        setAudioAvailable(typeof p.voice?.assisted_listening === 'boolean');
        setState({
          orchestrator: p.orchestrator?.enabled ?? true,
          voice: p.voice?.enabled ?? false,
          discord: p.discord?.enabled ?? false,
          telegram: p.telegram?.enabled ?? false,
          assistedListening: p.voice?.assisted_listening === true,
          readActionsAloud: p.voice?.read_actions_aloud ?? false,
        });
      } catch {
        setError('Failed to load integration toggles.');
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  async function patch(key: Key, value: boolean) {
    if (key === 'assistedListening') setSavingAudio(true);
    // Optimistic — service-specific endpoint actually starts/stops the
    // running service and persists the flag. Revert on failure.
    setState((s) => ({ ...s, [key]: value }));
    try {
      const res = await apiFetch(TOGGLE_ENDPOINT[key], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: value }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `save failed (${res.status})`);
      }
      if (key === 'assistedListening' && (await res.json()).enabled !== value) {
        throw new Error('Assisted listening was not saved.');
      }
      setError(null);
    } catch (err) {
      setState((s) => ({ ...s, [key]: !value }));
      setError(err instanceof Error ? err.message : 'Failed to save.');
    } finally {
      if (key === 'assistedListening') setSavingAudio(false);
    }
  }

  return (
    <div className={surface(colors, 'p-3 mb-3 backdrop-blur-md')}>
      <div className="text-[11px] font-bold uppercase tracking-[0.12em] mb-2" style={{ color: colors.accentInk }}>{title}</div>
      {keys.map((key) => (
        <div key={key} className="flex items-center justify-between py-1.5">
          <div className="min-w-0 flex-1 pr-3">
            <div className={cn('text-sm', colors.textMain)}>{ROWS[key].label}</div>
            {ROWS[key].hint && <div className={cn('text-[10px] mt-0.5', colors.textMuted)}>{key === 'assistedListening' && loaded && !audioAvailable
              ? 'Unavailable on this backend. Check the connection or restart after updating.'
              : ROWS[key].hint}</div>}
          </div>
          <Toggle ariaLabel={ROWS[key].label} disabled={key === 'assistedListening' && (!audioAvailable || savingAudio)} on={state[key]} onClick={() => patch(key, !state[key])} colors={colors} />
        </div>
      ))}
      <p className={cn('text-[10px] mt-2 italic', colors.textMuted)}>
        {loaded ? 'Changes take effect immediately.' : 'Loading…'}
      </p>
      {note && <p className={cn('text-[11px] mt-2 leading-relaxed', colors.textMuted)}>{note}</p>}
      {error && <p className="text-[10px] mt-1" style={{ color: colors.accentInk }}>{error}</p>}
    </div>
  );
}
