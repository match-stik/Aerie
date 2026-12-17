// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { DAY_LETTERS, cronDays, daysLabel, timeDaysToCron } from '../lib/bell-days';
import { clockFromWindow, hourLabel, windowFromClock, windowSentence } from '../lib/visit-window';
import React, { useEffect, useState } from 'react';
import { CalendarClock, RefreshCw, Loader2, X, Plus } from 'lucide-react';
import { AppShell } from './AppShell';
import { IntegrationsToggles } from './IntegrationsToggles';
import { Toggle } from './Toggle';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import { fetchCompanionsPayload } from '../lib/house';
import { HouseSelect } from './HouseSelect';
import { askConfirm } from '../lib/ask-confirm';
import { surface } from '../ui/surface';
import { RoomNote } from '../ui/RoomNote';

interface OrchestratorAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  embedded?: boolean;
}

interface TaskStatus {
  wakeType: string;
  label: string;
  cronExpr: string;
  enabled: boolean;
  status: 'scheduled' | 'stopped' | 'running';
  nextRun: string | null;
  category: 'wake' | 'checkin' | 'handoff' | 'failsafe' | 'treehouse';
  /** Slug of the companion this bell belongs to; null means it's shared. */
  companion?: string | null;
  /** A bell the user made themselves — those are the ones that can be removed. */
  custom?: boolean;
  /** A bell that repeats through a stretch of time (bell-series.ts on the house). */
  series?: BellSeries;
  seriesText?: string;
}

/** The new-bell picker's choice for every companion at once. */
const ALL_OF_US = '__all__';

interface BellSeries {
  start: string;
  end: string;
  every: number;
  days: number[];
  rotate: boolean;
}

interface FailsafeConfig {
  enabled: boolean;
  gentle: number;
  concerned: number;
  emergency: number;
}

interface SpontaneousConfig {
  enabled: boolean;
  maxPerDay: number;
  windowStart: number;
  windowEnd: number;
  /** Them setting: the least two surprise wakes sit apart, in minutes (never under 30). */
  gapMinutes?: number;
  /** What that gap becomes at the max, closed up so a full roll fits the window. */
  gapAtMax?: number;
}

/** 90 -> '1 hr 30 min', 30 -> '30 min', 120 -> '2 hr'. */
function gapLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

interface TriggerStatus {
  id: string;
  kind: 'impulse' | 'watcher';
  label: string;
  conditions: string;
  status: string;
  fire_count: number;
  last_fired_at: string | null;
  cooldown_minutes: number;
}

interface WakePromptEntry {
  wakeType: string;
  label: string | null;
  category: string;
  scheduled: boolean;
  enabled: boolean | null;
  cronExpr: string | null;
  source: 'file' | 'default';
  prompt: string;
  defaultPrompt: string | null;
  contract: string;
}

interface WakeOutcome {
  at: string;
  result: 'delivered' | 'silent' | 'timeout' | 'error';
  detail?: string;
}

interface WakePromptReport {
  path: string;
  wakes: WakePromptEntry[];
  unusedSections: Array<{ key: string; body: string }>;
  outcomes: Record<string, WakeOutcome>;
}

const OUTCOME_LABELS: Record<WakeOutcome['result'], string> = {
  delivered: 'delivered',
  silent: 'passed in silence',
  timeout: 'timed out in queue',
  error: 'errored',
};

function outcomeAge(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
}

function cronToTime(cron: string): string {
  const parts = cron.split(' ');
  if (parts.length >= 2) {
    return `${parts[1].padStart(2, '0')}:${parts[0].padStart(2, '0')}`;
  }
  return cron;
}

function renderConditions(json: string): string {
  try {
    const conditions = JSON.parse(json) as Record<string, unknown>[];
    return conditions
      .map((c) => {
        switch (c.type) {
          case 'presence_state':
            return `User is ${c.state}`;
          case 'presence_transition':
            return `User goes ${c.from} → ${c.to}`;
          case 'agent_free':
            return 'Companion is free';
          case 'time_window':
            return c.before ? `${c.after}–${c.before}` : `After ${c.after}`;
          case 'routine_missing':
            return `${String(c.routine)} missing after ${c.after_hour}:00`;
          default:
            return JSON.stringify(c);
        }
      })
      .join(' + ');
  } catch {
    return json;
  }
}

