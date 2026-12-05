// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useState } from 'react';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import { HouseSelect } from './HouseSelect';
import { ComboInput } from './ComboInput';
import type { PickOption } from './PickerSheet';

// Who writes the memory blocks, and which account each one spends, said in the label. The two plan roads come first
//: most houses have a Claude or ChatGPT plan and no key, and a plan road
// uses that house's own sign-in through the real program, never one the house holds. The rest ride the BYOK router
// and need their own key in Providers.
const PROVIDERS = [
  { id: 'sdk', label: 'Claude — on your Claude plan (Claude Code sign-in)', model: 'claude-haiku-5-5' },
  { id: 'codex', label: 'Codex — on your ChatGPT plan (codex login)', model: 'gpt-6.1-terra' },
  { id: 'anthropic', label: 'Anthropic — API key, metered', model: 'claude-haiku-5-5' },
  { id: 'groq', label: 'Groq — API key, metered', model: 'llama-3.3-70b-versatile' },
  { id: 'openai', label: 'OpenAI — API key, metered', model: 'gpt-4.1-mini' },
  { id: 'openrouter', label: 'OpenRouter — API key, metered', model: 'anthropic/claude-haiku-4.5' },
  { id: 'ollama', label: 'Ollama Cloud — API key, metered', model: 'deepseek-v4-pro' },
];

// Which of the house's model lists (GET /api/models) each provider here can
// run. Groq has no list in the house yet, so its model is still typed.
const MODEL_LISTS: Record<string, string[]> = {
  sdk: ['claude-cli', 'anthropic'],
  codex: ['codex-cli'],
  anthropic: ['claude-cli', 'anthropic'],
  openai: ['openai'],
  openrouter: ['openrouter'],
  ollama: ['ollama'],
};

function placeholderModel(provider: string): string {
  return PROVIDERS.find((p) => p.id === provider)?.model || 'model id';
}

const EFFORT_LEVELS = [
  { id: 'adaptive', label: 'Model Default' },
  { id: 'low', label: 'Light' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'xhigh', label: 'Extra High' },
  { id: 'max', label: 'Max' },
  { id: 'ultra', label: 'Ultra' },
];

const THINKING_MODES = [
  { id: 'disabled', label: 'Disabled' },
  { id: 'adaptive', label: 'Adaptive' },
  { id: 'enabled', label: 'Always' },
];

interface ArchivistSettingsProps {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

/**
 * Archivist configuration, deliberately placed with the memory blocks rather
 * than in the agent settings: the status banner that reports the Archivist
 * broken lives here, so the controls that fix it should be under it and not
 * three taps away in a models tab.
 */
export function ArchivistSettings({ themeConfig, themeMode }: ArchivistSettingsProps) {
  const colors = themeConfig[themeMode];
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Empty until the house has one chosen: a fresh house ships with no
  // Archivist model, so nothing is picked for anybody.
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState('adaptive');
  const [thinking, setThinking] = useState('disabled');
  const [models, setModels] = useState<Array<{ id: string; name?: string; provider?: string }>>([]);

  useEffect(() => {
    if (!open || models.length > 0) return;
    apiFetch('/api/models')
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => { if (Array.isArray(list)) setModels(list); })
      .catch(() => { /* the field still takes a typed model */ });
  }, [open, models.length]);

  const lists = MODEL_LISTS[provider] ?? [];
  const seen = new Set<string>();
  const modelOptions: PickOption[] = models
    .filter((m) => lists.includes(m.provider ?? '') && !seen.has(m.id) && !!seen.add(m.id))
    .map((m) => ({ value: m.id, label: m.name || m.id, hint: m.name && m.name !== m.id ? m.id : undefined }));

  useEffect(() => {
    if (!open || loaded) return;
    (async () => {
      try {
        const res = await apiFetch('/api/preferences');
        if (!res.ok) return;
        const p = await res.json();
        if (!p || typeof p !== 'object' || !p.agent) return;
        setProvider(p.agent.archivist_provider || '');
        setModel(p.agent.archivist_model || '');
        setEffort(p.agent.archivist_effort || 'adaptive');
        setThinking(p.agent.archivist_thinking || 'disabled');
        setLoaded(true);
      } catch {
        // Leave the defaults visible rather than blanking the panel.
      }
    })();
  }, [open, loaded]);

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiFetch('/api/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent: {
            archivist_provider: provider,
            archivist_model: model,
            archivist_effort: effort,
            archivist_thinking: thinking,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      setMessage(res.ok ? (data.message || 'Saved.') : (data.error || 'Failed to save'));
    } catch {
      setMessage('Failed to save');
    } finally {
      setSaving(false);
    }
  }

  const label = cn('text-[11px] mb-1', colors.textMuted);
  const input = cn('w-full rounded-lg border px-2.5 py-2 text-sm bg-transparent', colors.panelBorder, colors.textMain);
  const title = cn('text-[11px] font-bold uppercase tracking-[0.12em] mb-2', colors.textMuted);

  function chips(options: { id: string; label: string }[], value: string, onChange: (v: string) => void) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.id}
            onClick={() => onChange(o.id)}
            className={cn('rounded-[var(--shape-chip)] border px-2.5 py-1.5 text-xs', colors.panelBorder)}
            style={value === o.id ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : { color: 'var(--aerie-text)' }}
          >
            {o.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className={cn('mb-4 rounded-xl border', colors.panelBorder, colors.panelBg)}>
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium"
      >
        <span>Archivist settings</span>
        <span className="opacity-60">{open ? 'Hide' : 'Show'}</span>
      </button>

      {open && (
        <div className="px-3 pb-3">
          <p className={cn('text-[10px] mb-3', colors.textMuted)}>
            The Archivist reads new conversation and writes these blocks, on any model you
            have access to; it waits until you pick one. Every option here is a metered API
            key you supply in the Providers tab.
            Higher effort keeps more of your companion's voice in what gets written, and
            costs more per sweep.
          </p>
          <div className="flex flex-col gap-2.5">
            <label className="flex flex-col gap-1">
              <span className={label}>Provider</span>
              <HouseSelect className={input} value={provider} onChange={(e) => setProvider(e.target.value)}>
                {!provider && <option value="">Pick a provider you have access to</option>}
                {!PROVIDERS.some((p) => p.id === provider) && provider && (
                  <option value={provider}>{provider}</option>
                )}
                {PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </HouseSelect>
            </label>
            <label className="flex flex-col gap-1">
              <span className={label}>Model</span>
              <ComboInput
                className={input}
                value={model}
                onChange={setModel}
                options={modelOptions}
                label="Model"
                placeholder={placeholderModel(provider)}
              />
            </label>
          </div>
          <div className={cn(title, 'mt-3')}>Effort</div>
          {chips(EFFORT_LEVELS, effort, setEffort)}
          <div className={cn(title, 'mt-3')}>Thinking</div>
          {chips(THINKING_MODES, thinking, setThinking)}

          {message && <p className="text-xs mt-3" style={{ color: colors.accentInk }}>{message}</p>}

          <button
            onClick={save}
            disabled={saving || !provider || !model.trim()}
            className="w-full rounded-xl py-2 text-sm font-semibold aerie-on-accent disabled:opacity-50 mt-3"
            style={{ background: colors.accent }}
          >
            {saving ? 'Saving…' : 'Save Archivist Settings'}
          </button>
        </div>
      )}
    </div>
  );
}
