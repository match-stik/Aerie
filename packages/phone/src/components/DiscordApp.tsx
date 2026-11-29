// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useState } from 'react';
import { Bot, RefreshCw, Loader2, ChevronRight } from 'lucide-react';
import { AppShell } from './AppShell';
import { Toggle } from './Toggle';
import { HouseSelect } from './HouseSelect';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import { DiscordRules } from './DiscordRules';
import { ChipPicker } from './ChipPicker';
import type { PickOption } from './PickerSheet';
import { useDiscordPicks } from '../lib/discord-picks';
import { SecretsManager } from './SecretsManager';

interface DiscordAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  embedded?: boolean;
}

interface DiscordStatus {
  enabled: boolean;
  hasToken: boolean;
  connected: boolean;
  username: string | null;
  guilds: number;
  messagesReceived: number;
  messagesProcessed: number;
  deferred: number;
  deferredPending: number;
  errors: number;
}

interface PairingEntry {
  code: string;
  userId: string;
  username: string | null;
  channelId: string;
  expiresAt: string;
  approvedAt?: string;
}

interface DiscordPerson { id: string; name: string | null }
interface DiscordOwner {
  owner: DiscordPerson | null;
  appOwner: DiscordPerson | null;
  matches: boolean;
  others: DiscordPerson[];
}

interface DiscordSettings {
  ownerUserId: string;
  requireMentionInGuilds: boolean;
  debounceMs: number;
  pairingExpiryMs: number;
  ownerActiveThresholdMin: number;
  deferPollIntervalMs: number;
  deferMaxAgeMs: number;
  allowedUsers: string[];
  allowedGuilds: string[];
  activeChannels: string[];
  /** Where room talk lands (room-thread.ts on the house). */
  landing?: 'rooms' | 'one' | 'home';
  ownThreadChannels?: string[];
}

const LANDINGS: { id: 'rooms' | 'one' | 'home'; label: string; hint: string }[] = [
  { id: 'rooms', label: 'Each room its own thread', hint: 'Every Discord room gets a thread named after it.' },
  { id: 'one', label: 'One Discord thread', hint: 'Every room lands in a single thread called Discord.' },
  { id: 'home', label: 'Follow me home', hint: 'Your messages and anything aimed at the companions land in your home thread; other chatter gets its room\'s thread.' },
];

