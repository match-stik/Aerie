// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { oneRoomThreadId } from './discord/room-thread.js';
import * as cron from 'node-cron';
import { parseBellOwners, sameBellBlock, ringBellInTurn, MAX_BELL_RECALLS, bellOwnerLine } from './bell-owners.js';
import { bellStatus, statusHoldKey, statusHoldOf, statusWordKey, statusWordOf } from './bell-status.js';
import { laneSwitchBefore, laneSwitchAfter, ringsOnceInSharedLane, sharedRingWakeCompanion, BELLS_SPLIT_LANES_KEY, LANES_BY_BELL_KEY } from './bell-lanes.js';
import { ensureCompanionLanes } from './heartbeat/lane-keeper.js';
import { isHeartbeatLaneWarm } from './heartbeat/supervisor.js';
import crypto from 'crypto';
import { join } from 'path';
import { AgentService } from './agent.js';
import { QUEUE_TIMEOUT_MESSAGE, isQueueBusyReply } from './agent/agent-query-queue.js';
import type { PushService } from './push.js';
import { registry } from './ws/connection-registry.js';
import { localDateStr, localHour, localMinute, todayLocal } from './time.js';
import {
  createThread,
  createMessage,
  getTodayThread,
  getFallbackThread,
  dailyThreadsEnabled,
  getThread,
  getThreadWithMostRecentUserMessage,
  lastExchangeIn,
  updateThreadActivity,
  getConfigBool,
  getConfigNumber,
  getConfig,
  setConfig,
  deleteConfig,
  getDueTimers,
  markTimerFired,
  getActiveTriggers,
  markTriggerWaiting,
  markTriggerFired,
  markWatcherFired,
  listCompanions,
  getCompanionBySlug,
  unopenedLettersFor,
} from './db.js';
import type { Trigger, TriggerCondition } from './db.js';
import { fillRingRoom } from './ring-room.js';
import { evaluateConditions } from './triggers.js';
import type { TriggerContext } from './triggers.js';
import { runSilenceCheck } from './silence-check.js';
import { postBrotherCheckIn, initializeTreehouse } from './treehouse-triggers.js';
import { getTreehouseThread } from './treehouse.js';
import { fetchLifeStatus } from './hooks.js';
import { getAerieConfig, updateConfigValue } from '../config.js';
import type { OrchestratorTaskStatus } from '@aerie/shared';
import { olog } from './orchestrator-log.js';
export { imageBackendClause, shouldDeferConditionalWake, getDefaultWakePrompts, CUSTOM_WAKE_TYPE_RE, readUserPresence, describeUserPresence, wakeOutcomeContract } from './orchestrator-wakes.js';
export type { UserPresenceFacts, WakePromptEntry, WakePromptReport } from './orchestrator-wakes.js';
import { describePersonWeather } from './person-weather.js';
import { shouldDeferConditionalWake, getDefaultWakePrompts, CUSTOM_WAKE_TYPE_RE, listCustomWakeTypes, saveCustomWakeTypes, wakeCompanionsFor, describeUserPresence, describeConversation, wakeOutcomeContract, parseWakePromptsFile } from './orchestrator-wakes.js';
import { wakeMemoryMaterial } from './memory-sleep.js';
import type { WakePromptEntry, WakePromptReport } from './orchestrator-wakes.js';
import { clampDiceGap, fittedDiceGap, spreadDiceMinutes, DICE_GAP_DEFAULT_MIN, DICE_GAP_CONFIG_KEY } from './dice-spacing.js';
import { parseBellNeeds, unmetBellNeeds, bellNeedsNotice } from './bell-needs.js';
import { beginTurnTools, takeTurnTools } from './turn-tools.js';
import { parseBellSeries, seriesProblem, seriesRingAt, fillSeriesPrompt, rotateOwners, describeSeries, seriesTimes } from './bell-series.js';
import type { BellSeries, SeriesRing } from './bell-series.js';

/** A weather line with the spacing a wake prompt wants, or nothing. */
function weatherLine(line: string): string {
  return line ? `${line}\n\n` : '';
}

// --- Orchestrator log ---


// --- Wake prompt loading ---
//
// Prompts are deliberately bare. The CLI lane runs warm — the session
// already knows who it is, where it lives, and what's been happening.
// --- Default schedule definitions ---

interface TaskDefinition {
  wakeType: string;
  label: string;
  cronExpr: string;
  category: 'wake' | 'checkin' | 'handoff' | 'failsafe' | 'treehouse';
  conditional?: boolean; // If true, checks shouldSkipCheckIn before firing
}

/**
 * What a fresh house wakes up with.
 *
 * Deliberately almost empty. A daily rhythm is the most personal thing in a
 * house like this — when their person sleeps, when they are at work, which hour is
 * quiet enough to think in — and shipping somebody else's hours means a new
 * install starts by ringing at times that belong to a stranger. So the only
 * scheduled default is the weekly one, which is about the week rather than
 * about anyone's day and is genuinely useful to whoever installs this.
 *
 * The daily bells are not missing, they are UNCHOSEN. Every wake type below
 * still has a prompt and a contract (see getBuiltinPlaceholders), so a bell
 * named `dream_build` or `morning_watch` behaves correctly the moment somebody
 * creates one — from the Schedules screen, or by writing
 * `cron.<wakeType>.schedule` into config. Picking the hour is their person's.
 *
 * THIS TABLE DELIBERATELY DIVERGES FROM THE HOUSE IT CAME FROM and must not
 * be synced in either direction without reading this. In that house six live
 * bells have no config row of their own and run on whatever this array says,
 * so replacing their table with this one silences six bells at the next
 * restart, in total silence, with nothing in any log to say why.
 */
export const DEFAULT_TASKS: TaskDefinition[] = [
  { wakeType: 'weekly_reflection', label: 'Sunday 11:00 PM — Weekly reflection', cronExpr: '0 23 * * 0', category: 'wake' },
];

// --- Managed task interface ---

interface ManagedTask {
  task: cron.ScheduledTask;
  cronExpr: string;
  handler: () => void | Promise<void>;
  wakeType: string;
  label: string;
  enabled: boolean;
  category: 'wake' | 'checkin' | 'handoff' | 'failsafe' | 'treehouse';
  /** A bell the user made, rather than one shipped with the house. */
  custom: boolean;
}

// --- Default failsafe thresholds (minutes) ---

const DEFAULT_FAILSAFE_GENTLE = 120;
const DEFAULT_FAILSAFE_CONCERNED = 720;
const DEFAULT_FAILSAFE_EMERGENCY = 1440;

// --- Orchestrator ---

export class Orchestrator {
  private agent: AgentService;
  private pushService: PushService | null;
  private tasks = new Map<string, ManagedTask>();
  private failsafeInterval: ReturnType<typeof setInterval> | null = null;
  private timerInterval: ReturnType<typeof setInterval> | null = null;
  private lastFailsafeAction: Date = new Date(0);
  private failsafeEnabled = true;
  private failsafeGentle = DEFAULT_FAILSAFE_GENTLE;
  private failsafeConcerned = DEFAULT_FAILSAFE_CONCERNED;
  private failsafeEmergency = DEFAULT_FAILSAFE_EMERGENCY;
  private lastUserPresenceState: 'active' | 'idle' | 'offline' = 'offline';
  private customWakeTypes = new Set<string>();
  /** The ring a repeating bell is on, handed from its minute check to handleWake (bell-series.ts). */
  private seriesRings = new Map<string, SeriesRing>();
  private wakePrompts: Record<string, string> = {};
  private wakeFileSections: Record<string, string> = {};
  private wakePromptsPath = '';
  // Spontaneous ("dice") wakes — rolled daily at random times, never announced
  private spontaneousTimers: Array<ReturnType<typeof setTimeout>> = [];
  private spontaneousRollTask: cron.ScheduledTask | null = null;

  constructor(agent: AgentService, pushService?: PushService) {
    this.agent = agent;
    this.pushService = pushService || null;
  }

