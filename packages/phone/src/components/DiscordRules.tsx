// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useState } from 'react';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { ThemeConfig } from '../lib/theme';
import { Paginator, usePaged } from './Paginator';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';
import { Toggle } from './Toggle';
import { HouseSelect } from './HouseSelect';
import { ChipPicker } from './ChipPicker';
import { ComboInput } from './ComboInput';
import type { PickOption } from './PickerSheet';
import { useDiscordPicks } from '../lib/discord-picks';

interface DiscordRulesProps {
  /** Which servers we answer everyone in (the house's allow list), shown and
   *  switched on each server's own row instead of in a second list above the
   *  rules. */
  answering?: { servers: string[]; onChange: (next: string[]) => void };
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

type RuleType = 'server' | 'channel' | 'user';
const TYPES: { id: RuleType; label: string }[] = [
  { id: 'server', label: 'Servers' },
  { id: 'channel', label: 'Channels' },
  { id: 'user', label: 'Users' },
];

interface RulesData {
  servers: Record<string, any>;
  channels: Record<string, any>;
  users: Record<string, any>;
}

// The server/channel/user rules editor for the Discord panel.
// What each trust level does, said under the picker (Nov 24 2026). No
// level ever lets a guest's turn run commands, change files, use outside tools
// or read their person's side notes.
const TRUST_NOTES: Record<string, string> = {
  standard: "We answer them and can read the house's public code while we do. For friends who build.",
  limited: 'We answer them and see only the pictures they send. Where everyone new starts.',
  blocked: 'We never answer them, anywhere, and nothing they say reaches you.',
};

export function DiscordRules({ themeConfig, themeMode, answering }: DiscordRulesProps) {
  const colors = themeConfig[themeMode];
  const [open, setOpen] = useState(false);
  const [rules, setRules] = useState<RulesData | null>(null);
  const [tab, setTab] = useState<RuleType>('server');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, any>>({});
  const [adding, setAdding] = useState(false);
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  // The servers, rooms and people the bot can see, offered by name.
  const picks = useDiscordPicks(open, savedCount);

  async function loadRules() {
    try {
      const res = await apiFetch('/api/discord/rules');
      if (res.ok) {
        setRules(await res.json());
        setSavedCount((n) => n + 1);
      }
    } catch {
      /* ignore */
    }
  }

  function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (next && !rules) loadRules();
  }

  function collection(): Record<string, any> {
    if (!rules) return {};
    if (tab === 'server') {
      // A server we answer in shows here even before it has a rule of its own,
      // so this one list is every server the house cares about.
      const all: Record<string, any> = { ...rules.servers };
      for (const id of answering?.servers ?? []) {
        if (!all[id]) {
          const known = picks.servers.find((o) => o.value === id);
          all[id] = { id, name: known ? known.label : '', noRule: true };
        }
      }
      return all;
    }
    return tab === 'channel' ? rules.channels : rules.users;
  }

  function answersHere(id: string): boolean {
    return !!answering?.servers.includes(id);
  }

  /** The row's one-line answer. Listening without a tag is only ever a
   *  channel's choice. */
  function serverSummary(id: string): string {
    return answersHere(id) ? 'Everyone can tag us' : 'Only you can tag us';
  }

  function setAnswers(id: string, on: boolean) {
    if (!answering) return;
    const rest = answering.servers.filter((x) => x !== id);
    answering.onChange(on ? [...rest, id] : rest);
  }

  function draftFor(id: string, rule: any) {
    return drafts[`${tab}:${id}`] ?? rule;
  }

  function setField(id: string, key: string, value: unknown) {
    setDrafts((d) => ({ ...d, [`${tab}:${id}`]: { ...draftFor(id, collection()[id]), [key]: value } }));
  }

