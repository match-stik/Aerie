// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, ClipboardPaste, Loader2, Trash2 } from 'lucide-react';
import { cn, withAlpha } from '../lib/utils';
import { apiFetch } from '../aerie';
import type { ThemeConfig } from '../lib/theme';
import { SecretInput } from './SecretInput';
import { canReadClipboard, checkKey, readClipboard, type KeyCheckResult } from '../lib/key-check';
import { GetKeyLink, KeyCheckLine } from './KeyCheckLine';

interface SecretStatus {
  name: string;
  label: string;
  category: 'voice' | 'platform' | 'integration' | 'provider';
  hasValue: boolean;
  /** 'app' when saved here, 'env' when only the server's environment holds it. Absent on an older house. */
  source?: 'app' | 'env' | null;
  envVar?: string;
  /** Last four characters of a long key, so two keys can be told apart. */
  tail?: string | null;
  url?: string;
  testable?: boolean;
  placeholder?: string;
  hint?: string;
}

interface SecretsManagerProps {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  /** Jump to the tab where the keys that are not on this one live. */
  onGoTo?: (tab: 'models' | 'voice' | 'discord' | 'telegram') => void;
  /** Show only these keys, together under one heading: a tab carrying the keys for its own thing. */
  only?: string[];
  /** The heading over the keys when `only` is set. */
  heading?: string;
  /** Leave these keys out; they live on another tab. */
  exclude?: string[];
  /** The voice IDs left behind by companions who are gone. Shown when nothing is filtered, unless set. */
  showOrphans?: boolean;
  /** Something that belongs to one key, drawn inside its card under the check line
   *  (the Discord bot token carries whose bot it is). */
  below?: Record<string, React.ReactNode>;
}

const CATEGORY_ORDER: SecretStatus['category'][] = ['voice', 'platform', 'provider', 'integration'];
const CATEGORY_LABEL: Record<SecretStatus['category'], string> = {
  voice: 'Voice',
  platform: 'Platforms',
  provider: 'Model Router',
  integration: 'Other Services',
};