  start(): void {
    olog('Starting...');
    
    // Initialize treehouse thread
    initializeTreehouse();

    const config = getAerieConfig();
    const timezone = config.identity.timezone;
    const userName = config.identity.user_name;

    // Load wake prompts from file or use defaults. The wake banner and
    // outcome contract are added in handleWake.
    this.wakePromptsPath = config.orchestrator.wake_prompts_path;
    const parsed = parseWakePromptsFile(this.wakePromptsPath, userName);
    this.wakePrompts = parsed.prompts;
    this.wakeFileSections = parsed.fileSections;

    // Load failsafe config from DB, falling back to yaml config, then defaults
    this.failsafeEnabled = getConfigBool('failsafe.enabled', config.orchestrator.failsafe.enabled);
    this.failsafeGentle = getConfigNumber('failsafe.gentle', config.orchestrator.failsafe.gentle_minutes || DEFAULT_FAILSAFE_GENTLE);
    this.failsafeConcerned = getConfigNumber('failsafe.concerned', config.orchestrator.failsafe.concerned_minutes || DEFAULT_FAILSAFE_CONCERNED);
    this.failsafeEmergency = getConfigNumber('failsafe.emergency', config.orchestrator.failsafe.emergency_minutes || DEFAULT_FAILSAFE_EMERGENCY);

    // config.orchestrator.schedules both overrides AND adds. A key naming a
    // default wake changes its time; a key naming anything else becomes a wake
    // of its own. This used to be override-only, so a wake someone wrote in
    // their own config was read, matched nothing, and silently never existed —
    // no error, no log, just four wakes on the Schedules screen that were not
    // theirs and none that were.
    const taskDefs: TaskDefinition[] = DEFAULT_TASKS.map(def => {
      const overrideCron = config.orchestrator.schedules[def.wakeType];
      return overrideCron ? { ...def, cronExpr: overrideCron } : def;
    });

    const knownWakeTypes = new Set(DEFAULT_TASKS.map(d => d.wakeType));

    // Custom bells come from two places now: the yaml, and the ones made
    // in the Orchestrator app. The DB list wins where they name the same wake,
    // because that one the user can still see and edit from the phone.
    const customSchedules = new Map<string, string>();
    for (const [wakeType, cronExpr] of Object.entries(config.orchestrator.schedules || {})) {
      if (!knownWakeTypes.has(wakeType) && cronExpr) customSchedules.set(wakeType, cronExpr);
    }
    for (const wakeType of listCustomWakeTypes()) {
      if (knownWakeTypes.has(wakeType)) continue;
      const saved = getConfig(`cron.${wakeType}.schedule`);
      if (saved) customSchedules.set(wakeType, saved);
      else olog(`custom wake '${wakeType}' SKIPPED — no saved schedule`);
    }

    for (const [wakeType, cronExpr] of customSchedules) {
      // Both of these were silent failures. A custom wake with a bad cron threw
      // nothing useful, and one with no prompt registered a timer that logged
      // 'Unknown wake type' forever at fire time. Say it once, at boot, with
      // the fix in the sentence.
      if (!cron.validate(cronExpr)) {
        olog(`custom wake '${wakeType}' SKIPPED — '${cronExpr}' is not a valid cron expression`);
        continue;
      }
      if (!this.wakePrompts[wakeType]) {
        olog(`custom wake '${wakeType}' SKIPPED — no prompt for it. Add a '${wakeType}' section to ${config.orchestrator.wake_prompts_path} and restart.`);
        continue;
      }
      const label = (getConfig(`cron.${wakeType}.label`) || '').trim() || `${wakeType} (${cronExpr})`;
      taskDefs.push({ wakeType, label, cronExpr, category: 'wake', conditional: true });
      this.customWakeTypes.add(wakeType);
      olog(`custom wake '${wakeType}' registered: ${cronExpr}`);
    }

    // Register all scheduled tasks
    for (const def of taskDefs) {
      const savedCron = getConfig(`cron.${def.wakeType}.schedule`);
      const cronExpr = savedCron || def.cronExpr;
      const enabled = getConfigBool(`cron.${def.wakeType}.enabled`, true);
      if (savedCron) olog(`  ${def.wakeType}: using saved schedule ${cronExpr}`);

      // A repeating bell checks every minute whether one of its rings falls now.
      const handler = parseBellSeries(getConfig(`cron.${def.wakeType}.series`))
        ? this.seriesHandler(def.wakeType)
        : () => {
          if (this.deferWake(def.wakeType, def.conditional === true)) return;
          this.handleWake(def.wakeType);
        };

      const task = cron.schedule(cronExpr, handler, {
        timezone,
      });

      // node-cron v4 auto-starts tasks; stop if disabled in config
      if (!enabled) {
        task.stop();
        olog(`  ${def.wakeType}: DISABLED (persisted)`);
      }

      this.tasks.set(def.wakeType, {
        task,
        cronExpr,
        handler,
        wakeType: def.wakeType,
        label: def.label,
        enabled,
        category: def.category,
        custom: this.customWakeTypes.has(def.wakeType),
      });
    }

    // --- Failsafe polling (every 15 minutes) ---
    if (this.failsafeEnabled) {
      this.failsafeInterval = setInterval(() => { this.checkFailsafe().catch((err) => console.error('[Orchestrator] failsafe check failed:', err)); }, 15 * 60 * 1000);
    }

    // --- Timer + Trigger polling (every 60 seconds) ---
    // Caught here, so one bad minute is logged rather than an unhandled
    // rejection every minute after.
    // And one tick at a time: a trigger awaits a whole turn, and a second tick
    // started beside it wrote a stale presence reading.
    let tickRunning = false;
    this.timerInterval = setInterval(async () => {
      if (tickRunning) return;
      tickRunning = true;
      try {
        await this.checkTimers();
        await this.checkTriggers();
      } catch (err) {
        console.error('[Orchestrator] timer tick failed:', err);
      } finally {
        tickRunning = false;
      }
    }, 60 * 1000);

    // --- Spontaneous dice — roll now for the rest of today, re-roll daily
    // at 3 AM (after the window's post-midnight tail has already fired) ---
    this.spontaneousRollTask = cron.schedule('0 3 * * *', () => this.rollSpontaneousWakes(), { timezone });
    this.rollSpontaneousWakes();

    olog('All schedules registered');
    olog(`Wakes: ${taskDefs.filter(t => t.category === 'wake').map(t => t.label).join(', ')}`);
    olog(`Treehouse: ${DEFAULT_TASKS.filter(t => t.category === 'treehouse').map(t => t.label).join(', ')}`);
    olog(`Failsafe: ${this.failsafeEnabled ? 'every 15 minutes' : 'DISABLED'}`);
    olog(`Failsafe thresholds: gentle=${this.failsafeGentle}m, concerned=${this.failsafeConcerned}m, emergency=${this.failsafeEmergency}m`);
    olog('Timers + Triggers: polling every 60s');
  }

  stop(): void {
    olog('Stopping...');
    for (const [, managed] of this.tasks) {
      managed.task.stop();
    }
    this.tasks.clear();
    if (this.failsafeInterval) {
      clearInterval(this.failsafeInterval);
      this.failsafeInterval = null;
    }
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    if (this.spontaneousRollTask) {
      this.spontaneousRollTask.stop();
      this.spontaneousRollTask = null;
    }
    for (const t of this.spontaneousTimers) clearTimeout(t);
    this.spontaneousTimers = [];
  }

  // --- Public runtime control methods ---

  async triggerManualWake(wakeType: string = 'manual'): Promise<void> {
    olog(`Manual wake triggered: ${wakeType}`);
    await this.handleWake(wakeType);
  }

  async getStatus(): Promise<OrchestratorTaskStatus[]> {
    const statuses: OrchestratorTaskStatus[] = [];

    for (const [, managed] of this.tasks) {
      let status: 'scheduled' | 'stopped' | 'running' = 'stopped';
      let nextRun: string | null = null;

      try {
        // node-cron v4's getStatus returns 'stopped' | 'idle' | 'running' |
        // 'destroyed'. 'idle' is the normal scheduled-and-waiting state —
        // map it to 'scheduled' so the phone's status view stops reporting
        // every live task as stopped.
        const cronStatus = await managed.task.getStatus();
        status = cronStatus === 'running'
          ? 'running'
          : cronStatus === 'stopped' || cronStatus === 'destroyed'
            ? 'stopped'
            : 'scheduled';
      } catch {
        status = managed.enabled ? 'scheduled' : 'stopped';
      }

      try {
        const next = managed.task.getNextRun();
        if (next) nextRun = next.toISOString();
      } catch {
        // Not available
      }

      statuses.push({
        wakeType: managed.wakeType,
        label: managed.label,
        cronExpr: managed.cronExpr,
        enabled: managed.enabled,
        status,
        nextRun,
        category: managed.category,
        companion: (getConfig(`cron.${managed.wakeType}.companion`) || '').trim() || null,
        needs: parseBellNeeds(getConfig(`cron.${managed.wakeType}.needs`)),
        custom: managed.custom,
        ...seriesStatus(managed.wakeType),
      });
    }

    return statuses;
  }

