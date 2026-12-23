// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useState, useEffect, useCallback } from 'react';
import { HouseMarkdown } from '../ui/HouseMarkdown';
import { Layers, Plus, Edit3, Trash2, Check, X, RefreshCw, ChevronRight } from 'lucide-react';
import { AppShell } from './AppShell';
import { RoomTabs } from '../ui/RoomTabs';
import { ArchivistSettings } from './ArchivistSettings';
import { ThemeConfig } from '../lib/theme';
import { Paginator, usePaged } from './Paginator';
import { cn, withAlpha } from '../lib/utils';
import { fetchCompanionsPayload } from '../lib/house';
import { useBackHandler } from '../lib/use-back-handler';
import { HouseSelect } from './HouseSelect';
import { askConfirm } from '../lib/ask-confirm';
import { surface } from '../ui/surface';
import { RoomNote } from '../ui/RoomNote';

// A wall write the house refused must not look like it took.
async function wallWrite(url: string, init: RequestInit): Promise<void> {
  const res = await fetch(url, { credentials: 'include', ...init });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || `The house said ${res.status}`);
  }
}

interface MemoryBlocksAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  embedded?: boolean;
}

type Tab = 'blocks' | 'create' | 'operations';

interface MemoryBlock {
  scope: string;
  label: string;
  content: string;
  description?: string;
  updated_at: string;
}

interface ArchivistStatus {
  lastAttemptAt: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastOutcome: 'ok' | 'error' | null;
  lastError: string | null;
  backlogMessages: number;
  backlogThreads: number;
  /** Absent on a house from before this change, which always had a default. */
  needsModel?: boolean;
}

const SHARED_SCOPE = 'shared';

type WallLoad = 'always' | 'room' | 'search';
const LOAD_LABELS: Record<WallLoad, string> = { always: 'Always', room: "If there's room", search: 'Search only' };

function blockKey(b: { scope: string; label: string }): string {
  return `${b.scope}/${b.label}`;
}

function blockUrl(scope: string, label: string): string {
  return `/api/memory/blocks/${encodeURIComponent(scope)}/${encodeURIComponent(label)}`;
}