// BYOK editor for every server-managed API key / token / URL. Reads the
// list from GET /api/secrets (status only, no values) and writes via
// PUT/DELETE /api/secrets/:name. The backend re-initializes the
// affected service in place so changes take effect without a restart.
//
// Built for putting a key in from a phone as much as a laptop: a Paste button
// beside every field, a Get a key link to where the key is made, a Test that
// asks the service before or after saving, controls at a thumb's size, and a
// second tap before anything is removed. Cards sit two across when the room
// is wide enough (index.css, .aerie-keys-grid).
export function SecretsManager({ themeConfig, themeMode, onGoTo, only, heading = 'Keys', exclude, showOrphans, below }: SecretsManagerProps) {
  const colors = themeConfig[themeMode];

  const [secrets, setSecrets] = useState<SecretStatus[]>([]);
  const [orphanVoiceIds, setOrphanVoiceIds] = useState<Array<{ name: string; slug: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, KeyCheckResult | undefined>>({});
  const [checking, setChecking] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [pasteFailed, setPasteFailed] = useState<string | null>(null);
  const pasteWorks = useMemo(() => canReadClipboard(), []);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch('/api/secrets');
      if (!res.ok) throw new Error(`Load failed: ${res.status}`);
      const data = await res.json();
      setSecrets(Array.isArray(data.secrets) ? data.secrets : []);
      // Pull the orphan voice-ID secrets (entries whose companion was
      // never registered or got renamed). Anything that ISN'T registered
      // is fair game to delete from here.
      try {
        const orphanRes = await apiFetch('/api/secrets/voice-ids/all');
        if (orphanRes.ok) {
          const orphanData = await orphanRes.json();
          const rows = Array.isArray(orphanData.rows) ? orphanData.rows : [];
          setOrphanVoiceIds(
            rows
              .filter((r: { registered: boolean }) => !r.registered)
              .map((r: { name: string; slug: string }) => ({ name: r.name, slug: r.slug })),
          );
        }
      } catch { /* non-fatal */ }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function setDraft(name: string, value: string) {
    setDrafts((d) => ({ ...d, [name]: value }));
    // A new draft makes the last test's answer stale.
    setChecks((c) => ({ ...c, [name]: undefined }));
    setPasteFailed((p) => (p === name ? null : p));
  }

  function dropDraft(name: string) {
    setDrafts((d) => {
      const next = { ...d };
      delete next[name];
      return next;
    });
  }

  async function paste(name: string) {
    const text = await readClipboard();
    if (text) setDraft(name, text.trim());
    else setPasteFailed(name);
  }

  async function test(name: string, draft?: string) {
    setChecking(name);
    try {
      const result = await checkKey(name, draft);
      setChecks((c) => ({ ...c, [name]: result }));
    } finally {
      setChecking((c) => (c === name ? null : c));
    }
  }

  async function save(name: string) {
    const value = drafts[name];
    if (!value || !value.trim()) return;
    setBusy(name);
    try {
      const res = await apiFetch(`/api/secrets/${encodeURIComponent(name)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: value.trim() }),
      });
      if (!res.ok) throw new Error(`Save failed: ${res.status}`);
      const data = await res.json().catch(() => ({}));
      dropDraft(name);
      setSecrets((prev) => prev.map((s) => (s.name === name
        ? { ...s, hasValue: true, source: data.source ?? 'app', tail: data.tail ?? s.tail }
        : s)));
      setError(null);
      // Saved is not the same as working: ask the service straight away.
      const row = secrets.find((s) => s.name === name);
      if (row?.testable) void test(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(null);
    }
  }

  async function clear(name: string) {
    setBusy(name);
    setConfirmRemove(null);
    try {
      const res = await apiFetch(`/api/secrets/${encodeURIComponent(name)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Clear failed: ${res.status}`);
      dropDraft(name);
      // The server's environment may still hold one; reload to show what is true now.
      setChecks((c) => ({ ...c, [name]: undefined }));
      setOrphanVoiceIds((prev) => prev.filter((o) => o.name !== name));
      setError(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clear failed');
    } finally {
      setBusy(null);
    }
  }

  // Which keys this card carries. A tab names its own; the catch-all leaves out
  // the ones other tabs carry.
  const shown = useMemo(
    () => secrets.filter((s) => (only ? only.includes(s.name) : !exclude?.includes(s.name))),
    [secrets, only, exclude],
  );
  const orphansHere = showOrphans ?? (!only && !exclude);

  const grouped = useMemo(() => {
    if (only) return shown.length ? [{ category: null, items: shown }] : [];
    const groups: Record<string, SecretStatus[]> = {};
    for (const s of shown) {
      if (!groups[s.category]) groups[s.category] = [];
      groups[s.category].push(s);
    }
    return CATEGORY_ORDER.filter((c) => groups[c]?.length).map((c) => ({ category: c as SecretStatus['category'] | null, items: groups[c] }));
  }, [shown, only]);

  const setCount = shown.filter((s) => s.hasValue).length;
  const panel = cn('rounded-2xl border p-3 backdrop-blur-md', colors.panelBg, colors.panelBorder);
  const card = cn('rounded-[var(--shape-surface)] border p-3', colors.panelBg, colors.panelBorder);
  const quietButton = cn(
    'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--shape-control)] border px-3 text-xs font-semibold disabled:opacity-50',
    colors.panelBorder,
    colors.textMain,
  );

  function statusPill(s: SecretStatus) {
    const label = !s.hasValue ? 'Not set' : s.source === 'env' ? 'On server' : 'Saved';
    const on = s.hasValue;
    return (
      <span
        className="shrink-0 rounded-[var(--shape-chip)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
        style={{ background: on ? withAlpha(colors.accent, 0.13) : 'transparent', color: on ? colors.accentInk : undefined, opacity: on ? 1 : 0.6 }}
      >
        {label}
      </span>
    );
  }

  function whereItLives(s: SecretStatus) {
    if (!s.hasValue) return null;
    const tail = s.tail ? ` · ends in …${s.tail}` : '';
    if (s.source === 'env') {
      return `Set on the server${s.envVar ? ` as ${s.envVar}` : ''}${tail}. Saving one here takes over from it.`;
    }
    return `Saved here, encrypted${tail}.`;
  }

  return (
    <div className="aerie-keys space-y-4">
      {!only && (
        <div className={panel}>
          <div className="flex items-baseline justify-between gap-2">
            <p className={cn('text-sm font-semibold', colors.textMain)}>
              {loading ? 'Keys' : `${setCount} of ${shown.length} keys added`}
            </p>
          </div>
          <p className={cn('text-xs mt-1 leading-relaxed', colors.textMuted)}>
            Keys are kept encrypted on your house and never shown again once saved. Changes apply right away, no restart.
            Use Test to check one with the service before or after saving.
          </p>
          {onGoTo && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => onGoTo('models')} className={quietButton}>
                Model keys are on Models <ChevronRight size={12} />
              </button>
              <button type="button" onClick={() => onGoTo('voice')} className={quietButton}>
                Voice keys are on Voice <ChevronRight size={12} />
              </button>
              <button type="button" onClick={() => onGoTo('discord')} className={quietButton}>
                Discord's token is on Discord <ChevronRight size={12} />
              </button>
              <button type="button" onClick={() => onGoTo('telegram')} className={quietButton}>
                Telegram's token is on Telegram <ChevronRight size={12} />
              </button>
            </div>
          )}
        </div>
      )}

      {loading && (
        <div className={cn(panel, 'flex items-center justify-center gap-2 py-6 text-xs', colors.textMuted)}>
          <Loader2 size={14} className="animate-spin" /> Loading keys…
        </div>
      )}

      {error && (
        <p className="text-xs" style={{ color: colors.accentInk }} role="alert">
          {error}
        </p>
      )}

      {grouped.map((group) => (
        <section key={group.category ?? 'only'} className={panel}>
          <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] mb-3" style={{ color: colors.accentInk }}>{group.category ? CATEGORY_LABEL[group.category] : heading}</h3>
          <div className="aerie-keys-grid grid gap-2">
            {group.items.map((s) => {
              const draft = drafts[s.name] ?? '';
              const hasDraft = draft.trim().length > 0;
              const rowBusy = busy === s.name;
              const where = whereItLives(s);
              const inputId = `secret-${s.name}`;
              return (
                <div key={s.name} className={card}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label htmlFor={inputId} className={cn('text-sm font-medium', colors.textMain)}>{s.label}</label>
                    {statusPill(s)}
                  </div>
                  {where && !hasDraft && (
                    <p className={cn('text-[11px] mb-2', colors.textMuted)}>{where}</p>
                  )}

                  <div className="flex items-stretch gap-2">
                    <SecretInput
                      id={inputId}
                      value={draft}
                      placeholder={s.hasValue ? 'Paste a new key to replace it' : s.placeholder || 'Paste key here'}
                      onChange={(e) => setDraft(s.name, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && hasDraft) {
                          e.preventDefault();
                          void save(s.name);
                        }
                      }}
                      enterKeyHint="done"
                      className={cn(
                        'min-h-[44px] min-w-0 flex-1 bg-transparent focus:outline-none text-sm px-3 rounded-[var(--shape-control)] border',
                        colors.panelBorder,
                        colors.textMain,
                      )}
                    />
                    {pasteWorks && (
                      <button
                        type="button"
                        onClick={() => void paste(s.name)}
                        className={cn('inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--shape-control)] border', colors.panelBorder, colors.textMuted)}
                        title="Paste from clipboard"
                        aria-label={`Paste ${s.label} from clipboard`}
                      >
                        <ClipboardPaste size={16} />
                      </button>
                    )}
                  </div>
                  {pasteFailed === s.name && (
                    <p className={cn('text-[11px] mt-1', colors.textMuted)}>Couldn't read the clipboard here. Long-press the box and choose Paste.</p>
                  )}

                  {/* The note on its own line and Get a key under it at the left,
                      the same on every card, so neither shoves the other around
                     . */}
                  {s.hint && <p className={cn('mt-2 text-[11px] leading-snug opacity-80', colors.textMuted)}>{s.hint}</p>}
                  {s.url && (
                    <div className="mt-1 -ml-1 flex">
                      <GetKeyLink url={s.url} colors={colors} />
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap gap-2">
                    {hasDraft && (
                      <>
                        <button
                          type="button"
                          onClick={() => void save(s.name)}
                          disabled={rowBusy}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--shape-control)] px-4 text-xs font-semibold disabled:opacity-50"
                          style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
                        >
                          {rowBusy && <Loader2 size={12} className="animate-spin" />} Save
                        </button>
                        {s.testable && (
                          <button type="button" onClick={() => void test(s.name, draft)} disabled={checking === s.name} className={quietButton}>
                            Test first
                          </button>
                        )}
                        <button type="button" onClick={() => dropDraft(s.name)} className={quietButton}>
                          Cancel
                        </button>
                      </>
                    )}
                    {!hasDraft && s.hasValue && s.testable && (
                      <button type="button" onClick={() => void test(s.name)} disabled={checking === s.name} className={quietButton}>
                        Test
                      </button>
                    )}
                    {!hasDraft && s.hasValue && s.source !== 'env' && (
                      confirmRemove === s.name ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void clear(s.name)}
                            disabled={rowBusy}
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--shape-control)] border px-3 text-xs font-semibold disabled:opacity-50"
                            style={{ color: colors.accent, borderColor: colors.accent }}
                          >
                            {rowBusy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Remove key
                          </button>
                          <button type="button" onClick={() => setConfirmRemove(null)} className={quietButton}>
                            Keep it
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemove(s.name)}
                          className={cn(quietButton, colors.textMuted)}
                          aria-label={`Remove ${s.label}`}
                        >
                          <Trash2 size={12} /> Remove
                        </button>
                      )
                    )}
                  </div>

                  <KeyCheckLine result={checks[s.name] ?? null} checking={checking === s.name} colors={colors} />
                  {below?.[s.name]}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {orphansHere && orphanVoiceIds.length > 0 && (
        <section className={panel}>
          <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] mb-2" style={{ color: colors.accentInk }}>Unused voice IDs</h3>
          <p className={cn('text-[11px] leading-relaxed mb-3', colors.textMuted)}>
            These voice IDs belong to companions that aren't registered anymore.
            Safe to delete — they aren't routing to anything.
          </p>
          <div className="space-y-2">
            {orphanVoiceIds.map((o) => {
              const rowBusy = busy === o.name;
              return (
                <div key={o.name} className={card}>
                  <div className="flex items-center justify-between">
                    <span className={cn('text-xs', colors.textMain)}>{o.slug}</span>
                    <button
                      type="button"
                      onClick={() => void clear(o.name)}
                      disabled={rowBusy}
                      className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
                      style={{ color: colors.accentInk }}
                      title="Delete unused voice ID"
                      aria-label={`Delete unused voice ID for ${o.slug}`}
                    >
                      {rowBusy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={14} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!loading && shown.length === 0 && !error && (
        <div className={cn(panel, 'text-center')}>
          <p className={cn('text-xs py-3 italic', colors.textMuted)}>
            No keys defined.
          </p>
        </div>
      )}
    </div>
  );
}
