// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useState } from 'react';
import { Plug, ClipboardPaste, Trash2, Loader2 } from 'lucide-react';
import { AppShell } from './AppShell';
import { ThemeConfig } from '../lib/theme';
import { cn, withAlpha } from '../lib/utils';
import { SecretInput } from './SecretInput';
import { apiFetch } from '../aerie';
import { canReadClipboard, checkKey, readClipboard, type KeyCheckResult } from '../lib/key-check';
import { GetKeyLink, KeyCheckLine } from './KeyCheckLine';
import { surface } from '../ui/surface';
import { RoomNote } from '../ui/RoomNote';

interface ProvidersAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  embedded?: boolean;
}

const MASK = '••••••••';

// API-key providers behind the runtime router — alphabetized.
//
// OpenAI is deliberately absent: this house reaches it through Codex, which
// signs in through its own program and stores no key here. The field only ever offered
// a second, unused way in. The backend still honours a providers.openai key if
// one is ever set by hand — this just stops the UI asking for one.
/** Every key button on this tab, the same shape as the other Integrations tabs'. */
const KEY_BUTTON = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--shape-control)] border px-3 text-xs font-semibold disabled:opacity-50';

const API_PROVIDERS: { key: string; name: string; tag: 'free' | 'paid'; placeholder: string; hint: string; url: string }[] = [
  { key: 'anthropic', name: 'Anthropic', tag: 'paid', placeholder: 'sk-ant-…', hint: 'Optional. With Claude Code signed in, it adds what this key can see to the Claude picker; with no sign-in, Claude runs on this key, billed to it', url: 'https://console.anthropic.com/settings/keys' },
  { key: 'groq', name: 'Groq', tag: 'free', placeholder: 'gsk_…', hint: 'Also used to turn your voice notes into text', url: 'https://console.groq.com/keys' },
  { key: 'huggingface', name: 'HuggingFace', tag: 'free', placeholder: 'hf_…', hint: 'A read token is enough', url: 'https://huggingface.co/settings/tokens' },
  { key: 'openrouter', name: 'OpenRouter', tag: 'paid', placeholder: 'sk-or-…', hint: 'One key for many models', url: 'https://openrouter.ai/keys' },
  { key: 'xai', name: 'xAI', tag: 'paid', placeholder: 'xai-…', hint: 'For Grok models', url: 'https://console.x.ai/' },
];


/** How many of the last messages go with each one, on a model that keeps nothing itself. The house takes any number from 10 to 1000. */
const CHAT_SENT_ALONG = ['20', '50', '100', '200', '400'];

const OLLAMA_PRESETS = [
  { label: 'On this computer', url: 'http://localhost:11434' },
  { label: 'Ollama Cloud', url: 'https://ollama.com' },
];

