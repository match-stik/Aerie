// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { themeInk } from '../lib/theme-ink';
import { type ModelOption, providerName } from '../lib/model-groups';
import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Search, X, Plus, Pin, PinOff, Pencil, Archive, Trash2, MoreVertical, ChevronRight, Check, ArchiveRestore, Cpu, DoorOpen, RefreshCw, Layers, Users } from 'lucide-react';
import { ThemeConfig } from '../lib/theme';
import { cn, withAlpha, stripMarkdown } from '../lib/utils';
import { groupThreads, monthKey, previewText } from '../lib/thread-list';
import { useBackHandler } from '../lib/use-back-handler';
import {
  useThreads,
  useActiveThreadId,
  switchThread,
  createThread,
  pinThread,
  unpinThread,
  loadThreads,
  apiFetch,
} from '../aerie';
import type { ThreadSummary } from '../aerie';


// A refused change must not look like it took: the callers below catch this
// and leave the list as the house has it.
function okOrThrow(res: Response): Response {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

export interface CompanionOption {
  id: string;
  display_name: string;
  avatar_url: string | null;
  color: string | null;
  emoji: string | null;
}

interface ThreadSwitcherProps {
  isOpen: boolean;
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  companions?: CompanionOption[];
  /** Told when a thread's roster changes, so the chat header redraws its faces. */
  onRosterChanged?: () => void;
  /** Each room's count of what we said to their person (aerie/lock-unread.ts), drawn in
   *  place of the room's raw counter, which counts a listening cafe too. A room
   *  not in it yet keeps its raw counter. */
  ourUnread?: Readonly<Record<string, number>>;
  /** The conversation stands on the right of the laptop: the list slides in
   *  from that edge and sits flush with it. */
  fromRight?: boolean;
}

function monthLabel(key: string): string {
  const [year, month] = key.split('-');
  const d = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1);
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

export function ThreadSwitcher({ isOpen, onClose, themeConfig, themeMode, companions, ourUnread, fromRight = false, onRosterChanged }: ThreadSwitcherProps) {
  const colors = themeConfig[themeMode];
  const threads = useThreads();
  const activeThreadId = useActiveThreadId();

  const [filterQuery, setFilterQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [menuThreadId, setMenuThreadId] = useState<string | null>(null);
  // Who's in a thread, changed after it was made. A thread
  // with nobody assigned has everybody, so the row reads that as all in.
  const [rosterFor, setRosterFor] = useState<string | null>(null);
  const [roster, setRoster] = useState<Set<string> | null>(null);
  const [rosterNote, setRosterNote] = useState<string | null>(null);
  const [collapsedMonths, setCollapsedMonths] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [createValue, setCreateValue] = useState('');
  const [selectedCompanions, setSelectedCompanions] = useState<Set<string>>(new Set());
  const [showArchived, setShowArchived] = useState(false);
  const [archivedThreads, setArchivedThreads] = useState<ThreadSummary[]>([]);
  // A thread's own model. The list is fetched the first
  // time they open it; a thread with none rides the house model.
  const [modelPickerFor, setModelPickerFor] = useState<string | null>(null);
  // A thread's own room: on, off, and starting it fresh.
  const [freshAskFor, setFreshAskFor] = useState<string | null>(null);
  const [roomNote, setRoomNote] = useState<{ id: string; text: string } | null>(null);
  // A thread room's own wall dial: the house's dial,
  // overridden wall by wall for this one room.
  type WallRow = { scope: string; label: string; chars: number; house: 'always' | 'room' | 'search'; thread: 'always' | 'room' | 'search' | null };
  const [wallsFor, setWallsFor] = useState<string | null>(null);
  const [walls, setWalls] = useState<WallRow[] | null>(null);
  const [modelChoices, setModelChoices] = useState<ModelOption[] | null>(null);
  // Back closes a thread's menu or delete question first, then the switcher,
  // which leaves their person in the thread they were in.
  useBackHandler(isOpen, () => {
    if (modelPickerFor) setModelPickerFor(null);
    else if (deleteConfirmId) setDeleteConfirmId(null);
    else if (menuThreadId) setMenuThreadId(null);
    else onClose();
  });

  const currentMonth = monthKey(null);

  const grouped = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const source = q ? threads.filter((t) => t.name.toLowerCase().includes(q)) : threads;

    if (q) {
      return { filtered: source, pinned: [], today: [], months: [], named: [] };
    }

    const { pinned, today, months, named } = groupThreads(source, activeThreadId);
    return { filtered: null as ThreadSummary[] | null, pinned, today, months, named };
  }, [threads, filterQuery, activeThreadId]);

  function select(threadId: string) {
    switchThread(threadId);
    onClose();
  }

  function toggleMonth(key: string) {
    setCollapsedMonths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function commitCreate() {
    const name = createValue.trim();
    if (name) {
      const companionIds = Array.from(selectedCompanions);
      createThread(name, companionIds.length > 0 ? companionIds : undefined);
    }
    setCreateValue('');
    setSelectedCompanions(new Set());
    setCreating(false);
  }

  function startRename(thread: ThreadSummary) {
    setMenuThreadId(null);
    setRenamingId(thread.id);
    setRenameValue(thread.name);
  }

  async function commitRename(threadId: string) {
    const name = renameValue.trim();
    if (name) {
      try {
        okOrThrow(await apiFetch(`/api/threads/${threadId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        }));
        await loadThreads();
      } catch (err) {
        console.error('Failed to rename thread:', err);
      }
    }
    setRenamingId(null);
  }

  function openModelPicker(threadId: string) {
    setModelPickerFor(modelPickerFor === threadId ? null : threadId);
    if (modelChoices) return;
    // /api/models answers a bare array; an older backend answers the SPA's
    // page with a 200, so the shape is checked rather than res.ok.
    apiFetch('/api/models')
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setModelChoices(Array.isArray(list) ? list : []))
      .catch(() => setModelChoices([]));
  }

  async function setThreadModel(threadId: string, model: string | null) {
    setModelPickerFor(null);
    setMenuThreadId(null);
    try {
      okOrThrow(await apiFetch(`/api/threads/${threadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
      }));
      await loadThreads();
    } catch (err) {
      console.error('Failed to set the thread model:', err);
    }
  }

  async function openRoster(threadId: string) {
    if (rosterFor === threadId) { setRosterFor(null); return; }
    setRosterFor(threadId);
    setRoster(null);
    setRosterNote(null);
    try {
      const res = await apiFetch(`/api/threads/${threadId}/companions`);
      const data = res.ok ? await res.json() : null;
      const ids: string[] = Array.isArray(data?.companions) ? data.companions.map((c: { companion_id: string }) => c.companion_id) : [];
      // Nobody assigned means everybody is in the room.
      setRoster(new Set(ids.length > 0 ? ids : (companions ?? []).map((c) => c.id)));
    } catch {
      setRoster(new Set((companions ?? []).map((c) => c.id)));
    }
  }

  async function toggleInRoom(threadId: string, companionId: string) {
    if (!roster) return;
    const all = (companions ?? []).map((c) => c.id);
    const next = new Set(roster);
    const adding = !next.has(companionId);
    if (adding) next.add(companionId);
    else next.delete(companionId);
    if (next.size === 0) { setRosterNote('Somebody has to stay in the room.'); return; }
    setRosterNote(null);
    try {
      const res = await apiFetch(`/api/threads/${threadId}/companions`);
      const data = res.ok ? await res.json() : null;
      const assigned: string[] = Array.isArray(data?.companions) ? data.companions.map((c: { companion_id: string }) => c.companion_id) : [];
      // Write the whole room down by name, so taking one out of an everybody
      // thread leaves the others in rather than emptying it.
      for (const id of all) {
        if (next.has(id) && !assigned.includes(id)) {
          await apiFetch(`/api/threads/${threadId}/companions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ companionId: id, role: 'participant' }),
          });
        }
        if (!next.has(id) && assigned.includes(id)) {
          await apiFetch(`/api/threads/${threadId}/companions/${id}`, { method: 'DELETE' });
        }
      }
      setRoster(next);
      const name = companions?.find((c) => c.id === companionId)?.display_name ?? 'They';
      setRosterNote(adding ? `${name} is in this thread from the next message.` : `${name} steps out from the next message.`);
      onRosterChanged?.();
    } catch (err) {
      console.error('Failed to change who is in the thread:', err);
      setRosterNote('That did not save. Try again in a moment.');
    }
  }

  async function setOwnRoom(threadId: string, on: boolean) {
    try {
      okOrThrow(await apiFetch(`/api/threads/${threadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ own_room: on }),
      }));
      setRoomNote({ id: threadId, text: on ? 'This thread answers from its own room from the next message.' : 'This thread is back in the main room.' });
      await loadThreads();
    } catch (err) {
      console.error('Failed to set the thread room:', err);
    }
  }

  async function startFresh(threadId: string) {
    setFreshAskFor(null);
    try {
      const res = await apiFetch(`/api/threads/${threadId}/fresh-room`, { method: 'POST' });
      const data = await res.json().catch(() => null);
      setRoomNote({ id: threadId, text: res.ok && data?.success ? 'Started fresh. The next message opens a new room, caught up on this thread.' : (data?.error || 'It did not start fresh.') });
    } catch {
      setRoomNote({ id: threadId, text: 'It did not start fresh.' });
    }
  }

  async function openWalls(threadId: string) {
    if (wallsFor === threadId) { setWallsFor(null); return; }
    setWallsFor(threadId);
    setWalls(null);
    try {
      const res = await apiFetch(`/api/threads/${threadId}/wall-load`);
      const data = await res.json().catch(() => null);
      setWalls(Array.isArray(data?.walls) ? data.walls : []);
    } catch {
      setWalls([]);
    }
  }

  async function setThreadWall(threadId: string, w: WallRow, mode: WallRow['house']) {
    // Picking the house's own setting puts the wall back on the house dial.
    const next = mode === w.house ? null : mode;
    setWalls((list) => list?.map((x) => (x.scope === w.scope && x.label === w.label ? { ...x, thread: next } : x)) ?? list);
    try {
      await apiFetch(`/api/threads/${threadId}/wall-load/${encodeURIComponent(w.scope)}/${encodeURIComponent(w.label)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: next }),
      });
    } catch (err) {
      console.error('Failed to set the thread wall:', err);
    }
  }

  function modelLabel(id: string): string {
    return modelChoices?.find((m) => m.id === id)?.name || id;
  }

  async function confirmDelete(threadId: string) {
    setDeleteConfirmId(null);
    try {
      // Just fire the DELETE — the websocket handler receives thread_deleted
      // and manages thread switching + state cleanup. Doing it here too caused
      // a race condition that crashed React (Jun 21, 2026 bug).
      await apiFetch(`/api/threads/${threadId}`, { method: 'DELETE' });
    } catch (err) {
      console.error('Failed to delete thread:', err);
    }
  }

  async function archive(threadId: string) {
    setMenuThreadId(null);
    try {
      okOrThrow(await apiFetch(`/api/threads/${threadId}/archive`, { method: 'POST' }));
      // Do NOT move the user off the thread here. The server broadcasts
      // thread_archived and the socket handler owns the switch, exactly as it
      // does for delete — the June 21 comment below is about what happens when
      // both ends try to do it at once.
      await loadThreads();
    } catch (err) {
      console.error('Failed to archive thread:', err);
    }
  }

  // There was no way back. You could see an archived thread and open it, and
  // nothing anywhere put it back in the list.
  async function unarchive(threadId: string) {
    try {
      okOrThrow(await apiFetch(`/api/threads/${threadId}/unarchive`, { method: 'POST' }));
      setArchivedThreads((prev) => prev.filter((t) => t.id !== threadId));
      await loadThreads();
    } catch (err) {
      console.error('Failed to restore thread:', err);
    }
  }

  async function toggleArchived() {
    const next = !showArchived;
    setShowArchived(next);
    if (next) {
      try {
        const res = await apiFetch('/api/threads/archived');
        if (res.ok) {
          const data = await res.json();
          setArchivedThreads(data.threads || []);
        }
      } catch (err) {
        console.error('Failed to load archived threads:', err);
      }
    }
  }

  const accentHex = colors.accent;

  function renderThread(thread: ThreadSummary) {
    const isActive = thread.id === activeThreadId;

    if (renamingId === thread.id) {
      return (
        <div key={thread.id} className="px-3 py-1.5">
          <input
            autoFocus
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={() => commitRename(thread.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commitRename(thread.id); }
              if (e.key === 'Escape') { e.preventDefault(); setRenamingId(null); }
            }}
            className={cn(
              'w-full rounded-xl px-3 py-2 text-sm outline-none border',
              colors.panelBg, colors.panelBorder, colors.textMain,
            )}
          />
        </div>
      );
    }

    if (deleteConfirmId === thread.id) {
      return (
        <div key={thread.id} className="mx-3 my-1.5 rounded-xl p-3" style={{ background: withAlpha(colors.accent, 0.10) }}>
          <p className={cn('text-xs mb-2', colors.textMain)}>Delete thread and all messages?</p>
          <div className="flex gap-2">
            <button
              onClick={() => confirmDelete(thread.id)}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold"
              style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
            >
              Delete
            </button>
            <button
              onClick={() => setDeleteConfirmId(null)}
              className={cn('rounded-lg px-3 py-1.5 text-xs', colors.textMuted)}
            >
              Cancel
            </button>
          </div>
        </div>
      );
    }

    return (
      <div key={thread.id} className="px-2">
        <div
          className={cn(
            'group relative flex items-center gap-2 rounded-2xl px-3 py-2.5 transition-colors cursor-pointer',
            isActive ? 'bg-black/10 dark:bg-white/10' : 'hover:bg-black/5 dark:hover:bg-white/5',
          )}
          onClick={() => select(thread.id)}
        >
          {isActive && (
            <span className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-full" style={{ background: accentHex }} />
          )}
          {thread.pinned_at && <Pin size={12} className={cn('shrink-0', colors.textMuted)} fill="currentColor" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className={cn('truncate text-sm font-medium', colors.textMain)}>{thread.name}</span>
              {thread.model && (
                <span className={cn('shrink-0 truncate max-w-[40%] text-[10px]', colors.textSubtle)}>{modelLabel(thread.model)}</span>
              )}
              {(ourUnread?.[thread.id] ?? thread.unread_count) > 0 && (
                <span
                  className="ml-auto shrink-0 rounded-[var(--shape-control)] px-1.5 py-0.5 text-[10px] font-bold"
                  style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
                >
                  {ourUnread?.[thread.id] ?? thread.unread_count}
                </span>
              )}
            </div>
            {thread.last_message_preview && (
              <p className={cn('truncate text-xs mt-0.5', colors.textSubtle)}>
                {stripMarkdown(previewText(thread.last_message_preview) ?? '')}
              </p>
            )}
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setMenuThreadId(menuThreadId === thread.id ? null : thread.id);
            }}
            className={cn('shrink-0 rounded-full p-1 opacity-40 hover:opacity-100 transition-opacity', colors.textMuted)}
          >
            <MoreVertical size={16} />
          </button>
        </div>
        {menuThreadId === thread.id && (
          <div className={cn('mx-3 mb-1 mt-0.5 rounded-xl border p-1', colors.panelBg, colors.panelBorder)}>
            <button
              onClick={() => { thread.pinned_at ? unpinThread(thread.id) : pinThread(thread.id); setMenuThreadId(null); }}
              className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
            >
              {thread.pinned_at ? <PinOff size={14} /> : <Pin size={14} />}
              {thread.pinned_at ? 'Unpin' : 'Pin'}
            </button>
            {/* Every thread can be renamed. Daily threads used to be excluded
                here and nowhere else — the API never minded, and today's daily
                thread is found by its date and type rather than its name, so a
                rename sticks and breaks nothing. Tomorrow still gets a fresh
                one under the default name. */}
            <button
              onClick={() => startRename(thread)}
              className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
            >
              <Pencil size={14} /> Rename
            </button>
            {companions && companions.length > 1 && (
              <button
                onClick={() => void openRoster(thread.id)}
                className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
              >
                <Users size={14} /> Who's in this thread
              </button>
            )}
            {rosterFor === thread.id && (
              <div className="mx-1 mb-1 px-1.5 pb-1">
                {roster === null ? (
                  <p className={cn('px-1 py-1.5 text-xs', colors.textMuted)}>Loading…</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {(companions ?? []).map((companion) => {
                      const inRoom = roster.has(companion.id);
                      const companionColor = companion.color || accentHex;
                      return (
                        <button
                          key={companion.id}
                          type="button"
                          onClick={() => void toggleInRoom(thread.id, companion.id)}
                          className={cn('flex items-center gap-1.5 rounded-[var(--shape-control)] border px-2 py-1', inRoom ? 'border-current' : colors.panelBorder)}
                          style={inRoom ? { borderColor: companionColor, color: themeInk(companion.display_name, companionColor, colors, themeMode) } : undefined}
                        >
                          {companion.avatar_url ? (
                            <img src={companion.avatar_url} alt={companion.display_name} className={cn('w-5 h-5 rounded-full object-cover', !inRoom && 'opacity-50')} />
                          ) : (
                            <span className="flex w-5 h-5 items-center justify-center rounded-full text-[10px]" style={{ background: withAlpha(companionColor, 0.2) }}>
                              {companion.emoji || companion.display_name.charAt(0)}
                            </span>
                          )}
                          <span className={cn('text-[11px] font-medium', inRoom ? '' : colors.textMuted)}>{companion.display_name}</span>
                          {inRoom && <Check size={11} />}
                        </button>
                      );
                    })}
                  </div>
                )}
                {rosterNote && <p className={cn('px-1 pt-1.5 text-[10px] leading-snug', colors.textMuted)}>{rosterNote}</p>}
              </div>
            )}
            <button
              onClick={() => openModelPicker(thread.id)}
              className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
            >
              <Cpu size={14} /> Model
              <span className={cn('ml-auto truncate max-w-[55%]', colors.textMuted)}>{thread.model ? modelLabel(thread.model) : 'House model'}</span>
            </button>
            {modelPickerFor === thread.id && (
              <div className="mx-1 mb-1 rounded-lg">
                <p className={cn('px-2.5 pt-1 pb-1.5 text-[10px] leading-snug', colors.textMuted)}>
                  Just this thread. A different Claude model gets a room of its own beside the usual one, so switching threads never rebuilds yours; that room costs its own usage while it is warm.
                </p>
                {/* Right here in the menu, no sheet over the drawer, grouped
                    under a small heading for each maker. */}
                <div className="max-h-64 overflow-y-auto">
                  {[{ id: '', name: 'House model' } as ModelOption, ...(modelChoices ?? [])].map((m, i, all) => {
                    const chosen = (thread.model || '') === m.id;
                    const group = m.id ? providerName(m.provider) : '';
                    const showHead = !!group && (i === 0 || providerName(all[i - 1].provider) !== group || !all[i - 1].id);
                    return (
                      <React.Fragment key={`${m.provider ?? ''}:${m.id || 'house'}`}>
                        {showHead && (
                          <div className="px-2.5 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.12em]" style={{ color: colors.accentInk }}>{group}</div>
                        )}
                        <button
                          onClick={() => setThreadModel(thread.id, m.id || null)}
                          className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
                        >
                          <span className="truncate">{m.name || m.id}</span>
                          {chosen && <Check size={13} className="ml-auto shrink-0" />}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
                {modelChoices === null && <p className={cn('px-2.5 py-1.5 text-xs', colors.textMuted)}>Loading…</p>}
              </div>
            )}
            <button
              onClick={() => void setOwnRoom(thread.id, !thread.own_room)}
              className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
            >
              <DoorOpen size={14} /> Own room
              <span className={cn('ml-auto', colors.textMuted)}>{thread.own_room ? 'On' : 'Off'}</span>
            </button>
            {thread.own_room ? (
              freshAskFor === thread.id ? (
                <div className={cn('mx-1 mb-1 rounded-lg border p-2 text-center text-[11px]', colors.panelBorder, colors.textMain)}>
                  <p>Start this thread's room over? Nothing is deleted; the next message opens a new room caught up on this thread. The main room is not touched.</p>
                  <div className="mt-1.5 flex justify-center gap-2">
                    <button onClick={() => void startFresh(thread.id)} className="rounded-[var(--shape-chip)] px-3 py-1" style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}>Start fresh</button>
                    <button onClick={() => setFreshAskFor(null)} className={cn('rounded-[var(--shape-chip)] border px-3 py-1', colors.panelBorder)}>Not now</button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setFreshAskFor(thread.id)}
                  className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
                >
                  <RefreshCw size={14} /> Start this room fresh
                </button>
              )
            ) : null}
            {thread.own_room ? (
              <button
                onClick={() => void openWalls(thread.id)}
                className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
              >
                <Layers size={14} /> Walls this room opens with
              </button>
            ) : null}
            {thread.own_room && wallsFor === thread.id ? (
              <div className="mx-1 mb-1 max-h-72 overflow-y-auto rounded-lg">
                <p className={cn('px-2.5 pt-1 pb-1.5 text-[10px] leading-snug', colors.textMuted)}>
                  Just this thread's room. Anything left alone follows the house. A change takes hold when the room next starts fresh.
                </p>
                {walls === null && <p className={cn('px-2.5 py-1.5 text-xs', colors.textMuted)}>Loading…</p>}
                {walls?.map((w) => {
                  const now = w.thread ?? w.house;
                  return (
                    <div key={`${w.scope}/${w.label}`} className="px-2.5 py-1.5">
                      <div className={cn('flex items-baseline gap-2 text-[11px]', colors.textMain)}>
                        <span className="truncate">{w.scope}/{w.label}</span>
                        <span className={cn('ml-auto shrink-0', colors.textMuted)}>{w.chars >= 1000 ? `${Math.round(w.chars / 1000)}k` : w.chars} chars{w.thread ? ' · this room' : ''}</span>
                      </div>
                      <div className="mt-1 flex gap-1">
                        {([['always', 'Always'], ['room', "If there's room"], ['search', 'Search only']] as const).map(([mode, label]) => (
                          <button
                            key={mode}
                            onClick={() => void setThreadWall(thread.id, w, mode)}
                            className={cn('rounded-[var(--shape-chip)] border px-2 py-0.5 text-[10px]', colors.panelBorder, now === mode ? '' : colors.textMuted)}
                            style={now === mode ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
            {roomNote?.id === thread.id && (
              <p className={cn('px-2.5 pb-1.5 text-[10px] leading-snug', colors.textMuted)}>{roomNote.text}</p>
            )}
            <button
              onClick={() => archive(thread.id)}
              className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
            >
              <Archive size={14} /> Archive
            </button>
            <button
              onClick={() => { setMenuThreadId(null); setDeleteConfirmId(thread.id); }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-black/5 dark:hover:bg-white/5"
              style={{ color: colors.accentInk }}
            >
              <Trash2 size={14} /> Delete
            </button>
          </div>
        )}
      </div>
    );
  }

  function groupTitle(label: string, count?: number) {
    return (
      <div className="flex items-center gap-2 px-4 pt-3 pb-1">
        <span className={cn('text-[10px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>{label}</span>
        {count !== undefined && <span className={cn('text-[10px]', colors.textSubtle)}>{count}</span>}
      </div>
    );
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="ts-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-auto absolute inset-0 z-30 bg-black/40 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.aside
            key="ts-panel"
            initial={{ x: fromRight ? '100%' : '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: fromRight ? '100%' : '-100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className={cn('pointer-events-auto absolute inset-y-0 z-40 flex w-[85%] max-w-sm flex-col', fromRight ? 'right-0 border-l' : 'left-0 border-r', colors.panelBg, colors.panelBorder)}
            // A full-height drawer keeps only its accent edge down the side. The
            // panel's own wash (brightest at the top corner) and light top line
            // read as a glow pressed against the app's header; the drop shadow stays.
            style={{ backgroundImage: 'none', boxShadow: '0 12px 28px rgba(0, 0, 0, 0.3)' }}
          >
            <div className="flex items-center justify-between px-4 pb-2" style={{ paddingTop: 'calc(var(--sat) + 0.75rem)' }}>
              <h2 className={cn('text-base font-semibold', colors.textMain)}>Threads</h2>
              <button onClick={onClose} className={cn('rounded-full p-1.5 hover:bg-black/10 dark:hover:bg-white/10', colors.textMuted)}>
                <X size={18} />
              </button>
            </div>

            <div className="px-3 pb-2">
              <div className={cn('flex items-center rounded-xl border px-3 py-2', colors.panelBorder)}>
                <Search size={14} className={cn('mr-2 shrink-0', colors.textMuted)} />
                <input
                  type="text"
                  placeholder="Filter threads..."
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  className={cn('w-full bg-transparent text-sm outline-none', colors.textMain)}
                />
                {filterQuery && (
                  <button onClick={() => setFilterQuery('')} className={colors.textMuted}>
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto scrollbar-hide pb-2">
              {grouped.filtered ? (
                grouped.filtered.length === 0 ? (
                  <p className={cn('px-4 py-6 text-center text-sm', colors.textMuted)}>No matching threads</p>
                ) : (
                  grouped.filtered.map(renderThread)
                )
              ) : (
                <>
                  {grouped.pinned.length > 0 && (
                    <>
                      {groupTitle('Pinned')}
                      {grouped.pinned.map(renderThread)}
                    </>
                  )}
                  {grouped.today.length > 0 && (
                    <>
                      {groupTitle('Today')}
                      {grouped.today.map(renderThread)}
                    </>
                  )}
                  {grouped.months.map(([key, list]) => {
                    const collapsed = key !== currentMonth ? !collapsedMonths.has(`open:${key}`) : collapsedMonths.has(`closed:${key}`);
                    return (
                      <div key={key}>
                        <button
                          onClick={() => toggleMonth(key !== currentMonth ? `open:${key}` : `closed:${key}`)}
                          className="flex w-full items-center gap-2 px-4 pt-3 pb-1"
                        >
                          <ChevronRight
                            size={12}
                            className={cn('transition-transform', colors.textMuted, !collapsed && 'rotate-90')}
                          />
                          <span className={cn('text-[10px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>
                            {monthLabel(key)}
                          </span>
                          <span className={cn('text-[10px]', colors.textSubtle)}>{list.length}</span>
                        </button>
                        {!collapsed && list.map(renderThread)}
                      </div>
                    );
                  })}
                  {grouped.named.length > 0 && (
                    <>
                      {groupTitle('Named')}
                      {grouped.named.map(renderThread)}
                    </>
                  )}
                </>
              )}

              {showArchived && (
                <>
                  {groupTitle('Archived', archivedThreads.length)}
                  {archivedThreads.length === 0 ? (
                    <p className={cn('px-4 py-3 text-center text-xs', colors.textMuted)}>No archived threads</p>
                  ) : (
                    archivedThreads.map((t) => (
                      <div key={t.id} className="flex items-center gap-1 px-2">
                        <button
                          onClick={() => select(t.id)}
                          className={cn('flex min-w-0 flex-1 items-center rounded-2xl px-3 py-2.5 text-left text-sm italic hover:bg-black/5 dark:hover:bg-white/5', colors.textSubtle)}
                        >
                          <span className="truncate">{t.name}</span>
                        </button>
                        <button
                          onClick={() => unarchive(t.id)}
                          aria-label={`Put ${t.name} back in the list`}
                          title="Put back in the list"
                          className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl opacity-60 hover:bg-black/5 dark:hover:bg-white/5', colors.textMain)}
                        >
                          <ArchiveRestore size={16} />
                        </button>
                      </div>
                    ))
                  )}
                </>
              )}
            </div>

            <div className={cn('border-t', colors.panelBorder)}>
              {creating ? (
                <div className="p-3 space-y-3">
                  <input
                    autoFocus
                    type="text"
                    placeholder="Thread name..."
                    value={createValue}
                    onChange={(e) => setCreateValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); commitCreate(); }
                      if (e.key === 'Escape') { e.preventDefault(); setCreating(false); setCreateValue(''); setSelectedCompanions(new Set()); }
                    }}
                    className={cn('w-full rounded-xl border px-3 py-2 text-sm outline-none', colors.panelBorder, colors.textMain)}
                  />
                  {companions && companions.length > 0 && (
                    <div className="space-y-1.5">
                      <p className={cn('text-[10px] uppercase tracking-wider font-medium', colors.textMuted)}>Who's in this thread?</p>
                      <div className="flex flex-wrap gap-2">
                        {companions.map((companion) => {
                          const isSelected = selectedCompanions.has(companion.id);
                          const companionColor = companion.color || accentHex;
                          return (
                            <button
                              key={companion.id}
                              type="button"
                              onClick={() => {
                                setSelectedCompanions(prev => {
                                  const next = new Set(prev);
                                  if (next.has(companion.id)) next.delete(companion.id);
                                  else next.add(companion.id);
                                  return next;
                                });
                              }}
                              className={cn(
                                'relative flex items-center gap-2 rounded-[var(--shape-control)] px-2 py-1.5 border transition-all',
                                isSelected ? 'border-current' : colors.panelBorder,
                                'hover:opacity-80'
                              )}
                              style={isSelected ? { borderColor: companionColor, color: themeInk(companion.display_name, companion.color || accentHex, colors, themeMode) } : undefined}
                            >
                              {companion.avatar_url ? (
                                <img
                                  src={companion.avatar_url}
                                  alt={companion.display_name}
                                  className="w-6 h-6 rounded-full object-cover"
                                />
                              ) : (
                                <span
                                  className="flex w-6 h-6 items-center justify-center rounded-full text-xs"
                                  style={{ background: withAlpha(companionColor, 0.2) }}
                                >
                                  {companion.emoji || companion.display_name.charAt(0)}
                                </span>
                              )}
                              <span className={cn('text-xs font-medium', isSelected ? '' : colors.textMain)}>
                                {companion.display_name}
                              </span>
                              {isSelected && (
                                <Check size={12} className="ml-0.5" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => { setCreating(false); setCreateValue(''); setSelectedCompanions(new Set()); }}
                      className={cn('flex-1 rounded-xl py-2 text-xs font-medium', colors.textMuted)}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={commitCreate}
                      disabled={!createValue.trim()}
                      className="flex-1 rounded-xl py-2 text-xs font-semibold disabled:opacity-50"
                      style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
                    >
                      Create
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex">
                  <button
                    onClick={toggleArchived}
                    className={cn('flex-1 py-3.5 text-xs transition-colors hover:bg-black/5 dark:hover:bg-white/5', colors.textMuted)}
                  >
                    {showArchived ? 'Hide Archive' : 'Archive'}
                  </button>
                  <button
                    onClick={() => setCreating(true)}
                    className={cn('flex flex-1 items-center justify-center gap-1.5 border-l py-3.5 text-xs font-semibold transition-colors hover:bg-black/5 dark:hover:bg-white/5', colors.panelBorder)}
                    style={{ color: accentHex }}
                  >
                    <Plus size={16} /> New Thread
                  </button>
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
