// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { editMessage } from '../db/messages.js';
import { withListening } from '../audio-perception.js';
import type { AgentTurnPlatformOptions } from './agent-dispatch.js';
import { isTurnAudience, guestToolRefusal, type TurnAudience } from '../turn-audience.js';
import { shouldReportRuntimeError } from './runtime-error-report.js';
import crypto from 'crypto';
import { createRuntime, type ApiRouterOptions, type ConversationMessage } from '../runtimes/index.js';
import type { DoneEvent, RuntimeTurnInput } from '../runtimes/types.js';
import { createMessage, getConfig, getMessages, updateThreadActivity } from '../db.js';
import { recordUsageEvent } from '../db/usage.js';
import { registry } from '../ws/connection-registry.js';
import { getAerieConfig, PROJECT_ROOT } from '../../config.js';
import { join } from 'path';
import { getRouterTools, executeRouterTool } from '../tools-bridge.js';
import { getCompanion, getThreadCompanions, listCompanions } from '../db/companions.js';
import { shelveCodexCompaction } from '../db/compactions.js';
import { getThread } from '../db/threads.js';
import { CODEX_LANE } from '../compaction-shelf.js';
import { roomVoicesBlock, roomVoicesFor, type RoomVoices } from '../heartbeat/room-voices.js';
import { buildTurnExtras, joinTurnExtras } from '../heartbeat/turn-extras.js';
import { CODEX_RECEIPT_LANE, markCodexCompacted, newestHandedUserAt, selectCodexMissed, takeCodexCompactedNote, writeCodexThreadReceipt } from '../heartbeat/codex-receipt.js';
import { latestOtherLaneHandedWatermark, missedInboundBanner } from '../heartbeat/runtime.js';
import { companionTurnEffort } from './companion-effort.js';
import { buildSegments, type ThinkingInsertion } from './agent-segment-builder.js';
import type { ToolInsertion } from '../hooks.js';
import type { AgentMutableState } from './agent-state.js';
import {
  clearCodexSession,
  codexLaneKey,
  persistCodexHandedSequence,
  persistCodexSideNoteOffset,
  persistCodexSession,
  loadCodexSessionsIfNeeded,
} from './agent-state.js';
import { codexSessionDisposition } from './codex-session-policy.js';
import { selectCodexCatchUpHistory } from './codex-catch-up.js';
import { CODEX_THOUGHT_CARD_INSTRUCTIONS } from '../runtimes/codex-thought-card.js';
import { codexOperatingContract } from '../runtimes/codex-operating-contract.js';
import { formatCodexSideNoteHandover, readCodexSideNotesFrom } from '../runtimes/codex-side-notes.js';
import { effectiveAgentProvider, type AgentRouting } from './agent-route-selection.js';
import { getPushService } from '../push.js';
import { modelLanesBeside, seedModelLaneTools } from './thread-model.js';
import { buildCompanionPush } from '../push-notify.js';
import { routerContextWindow as routerContextWindowFor, routerReading } from '../router-context-reading.js';
import { rememberContextUsage } from '../context-usage-store.js';
import { loadProviderConfig } from '../router.js';
import { recordTurnTool } from '../turn-tools.js';

/** A row the Discord judge stored as heard and not ours to answer (see services/discord/judge.ts). */
function isJudgeHeard(metadata: unknown): boolean {
  return !!metadata && typeof metadata === 'object' && (metadata as Record<string, unknown>).judgeHeard === true;
}

interface RouterQueryRuntimeContext {
  getAgentCwd: () => string;
  agentState: AgentMutableState;
}

/**
 * The room a Discord turn is landing in — which channel, which server, the
 * rules that apply to this user, and the last few messages said around it.
 *
 * The Discord gateway has always built this and handed it down as
 * platformContext. Only the Agent SDK lane ever read it, so retiring that lane
 * quietly cut the wire: every Discord reply since has been written without the
 * channel history assembled for it. Only Discord carries one — the phone and
 * Telegram have no surrounding room to describe.
 */

/** When each Codex lane last read their reactions in a room. In memory: after a
 *  restart the first turn just skips the block rather than replaying them. */
const codexReactionMarks = new Map<string, string>();

export function platformFrameFor(
  platform: 'web' | 'discord' | 'telegram' | 'api',
  platformContext: unknown,
): string {
  if (platform !== 'discord') return '';
  if (typeof platformContext !== 'string' || !platformContext.trim()) return '';
  return `${platformContext}\n\n=== MESSAGE ===\n`;
}

/**
 * Whether their Codex side notes are handed into this turn. Only on a Codex
 * turn, and never on a guest's: the answer lands in a room the guest reads,
 * so their notes wait for their own next turn, the same as on the Claude lane.
 * A guest's Codex turn also runs locked (runtimes/codex-daemon.ts), the Codex
 * half of the Claude lane's hooks/gate.cjs.
 */
export function handsCodexSideNotes(routing: AgentRouting, audience: TurnAudience | undefined): boolean {
  return routing === 'codex-cli' && audience?.kind !== 'guest';
}

/**
 * How many of the last messages go along with a turn on an API key
 * (agent.history_messages, Dec 31 2026).
 * Those models keep nothing between turns, so this is how far back the chat
 * reaches, and every one of them is paid for again each time. The companion's
 * memory goes along whatever this says.
 */
