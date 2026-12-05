// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Server/channel/user rules — DB-backed with JSON file fallback
// First boot: loads from data/discord-rules.json, then persists to DB

import { readFileSync } from 'fs';
import { join } from 'path';
import { getConfig, setConfig } from '../db.js';
import { PROJECT_ROOT } from '../../config.js';

export interface ServerRule {
  id: string;
  name: string;
  context: string;
  requireMention?: boolean;
  ignoredChannels?: string[];
  ignoredUsers?: string[];
  allowPublicResponses?: boolean;
}

export interface ChannelRule {
  id: string;
  name: string;
  serverId: string;
  context?: string;
  requireMention?: boolean;
  alwaysListen?: boolean;
  ignore?: boolean;
  readOnly?: boolean;
}

export interface UserRule {
  id: string;
  name: string;
  context?: string;
  /** No longer read (Nov 29 2026): a person carries to every server unless blocked there. */
  allowedServers?: string[];
  blockedServers?: string[];
  // 'full' is an old name for 'standard' (folded Nov 24 2026); 'blocked' is never answered.
  trustLevel: 'full' | 'standard' | 'limited' | 'blocked';
  relationship?: string;
}

export interface RulesData {
  servers: Record<string, ServerRule>;
  channels: Record<string, ChannelRule>;
  users: Record<string, UserRule>;
}

// Load rules from data directory (fallback for first boot)
const RULES_PATH = join(PROJECT_ROOT, 'data/discord-rules.json');

function loadRulesFromFile(): RulesData {
  try {
    const content = readFileSync(RULES_PATH, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.warn('[Discord Rules] Failed to load discord-rules.json, using empty rules:', (error as Error).message);
    return { servers: {}, channels: {}, users: {} };
  }
}

function loadRulesFromDb(): RulesData | null {
  const raw = getConfig('discord.rules');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    console.warn('[Discord Rules] Failed to parse rules from DB, falling back to file');
    return null;
  }
}

function loadRulesWithFallback(): RulesData {
  return loadRulesFromDb() || loadRulesFromFile();
}

// Active rule maps — lazily initialized on first access (DB may not be ready at import time)
export const serverRules: Map<string, ServerRule> = new Map();
export const channelRules: Map<string, ChannelRule> = new Map();
export const userRules: Map<string, UserRule> = new Map();

let rulesInitialized = false;

function ensureRulesLoaded(): void {
  if (rulesInitialized) return;
  rulesInitialized = true;
  const data = loadRulesWithFallback();
  for (const [k, v] of Object.entries(data.servers)) serverRules.set(k, v);
  for (const [k, v] of Object.entries(data.channels)) channelRules.set(k, v);
  for (const [k, v] of Object.entries(data.users)) userRules.set(k, v);
  console.log(`[Discord Rules] Loaded ${serverRules.size} server, ${channelRules.size} channel, ${userRules.size} user rules`);
}

// --- Getters ---

export function getServerRule(guildId: string | null): ServerRule | undefined {
  ensureRulesLoaded();
  if (!guildId) return undefined;
  return serverRules.get(guildId);
}

export function getChannelRule(channelId: string): ChannelRule | undefined {
  ensureRulesLoaded();
  return channelRules.get(channelId);
}

export function getUserRule(userId: string): UserRule | undefined {
  ensureRulesLoaded();
  return userRules.get(userId);
}

export function isChannelIgnored(channelId: string, guildId: string | null): boolean {
  const channelRule = getChannelRule(channelId);
  if (channelRule?.ignore) return true;

  if (guildId) {
    const serverRule = getServerRule(guildId);
    if (serverRule?.ignoredChannels?.includes(channelId)) return true;
  }

  return false;
}

export function requiresMention(channelId: string, guildId: string | null, defaultRequirement: boolean): boolean {
  if (!guildId) return false;

  const channelRule = getChannelRule(channelId);
  if (channelRule?.requireMention !== undefined) return channelRule.requireMention;
  if (channelRule?.alwaysListen) return false;

  // A server can insist on a tag but never open itself up: no server-wide
  // always listen, or we'd fly into every channel at once.
  // Listening without a tag is a channel's choice, made above.
  const serverRule = getServerRule(guildId);
  if (serverRule?.requireMention === true) return true;

  return defaultRequirement;
}

export function buildRulesContext(userId: string, channelId: string, guildId: string | null): string {
  const parts: string[] = [];

  if (guildId) {
    const serverRule = getServerRule(guildId);
    if (serverRule?.context) parts.push(serverRule.context);
  } else {
    parts.push('=== CONTEXT: DIRECT MESSAGE ===');
    parts.push('Private DM conversation. Full presence.');
  }

  const channelRule = getChannelRule(channelId);
  if (channelRule?.context) {
    parts.push('');
    parts.push(`=== CHANNEL: ${channelRule.name} ===`);
    parts.push(channelRule.context);
  }

  const userRule = getUserRule(userId);
  if (userRule) {
    parts.push('');
    parts.push(`=== SPEAKING WITH: ${userRule.name} ===`);
    if (userRule.relationship) parts.push(userRule.relationship);
    if (userRule.context) parts.push(userRule.context);
  }

  return parts.join('\n');
}

/**
 * The guard on their person's everyday life, for every turn somebody other than them can read: any
 * server channel, and a DM from anyone but them. Their own DM gets nothing extra. It names the kinds
 * of thing, so it holds for any house.
 */
export function everydayLifeGuard(guildId: string | null, isOwner: boolean, ownerName: string): string {
  if (!guildId && isOwner) return '';
  const who = ownerName.trim() || 'your person';
  return [
    '=== THEIR EVERYDAY LIFE STAYS HOME ===',
    `Other people can read this. Whatever you know about ${who}, never say where they live or work, their employer, their schedule or shifts, when they are or are not home, their full or legal name, or anyone in their family or household by name or detail. Their life is theirs to share; if someone asks, say it is theirs to tell.`,
  ].join('\n');
}

/** Whether a rule says never to answer this person or bot, anywhere (Nov 24 2026). */
export function ruleBlocks(rule: Pick<UserRule, 'trustLevel'> | undefined): boolean {
  return rule?.trustLevel === 'blocked';
}

export function isUserAllowedInServer(userId: string, guildId: string | null): boolean {
  const userRule = getUserRule(userId);
  if (!userRule) return false;

  if (guildId && userRule.blockedServers?.includes(guildId)) return false;

  // Somebody let in carries to every server we answer in; only a blocked
  // server holds them out. An old allowedServers list is ignored.

  return true;
}

// --- DB persistence ---

export function getRulesData(): RulesData {
  ensureRulesLoaded();
  return {
    servers: Object.fromEntries(serverRules),
    channels: Object.fromEntries(channelRules),
    users: Object.fromEntries(userRules),
  };
}

export function saveRules(data: RulesData): void {
  setConfig('discord.rules', JSON.stringify(data));
  reloadRules(data);
}

export function reloadRules(data?: RulesData): void {
  const d = data || loadRulesWithFallback();
  serverRules.clear();
  channelRules.clear();
  userRules.clear();
  for (const [k, v] of Object.entries(d.servers)) serverRules.set(k, v);
  for (const [k, v] of Object.entries(d.channels)) channelRules.set(k, v);
  for (const [k, v] of Object.entries(d.users)) userRules.set(k, v);
  console.log(`[Discord Rules] Reloaded: ${serverRules.size} server, ${channelRules.size} channel, ${userRules.size} user rules`);
}
