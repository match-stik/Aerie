// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Slash commands. The phone's palette asks for the list (buildCommandRegistry); a
// command typed in chat comes back through handleCommand. The house answers its
// own commands here and hands every other name (a skill, a custom command) to
// the lane exactly as typed. Written new for Aerie on Dec 14 2026.

import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { randomUUID } from 'crypto';
import type { CommandRegistryEntry, ServerMessage } from '@aerie/shared';
import { createThread, getActiveTriggers, getDb, getMessages, getThread, listTriggers } from './db.js';
import type { AgentService } from './agent.js';
import type { Orchestrator } from './orchestrator.js';
import { getAerieConfig, PROJECT_ROOT } from '../config.js';
import { persistAgentModelSelection } from './agent-settings.js';
import { localModelIds, nearestModelIds, routingHasLocalCatalog } from './model-catalog.js';
import {
  classifyCodexMcpStatus,
  readAllHeldServers,
  readLaneMcpInventory,
  readLiveMcpStatus,
  summarizeCodexMcpStatus,
  summarizeLaneMcp,
  summarizeMcpLive,
  summarizeSessionMcp,
} from './mcp-live.js';
import { resolveCompatibleAgentRoute, type AgentRouting } from './agent/agent-route-selection.js';
import { projectKeyForDir, readSessionUsage } from './agent/session-list.js';
import { readUsageScreenFile, refreshUsageScreen, usageScreenError } from './claude-usage-screen.js';
import moment from 'moment-timezone';
import { readCodexMcpStatus } from './runtimes/codex-daemon.js';
import type { ConnectionRegistry } from '../types.js';

export interface CommandServices {
  agent: AgentService;
  orchestrator?: Orchestrator;
  registry: ConnectionRegistry;
}

type Reply = ServerMessage;

// Every answer is the same envelope; these three say which kind.
const told = (name: string, message: string): Reply =>
  ({ type: 'command_result', name, success: true, data: { message }, display: 'toast' });
const refused = (name: string, error: string): Reply =>
  ({ type: 'command_result', name, success: false, error, display: 'toast' });
const quiet = (name: string): Reply =>
  ({ type: 'command_result', name, success: true, display: 'silent' });

// ── What can be typed ─────────────────────────────────────────────────────

// The house's own commands, in the order the palette shows them. `local`
// marks the two the phone answers by itself without asking the house.
const HOUSE_COMMANDS: Array<[name: string, description: string, args?: string, local?: true]> = [
  ['new', 'Create a new named thread', '[name]'],
  ['rename', 'Rename the current thread', '[name]'],
  ['model', 'Switch the active model', '[model]'],
  ['status', 'System status — uptime, MCP, queue'],
  ['cost', 'Token usage for the current session'],
  ['usage', 'Plan usage: the 5-hour window and the week, read from Claude Code'],
  ['release-notes', "What's new in Claude Code since the version on this box"],
  ['mcp', 'MCP server connection status'],
  ['triggers', 'List active triggers and watchers'],
  ['retry', 'Retry the last message'],
  ['wake', 'Trigger a manual wake cycle', '[type]'],
  ['stop', 'Stop the current generation', undefined, true],
  ['help', 'Show all available commands', undefined, true],
];

// The Agent SDK's client answers /compact and /clear itself, so on that lane
// they go through as typed. Anywhere else nothing would act on them, and they
// would reach a companion as the literal word "/compact" to puzzle over, so
// there they say so and stop. They stay listed because the SDK lane still
// ships and they do work on it.
const SDK_ONLY: Array<[string, string]> = [
  ['compact', 'Compact the conversation context (SDK lane only)'],
  ['clear', 'Clear conversation and start fresh (SDK lane only)'],
];

/** A palette description stays one line long. */
function clip(text: string): string {
  return text.length <= 120 ? text : `${text.slice(0, 120)}...`;
}

/** The value of `key:` in a markdown file's front matter, if it has one. */
function frontMatterField(text: string, key: string): string | undefined {
  if (!text.startsWith('---\n')) return undefined;
  const end = text.indexOf('\n---', 4);
  if (end < 0) return undefined;
  for (const row of text.slice(4, end).split('\n')) {
    const colon = row.indexOf(':');
    if (colon > 0 && row.slice(0, colon).trim() === key) return row.slice(colon + 1).trim() || undefined;
  }
  return undefined;
}