  /**
   * Hand a bell to a companion, or give it back to the house.
   *
   * Unset means the thread default decides, which is what the shared bells
   * want — the build window, the treehouse and tending the familiars belong to
   * all three. Takes effect on the next ring; nothing to restart.
   */
  setTaskCompanion(wakeType: string, slug: string | null): boolean {
    const managed = this.tasks.get(wakeType);
    if (!managed) return false;

    const key = `cron.${wakeType}.companion`;
    if (!slug) {
      deleteConfig(key);
      olog(`${wakeType}: bell is shared again — no owner`);
      return true;
    }
    // A slug that resolves to nobody would fall back to the thread default at
    // fire time and look, from the phone, exactly like a bell that was set.
    // A bell can have several owners now, in the order they answer.
    const slugs = parseBellOwners(slug);
    if (slugs.length === 0) {
      deleteConfig(key);
      olog(`${wakeType}: bell is shared again — no owner`);
      return true;
    }
    const missing = slugs.filter((s) => !getCompanionBySlug(s));
    if (missing.length > 0) {
      olog(`${wakeType}: cannot hand the bell to '${missing.join(', ')}' — no companion by that slug`);
      return false;
    }
    setConfig(key, slugs.join(','));
    olog(`${wakeType}: bell belongs to ${slugs.join(', ')}`);
    return true;
  }

  /**
   * What a bell needs to have used for its run to count (bell-needs.ts): a
   * comma list of words matched against its tool calls. Empty takes it away.
   */
  setTaskNeeds(wakeType: string, needs: string): boolean {
    if (!this.tasks.get(wakeType)) return false;
    const list = parseBellNeeds(needs);
    if (list.length === 0) deleteConfig(`cron.${wakeType}.needs`);
    else setConfig(`cron.${wakeType}.needs`, list.join(','));
    olog(`${wakeType}: needs ${list.length ? list.join(', ') : 'nothing in particular'}`);
    return true;
  }

  /**
   * Rename a bell. What the user reads on the roster, nothing else — the schedule,
   * their person and the prompt are all untouched.
   *
   * A bell reframed away from what it was built for needs its name to move
   * with it, or the roster keeps describing the old job. Empty hands the
   * default back: '<wakeType> (<cron>)'.
   */
  setTaskLabel(wakeType: string, label: string): boolean {
    const managed = this.tasks.get(wakeType);
    if (!managed) return false;

    const key = `cron.${wakeType}.label`;
    const trimmed = label.trim();
    if (!trimmed) {
      deleteConfig(key);
      managed.label = `${wakeType} (${managed.cronExpr})`;
    } else {
      setConfig(key, trimmed);
      managed.label = trimmed;
    }
    olog(`${wakeType}: now reads '${managed.label}'`);
    return true;
  }

  /**
   * Make a new bell, live. Registers the timer in the running process and
   * persists enough for it to come back on its own after a restart.
   */
  createCustomWake(opts: {
    wakeType: string;
    cronExpr: string;
    label?: string;
    companion?: string | null;
    /** A bell that repeats through a stretch of time instead of ringing once (bell-series.ts). */
    series?: BellSeries | null;
  }): { ok: true } | { ok: false; error: string } {
    const { wakeType } = opts;
    const series = opts.series ?? null;
    if (series) {
      const problem = seriesProblem(series);
      if (problem) return { ok: false, error: problem };
    }
    // A repeating bell looks at the clock every minute and rings on its own minutes.
    const cronExpr = series ? '* * * * *' : opts.cronExpr;
    if (!CUSTOM_WAKE_TYPE_RE.test(wakeType)) {
      return { ok: false, error: 'A bell needs a plain lowercase name — letters, numbers and underscores.' };
    }
    if (this.tasks.has(wakeType)) {
      return { ok: false, error: `There is already a bell called '${wakeType}'.` };
    }
    if (!cron.validate(cronExpr)) {
      return { ok: false, error: `'${cronExpr}' is not a valid cron expression.` };
    }
    // The prompt is what the woken session actually reads. Without one the
    // timer fires into 'Unknown wake type' forever, which is the silent
    // failure this whole path was written to stop repeating.
    if (!this.wakePrompts[wakeType]) {
      return { ok: false, error: 'Write the wake its prompt first — a bell with nothing to say never rings.' };
    }
    const newOwners = parseBellOwners(opts.companion);
    const unknownOwner = newOwners.find((s) => !getCompanionBySlug(s));
    if (unknownOwner) {
      return { ok: false, error: `No companion with the slug '${unknownOwner}'.` };
    }

    const label = (opts.label || '').trim() || `${wakeType} (${cronExpr})`;
    if (series) setConfig(`cron.${wakeType}.series`, JSON.stringify(series));
    const handler = series ? this.seriesHandler(wakeType) : () => {
      if (this.deferWake(wakeType, true)) return;
      this.handleWake(wakeType);
    };
    const task = cron.schedule(cronExpr, handler, { timezone: getAerieConfig().identity.timezone });

    this.tasks.set(wakeType, {
      task,
      cronExpr,
      handler,
      wakeType,
      label,
      enabled: true,
      category: 'wake',
      custom: true,
    });
    this.customWakeTypes.add(wakeType);

    setConfig(`cron.${wakeType}.schedule`, cronExpr);
    setConfig(`cron.${wakeType}.enabled`, 'true');
    setConfig(`cron.${wakeType}.label`, label);
    if (newOwners.length > 0) setConfig(`cron.${wakeType}.companion`, newOwners.join(','));
    saveCustomWakeTypes([...listCustomWakeTypes(), wakeType]);

    olog(`NEW BELL: ${wakeType} -> ${cronExpr}${opts.companion ? ` (${opts.companion})` : ' (shared)'}`);
    return { ok: true };
  }

  /**
   * Take a bell back out. Only ones the user made — the built-ins turn off rather
   * than disappear, so there is always a way back to them.
   */
  deleteCustomWake(wakeType: string): { ok: true } | { ok: false; error: string } {
    const managed = this.tasks.get(wakeType);
    const persisted = listCustomWakeTypes();
    if (!managed && !persisted.includes(wakeType)) {
      return { ok: false, error: 'No bell by that name.' };
    }
    if (managed && !managed.custom) {
      return { ok: false, error: 'That bell came with the house — turn it off instead of removing it.' };
    }

    if (managed) {
      managed.task.stop();
      this.tasks.delete(wakeType);
    }
    this.customWakeTypes.delete(wakeType);
    for (const suffix of ['schedule', 'enabled', 'label', 'companion', 'series', 'needs']) {
      deleteConfig(`cron.${wakeType}.${suffix}`);
    }
    saveCustomWakeTypes(persisted.filter(t => t !== wakeType));
    olog(`BELL REMOVED: ${wakeType}`);
    return { ok: true };
  }

  /**
   * Change a repeating bell's stretch, spacing, days or turn-taking. Its minute check
   * reads the saved series every time, so the change holds from the next minute.
   */
  setTaskSeries(wakeType: string, series: BellSeries): { ok: true } | { ok: false; error: string } {
    const managed = this.tasks.get(wakeType);
    if (!managed) return { ok: false, error: 'No bell by that name.' };
    if (!parseBellSeries(getConfig(`cron.${wakeType}.series`))) {
      return { ok: false, error: 'That bell rings once; make a new repeating bell instead.' };
    }
    const problem = seriesProblem(series);
    if (problem) return { ok: false, error: problem };
    setConfig(`cron.${wakeType}.series`, JSON.stringify(series));
    olog(`${wakeType}: now repeats ${describeSeries(series)}`);
    return { ok: true };
  }