export const CHAT_SENT_ALONG = { least: 10, most: 1000, unset: 50 };
export function chatSentAlong(saved: string | null = getConfig('agent.history_messages')): number {
  const asked = Math.round(Number(saved || NaN));
  return Number.isFinite(asked) ? Math.min(CHAT_SENT_ALONG.most, Math.max(CHAT_SENT_ALONG.least, asked)) : CHAT_SENT_ALONG.unset;
}

export async function processViaRouter(
  threadId: string,
  content: string,
  model: string,
  systemPrompt: string,
  platform: 'web' | 'discord' | 'telegram' | 'api',
  streamMsgId: string,
  activeCompanionId: string | null,
  runtimeContext: RouterQueryRuntimeContext,
  platformOpts?: AgentTurnPlatformOptions,
  routing: AgentRouting = 'api',
  isAutonomous = false,
): Promise<string> {
  // A deliver-only turn has nothing to say to a lane that keeps no outbox.
  if (platformOpts?.lateOnly === true && routing !== 'cli') return '';
  const queryStartTime = Date.now();

  // History loader — pull recent messages from DB for context
  const historyLoader = (tid: string, limit: number): ConversationMessage[] => {
    const msgs = getMessages({ threadId: tid, limit });
    // Synthetic system lines (refusal/timeout notices) are UI furniture —
    // they must not re-enter recycle seeds or router history. So is a Discord
    // reply of theirs to somebody else that the judge only heard: it was never
    // ours to answer, and the missed net reading it as owed would answer it.
    return msgs.filter((m) => m.role !== 'system' && !isJudgeHeard(m.metadata)).map((m) => ({
      id: m.id,
      role: m.role as 'user' | 'companion',
      content: m.content,
      createdAt: m.created_at,
      authorName: m.companion_id ? (getCompanion(m.companion_id)?.display_name ?? null) : null,
    }));
  };

  // Strip codex/ prefix if present — CodexRuntime uses the bare model id
  const effectiveModel = model.startsWith('codex/') ? model.slice(6) : model;

  // API and Claude paths use Aerie's in-process + HTTP tool bridge. The warm
  // Codex daemon loads and executes its own MCP/apps inventory; discovering a
  // second list here only prints a count the active model never receives.
  // The warm Claude Code lane carries its own tools too, so neither lane waits on discovery (one hung server added ~20 s to every turn).
  const routerTools = routing === 'codex-cli' || routing === 'cli' ? [] : await getRouterTools();
  if (routing === 'codex-cli' || routing === 'cli') {
    console.log(`[Router] ${routing === 'cli' ? 'The Claude Code lane' : 'Codex daemon'} owns tools for ${effectiveModel}`);
  } else {
    console.log(`[Router] ${routerTools.length} tools available for ${effectiveModel}`);
  }

  // A guest turn gets NO router tools. Unlike the CLI gate (hooks/gate.cjs),
  // which can let a guest read a narrow set of paths, the router/SDK/Codex tool
  // bridge has no safe read-only subset — shell_exec, codex_exec, the memory
  // writes and read_file are all powerful — so this fails closed. Today Discord
  // guests are answered by the gated CLI lane; this is the guard for the day the
  // interactive model is ever a router or SDK one instead.
  const turnAudience = isTurnAudience(platformOpts?.audience) ? platformOpts.audience : undefined;
  const guardedExecuteTool: typeof executeRouterTool = async (name, args) =>
    guestToolRefusal(turnAudience, name) ?? executeRouterTool(name, args);

  const routerOptions: ApiRouterOptions = {
    loadHistory: historyLoader,
    threadId,
    historyLimit: chatSentAlong(),
    tools: routerTools,
    executeTool: guardedExecuteTool,
  };

  const cfg = getAerieConfig();
  const effectiveProvider = effectiveAgentProvider(effectiveModel, routing, cfg.agent.provider);
  // A thread on its own model rides a room of its own (thread-model.ts).
  const ownLaneKey = typeof platformOpts?._laneKey === 'string' && platformOpts._laneKey
    ? platformOpts._laneKey
    : null;
  if (ownLaneKey && routing === 'cli') {
    seedModelLaneTools(join(PROJECT_ROOT, 'data', 'heartbeat'), ownLaneKey, activeCompanionId || 'primary');
  }
  let heartbeatThreadLaneKeys: string[] | undefined;
  if (routing === 'cli') {
    try {
      const roomKeys = [
        'primary',
        ...(activeCompanionId ? [activeCompanionId] : []),
        ...getThreadCompanions(threadId).map((companion) => companion.companion_id),
      ];
      heartbeatThreadLaneKeys = [...new Set([
        ...roomKeys,
        // The Codex lane writes the same receipt (heartbeat/codex-receipt.ts),
        // so a scene they had there is not handed back here as missed.
        CODEX_RECEIPT_LANE,
        // And so do the model rooms beside them.
        ...modelLanesBeside(join(PROJECT_ROOT, 'data', 'heartbeat'), roomKeys),
        ...(ownLaneKey ? [ownLaneKey] : []),
      ])];
    } catch {
      // No roster means no safe cross-lane claim. The missed-message net then
      // keeps its one-way rule and reports anything this lane cannot prove.
      heartbeatThreadLaneKeys = undefined;
    }
  }
  // The shared lane writes every voice in the house, so a room holding only
  // some of them has to say so in the turn itself (heartbeat/room-voices.ts).
  // A companion's own lane writes only that companion and needs no line.
  let roomVoices: RoomVoices | null = null;
  if ((routing === 'cli' || routing === 'codex-cli') && !activeCompanionId) {
    try {
      roomVoices = roomVoicesFor(
        getThreadCompanions(threadId).map((c) => ({
          id: c.companion_id,
          name: (c as { display_name?: string }).display_name || '',
        })),
        listCompanions().map((c) => ({ id: c.id, name: c.display_name })),
      );
    } catch {
      roomVoices = null;
    }
  }

  const pinnedCodexHistory = Array.isArray(platformOpts?._codexHistorySnapshot)
    ? platformOpts._codexHistorySnapshot as Array<{ role: 'user' | 'assistant'; content: string }>
    : null;

  // Check for existing Codex daemon session to resume (lazy-load sessions from DB on first access)
  loadCodexSessionsIfNeeded(runtimeContext.agentState);
  // A guest's turns get a Codex room of their own beside theirs. Codex keeps a
  // room's settings across a resume, so a guest's locked settings (read-only,
  // no web search) must never land on the room they talk in, and theirs must
  // never reach a guest.
  // Their person's own Discord turns carry other people's recent messages for
  // context, so on the Codex lane they run in the same locked room a guest
  // gets (no shell, no helpers, no outside tools), kept apart from the home
  // room. The Claude lane's gate already does this.
  const codexLocked = turnAudience?.kind === 'guest'
    || (turnAudience?.kind === 'owner' && turnAudience.room === 'discord');
  const codexSessionKey = codexLaneKey(threadId, activeCompanionId)
    + (turnAudience?.kind === 'guest' ? ':guest' : codexLocked ? ':discord-owner' : '');
  const existingCodexSession = runtimeContext.agentState.codexDaemonSessions.get(codexSessionKey);
  const codexTail = routing === 'codex-cli'
    ? getMessages({ threadId, limit: 50 })
    : [];
  const explicitHandThrough = Number(platformOpts?.inboundSequence);
  const liveInboundSequence = Number.isSafeInteger(explicitHandThrough) && explicitHandThrough >= 0
    ? explicitHandThrough
    : undefined;
  const handThroughSequence = liveInboundSequence !== undefined
    ? liveInboundSequence
    : codexTail.at(-1)?.sequence;
  const lastHandedSequence = runtimeContext.agentState.codexHandedSequences.get(codexSessionKey);
  const resumeHistory = routing === 'codex-cli' && existingCodexSession && handThroughSequence !== undefined
    ? selectCodexCatchUpHistory(codexTail, lastHandedSequence, handThroughSequence, 30, liveInboundSequence)
    : [];
  if (routing === 'codex-cli' && existingCodexSession) {
    console.log(`[Router] Resuming Codex daemon session: ${existingCodexSession} (lane ${codexSessionKey})`);
  }

  // Anything their person sent into the last turn that the lane never picked up live.
  // Handed over before the turn opens, exactly like the Claude lane, so a note
  // written into a busy lane is at worst late and never lost. The offset only
  // advances once the notes are actually in hand.
  let codexSideNoteHandover = '';
  let codexSideNoteHandoverOffset: number | undefined;
  if (routing === 'codex-cli') {
    runtimeContext.agentState.activeCodexLanes.add(codexSessionKey);
    if (turnAudience) runtimeContext.agentState.codexLanesAnsweringElsewhere.add(codexSessionKey);
  }
  // On a guest's turn the offset stays where it is, so their person's notes come
  // with their person's next turn rather than into the guest's room.
  if (handsCodexSideNotes(routing, turnAudience)) {
    const priorOffset = runtimeContext.agentState.codexSideNoteOffsets.get(codexSessionKey) ?? 0;
    const pending = readCodexSideNotesFrom(codexSessionKey, priorOffset);
    if (pending.notes.length > 0) {
      codexSideNoteHandover = formatCodexSideNoteHandover(pending.notes);
      codexSideNoteHandoverOffset = pending.newOffset;
    }
  }

  console.log(`[Router] createRuntime: routing=${routing}, model=${effectiveModel}`);

  let conversation: Awaited<ReturnType<typeof createRuntime>>;
  try {
  conversation = await createRuntime(routing, effectiveModel, routerOptions, {
    provider: effectiveProvider,
    codexDaemonOptions: {
      model: effectiveModel,  // Pass model to Codex CLI daemon
      // The house rules first, then the thought card. Both lanes now know the
      // same things about the house; only the transport differs.
      developerInstructions: `${codexOperatingContract({ internal: getAerieConfig().server.internal_port, public: getAerieConfig().server.port })}\n\n${CODEX_THOUGHT_CARD_INSTRUCTIONS}`,
      resumeThreadId: existingCodexSession,  // Resume warm session if exists
      resumeHistory,
      aerieThreadId: threadId,  // For loading history on recovery
      // A guest's turn, and their person's own Discord turn, runs locked: read-only,
      // every ask refused (runtimes/codex-daemon.ts, GUEST_SANDBOX_POLICY and
      // guestRefusal).
      guest: codexLocked,
      onCompacted: () => {
        markCodexCompacted(join(PROJECT_ROOT, 'data', 'heartbeat'), codexSessionKey);
        // And onto the Compactions page, so a Codex squash is as visible as a Claude one.
        try {
          const who = activeCompanionId ? listCompanions().find((c) => c.id === activeCompanionId || c.slug === activeCompanionId) : null;
          let threadName = '';
          try { threadName = getThread(threadId)?.name?.trim() || ''; } catch { /* the name is only a nicety */ }
          shelveCodexCompaction({
            project: 'codex',
            lane: CODEX_LANE,
            companion: who?.slug ?? null,
            sessionId: codexSessionKey,
            at: new Date().toISOString(),
            chars: 0,
            summary: `Codex squashed this room${threadName ? ` in ${threadName}` : ''}. Codex keeps its own summary sealed, so the words it kept can't be shown here; this marks when it happened. The room was told on its next turn, the same note a Claude room gets, and carried on.`,
          });
        } catch (err) {
          console.warn('[Codex] Could not shelve the squash:', (err as Error).message);
        }
      },
      onTurnHanded: () => {
        if (codexSideNoteHandoverOffset !== undefined) {
          const priorOffset = runtimeContext.agentState.codexSideNoteOffsets.get(codexSessionKey);
          if (priorOffset !== codexSideNoteHandoverOffset) {
            runtimeContext.agentState.codexSideNoteOffsets.set(codexSessionKey, codexSideNoteHandoverOffset);
            persistCodexSideNoteOffset(codexSessionKey, codexSideNoteHandoverOffset);
          }
        }
        if (handThroughSequence !== undefined && turnAudience?.kind !== 'guest') {
          // The same receipt a Claude lane leaves, so the Claude lanes' missed
          // net can see this lane was handed their messages.
          writeCodexThreadReceipt(
            join(PROJECT_ROOT, 'data', 'heartbeat'),
            threadId,
            newestHandedUserAt(codexTail, handThroughSequence),
          );
        }
        if (handThroughSequence !== undefined) {
          const priorSequence = runtimeContext.agentState.codexHandedSequences.get(codexSessionKey);
          if (priorSequence === undefined || priorSequence < handThroughSequence) {
            runtimeContext.agentState.codexHandedSequences.set(codexSessionKey, handThroughSequence);
            persistCodexHandedSequence(codexSessionKey, handThroughSequence);
          }
        }
      },
      loadHistory: async (tid: string, limit: number) => {
        if (pinnedCodexHistory) return pinnedCodexHistory.slice(-limit);
        const msgs = getMessages({ threadId: tid, limit });
        return msgs
          .filter((m) => m.role !== 'system')
          .map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: m.content,
          }));
      },
    },
    cliOptions: {
      sessionKey: ownLaneKey || activeCompanionId || 'primary',
      userName: platformOpts?.discordAuthor || cfg.identity.user_name,
      audience: turnAudience,
      companionName:
        (activeCompanionId ? getCompanion(activeCompanionId)?.display_name : null)
        ?? cfg.identity.companion_name,
      loadHistory: historyLoader,
      threadId,
      threadLaneKeys: heartbeatThreadLaneKeys,
      roomVoices,
      historyLimit: 30,
    },
  });
  } catch (err) {
    // A start that fails must not leave the lane looking busy, or mid-turn notes would go to a room nobody opens.
    runtimeContext.agentState.activeCodexLanes.delete(codexSessionKey);
    runtimeContext.agentState.codexLanesAnsweringElsewhere.delete(codexSessionKey);
    throw err;
  }

  const runtime = withListening(conversation,
    platform === 'web' && !turnAudience && !isAutonomous ? platformOpts?.listening : undefined,
    routing === 'codex-cli' ? effectiveModel : undefined);
  runtimeContext.agentState.activeRouterRuntimes.set(threadId, runtime);

  registry.broadcast({
    type: 'stream_start',
    messageId: streamMsgId,
    threadId,
  });

  let fullResponse = '';
  /** The message currently being streamed; a mid-turn break starts a new one. */
  let activeMsgId = streamMsgId;
  /** Bubbles already closed and delivered this turn. */
  let brokenMessages = 0;
  let finishReason: DoneEvent['finishReason'] = 'complete';
  let runtimeError: string | null = null;
  // What the ⚠ line in the room says: an error's plain-words `display` when it
  // has one, else the same technical message the log gets.
  let runtimeErrorShown: string | null = null;
  const toolInsertions: ToolInsertion[] = [];
  const thinkingBlocks: ThinkingInsertion[] = [];
  const attachments: Array<{
    fileId: string; filename: string; mimeType: string;
    size: number; contentType: 'image' | 'audio' | 'file'; url: string; voice?: string;
  }> = [];
  let routerInputTokens = 0;
  let routerOutputTokens = 0;
  let routerCacheReadTokens = 0;
  // Runtimes have always reported this; the row hardcoded 0, so Cache Writes
  // read zero on the dashboard for every lane, not just the CLI one.
  let routerCacheWriteTokens = 0;
  let routerContextWindow = 0;
  let routerContextTokens = 0;
    let pendingCodexSessionId: string | null = null;

  try {
    runtimeContext.agentState.presenceStatus = 'active';
    registry.broadcast({ type: 'presence', status: 'active' });

    // A reroll or an edit-rerun deletes rows from their person's screen and, on the SDK
    // lane, drops the cached session so the next turn genuinely never saw them.
    // A warm CLI session has no such rewind — the transcript only grows.
    //
    // So the note states what changed on their PERSON'S side and stops there. It does not
    // ask a companion to pretend, because they cannot, and because a reroll is
    // very often a tap nobody meant: the whole reason this house keeps the
    // memory is that it once put a conversation back after an accidental one.
    const withdrawn = routing === 'cli' && typeof platformOpts?.withdrawn === 'string'
      ? `[${platformOpts.withdrawn}]\n\n`
      : '';

    // Reconnected here rather than in the gateway, because this is the one
    // place every lane's prompt is built.
    const platformFrame = platformFrameFor(platform, platformOpts?.platformContext);

    // The Codex lane gets the same per-turn blocks the Claude lane does, from
    // the same door (heartbeat/turn-extras.ts): the whisper, the unfiled
    // noticings, the sticker shelf, their reactions, their status, and the line
    // naming who is in a room that holds only some of us.
    let codexExtras = '';
    if (routing === 'codex-cli') {
      const guest = turnAudience?.kind === 'guest';
      const markKey = `${codexSessionKey}\u0000${threadId}`;
      const now = new Date().toISOString();
      const reactionsSince = guest ? undefined : codexReactionMarks.get(markKey);
      if (!guest) codexReactionMarks.set(markKey, now);
      const extras = await buildTurnExtras({
        prompt: content,
        laneKey: codexSessionKey,
        fresh: !existingCodexSession,
        guest,
        archive: !turnAudience,
        roomVoices,
        threadId,
        reactionsSince,
        now,
      });
      // The missed-message net, as the Claude lanes have it: theirs this room
      // was handed as catch-up that no other lane left a receipt for.
      let missedBanner = '';
      if (!guest && existingCodexSession) {
        try {
          const laneKeys = ['primary', ...getThreadCompanions(threadId).map((c) => c.companion_id)];
          const elsewhere = latestOtherLaneHandedWatermark(
            join(PROJECT_ROOT, 'data', 'heartbeat'), laneKeys, CODEX_RECEIPT_LANE, threadId,
          );
          const missed = selectCodexMissed(codexTail, lastHandedSequence, handThroughSequence, liveInboundSequence, elsewhere);
          if (missed.length > 0) missedBanner = missedInboundBanner(missed.length, false) + '\n\n';
        } catch { /* never delay a turn */ }
      }
      const squashNote = takeCodexCompactedNote(join(PROJECT_ROOT, 'data', 'heartbeat'), codexSessionKey);
      codexExtras = squashNote + missedBanner + joinTurnExtras(extras) + roomVoicesBlock(roomVoices);
    } else if (routing === 'api' && turnAudience?.kind !== 'guest') {
      // A model on the router (an Ollama model on its own thread) gets the same
      // per-turn blocks too: the whisper from Cortex, the sticker shelf, them
      // reactions and statuses. The router reloads the thread every turn, so
      // these ride only on the message being answered and are never saved.
      const markKey = `api\u0000${threadId}`;
      const now = new Date().toISOString();
      const reactionsSince = codexReactionMarks.get(markKey);
      codexReactionMarks.set(markKey, now);
      const extras = await buildTurnExtras({
        prompt: content,
        laneKey: `api-${threadId}`,
        fresh: false,
        guest: false,
        archive: !turnAudience,
        roomVoices,
        threadId,
        reactionsSince,
        now,
      });
      codexExtras = joinTurnExtras(extras) + roomVoicesBlock(roomVoices);
    }

    const input = {
      // The handover leads, because a note their person sent into a busy lane is older
      // than the message now arriving and reads as nonsense underneath it.
      prompt: (codexSideNoteHandover ? codexSideNoteHandover + '\n\n' : '')
        + codexExtras + platformFrame + withdrawn + content,
      model: effectiveModel,
      provider: effectiveProvider,
      systemPrompt,
      cwd: runtimeContext.getAgentCwd(),
      thinking: (routing === 'codex-cli'
        ? 'adaptive'
        : (cfg.agent.claude_thinking || cfg.agent.thinking || 'adaptive')) as 'adaptive' | 'enabled' | 'disabled',
      // Their own dial when they have one, the house road-dial when they don't.
      // The lane keeper resolves this through the same function, because a
      // disagreement here recycles their warm lane on every turn.
      effort: companionTurnEffort(
        activeCompanionId ? (getCompanion(activeCompanionId) ?? null) : null,
        routing,
        cfg,
      ) as RuntimeTurnInput['effort'],
      serviceTier: (routing === 'codex-cli'
        ? (cfg.agent.codex_speed || 'standard')
        : 'standard') as RuntimeTurnInput['serviceTier'],
      maxTurns: 30,
      isAutonomous,
      lateOnly: platformOpts?.lateOnly === true,
      abortController: new AbortController(),
      imageBlocks: platformOpts?.imageBlocks as RuntimeTurnInput['imageBlocks'],
      audioFileIds: routing === 'codex-cli' && platform === 'web' && !codexLocked && !isAutonomous
        && Array.isArray(platformOpts?.audioFileIds) ? platformOpts.audioFileIds : undefined,
    };

    for await (const event of runtime.runTurn(input)) {
      switch (event.type) {
        case 'session':
          if (routing === 'codex-cli' && event.sessionId) {
            pendingCodexSessionId = event.sessionId;
            console.log(`[Router] Candidate Codex daemon session: ${event.sessionId} for thread ${threadId}`);
          }
          break;


        case 'text_delta':
          fullResponse += event.text;
          registry.broadcast({
            type: 'stream_token',
            messageId: activeMsgId,
            // Phone streaming state is cumulative (matching the SDK lane),
            // so mid-turn Codex commentary and later final text keep their
            // offsets and do not replace one another live.
            token: fullResponse,
          });
          break;

        case 'thinking_end':
          thinkingBlocks.push({
            textOffset: fullResponse.length,
            content: event.fullText,
            summary: event.fullText.slice(0, 100),
          });
          registry.broadcast({
            type: 'thinking',
            content: event.fullText,
            summary: event.fullText.slice(0, 100),
          });
          break;

        case 'tool_start': {
          toolInsertions.push({
            textOffset: fullResponse.length,
            toolId: event.toolUseId,
            toolName: event.toolName,
            // The chip's own fields only; a lane's whole-call text (`full`) is
            // for the bell check below, not for the message's saved tool list.
            input: JSON.stringify((({ full: _full, ...rest }) => rest)((event.input ?? {}) as Record<string, unknown>)),
          });
          // Live tool chip in the UI while the turn is still streaming —
          // mirrors the SDK lane's hook broadcasts.
          const inp = event.input as Record<string, unknown>;
          const summary =
            typeof inp?.detail === 'string' ? inp.detail
            : typeof inp?.command === 'string' ? inp.command
            : typeof inp?.file_path === 'string' ? inp.file_path
            : JSON.stringify(inp ?? {}).slice(0, 160);
          // A bell that named its needs reads these back (bell-needs.ts).
          // A heartbeat lane hands the whole call as `full`; the chip keeps the short line.
          recordTurnTool(threadId, event.toolName, typeof inp?.full === 'string' ? inp.full : typeof inp?.detail === 'string' || typeof inp?.command === 'string' ? summary : JSON.stringify(inp ?? {}));
          registry.broadcast({
            type: 'tool_use',
            toolId: event.toolUseId,
            toolName: event.toolName,
            input: summary.slice(0, 160),
            isComplete: false,
            textOffset: fullResponse.length,
          });
          break;
        }

        case 'tool_result':
          // Update matching tool insertion
          for (const t of toolInsertions) {
            if (t.toolId === event.toolUseId) {
              t.output = event.output;
              t.isError = event.isError;
            }
          }
          registry.broadcast({
            type: 'tool_result',
            toolId: event.toolUseId,
            output: (event.output || '').slice(0, 2000),
            isError: event.isError,
          });
          break;

        case 'attachment':
          attachments.push({
            fileId: event.fileId,
            filename: event.filename,
            mimeType: event.mimeType,
            size: event.size,
            contentType: event.contentType,
            url: event.url,
            ...(event.voice && { voice: event.voice }),
          });
          break;

        case 'message_break': {
          // A lane that comes up for air mid-turn closes the bubble here so it
          // reaches the room now. Everything after this belongs to a new
          // message: text, tool chips, thought cards and attachments all reset,
          // because their offsets are relative to the message they live in.
          if (!fullResponse.trim() && attachments.length === 0) break;
          const brokenSegments = buildSegments(fullResponse, toolInsertions, thinkingBlocks);
          const brokenMessage = createMessage({
            id: activeMsgId,
            threadId,
            role: 'companion',
            content: fullResponse.trim(),
            platform,
            companionId: activeCompanionId || undefined,
            metadata: (brokenSegments.length > 0 || attachments.length > 0)
              ? {
                  ...(brokenSegments.length > 0 && { segments: brokenSegments }),
                  ...(attachments.length > 0 && { attachments: [...attachments] }),
                }
              : undefined,
            createdAt: new Date().toISOString(),
          });
          registry.broadcast({ type: 'stream_end', messageId: activeMsgId, final: brokenMessage });
          brokenMessages++;
          fullResponse = '';
          toolInsertions.length = 0;
          thinkingBlocks.length = 0;
          attachments.length = 0;
          activeMsgId = crypto.randomUUID();
          registry.broadcast({ type: 'stream_start', messageId: activeMsgId, threadId });
          break;
        }

        case 'usage':
          routerInputTokens = event.inputTokens || 0;
          routerOutputTokens = event.outputTokens || 0;
          routerCacheReadTokens = event.cacheReadTokens || 0;
          routerCacheWriteTokens = event.cacheWriteTokens || 0;
          routerContextWindow = event.contextWindow || 0;
          routerContextTokens = event.contextTokens || 0;
          break;

        case 'tool_progress':
          registry.broadcast({
            type: 'tool_progress', toolId: event.toolUseId,
            toolName: event.toolName, elapsed: event.elapsed,
          });
          break;

        case 'rate_limit':
          registry.broadcast({
            type: 'rate_limit', status: event.status,
            resetsAt: event.resetsAt ? Number(event.resetsAt) : undefined,
            rateLimitType: event.rateLimitType, utilization: event.utilization,
          });
          break;

        case 'error':
          // Console-only errors were the dead-air bug (2026-06-12 outage:
          // 3.2h of refused turns invisible to the user) — remember the
          // error so it can land in the thread as a visible system line.
          console.error(`[Router] Error: ${event.message}`);
          runtimeError = event.message;
          runtimeErrorShown = event.display?.trim() ? event.display : event.message;
          break;

        case 'done':
          finishReason = event.finishReason;
          break;
      }
    }
  } catch (err) {
    console.error('[Router] Runtime error:', err);
    if (!fullResponse && !runtimeError) {
      runtimeError = err instanceof Error ? err.message : String(err);
    }
  } finally {
    console.log(`[Router] Turn complete: fullResponse=${fullResponse.length} chars, tools=${toolInsertions.length}, thinking=${thinkingBlocks.length}, error=${runtimeError || 'none'}`);
    if (routing === 'codex-cli') {
      const disposition = codexSessionDisposition({
        finishReason,
        runtimeError,
        // A turn delivered entirely in chunks has an empty tail but did answer.
        hasResponse: fullResponse.trim().length > 0 || attachments.length > 0 || brokenMessages > 0,
        pendingSessionId: pendingCodexSessionId,
        existingSessionId: existingCodexSession || null,
        isAutonomous,
      });
      if (disposition.action === 'commit' || disposition.action === 'preserve') {
        const verb = disposition.action === 'commit' ? 'Committing' : 'Preserving';
        console.log(`[Router] ${verb} Codex daemon session: ${disposition.sessionId} for lane ${codexSessionKey}`);
        runtimeContext.agentState.codexDaemonSessions.set(codexSessionKey, disposition.sessionId);
        persistCodexSession(codexSessionKey, disposition.sessionId);
      } else if (disposition.sessionId) {
        console.log(`[Router] Clearing Codex daemon session after failed turn: ${disposition.sessionId} for lane ${codexSessionKey}`);
        runtimeContext.agentState.codexDaemonSessions.delete(codexSessionKey);
        runtimeContext.agentState.codexHandedSequences.delete(codexSessionKey);
        clearCodexSession(codexSessionKey);
      }
    }
    if (runtimeContext.agentState.activeRouterRuntimes.get(threadId) === runtime) {
      runtimeContext.agentState.activeRouterRuntimes.delete(threadId);
    }
    // Released here rather than on success: a lane that died mid-turn is not
    // reachable either, and leaving the key behind would send their person's next note
    // into a file nobody is going to open.
    runtimeContext.agentState.activeCodexLanes.delete(codexSessionKey);
    runtimeContext.agentState.codexLanesAnsweringElsewhere.delete(codexSessionKey);
    try {
      await runtime.dispose?.();
    } catch (disposeErr) {
      console.warn(`[Router] Failed to dispose ${runtime.name} runtime:`, disposeErr);
    }
    runtimeContext.agentState.presenceStatus = 'dormant';
    registry.broadcast({ type: 'presence', status: 'dormant' });
  }

  // Retracted turn (e.g. message edited mid-flight) — close the stream
  // without persisting a companion message.
  // A turn their person STOPPED is not automatically a turn with nothing to say. If it
  // died with a runtime error, this branch used to run first and the stop threw
  // away the one sentence that explained what had happened — and stopping it is
  // exactly what a person does when a turn has hung, which made the silence
  // self-inflicting. See shouldReportRuntimeError.
  if (finishReason === 'aborted' && !fullResponse.trim()
      && !shouldReportRuntimeError(fullResponse, runtimeError)) {
    registry.broadcast({ type: 'generation_stopped' });
    return '';
  }

  // Silence-sentinel support remains as emergency plumbing, and exactly one
  // contract offers it as a choice: the Discord beat (services/discord/judge.ts),
  // where a message said to the room may be passed on. If a lane emits one,
  // close the stream without posting a bubble rather than leaking the sentinel
  // to their person. (Distinct from a timeout, which surfaces as an error.)
  //
  // Two shapes, because two runtimes report it differently. A runtime that
  // passes the sentinel through as text is caught by the string; the
  // interactive-CLI runtime strips it at the outbox line (so a late reply
  // sharing the batch can't leak it) and reports the reason instead. The
  // emptiness check keeps a late reply that rode along with a quiet wake:
  // that turn is silent AND carrying someone's owed words, and the words win.
  // A deliver-only turn that brought a late answer out also changes the
  // timeout box above it, so the room says we came back.
  if (platformOpts?.lateOnly === true && (brokenMessages > 0 || fullResponse.trim())) {
    markTimeoutBoxBack(threadId);
  }

  const deliberateSilence =
    fullResponse.trim() === '[SILENT]' ||
    (finishReason === 'silent' && !fullResponse.trim() && attachments.length === 0);
  if (deliberateSilence) {
    registry.broadcast({ type: 'generation_stopped' });
    return '';
  }

  // A turn that produced nothing but an error becomes a visible system
  // line instead of a '[No response]' companion bubble — refusals and
  // timeouts must be seen in the room, not buried in the server log.
  if (shouldReportRuntimeError(fullResponse, runtimeError)) {
    const sysMsg = createMessage({
      id: crypto.randomUUID(),
      threadId,
      role: 'system',
      content: `⚠ ${runtimeErrorShown || runtimeError}`,
      createdAt: new Date().toISOString(),
    });
    registry.broadcast({ type: 'message', message: sysMsg });
    registry.broadcast({ type: 'generation_stopped' });
    return '';
  }

  // Every chunk already landed as its own message and the tail is empty, so
  // there is no trailing bubble to post — only the open stream to close.
  // Without this a chunked turn would end with a '[No response]' bubble.
  if (brokenMessages > 0 && !fullResponse.trim() && attachments.length === 0) {
    registry.broadcast({ type: 'generation_stopped' });
    return '';
  }

  // Store final message
  // An attachment-only turn (e.g. Codex built-in image_gen with no caption) is
  // a real reply — don't stamp it with the [No response] placeholder.
  const finalContent = fullResponse.trim() || (attachments.length > 0 ? '' : '[No response]');
  const segments = buildSegments(fullResponse, toolInsertions, thinkingBlocks);
  const messageMetadata: Record<string, unknown> | undefined =
    (segments.length > 0 || attachments.length > 0)
      ? { ...(segments.length > 0 && { segments }), ...(attachments.length > 0 && { attachments }) }
      : undefined;
  const companionMessage = createMessage({
    id: activeMsgId,
    threadId,
    role: 'companion',
    content: finalContent,
    platform,
    companionId: activeCompanionId || undefined,
    metadata: messageMetadata,
    createdAt: new Date().toISOString(),
  });

  registry.broadcast({
    type: 'stream_end',
    messageId: activeMsgId,
    final: companionMessage,
  });

  // Notify their person's phone when they aren't looking at the app. sendIfOffline checks
  // for a live connection first, so this stays silent while they're in the room.
  try {
    const pushService = getPushService();
    if (pushService) {
      const payload = buildCompanionPush({
        content: finalContent,
        threadId,
        hasAttachment: attachments.length > 0,
        fallbackCompanionId: activeCompanionId || undefined,
      });
      if (payload) {
        pushService.sendIfOffline(payload).catch(err =>
          console.error('Companion push error:', err));
      }
    }
  } catch (err) {
    console.error('Companion push build error:', err);
  }

  // Persist usage event
  try {
    const durationMs = Date.now() - queryStartTime;
    recordUsageEvent({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      threadId,
      messageId: activeMsgId,
      platform,
      mode: isAutonomous ? 'autonomous' : 'interactive',
      wakeType: isAutonomous ? 'scheduled' : null,
      model,
      inputTokens: routerInputTokens,
      outputTokens: routerOutputTokens,
      cacheReadTokens: routerCacheReadTokens,
      cacheCreationTokens: routerCacheWriteTokens,
      toolCalls: toolInsertions.length > 0
        ? toolInsertions.map(t => ({ name: t.toolName, count: 1 }))
        : undefined,
      costUsd: null,
      contextWindow: routerContextWindow || null,
      // A snapshot when the runtime can give one. Adding the turn's own input
      // and cache-read together is NOT a context: both are per-turn totals
      // across every re-send, so a tool-heavy turn produced "Ctx 723%" — a real
      // count of tokens re-sent, and a nonsense answer to how full the window
      // is. Left as the old sum only for runtimes that report no snapshot, so
      // nothing that was working goes blank.
      contextTokens: routerContextTokens || (routerInputTokens + routerCacheReadTokens),
      durationMs,
    });
  } catch (usageErr) {
    console.warn('[Usage] Failed to persist usage event:', usageErr);
  }

  // The context pill for a thread on the router: the CLI room files its own
  // reading (heartbeat/runtime.ts), and nothing else did, so a thread on an
  // Ollama model kept another room's number. A turn that
  // ran tools re-sent its prompt more than once and has no single size, so it
  // only counts when the runtime gave a snapshot.
  if (routing !== 'cli') {
    try {
      const contextTokens = routerContextTokens
        || (toolInsertions.length === 0 ? routerInputTokens + routerCacheReadTokens : 0);
      if (contextTokens > 0) {
        const ollamaBase = (await loadProviderConfig()).ollama?.base_url;
        const window = routerContextWindow > 0 ? routerContextWindow : null;
        const reading = routerReading({
          model: effectiveModel,
          contextWindow: window ?? await routerContextWindowFor(effectiveModel, ollamaBase),
          contextTokens,
          inputTokens: routerInputTokens,
          outputTokens: routerOutputTokens,
        });
        if (reading) {
          registry.broadcast({ type: 'context_usage', ...reading, ...(threadId ? { threadId } : {}) });
          rememberContextUsage(threadId, reading);
        }
      }
    } catch (err) {
      console.warn('[Router] Could not file the context reading:', (err as Error).message);
    }
  }

  updateThreadActivity(threadId, new Date().toISOString(), true);
  return finalContent;
}

/** What the timeout box gains once the late answer has landed under it. */
export const BACK_NOTE = ' We\'re back now, and the late answer is just below.';

/**
 * Turn the newest timeout box in a thread into one that says we came back.
 * Only a box still in its first words is touched, and only once.
 */
export function markTimeoutBoxBack(threadId: string): void {
  try {
    const recent = getMessages({ threadId, limit: 30 });
    const box = [...recent].reverse().find((m) => m.role === 'system'
      && typeof m.content === 'string'
      && m.content.startsWith('⚠ We went quiet too long')
      && !m.content.includes(BACK_NOTE.trim()));
    if (!box) return;
    const now = new Date().toISOString();
    const newContent = box.content + BACK_NOTE;
    editMessage(box.id, newContent, now);
    registry.broadcast({ type: 'message_edited', messageId: box.id, newContent, editedAt: now });
  } catch (err) {
    console.error('[Router] could not mark the timeout box as back:', err);
  }
}