// Reading the folders on every keystroke would be wasteful and a minute-old
// list is fine, so the scan is kept for a minute.
const SCAN_TTL_MS = 60_000;
let scanned: { at: number; skills: CommandRegistryEntry[]; custom: CommandRegistryEntry[] } | undefined;

function claudeFolder(sub: 'skills' | 'commands'): string {
  return join(getAerieConfig().agent.cwd, '.claude', sub);
}

/** Skills are folders holding a SKILL.md with a name; the folder is what gets typed. */
function readSkills(): CommandRegistryEntry[] {
  const root = claudeFolder('skills');
  if (!existsSync(root)) return [];
  const found: CommandRegistryEntry[] = [];
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const file = join(root, dir.name, 'SKILL.md');
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf-8');
    if (!frontMatterField(text, 'name')) continue;
    found.push({ name: dir.name, description: clip(frontMatterField(text, 'description') ?? ''), category: 'skill' });
  }
  return found;
}

/** Custom commands are .claude/commands/*.md, named by front matter or by file. */
function readCustomCommands(): CommandRegistryEntry[] {
  const root = claudeFolder('commands');
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((file) => file.endsWith('.md'))
    .map((file) => {
      const text = readFileSync(join(root, file), 'utf-8');
      return {
        name: frontMatterField(text, 'name') ?? file.slice(0, -3),
        description: clip(frontMatterField(text, 'description') ?? ''),
        category: 'custom' as const,
      };
    });
}

function scanFolders(): NonNullable<typeof scanned> {
  if (scanned && Date.now() - scanned.at < SCAN_TTL_MS) return scanned;
  // An unreadable folder means an empty shelf, never a broken palette.
  const attempt = (read: () => CommandRegistryEntry[]) => { try { return read(); } catch { return []; } };
  scanned = { at: Date.now(), skills: attempt(readSkills), custom: attempt(readCustomCommands) };
  return scanned;
}

/** Everything the palette offers: the house's commands, then skills, then custom commands. */
export function buildCommandRegistry(): CommandRegistryEntry[] {
  const house: CommandRegistryEntry[] = HOUSE_COMMANDS.map(([name, description, args, local]) => ({
    name, description, category: 'builtin',
    ...(args ? { args } : {}),
    ...(local ? { clientOnly: true } : {}),
  }));
  const sdk: CommandRegistryEntry[] = SDK_ONLY.map(([name, description]) => ({ name, description, category: 'builtin' }));
  const { skills, custom } = scanFolders();
  return [...house, ...sdk, ...skills, ...custom];
}

// ── Which lane is answering ───────────────────────────────────────────────

/**
 * What the lane this house is actually running can do about these commands.
 * The runtimes declare capabilities of their own, but those live on an
 * instance built per turn and a command has to answer before any turn exists,
 * so the same facts are stated here, keyed by routing.
 */
interface LaneFacts { routing: string; handlesSdkCommands: boolean; managesMcp: boolean }

function laneFacts(): LaneFacts {
  const cfg = getAerieConfig();
  const routing = resolveCompatibleAgentRoute(cfg.agent.model, cfg.agent.routing || 'sdk').routing;
  return {
    routing,
    handlesSdkCommands: routing === 'sdk',
    // The warm CLI lanes own their MCP servers: the session loads them itself
    // and the backend never sees the connection. cachedMcpStatus is only ever
    // written by the enable/disable buttons, so off these lanes it reports
    // configuration and would count zero connected forever.
    managesMcp: routing === 'sdk' || routing === 'api',
  };
}

const LANE_NAMES: Record<string, string> = {
  cli: 'the warm Claude CLI lane',
  'codex-cli': 'the warm Codex CLI lane',
  api: 'the API lane',
  sdk: 'the SDK lane',
  auto: 'the auto-routed lane',
};
const laneName = (routing: string) => LANE_NAMES[routing] ?? `the ${routing} lane`;

/** Newest transcript across every warm heartbeat lane. /cost is asked from a
 *  thread, and a thread does not know which lane answered it, so the freshest
 *  file is the closest honest answer to "this session". */