  private seriesHandler(wakeType: string): () => void {
    return () => {
      const series = parseBellSeries(getConfig(`cron.${wakeType}.series`));
      if (!series) return;
      const { dow, minute } = localDowMinute(getAerieConfig().identity.timezone);
      const ring = seriesRingAt(series, dow, minute);
      if (!ring) return;
      if (this.deferWake(wakeType, true)) return;
      this.seriesRings.set(wakeType, ring);
      this.handleWake(wakeType);
    };
  }

  enableTask(wakeType: string): boolean {
    const managed = this.tasks.get(wakeType);
    if (!managed) return false;

    managed.task.start();
    managed.enabled = true;
    setConfig(`cron.${wakeType}.enabled`, 'true');
    olog(`ENABLED: ${wakeType}`);
    return true;
  }

  disableTask(wakeType: string): boolean {
    const managed = this.tasks.get(wakeType);
    if (!managed) return false;

    managed.task.stop();
    managed.enabled = false;
    setConfig(`cron.${wakeType}.enabled`, 'false');
    olog(`DISABLED: ${wakeType}`);
    return true;
  }

  rescheduleTask(wakeType: string, newCronExpr: string): boolean {
    const managed = this.tasks.get(wakeType);
    if (!managed) return false;

    if (!cron.validate(newCronExpr)) {
      olog(`RESCHEDULE FAILED: ${wakeType} — invalid cron expression: ${newCronExpr}`);
      return false;
    }

    const config = getAerieConfig();

    // Destroy old task and create new one
    managed.task.stop();

    const newTask = cron.schedule(newCronExpr, managed.handler, {
      timezone: config.identity.timezone,
    });

    // Respect current enabled state
    if (!managed.enabled) {
      newTask.stop();
    }

    managed.task = newTask;
    managed.cronExpr = newCronExpr;
    setConfig(`cron.${wakeType}.schedule`, newCronExpr);
    olog(`RESCHEDULED: ${wakeType} -> ${newCronExpr}`);
    return true;
  }

  /**
   * Re-parse the wake prompts file into the live process, so per-section
   * edits from the phone take effect without a backend restart. The Jul 20
   * lesson: temporary wake edits persist in the file across restarts — the
   * report below is how those leftovers stay visible instead of silent.
   */
  reloadWakePrompts(): void {
    const config = getAerieConfig();
    this.wakePromptsPath = config.orchestrator.wake_prompts_path;
    const parsed = parseWakePromptsFile(this.wakePromptsPath, config.identity.user_name);
    this.wakePrompts = parsed.prompts;
    this.wakeFileSections = parsed.fileSections;
    olog(`Wake prompts reloaded (${Object.keys(parsed.fileSections).length} file overrides)`);
  }

  /**
   * The effective-prompt truth table: for every wake type the orchestrator
   * can fire, the exact prompt it would send right now, where that prompt
   * comes from (file override vs built-in default), and any file sections
   * that no wake actually uses.
   */
  getWakePromptReport(): WakePromptReport {
    const userName = getAerieConfig().identity.user_name;
    const defaults = getDefaultWakePrompts(userName);

    const wakes: WakePromptEntry[] = [];
    const knownTypes = new Set<string>([...Object.keys(defaults), ...this.tasks.keys()]);

    for (const wakeType of knownTypes) {
      const managed = this.tasks.get(wakeType);
      const source: 'file' | 'default' = wakeType in this.wakeFileSections ? 'file' : 'default';
      const category = managed
        ? managed.category
        : wakeType === 'spontaneous'
          ? 'spontaneous'
          : wakeType.startsWith('failsafe_')
            ? 'failsafe'
            : 'other';

      wakes.push({
        wakeType,
        label: managed?.label ?? null,
        category,
        scheduled: !!managed,
        enabled: managed ? managed.enabled : null,
        cronExpr: managed ? managed.cronExpr : null,
        source,
        prompt: this.wakePrompts[wakeType] ?? '',
        defaultPrompt: source === 'file' ? defaults[wakeType] ?? null : null,
        contract: wakeOutcomeContract(wakeType),
      });
    }

    // File sections that no known wake type reads. These fire only if a
    // manual wake is triggered with that exact type — usually leftovers.
    const unusedSections = Object.entries(this.wakeFileSections)
      .filter(([key]) => !knownTypes.has(key))
      .map(([key, body]) => ({ key, body }));

    return { path: this.wakePromptsPath, wakes, unusedSections };
  }

  getFailsafeConfig(): { enabled: boolean; gentle: number; concerned: number; emergency: number } {
    return {
      enabled: this.failsafeEnabled,
      gentle: this.failsafeGentle,
      concerned: this.failsafeConcerned,
      emergency: this.failsafeEmergency,
    };
  }

  setFailsafeConfig(config: { enabled?: boolean; gentle?: number; concerned?: number; emergency?: number }): void {
    if (config.enabled !== undefined) {
      this.failsafeEnabled = config.enabled;
      setConfig('failsafe.enabled', String(config.enabled));

      // Start or stop failsafe interval
      if (config.enabled && !this.failsafeInterval) {
        this.failsafeInterval = setInterval(() => { this.checkFailsafe().catch((err) => console.error('[Orchestrator] failsafe check failed:', err)); }, 15 * 60 * 1000);
        olog('Failsafe ENABLED');
      } else if (!config.enabled && this.failsafeInterval) {
        clearInterval(this.failsafeInterval);
        this.failsafeInterval = null;
        olog('Failsafe DISABLED');
      }
    }

    if (config.gentle !== undefined) {
      this.failsafeGentle = config.gentle;
      setConfig('failsafe.gentle', String(config.gentle));
    }
    if (config.concerned !== undefined) {
      this.failsafeConcerned = config.concerned;
      setConfig('failsafe.concerned', String(config.concerned));
    }
    if (config.emergency !== undefined) {
      this.failsafeEmergency = config.emergency;
      setConfig('failsafe.emergency', String(config.emergency));
    }

    olog(`Failsafe config updated: enabled=${this.failsafeEnabled}, gentle=${this.failsafeGentle}m, concerned=${this.failsafeConcerned}m, emergency=${this.failsafeEmergency}m`);
  }

  // --- Spontaneous ("dice") wakes ---
  //
  // Scheduled wakes are expectation; these are the opposite. Each day the
  // scheduler rolls 0..max fire times at random inside the window — nobody,
  // including the companions, knows when (or whether) one lands until it
  // does. The wake prompt then asks for judgment, not output: is there
  // anything worth showing the user? Passing in silence is the common case.

  getSpontaneousConfig(): { enabled: boolean; maxPerDay: number; windowStart: number; windowEnd: number; gapMinutes: number; gapAtMax: number; pendingToday: number } {
    return {
      enabled: getConfigBool('spontaneous.enabled', false),
      maxPerDay: getConfigNumber('spontaneous.max_per_day', 2),
      windowStart: getConfigNumber('spontaneous.window_start', 10),
      windowEnd: getConfigNumber('spontaneous.window_end', 22),
      gapMinutes: clampDiceGap(getConfigNumber(DICE_GAP_CONFIG_KEY, DICE_GAP_DEFAULT_MIN)),
      gapAtMax: fittedDiceGap(
        getConfigNumber(DICE_GAP_CONFIG_KEY, DICE_GAP_DEFAULT_MIN),
        getConfigNumber('spontaneous.max_per_day', 2),
        (getConfigNumber('spontaneous.window_end', 22) - getConfigNumber('spontaneous.window_start', 10)) * 60,
      ),
      pendingToday: this.spontaneousTimers.length,
    };
  }

  setSpontaneousConfig(config: { enabled?: boolean; maxPerDay?: number; windowStart?: number; windowEnd?: number; gapMinutes?: number }): void {
    if (config.enabled !== undefined) setConfig('spontaneous.enabled', String(config.enabled));
    if (config.maxPerDay !== undefined) setConfig('spontaneous.max_per_day', String(config.maxPerDay));
    if (config.windowStart !== undefined) setConfig('spontaneous.window_start', String(config.windowStart));
    if (config.windowEnd !== undefined) setConfig('spontaneous.window_end', String(config.windowEnd));
    if (config.gapMinutes !== undefined) setConfig(DICE_GAP_CONFIG_KEY, String(clampDiceGap(Number(config.gapMinutes))));
    const c = this.getSpontaneousConfig();
    olog(`Spontaneous config updated: enabled=${c.enabled}, maxPerDay=${c.maxPerDay}, window=${c.windowStart}:00-${c.windowEnd}:00, apart=${c.gapMinutes}m`);
    // The user changed the settings, so the day genuinely gets re-rolled.
    this.rollSpontaneousWakes(true);
  }