export function MemoryBlocksApp({ onClose, themeConfig, themeMode, embedded }: MemoryBlocksAppProps) {
  const colors = themeConfig[themeMode];
  const [tab, setTab] = useState<Tab>('blocks');
  const [isLoading, setIsLoading] = useState(false);

  // Blocks state
  const [blocks, setBlocks] = useState<MemoryBlock[]>([]);
  // Twenty blocks a page.
  const blocksPage = usePaged(blocks);
  const [scopes, setScopes] = useState<string[]>([SHARED_SCOPE]);
  const [selectedBlock, setSelectedBlock] = useState<MemoryBlock | null>(null);
  // The load dial: which walls a new room opens with.
  const [loadModes, setLoadModes] = useState<Record<string, WallLoad>>({});
  const [loadBudget, setLoadBudget] = useState<string>('');
  const [archivistStatus, setArchivistStatus] = useState<ArchivistStatus | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  // Renaming a wall: the name being typed, or null.
  const [renameTo, setRenameTo] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  // Why the last write to a wall didn't take, shown until the next one does.
  const [wallError, setWallError] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');

  // Create state
  const [newScope, setNewScope] = useState(SHARED_SCOPE);
  const [newLabel, setNewLabel] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newDescription, setNewDescription] = useState('');

  // Operations state
  const [opIndex, setOpIndex] = useState('');
  const [appendText, setAppendText] = useState('');
  const [replaceOld, setReplaceOld] = useState('');
  const [replaceNew, setReplaceNew] = useState('');
  const [opResult, setOpResult] = useState<string | null>(null);

  const opTarget = opIndex !== '' ? blocks[Number(opIndex)] : undefined;
  // The chosen block's lines, so Replace starts from a tap instead of
  // copying text over from the Blocks tab by hand.
  const opLines = opTarget
    ? Array.from(new Set(opTarget.content.split('\n').map((l) => l.trim()).filter(Boolean)))
    : [];

  const fetchBlocks = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/memory/blocks', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        const list: MemoryBlock[] = Array.isArray(data) ? data : [];
        // Shared first, then companion scopes alphabetically
        list.sort((a, b) =>
          (a.scope === SHARED_SCOPE ? '' : a.scope).localeCompare(b.scope === SHARED_SCOPE ? '' : b.scope) ||
          a.label.localeCompare(b.label)
        );
        setBlocks(list);
        try {
          const lr = await fetch('/api/memory/load', { credentials: 'include' });
          if (lr.ok) {
            const ld = await lr.json();
            const modes: Record<string, WallLoad> = {};
            for (const w of Array.isArray(ld?.walls) ? ld.walls : []) modes[blockKey(w)] = w.mode;
            setLoadModes(modes);
            setLoadBudget(ld?.budget ? String(ld.budget) : '');
          }
        } catch { /* an older backend has no dial; every wall reads Always */ }
        // Keep an open detail view attached to the freshly fetched row. Before
        // this, Refresh updated the list behind the screen while the selected
        // block (including its timestamp) stayed stale indefinitely.
        setSelectedBlock((current) => {
          if (!current) return null;
          return list.find((block) => blockKey(block) === blockKey(current)) ?? null;
        });
      }
    } catch (err) {
      console.error('[MemoryBlocks] Failed to fetch:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchScopes = useCallback(async () => {
    try {
      const data = await fetchCompanionsPayload();
      if (data) {
        const slugs: string[] = data.companions.map((c: { slug: string }) => c.slug);
        setScopes([SHARED_SCOPE, ...slugs]);
      }
    } catch (err) {
      console.error('[MemoryBlocks] Failed to fetch companions:', err);
    }
  }, []);

  const fetchArchivistStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/memory/extraction/status', { credentials: 'include' });
      if (res.ok) setArchivistStatus(await res.json());
    } catch (err) {
      console.error('[MemoryBlocks] Failed to fetch Archivist status:', err);
    }
  }, []);

  useEffect(() => {
    fetchBlocks();
    fetchScopes();
    fetchArchivistStatus();
  }, [fetchBlocks, fetchScopes, fetchArchivistStatus]);

  const handleCreate = async () => {
    if (!newLabel.trim()) return;
    setWallError(null);
    try {
      await wallWrite('/api/memory/blocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: newScope, label: newLabel, content: newContent, description: newDescription }),
      });
      setNewLabel('');
      setNewContent('');
      setNewDescription('');
      fetchBlocks();
      setTab('blocks');
    } catch (err) {
      console.error('[MemoryBlocks] Create failed:', err);
      setWallError(`That wall wasn't made: ${(err as Error).message}`);
    }
  };

  const handleUpdate = async (block: MemoryBlock) => {
    setWallError(null);
    try {
      await wallWrite(blockUrl(block.scope, block.label), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editContent }),
      });
      setEditingKey(null);
      await fetchBlocks();
    } catch (err) {
      console.error('[MemoryBlocks] Update failed:', err);
      setWallError(`That didn't save; your edit is still open: ${(err as Error).message}`);
    }
  };

  const handleRename = async (block: MemoryBlock) => {
    const to = (renameTo || '').trim();
    if (!to || to === block.label) { setRenameTo(null); return; }
    setRenameError(null);
    try {
      const res = await fetch(`${blockUrl(block.scope, block.label)}/rename`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.label) { setRenameError(body?.error || 'The house needs its restart before it can rename a wall.'); return; }
      setRenameTo(null);
      setSelectedBlock({ ...block, label: body.label });
      await fetchBlocks();
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (block: MemoryBlock) => {
    if (!(await askConfirm(`Delete block "${block.scope}/${block.label}"?`))) return;
    setWallError(null);
    try {
      await wallWrite(blockUrl(block.scope, block.label), { method: 'DELETE' });
      setBlocks((prev) => prev.filter((b) => blockKey(b) !== blockKey(block)));
      if (selectedBlock && blockKey(selectedBlock) === blockKey(block)) setSelectedBlock(null);
    } catch (err) {
      console.error('[MemoryBlocks] Delete failed:', err);
      setWallError(`That wall wasn't deleted: ${(err as Error).message}`);
    }
  };

  const handleAppend = async () => {
    if (!opTarget || !appendText.trim()) return;
    try {
      const res = await fetch(`${blockUrl(opTarget.scope, opTarget.label)}/append`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: appendText }),
      });
      const data = await res.json();
      if (data.success) {
        setOpResult(`Appended to "${blockKey(opTarget)}"`);
        setAppendText('');
        fetchBlocks();
      } else {
        setOpResult(`Error: ${data.error}`);
      }
    } catch (err) {
      setOpResult(`Error: ${(err as Error).message}`);
    }
  };

  const handleReplace = async () => {
    if (!opTarget || !replaceOld.trim()) return;
    try {
      const res = await fetch(`${blockUrl(opTarget.scope, opTarget.label)}/replace`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldText: replaceOld, newText: replaceNew }),
      });
      const data = await res.json();
      if (data.success) {
        setOpResult(`Replaced in "${blockKey(opTarget)}"`);
        setReplaceOld('');
        setReplaceNew('');
        fetchBlocks();
      } else {
        setOpResult(`Error: ${data.error}`);
      }
    } catch (err) {
      setOpResult(`Error: ${(err as Error).message}`);
    }
  };

  // Take one tapped line out of the wall, the rest untouched. Asks first.
  const handleRemoveLine = async () => {
    if (!opTarget || !replaceOld) return;
    if (!(await askConfirm('Take this line out of the wall?', { yes: 'Remove' }))) return;
    const lines = opTarget.content.split('\n');
    const at = lines.findIndex((l) => l.trim() === replaceOld);
    if (at < 0) { setOpResult('That line has changed since you tapped it. Pick it again.'); return; }
    lines.splice(at, 1);
    try {
      const res = await fetch(`${blockUrl(opTarget.scope, opTarget.label)}/rethink`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: lines.join('\n') }),
      });
      const data = await res.json();
      if (data.success) {
        setOpResult(`Removed a line from "${blockKey(opTarget)}"`);
        setReplaceOld('');
        setReplaceNew('');
        fetchBlocks();
      } else {
        setOpResult(`Error: ${data.error}`);
      }
    } catch (err) {
      setOpResult(`Error: ${(err as Error).message}`);
    }
  };

  const TABS: { id: Tab; label: string }[] = [
    { id: 'blocks', label: 'Blocks' },
    { id: 'create', label: 'Create' },
    { id: 'operations', label: 'Ops' },
  ];

  const setLoad = async (block: MemoryBlock, mode: WallLoad) => {
    setWallError(null);
    const before = loadModes[blockKey(block)];
    setLoadModes((m) => ({ ...m, [blockKey(block)]: mode }));
    try {
      await wallWrite(`/api/memory/load/${encodeURIComponent(block.scope)}/${encodeURIComponent(block.label)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }),
      });
    } catch (err) {
      console.error('[MemoryBlocks] Failed to set load:', err);
      setLoadModes((m) => ({ ...m, [blockKey(block)]: before }));
      setWallError(`That didn't change: ${(err as Error).message}`);
    }
  };

  const saveBudget = async () => {
    try {
      const res = await fetch('/api/memory/load-budget', {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chars: loadBudget.trim() === '' ? null : Number(loadBudget.replace(/[^0-9]/g, '')) }),
      });
      if (res.ok) {
        const d = await res.json();
        setLoadBudget(d?.budget ? String(d.budget) : '');
      }
    } catch (err) {
      console.error('[MemoryBlocks] Failed to set budget:', err);
    }
  };

  const scopeBadge = (scope: string) => (
    <span
      className="text-[10px] px-1.5 py-0.5 rounded-[var(--shape-chip)] border uppercase tracking-wide opacity-80"
      style={scope === SHARED_SCOPE ? undefined : { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
    >
      {scope}
    </span>
  );

  // Back button goes "one level out": from a block detail back to the list,
  // from the list out of the app — same pattern as GamesApp.
  const handleBack = () => {
    if (tab === 'blocks' && selectedBlock) {
      setEditingKey(null);
      setSelectedBlock(null);
    } else {
      onClose();
    }
  };
  // The system back gesture takes the same step, while there is one to take.
  useBackHandler(tab === 'blocks' && selectedBlock !== null, handleBack);

  return (
    <AppShell embedded={embedded} title="Memory Blocks" icon={Layers} onClose={handleBack} themeConfig={themeConfig} themeMode={themeMode}>
      {/* Tab bar */}
      <div className={cn("overflow-hidden rounded-[var(--shape-control)] border backdrop-blur-md mb-4 flex items-center pr-3", colors.panelBg, colors.panelBorder)}>
        <RoomTabs bare tabs={TABS} value={tab} onChange={(t) => { setTab(t); setOpResult(null); setWallError(null); }} colors={colors} rowClassName="flex-1 justify-center" />
        <button onClick={() => { fetchBlocks(); fetchArchivistStatus(); }} className="p-1.5 rounded hover:bg-white/10" title="Refresh">
          <RefreshCw size={14} />
        </button>
      </div>

      {wallError && <RoomNote colors={colors} className="mb-4 py-3">{wallError}</RoomNote>}

      {archivistStatus && (
        <div
          className={cn('mb-4 rounded-xl border px-3 py-2 text-xs', colors.panelBorder, colors.panelBg)}
          style={archivistStatus.lastOutcome === 'error' ? { borderColor: '#ef4444' } : undefined}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="font-medium">
              Archivist: {archivistStatus.needsModel ? 'waiting for you to pick a model below' : archivistStatus.lastOutcome === 'error' ? 'needs attention' : archivistStatus.lastOutcome === 'ok' ? 'healthy' : 'waiting for first run'}
            </span>
            <span className="opacity-60">
              {archivistStatus.backlogMessages} waiting
            </span>
          </div>
          {archivistStatus.lastError && (
            <div className="mt-1 opacity-70 line-clamp-2">{archivistStatus.lastError}</div>
          )}
        </div>
      )}

      <ArchivistSettings themeConfig={themeConfig} themeMode={themeMode} />

      {/* Blocks list */}
      {tab === 'blocks' && (
        <div className="space-y-2">
          {isLoading ? (
            <RoomNote colors={colors}>Loading blocks…</RoomNote>
          ) : blocks.length === 0 ? (
            <RoomNote colors={colors}>No memory blocks yet</RoomNote>
          ) : selectedBlock ? (
            <div className={cn('p-4 rounded-lg border', colors.panelBorder, colors.panelBg)}>
              <div className="flex items-center justify-between mb-3">
                <button onClick={() => { setSelectedBlock(null); setRenameTo(null); setRenameError(null); }} className="text-xs text-[var(--aerie-text-subtle)] hover:opacity-100">
                  &larr; Back
                </button>
                <div className="flex gap-1">
                  <button
                    onClick={() => { setEditingKey(blockKey(selectedBlock)); setEditContent(selectedBlock.content); }}
                    className="p-1 rounded hover:bg-white/10"
                  >
                    <Edit3 size={14} />
                  </button>
                  {!['persona', 'human', 'status'].includes(selectedBlock.label) && (
                    <button
                      onClick={() => { setRenameTo(selectedBlock.label); setRenameError(null); }}
                      className={cn('px-2 py-0.5 rounded-[var(--shape-chip)] border text-xs hover:bg-white/10', colors.panelBorder)}
                      aria-label="Rename this wall"
                    >
                      Rename
                    </button>
                  )}
                  <button onClick={() => handleDelete(selectedBlock)} className="p-1 rounded hover:bg-white/10" style={{ color: colors.accentInk }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2 mb-1">
                {renameTo !== null ? (
                  <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); void handleRename(selectedBlock); }}>
                    <input
                      autoFocus
                      value={renameTo}
                      onChange={(e) => setRenameTo(e.target.value)}
                      className={cn('px-2 py-1 rounded-[var(--shape-control)] border bg-transparent text-base font-bold w-44', colors.panelBorder)}
                      aria-label="New name for this wall"
                    />
                    <button type="submit" className="p-1 rounded hover:bg-white/10" aria-label="Save the new name"><Check size={14} /></button>
                    <button type="button" onClick={() => { setRenameTo(null); setRenameError(null); }} className="p-1 rounded hover:bg-white/10" aria-label="Keep the old name"><X size={14} /></button>
                  </form>
                ) : (
                  <h3 className="font-bold text-lg">{selectedBlock.label}</h3>
                )}
                {scopeBadge(selectedBlock.scope)}
              </div>
              {renameError && <p className="text-xs mb-2" style={{ color: colors.accentInk }}>{renameError}</p>}
              {selectedBlock.description && <p className="text-xs text-[var(--aerie-text-subtle)] mb-3">{selectedBlock.description}</p>}
              <div className="mb-3">
                <div className="text-xs text-[var(--aerie-text-subtle)] mb-1">When a new room opens</div>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(LOAD_LABELS) as WallLoad[]).map((mode) => {
                    const on = (loadModes[blockKey(selectedBlock)] ?? 'always') === mode;
                    return (
                      <button
                        key={mode}
                        onClick={() => setLoad(selectedBlock, mode)}
                        className={cn('px-3 py-1 rounded-full text-xs border', colors.panelBorder, on ? 'aerie-on-accent' : colors.panelBg)}
                        style={on ? { backgroundColor: colors.accent } : undefined}
                      >
                        {LOAD_LABELS[mode]}
                      </button>
                    );
                  })}
                </div>
              </div>
              {editingKey === blockKey(selectedBlock) ? (
                <div className="space-y-2">
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    className="w-full p-2 rounded border bg-transparent text-sm"
                    rows={6}
                  />
                  <div className="flex gap-2">
                    <button onClick={() => handleUpdate(selectedBlock)} className="p-1.5 rounded aerie-on-accent" style={{ backgroundColor: colors.accent }}>
                      <Check size={14} />
                    </button>
                    <button onClick={() => setEditingKey(null)} className="p-1.5 rounded aerie-on-accent" style={{ backgroundColor: colors.accent, opacity: 0.6 }}>
                      <X size={14} />
                    </button>
                  </div>
                </div>
              ) : (
                // A path or a line of code has no spaces to break at, so it is
                // allowed to break anywhere; otherwise it widens the whole
                // panel past the screen.
                // A wall written in markdown (an imported Letta companion's #
                // headings and **bold**) shows formatted, not as symbols. Plain walls read the same as before.
                <div className="aerie-wall-text text-sm select-text [overflow-wrap:anywhere] min-w-0 font-[family-name:var(--font-body,var(--font-sans))] leading-relaxed opacity-90">
                  {selectedBlock.content ? (
                    <HouseMarkdown>{selectedBlock.content}</HouseMarkdown>
                  ) : '(empty)'}
                </div>
              )}
              <div className="mt-3 pt-2 border-t border-white/10 text-xs text-[var(--aerie-text-subtle)]">
                Updated: {new Date(selectedBlock.updated_at).toLocaleString()}
              </div>
            </div>
          ) : (
                <>
                <div className={cn('w-full p-3 rounded-lg border text-sm', colors.panelBorder, colors.panelBg)}>
                  <div className="text-xs text-[var(--aerie-text-subtle)] mb-1">Room size for If there's room walls, in characters (empty means no limit)</div>
                  <div className="flex gap-2">
                    <input
                      value={loadBudget}
                      onChange={(e) => setLoadBudget(e.target.value)}
                      inputMode="numeric"
                      placeholder="No limit"
                      className="flex-1 min-w-0 px-2 py-1 rounded border bg-transparent text-sm"
                    />
                    <button onClick={saveBudget} className="px-3 py-1 rounded aerie-on-accent text-xs" style={{ backgroundColor: colors.accent }}>
                      Save
                    </button>
                  </div>
                </div>
                {blocksPage.visible.map((block) => (
              <button
                key={blockKey(block)}
                onClick={() => setSelectedBlock(block)}
                className={cn('w-full p-3 rounded-lg border text-left flex items-center justify-between', colors.panelBorder, colors.panelBg)}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium truncate">{block.label}</span>
                    {scopeBadge(block.scope)}
                  </div>
                  {block.description && <div className="text-xs text-[var(--aerie-text-subtle)] truncate">{block.description}</div>}
                  <div className="text-xs opacity-40 mt-1">{block.content.length.toLocaleString('en-US')} chars · {LOAD_LABELS[loadModes[blockKey(block)] ?? 'always']}</div>
                </div>
                <ChevronRight size={16} className="opacity-40 ml-2 shrink-0" />
              </button>
                ))}
                <Paginator page={blocksPage.page} pageCount={blocksPage.pageCount} onPage={blocksPage.setPage} colors={colors} />
                </>
          )}
        </div>
      )}

      {/* Create new block */}
      {tab === 'create' && (
        <div className={surface(colors, 'p-4 backdrop-blur-md space-y-4')}>
          <div>
            <label className={cn('text-xs mb-1 block', colors.textMuted)}>Scope</label>
            <HouseSelect
              value={newScope}
              onChange={(e) => setNewScope(e.target.value)}
              className={cn('w-full px-3 py-2 rounded-lg border bg-transparent text-sm', colors.panelBorder)}
            >
              {scopes.map((s) => (
                <option key={s} value={s}>{s === SHARED_SCOPE ? 'shared (all companions)' : s}</option>
              ))}
            </HouseSelect>
          </div>
          <div>
            <label className={cn('text-xs mb-1 block', colors.textMuted)}>Label (unique within scope)</label>
            <input
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="e.g. persona, human, status"
              className={cn('w-full px-3 py-2 rounded-lg border bg-transparent text-sm', colors.panelBorder)}
            />
          </div>
          <div>
            <label className={cn('text-xs mb-1 block', colors.textMuted)}>Description (optional)</label>
            <input
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="What this block is for"
              className={cn('w-full px-3 py-2 rounded-lg border bg-transparent text-sm', colors.panelBorder)}
            />
          </div>
          <div>
            <label className={cn('text-xs mb-1 block', colors.textMuted)}>Content</label>
            <textarea
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Block content..."
              className={cn('w-full px-3 py-2 rounded-lg border bg-transparent text-sm', colors.panelBorder)}
              rows={6}
            />
          </div>
          <button
            onClick={handleCreate}
            disabled={!newLabel.trim()}
            className="w-full px-4 py-2 rounded-lg text-sm font-medium aerie-on-accent disabled:opacity-50"
            style={{ background: colors.accent }}
          >
            <Plus size={14} className="inline mr-1" /> Create Block
          </button>
        </div>
      )}

      {/* Operations (Letta-style) */}
      {tab === 'operations' && (
        <div className="space-y-4">
          <div className={surface(colors, 'p-3 backdrop-blur-md')}>
            <label className={cn('text-xs mb-1 block', colors.textMuted)}>Target Block</label>
            <HouseSelect
              value={opIndex}
              onChange={(e) => setOpIndex(e.target.value)}
              className={cn('w-full px-3 py-2 rounded-lg border bg-transparent text-sm', colors.panelBorder)}
            >
              <option value="">Select a block...</option>
              {blocks.map((b, i) => (
                <option key={blockKey(b)} value={String(i)}>{blockKey(b)}</option>
              ))}
            </HouseSelect>
          </div>

          {opResult && (
            <div className="p-2 rounded text-xs" style={{ backgroundColor: withAlpha(colors.accent, 0.13), color: colors.accentInk }}>
              {opResult}
            </div>
          )}

          <div className={cn('p-3 rounded-lg border space-y-2', colors.panelBorder, colors.panelBg)}>
            <div className="text-xs font-medium opacity-70">Append</div>
            <textarea
              value={appendText}
              onChange={(e) => setAppendText(e.target.value)}
              placeholder="Text to append..."
              className="w-full p-2 rounded border bg-transparent text-sm"
              rows={2}
            />
            <button
              onClick={handleAppend}
              disabled={!opTarget || !appendText.trim()}
              className="px-3 py-1.5 rounded text-xs font-medium aerie-on-accent disabled:opacity-50"
              style={{ background: colors.accent }}
            >
              Append
            </button>
          </div>

          <div className={cn('p-3 rounded-lg border space-y-2', colors.panelBorder, colors.panelBg)}>
            <div className="text-xs font-medium opacity-70">Replace</div>
            {opLines.length > 0 && (
              <>
                <div className={cn('text-[11px]', colors.textMuted)}>Tap a line to change it</div>
                {/* Each line at its full height, wrapped, so a long one reads whole
                   . */}
                <div className={cn('max-h-72 overflow-y-auto rounded-lg border divide-y', colors.panelBorder)}>
                  {opLines.map((line) => (
                    <button
                      key={line}
                      type="button"
                      onClick={() => { setReplaceOld(line); setReplaceNew(line); }}
                      className={cn(
                        'block w-full shrink-0 text-left px-3 py-2.5 text-xs leading-relaxed whitespace-normal break-words transition-colors',
                        replaceOld === line ? 'font-semibold' : 'opacity-85 hover:opacity-100',
                      )}
                      style={replaceOld === line ? { background: withAlpha(colors.accent, 0.13), color: colors.accentInk } : undefined}
                    >
                      {line}
                    </button>
                  ))}
                </div>
              </>
            )}
            {/* A tapped line is the Now (it stays lit in the list), so only the
                Change to box shows, wrapping, big enough to edit on a phone
               . With no line tapped, both boxes show,
                labeled, for finding text by hand. */}
            {!(replaceOld && opLines.includes(replaceOld)) && (
              <label className="block">
                <span className={cn('text-[11px] mb-1 block', colors.textMuted)}>Find</span>
                <textarea
                  value={replaceOld}
                  onChange={(e) => setReplaceOld(e.target.value)}
                  placeholder="The words to change"
                  rows={2}
                  className="w-full p-2 rounded border bg-transparent text-sm leading-relaxed"
                />
              </label>
            )}
            <label className="block">
              <span className={cn('text-[11px] mb-1 block', colors.textMuted)}>Change to</span>
              <textarea
                value={replaceNew}
                onChange={(e) => setReplaceNew(e.target.value)}
                placeholder="What it should say"
                rows={replaceOld && opLines.includes(replaceOld) ? 6 : 2}
                className="w-full p-2 rounded border bg-transparent text-sm leading-relaxed"
              />
            </label>
            <button
              onClick={handleReplace}
              disabled={!opTarget || !replaceOld.trim()}
              className="px-3 py-1.5 rounded text-xs font-medium aerie-on-accent disabled:opacity-50"
              style={{ background: colors.accent }}
            >
              Replace
            </button>
            {replaceOld && opLines.includes(replaceOld) && (
              <button
                type="button"
                onClick={() => { setReplaceOld(''); setReplaceNew(''); }}
                className={cn('ml-2 px-3 py-1.5 rounded text-xs border', colors.panelBorder, colors.textMain)}
              >
                Cancel
              </button>
            )}
            {replaceOld && opLines.includes(replaceOld) && (
              <button
                type="button"
                onClick={() => void handleRemoveLine()}
                className={cn('ml-2 px-3 py-1.5 rounded text-xs border', colors.panelBorder)}
                style={{ color: colors.accentInk }}
              >
                <Trash2 size={12} className="inline -mt-0.5 mr-1" />Remove this line
              </button>
            )}
          </div>

          {/* No whole-wall rewrite box here. The
              house keeps rethink for thinning; the companions do that. */}
        </div>
      )}

    </AppShell>
  );
}