function newestLaneTranscript(): { path: string; size: number; mtime: number } | null {
  const lanesRoot = join(PROJECT_ROOT, 'data', 'heartbeat');
  const projects = join(homedir(), '.claude', 'projects');
  let lanes: string[] = [];
  try {
    lanes = readdirSync(lanesRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return null;
  }
  let best: { path: string; size: number; mtime: number } | null = null;
  for (const lane of lanes) {
    const dir = join(projects, projectKeyForDir(join(lanesRoot, lane)));
    let files: string[] = [];
    try { files = existsSync(dir) ? readdirSync(dir) : []; } catch { continue; }
    for (const file of files) {
      if (!file.endsWith('.jsonl')) continue;
      try {
        const path = join(dir, file);
        const st = statSync(path);
        if (!best || st.mtimeMs > best.mtime) best = { path, size: st.size, mtime: st.mtimeMs };
      } catch { /* a file that vanished mid-scan is just skipped */ }
    }
  }
  return best;
}

// ── Running a command ─────────────────────────────────────────────────────

type Handler = (ctx: { args: string; threadId?: string; services: CommandServices; lane: LaneFacts }) => Reply | Promise<Reply>;

const HANDLERS: Record<string, Handler> = {
  new: ({ args }) => newThread(args),
  rename: ({ args, threadId }) => renameThread(threadId, args),
  model: ({ args, lane }) => switchModel(args, lane),
  status: ({ services, lane, threadId }) => statusLine(services, lane, threadId),
  cost: ({ lane }) => sessionCost(lane),
  usage: () => planUsage(),
  'release-notes': () => releaseNotes(),
  mcp: ({ services, lane, threadId }) => mcpReport(services, lane, threadId),
  triggers: () => triggerList(),
  retry: ({ threadId, services }) => retryLast(threadId, services),
  wake: ({ args, services }) => manualWake(args, services),
};

export async function handleCommand(
  name: string,
  args: string | undefined,
  threadId: string | undefined,
  services: CommandServices,
): Promise<ServerMessage> {
  try {
    const lane = laneFacts();
    // A command that cannot do its job here says so, instead of falling
    // through below and turning into a message to a companion.
    if (SDK_ONLY.some(([sdkName]) => sdkName === name) && !lane.handlesSdkCommands) {
      return refused(name, `/${name} is handled by the SDK client. This house runs ${laneName(lane.routing)}, which manages its own context — nothing happened.`);
    }
    const handler = Object.hasOwn(HANDLERS, name) ? HANDLERS[name] : undefined;
    if (handler) return await handler({ args: args?.trim() ?? '', threadId, services, lane });

    // A skill, a custom command, or a name the house doesn't know: the lane
    // gets it exactly as typed.
    if (!threadId) return refused(name, 'No active thread');
    const thread = getThread(threadId);
    await services.agent.processMessage(
      threadId,
      args ? `/${name} ${args}` : `/${name}`,
      thread ? { name: thread.name, type: thread.type } : undefined,
      { platform: 'web' },
    );
    return quiet(name);
  } catch (err) {
    return refused(name, err instanceof Error ? err.message : String(err));
  }
}

// ── The house's own commands ──────────────────────────────────────────────

function newThread(title: string): Reply {
  if (!title) return refused('new', 'Usage: /new [thread name]');
  const made = createThread({ id: randomUUID(), name: title, type: 'named', createdAt: new Date().toISOString() });
  return {
    type: 'command_result', name: 'new', success: true, display: 'toast',
    data: { threadId: made.id, message: `Thread "${made.name}" created` },
  };
}

function renameThread(threadId: string | undefined, title: string): Reply {
  if (!title) return refused('rename', 'Usage: /rename [new name]');
  if (!threadId) return refused('rename', 'No active thread');
  const thread = getThread(threadId);
  if (!thread) return refused('rename', 'Thread not found');
  getDb().prepare('UPDATE threads SET name = ? WHERE id = ?').run(title, threadId);
  return told('rename', `Renamed "${thread.name}" to "${title}"`);
}

function switchModel(modelId: string, lane: LaneFacts): Reply {
  // getAerieConfig is what the dispatcher reads, so it is what answers "what
  // am I running". Reading the DB row instead once reported, after a failed
  // switch, the model it had failed to set.
  if (!modelId) return told('model', `Current model: ${getAerieConfig().agent.model}`);

  // Refuse an id the CLI is going to reject, BEFORE writing it anywhere.
  //
  // This used to take any string. `opus 4.5` — the name off the picker, where
  // the id is `claude-opus-4-5` — was written to the row, aerie.yaml and
  // memory, the lane recycled onto it, and the CLI exited code 1 on launch and
  // was relaunched every two seconds. No error reached the screen, because the
  // thing that would have shown one was the thing that could not start.
  //
  // Only refuse where the whole list is known locally. On `api` and `auto` the
  // providers are discovered at request time, so an id we cannot name may well
  // be real, and refusing it would be inventing knowledge we do not have.
  if (routingHasLocalCatalog(lane.routing)) {
    const known = localModelIds();
    if (!known.includes(modelId)) {
      const near = nearestModelIds(modelId, known);
      const message = near.length
        ? `No model id "${modelId}". Did you mean ${near.join(', ')}? Nothing was changed.`
        : `No model id "${modelId}". Type /model on its own for the list, or add it under models.extra_claude. Nothing was changed.`;
      return { type: 'command_result', name: 'model', success: false, data: { message }, display: 'toast' };
    }
  }

  // Model and warm lane are one selection. Persist both halves when the new
  // model belongs to the other warm runtime; otherwise every later turn has
  // to repair the same stale route before it can answer.
  const routing = persistAgentModelSelection(modelId, (getAerieConfig().agent.routing || 'cli') as AgentRouting);
  // Say plainly when it went through unchecked, so a lane that will not come
  // back is not a mystery, and give this lane's true reason: the SDK accepts
  // any valid model string, the others discover their models at request time.
  if (routingHasLocalCatalog(routing)) return told('model', `Model switched to ${modelId}`);
  return told('model', routing === 'sdk'
    ? `Model switched to ${modelId} — not checked against a list, the SDK accepts any valid model string.`
    : `Model switched to ${modelId} — not checked against a list, ${routing} discovers its models at request time.`);
}

/** The MCP part of /status: what this lane actually has in hand. */
async function mcpSummary(services: CommandServices, lane: LaneFacts, threadId: string | undefined): Promise<string> {
  if (lane.routing === 'codex-cli') {
    // Codex owns a different MCP catalog from Claude. Read it from the live
    // app-server, preferably against this thread's warm daemon session; never
    // substitute the newest Claude transcript just because it is readable.
    const live = await readCodexMcpStatus(services.agent.getCodexSessionId(threadId) || undefined);
    if (!live) return 'MCP: Codex inventory unavailable';
    const state = classifyCodexMcpStatus(live);
    const bits = [`${state.ready.length} in hand`];
    if (state.needsAuth.length) bits.push(`${state.needsAuth.length} need sign-in`);
    if (state.unavailable.length) bits.push(`${state.unavailable.length} did not load`);
    if (state.appFamilies.length) bits.push(`${state.appFamilies.length} Codex app families`);
    return `MCP: ${bits.join(', ')}`;
  }
  if (lane.managesMcp) {
    const all = services.agent.getMcpStatus();
    return `MCP: ${all.filter((s) => s.status === 'connected').length}/${all.length}`;
  }
  // Off the lanes the backend connects for, its own list is EMPTY rather than
  // merely unmarked; it once printed "MCP: 0" on a lane holding a dozen
  // working servers. Count what this window HOLDS instead. A server the
  // session never attempted is not a shut door, and the brain arrives by the
  // house road and leaves no line in the CLI's logs, so the held list (not the
  // logs alone) is the one that can show it.
  const held = await readAllHeldServers();
  if (!held?.length) return 'MCP: lane-managed (no session record yet)';
  const open = held.filter((s) => s.verdict === 'connected').length;
  const shut = held.filter((s) => s.verdict === 'failed').length;
  return shut ? `MCP: ${open} in hand, ${shut} would not open` : `MCP: ${open} in hand`;
}

async function statusLine(services: CommandServices, lane: LaneFacts, threadId: string | undefined): Promise<Reply> {
  const up = process.uptime();
  const heapMb = Math.round(process.memoryUsage().heapUsed / 1048576);
  const tasks = services.orchestrator ? (await services.orchestrator.getStatus()).length : 0;
  return told('status', [
    `Lane: ${lane.routing}`,
    `Uptime: ${Math.floor(up / 3600)}h ${Math.floor((up % 3600) / 60)}m`,
    `Mem: ${heapMb}MB`,
    `Presence: ${services.agent.getPresenceStatus()}`,
    await mcpSummary(services, lane, threadId),
    `Queue: ${services.agent.getQueueDepth()}`,
    `Tasks: ${tasks}`,
  ].join(' | '));
}

// /release-notes reads the same changelog Claude Code's own command does.
const CHANGELOG_URL = 'https://raw.githubusercontent.com/anthropics/claude-code/refs/heads/main/CHANGELOG.md';
let changelog: { at: number; text: string } | undefined;

/** Claude Code's own changelog, split into versions newest first. */
export function parseChangelog(text: string): Array<{ version: string; lines: string[] }> {
  const versions: Array<{ version: string; lines: string[] }> = [];
  for (const row of text.split('\n')) {
    const version = /^##\s+(\d+\.\d+\.\d+)/.exec(row)?.[1];
    if (version) {
      versions.push({ version, lines: [] });
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*\S)/.exec(row)?.[1];
    if (bullet && versions.length) versions[versions.length - 1].lines.push(bullet.replace(/`/g, ''));
  }
  return versions;
}

/** True when version a is later than version b (x.y.z). */
function isLater(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

async function claudeVersionHere(): Promise<string | null> {
  const { execFile } = await import('node:child_process');
  return new Promise((done) => {
    execFile('claude', ['--version'], { timeout: 15_000 }, (err, out) => {
      done(err ? null : /(\d+\.\d+\.\d+)/.exec(String(out ?? ''))?.[1] ?? null);
    });
  });
}

/**
 * /release-notes: the versions newer than the one on this
 * box, or this version's own notes when it is the newest. Long lists are cut
 * with a link to the rest. Plain lines, no markdown.
 */
async function releaseNotes(): Promise<Reply> {
  try {
    if (!changelog || Date.now() - changelog.at > 3_600_000) {
      const res = await fetch(CHANGELOG_URL, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`the changelog answered ${res.status}`);
      changelog = { at: Date.now(), text: await res.text() };
    }
    const versions = parseChangelog(changelog.text);
    if (!versions.length) throw new Error('the changelog had no versions in it');
    const here = await claudeVersionHere();
    const ahead = here ? versions.filter((v) => isLater(v.version, here)) : [];
    const pick = ahead[0] ?? (here ? versions.find((v) => v.version === here) : undefined) ?? versions[0];

    let header = `Newest Claude Code is ${versions[0].version}:`;
    if (here && ahead.length) header = `Claude Code here is ${here}; ${ahead[0].version} is the newest (${ahead.length} version${ahead.length === 1 ? '' : 's'} ahead).`;
    else if (here) header = `Claude Code here is ${here}, the newest. What came with it:`;

    // Short enough to read in the chat:
    // ten lines of the one version, then a link to the rest.
    const ROOM = 10;
    const body = ['', pick.version, ...pick.lines].slice(0, ROOM);
    const left = pick.lines.length - (body.length - 2);
    if (left > 0 || ahead.length > 1) {
      body.push('', `${left > 0 ? `${left} more in this version, ` : ''}the rest at code.claude.com/docs/en/changelog`);
    }
    return told('release-notes', [header, ...body].join('\n'));
  } catch (err) {
    return refused('release-notes', `Couldn't read the release notes: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * /usage: the plan's numbers, the way Claude Code's own
 * /usage shows them. A reading from the last two minutes is used as it is;
 * otherwise the house takes a fresh one (services/claude-usage-screen.ts),
 * which asks the model nothing. Reset times in their own time zone.
 */
async function planUsage(): Promise<Reply> {
  let reading = await readUsageScreenFile();
  const stale = !reading || Date.now() - Date.parse(reading.readAt) > 120_000;
  if (stale) reading = (await refreshUsageScreen()) ?? reading;
  if (!reading) return refused('usage', `Couldn't read usage: ${usageScreenError() ?? 'no reading'}`);

  const tz = getAerieConfig().identity.timezone || 'UTC';
  const resets = (iso: string | null) => {
    if (!iso) return '';
    const at = moment.tz(iso, tz);
    return ` · resets ${at.format(at.isSame(moment.tz(tz), 'day') ? 'h:mm A' : 'ddd h:mm A')}`;
  };
  const shown: string[] = [];
  if (reading.session) shown.push(`5-hour ${reading.session.percent}%${resets(reading.session.resetsAt)}`);
  if (reading.week) shown.push(`week ${reading.week.percent}%${resets(reading.week.resetsAt)}`);
  if (reading.model) shown.push(`${reading.model.label} week ${reading.model.percent}%`);
  return told('usage', shown.join(' | '));
}

/** 69,144,000 reads as 69.1M and 4,200 as 4k */
function shortCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/**
 * What this session has actually cost. On a warm CLI lane the figures come
 * from the transcript the CLI writes for itself (the same read the context
 * meter and the Sessions cards use), because that lane reports nothing per
 * request. Per session is the only unit they are honest in: every turn
 * re-sends the whole conversation, so prompt sizes cannot be added up.
 */
async function sessionCost(lane: LaneFacts): Promise<Reply> {
  if (lane.routing !== 'cli') return told('cost', `Per-request tokens for ${laneName(lane.routing)} are in Status > Usage.`);
  const file = newestLaneTranscript();
  const usage = file ? await readSessionUsage(file.path, file.size, file.mtime) : undefined;
  if (!usage) return refused('cost', 'No transcript for this lane yet — nothing to count.');
  const parts = [
    `${usage.replies} replies`,
    `${shortCount(usage.outputTokens)} written`,
    `${shortCount(usage.contextTokens)} context`,
    `${shortCount(usage.cacheReadTokens)} off cache`,
  ];
  if (usage.model) parts.push(usage.model);
  return told('cost', parts.join(' | '));
}

async function mcpReport(services: CommandServices, lane: LaneFacts, threadId: string | undefined): Promise<Reply> {
  if (lane.routing === 'codex-cli') {
    const live = await readCodexMcpStatus(services.agent.getCodexSessionId(threadId) || undefined);
    return told('mcp', live === null
      ? 'Codex live MCP inventory unavailable — no Claude lane was substituted.'
      : summarizeCodexMcpStatus(live));
  }

  const configured = services.agent.getMcpStatus();
  if (lane.managesMcp) {
    const rows = configured.map((s) => `${s.name}: ${s.status === 'connected' ? 'ok' : s.status} (${s.toolCount} tools)`);
    return told('mcp', rows.join(' | ') || 'No MCP servers configured');
  }

  // What this window actually holds, by name: a list of what we can
  // see rather than a count of what we cannot. That count was wrong too; it
  // called seven working servers sign-in cases when this session had simply
  // never attempted them. Cortex is in the held list as well: on this lane the
  // backend calls its worker directly, so the CLI's logs never mention it.
  const held = await readAllHeldServers();
  if (held?.length) return told('mcp', summarizeSessionMcp(held));

  // A lane still waking has no per-session log yet, but its transcript
  // already knows what did NOT arrive.
  const inventory = readLaneMcpInventory();
  if (inventory) return told('mcp', summarizeLaneMcp(inventory));

  // No transcript either: ask the CLI, which at least reaches the servers,
  // and say which reading this is.
  const reachable = await readLiveMcpStatus();
  if (reachable) return told('mcp', `${summarizeMcpLive(reachable)} — reachable from this box; this lane's own list was unreadable`);

  // Never dress configuration up as a reading.
  return told('mcp', `Live check unavailable — showing what is CONFIGURED, not what is connected: ${configured.length} on ${laneName(lane.routing)}. ${configured.map((s) => s.name).join(', ')}`);
}

function triggerList(): Reply {
  const every = listTriggers();
  if (!every.length) return told('triggers', 'No triggers set');
  const described = every.map((t) => `${t.label} (${t.kind}, ${t.status})`).join(', ');
  return told('triggers', `${getActiveTriggers().length} active / ${every.length} total — ${described}`);
}

/** Sends the last message the person wrote in this thread to the lane again. */
async function retryLast(threadId: string | undefined, services: CommandServices): Promise<Reply> {
  if (!threadId) return refused('retry', 'No active thread');
  const recent = getMessages({ threadId, limit: 20 });
  let lastAsk: (typeof recent)[number] | undefined;
  for (let i = recent.length - 1; i >= 0 && !lastAsk; i--) if (recent[i].role === 'user') lastAsk = recent[i];
  if (!lastAsk) return refused('retry', 'No message found to retry');
  const thread = getThread(threadId);
  await services.agent.processMessage(
    threadId,
    lastAsk.content,
    thread ? { name: thread.name, type: thread.type } : undefined,
    { platform: 'web', inboundSequence: lastAsk.sequence },
  );
  return quiet('retry');
}

async function manualWake(kind: string, services: CommandServices): Promise<Reply> {
  if (!services.orchestrator) return refused('wake', 'Orchestrator not running');
  const wakeType = kind || 'manual';
  await services.orchestrator.triggerManualWake(wakeType);
  return told('wake', `Wake cycle triggered (${wakeType})`);
}