  async function saveRule(id: string) {
    const { noRule: _noRule, ...rule } = draftFor(id, collection()[id]);
    try {
      const res = await apiFetch(`/api/discord/rules/${tab}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rule),
      });
      if (res.ok) {
        setDrafts((d) => {
          const next = { ...d };
          delete next[`${tab}:${id}`];
          return next;
        });
        await loadRules();
      }
    } catch {
      /* ignore */
    }
  }

  async function deleteRule(id: string) {
    try {
      const res = await apiFetch(`/api/discord/rules/${tab}/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setExpanded(null);
        await loadRules();
      }
    } catch {
      /* ignore */
    }
  }

  async function addRule() {
    if (!newId.trim() || !newName.trim()) return;
    const base: any =
      tab === 'server'
        ? { id: newId.trim(), name: newName.trim(), context: '', requireMention: true }
        : tab === 'channel'
          ? { id: newId.trim(), name: newName.trim(), serverId: '' }
          // A new person starts at Limited; raise them when they are a friend
          // who builds (Nov 24 2026).
          : { id: newId.trim(), name: newName.trim(), trustLevel: 'limited' };
    try {
      const res = await apiFetch(`/api/discord/rules/${tab}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(base),
      });
      if (res.ok) {
        // A server added here is one we answer in, unless they switch it off.
        if (tab === 'server') setAnswers(base.id, true);
        setNewId('');
        setNewName('');
        setAdding(false);
        setExpanded(`${tab}:${base.id}`);
        await loadRules();
      }
    } catch {
      /* ignore */
    }
  }

  const card = cn('rounded-2xl border p-3 mb-3', colors.panelBg, colors.panelBorder);
  const sectionTitle = cn('text-[11px] font-bold uppercase tracking-[0.12em]', colors.textMuted);
  const input = cn('w-full rounded-lg border px-2.5 py-1.5 text-xs bg-transparent', colors.panelBorder, colors.textMain);
  const fieldLabel = cn('text-[11px] mb-1', colors.textMuted);

  function toggle(on: boolean, onClick: () => void) {
    return <Toggle on={on} onClick={onClick} colors={colors} />;
  }

  function toggleRow(label: string, on: boolean, onClick: () => void) {
    return (
      <div className="flex items-center justify-between py-1">
        <span className={cn('text-xs', colors.textMain)}>{label}</span>
        {toggle(on, onClick)}
      </div>
    );
  }

  // A question with its answers side by side, the chosen one filled.
  function choiceRow(label: string, choices: Array<[string, boolean, () => void]>) {
    return (
      <div className="py-1">
        <div className={fieldLabel}>{label}</div>
        <div className="flex gap-1.5">
          {choices.map(([text, on, pick]) => (
            <button
              key={text}
              type="button"
              onClick={pick}
              aria-pressed={on}
              className={cn('flex-1 rounded-[var(--shape-chip)] border py-1.5 text-xs font-medium', colors.panelBorder, !on && colors.textMain)}
              style={on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ID-list field: the backend stores an array of IDs. Picked by name from
  // what the bot can see; an ID it can't see can still be typed or pasted,
  // a whole comma list at once, in the picker's search box.
  function idListRow(id: string, fieldKey: string, label: string, emptyLabel: string, value: string[] | undefined, options: PickOption[]) {
    return (
      <>
        <div className={cn(fieldLabel, 'mt-2')}>{label}</div>
        <ChipPicker
          values={value || []}
          onChange={(next) => setField(id, fieldKey, next)}
          options={options}
          label={label}
          emptyLabel={emptyLabel}
          emptyText={picks.connected ? 'Nothing here yet.' : 'Discord isn\'t connected, so there\'s nothing to list. Type or paste an ID in the box above.'}
          chipClassName={cn(colors.panelBorder, colors.textMain)}
        />
      </>
    );
  }

  function optionsFor(kind: RuleType): PickOption[] {
    return kind === 'server' ? picks.servers : kind === 'channel' ? picks.channels : picks.users;
  }

  function ruleEditor(id: string, rule: any) {
    const d = draftFor(id, rule);
    return (
      <div className={cn('mt-1 rounded-xl border p-2.5', colors.panelBorder)}>
        {tab === 'server' && <div className={cn('text-[10px] font-mono mb-2', colors.textMuted)}>Server ID {id}</div>}
        <div className={fieldLabel}>Name</div>
        <input className={input} value={d.name || ''} onChange={(e) => setField(id, 'name', e.target.value)} />
        {tab === 'channel' && (
          <>
            <div className={cn(fieldLabel, 'mt-2')}>Server</div>
            <ComboInput
              value={d.serverId || ''}
              onChange={(v) => setField(id, 'serverId', v)}
              options={picks.servers}
              label="Server"
              placeholder="Server ID"
              className={input}
              emptyText="Discord isn't connected and no server rules exist yet. Type the server ID instead."
            />
          </>
        )}
        {tab === 'user' && (
          <>
            <div className={cn(fieldLabel, 'mt-2')}>Trust level</div>
            {/* Full was folded into Standard (Nov 24 2026): it read
                exactly the same, so an old full rule shows as Standard. */}
            <HouseSelect className={input} value={d.trustLevel === 'full' ? 'standard' : (d.trustLevel || 'limited')} onChange={(e) => setField(id, 'trustLevel', e.target.value)}>
              <option value="standard">Standard</option>
              <option value="limited">Limited</option>
              <option value="blocked">Blocked</option>
            </HouseSelect>
            <div className={cn("mt-1 text-xs", colors.textMuted)}>{TRUST_NOTES[d.trustLevel === 'full' ? 'standard' : (d.trustLevel || 'limited')] ?? ''}</div>
            <div className={cn(fieldLabel, 'mt-2')}>Relationship</div>
            <input className={input} value={d.relationship || ''} onChange={(e) => setField(id, 'relationship', e.target.value)} />
          </>
        )}
        <div className={cn(fieldLabel, 'mt-2')}>Context</div>
        <textarea
          className={cn(input, 'font-mono')}
          rows={3}
          value={d.context || ''}
          onChange={(e) => setField(id, 'context', e.target.value)}
        />
        {tab === 'server' &&
          idListRow(
            id,
            'ignoredChannels',
            'Ignored channels',
            'Add a channel',
            d.ignoredChannels,
            picks.channelsOf(id).length > 0 ? picks.channelsOf(id) : picks.channels,
          )}
        {tab === 'user' && (
          <>
            {idListRow(
              id,
              'blockedServers',
              'Blocked servers',
              'Add a server to block',
              d.blockedServers,
              picks.servers,
            )}
            <div className={cn('mt-1 text-[11px]', colors.textMuted)}>
              They can talk to us in every server we answer in, new ones included, except any blocked here.
            </div>
          </>
        )}
        <div className="mt-2">
          {tab === 'server' && answering && (
            <>
              {choiceRow('Who can tag us here', [
                ['Only you', !answersHere(id), () => setAnswers(id, false)],
                ['Everyone', answersHere(id), () => setAnswers(id, true)],
              ])}
              <div className={cn('text-[11px] mb-1', colors.textMuted)}>
                Saved the moment you tap it. A channel set to Always listen hears them without a tag; that's only ever a channel's choice.
              </div>
            </>
          )}
          {tab === 'channel' && (
            <>
              {toggleRow('Require @mention', d.requireMention ?? false, () => setField(id, 'requireMention', !(d.requireMention ?? false)))}
              {toggleRow('Always listen', d.alwaysListen ?? false, () => setField(id, 'alwaysListen', !(d.alwaysListen ?? false)))}
              {toggleRow('Ignore', d.ignore ?? false, () => setField(id, 'ignore', !(d.ignore ?? false)))}
              {toggleRow('Read-only', d.readOnly ?? false, () => setField(id, 'readOnly', !(d.readOnly ?? false)))}
            </>
          )}
        </div>
        <div className="flex gap-2 mt-2">
          <button
            onClick={() => saveRule(id)}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold aerie-on-accent"
            style={{ background: colors.accent }}
          >
            Save
          </button>
          {!d.noRule && <button
            onClick={() => deleteRule(id)}
            className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ color: colors.accentInk, borderColor: colors.accent }}
          >
            <Trash2 size={12} className="inline" /> Delete
          </button>}
        </div>
      </div>
    );
  }

  const items = Object.entries(collection());
  // Twenty rules a page. `items` is derived, not state — usePaged does not care.
  const rulesPage = usePaged(items);

  return (
    <div className={card}>
      <button onClick={toggleOpen} className="flex w-full items-center justify-between">
        <span className={sectionTitle}>Rules</span>
        <ChevronRight size={14} className={cn(colors.textMuted, open && 'rotate-90')} />
      </button>

      {open && (
        <div className="mt-3">
          <div className="flex gap-1.5 mb-3">
            {TYPES.map((t) => (
              <button
                key={t.id}
                onClick={() => { setTab(t.id); setExpanded(null); }}
                className={cn('flex-1 rounded-[var(--shape-chip)] py-1.5 text-xs font-medium border', colors.panelBorder)}
                style={tab === t.id ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
              >
                {t.label}
              </button>
            ))}
          </div>

          {!rules ? (
            <div className={cn('text-xs py-3 text-center', colors.textMuted)}>Loading rules…</div>
          ) : (
            <>
              {items.length === 0 && (
                <div className={cn('text-xs py-2 text-center', colors.textMuted)}>No {tab} rules.</div>
              )}
              {rulesPage.visible.map(([id, rule]) => {
                const key = `${tab}:${id}`;
                return (
                  <div key={key} className="mb-1.5">
                    <button
                      onClick={() => setExpanded(expanded === key ? null : key)}
                      className={cn('flex w-full items-center gap-2 rounded-xl border px-2.5 py-2', colors.panelBorder)}
                    >
                      <span className="flex min-w-0 flex-1 flex-col text-left">
                        <span className={cn('text-sm truncate', colors.textMain)}>{rule.name || id}</span>
                        {tab === 'server' && answering ? (
                          <span className="text-[11px] truncate" style={{ color: answersHere(id) ? 'var(--aerie-accent-ink)' : undefined }}>
                            <span className={answersHere(id) ? '' : colors.textMuted}>{serverSummary(id)}</span>
                          </span>
                        ) : (
                          rule.name && <span className={cn('text-[10px] font-mono truncate', colors.textMuted)}>{id}</span>
                        )}
                      </span>
                      <ChevronRight size={13} className={cn(colors.textMuted, expanded === key && 'rotate-90')} />
                    </button>
                    {expanded === key && ruleEditor(id, rule)}
                  </div>
                );
              })}
              <Paginator page={rulesPage.page} pageCount={rulesPage.pageCount} onPage={rulesPage.setPage} colors={colors} />

              {adding ? (
                <div className={cn('mt-1 rounded-xl border p-2.5 flex flex-col gap-2', colors.panelBorder)}>
                  <ComboInput
                    value={newId}
                    onChange={setNewId}
                    onPicked={(v) => {
                      // A pick brings its name along, unless one was typed already.
                      const known = optionsFor(tab).find((o) => o.value === v);
                      if (known && !newName.trim()) setNewName(known.label.replace(/^#/, ''));
                    }}
                    options={optionsFor(tab).filter((o) => !collection()[o.value])}
                    label={tab === 'server' ? 'Server' : tab === 'channel' ? 'Channel' : 'Person'}
                    placeholder={`Pick or type a ${tab} ID`}
                    className={input}
                    emptyText={picks.connected ? 'Every one the bot can see already has a rule.' : "Discord isn't connected, so there's nothing to list. Type the ID instead."}
                  />
                  <input className={input} placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} />
                  <div className="flex gap-2">
                    <button onClick={addRule} className="rounded-lg px-3 py-1.5 text-xs font-semibold aerie-on-accent" style={{ background: colors.accent }}>
                      Add
                    </button>
                    <button onClick={() => setAdding(false)} className={cn('px-2 py-1.5 text-xs', colors.textMuted)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => { setAdding(true); setNewId(''); setNewName(''); }}
                  className={cn('mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed py-2 text-xs', colors.panelBg, colors.panelBorder, colors.textMuted)}
                >
                  <Plus size={13} /> Add {tab} rule
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