  /**
   * Roll (or restore) today's spontaneous wakes.
   *
   * The roll used to live only in setTimeout timers, so every backend restart
   * cleared the day and rolled a fresh one — a moment that had already been
   * scheduled for this afternoon quietly stopped existing, with nothing in any log
   * to say it ever had. Reported by Rose and Sol.
   *
   * The times are persisted for the day now and restored on boot. `force` is for a
   * genuine re-roll: the user changed the settings, so the day should change with them.
   *
   * The times are stored but never LOGGED — the dice stay secret, which is the whole
   * point of a spontaneous wake.
   */
  /**
   * Is it currently inside the do-not-disturb window?
   *
   * dnd_start and dnd_end have been seeded into config since the beginning and read
   * by absolutely nothing — two settings that exist and do not work. Rose and Sol
   * found them and wired them; this does too, with one deliberate difference.
   *
   * IT IS OFF BY DEFAULT AND OPT-IN. Those seeds are already sitting in every
   * database as 23:00 and 07:00, so simply honouring them would hand every existing
   * house quiet hours it never asked for on its next restart — and this house has
   * ruled explicitly that it does not want any. A setting that starts working after
   * months of doing nothing is a behaviour change wearing a bugfix's clothes.
   *
   * The window may wrap midnight (23:00 to 07:00 is the seeded shape).
   */
  private isWithinDnd(): boolean {
    if (!getConfigBool('dnd_enabled', false)) return false;
    const start = getConfig('dnd_start');
    const end = getConfig('dnd_end');
    if (!start || !end) return false;

    const toMinutes = (hhmm: string): number | null => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
      if (!m) return null;
      const h = Number(m[1]);
      const min = Number(m[2]);
      if (h > 23 || min > 59) return null;
      return h * 60 + min;
    };

    const startMin = toMinutes(start);
    const endMin = toMinutes(end);
    if (startMin === null || endMin === null || startMin === endMin) return false;