export function DiscordApp({ onClose, themeConfig, themeMode, embedded }: DiscordAppProps) {
  const colors = themeConfig[themeMode];
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<DiscordStatus | null>(null);
  const [pending, setPending] = useState<PairingEntry[]>([]);
  const [approved, setApproved] = useState<PairingEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [settings, setSettings] = useState<DiscordSettings | null>(null);
  const [owner, setOwner] = useState<DiscordOwner | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  // Servers, rooms and people offered by name in the settings' ID lists.
  // Reloaded when pairings change, so a newly approved person shows up.
  // Always loaded now: the allow lists sit at the top of Rules, open by default.
  const picks = useDiscordPicks(true, `${pending.length}:${approved.length}`);
  useEffect(() => { void loadSettings(); void loadOwner(); }, []);

  async function loadOwner() {
    try {
      const res = await apiFetch('/api/discord/owner');
      if (res.ok) setOwner(await res.json());
    } catch { /* the line just doesn't show */ }
  }

  async function adoptOwner() {
    setBusy('owner');
    try {
      const res = await apiFetch('/api/discord/owner/adopt', { method: 'POST' });
      if (!res.ok) throw new Error((await res.json()).error || 'Could not set the owner');
      await Promise.all([loadOwner(), loadSettings()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set the owner');
    } finally {
      setBusy(null);
    }
  }

  // Somebody let in by the old allow-list: shown so they never sit there
  // unseen, and removable, but nobody new is added this way any more.
  async function dropOther(id: string) {
    if (!settings) return;
    setBusy(`drop-${id}`);
    try {
      const next = { ...settings, allowedUsers: settings.allowedUsers.filter((x) => x !== id) };
      const res = await apiFetch('/api/discord/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Could not remove them');
      setSettings(await res.json());
      await loadOwner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove them');
    } finally {
      setBusy(null);
    }
  }

  const enabled = status?.enabled ?? false;

  function flash(msg: string) {
    setMessage(msg);
    setTimeout(() => setMessage(null), 3000);
  }

  async function load() {
    try {
      const [statusRes, pairRes] = await Promise.all([
        apiFetch('/api/discord/status'),
        apiFetch('/api/discord/pairings'),
      ]);
      if (statusRes.ok) setStatus(await statusRes.json());
      if (pairRes.ok) {
        const data = await pairRes.json();
        setPending(data.pending || []);
        setApproved(data.approved || []);
      }
    } catch {
      setError('Failed to load Discord status');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function toggleGateway() {
    setBusy('toggle');
    setError(null);
    try {
      const res = await apiFetch('/api/discord/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !enabled }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Toggle failed');
      flash(!enabled ? 'Discord gateway starting…' : 'Discord gateway stopped');
      if (!enabled) await new Promise((r) => setTimeout(r, 2000));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle Discord');
    } finally {
      setBusy(null);
    }
  }

  async function approve(code: string) {
    setBusy(`approve-${code}`);
    try {
      const res = await apiFetch(`/api/discord/pairings/${code}/approve`, { method: 'POST' });
      if (!res.ok) throw new Error((await res.json()).error || 'Approval failed');
      flash('Pairing approved');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve');
    } finally {
      setBusy(null);
    }
  }

  async function revoke(userId: string) {
    setBusy(`revoke-${userId}`);
    try {
      const res = await apiFetch(`/api/discord/pairings/${userId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json()).error || 'Revocation failed');
      flash('Access revoked');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke');
    } finally {
      setBusy(null);
    }
  }

  async function loadSettings() {
    try {
      const res = await apiFetch('/api/discord/settings');
      if (res.ok) {
        setSettings(await res.json());
        setSettingsDirty(false);
      }
    } catch {
      setError('Failed to load settings');
    }
  }

  async function saveSettings() {
    if (!settings) return;
    setSavingSettings(true);
    setError(null);
    try {
      const res = await apiFetch('/api/discord/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Save failed');
      setSettings(await res.json());
      setSettingsDirty(false);
      flash('Settings saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  }

  // Answering a server is switched on its own row in Rules and saved at once.
  async function saveAllowedServers(next: string[]) {
    if (!settings) return;
    const body = { ...settings, allowedGuilds: next };
    setSettings(body);
    try {
      const res = await apiFetch('/api/discord/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Save failed');
      setSettings(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that');
      void loadSettings();
    }
  }

  function patchSettings(partial: Partial<DiscordSettings>) {
    setSettings((prev) => (prev ? { ...prev, ...partial } : prev));
    setSettingsDirty(true);
  }

  const card = cn('rounded-2xl border p-3 mb-3', colors.panelBg, colors.panelBorder);
  const sectionTitle = cn('text-[11px] font-bold uppercase tracking-[0.12em] mb-2', colors.textMuted);

  function toggle(on: boolean, onClick: () => void, disabled?: boolean) {
    return <Toggle on={on} onClick={onClick} disabled={disabled} colors={colors} />;
  }

  function numField(label: string, value: number, onChange: (n: number) => void, hint?: string) {
    return (
      <label className="flex flex-col gap-1">
        <span className={cn('text-[11px]', colors.textMuted)}>{label}</span>
        <input
          type="number"
          defaultValue={value}
          onBlur={(e) => {
            const n = parseFloat(e.target.value);
            if (!isNaN(n) && n !== value) onChange(n);
          }}
          className={cn('rounded-md border px-2 py-1 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
        />
        {hint && <span className={cn('text-[10px] italic', colors.textMuted)}>{hint}</span>}
      </label>
    );
  }

  // ID lists, picked by name from what the bot can see. An ID it can't see
  // can still be typed or pasted (a comma list at once) in the picker's box.
  function listField(label: string, value: string[], onChange: (v: string[]) => void, options: PickOption[], emptyLabel: string) {
    return (
      <div className="flex flex-col gap-1">
        <span className={cn('text-[11px]', colors.textMuted)}>{label}</span>
        <ChipPicker
          values={value}
          onChange={onChange}
          options={options}
          label={label}
          emptyLabel={emptyLabel}
          emptyText={picks.connected ? 'Nothing here yet.' : "Discord isn't connected, so there's nothing to list. Type or paste an ID in the box above."}
          chipClassName={cn(colors.panelBorder, colors.textMain)}
        />
      </div>
    );
  }

  // Whose bot this is, under the token. The owner comes from Discord, never from a typed number.
  function ownerLine(o: DiscordOwner) {
    const nameOf = (p: DiscordPerson) => p.name || p.id;
    return (
      <div className={cn('mt-2 pt-2 border-t text-[11px] leading-relaxed', colors.panelBorder, colors.textMuted)}>
        {o.owner ? (
          <p>
            Yours on Discord: <span className={cn('font-semibold', colors.textMain)}>{nameOf(o.owner)}</span>
            {/\.$/.test(nameOf(o.owner)) ? '' : '.'}{' '}You can talk to the bot anywhere it is; anybody else asks first, and their request shows up here to approve.
          </p>
        ) : (
          <p>No owner set yet. It comes from Discord: the account that owns this bot.</p>
        )}
        {o.appOwner && !o.matches && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span>Discord says this bot belongs to <span className={cn('font-semibold', colors.textMain)}>{nameOf(o.appOwner)}</span>.</span>
            <button
              type="button"
              onClick={() => void adoptOwner()}
              disabled={busy === 'owner'}
              className="rounded-[var(--shape-chip)] px-2.5 py-1 text-[11px] font-semibold aerie-on-accent disabled:opacity-50"
              style={{ background: colors.accent }}
            >
              That's me
            </button>
          </div>
        )}
        {o.others.length > 0 && (
          <div className="mt-1.5">
            <p>Also let in everywhere, from before:</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {o.others.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void dropOther(p.id)}
                  disabled={busy === `drop-${p.id}`}
                  className={cn('rounded-[var(--shape-chip)] border px-2 py-0.5 text-[11px] disabled:opacity-50', colors.panelBorder, colors.textMain)}
                  aria-label={`Remove ${nameOf(p)}`}
                >
                  {nameOf(p)} ×
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <AppShell
      embedded={embedded}
      title="Discord"
      icon={Bot}
      onClose={onClose}
      themeConfig={themeConfig}
      themeMode={themeMode}
      headerRight={
        <button
          onClick={() => load()}
          className={cn('rounded-full p-2 transition-colors hover:bg-black/10 dark:hover:bg-white/10', colors.textMuted)}
          title="Refresh"
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
        </button>
      }
    >
      {loading ? (
        <div className={cn('text-xs py-6 text-center', colors.textMuted)}>Loading Discord status…</div>
      ) : (
        <>
          {/* The bot token, the same key card as every other key in the
              house, with its link and a Test. */}
          <div className="mb-3">
            <SecretsManager
              themeConfig={themeConfig}
              themeMode={themeMode}
              only={['discord_bot_token']}
              heading="Bot token"
              below={owner ? { discord_bot_token: ownerLine(owner) } : undefined}
            />
          </div>

          {/* Gateway toggle, once there is a token to connect with. */}
          {status?.hasToken && (
            <div className={card}>
              <div className={sectionTitle}>Discord Gateway</div>
              <div className="flex items-center justify-between">
                <div>
                  <div className={cn('text-sm', colors.textMain)}>{enabled ? 'Gateway active' : 'Gateway off'}</div>
                  <div className={cn('text-[11px]', colors.textMuted)}>Connect to Discord and receive messages</div>
                </div>
                {toggle(enabled, toggleGateway, busy === 'toggle')}
              </div>
            </div>
          )}

          {/* Connection */}
          {enabled && status && (
            <div className={card}>
              <div className={sectionTitle}>Connection</div>
              <div className="flex items-center gap-2 mb-2">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: colors.accent, opacity: status.connected ? 1 : 0.4 }}
                />
                <span className={cn('text-xs', colors.textMain)}>
                  {status.connected ? `Online as ${status.username}` : 'Connecting…'}
                </span>
              </div>
              {status.connected && (
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    ['Guilds', status.guilds],
                    ['Received', status.messagesReceived],
                    ['Processed', status.messagesProcessed],
                    ['Deferred', status.deferred ?? 0],
                    ['Errors', status.errors],
                  ].map(([label, val]) => (
                    <div
                      key={label as string}
                      className={cn('w-[calc((100%-1rem)/3)] rounded-lg border p-2 text-center', colors.panelBorder)}
                    >
                      <div className={cn('text-[10px] uppercase', colors.textMuted)}>{label}</div>
                      <div
                        className="text-sm font-mono"
                        style={{ color: label === 'Errors' && (val as number) > 0 ? colors.accentInk : undefined }}
                      >
                        {val as number}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Pending pairings */}
          {pending.length > 0 && (
            <div className={card}>
              <div className={sectionTitle}>Pending Pairing Requests</div>
              {pending.map((p) => (
                <div key={p.code} className="flex items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <div className={cn('text-sm truncate', colors.textMain)}>{p.username || p.userId}</div>
                    <div className={cn('text-[11px]', colors.textMuted)}>
                      Code {p.code} · expires {new Date(p.expiresAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    onClick={() => approve(p.code)}
                    disabled={busy === `approve-${p.code}`}
                    className="rounded-lg px-2.5 py-1 text-[11px] font-semibold aerie-on-accent shrink-0 disabled:opacity-50"
                    style={{ background: colors.accent }}
                  >
                    Approve
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Approved users */}
          {approved.length > 0 && (
            <div className={card}>
              <div className={sectionTitle}>Approved Users</div>
              {approved.map((p) => (
                <div key={p.userId} className="flex items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <div className={cn('text-sm truncate', colors.textMain)}>{p.username || p.userId}</div>
                    <div className={cn('text-[11px]', colors.textMuted)}>
                      Approved {p.approvedAt ? new Date(p.approvedAt).toLocaleDateString() : 'unknown'}
                    </div>
                  </div>
                  <button
                    onClick={() => revoke(p.userId)}
                    disabled={busy === `revoke-${p.userId}`}
                    className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold shrink-0 disabled:opacity-50"
                    style={{ color: colors.accentInk, borderColor: colors.accent }}
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Gateway settings */}
          <div className={card}>
            <button
              onClick={() => {
                const next = !showSettings;
                setShowSettings(next);
                if (next && !settings) loadSettings();
              }}
              className="flex w-full items-center justify-between"
            >
              <span className={sectionTitle} style={{ marginBottom: 0 }}>Gateway Settings</span>
              <ChevronRight size={14} className={cn(colors.textMuted, showSettings && 'rotate-90')} />
            </button>
            {showSettings && settings && (
              <div className="mt-3 flex flex-col gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className={cn('text-[11px]', colors.textMuted)}>Where Discord talk lands</span>
                  <HouseSelect
                    className={cn('rounded-md border px-2 py-1 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
                    value={settings.landing ?? 'rooms'}
                    onChange={(e) => patchSettings({ landing: e.target.value as 'rooms' | 'one' | 'home' })}
                  >
                    {LANDINGS.map((l) => (
                      <option key={l.id} value={l.id}>{l.label}</option>
                    ))}
                  </HouseSelect>
                  <span className={cn('text-[10px] italic', colors.textMuted)}>
                    {LANDINGS.find((l) => l.id === (settings.landing ?? 'rooms'))?.hint} Direct messages always keep their own threads.
                  </span>
                </label>
                {listField('Rooms that keep their own thread', settings.ownThreadChannels ?? [], (v) => patchSettings({ ownThreadChannels: v }), picks.channels, 'Add a room')}
                {numField('Debounce window (ms)', settings.debounceMs, (n) => patchSettings({ debounceMs: n }))}
                <div className="flex items-center justify-between">
                  <span className={cn('text-[11px]', colors.textMuted)}>Require @mention in guilds</span>
                  {toggle(settings.requireMentionInGuilds, () =>
                    patchSettings({ requireMentionInGuilds: !settings.requireMentionInGuilds }),
                  )}
                </div>
                {numField('Pairing expiry (hours)', settings.pairingExpiryMs / 3_600_000, (n) =>
                  patchSettings({ pairingExpiryMs: n * 3_600_000 }),
                )}
                {numField('Your active threshold (min)', settings.ownerActiveThresholdMin, (n) =>
                  patchSettings({ ownerActiveThresholdMin: n }),
                )}
                {numField('Defer poll interval (sec)', settings.deferPollIntervalMs / 1000, (n) =>
                  patchSettings({ deferPollIntervalMs: n * 1000 }),
                  'Requires gateway restart',
                )}
                {numField('Defer max age (min)', settings.deferMaxAgeMs / 60_000, (n) =>
                  patchSettings({ deferMaxAgeMs: n * 60_000 }),
                )}
                {settingsDirty && (
                  <button
                    onClick={saveSettings}
                    disabled={savingSettings}
                    className="rounded-lg px-3 py-2 text-xs font-semibold aerie-on-accent disabled:opacity-50"
                    style={{ background: colors.accent }}
                  >
                    {savingSettings ? 'Saving…' : 'Save Settings'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Server / channel / user rules. Whether we answer everyone in a
              server is switched on that server's own row. */}
          <DiscordRules
            themeConfig={themeConfig}
            themeMode={themeMode}
            answering={settings ? { servers: settings.allowedGuilds, onChange: (v) => void saveAllowedServers(v) } : undefined}
          />

          {message && <p className="text-xs mt-1" style={{ color: colors.accentInk }}>{message}</p>}
          {error && <p className="text-xs mt-1" style={{ color: colors.accentInk, opacity: 0.8 }}>{error}</p>}
        </>
      )}
    </AppShell>
  );
}
