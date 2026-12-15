// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// What the Discord pickers offer: the servers and rooms the bot can see right
// now, the people who have paired, and anything the house's rules already name.
// An ID that turns up in more than one place is offered once, under its best
// name. While Discord is off the lists hold only what the rules remember, and
// the pickers still take a typed ID.
import { useEffect, useState } from 'react';
import { apiFetch } from '../aerie';
import type { PickOption } from '../components/PickerSheet';

interface RoomsResponse {
  connected?: boolean;
  servers?: Array<{ id: string; name: string; channels: Array<{ id: string; name: string; category: string | null }> }>;
}

interface PairingsResponse {
  pending?: Array<{ userId: string; username: string | null }>;
  approved?: Array<{ userId: string; username: string | null }>;
}

type RuleMap = Record<string, { id?: string; name?: string; serverId?: string }>;

interface RulesResponse {
  servers?: RuleMap;
  channels?: RuleMap;
  users?: RuleMap;
}

export interface DiscordPicks {
  connected: boolean;
  servers: PickOption[];
  channels: PickOption[];
  users: PickOption[];
  /** The rooms of one server, for a rule that already names its server. */
  channelsOf: (serverId: string) => PickOption[];
}

export const EMPTY_PICKS: DiscordPicks = {
  connected: false, servers: [], channels: [], users: [], channelsOf: () => [],
};

function addOnce(list: PickOption[], seen: Set<string>, option: PickOption) {
  if (!option.value || seen.has(option.value)) return;
  seen.add(option.value);
  list.push(option);
}

/** Pure, so it can be checked without a network: turns the three answers into lists. */
/** Names Discord gave for user ids (GET /api/discord/people). */
export interface PeopleResponse {
  people?: Array<{ id: string; name: string | null }>;
}

export function buildDiscordPicks(rooms: RoomsResponse, pairings: PairingsResponse, rules: RulesResponse, people: PeopleResponse = {}): DiscordPicks {
  const servers: PickOption[] = [];
  const channels: PickOption[] = [];
  const users: PickOption[] = [];
  const seenServers = new Set<string>();
  const seenChannels = new Set<string>();
  const seenUsers = new Set<string>();
  const serverOfChannel = new Map<string, string>();
  const serverName = new Map<string, string>();

  for (const s of rooms.servers ?? []) {
    serverName.set(s.id, s.name);
    addOnce(servers, seenServers, { value: s.id, label: s.name, hint: s.id });
    for (const c of s.channels) {
      serverOfChannel.set(c.id, s.id);
      addOnce(channels, seenChannels, {
        value: c.id,
        label: `#${c.name}`,
        hint: c.category ? `${c.category} · ${c.id}` : c.id,
        group: s.name,
      });
    }
  }
  for (const [id, rule] of Object.entries(rules.servers ?? {})) {
    const name = rule.name || id;
    if (!serverName.has(id)) serverName.set(id, name);
    addOnce(servers, seenServers, { value: id, label: name, hint: `${id} · from your rules` });
  }
  for (const [id, rule] of Object.entries(rules.channels ?? {})) {
    if (rule.serverId && !serverOfChannel.has(id)) serverOfChannel.set(id, rule.serverId);
    const group = rule.serverId ? serverName.get(rule.serverId) ?? 'Other rooms' : 'Other rooms';
    addOnce(channels, seenChannels, { value: id, label: rule.name || id, hint: `${id} · from your rules`, group });
  }
  for (const p of [...(pairings.approved ?? []), ...(pairings.pending ?? [])]) {
    const pending = (pairings.pending ?? []).includes(p);
    addOnce(users, seenUsers, {
      value: p.userId,
      label: p.username || p.userId,
      hint: pending ? `${p.userId} · waiting to be approved` : p.userId,
    });
  }
  for (const [id, rule] of Object.entries(rules.users ?? {})) {
    addOnce(users, seenUsers, { value: id, label: rule.name || id, hint: `${id} · from your rules` });
  }
  // Anyone else the house knows by id, by the name Discord has for them, so a
  // person shows as a person rather than a number. A name
  // Discord gives also replaces a chip that would otherwise read as the id.
  const named = new Map((people.people ?? []).filter((p) => p.name).map((p) => [p.id, p.name as string]));
  for (const u of users) {
    if (u.label === u.value && named.has(u.value)) u.label = named.get(u.value)!;
  }
  for (const [id, name] of named) {
    addOnce(users, seenUsers, { value: id, label: name, hint: id });
  }

  // Rooms gathered by server, so a grouped list reads in one pass.
  const order = new Map(servers.map((s, i) => [s.label, i]));
  channels.sort((a, b) => (order.get(a.group ?? '') ?? 1e9) - (order.get(b.group ?? '') ?? 1e9));

  return {
    connected: !!rooms.connected,
    servers,
    channels,
    users,
    channelsOf: (serverId: string) => channels.filter((c) => serverOfChannel.get(c.value) === serverId),
  };
}

async function readJson<T>(url: string): Promise<T> {
  try {
    const res = await apiFetch(url);
    return res.ok ? ((await res.json()) as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

/**
 * Loads the lists once `active` turns true (a section opened), and again when
 * `reloadKey` changes (a rule saved).
 */
export function useDiscordPicks(active: boolean, reloadKey: unknown = 0): DiscordPicks {
  const [picks, setPicks] = useState<DiscordPicks>(EMPTY_PICKS);
  useEffect(() => {
    if (!active) return;
    let gone = false;
    Promise.all([
      readJson<RoomsResponse>('/api/discord/rooms'),
      readJson<PairingsResponse>('/api/discord/pairings'),
      readJson<RulesResponse>('/api/discord/rules'),
      readJson<PeopleResponse>('/api/discord/people'),
    ]).then(([rooms, pairings, rules, people]) => {
      if (!gone) setPicks(buildDiscordPicks(rooms, pairings, rules, people));
    });
    return () => { gone = true; };
  }, [active, reloadKey]);
  return picks;
}