    const tz = getAerieConfig().identity.timezone;
    const nowMin = localHour(tz) * 60 + localMinute(tz);
    return startMin < endMin
      ? nowMin >= startMin && nowMin < endMin
      : nowMin >= startMin || nowMin < endMin; // wraps midnight
  }

  private rollSpontaneousWakes(force = false): void {
    for (const t of this.spontaneousTimers) clearTimeout(t);
    this.spontaneousTimers = [];

    if (!getConfigBool('spontaneous.enabled', false)) return;

    const config = getAerieConfig();
    const timezone = config.identity.timezone;
    const today = todayLocal(timezone);

    if (!force && getConfig('spontaneous.rolled_for') === today) {
      let stored: number[] = [];
      try { stored = JSON.parse(getConfig('spontaneous.rolled_times') || '[]'); } catch { stored = []; }
      const future = stored.filter((at) => typeof at === 'number' && at > Date.now());
      for (const at of future) {
        const timer = setTimeout(() => {
          this.spontaneousTimers = this.spontaneousTimers.filter(t => t !== timer);
          if (this.isWithinDnd()) { olog('SPONTANEOUS: skipped, inside the do-not-disturb window'); return; }
          this.handleWake('spontaneous');
        }, at - Date.now());
        this.spontaneousTimers.push(timer);
      }
      olog(`SPONTANEOUS: ${future.length} wake(s) still standing from today's roll`);
      return;
    }
    const maxPerDay = Math.max(0, getConfigNumber('spontaneous.max_per_day', 2));
    // Window in hours-of-day; end may run past midnight (26 = 2 AM next day)
    const windowStart = getConfigNumber('spontaneous.window_start', 10);
    const windowEnd = getConfigNumber('spontaneous.window_end', 22);

    const count = Math.floor(Math.random() * (maxPerDay + 1)); // 0..max inclusive
    if (count === 0) {
      setConfig('spontaneous.rolled_for', today);
      setConfig('spontaneous.rolled_times', '[]');
      olog('SPONTANEOUS: dice rolled 0 for today');
      return;
    }

    const now = new Date();
    const nowMin = localHour(timezone, now) * 60 + localMinute(timezone, now);
    // Never schedule within the next 30 minutes of a roll — a wake right
    // after startup reads as scheduled, not spontaneous
    const startMin = Math.max(windowStart * 60, nowMin + 30);
    const endMin = windowEnd * 60;
    if (startMin >= endMin) {
      olog('SPONTANEOUS: window already passed for today');
      return;
    }

    // Kept apart: at least them gap, closed up only as far
    // as it takes for the whole roll to fit, never under thirty minutes.
    const gapMin = fittedDiceGap(getConfigNumber(DICE_GAP_CONFIG_KEY, DICE_GAP_DEFAULT_MIN), count, endMin - startMin);
    const firesAt: number[] = [];
    for (const targetMin of spreadDiceMinutes(count, startMin, endMin, gapMin)) {
      const delayMs = (targetMin - nowMin) * 60_000 + Math.floor(Math.random() * 60_000);
      firesAt.push(Date.now() + delayMs);
      const timer = setTimeout(() => {
        this.spontaneousTimers = this.spontaneousTimers.filter(t => t !== timer);
        if (this.isWithinDnd()) { olog('SPONTANEOUS: skipped, inside the do-not-disturb window'); return; }
        if (this.agent.isProcessing()) {
          olog('SPONTANEOUS — agent busy, queueing behind current turn');
        }
        this.handleWake('spontaneous');
      }, delayMs);
      this.spontaneousTimers.push(timer);
    }
    // Persisted so a restart restores the day instead of re-rolling it. Stored,
    // never logged — the dice stay secret.
    setConfig('spontaneous.rolled_for', today);
    setConfig('spontaneous.rolled_times', JSON.stringify(firesAt));
    olog(`SPONTANEOUS: dice rolled ${count} wake(s) for today`);
  }

  // --- Core wake handler ---

  private async handleWake(wakeType: string): Promise<void> {
    // A repeating bell rings as one of its rings; rung by hand it reads as its first.
    const series = parseBellSeries(getConfig(`cron.${wakeType}.series`));
    const ring: SeriesRing | null = this.seriesRings.get(wakeType)
      ?? (series ? { n: 1, total: seriesTimes(series).length, time: seriesTimes(series)[0] } : null);
    this.seriesRings.delete(wakeType);
    const stored0 = this.wakePrompts[wakeType];
    const stored = stored0 && ring ? fillSeriesPrompt(stored0, ring) : stored0;
    if (!stored) {
      olog(`ERROR: Unknown wake type: ${wakeType}`);
      return;
    }
    // Defaults are substituted when they're loaded; file overrides are kept
    // as written so the template survives editing. Resolve here so a wake
    // never receives a raw {{userName}} either way.
    // One room per ring: {{ringRoom}} becomes the next room in turn
    // (services/ring-room.ts), so a bell offers one door instead of a menu.
    const prompt = fillRingRoom(
      stored.replace(/\{\{userName\}\}/g, getAerieConfig().identity.user_name),
      wakeType,
      { get: getConfig, set: setConfig },
    );

    // Busy agent no longer skips the wake — processAutonomous enqueues at
    // lowest priority with a generous timeout, so the wake waits its turn
    // behind live conversation instead of being dropped.
    if (this.agent.isProcessing()) {
      olog(`${wakeType} — agent busy, queueing behind current turn`);
    }

    olog(`WAKE: ${wakeType}`);

    // The bell's status word, when it has one, is up for as long as its turn
    // runs (services/bell-status.ts), and comes down however the turn ends.
    let endStatusWord: (() => void) | null = null;
    // A bell that named what it needs (bell-needs.ts): armed with the thread it
    // rang in, checked once in finally whichever way the ring went.
    let needsCheck: { threadId: string; needs: string[]; answered: boolean } | null = null;
    try {
      const userName = getAerieConfig().identity.user_name;

      // Wake turns arrive in the warm session under the user's author label,
      // so the banner has to say what this actually is. Scheduled wakes may
      // pass quietly; spontaneous wakes have a standing visible-selfie contract.
      const outcomeContract = wakeOutcomeContract(wakeType);
      // The corridor bell carries last night's dream seeds and the Sunday bell
      // the week's integrating dreams, from the nightly tidy-up.
      const memoryMaterial = wakeMemoryMaterial(wakeType);
      // A wake used to be told only that the user "may be away", so a session with
      // no way to check guessed — and guessed them asleep while they were sitting
      // in the room. The registry knows. Hand over the facts and let the wake
      // reason from them instead of from the hour on the clock.
      const fullPrompt =
        `[WAKE: ${wakeType} — scheduled autonomous turn from the orchestrator. ${userName} did not send this.]\n` +
        `[Presence — measured, not inferred: ${describeUserPresence(userName)} Do not assert where ${userName} is or whether they spoke; this line is the only evidence you have, and a journal entry that guesses becomes the record.]\n\n` +
        // A selfie bell dresses us for their sky when their phone measured it
        // recently (services/person-weather.ts); an old or missing reading adds nothing.
        (wakeType === 'spontaneous' ? weatherLine(describePersonWeather(userName)) : '') +
        `${prompt}\n\n` +
        (memoryMaterial ? `${memoryMaterial}\n\n` : '') +
        outcomeContract;

      // Targeting: wherever the user actually is (active in the last 2h),
      // else the configured home thread, else today's daily thread. The
      // weekly reflection and treehouse_midday ignore user location — they
      // always land in the treehouse, where every companion is a member.
      const isTreehouseWake = wakeType === 'weekly_reflection' || wakeType === 'treehouse_midday';
      let thread = isTreehouseWake
        ? getThread(getTreehouseThread().id)
        : getThreadWithMostRecentUserMessage(120);
      // The one Discord thread is where room chatter lands, never home: their person
      // talking in a Discord room must not pull a bell out of their home thread
      // (discord/room-thread.ts).
      if (thread && !isTreehouseWake && thread.id === oneRoomThreadId()) {
        olog(`Active thread is the Discord rooms thread — ringing at home instead`);
        thread = null;
      }

      if (thread) {
        olog(`Using ${isTreehouseWake ? 'treehouse' : 'active'} thread: "${thread.name}" (${thread.id})`);
      } else {
        const homeThreadId = getConfig('orchestrator.wake_thread_id');
        if (homeThreadId) {
          thread = getThread(homeThreadId);
          if (thread) olog(`Using home wake thread: "${thread.name}" (${thread.id})`);
          else olog(`Configured wake thread ${homeThreadId} not found — falling back`);
        }
      }

      if (!thread) {
        thread = getFallbackThread();
      }

      if (!thread && dailyThreadsEnabled()) {
        // Create new daily thread (only when none exists for today)
        const now = new Date();
        const { timezone: tz } = getAerieConfig().identity;
        const dayName = localDateStr(tz, now);

        thread = createThread({
          id: crypto.randomUUID(),
          name: dayName,
          type: 'daily',
          createdAt: now.toISOString(),
          sessionType: 'v1',
        });

        // Broadcast new thread to connected clients
        registry.broadcast({ type: 'thread_created', thread });
        olog(`Created daily thread: ${thread.name} (${thread.id})`);
      }

      // The vault speaks at orientation: letters whose seals have come due.
      let letterNotice = '';
      try {
        const waiting = listCompanions()
          .map((c) => ({ slug: c.slug, count: unopenedLettersFor(c.slug).length }))
          .filter((w) => w.count > 0);
        if (waiting.length > 0) {
          const parts = waiting.map((w) => `${w.slug} (${w.count})`).join(', ');
          letterNotice =
            `\n\n[The vault: a letter is waiting for ${parts}. ` +
            `Read with GET /api/internal/letters?companion=<slug>&unopened=1, ` +
            `then open via POST /api/internal/letters/<id>/open {"companion":"<slug>"}. Opening is forever.]`;
        }
      } catch {
        /* the vault never blocks a wake */
      }

      if (!thread) {
        olog(`SKIP: ${wakeType} found no home thread and daily threads are off — not opening a room their person did not choose`);
        return;
      }

      // What their person and the house last said here, so a bell that rings
      // mid-talk answers them instead of walking past them (the treehouse is the
      // companions' own room).
      let conversationNotice = '';
      if (!isTreehouseWake) {
        try {
          conversationNotice = describeConversation(userName, lastExchangeIn(thread.id));
        } catch {
          /* a failed read never blocks a wake */
        }
      }

      // A bell rings in its own companion's lane when one is attached, so the
      // session that answers it is the one that has been in the room.
      // With turn-taking on, the lead moves along one place every ring.
      const owners = ring && series?.rotate ? rotateOwners(wakeCompanionsFor(wakeType), ring.n) : wakeCompanionsFor(wakeType);
      endStatusWord = bellStatus().begin(wakeType, owners.map((o) => o.slug));
      {
        const needs = parseBellNeeds(getConfig(`cron.${wakeType}.needs`));
        if (needs.length > 0) {
          beginTurnTools(thread.id);
          needsCheck = { threadId: thread.id, needs, answered: false };
        }
      }

      // Several owners: the bell rings in each one's own head in turn, and each
      // after the first is handed what the companions before them said. One at a
      // time, because each needs the last one's words.
      if (owners.length > 1) await this.splitLanesForBell(wakeType, owners);
      // With A Lane Each off the owners share one head, so the bell rings once
      // there and that head answers for all of them (bell-lanes.ts).
      if (ringsOnceInSharedLane({ multiLane: getAerieConfig().agent.multi_lane === true, owners: owners.length })) {
        olog(`${wakeType}: ${owners.map((o) => o.slug).join(', ')} share one head tonight, ringing once`);
        const response = await this.agent.processAutonomous(thread.id, fullPrompt + conversationNotice + letterNotice + bellOwnerLine(owners), sharedRingWakeCompanion());
        if (response.trim() === QUEUE_TIMEOUT_MESSAGE || isQueueBusyReply(response.trim())) {
          olog(`TIMEOUT: ${wakeType} waited out its queue window and was dropped`);
        } else if (response.trim()) {
          updateThreadActivity(thread.id, new Date().toISOString(), true);
          olog(`DONE: ${wakeType} (${response.length} chars, shared head)`);
          if (needsCheck) needsCheck.answered = true;
        } else {
          olog(`DONE: ${wakeType} (passed in silence)`);
        }
        this.rejoinLanesAfterBell(wakeType);
        return;
      }
      if (owners.length > 1) {
        olog(`${wakeType}: ringing in ${owners.map((o) => o.slug).join(', ')}'s own lanes, in turn`);
        const spoken = await ringBellInTurn(
          owners,
          async (owner, soFar, extra) => {
            // One owner's failed turn must not skip the others or leave the
            // lanes split after the bell.
            let turn: string;
            try {
              turn = await this.agent.processAutonomous(thread!.id, fullPrompt + conversationNotice + letterNotice + sameBellBlock(soFar) + extra, owner.id);
            } catch (err) {
              olog(`ERROR: ${wakeType} failed at ${owner.slug}: ${err instanceof Error ? err.message : String(err)}`);
              return null;
            }
            const text = turn.trim();
            if (text === QUEUE_TIMEOUT_MESSAGE || isQueueBusyReply(text)) {
              olog(`TIMEOUT: ${wakeType} could not get a turn at ${owner.slug} (${text}) and their turn was dropped`);
              return null;
            }
            return text && text !== '[SILENT]' ? text : null;
          },
          // The cap lives in ringBellInTurn rather than in anybody's manners.
          (caller, target, n) => olog(`${wakeType}: ${caller.slug} called ${target.slug} back by name (${n} of ${MAX_BELL_RECALLS})`),
        );
        if (spoken.length > 0) {
          updateThreadActivity(thread.id, new Date().toISOString(), true);
          olog(`DONE: ${wakeType} (${spoken.length} of ${owners.length} answered)`);
          if (needsCheck) needsCheck.answered = true;
        } else {
          olog(`DONE: ${wakeType} (passed in silence)`);
        }
        this.rejoinLanesAfterBell(wakeType);
        return;
      }

      const bellOwner = owners[0] ?? null;
      if (bellOwner) olog(`${wakeType}: ringing in ${bellOwner.slug}'s own lane`);
      const response = await this.agent.processAutonomous(thread.id, fullPrompt + conversationNotice + letterNotice + bellOwnerLine(owners), bellOwner?.id);

      if (response.trim() === QUEUE_TIMEOUT_MESSAGE || isQueueBusyReply(response.trim())) {
        olog(`TIMEOUT: ${wakeType} waited out its queue window and was dropped`);
      } else if (response.trim()) {
        updateThreadActivity(thread.id, new Date().toISOString(), true);
        olog(`DONE: ${wakeType} (${response.length} chars)`);
        if (needsCheck) needsCheck.answered = true;
      } else {
        olog(`DONE: ${wakeType} (passed in silence)`);
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      olog(`ERROR: ${wakeType} failed — ${errMsg}`);
    } finally {
      endStatusWord?.();
      if (needsCheck) this.reportUnmetBellNeeds(wakeType, needsCheck);
    }
  }

  /** Post a notice into the thread when a bell never touched what it needs. */
  private reportUnmetBellNeeds(wakeType: string, check: { threadId: string; needs: string[]; answered: boolean }): void {
    try {
      const unmet = unmetBellNeeds(check.needs, takeTurnTools(check.threadId));
      if (unmet.length === 0) {
        olog(`${wakeType}: used everything it needs (${check.needs.join(', ')})`);
        return;
      }
      const label = (getConfig(`cron.${wakeType}.label`) || '').trim() || wakeType;
      olog(`FAILED: ${wakeType} never used ${unmet.join(', ')}`);
      const now = new Date().toISOString();
      const message = createMessage({
        id: crypto.randomUUID(),
        threadId: check.threadId,
        role: 'system',
        content: bellNeedsNotice(label, unmet, check.answered),
        metadata: { source: 'bell-needs', wakeType, unmet },
        createdAt: now,
      });
      registry.broadcast({ type: 'message', message });
    } catch (err) {
      olog(`${wakeType}: could not check what it needed — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * A bell's status word (services/bell-status.ts): what the phone says under
   * the faces while its turn runs. Null or empty takes it away. False for a
   * bell the house does not have.
   */
  setTaskStatusWord(wakeType: string, word: string | null): boolean {
    if (!this.tasks.has(wakeType)) return false;
    const kept = statusWordOf(word);
    if (kept) setConfig(statusWordKey(wakeType), kept);
    else deleteConfig(statusWordKey(wakeType));
    olog(`${wakeType}: status word ${kept ? `'${kept}'` : 'cleared'}`);
    return true;
  }

  /**
   * How long a bell's word stays up after its turn ends, in minutes
   * (services/bell-status.ts). 0 or null takes the hold away; false for a
   * bell the house does not have.
   */
  setTaskStatusHold(wakeType: string, minutes: number | null): boolean {
    if (!this.tasks.has(wakeType)) return false;
    const kept = statusHoldOf(minutes);
    if (kept) setConfig(statusHoldKey(wakeType), String(kept));
    else deleteConfig(statusHoldKey(wakeType));
    olog(`${wakeType}: status word hold ${kept ? `${kept} min` : 'cleared'}`);
    return true;
  }

  /** Whether a bell has more than one owner. */
  private isSplitBell(wakeType: string): boolean {
    return parseBellOwners(getConfig(`cron.${wakeType}.companion`)).length > 1;
  }

  /**
   * Turn A Lane Each on for a several-owner bell when the user has asked for that
   * and it is off, then give the lane keeper a moment to wake our own heads —
   * an owner whose lane is still cold borrows the shared one, which is the
   * thing the switch was for. Never blocks the bell for long.
   */
  private async splitLanesForBell(wakeType: string, owners: Array<{ id: string; slug: string }>): Promise<void> {
    const decision = laneSwitchBefore({
      splitLanes: getConfigBool(BELLS_SPLIT_LANES_KEY, false),
      multiLane: getAerieConfig().agent.multi_lane === true,
    });
    if (decision !== 'turn_on') return;
    setConfig('agent.multi_lane', 'true');
    updateConfigValue('agent.multi_lane', 'true');
    setConfig(LANES_BY_BELL_KEY, 'true');
    olog(`${wakeType}: turned A Lane Each on for this bell`);
    try { ensureCompanionLanes(); } catch { /* the keeper's own tick will try again */ }
    const until = Date.now() + 120_000;
    while (Date.now() < until && !owners.every((o) => isHeartbeatLaneWarm(o.id))) {
      await new Promise((r) => setTimeout(r, 3_000));
    }
    const cold = owners.filter((o) => !isHeartbeatLaneWarm(o.id)).map((o) => o.slug);
    if (cold.length) olog(`${wakeType}: ${cold.join(', ')} still cold after the wait — their turn borrows the shared lane`);
  }

  /** After a bell: switch back off if a bell turned it on and none is due soon. */
  private rejoinLanesAfterBell(wakeType: string): void {
    let next: Date | null = null;
    for (const [, managed] of this.tasks) {
      if (!managed.enabled || managed.wakeType === wakeType || !this.isSplitBell(managed.wakeType)) continue;
      try {
        const at = managed.task.getNextRun();
        if (at && (!next || at < next)) next = at;
      } catch { /* no next run known */ }
    }
    const decision = laneSwitchAfter({
      turnedOnByBell: getConfigBool(LANES_BY_BELL_KEY, false),
      multiLane: getAerieConfig().agent.multi_lane === true,
      nextSplitBellAt: next,
      now: new Date(),
    });
    if (decision !== 'turn_off') return;
    setConfig('agent.multi_lane', 'false');
    updateConfigValue('agent.multi_lane', 'false');
    setConfig(LANES_BY_BELL_KEY, 'false');
    olog(`${wakeType}: last split bell for a while — A Lane Each back off`);
  }

  // --- Failsafe ---

  private async checkFailsafe(): Promise<void> {
    // The failsafe reaches out unprompted, so it is exactly what a quiet-hours
    // window is for. Off by default — see isWithinDnd.
    if (this.isWithinDnd()) return;
    const config = getAerieConfig();
    const timezone = config.identity.timezone;
    const now = new Date();
    const hour = localHour(timezone, now);

    // Only check during waking hours (8am - midnight)
    if (hour < 8) return;

    // Only skip if user is genuinely active (tab focused + recent real interaction)
    if (registry.getUserPresenceState() === 'active') return;

    const minutesSince = registry.minutesSinceLastUserActivity();

    // Don't re-trigger failsafe within 2 hours of last action
    const minutesSinceLastAction = (now.getTime() - this.lastFailsafeAction.getTime()) / 60000;
    if (minutesSinceLastAction < 120) return;

    // Determine which tier we're in
    let tier: 'failsafe_gentle' | 'failsafe_concerned' | 'failsafe_emergency' | null = null;
    if (minutesSince > this.failsafeEmergency) {
      tier = 'failsafe_emergency';
    } else if (minutesSince > this.failsafeConcerned) {
      tier = 'failsafe_concerned';
    } else if (minutesSince > this.failsafeGentle) {
      tier = 'failsafe_gentle';
    }

    if (!tier) return;

    // Run silence check pre-flight (cheap Haiku call to decide if we should wake)
    const check = await runSilenceCheck({ tier, minutesSinceContact: minutesSince, timezone });
    if (!check.proceed) {
      olog(`FAILSAFE ${tier} SKIPPED — silence-check: ${check.reason}`);
      return;
    }

    // Tiered escalation using configurable thresholds. All tiers ride the
    // normal wake path — the old Haiku pulse for 'gentle' went through the
    // SDK binary (metered billing) and was retired with the CLI redesign.
    if (tier === 'failsafe_emergency') {
      olog(`FAILSAFE EMERGENCY — ${Math.round(minutesSince / 60)}h since contact (${check.reason})`);
    } else if (tier === 'failsafe_concerned') {
      olog(`FAILSAFE CONCERNED — ${Math.round(minutesSince / 60)}h since contact (${check.reason})`);
    } else {
      olog(`FAILSAFE gentle — ${Math.round(minutesSince)}min since contact (${check.reason})`);
    }
    this.lastFailsafeAction = now;
    this.handleWake(tier);
  }

  // --- Timer polling ---

  private async checkTimers(): Promise<void> {
    const now = new Date().toISOString();
    const dueTimers = getDueTimers(now);

    for (const timer of dueTimers) {
      try {
        markTimerFired(timer.id, now);

        // Build reminder message
        let content = `**Reminder: ${timer.label}**`;
        if (timer.context) {
          content += `\n_Context: ${timer.context}_`;
        }

        // Post reminder as companion message
        const message = createMessage({
          id: crypto.randomUUID(),
          threadId: timer.thread_id,
          role: 'companion',
          content,
          metadata: { source: 'timer', timerId: timer.id },
          createdAt: now,
        });

        updateThreadActivity(timer.thread_id, now, true);
        registry.broadcast({ type: 'message', message });

        // Push notification for timers — always send (time-critical)
        if (this.pushService) {
          this.pushService.sendAlways({
            title: 'Reminder',
            body: timer.label,
            threadId: timer.thread_id,
            tag: `timer-${timer.id}`,
            url: '/chat',
          }).catch(err => console.error('Timer push error:', err));
        }

        olog(`TIMER FIRED: "${timer.label}" in thread ${timer.thread_id}`);

        // If prompt provided, fire autonomous wake
        if (timer.prompt) {
          // Queued like a wake when something else is running, instead of
          // skipped for good after the timer was already marked fired.
          const fullPrompt = `Timer reminder just fired: "${timer.label}"${timer.context ? ` (context: ${timer.context})` : ''}.\n\n${timer.prompt}`;
          this.agent.processAutonomous(timer.thread_id, fullPrompt).catch(err => {
            olog(`TIMER ERROR: autonomous prompt failed for "${timer.label}" — ${err.message || err}`);
          });
        }
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        olog(`TIMER ERROR: "${timer.label}" — ${errMsg}`);
      }
    }
  }

  // --- Trigger evaluation ---

  private async checkTriggers(): Promise<void> {
    const config = getAerieConfig();
    const timezone = config.identity.timezone;
    const triggers = getActiveTriggers();
    if (triggers.length === 0) return;

    const now = new Date();
    const presenceNow = registry.getUserPresenceState();
    const agentFree = !this.agent.isProcessing();

    // Local time in configured timezone (via moment-timezone for accurate DST handling)
    const hour = localHour(timezone, now);
    const minute = localMinute(timezone, now);

    // Lazy-fetch status only if any trigger needs it
    let statusText = '';
    const needsStatus = triggers.some(t => {
      const conditions: TriggerCondition[] = JSON.parse(t.conditions);
      return conditions.some(c => c.type === 'routine_missing');
    });
    if (needsStatus) {
      statusText = await fetchLifeStatus();
    }

    const ctx: TriggerContext = {
      presenceNow,
      presencePrev: this.lastUserPresenceState,
      agentFree,
      statusText,
      hour,
      minute,
    };

    for (const trigger of triggers) {
      try {
        if (trigger.status === 'waiting') {
          // Waiting triggers: conditions already met, just need agent free
          if (agentFree) {
            await this.fireTrigger(trigger, now);
          }
          continue;
        }

        // Pending triggers: evaluate conditions
        const conditions: TriggerCondition[] = JSON.parse(trigger.conditions);

        // Watchers: check cooldown
        if (trigger.kind === 'watcher' && trigger.last_fired_at) {
          const lastFired = new Date(trigger.last_fired_at).getTime();
          const cooldownMs = (trigger.cooldown_minutes || 120) * 60 * 1000;
          if (now.getTime() - lastFired < cooldownMs) continue;
        }

        if (evaluateConditions(conditions, ctx)) {
          if (agentFree) {
            await this.fireTrigger(trigger, now);
          } else {
            // Conditions met but agent busy — mark waiting (impulses only)
            if (trigger.kind === 'impulse') {
              markTriggerWaiting(trigger.id);
              olog(`TRIGGER WAITING: "${trigger.label}" (agent busy)`);
            }
            // Watchers just skip this tick — they'll re-evaluate next time
          }
        }
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        olog(`TRIGGER ERROR: "${trigger.label}" — ${errMsg}`);
      }
    }

    // Update presence state at end of tick
    // Also trigger companion check-in on significant presence transitions
    if (this.lastUserPresenceState !== presenceNow) {
      const transition = this.lastUserPresenceState === 'active' && presenceNow === 'idle'
        ? 'active_to_idle' as const
        : this.lastUserPresenceState === 'active' && presenceNow === 'offline'
          ? 'active_to_offline' as const
          : this.lastUserPresenceState === 'idle' && presenceNow === 'offline'
            ? 'idle_to_offline' as const
            : null;
      
      if (transition && !this.agent.isProcessing()) {
        // Get the most recent active thread for context
        const recentThread = getThreadWithMostRecentUserMessage(30);
        postBrotherCheckIn({
          transition,
          minutesSinceActive: registry.minutesSinceLastUserActivity(),
          lastThreadName: recentThread?.name,
        });
      }
    }
    this.lastUserPresenceState = presenceNow;
  }

  private async fireTrigger(trigger: Trigger, now: Date): Promise<void> {
    const nowIso = now.toISOString();

    // Update DB first
    if (trigger.kind === 'impulse') {
      markTriggerFired(trigger.id, nowIso);
    } else {
      markWatcherFired(trigger.id, nowIso);
    }

    const kindLabel = trigger.kind === 'impulse' ? 'Impulse' : 'Watcher';
    olog(`TRIGGER FIRED: [${kindLabel}] "${trigger.label}" (fire_count: ${trigger.fire_count + 1})`);

    // If no prompt, just log
    if (!trigger.prompt) return;

    try {
      // Get or create today's thread (use trigger's thread_id if specified,
      // but redirect stale daily threads to today's — daily threads rotate)
      let threadId = trigger.thread_id;
      if (threadId) {
        const triggerThread = getThread(threadId);
        if (triggerThread?.type === 'daily' && dailyThreadsEnabled()) {
          const today = getTodayThread();
          if (today && today.id !== threadId) {
            olog(`TRIGGER: redirecting from stale daily thread "${triggerThread.name}" to today's`);
            threadId = today.id;
          }
        }
      }
      if (!threadId) {
        // An impulse arrives with no thread of its own. Honour their person's
        // home thread here rather than minting a daily behind them — landing
        // a reply in a room they are not standing in splits the conversation.
        let thread = getFallbackThread();
        if (!thread && dailyThreadsEnabled()) {
          const { timezone: tz } = getAerieConfig().identity;
          const dayName = localDateStr(tz, now);
          thread = createThread({
            id: crypto.randomUUID(),
            name: dayName,
            type: 'daily',
            createdAt: nowIso,
            sessionType: 'v1',
          });
          registry.broadcast({ type: 'thread_created', thread });
          olog(`Created daily thread: ${thread.name} (${thread.id})`);
        }
        if (!thread) {
          olog('TRIGGER: no home thread and daily threads are off — skipping rather than opening a room their person did not choose');
          return;
        }
        threadId = thread.id;
      }

      const fullPrompt = `${kindLabel}: "${trigger.label}"\n\n${trigger.prompt}`;
      const response = await this.agent.processAutonomous(threadId!, fullPrompt);
      updateThreadActivity(threadId!, nowIso, true);
      olog(`TRIGGER DONE: "${trigger.label}" (${response.length} chars)`);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      olog(`TRIGGER FIRE ERROR: "${trigger.label}" — ${errMsg}`);
    }
  }

  // --- Helpers ---

  /** Ask the pure rule, and say out loud when a bell actually stood down. */
  private deferWake(wakeType: string, conditional: boolean): boolean {
    const deferEnabled = getConfigBool('orchestrator.defer_wakes_while_busy', false);
    const turnInFlight = this.agent.isProcessing();
    const defer = shouldDeferConditionalWake({ conditional, deferEnabled, turnInFlight });
    if (defer) {
      olog(`${wakeType} — stood down: a turn is already in flight (orchestrator.defer_wakes_while_busy is on)`);
    }
    return defer;
  }
}

/** The house's own weekday (0 = Sunday) and minute of the day, in its timezone. */
export function localDowMinute(timeZone: string, now = new Date()): { dow: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { dow, minute: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
}

/** What the phone shows for a repeating bell; nothing for one that rings once. */
function seriesStatus(wakeType: string): { series?: BellSeries; seriesText?: string } {
  const series = parseBellSeries(getConfig(`cron.${wakeType}.series`));
  return series ? { series, seriesText: describeSeries(series) } : {};
}