export function OrchestratorApp({ onClose, themeConfig, themeMode, embedded }: OrchestratorAppProps) {
  const colors = themeConfig[themeMode];
  const [tasks, setTasks] = useState<TaskStatus[]>([]);
  const [failsafe, setFailsafe] = useState<FailsafeConfig | null>(null);
  const [spontaneous, setSpontaneous] = useState<SpontaneousConfig | null>(null);
  const [triggers, setTriggers] = useState<TriggerStatus[]>([]);
  const [promptReport, setPromptReport] = useState<WakePromptReport | null>(null);
  // Which room wakes land in. The setting and its endpoints already existed;
  // there was simply no way to reach them without opening the database.
  const [wakeThreadId, setWakeThreadId] = useState<string | null>(null);
  const [threadChoices, setThreadChoices] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [editTime, setEditTime] = useState('');
  const [editDays, setEditDays] = useState<Set<number> | null>(null);
  const [expandedPrompt, setExpandedPrompt] = useState<string | null>(null);
  const [editingPrompt, setEditingPrompt] = useState<string | null>(null);
  const [promptDraft, setPromptDraft] = useState('');
  const [savingPrompt, setSavingPrompt] = useState(false);
  // Who a bell belongs to, and the bells the user makes themselves. Both already
  // existed underneath — a bell's owner was a database key and a new bell was
  // a yaml edit plus a restart. Neither was reachable from the phone.
  const [companions, setCompanions] = useState<Array<{ slug: string; name: string }>>([]);
  const [newBellOpen, setNewBellOpen] = useState(false);
  const [newBellName, setNewBellName] = useState('');
  const [newBellTime, setNewBellTime] = useState('09:00');
  const [newBellDays, setNewBellDays] = useState<Set<number>>(() => new Set([0, 1, 2, 3, 4, 5, 6]));
  const [newBellCompanion, setNewBellCompanion] = useState('');
  const [newBellPrompt, setNewBellPrompt] = useState('');
  const [newBellError, setNewBellError] = useState<string | null>(null);
  const [newBellSaving, setNewBellSaving] = useState(false);
  // A bell that repeats through a stretch (hers, Dec 16 2026: change frequency
  // through a time frame, and whether the turns rotate through them).
  const [newBellRepeat, setNewBellRepeat] = useState(false);
  const [newBellUntil, setNewBellUntil] = useState('22:00');
  const [newBellEvery, setNewBellEvery] = useState(20);
  const [newBellRotate, setNewBellRotate] = useState(true);
  const [seriesDraft, setSeriesDraft] = useState<BellSeries | null>(null);
  const [seriesError, setSeriesError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [statusRes, failsafeRes, spontaneousRes, triggerRes, promptRes, wakeThreadRes, threadsRes, companionsRes] = await Promise.all([
        apiFetch('/api/orchestrator/status').then((r) => (r.ok ? r.json() : { tasks: [] })),
        apiFetch('/api/orchestrator/failsafe').then((r) => (r.ok ? r.json() : null)),
        apiFetch('/api/orchestrator/spontaneous').then((r) => (r.ok ? r.json() : null)),
        apiFetch('/api/orchestrator/triggers').then((r) => (r.ok ? r.json() : { triggers: [] })),
        apiFetch('/api/orchestrator/wake-prompts').then((r) => (r.ok ? r.json() : null)),
        apiFetch('/api/orchestrator/wake-thread').then((r) => (r.ok ? r.json() : null)),
        apiFetch('/api/threads').then((r) => (r.ok ? r.json() : null)),
        fetchCompanionsPayload(),
      ]);
      setCompanions(
        Array.isArray(companionsRes?.companions)
          ? companionsRes.companions
              .filter((c: any) => c && typeof c.slug === 'string')
              .map((c: any) => ({ slug: c.slug, name: c.name || c.slug }))
          : [],
      );
      setWakeThreadId(wakeThreadRes?.threadId ?? null);
      setThreadChoices(
        Array.isArray(threadsRes?.threads)
          ? threadsRes.threads
              .filter((t: any) => t && typeof t.id === 'string')
              .map((t: any) => ({ id: t.id, name: t.name || 'Untitled' }))
          : [],
      );
      setTasks(statusRes.tasks || []);
      setFailsafe(failsafeRes && typeof failsafeRes.enabled === 'boolean' ? failsafeRes : null);
      setSpontaneous(spontaneousRes && typeof spontaneousRes.enabled === 'boolean' ? spontaneousRes : null);
      setTriggers(triggerRes.triggers || []);
      setPromptReport(promptRes && Array.isArray(promptRes.wakes) ? promptRes : null);
    } catch (err) {
      console.error('Failed to load orchestrator:', err);
    } finally {
      setLoading(false);
    }
  }

  async function savePromptOverride(wakeType: string) {
    setSavingPrompt(true);
    try {
      const res = await apiFetch(`/api/orchestrator/wake-prompts/${wakeType}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: promptDraft }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.wakes)) setPromptReport(data);
        setEditingPrompt(null);
      }
    } catch (err) {
      console.error('Failed to save wake prompt:', err);
    } finally {
      setSavingPrompt(false);
    }
  }

  async function removePromptOverride(wakeType: string, confirmText: string) {
    if (!(await askConfirm(confirmText))) return;
    setSavingPrompt(true);
    try {
      const res = await apiFetch(`/api/orchestrator/wake-prompts/${wakeType}`, { method: 'DELETE' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.wakes)) setPromptReport(data);
        setEditingPrompt(null);
      }
    } catch (err) {
      console.error('Failed to remove wake prompt override:', err);
    } finally {
      setSavingPrompt(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function saveWakeThread(threadId: string | null) {
    const previous = wakeThreadId;
    setWakeThreadId(threadId);
    try {
      const res = await apiFetch('/api/orchestrator/wake-thread', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId }),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch (err) {
      console.error('Failed to set wake thread:', err);
      setWakeThreadId(previous);
    }
  }

  async function patchTask(wakeType: string, body: Record<string, unknown>) {
    try {
      const res = await apiFetch(`/api/orchestrator/tasks/${wakeType}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.tasks) setTasks(data.tasks);
      }
    } catch (err) {
      console.error('Failed to update task:', err);
    }
  }

  /** Save a repeating bell's stretch; the house says plainly when it can't ring that way. */
  async function saveSeries(wakeType: string, series: BellSeries) {
    setSeriesError(null);
    try {
      const res = await apiFetch(`/api/orchestrator/tasks/${wakeType}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ series }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setSeriesError(data?.error || 'Could not change that bell.');
        return;
      }
      if (data.tasks) setTasks(data.tasks);
      setEditing(null);
      setSeriesDraft(null);
    } catch {
      setSeriesError('Could not reach the house.');
    }
  }

  async function createBell() {
    const wakeType = newBellName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!wakeType) {
      setNewBellError('Give the bell a name.');
      return;
    }
    if (newBellDays.size === 0) {
      setNewBellError('Pick at least one day for it to ring.');
      return;
    }
    if (!newBellPrompt.trim()) {
      setNewBellError('Write what the bell should say when it wakes someone.');
      return;
    }
    setNewBellSaving(true);
    setNewBellError(null);
    try {
      const res = await apiFetch('/api/orchestrator/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wakeType,
          cronExpr: timeDaysToCron(newBellTime, newBellDays),
          label: newBellName.trim(),
          companion: newBellCompanion === ALL_OF_US ? companions.map((c) => c.slug).join(',') : newBellCompanion || null,
          prompt: newBellPrompt.trim(),
          ...(newBellRepeat ? {
            series: { start: newBellTime, end: newBellUntil, every: newBellEvery, days: [...newBellDays].sort(), rotate: newBellRotate },
          } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      // An older backend has no route here, so the SPA fallback answers with
      // 200 and an HTML page. res.ok would say yes to a bell that was never
      // hung — the shape of the answer is the only honest check.
      if (!res.ok || !data?.success) {
        setNewBellError(
          data?.error || (res.ok ? 'The house is still running older code — restart it first.' : 'Could not make that bell.'),
        );
        return;
      }
      if (data.tasks) setTasks(data.tasks);
      setNewBellOpen(false);
      setNewBellName('');
      setNewBellPrompt('');
      setNewBellCompanion('');
      setNewBellRepeat(false);
      void load();
    } catch (err) {
      console.error('Failed to create wake:', err);
      setNewBellError('Could not reach the house.');
    } finally {
      setNewBellSaving(false);
    }
  }

  async function deleteBell(wakeType: string, label: string) {
    if (!(await askConfirm(`Remove the "${label}" bell and its prompt?`))) return;
    try {
      const res = await apiFetch(`/api/orchestrator/tasks/${wakeType}`, { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        window.alert(data?.error || 'Could not remove that bell — the house may still be running older code.');
        return;
      }
      if (data.tasks) setTasks(data.tasks);
      void load();
    } catch (err) {
      console.error('Failed to delete wake:', err);
    }
  }

  async function patchFailsafe(partial: Partial<FailsafeConfig>) {
    try {
      const res = await apiFetch('/api/orchestrator/failsafe', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      if (res.ok) {
        const data = await res.json();
        setFailsafe({
          enabled: data.enabled,
          gentle: data.gentle,
          concerned: data.concerned,
          emergency: data.emergency,
        });
      }
    } catch (err) {
      console.error('Failed to update failsafe:', err);
    }
  }

  async function patchSpontaneous(partial: Partial<SpontaneousConfig>) {
    try {
      const res = await apiFetch('/api/orchestrator/spontaneous', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      if (res.ok) {
        const data = await res.json();
        setSpontaneous({
          enabled: data.enabled,
          maxPerDay: data.maxPerDay,
          windowStart: data.windowStart,
          windowEnd: data.windowEnd,
          gapMinutes: data.gapMinutes,
          gapAtMax: data.gapAtMax,
        });
      }
    } catch (err) {
      console.error('Failed to update spontaneous config:', err);
    }
  }

  // New-trigger form state. Kept inline (not its own component) because
  // it's small and shares the load() refresh path. The form supports the
  // two most-used condition types — presence_state and time_window —
  // which cover the vast majority of triggers you'd want to author by
  // hand. Anything more exotic (presence_transition, routine_missing)
  // is still createable via the API directly.
  const [showNewTrigger, setShowNewTrigger] = useState(false);
  const [newTrigger, setNewTrigger] = useState({
    kind: 'impulse' as 'impulse' | 'watcher',
    label: '',
    prompt: '',
    conditionType: 'presence_state' as 'presence_state' | 'time_window' | 'agent_free',
    presenceState: 'active' as 'active' | 'idle' | 'offline',
    timeAfter: '09:00',
    timeBefore: '',
    cooldownMinutes: 120,
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  async function createTrigger() {
    if (!newTrigger.label.trim()) {
      setCreateError('Label is required');
      return;
    }
    let conditions: Record<string, unknown>[] = [];
    if (newTrigger.conditionType === 'presence_state') {
      conditions = [{ type: 'presence_state', state: newTrigger.presenceState }];
    } else if (newTrigger.conditionType === 'time_window') {
      conditions = [{
        type: 'time_window',
        after: newTrigger.timeAfter,
        ...(newTrigger.timeBefore ? { before: newTrigger.timeBefore } : {}),
      }];
    } else {
      conditions = [{ type: 'agent_free' }];
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await apiFetch('/api/orchestrator/triggers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: newTrigger.kind,
          label: newTrigger.label.trim(),
          conditions,
          prompt: newTrigger.prompt.trim() || undefined,
          cooldownMinutes: newTrigger.cooldownMinutes,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed (${res.status})`);
      }
      setShowNewTrigger(false);
      setNewTrigger((s) => ({ ...s, label: '', prompt: '' }));
      await load();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create');
    } finally {
      setCreating(false);
    }
  }

  async function cancelTrigger(id: string) {
    try {
      const res = await apiFetch(`/api/orchestrator/triggers/${id}`, { method: 'DELETE' });
      if (res.ok) setTriggers((prev) => prev.filter((t) => t.id !== id));
    } catch (err) {
      console.error('Failed to cancel trigger:', err);
    }
  }

  const sectionTitle = cn('text-[11px] font-bold uppercase tracking-[0.12em] mb-2 mt-4', colors.textMuted);

  function toggle(on: boolean, onClick: () => void) {
    return <Toggle on={on} onClick={onClick} colors={colors} />;
  }

  function promptEntry(wakeType: string): WakePromptEntry | null {
    return promptReport?.wakes.find((w) => w.wakeType === wakeType) ?? null;
  }

  // Effective-prompt panel: the exact text the orchestrator sends for this
  // wake, where it comes from, and the last real outcome from the log.
  function promptPanel(wakeType: string) {
    const entry = promptEntry(wakeType);
    if (!entry) return null;
    const outcome = promptReport?.outcomes[wakeType];
    const open = expandedPrompt === wakeType;
    const isEditing = editingPrompt === wakeType;

    return (
      <div className="mt-1.5">
        <button
          onClick={() => { setExpandedPrompt(open ? null : wakeType); setEditingPrompt(null); }}
          className="flex w-full items-center gap-1.5"
        >
          <span
            className="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider"
            style={entry.source === 'file'
              ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }
              : { background: 'rgba(127,127,127,0.15)', color: 'var(--aerie-text)' }}
          >
            {entry.source === 'file' ? 'Custom' : 'Default'}
          </span>
          {outcome && (
            <span className={cn('text-[10px]', colors.textMuted)}>
              Last: {OUTCOME_LABELS[outcome.result]} · {outcomeAge(outcome.at)}
            </span>
          )}
          <span className={cn('text-[10px] ml-auto', colors.textMuted)}>{open ? 'Hide prompt' : 'Prompt'}</span>
        </button>
        {open && (
          <div className="mt-1.5">
            {isEditing ? (
              <>
                <textarea
                  value={promptDraft}
                  onChange={(e) => setPromptDraft(e.target.value)}
                  rows={8}
                  className={cn('w-full rounded-xl border p-2 text-[11px] font-mono bg-transparent', colors.panelBorder, colors.textMain)}
                />
                <div className="flex gap-2 mt-1.5">
                  <button
                    onClick={() => savePromptOverride(wakeType)}
                    disabled={savingPrompt || !promptDraft.trim()}
                    className="rounded-md px-2.5 py-1 text-[11px] font-semibold aerie-on-accent disabled:opacity-50"
                    style={{ background: colors.accent }}
                  >
                    {savingPrompt ? 'Saving…' : 'Save (live, no restart)'}
                  </button>
                  <button onClick={() => setEditingPrompt(null)} className={cn('px-1.5 py-1 text-[11px]', colors.textMuted)}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <pre className={cn('rounded-xl border p-2 text-[10px] font-mono whitespace-pre-wrap break-words max-h-48 overflow-y-auto', colors.panelBorder, colors.textMuted)}>
                  {entry.prompt}
                </pre>
                <div className="flex gap-2 mt-1.5">
                  <button
                    onClick={() => { setEditingPrompt(wakeType); setPromptDraft(entry.prompt); }}
                    className="rounded-md px-2.5 py-1 text-[11px] font-semibold aerie-on-accent"
                    style={{ background: colors.accent }}
                  >
                    Edit
                  </button>
                  {entry.source === 'file' && (
                    <button
                      onClick={() => removePromptOverride(
                        wakeType,
                        'Remove the custom override and return this wake to its built-in default prompt?',
                      )}
                      disabled={savingPrompt}
                      className={cn('rounded-md border px-2.5 py-1 text-[11px]', colors.panelBorder, colors.textMuted)}
                    >
                      Reset to default
                    </button>
                  )}
                </div>
                {entry.source === 'file' && entry.defaultPrompt && (
                  <details className="mt-1.5">
                    <summary className={cn('text-[10px] cursor-pointer', colors.textMuted)}>Built-in default for comparison</summary>
                    <pre className={cn('mt-1 rounded-xl border p-2 text-[10px] font-mono whitespace-pre-wrap break-words max-h-40 overflow-y-auto', colors.panelBorder, colors.textMuted)}>
                      {entry.defaultPrompt}
                    </pre>
                  </details>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  /**
   * Who the bell belongs to. Unset is "Shared" and stays a real choice — the
   * build window, the treehouse and tending the familiars belong to all of
   * them, and an owned bell rings in that companion's own lane instead of
   * falling through to whichever one the thread happens to default to.
   *
   * A bell can have more than one owner. Each chip is a
   * toggle, the list keeps the order they were tapped in, and that is the order
   * the bell rings through their heads — so with more than one, each chip shows
   * its place in line.
   */
  function ownerRow(task: TaskStatus) {
    if (companions.length === 0) return null;
    const owners = (task.companion || '').split(/[\s,]+/).filter(Boolean);
    const chip = (label: string, active: boolean, onClick: () => void) => (
      <button
        key={label}
        onClick={onClick}
        className={cn('rounded-[var(--shape-chip)] border px-2 py-0.5 text-[11px] transition-colors', colors.panelBorder)}
        style={active
          ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: 'transparent' }
          : undefined}
      >
        <span className={active ? 'aerie-on-accent' : colors.textMuted}>{label}</span>
      </button>
    );
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {chip('Shared', owners.length === 0, () => patchTask(task.wakeType, { companion: null }))}
        {companions.map((c) => {
          const at = owners.indexOf(c.slug);
          const next = at >= 0 ? owners.filter((slug) => slug !== c.slug) : [...owners, c.slug];
          const label = owners.length > 1 && at >= 0 ? `${at + 1} · ${c.name}` : c.name;
          return chip(label, at >= 0, () => patchTask(task.wakeType, { companion: next.length > 0 ? next.join(',') : null }));
        })}
        {task.custom && (
          <button
            onClick={() => deleteBell(task.wakeType, task.label)}
            className={cn('ml-auto px-1.5 py-0.5 text-[11px]', colors.textMuted)}
          >
            Remove
          </button>
        )}
      </div>
    );
  }

  // Which days a bell rings: one chip a day, Sunday first, as the schedule counts them.
  function dayPicker(days: Set<number>, set: (d: Set<number>) => void) {
    return (
      <div className="flex items-center gap-1 mt-1.5" role="group" aria-label="Days it rings">
        {DAY_LETTERS.map((letter, d) => {
          const on = days.has(d);
          return (
            <button
              key={d}
              aria-pressed={on}
              aria-label={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]}
              onClick={() => { const next = new Set(days); if (on) next.delete(d); else next.add(d); set(next); }}
              className={cn('w-6 h-6 rounded-full border text-[11px] transition-colors', colors.panelBorder)}
              style={on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: 'transparent' } : undefined}
            >
              <span className={on ? 'aerie-on-accent' : colors.textMuted}>{letter}</span>
            </button>
          );
        })}
      </div>
    );
  }

  /** Start, until, how often, which days and turn-taking, for a new or a hung repeating bell. */
  function seriesFields(series: BellSeries, set: (next: BellSeries) => void) {
    const field = cn('rounded-md border px-1.5 py-0.5 text-xs bg-transparent', colors.panelBorder, colors.textMain);
    return (
      <div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <input type="time" value={series.start} onChange={(e) => set({ ...series, start: e.target.value })} className={field} aria-label="First ring" />
          <span className={colors.textMuted}>until</span>
          <input type="time" value={series.end} onChange={(e) => set({ ...series, end: e.target.value })} className={field} aria-label="Last ring" />
          <span className={colors.textMuted}>every</span>
          <input
            type="number"
            min={5}
            step={5}
            value={series.every}
            onChange={(e) => set({ ...series, every: Number(e.target.value) || 0 })}
            className={cn(field, 'w-14')}
            aria-label="Minutes between rings"
          />
          <span className={colors.textMuted}>min</span>
        </div>
        {dayPicker(new Set(series.days), (next) => set({ ...series, days: [...next].sort() }))}
        <label className={cn('flex items-center gap-1.5 mt-1.5 text-[11px]', colors.textMuted)}>
          <input type="checkbox" checked={series.rotate} onChange={(e) => set({ ...series, rotate: e.target.checked })} />
          Take turns leading
        </label>
      </div>
    );
  }

  function taskRow(task: TaskStatus) {
    return (
      <div
        key={task.wakeType}
        className={cn('rounded-xl border p-3 mb-1.5', colors.panelBg, colors.panelBorder)}
        style={{ opacity: task.enabled ? 1 : 0.55 }}
      >
        <div className="flex items-center justify-between">
          <div className="min-w-0 flex-1">
            <div className={cn('text-sm', colors.textMain)}>{task.label}</div>
            {task.series ? (
              editing === task.wakeType && seriesDraft ? (
                <div className="mt-1">
                  {seriesFields(seriesDraft, setSeriesDraft)}
                  {seriesError && <div className="text-[11px] mt-1" style={{ color: '#e85d04' }}>{seriesError}</div>}
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <button
                      onClick={() => saveSeries(task.wakeType, seriesDraft)}
                      className="rounded-md px-2 py-0.5 text-[11px] font-semibold aerie-on-accent"
                      style={{ background: colors.accent }}
                    >
                      Save
                    </button>
                    <button onClick={() => { setEditing(null); setSeriesDraft(null); setSeriesError(null); }} className={cn('px-1.5 py-0.5 text-[11px]', colors.textMuted)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => { setEditing(task.wakeType); setSeriesDraft({ ...task.series!, days: [...task.series!.days] }); setSeriesError(null); }}
                  className="text-xs mt-0.5 text-left"
                  style={{ color: colors.accentInk }}
                >
                  <span>{task.seriesText}</span>
                  <span className={cn('ml-1.5', colors.textMuted)}>{daysLabel(`* * * * ${task.series.days.join(',')}`)}{task.series.rotate ? ' · taking turns' : ''}</span>
                </button>
              )
            ) : editing === task.wakeType ? (
              <div className="mt-1">
                <div className="flex items-center gap-1.5">
                  <input
                    type="time"
                    value={editTime}
                    onChange={(e) => setEditTime(e.target.value)}
                    className={cn('rounded-md border px-1.5 py-0.5 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
                  />
                  <button
                    onClick={() => {
                      // The day field is kept: a weekdays bell stays on weekdays when its time moves.
                      patchTask(task.wakeType, { cronExpr: timeDaysToCron(editTime, editDays, task.cronExpr.trim().split(/\s+/)[4] ?? '*') });
                      setEditing(null);
                    }}
                    disabled={editDays !== null && editDays.size === 0}
                    className="rounded-md px-2 py-0.5 text-[11px] font-semibold aerie-on-accent disabled:opacity-40"
                    style={{ background: colors.accent }}
                  >
                    Save
                  </button>
                  <button onClick={() => setEditing(null)} className={cn('px-1.5 py-0.5 text-[11px]', colors.textMuted)}>
                    Cancel
                  </button>
                </div>
                {editDays && dayPicker(editDays, setEditDays)}
              </div>
            ) : (
              <button
                onClick={() => { setEditing(task.wakeType); setEditTime(cronToTime(task.cronExpr)); setEditDays(cronDays(task.cronExpr)); }}
                className="text-xs mt-0.5 text-left"
                style={{ color: colors.accentInk }}
              >
                <span className="font-mono">{cronToTime(task.cronExpr)}</span>
                <span className={cn('ml-1.5', colors.textMuted)}>{daysLabel(task.cronExpr)}</span>
              </button>
            )}
          </div>
          {toggle(task.enabled, () => patchTask(task.wakeType, { enabled: !task.enabled }))}
        </div>
        {task.category === 'wake' && ownerRow(task)}
        {promptPanel(task.wakeType)}
      </div>
    );
  }

  const wake = tasks.filter((t) => t.category === 'wake');
  const weekly = tasks.filter((t) => t.category === 'treehouse');
  const impulses = triggers.filter((t) => t.kind === 'impulse');
  const watchers = triggers.filter((t) => t.kind === 'watcher');

  return (
    <AppShell
      embedded={embedded}
      title="Orchestrator"
      icon={CalendarClock}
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
      {/* The bells' on switch, moved here from Integrations, so it sits with the bells it turns on. */}
      <IntegrationsToggles themeConfig={themeConfig} themeMode={themeMode} keys={['orchestrator']} title="Bells" />
      {loading && tasks.length === 0 ? (
        <RoomNote colors={colors}>Loading…</RoomNote>
      ) : (
        <>
          {wake.length > 0 && (
            <>
              <div className={sectionTitle} style={{ marginTop: 0 }}>Wakes</div>
              {wake.map(taskRow)}
              {newBellOpen ? (
                <div className={cn('rounded-xl border p-3 mb-1.5', colors.panelBg, colors.panelBorder)}>
                  <input
                    value={newBellName}
                    onChange={(e) => setNewBellName(e.target.value)}
                    placeholder="What to call it"
                    className={cn('w-full rounded-md border px-2 py-1 text-sm bg-transparent', colors.panelBorder, colors.textMain)}
                  />
                  <div className="flex items-center gap-1.5 mt-2">
                    <input
                      type="time"
                      value={newBellTime}
                      onChange={(e) => setNewBellTime(e.target.value)}
                      className={cn('rounded-md border px-1.5 py-0.5 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
                    />
                    <HouseSelect
                      value={newBellCompanion}
                      onChange={(e) => setNewBellCompanion(e.target.value)}
                      className={cn('rounded-md border px-1.5 py-1 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
                    >
                      <option value="">Shared</option>
                      {companions.length > 1 && <option value={ALL_OF_US}>All of us</option>}
                      {companions.map((c) => (
                        <option key={c.slug} value={c.slug}>{c.name}</option>
                      ))}
                    </HouseSelect>
                  </div>
                  <label className={cn('flex items-center gap-1.5 mt-2 text-[11px]', colors.textMuted)}>
                    <input type="checkbox" checked={newBellRepeat} onChange={(e) => setNewBellRepeat(e.target.checked)} />
                    Repeat through a stretch of time
                  </label>
                  {newBellRepeat ? (
                    <>
                      {seriesFields(
                        { start: newBellTime, end: newBellUntil, every: newBellEvery, days: [...newBellDays].sort(), rotate: newBellRotate },
                        (next) => {
                          setNewBellTime(next.start);
                          setNewBellUntil(next.end);
                          setNewBellEvery(next.every);
                          setNewBellDays(new Set(next.days));
                          setNewBellRotate(next.rotate);
                        },
                      )}
                      <div className={cn('text-[10px] mt-1 leading-snug', colors.textMuted)}>
                        The days are the ones it starts on, so a stretch past midnight belongs to the night it began. In the words below, {'{{n}}'}, {'{{total}}'}, {'{{left}}'} and {'{{time}}'} fill themselves in, and a line that starts with first:, middle: or last: only shows on that ring.
                      </div>
                    </>
                  ) : (
                    dayPicker(newBellDays, setNewBellDays)
                  )}
                  <textarea
                    value={newBellPrompt}
                    onChange={(e) => setNewBellPrompt(e.target.value)}
                    rows={4}
                    placeholder="What the bell says when it wakes them — written to them, not about them."
                    className={cn('w-full rounded-md border px-2 py-1 text-xs mt-2 bg-transparent', colors.panelBorder, colors.textMain)}
                  />
                  {newBellError && (
                    <div className="text-[11px] mt-1" style={{ color: '#dc2626' }}>{newBellError}</div>
                  )}
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      onClick={createBell}
                      disabled={newBellSaving}
                      className="rounded-md px-2.5 py-1 text-[11px] font-semibold aerie-on-accent"
                      style={{ background: colors.accent, opacity: newBellSaving ? 0.6 : 1 }}
                    >
                      {newBellSaving ? 'Hanging it…' : 'Hang the bell'}
                    </button>
                    <button
                      onClick={() => { setNewBellOpen(false); setNewBellError(null); }}
                      className={cn('px-1.5 py-1 text-[11px]', colors.textMuted)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => { setNewBellOpen(true); setNewBellError(null); }}
                  className={cn('w-full rounded-xl border border-dashed p-2.5 mb-1.5 text-xs', colors.panelBg, colors.panelBorder, colors.textMuted)}
                >
                  + New bell
                </button>
              )}
            </>
          )}
          {weekly.length > 0 && (
            <>
              <div className={sectionTitle}>Weekly</div>
              {weekly.map(taskRow)}
            </>
          )}

          {/* Spontaneous — the dice. Times are rolled daily and never shown. */}
          {spontaneous && (
            <div className={surface(colors, 'p-3 mt-3 backdrop-blur-md')}>
              <div className="flex items-center justify-between mb-2">
                <span className={cn('text-[11px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>Spontaneous</span>
                {toggle(spontaneous.enabled, () => patchSpontaneous({ enabled: !spontaneous.enabled }))}
              </div>
              {spontaneous.enabled && (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className={cn('text-[10px] uppercase tracking-wide', colors.textMuted)}>Max / day</span>
                      <input
                        type="number"
                        defaultValue={spontaneous.maxPerDay}
                        min={0}
                        max={6}
                        onBlur={(e) => {
                          const num = parseInt(e.target.value, 10);
                          if (!isNaN(num) && num >= 0 && num !== spontaneous.maxPerDay) {
                            patchSpontaneous({ maxPerDay: num });
                          }
                        }}
                        className={cn('rounded-md border px-1.5 py-1 text-xs bg-transparent w-full', colors.panelBorder, colors.textMain)}
                      />
                    </label>
                    {/* Clock times, not hour numbers: an Until earlier than
                        From is the next morning (lib/visit-window.ts). */}
                    {(['from', 'until'] as const).map((which) => {
                      const clock = clockFromWindow(spontaneous.windowStart, spontaneous.windowEnd);
                      return (
                        <label key={which} className="flex flex-col gap-1">
                          <span className={cn('text-[10px] uppercase tracking-wide', colors.textMuted)}>{which === 'from' ? 'From' : 'Until'}</span>
                          <HouseSelect
                            value={clock[which]}
                            onChange={(e) => {
                              const hour = Number(e.target.value);
                              const next = windowFromClock(which === 'from' ? hour : clock.from, which === 'until' ? hour : clock.until);
                              if (next.start !== spontaneous.windowStart || next.end !== spontaneous.windowEnd) {
                                patchSpontaneous({ windowStart: next.start, windowEnd: next.end });
                              }
                            }}
                            className={cn('rounded-md border px-1.5 py-1 text-xs bg-transparent w-full', colors.panelBorder, colors.textMain)}
                          >
                            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                          </HouseSelect>
                        </label>
                      );
                    })}
                  </div>
                  {/* Spacing, theirs: ninety minutes to start, movable
                      either way, never tighter than thirty, and closing up on its
                      own when the max is too high to fit at them setting. */}
                  {typeof spontaneous.gapMinutes === 'number' && (() => {
                    const gap = spontaneous.gapMinutes;
                    const atMax = spontaneous.gapAtMax ?? gap;
                    const step = (delta: number) => {
                      const next = Math.min(360, Math.max(30, gap + delta));
                      if (next !== gap) patchSpontaneous({ gapMinutes: next });
                    };
                    const btn = cn('h-8 w-8 shrink-0 rounded-md border text-sm leading-none flex items-center justify-center disabled:opacity-35', colors.panelBorder, colors.textMain);
                    return (
                      <div className="mt-3">
                        <span className={cn('text-[10px] uppercase tracking-wide', colors.textMuted)}>At least this far apart</span>
                        <div className="flex items-center gap-2 mt-1">
                          <button type="button" className={btn} onClick={() => step(-5)} disabled={gap <= 30} aria-label="Closer together">−</button>
                          <span className={cn('flex-1 text-center text-xs tabular-nums', colors.textMain)}>{gapLabel(gap)}</span>
                          <button type="button" className={btn} onClick={() => step(5)} disabled={gap >= 360} aria-label="Further apart">+</button>
                        </div>
                        {atMax < gap && (
                          <p className={cn('text-[10px] mt-1.5', colors.textMuted)}>
                            With up to {spontaneous.maxPerDay} a day, they close up to {gapLabel(atMax)} so they all fit.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  <p className={cn('text-[10px] mt-2', colors.textMuted)}>
                    {windowSentence(spontaneous.windowStart, spontaneous.windowEnd)}, between none and Max a day at random times. The dice roll daily; nobody sees the times.
                  </p>
                </>
              )}
              {promptPanel('spontaneous')}
            </div>
          )}

          {/* Home thread — where a wake with no room of its own lands. The
              endpoints for this shipped long before any way to reach them. */}
          <div className={surface(colors, 'p-3 mt-3 backdrop-blur-md')}>
            <div className={cn('text-[11px] font-bold uppercase tracking-[0.12em] mb-2', colors.textMuted)}>Home thread</div>
            <HouseSelect
              value={wakeThreadId ?? ''}
              onChange={(e) => saveWakeThread(e.target.value || null)}
              className={cn('w-full rounded-lg border px-2.5 py-2 text-sm bg-transparent', colors.panelBorder, colors.textMain)}
            >
              <option value="">Today's daily thread</option>
              {threadChoices.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </HouseSelect>
            <p className={cn('text-[10px] mt-2', colors.textMuted)}>
              A wake speaks in the conversation that is currently active. When none is, it uses this one. Left unset, it falls back to today's daily thread.
            </p>
          </div>

          {/* Failsafe */}
          {failsafe && (
            <div className={surface(colors, 'p-3 mt-3 backdrop-blur-md')}>
              <div className="flex items-center justify-between mb-2">
                <span className={cn('text-[11px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>Failsafe</span>
                {toggle(failsafe.enabled, () => patchFailsafe({ enabled: !failsafe.enabled }))}
              </div>
              {failsafe.enabled && (
                <div className="grid grid-cols-3 gap-2">
                  {(['gentle', 'concerned', 'emergency'] as const).map((field) => (
                    <label key={field} className="flex flex-col gap-1">
                      <span className={cn('text-[10px] uppercase tracking-wide capitalize', colors.textMuted)}>{field}</span>
                      <input
                        type="number"
                        defaultValue={failsafe[field]}
                        min={1}
                        onBlur={(e) => {
                          const num = parseInt(e.target.value, 10);
                          if (!isNaN(num) && num > 0 && num !== failsafe[field]) {
                            patchFailsafe({ [field]: num });
                          }
                        }}
                        className={cn('rounded-md border px-1.5 py-1 text-xs bg-transparent w-full', colors.panelBorder, colors.textMain)}
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Triggers */}
          <div className={surface(colors, 'p-3 mt-3 backdrop-blur-md')}>
            <div className="flex items-center justify-between mb-2">
              <span className={cn('text-[11px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>Triggers</span>
              <button
                onClick={() => setShowNewTrigger((s) => !s)}
                className={cn('flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold uppercase tracking-wider', colors.panelBorder)}
                style={{ color: colors.accentInk, borderColor: colors.accent }}
              >
                <Plus size={11} />
                {showNewTrigger ? 'Cancel' : 'New'}
              </button>
            </div>

          {showNewTrigger && (
            <div className="space-y-2 mb-3">
              <div className="grid grid-cols-2 gap-2">
                {(['impulse', 'watcher'] as const).map((k) => (
                  <button
                    key={k}
                    onClick={() => setNewTrigger((s) => ({ ...s, kind: k }))}
                    className="rounded-[var(--shape-chip)] border px-2 py-1 text-xs"
                    style={newTrigger.kind === k
                      ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: colors.accent }
                      : { color: 'var(--aerie-text)' }}
                  >
                    {k === 'impulse' ? 'Impulse (one-shot)' : 'Watcher (recurring)'}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={newTrigger.label}
                onChange={(e) => setNewTrigger((s) => ({ ...s, label: e.target.value }))}
                placeholder="Label (e.g. Morning nudge)"
                className={cn('w-full rounded-md border px-2 py-1.5 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
              />
              <textarea
                value={newTrigger.prompt}
                onChange={(e) => setNewTrigger((s) => ({ ...s, prompt: e.target.value }))}
                placeholder="Prompt the companion gets when this fires (optional)"
                rows={2}
                className={cn('w-full rounded-md border px-2 py-1.5 text-xs bg-transparent resize-none', colors.panelBorder, colors.textMain)}
              />
              <div className="grid grid-cols-3 gap-1.5">
                {(['presence_state', 'time_window', 'agent_free'] as const).map((c) => (
                  <button
                    key={c}
                    onClick={() => setNewTrigger((s) => ({ ...s, conditionType: c }))}
                    className="rounded-[var(--shape-chip)] border px-1 py-1 text-[10px]"
                    style={newTrigger.conditionType === c
                      ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: colors.accent }
                      : { color: 'var(--aerie-text)' }}
                  >
                    {c === 'presence_state' ? 'Presence' : c === 'time_window' ? 'Time' : 'Free'}
                  </button>
                ))}
              </div>
              {newTrigger.conditionType === 'presence_state' && (
                <div className="grid grid-cols-3 gap-1.5">
                  {(['active', 'idle', 'offline'] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => setNewTrigger((s) => ({ ...s, presenceState: p }))}
                      className="rounded-[var(--shape-chip)] border px-1 py-1 text-[10px] capitalize"
                      style={newTrigger.presenceState === p
                        ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: colors.accent }
                        : { color: 'var(--aerie-text)' }}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              )}
              {newTrigger.conditionType === 'time_window' && (
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={newTrigger.timeAfter}
                    onChange={(e) => setNewTrigger((s) => ({ ...s, timeAfter: e.target.value }))}
                    className={cn('flex-1 rounded-md border px-2 py-1 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
                  />
                  <span className={cn('text-[10px]', colors.textMuted)}>to</span>
                  <input
                    type="time"
                    value={newTrigger.timeBefore}
                    onChange={(e) => setNewTrigger((s) => ({ ...s, timeBefore: e.target.value }))}
                    placeholder="optional"
                    className={cn('flex-1 rounded-md border px-2 py-1 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
                  />
                </div>
              )}
              {newTrigger.kind === 'watcher' && (
                <div className="flex items-center gap-2">
                  <span className={cn('text-[10px]', colors.textMuted)}>Cooldown (min):</span>
                  <input
                    type="number"
                    min={1}
                    value={newTrigger.cooldownMinutes}
                    onChange={(e) => setNewTrigger((s) => ({ ...s, cooldownMinutes: parseInt(e.target.value, 10) || 120 }))}
                    className={cn('w-20 rounded-md border px-2 py-1 text-xs bg-transparent', colors.panelBorder, colors.textMain)}
                  />
                </div>
              )}
              {createError && <p className="text-[10px]" style={{ color: colors.accentInk, opacity: 0.8 }}>{createError}</p>}
              <button
                onClick={createTrigger}
                disabled={creating || !newTrigger.label.trim()}
                className="w-full rounded-md px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
              >
                {creating ? <Loader2 size={11} className="animate-spin inline" /> : 'Create trigger'}
              </button>
            </div>
          )}

          {impulses.length === 0 && watchers.length === 0 ? (
            <div className={cn('text-xs py-2', colors.textMuted)}>No active triggers</div>
          ) : (
            <div className="space-y-1.5">
            {[...impulses, ...watchers].map((trigger) => (
              <div
                key={trigger.id}
                className={cn('flex items-start justify-between gap-2 rounded-xl border p-3', colors.panelBorder)}
              >
                <div className="min-w-0 flex-1">
                  <div className={cn('text-sm', colors.textMain)}>{trigger.label}</div>
                  <div className={cn('text-[11px] mt-0.5', colors.textMuted)}>{renderConditions(trigger.conditions)}</div>
                  {trigger.kind === 'watcher' && (
                    <div className={cn('text-[10px] font-mono mt-0.5', colors.textMuted)}>
                      Fired {trigger.fire_count}× · Cooldown {trigger.cooldown_minutes}min
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={cn('rounded-[var(--shape-control)] px-1.5 py-0.5 text-[10px] uppercase', colors.textMuted)} style={{ background: 'rgba(127,127,127,0.15)' }}>
                    {trigger.status}
                  </span>
                  {(trigger.status === 'pending' || trigger.status === 'waiting' || trigger.status === 'fired') && (
                    <button
                      onClick={() => cancelTrigger(trigger.id)}
                      className={cn('rounded-md p-1 hover:opacity-70', colors.textMuted)}
                      title={trigger.status === 'fired' ? 'Clear' : 'Cancel'}
                      aria-label={trigger.status === 'fired' ? `Clear ${trigger.label}` : `Cancel ${trigger.label}`}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
            </div>
          )}
          </div>

          {/* Other wake prompts — failsafe tiers and the manual wake */}
          {promptReport && (
            <div className={surface(colors, 'p-3 mt-3 backdrop-blur-md')}>
              <div className={cn('text-[11px] font-bold uppercase tracking-[0.12em] mb-1', colors.textMuted)}>Other prompts</div>
              {promptReport.wakes
                .filter((w) => !w.scheduled && w.wakeType !== 'spontaneous')
                .sort((a, b) => a.wakeType.localeCompare(b.wakeType))
                .map((w) => (
                  <div key={w.wakeType} className="py-1">
                    <div className={cn('text-xs font-mono', colors.textMain)}>{w.wakeType}</div>
                    {promptPanel(w.wakeType)}
                  </div>
                ))}
            </div>
          )}

          {/* Leftover file sections no wake actually reads */}
          {promptReport && promptReport.unusedSections.length > 0 && (
            <div className={surface(colors, 'p-3 mt-3 backdrop-blur-md')}>
              <div className={cn('text-[11px] font-bold uppercase tracking-[0.12em] mb-1', colors.textMuted)}>Unused sections</div>
              <p className={cn('text-[10px] mb-2', colors.textMuted)}>
                These sections exist in the wake prompts file but no scheduled wake reads them — usually leftovers from an older design.
              </p>
              <div className="space-y-1.5">
                {promptReport.unusedSections.map((s) => (
                  <div key={s.key} className={cn('rounded-xl border p-2.5', colors.panelBorder)}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('text-xs font-mono', colors.textMain)}>{s.key}</span>
                      <button
                        onClick={() => removePromptOverride(s.key, `Delete the unused "${s.key}" section from the wake prompts file?`)}
                        disabled={savingPrompt}
                        className={cn('rounded-md border px-2 py-0.5 text-[10px]', colors.panelBorder, colors.textMuted)}
                      >
                        Delete
                      </button>
                    </div>
                    <pre className={cn('mt-1 text-[10px] font-mono whitespace-pre-wrap break-words max-h-24 overflow-y-auto', colors.textMuted)}>
                      {s.body}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