export function ProvidersApp({ onClose, themeConfig, themeMode, embedded }: ProvidersAppProps) {
  const colors = themeConfig[themeMode];
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [ollamaUrl, setOllamaUrl] = useState('');
  const [ollamaKey, setOllamaKey] = useState('');
  // A saved Ollama key shows as a mask; tapping in clears it so a new one can go straight in.
  const [ollamaSaved, setOllamaSaved] = useState(false);
  const [keys, setKeys] = useState<Record<string, string>>({});
  /** Which providers already have a key on the house (the field shows a mask for those). */
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});

  // Key tests run on the house against each provider's own address. Saved keys
  // are tested as stored; a typed one is tested as typed, before saving.
  const [checks, setChecks] = useState<Record<string, KeyCheckResult | undefined>>({});
  const [checking, setChecking] = useState<string | null>(null);
  // Remove asks once and then deletes for real.
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const pasteWorks = canReadClipboard();

  const [codexSignedIn, setCodexSignedIn] = useState<boolean | null>(null);
  // Claude's road.
  const [claudeRoad, setClaudeRoad] = useState<{ signedIn: boolean; hasKey: boolean; choice: 'auto' | 'cli' | 'key'; road: 'cli' | 'key' } | null>(null);
  useEffect(() => {
    apiFetch('/api/models/claude-road').then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && typeof d.road === 'string') setClaudeRoad(d); }).catch(() => {});
  }, [savedKeys.anthropic]);
  const pickClaudeRoad = (road: 'cli' | 'key') => {
    apiFetch('/api/models/claude-road', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ road }) })
      .then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && typeof d.road === 'string') setClaudeRoad(d); }).catch(() => {});
  };

  const [sentAlong, setSentAlong] = useState<string | null>(null);
  const [sentAlongTrouble, setSentAlongTrouble] = useState(false);
  useEffect(() => {
    apiFetch('/api/settings').then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setSentAlong(d.config?.['agent.history_messages'] || '50'); }).catch(() => {});
  }, []);
  const pickSentAlong = async (many: string) => {
    const before = sentAlong;
    setSentAlong(many);
    const res = await apiFetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'agent.history_messages', value: many }) }).catch(() => null);
    setSentAlongTrouble(!res?.ok);
    if (!res?.ok) setSentAlong(before);
  };

  async function loadProviders() {
    try {
      const res = await apiFetch('/api/preferences');
      if (!res.ok) throw new Error('Failed to load');
      const prefs = await res.json();
      const p = prefs.providers || {};
      setOllamaUrl(p.ollama?.base_url || '');
      setOllamaKey(p.ollama?.api_key ? MASK : '');
      setOllamaSaved(!!p.ollama?.api_key);
      const k: Record<string, string> = {};
      const saved: Record<string, boolean> = {};
      for (const prov of API_PROVIDERS) {
        saved[prov.key] = !!p[prov.key]?.api_key;
        k[prov.key] = saved[prov.key] ? MASK : '';
      }
      setKeys(k);
      setSavedKeys(saved);
    } catch {
      setError('Failed to load provider settings');
    } finally {
      setLoading(false);
    }
  }

  // Whether the codex program on this computer is signed in. The house only
  // looks; the sign-in is the program's own (side-door fix 3, Nov 29 2026).
  async function loadCodex() {
    try {
      const res = await apiFetch('/api/models/status');
      if (res.ok) {
        const data = await res.json();
        setCodexSignedIn(data?.codex?.configured === true);
      }
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    loadProviders();
    loadCodex();
  }, []);

  async function saveProviders() {
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const providerUpdates: Record<string, unknown> = {};
      if (ollamaUrl) {
        const ollama: Record<string, string> = { base_url: ollamaUrl };
        if (ollamaKey && !ollamaKey.startsWith('•')) ollama.api_key = ollamaKey;
        providerUpdates.ollama = ollama;
      }
      for (const prov of API_PROVIDERS) {
        const v = keys[prov.key];
        if (v && !v.startsWith('•')) providerUpdates[prov.key] = { api_key: v };
      }
      const res = await apiFetch('/api/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providers: providerUpdates }),
      });
      const data = await res.json();
      // The house says what is live now and what waits for a restart; say what it said.
      if (res.ok) {
        setMessage(typeof data.message === 'string' && data.message ? data.message : 'Saved.');
        // What was just sent is now the saved key; show it as such.
        const sent = Object.keys(providerUpdates).filter((p) => p !== 'ollama');
        if (sent.length) {
          setSavedKeys((s) => ({ ...s, ...Object.fromEntries(sent.map((p) => [p, true])) }));
          setKeys((k) => ({ ...k, ...Object.fromEntries(sent.map((p) => [p, MASK])) }));
        }
      } else {
        setError(data.error || 'Failed to save');
      }
    } catch {
      setError('Failed to save provider settings');
    } finally {
      setSaving(false);
    }
  }

  async function removeKey(provider: string) {
    setRemoving(provider);
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch(`/api/preferences/providers/${encodeURIComponent(provider)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not remove that key');
      if (provider === 'ollama') {
        setOllamaSaved(false);
        setOllamaKey('');
      } else {
        setSavedKeys((k) => ({ ...k, [provider]: false }));
        setKeys((k) => ({ ...k, [provider]: '' }));
      }
      setChecks((c) => ({ ...c, [provider]: undefined }));
      setMessage(data?.stillSet ? 'Removed here, but the server still has one set in its environment.' : 'Key removed.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove that key');
    } finally {
      setRemoving(null);
      setConfirmRemove(null);
    }
  }

  function removeButton(provider: string, saved: boolean) {
    if (!saved) return null;
    if (confirmRemove !== provider) {
      return (
        <button type="button" onClick={() => setConfirmRemove(provider)} className={cn(KEY_BUTTON, colors.panelBorder, colors.textMain)}>
          <Trash2 size={12} /> Remove
        </button>
      );
    }
    return (
      <>
        <button
          type="button"
          onClick={() => void removeKey(provider)}
          disabled={removing === provider}
          className={KEY_BUTTON}
          style={{ color: colors.accent, borderColor: colors.accent }}
        >
          {removing === provider ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Remove key
        </button>
        <button type="button" onClick={() => setConfirmRemove(null)} className={cn(KEY_BUTTON, colors.panelBorder, colors.textMain)}>
          Keep it
        </button>
      </>
    );
  }

  async function testProviderKey(provider: string) {
    const typed = keys[provider];
    const draft = typed && !typed.startsWith('•') ? typed : undefined;
    setChecking(provider);
    try {
      const result = await checkKey(`${provider}_api_key`, draft);
      setChecks((c) => ({ ...c, [provider]: result }));
    } finally {
      setChecking((c) => (c === provider ? null : c));
    }
  }

  async function pasteProviderKey(provider: string) {
    const text = await readClipboard();
    if (text) {
      setKeys((k) => ({ ...k, [provider]: text.trim() }));
      setChecks((c) => ({ ...c, [provider]: undefined }));
    }
  }

  // Ollama keeps its own key state, so it gets its own pair of the same two.
  async function testOllamaKey() {
    const draft = ollamaKey && ollamaKey !== MASK && !ollamaKey.startsWith('•') ? ollamaKey : undefined;
    setChecking('ollama');
    try {
      const result = await checkKey('ollama_api_key', draft);
      setChecks((c) => ({ ...c, ollama: result }));
    } finally {
      setChecking((c) => (c === 'ollama' ? null : c));
    }
  }

  async function pasteOllamaKey() {
    const text = await readClipboard();
    if (text) {
      setOllamaKey(text.trim());
      setChecks((c) => ({ ...c, ollama: undefined }));
    }
  }

  const card = surface(colors, 'p-3 mb-3');
  const fieldLabel = cn('text-[11px] mb-1', colors.textMuted);
  const input = cn('w-full rounded-[var(--shape-control)] border px-2.5 py-2 text-xs bg-transparent', colors.panelBorder, colors.textMain);

  function tag(t: 'free' | 'paid') {
    return (
      <span
        className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
        style={{
          background: withAlpha(colors.accent, 0.13),
          color: colors.accentInk,
          opacity: t === 'free' ? 1 : 0.8,
        }}
      >
        {t === 'free' ? 'free tier' : 'credits'}
      </span>
    );
  }


  return (
    <AppShell embedded={embedded} title="Providers" icon={Plug} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode}>
      {loading ? (
        <RoomNote colors={colors}>Loading providers…</RoomNote>
      ) : (
        <>
          {/* Codex: the program's own sign-in, never one the house holds */}
          <div className={surface(colors, 'p-3 backdrop-blur-md mb-3')}>
            <div className="flex items-center justify-between mb-2">
              <span className={cn('text-sm font-semibold', colors.textMain)}>Codex (ChatGPT)</span>
              <span
                className="rounded-[var(--shape-control)] px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  background: `${colors.accent}${codexSignedIn ? '26' : '00'}`,
                  color: codexSignedIn ? colors.accentInk : colors.textMuted,
                  opacity: codexSignedIn ? 1 : 0.5,
                }}
              >
                {codexSignedIn === null ? 'Checking' : codexSignedIn ? 'Signed in' : 'Not signed in'}
              </span>
            </div>
            <p className={cn('text-[11px] leading-relaxed', colors.textMuted)}>
              Codex signs in through its own program, with your own ChatGPT account. To sign in or out, run codex login or
              codex logout on the computer the house runs on. The house never holds that sign-in; the Codex lane is the
              codex program itself.
            </p>
          </div>

          {/* Claude: which road it runs on */}
          {claudeRoad && (
            <div className={surface(colors, 'p-3 backdrop-blur-md mb-3')}>
              <div className="flex items-center justify-between mb-2">
                <span className={cn('text-sm font-semibold', colors.textMain)}>Claude</span>
                <span className="rounded-[var(--shape-control)] px-2 py-0.5 text-[10px] font-semibold" style={{ background: `${colors.accent}26`, color: colors.accentInk }}>
                  {claudeRoad.road === 'key' ? 'On your Anthropic key' : claudeRoad.signedIn ? 'On Claude Code' : 'Not set up'}
                </span>
              </div>
              {claudeRoad.signedIn && claudeRoad.hasKey ? (
                <>
                  <p className={cn('text-[11px] leading-relaxed mb-2', colors.textMuted)}>
                    You have both, so pick where Claude runs. Claude Code uses its own sign-in and your plan; your Anthropic key bills the key. The model list stays the same either way.
                  </p>
                  <div className="flex gap-2">
                    {(['cli', 'key'] as const).map((r) => (
                      <button key={r} onClick={() => pickClaudeRoad(r)} aria-pressed={claudeRoad.road === r}
                        className={cn('flex-1 rounded-[var(--shape-control)] border px-3 py-2 text-xs', claudeRoad.road === r ? 'border-transparent' : cn(colors.panelBorder, colors.textMuted))}
                        style={claudeRoad.road === r ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}>
                        {r === 'cli' ? 'Claude Code' : 'Anthropic key'}
                      </button>
                    ))}
                  </div>
                  <p className={cn('text-[11px] leading-relaxed mt-2', colors.textMuted)}>After switching, pick the model again in the model picker so the house moves over.</p>
                </>
              ) : (
                <p className={cn('text-[11px] leading-relaxed', colors.textMuted)}>
                  {claudeRoad.signedIn
                    ? 'Claude runs on Claude Code, with its own sign-in and your plan. Add an Anthropic key below if you would rather run it on a key.'
                    : claudeRoad.hasKey
                      ? 'Claude runs on your Anthropic key below, billed to it. Signing in to Claude Code on the computer the house runs on adds the other road.'
                      : 'Sign in to Claude Code on the computer the house runs on, or add an Anthropic key below, and Claude appears in the model picker.'}
                </p>
              )}
            </div>
          )}

          {/* All providers in one panel */}
          <div className={surface(colors, 'p-3 backdrop-blur-md')}>
            <p className={cn('text-xs mb-3', colors.textMuted)}>
              Connect inference backends. Add an API key to enable a provider — its models appear in the model selector.
            </p>

            {/* Ollama */}
            <div className={cn('rounded-[var(--shape-surface)] border p-3 mb-2', colors.panelBorder)}>
              <div className="flex items-center gap-2 mb-2">
                <span className={cn('text-sm font-semibold', colors.textMain)}>Ollama</span>
                {tag('free')}
              </div>
              <div className={fieldLabel}>Base URL</div>
              <input
                className={input}
                type="text"
                placeholder="http://localhost:11434 or https://ollama.com"
                value={ollamaUrl}
                onChange={(e) => setOllamaUrl(e.target.value)}
              />
              {/* The two addresses nearly everyone uses, one tap each. */}
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {OLLAMA_PRESETS.map((p) => (
                  <button
                    key={p.url}
                    type="button"
                    onClick={() => setOllamaUrl(p.url)}
                    className={cn('min-h-[32px] px-3 rounded-[var(--shape-chip)] border text-xs', colors.panelBorder, ollamaUrl === p.url ? 'font-semibold' : colors.textMuted)}
                    style={ollamaUrl === p.url ? { borderColor: colors.accent, color: colors.accentInk } : undefined}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className={cn(fieldLabel, 'mt-2')}>API Key</div>
              {/* Paste and Test like every other key on this tab. */}
              <div className="flex items-stretch gap-2">
                <SecretInput
                  className={cn(input, 'min-h-[44px] min-w-0 flex-1 text-sm')}
                  placeholder="Optional — for Ollama Cloud"
                  value={ollamaKey}
                  onFocus={() => { if (ollamaKey === MASK) setOllamaKey(''); }}
                  onBlur={() => { if (!ollamaKey && ollamaSaved) setOllamaKey(MASK); }}
                  onChange={(e) => { setOllamaKey(e.target.value); setChecks((c) => ({ ...c, ollama: undefined })); }}
                />
                {pasteWorks && (
                  <button
                    type="button"
                    onClick={() => void pasteOllamaKey()}
                    className={cn('inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--shape-control)] border', colors.panelBorder, colors.textMuted)}
                    title="Paste from clipboard"
                    aria-label="Paste Ollama key from clipboard"
                  >
                    <ClipboardPaste size={16} />
                  </button>
                )}
              </div>
              {(ollamaKey || ollamaSaved) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void testOllamaKey()}
                    disabled={checking === 'ollama'}
                    className={cn(KEY_BUTTON, colors.panelBorder, colors.textMain)}
                  >
                    Test
                  </button>
                  {removeButton('ollama', ollamaSaved)}
                </div>
              )}
              <KeyCheckLine result={checks.ollama ?? null} checking={checking === 'ollama'} colors={colors} />
            </div>

            {/* API-key providers */}
            {API_PROVIDERS.map((prov) => {
              const value = keys[prov.key] || '';
              const saved = !!savedKeys[prov.key];
              return (
                <div key={prov.key} className={cn('rounded-[var(--shape-surface)] border p-3 mb-2 last:mb-0', colors.panelBorder)}>
                  <div className="flex items-center gap-2 mb-2">
                    <span className={cn('text-sm font-semibold', colors.textMain)}>{prov.name}</span>
                    {tag(prov.tag)}
                    {saved && (
                      <span className="ml-auto shrink-0 rounded-[var(--shape-chip)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider" style={{ background: withAlpha(colors.accent, 0.13), color: colors.accentInk }}>Saved</span>
                    )}
                  </div>
                  <label htmlFor={`provider-key-${prov.key}`} className={cn(fieldLabel, 'block')}>API Key</label>
                  <div className="flex items-stretch gap-2">
                    <SecretInput
                      id={`provider-key-${prov.key}`}
                      className={cn(input, 'min-h-[44px] min-w-0 flex-1 text-sm')}
                      placeholder={prov.placeholder}
                      value={value}
                      onFocus={() => {
                        // The mask is a stand-in, not a value; clear it so a new key can go straight in.
                        if (value === MASK) setKeys((k) => ({ ...k, [prov.key]: '' }));
                      }}
                      onBlur={() => {
                        // Left empty: it is still the saved key.
                        if (!value && saved) setKeys((k) => ({ ...k, [prov.key]: MASK }));
                      }}
                      onChange={(e) => {
                        setKeys((k) => ({ ...k, [prov.key]: e.target.value }));
                        setChecks((c) => ({ ...c, [prov.key]: undefined }));
                      }}
                    />
                    {pasteWorks && (
                      <button
                        type="button"
                        onClick={() => void pasteProviderKey(prov.key)}
                        className={cn('inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--shape-control)] border', colors.panelBorder, colors.textMuted)}
                        title="Paste from clipboard"
                        aria-label={`Paste ${prov.name} key from clipboard`}
                      >
                        <ClipboardPaste size={16} />
                      </button>
                    )}
                  </div>
                  {/* The same bottom as every key card in Integrations: the note on its own line, Get a key under it at the left,
                      then the buttons in a row at the left, shaped like the others. */}
                  <p className={cn('mt-2 text-[11px] leading-snug', colors.textMuted)}>{prov.hint}</p>
                  {/* -ml-1 lines the link's text up with the note above it. */}
                  <div className="mt-1 -ml-1 flex"><GetKeyLink url={prov.url} colors={colors} /></div>
                  {(value || saved) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void testProviderKey(prov.key)}
                        disabled={checking === prov.key}
                        className={cn(KEY_BUTTON, colors.panelBorder, colors.textMain)}
                      >
                        Test
                      </button>
                      {removeButton(prov.key, saved)}
                    </div>
                  )}
                  <KeyCheckLine result={checks[prov.key] ?? null} checking={checking === prov.key} colors={colors} />
                </div>
              );
            })}

            {message && <p className="text-xs mt-3" style={{ color: colors.accentInk }}>{message}</p>}
            {error && <p className="text-xs mt-3" style={{ color: colors.accentInk, opacity: 0.8 }}>{error}</p>}

            <button
              onClick={saveProviders}
              disabled={saving}
              className="w-full rounded-xl py-2.5 text-sm font-semibold aerie-on-accent disabled:opacity-50 mt-3"
              style={{ background: colors.accent }}
            >
              {saving ? 'Saving…' : 'Save Providers'}
            </button>
          </div>

          {sentAlong && (
            <div className={surface(colors, 'p-3 backdrop-blur-md mt-3')}>
              <div className={cn('text-sm font-semibold mb-1', colors.textMain)}>Chat Sent Along</div>
              <p className={cn('text-[11px] leading-relaxed mb-2', colors.textMuted)}>
                A model on one of these keys remembers nothing by itself, so the last part of your chat goes with every message. Your companion’s memory always goes, too, whatever you pick here.
              </p>
              <div className="flex gap-1.5" role="group" aria-label="How many of the last messages go along">
                {[...new Set([...CHAT_SENT_ALONG, sentAlong])].sort((a, b) => Number(a) - Number(b)).map((many) => (
                  <button key={many} type="button" onClick={() => void pickSentAlong(many)} aria-pressed={sentAlong === many}
                    className={cn('min-h-[40px] flex-1 rounded-[var(--shape-control)] border px-1 text-xs tabular-nums', sentAlong === many ? 'border-transparent' : cn(colors.panelBorder, colors.textMuted))}
                    style={sentAlong === many ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}>
                    {many}
                  </button>
                ))}
              </div>
              <p className={cn('text-[11px] leading-relaxed mt-2', colors.textMuted)}>
                {sentAlongTrouble ? 'That didn’t save. Try it again in a moment.' : 'More reaches further back, and costs more each time, since every message sent is paid for again. Claude Code and Codex keep the whole conversation themselves and don’t use this.'}
              </p>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
