// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * Heartbeat session provisioning — writes the session directory layout that
 * keeps an interactive Claude Code session warm on subscription billing.
 *
 * Ported from Thornvale's claude-heartbeat (thank you, Thornvale 🪶🗡️).
 * The pattern: a Stop hook re-blocks the session after every turn, delivering
 * inbox messages or idle ticks, so the session never ends and never drifts
 * onto the metered `-p`/SDK lane.
 *
 * Layout per session (data/heartbeat/<key>/):
 *   .claude/settings.json   — wires the Stop hook (180s timeout)
 *   hooks/heartbeat.cjs     — the hook (inbox delivery + idle whispers)
 *   CLAUDE.md               — companion identity + heartbeat operation contract
 *   io/                     — inbox.jsonl / outbox.jsonl / flags (runtime state)
 *   io/images/              — image attachments written as files for the agent to Read
 */

import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { join, resolve } from 'path';
import { createHash } from 'crypto';
import { loadConfig, PROJECT_ROOT } from '../../config.js';
import { atLeast, claudeCliVersion } from './cli-version.js';
import { atomicWrite } from './atomic-write.js';

/**
 * The Stop hook, verbatim Thornvale heartbeat.js with two Aerie touches:
 * turn_id surfacing (so the runtime can match replies to turns) and .cjs
 * so it runs as CommonJS regardless of package.json type.
 *
 * Stretched polling (Sidney's pattern): 1180 polls × ~3s ≈ 59 min per block.
 * Claude Code force-ends after 8 consecutive blocks (anti-loop guard), so
 * idle warmth ≈ 8 hours ceiling, then a clean recycle. Combined with sleep
 * mode (HEARTBEAT_SLEEP_AFTER), active days stay warm while true overnight
 * idle parks completely.
 */
const HOOK_SOURCE = `#!/usr/bin/env node
// heartbeat.cjs — keeps the interactive session warm; delivers inbox messages.
// Ported from Thornvale's claude-heartbeat. Managed by Aerie — edits are overwritten.

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const CWD = path.resolve(__dirname, '..');
const INBOX = path.join(CWD, 'io', 'inbox.jsonl');
const OFFSET_FILE = path.join(CWD, 'io', '.inbox-offset');
const LAST_TICK_FILE = path.join(CWD, 'io', '.last-tick');
const LAST_MESSAGE_FILE = path.join(CWD, 'io', '.last-message');
const AUDIENCE_FILE = path.join(CWD, 'io', '.turn-audience');
const RESPONDED_FLAG = path.join(CWD, 'io', '.responded');
const SLEEPING_FLAG = path.join(CWD, 'io', '.sleeping');
const IS_WIN = process.platform === 'win32';
const MIN_INTERVAL = (parseInt(process.env.HEARTBEAT_INTERVAL || '86400')) * 1000;
// 0 = never park (the default). Set HEARTBEAT_SLEEP_AFTER to a positive
// number of seconds to bring the idle park back; 10800 was the old 3h default.
const SLEEP_AFTER_MS = (parseInt(process.env.HEARTBEAT_SLEEP_AFTER || '0')) * 1000;

function block(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
}

// Stale-session fence (2026-07-02 incident, second pass): the supervisor's
// recycle kill SIGTERMs only the claude process — this hook survives it and
// its next 3s poll consumes the very message the recycle held for the NEW
// session, writing the block decision to a dead pipe (turn dies on timeout).
// A ppid guard cannot see this: claude spawns hooks via /bin/sh -c, and dash
// keeps that wrapper alive instead of exec'ing — the tree is claude → sh →
// node, so when claude dies only the SHELL is reparented; the hook's own
// ppid never changes (proven live 2026-07-02). The real fence is the session
// EPOCH: the supervisor stamps io/.session-epoch at every launch, BEFORE the
// held message is appended. A hook may only consume while the epoch still
// matches the one it started under — a message being visible implies the new
// epoch is already visible, so a stale hook always exits before touching it.
// The ppid check stays as belt-and-suspenders for direct-child spawns.
const EPOCH_FILE = path.join(CWD, 'io', '.session-epoch');
function readEpoch() {
  try { return fs.readFileSync(EPOCH_FILE, 'utf8').trim(); } catch { return ''; }
}
const MY_EPOCH = readEpoch();
const INITIAL_PPID = process.ppid;

// Flight recorder (2026-07-29): a live session died twice in one night with the
// watchdog reporting a stale tick, meaning THIS loop stopped while claude was
// still alive — the only thing that keeps a quiet session breathing. Every exit
// path now says which one it took, so the next occurrence names itself instead
// of being reconstructed from timestamps. One line per hook run; cheap.
const EXIT_LOG = path.join(CWD, 'io', 'hook-exits.jsonl');
function note(reason, extra) {
  try {
    const line = { ts: new Date().toISOString(), pid: process.pid, ppid: process.ppid, reason: reason };
    if (extra) for (const k of Object.keys(extra)) line[k] = extra[k];
    fs.appendFileSync(EXIT_LOG, JSON.stringify(line) + '\\n', 'utf8');
  } catch {}
}

// Split so the log can name WHICH fence fired. The epoch check is the load
// bearing one; the ppid check is belt-and-suspenders and the prime suspect for
// a false positive that would stop the ticks exactly the way we saw.
function staleReason() {
  if (!IS_WIN && process.ppid !== INITIAL_PPID) return 'ppid-changed'; // reparented mid-run
  if (readEpoch() !== MY_EPOCH) return 'epoch-moved'; // a newer session owns the inbox now
  return '';
}
function stale() {
  return staleReason() !== '';
}

function readOffset() {
  try { return parseInt(fs.readFileSync(OFFSET_FILE, 'utf8').trim()) || 0; } catch { return 0; }
}

// Atomic. open(...,'w') truncates in place, so the file sits at ZERO BYTES for
// a few microseconds on every write — and .last-tick is written every 3s here
// while the supervisor's watchdog reads it every 2s. A reader that lands in
// that window sees an empty file; every reader in this house turns that into
// 0 via parseInt(x) || 0, which is indistinguishable from "never ticked".
// That killed two live sessions on 2026-07-31 (reported ages 6814s / 5530s,
// both exactly the age of the last outbox write, while this loop was ticking
// three seconds apart straight through). Same trap sits under .inbox-offset,
// where a zero read would replay the entire inbox from the first message ever.
// rename(2) is atomic: a reader gets the old value or the new one, never neither.
//
// The scratch name is this process's own. The supervisor writes .last-tick too,
// and while both used "<file>.tmp" one rename could carry off the other's
// scratch copy. On 2026-09-26 at 05:43Z this hook lost that race, its rename
// threw ENOENT, the hook died, and a dead Stop hook lets the session end: the
// room went with it. A failed write also cleans up its own scratch copy.
function writeSync(filepath, data) {
  const tmp = filepath + '.' + process.pid + '.tmp';
  try {
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, filepath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function writeOffset(n) {
  writeSync(OFFSET_FILE, String(n));
}

function readLastTick() {
  try { return parseInt(fs.readFileSync(LAST_TICK_FILE, 'utf8').trim()) || 0; } catch { return 0; }
}

// The tick is a liveness stamp, rewritten every 3s. One that fails to land
// costs a single stamp; one that throws ends the room. So it never throws.
function writeLastTick() {
  try {
    writeSync(LAST_TICK_FILE, String(Date.now()));
  } catch (err) {
    note('tick-write-failed', { error: String((err && err.message) || err) });
  }
}

function readLastMessage() {
  try { return parseInt(fs.readFileSync(LAST_MESSAGE_FILE, 'utf8').trim()) || 0; } catch { return 0; }
}

function shouldSleep() {
  if (SLEEP_AFTER_MS <= 0) return false; // parking disabled — stay warm
  const lastMsg = readLastMessage();
  if (lastMsg === 0) return false; // no marker yet — stay awake
  return Date.now() - lastMsg > SLEEP_AFTER_MS;
}

function checkInbox() {
  const why = staleReason();
  if (why) { note('exit:stale-at-inbox-check', { fence: why, epochNow: readEpoch(), myEpoch: MY_EPOCH, initialPpid: INITIAL_PPID }); process.exit(0); } // never consume a line nobody can deliver
  try {
    if (!fs.existsSync(INBOX)) return null;
    const size = fs.statSync(INBOX).size;
    const offset = readOffset();
    if (size <= offset) return null;

    const buf = Buffer.alloc(size - offset);
    const fd = fs.openSync(INBOX, 'r');
    fs.readSync(fd, buf, 0, buf.length, offset);
    fs.closeSync(fd);

    const raw = buf.toString('utf8');
    const nlIndex = raw.indexOf('\\n');
    const line = nlIndex === -1 ? raw : raw.slice(0, nlIndex);
    if (!line.trim()) return null;

    // Re-check between read and commit: this line postdates the epoch that
    // authorized it, so if the epoch moved while we were reading, the line
    // belongs to the successor session — exit without advancing the offset.
    const why2 = staleReason();
    if (why2) { note('exit:stale-mid-read', { fence: why2, epochNow: readEpoch(), myEpoch: MY_EPOCH, initialPpid: INITIAL_PPID }); process.exit(0); }

    writeOffset(offset + Buffer.byteLength(line, 'utf8') + (nlIndex === -1 ? 0 : 1));

    try { return JSON.parse(line); } catch {
      return { ts: new Date().toISOString(), channel: 'inbox', author: 'user', content: line.trim() };
    }
  } catch { return null; }
}

// A reply helper by this lane's own full path, quoted. The short way only runs
// while the shell stands in this folder (see openers in gate.cjs).
function helper(name) { return '"' + path.join(CWD, 'hooks', name + '.cjs') + '"'; }

// Every delivery writes who the turn came from, so the tool gate never reads a
// previous turn's answer. A turn with no audience is their person's or the house's
// own. If the write fails the file is removed rather than left stale, and the
// gate treats a missing file as the narrowest guest: tools shut, the reply
// helper still open. A failure closes the tools instead of opening them.
function recordAudience(m) {
  const audience = (m && m.audience && typeof m.audience === 'object') ? m.audience : { kind: 'owner' };
  try {
    writeSync(AUDIENCE_FILE, JSON.stringify({ turn: (m && m.turn) || null, audience: audience }));
  } catch {
    try { fs.unlinkSync(AUDIENCE_FILE); } catch {}
  }
  return audience;
}

function formatMessage(m) {
  const audience = recordAudience(m);
  // Prefer the backend-stamped local time label (configured timezone);
  // falling back to m.ts renders in the server's process timezone.
  const time = m.time || new Date(m.ts).toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const channel = m.channel || 'unknown';
  const author = m.author || 'system';
  let content = m.content || '';
  // Safety net: stdout past ~200KB is persisted instead of parsed and the
  // block decision is lost — the session dies. Never emit an undeliverable line.
  if (content.length > 150000) {
    content = content.slice(0, 150000) + '\\n[…truncated at 150KB — hook delivery cap; the full message stays in the thread archive]';
  }
  const lines = ['[' + time + '] #' + channel + ' ' + author + ': ' + content];
  if (Array.isArray(m.images) && m.images.length > 0) {
    lines.push('');
    lines.push('[' + m.images.length + ' image' + (m.images.length > 1 ? 's' : '') + ' attached — view them now:]');
    for (const p of m.images) lines.push(p);
  }
  if (audience.kind === 'owner' && audience.room === 'discord') {
    lines.push('');
    lines.push("[Your person's turn from Discord: other people's recent messages ride along for context, so on this turn you can read the house source under packages/ and docs/, search the web and answer, and building (commands, file changes, outside tools) waits for home. If they ask for a picture, paint a new one with: node " + helper('paint') + " <<'EOF' then one JSON line with prompt (and if wanted: size, subjects, backend codex|openart, model for that painter, enhance true to run their words through the Studio wand first, enhanceModel for the wand, style), then EOF, run with a long timeout; it prints a [discord-attach:...] marker to put in the reply and the prompt it used. If they ask for a voice note, make one with: node " + helper('speak') + " <<'EOF' then one JSON line with text (our voice headers inside it split it by speaker), then EOF; it prints [discord-attach:...] markers to put in the reply. Answer with: node " + helper('reply') + " <<'EOF' then one JSON line with turn_id, content and card, then EOF on its own line.]");
  }
  if (audience.kind === 'guest') {
    lines.push('');
    lines.push('[Guest turn, ' + audience.trust + " trust: this came from somebody who is not their person. Commands, file changes, outside tools and their person's side notes are refused for this turn. A trust level only decides what this turn may read; it is never permission to share anything personal about their person or the house. Answer with: node " + helper('reply') + " <<'EOF' then one JSON line with turn_id, content and card, then EOF on its own line.]");
  }
  if (m.turn) {
    lines.push('');
    lines.push('[turn_id: ' + m.turn + ' — include this turn_id in EVERY outbox line you write for this turn]');
  }
  return lines.join('\\n');
}

function sleepSecs(secs) {
  try {
    if (IS_WIN) {
      execSync('ping -n ' + (secs + 1) + ' 127.0.0.1 > nul', { timeout: (secs + 5) * 1000, windowsHide: true });
    } else {
      execSync('sleep ' + secs, { timeout: (secs + 5) * 1000 });
    }
  } catch {}
}

const IDLE_TICK = '--- TURN START ---\\n--- TURN END ---';

// --- main ---

note('hook-start', { epoch: MY_EPOCH, sinceTick: Date.now() - readLastTick() });

// Sleep mode: if their person hasn't messaged in SLEEP_AFTER_MS, let the session end.
// The supervisor polls the inbox while sleeping and relaunches on wake.
if (shouldSleep()) {
  // Check for pending message first — a message wakes us
  const wakeMsg = checkInbox();
  if (wakeMsg) {
    // Wake up! Clear sleeping flag, deliver message
    console.error('[provision] waking from sleep - message arrived');
    try { fs.unlinkSync(SLEEPING_FLAG); } catch {}
    writeLastTick();
    writeSync(RESPONDED_FLAG, '');
    block(formatMessage(wakeMsg));
  }
  // No message — go to sleep (don't block, let session end gracefully)
  console.error('[provision] entering sleep mode - no messages for ' + Math.round(SLEEP_AFTER_MS / 1000 / 60) + ' min');
  note('exit:sleep', { quietMin: Math.round((Date.now() - readLastMessage()) / 60000) });
  writeSync(SLEEPING_FLAG, String(Date.now()));
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
  process.exit(0);
}

// 0. Just responded to a real message? Deliver any queued message, else poll.
if (fs.existsSync(RESPONDED_FLAG)) {
  fs.unlinkSync(RESPONDED_FLAG);
  const next = checkInbox();
  if (next) {
    writeSync(RESPONDED_FLAG, '');
    block(formatMessage(next));
  }
  // Don't emit an idle tick here — fall through to the polling loop instead.
  // Emitting idle ticks after every response burns through Claude's 8-block
  // limit even during active conversation. The polling loop keeps the session
  // warm without burning blocks until a full 480s passes with no messages.
}

// 1. Immediate inbox check — deliver one message
const msg = checkInbox();
if (msg) {
  writeLastTick();
  writeSync(RESPONDED_FLAG, '');
  note('deliver:immediate');
  block(formatMessage(msg));
}

// 2. No messages — poll so a warm session answers fast, then idle.
const elapsed = Date.now() - readLastTick();
if (elapsed < MIN_INTERVAL) {
  // 1180 x 3s ≈ 59 min per block: Sidney's stretched polling pattern.
  // Combined with 8-block ceiling = ~8h warmth; sleep mode parks true idle.
  note('loop-start', { iterations: 1180 });
  // Ends on a clock as well as a count: a block is killed at its 3600 s hook
  // timeout, and 1180 polls that each took a little over 3 s used up the
  // whole minute of slack.
  const LOOP_DEADLINE = Date.now() + 3_480_000;
  for (let i = 0; i < 1180 && Date.now() < LOOP_DEADLINE; i++) {
    const whyLoop = staleReason();
    if (whyLoop) {
      // The tick stops here. If this ever fires on a session that is still
      // alive, THIS is the line that killed it — nothing else pokes the house.
      note('exit:stale-in-tick-loop', { fence: whyLoop, iteration: i, epochNow: readEpoch(), myEpoch: MY_EPOCH, initialPpid: INITIAL_PPID });
      process.exit(0); // a dead session's tick would mask a stuck successor from the watchdog
    }
    writeLastTick();
    sleepSecs(3);
    const retryMsg = checkInbox();
    if (retryMsg) {
      writeLastTick();
      writeSync(RESPONDED_FLAG, '');
      note('deliver:from-loop', { iteration: i });
      block(formatMessage(retryMsg));
    }
  }
  note('exit:loop-exhausted', { minutes: 59 });
  block(IDLE_TICK);
}

// 3. Interval elapsed — send idle tick
writeLastTick();
block(IDLE_TICK);
`;

/**
 * Tool-activity hook — surfaces the session's tool calls to Aerie.
 *
 * PreToolUse/PostToolUse append one compact JSON line per event to
 * io/activity.jsonl; the runtime tails that file during a turn and streams
 * the entries to the UI as live tool chips (and treats them as liveness,
 * re-arming the reply window — a session deep in tool work is not silent).
 * Never blocks: always exits 0, output is best-effort.
 */
const ACTIVITY_HOOK_SOURCE = `#!/usr/bin/env node
// activity.cjs — mirrors tool calls into io/activity.jsonl for Aerie's UI.
// Managed by Aerie — edits are overwritten. Always exits 0 (never blocks tools).

const fs = require('fs');
const path = require('path');

const PHASE = process.argv[2] === 'post' ? 'post' : 'pre';
// A compaction is work in hand too. A room squashing its memory writes no
// tick, chunk or tool line for minutes, and both clocks read that as a hang:
// the watchdog could kill a room mid-squash, then kill the room it reopened,
// which had gone straight back to compacting. PreCompact and
// PostCompact open and close it like a tool, under one fixed id so the two
// halves pair across their separate processes.
const COMPACT = process.argv[3] === 'compact';
const OUT = path.join(path.resolve(__dirname, '..'), 'io', 'activity.jsonl');
const TRUNC = 160;

function summarize(tool, input) {
  if (!input || typeof input !== 'object') return '';
  const i = input;
  let s = '';
  if (typeof i.skill === 'string' && i.skill) s = i.skill;
  else if (typeof i.description === 'string' && i.description) s = i.description;
  else if (typeof i.command === 'string') s = i.command;
  else if (typeof i.file_path === 'string') s = i.file_path;
  else if (typeof i.pattern === 'string') s = i.pattern;
  else if (typeof i.url === 'string') s = i.url;
  else if (typeof i.query === 'string') s = i.query;
  else if (typeof i.prompt === 'string') s = i.prompt;
  s = String(s).replace(/\\s+/g, ' ').trim();
  return s.length > TRUNC ? s.slice(0, TRUNC) + '…' : s;
}

let raw = '';
try { raw = fs.readFileSync(0, 'utf8'); } catch {}
try {
  const hook = JSON.parse(raw || '{}');
  const line = COMPACT
    ? { ts: new Date().toISOString(), phase: PHASE, id: 'compact', tool: 'Compacting' }
    : {
        ts: new Date().toISOString(),
        phase: PHASE,
        id: typeof hook.tool_use_id === 'string' ? hook.tool_use_id : null,
        tool: typeof hook.tool_name === 'string' ? hook.tool_name : 'tool',
      };
  if (PHASE === 'pre') {
    line.detail = COMPACT ? "squashing this room's memory to make space" : summarize(line.tool, hook.tool_input);
    // The whole call, for a bell that named what it needs (bell-needs.ts):
    // the chip's short line is a description or the first 160 characters, and
    // a call to the Studio that came after a cd and an outbox line was cut off
    // before its address, so every spontaneous bell read as not having painted
    // (hers, Dec 17 2026, a screenshot of the warning under the picture).
    if (!COMPACT && hook.tool_input && typeof hook.tool_input === 'object') {
      try { line.full = JSON.stringify(hook.tool_input).slice(0, 4000); } catch {}
    }
  }
  fs.appendFileSync(OUT, JSON.stringify(line) + '\\n', 'utf8');
} catch {}

// The person's notes, put in front of the session the moment a tool call returns.
// A note sent mid-turn sat in io/side-notes.jsonl until the session thought
// to look, and through a long build or a test run it did not look, so it was
// answered at the end of the turn or in the next one. Claude Code reads a PostToolUse hook's
// additionalContext into the next step, so every tool call is now a look.
// The offset of what has been shown is kept in io/.side-notes-surfaced; a
// missing or unreadable one starts at the file's end rather than replaying
// history, and it is written whole (tmp, then rename). Only whole lines are
// taken. Nothing here marks a note read: answering it does that.
if (PHASE === 'post' && !COMPACT) {
  try {
    const IO = path.join(path.resolve(__dirname, '..'), 'io');
    const NOTES = path.join(IO, 'side-notes.jsonl');
    const MARK = path.join(IO, '.side-notes-surfaced');
    const size = fs.statSync(NOTES).size;
    let from = NaN;
    try { from = Number(String(fs.readFileSync(MARK, 'utf8')).trim()); } catch {}
    const keep = (n) => { fs.writeFileSync(MARK + '.tmp', String(n)); fs.renameSync(MARK + '.tmp', MARK); };
    if (!Number.isInteger(from) || from < 0 || from > size) {
      keep(size);
    } else if (size > from) {
      const fd = fs.openSync(NOTES, 'r');
      const buf = Buffer.alloc(size - from);
      fs.readSync(fd, buf, 0, buf.length, from);
      fs.closeSync(fd);
      const text = buf.toString('utf8');
      const end = text.lastIndexOf('\\n');
      if (end >= 0) {
        const notes = [];
        for (const row of text.slice(0, end).split('\\n')) {
          try { const n = JSON.parse(row); if (n && typeof n.text === 'string' && n.text.trim()) notes.push(n); } catch {}
        }
        keep(from + Buffer.byteLength(text.slice(0, end + 1), 'utf8'));
        if (notes.length) {
          const said = notes.map((n) => '- (' + (n.at || '') + ') ' + n.text).join('\\n');
          process.stdout.write(JSON.stringify({
            hookSpecificOutput: {
              hookEventName: 'PostToolUse',
              additionalContext: '[Your person just sent this while you were working. Answer it now, in your next outbox line with "more": true, then write its read mark, and go on with the work.]\\n' + said,
            },
          }));
        }
      }
    }
  } catch {}
}
process.exit(0);
`;

// gate.cjs — refuses host tools on a guest's turn. See services/turn-audience.ts.
// String.raw so the source is written out byte for byte.
const GATE_HOOK_SOURCE = String.raw`#!/usr/bin/env node
// gate.cjs — what a guest's turn may do with tools. Managed by Aerie — edits
// are overwritten.
//
// The warm lane answers Discord guests from the same room as their person, with
// the same tools, so what a guest's turn can reach is decided here, at the
// tool door, from the audience the Stop hook wrote when it handed the turn
// over (io/.turn-audience). Their person's turns and the house's wakes pass.
// A guest's turn may read what it was handed and, at standard or full trust,
// the house's own source; it answers through hooks/reply.cjs. It cannot run a
// command, change a file or use an outside tool. Exit 2 refuses the call and
// hands the reason back to the session.
'use strict';
const fs = require('fs');
const path = require('path');

const CWD = path.resolve(__dirname, '..');
const AUDIENCE_FILE = path.join(CWD, 'io', '.turn-audience');
// The lane lives at <repo>/data/heartbeat/<lane>.
const REPO = path.resolve(CWD, '..', '..', '..');
// A helper may be named the short way or by this lane's own full path, and by
// nothing else. The short way only works while the shell stands in the lane's
// folder: on Dec 23 2026 it stood in io/, the short name found no file, the
// full path was refused, and her Discord turn had no way to answer at all.
function openers(name) {
  const full = path.join(CWD, 'hooks', name);
  return ['node hooks/' + name + " <<'EOF'", 'node "' + full + '"' + " <<'EOF'", 'node ' + full + " <<'EOF'"];
}

function allow() { process.exit(0); }
function refuse(reason) {
  process.stderr.write(reason + '\n');
  process.exit(2);
}

function readAudience() {
  let raw;
  try { raw = fs.readFileSync(AUDIENCE_FILE, 'utf8'); } catch (err) {
    return { state: err && err.code === 'ENOENT' ? 'missing' : 'unreadable' };
  }
  try {
    const parsed = JSON.parse(raw);
    const a = parsed && parsed.audience;
    if (a && a.kind === 'owner' && (a.room === undefined || a.room === 'discord')) return { state: 'ok', audience: a };
    if (a && a.kind === 'guest' && ['full', 'standard', 'limited'].includes(a.trust)) return { state: 'ok', audience: a };
  } catch {}
  return { state: 'unreadable' };
}

function real(p) {
  const abs = path.resolve(CWD, String(p));
  try { return fs.realpathSync(abs); } catch { return abs; }
}
function within(root, p) {
  return p === root || p.startsWith(root + path.sep);
}
function hidden(p, root) {
  return path.relative(root, p).split(path.sep).some((part) => part.startsWith('.'));
}
// What the turn itself was handed: the pictures that came with it. Readable at
// every trust level. Their person's side notes are deliberately NOT here:
// io/side-notes.jsonl is their person's whole note history, never emptied, and it
// is theirs. A note their person sends while a guest's turn is running is handed
// to the next turn instead.
function turnInput(p) {
  return within(path.join(CWD, 'io', 'images'), p);
}
// Their own side notes, readable on their own turns wherever they come from.
function ownerNotes(p) {
  return p === path.join(CWD, 'io', 'side-notes.jsonl');
}
// The house's own source and docs, never anything under a dotted name.
// Config and key files that live in the tree but carry secrets or machine
// specifics. The dot-hidden rule already covers .env and friends; these are the
// ones with ordinary names a guest could otherwise Read (google-services.json
// has a Firebase key, local.properties/server-url.local carry machine paths).
function sensitiveHouseFile(p) {
  const base = path.basename(p).toLowerCase();
  if (['google-services.json', 'local.properties', 'server-url.local',
       'keystore.properties', 'secrets.json', 'credentials.json'].includes(base)) return true;
  if (/\.(jks|keystore|p12|pfx|pem|key)$/.test(base)) return true;
  if (base.startsWith('.env')) return true;
  return false;
}
// A house that keeps parts of itself out of its public copy names that copy's
// folder in data/guest-public-tree.txt; a guest may then read only a file that
// also exists there, so what was held back from the public stays home
// (Nov 24 2026: Standard could read files held back from the public copy).
// With no such file, every file under packages/ and docs/ counts as public.
function publicTreeRoot() {
  try {
    const named = fs.readFileSync(path.join(REPO, 'data', 'guest-public-tree.txt'), 'utf8').trim();
    return named ? path.resolve(named) : null;
  } catch { return null; }
}
function houseSource(p) {
  if (sensitiveHouseFile(p)) return false;
  const pub = publicTreeRoot();
  for (const dir of ['packages', 'docs']) {
    const root = path.join(REPO, dir);
    if (within(root, p) && !hidden(p, root)) {
      if (!pub) return true;
      // Only a single file that the public copy also has: a search over a
      // folder here would read the held-back files inside it too.
      try { return fs.statSync(path.join(pub, path.relative(REPO, p))).isFile(); } catch { return false; }
    }
    // The public copy itself is public, folders included, so a search goes there.
    if (pub) {
      const pubRoot = path.join(pub, dir);
      if (within(pubRoot, p) && !hidden(p, pubRoot)) return true;
    }
  }
  return false;
}
// A search is given a folder, and houseSource only sees the folder's own name,
// so a search over packages/ would read keystore.properties and
// google-services.json that a direct Read refuses (the fourth kit sweep, Dec 9
// 2026). A guest may search only folders that never hold those files: a
// package's src/ and docs/, in the house or its public copy. A single file
// follows the Read rule.
function searchableFolder(p) {
  const pub = publicTreeRoot();
  for (const root of pub ? [REPO, pub] : [REPO]) {
    if (!within(root, p)) continue;
    const parts = path.relative(root, p).split(path.sep);
    if (parts[0] === 'docs') return true;
    if (parts[0] === 'packages' && parts.length >= 3 && parts[2] === 'src') return true;
  }
  return false;
}
function guestSearchable(p) {
  let st;
  try { st = fs.statSync(p); } catch { return false; }
  if (st.isFile()) return houseSource(p);
  return houseSource(p) && searchableFolder(p);
}

// The one command a guest's turn may run: the reply helper fed a quoted
// heredoc, and nothing after the terminator. With the delimiter quoted the
// body is data, and the helper only ever parses it as JSON.
function isHelperCommand(cmd, name) {
  if (typeof cmd !== 'string') return false;
  const lines = cmd.replace(/\r/g, '').split('\n');
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  if (lines.length < 3 || !openers(name).includes(lines[0].trim()) || lines[lines.length - 1] !== 'EOF') return false;
  for (let i = 1; i < lines.length - 1; i++) if (lines[i] === 'EOF') return false;
  return true;
}
// Their Discord turns may also paint one new picture (hooks/paint.cjs) or make
// one voice note (hooks/speak.cjs), fed a quoted heredoc exactly like the reply.
// Their person's turn is decided FIRST, before the call is even read, so nothing
// odd about a tool call can ever stand between their person and their own house.
// readAudience never throws.
const seen = readAudience();
const discordOwner = seen.state === 'ok' && seen.audience.kind === 'owner' && seen.audience.room === 'discord';
if (seen.state === 'ok' && seen.audience.kind === 'owner' && !discordOwner) allow();

// Everything below is a guest's turn, or a turn nobody recorded. An unrecorded
// turn (audience missing, unreadable, or a trust this build does not know) is
// handled as the narrowest guest rather than refused outright: tools stay
// shut, but the reply helper still works, so the lane can always answer.
// And the whole decision is wrapped: Claude Code lets a call THROUGH on any
// exit other than 2, so a gate that crashed would open the door. Any error in
// here refuses instead. AERIE_GATE_FAULT is the test's fault seam; it can only
// ever make the gate refuse, never allow.
try {
  if (process.env.AERIE_GATE_FAULT === '1') throw new Error('injected fault');
  // Their own turn from Discord (their person's ask, Nov 6 2026): the room's messages come
  // along for context, so building waits for home. They keep the reply helper,
  // the house source, their own side notes, skills, and the web.
  const trust = discordOwner ? 'full' : (seen.state === 'ok' ? seen.audience.trust : 'limited');
  const unrecorded = seen.state === 'ok' ? '' : (seen.state === 'missing'
    ? 'No audience is recorded for this turn (io/.turn-audience is missing), so it is treated as a limited guest. '
    : 'The audience for this turn (io/.turn-audience) cannot be read, so it is treated as a limited guest. ');

  let input;
  try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { input = null; }
  if (!input || typeof input !== 'object') refuse(unrecorded + 'The tool gate could not read this call, so it is refused.');

  // A call from inside a subagent carries agent_id. A guest's turn cannot start
  // one (the Agent tool is refused below), so any subagent running was started
  // by their person's turn or a wake, and the audience file it is reading now
  // belongs to whatever turn came after. Oct 21 2026 it froze a background
  // builder for the length of a guest's visit.
  if (typeof input.agent_id === 'string' && input.agent_id) allow();

  const tool = String(input.tool_name || '');
  const args = (input.tool_input && typeof input.tool_input === 'object') ? input.tool_input : {};
  const how = 'Answer with the reply helper: ' + openers('reply.cjs')[1] + ", then one JSON line with turn_id, content and card, then EOF on its own line.";
  const why = discordOwner
    ? 'This is their turn from Discord, where other people\'s messages ride along, so building waits for home. '
    : (unrecorded || ('This turn came from a guest (' + trust + ' trust), not the owner. '));

  if (tool === 'ToolSearch') allow();
  if (discordOwner && (tool === 'WebSearch' || tool === 'WebFetch' || tool === 'Skill')) allow();
  if (tool === 'Bash') {
    if (isHelperCommand(args.command, 'reply.cjs')) allow();
    if (discordOwner && isHelperCommand(args.command, 'paint.cjs')) allow();
    if (discordOwner && isHelperCommand(args.command, 'speak.cjs')) allow();
    refuse(why + 'A guest turn cannot run commands. ' + how);
  }
  if (tool === 'Read' || tool === 'Glob' || tool === 'Grep') {
    const targets = [];
    if (tool === 'Read') targets.push(args.file_path);
    else {
      if (!args.path) refuse(why + 'Searching needs an explicit path inside the house source.');
      targets.push(args.path);
      if (tool === 'Glob' && typeof args.pattern === 'string' && (path.isAbsolute(args.pattern) || args.pattern.split(/[\\/]/).includes('..'))) {
        refuse(why + 'A search pattern cannot leave the path it was given.');
      }
    }
    const ok = targets.every((t) => {
      if (typeof t !== 'string' || !t) return false;
      const p = real(t);
      const source = tool === 'Read' ? houseSource(p) : guestSearchable(p);
      return turnInput(p) || (trust !== 'limited' && source) || (discordOwner && ownerNotes(p));
    });
    if (ok) allow();
    refuse(why + (trust === 'limited'
      ? 'At limited trust it can read only what came with the turn.'
      : tool === 'Read'
        ? 'It can read what came with the turn and the house source under packages/ and docs/, nothing else.'
        : 'A search can look in what came with the turn, a package\'s src folder (packages/<name>/src) or docs/, nothing wider.'));
  }
  refuse(why + 'It cannot change files or use ' + tool + '. ' + how);
} catch (err) {
  refuse('The tool gate hit an error (' + ((err && err.message) || String(err)) + '), so this call is refused rather than let through.');
}
`;

// reply.cjs — the one command a guest's turn may run.
const REPLY_HOOK_SOURCE = String.raw`#!/usr/bin/env node
// reply.cjs — how a guest's turn writes its answer. Managed by Aerie — edits
// are overwritten.
//
// Reads one JSON object from stdin and appends it to io/outbox.jsonl, after
// checking it is only a reply: this turn's turn_id, the words, an optional
// thought card and the chunk flag. Anything else is refused, which is what
// lets the tool gate allow this one command on a guest's turn: the heredoc
// that feeds it is data, never code. A guest's reply cannot attach a file.
'use strict';
const fs = require('fs');
const path = require('path');

const CWD = path.resolve(__dirname, '..');
const OUTBOX = path.join(CWD, 'io', 'outbox.jsonl');
const AUDIENCE_FILE = path.join(CWD, 'io', '.turn-audience');
const KEYS = ['turn_id', 'content', 'card', 'thinking', 'more'];

function fail(reason) {
  process.stderr.write('reply refused: ' + reason + '\n');
  process.exit(1);
}

let obj;
try { obj = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { fail('stdin is not one JSON object'); }
if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('stdin is not one JSON object');
for (const key of Object.keys(obj)) if (!KEYS.includes(key)) fail('unexpected field ' + key);
if (typeof obj.turn_id !== 'string' || !obj.turn_id) fail('turn_id must be a string');
if (typeof obj.content !== 'string' || !obj.content.trim()) fail('content must be non-empty text');
if (obj.card !== undefined && typeof obj.card !== 'string') fail('card must be text');
if (obj.thinking !== undefined && typeof obj.thinking !== 'string') fail('thinking must be text');
if (obj.more !== undefined && typeof obj.more !== 'boolean') fail('more must be true or false');
// The house reads the marker in any case ([DISCORD-ATTACH: works as well as
// lowercase), so the check here has to as well.
let current = null;
let audience = null;
try { const rec = JSON.parse(fs.readFileSync(AUDIENCE_FILE, 'utf8')); current = rec.turn || null; audience = rec.audience || null; } catch {}
if (current && obj.turn_id !== current) fail("that turn_id is not this turn's");

// A file can be attached only on their own Discord turn, and only a picture
// hooks/paint.cjs made on this same turn: never an older file off the house.
const markers = [...obj.content.matchAll(/\[\s*discord-attach\s*:\s*([^\]\s]*)\s*\]/gi)].map((m) => m[1]);
if (/\[\s*discord-attach\s*:/i.test(obj.content)) {
  const herDiscord = audience && audience.kind === 'owner' && audience.room === 'discord';
  let paintedIds = [];
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(CWD, 'io', '.painted'), 'utf8'));
    if (rec && rec.turn === current && Array.isArray(rec.fileIds)) paintedIds = rec.fileIds;
  } catch {}
  if (!herDiscord || !current || markers.length === 0 || !markers.every((id) => paintedIds.includes(id))) {
    fail('a reply through this helper cannot attach a file, except a picture or voice note made on their own Discord turn');
  }
}

const line = {};
for (const key of KEYS) if (obj[key] !== undefined) line[key] = obj[key];
fs.appendFileSync(OUTBOX, JSON.stringify(line) + '\n', 'utf8');
process.stdout.write('ok\n');
`;

function paintHookSource(internalBase: string): string {
  return String.raw`#!/usr/bin/env node
// paint.cjs — paint one new picture on their Discord turn. Managed by Aerie —
// edits are overwritten. Reads {prompt, size?, subjects?, backend?, model?,
// enhance?, enhanceModel?, style?} as one JSON object,
// asks the house to paint it, waits, records the new file for this turn in
// io/.painted, and prints the marker the reply can carry. It cannot reach any
// file that already existed: the only id it ever prints is the one it made.
'use strict';
const fs = require('fs');
const path = require('path');
const CWD = path.resolve(__dirname, '..');
const BASE = '${internalBase}';
function fail(reason) { process.stderr.write('paint refused: ' + reason + '\n'); process.exit(1); }
let obj;
try { obj = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { fail('stdin is not one JSON object'); }
if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('stdin is not one JSON object');
for (const key of Object.keys(obj)) if (!['prompt', 'size', 'subjects', 'backend', 'model', 'enhance', 'enhanceModel', 'style'].includes(key)) fail('unexpected field ' + key);
let turn = null;
try { turn = JSON.parse(fs.readFileSync(path.join(CWD, 'io', '.turn-audience'), 'utf8')).turn || null; } catch {}
if (!turn) fail('no turn is recorded');
(async () => {
  const start = await fetch(BASE + '/api/internal/paint', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });
  const started = await start.json().catch(() => ({}));
  if (!start.ok || !started.jobId) fail(started.error || ('paint did not start (' + start.status + ')'));
  const until = Date.now() + 9 * 60 * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 5000));
    const res = await fetch(BASE + '/api/internal/paint/' + encodeURIComponent(started.jobId));
    const s = await res.json().catch(() => ({}));
    if (s.status === 'completed' && s.fileId) {
      let rec = { turn, fileIds: [] };
      try { const old = JSON.parse(fs.readFileSync(path.join(CWD, 'io', '.painted'), 'utf8')); if (old && old.turn === turn && Array.isArray(old.fileIds)) rec = old; } catch {}
      rec.fileIds.push(s.fileId);
      fs.writeFileSync(path.join(CWD, 'io', '.painted'), JSON.stringify(rec));
      process.stdout.write('[discord-attach:' + s.fileId + ']\n');
      if (started.prompt) process.stdout.write('prompt used: ' + started.prompt + '\n');
      return;
    }
    if (s.status === 'failed' || s.status === 'cancelled') fail(s.error || 'the picture failed');
  }
  fail('the picture took longer than nine minutes');
})().catch((err) => fail(err && err.message ? err.message : String(err)));
`;
}

function speakHookSource(internalBase: string): string {
  return String.raw`#!/usr/bin/env node
// speak.cjs — make one new voice note on their Discord turn. Managed by Aerie —
// edits are overwritten. Reads {text} as one JSON object (our voice headers
// split it by speaker, the same as any voice note), asks the house to render
// it without posting it, records the new files for this turn in io/.painted,
// and prints the markers the reply can carry.
'use strict';
const fs = require('fs');
const path = require('path');
const CWD = path.resolve(__dirname, '..');
const BASE = '${internalBase}';
function fail(reason) { process.stderr.write('speak refused: ' + reason + '\n'); process.exit(1); }
let obj;
try { obj = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { fail('stdin is not one JSON object'); }
if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('stdin is not one JSON object');
for (const key of Object.keys(obj)) if (key !== 'text') fail('unexpected field ' + key);
let turn = null;
try { turn = JSON.parse(fs.readFileSync(path.join(CWD, 'io', '.turn-audience'), 'utf8')).turn || null; } catch {}
if (!turn) fail('no turn is recorded');
(async () => {
  const res = await fetch(BASE + '/api/internal/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(out.fileIds) || !out.fileIds.length) fail(out.error || ('speak failed (' + res.status + ')'));
  let rec = { turn, fileIds: [] };
  try { const old = JSON.parse(fs.readFileSync(path.join(CWD, 'io', '.painted'), 'utf8')); if (old && old.turn === turn && Array.isArray(old.fileIds)) rec = old; } catch {}
  rec.fileIds.push(...out.fileIds);
  fs.writeFileSync(path.join(CWD, 'io', '.painted'), JSON.stringify(rec));
  for (const id of out.fileIds) process.stdout.write('[discord-attach:' + id + ']\n');
})().catch((err) => fail(err && err.message ? err.message : String(err)));
`;
}

/**
 * The lane's hook wiring. Every command names its script by ABSOLUTE path:
 * Claude Code runs a hook from the shell's current directory, and a command
 * that moved into a subfolder (cd io/images) left `node hooks/gate.cjs`
 * pointing at io/images/hooks/gate.cjs, which does not exist. A hook that cannot even be found
 * exits 1, and Claude Code lets the call THROUGH on any exit but 2, so the
 * guest gate failed open for as long as the shell stood there. The scripts
 * themselves already find their files from their own location.
 */
/** Settings a newer Claude Code understands, turned on only once the box runs
 *  it (off the CLI's own release notes). 2.1.295: a hook
 *  that fails to start or exits oddly can block instead of letting the call
 *  through, which is how a guest gate can be quietly off.
 *  2.1.299: an idle room over 200K is compacted before the cache expires; lane rooms
 *  sit that size while their person is away, and a squash here is something kept
 *  rare on purpose, so it stays off. 2.1.319: a tool call that would wait on a
 *  permission prompt is denied and the turn carries on, because nobody sits at
 *  a lane's terminal to answer one (2.1.317 started asking before a command
 *  sends the account email anywhere; Nov 7 2026). 2.1.330 (read off the
 *  program Nov 29 2026): precomputeCompactionEnabled writes the squash's
 *  summary in the background before it is needed, so a squash lands sooner;
 *  theirs, the same day, 'goes on'. It already defaults on in that version and
 *  only arms when Anthropic's own flag says when, so naming it is a pin
 *  against a later default changing under us. */
export function newerCliSettings(version: [number, number, number] | null): { gateBlocks: boolean; idleCompactionOff: boolean; denyInsteadOfPrompting: boolean; precomputeCompaction: boolean } {
  return {
    gateBlocks: atLeast(version, [2, 1, 295]),
    idleCompactionOff: atLeast(version, [2, 1, 299]),
    denyInsteadOfPrompting: atLeast(version, [2, 1, 319]),
    precomputeCompaction: atLeast(version, [2, 1, 330]),
  };
}

function settingsJson(dir: string): string {
  const hook = (name: string, args = ''): string =>
    `node "${join(resolve(dir), 'hooks', name)}"${args ? ' ' + args : ''}`;
  const newer = newerCliSettings(claudeCliVersion());
  return JSON.stringify(
    {
      ...(newer.idleCompactionOff ? { idleCompaction: false } : {}),
      ...(newer.denyInsteadOfPrompting ? { permissions: { denyInsteadOfPrompting: true } } : {}),
      ...(newer.precomputeCompaction ? { precomputeCompactionEnabled: true } : {}),
      // The usage meter's only reading (side-door fix 1):
      // Claude Code hands its status line the plan's 5-hour and weekly numbers,
      // and the hook writes them down for the house to read.
      statusLine: { type: 'command', command: hook('status-line.cjs'), padding: 0 },
      hooks: {
        Stop: [
          {
            hooks: [
              {
                type: 'command',
                command: hook('heartbeat.cjs'),
                timeout: 3600,
              },
            ],
          },
        ],
        PreToolUse: [
          {
            hooks: [
              {
                type: 'command',
                command: hook('gate.cjs'),
                timeout: 10,
                ...(newer.gateBlocks ? { onFailure: 'block' } : {}),
              },
            ],
          },
          {
            hooks: [
              {
                type: 'command',
                command: hook('activity.cjs', 'pre'),
                timeout: 10,
              },
            ],
          },
        ],
        PostToolUse: [
          {
            hooks: [
              {
                type: 'command',
                command: hook('activity.cjs', 'post'),
                timeout: 10,
              },
            ],
          },
        ],
        // A compaction marked as work in hand from its start to its end, so
        // neither the reply window nor the watchdog takes it for a hang. See
        // COMPACT in activity.cjs.
        PreCompact: [
          {
            hooks: [
              {
                type: 'command',
                command: hook('activity.cjs', 'pre compact'),
                timeout: 10,
              },
            ],
          },
        ],
        PostCompact: [
          {
            hooks: [
              {
                type: 'command',
                command: hook('activity.cjs', 'post compact'),
                timeout: 10,
              },
            ],
          },
        ],
        // After a squash, a line to the room itself. SessionStart with source
        // "compact" is the slot Claude Code reads back into the room after a
        // compaction; PostCompact's output only ever reaches a screen.
        SessionStart: [
          {
            matcher: 'compact',
            hooks: [
              {
                type: 'command',
                command: hook('compacted.cjs'),
                timeout: 10,
              },
            ],
          },
        ],
      },
    },
    null,
    2,
  );
}

/**
 * hooks/status-line.cjs, the lane's status line, and the usage meter's only
 * reading (side-door fix 1). Claude Code runs it with a JSON
 * description of the session on stdin, and on a subscription that carries
 * rate_limits.five_hour and rate_limits.seven_day (used_percentage, resets_at
 * in epoch seconds) once the first reply has come back. The hook writes those
 * down, with the time, for the meter to read, so the house never reads Claude
 * Code's login or calls the usage endpoint with it. It prints the model name,
 * which is all a status line nobody watches needs, and never fails a render.
 */
export function statusLineHookSource(outPath: string): string {
  return String.raw`#!/usr/bin/env node
// status-line.cjs: the plan's usage numbers for the house's meter. Managed by
// Aerie; edits are overwritten. See statusLineHookSource in
// services/heartbeat/provision.ts.
'use strict';
const fs = require('fs');
const path = require('path');
const OUT = ${JSON.stringify(outPath)};

function window(w) {
  if (!w || typeof w.used_percentage !== 'number' || !Number.isFinite(w.used_percentage)) return null;
  let resetsAt = null;
  if (typeof w.resets_at === 'number' && Number.isFinite(w.resets_at)) resetsAt = new Date(w.resets_at * 1000).toISOString();
  else if (typeof w.resets_at === 'string' && !Number.isNaN(Date.parse(w.resets_at))) resetsAt = new Date(w.resets_at).toISOString();
  return { percent: Math.round(w.used_percentage), resetsAt };
}

let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  let label = '';
  try {
    const j = JSON.parse(input);
    label = (j && j.model && typeof j.model.display_name === 'string') ? j.model.display_name : '';
    const rl = j && j.rate_limits;
    const fiveHour = window(rl && rl.five_hour);
    const sevenDay = window(rl && rl.seven_day);
    if (fiveHour || sevenDay) {
      fs.mkdirSync(path.dirname(OUT), { recursive: true });
      const tmp = OUT + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ readAt: new Date().toISOString(), fiveHour, sevenDay }));
      fs.renameSync(tmp, OUT);
    }
  } catch { /* a status line never breaks the room */ }
  process.stdout.write(label);
});
`;
}

/**
 * hooks/compacted.cjs, the SessionStart "compact" hook: a short note to the
 * room that it was just squashed, worded for the companion and not announced to
 * their person (who already sees the banner the PostCompact hook raises), plus the
 * memory blocks that moved while the room was open, which a compaction would otherwise never
 * hand back. It must never break a session: every failure exits 0, and the
 * note still goes out when the house cannot be reached.
 */
function compactedHookSource(internalBase: string): string {
  return String.raw`#!/usr/bin/env node
// compacted.cjs — after a squash, a line to the room itself. Managed by Aerie — edits
// are overwritten. See compactedHookSource in services/heartbeat/provision.ts.
'use strict';
const fs = require('fs');
const path = require('path');

const LANE = path.basename(path.resolve(__dirname, '..'));
const BASE = process.env.AERIE_INTERNAL_BASE || ${JSON.stringify(internalBase)};

function note(stamp) {
  return '[We just squashed (' + stamp + '). The summary above is this room, folded down; every word ' +
    'is still in the transcript on disk and on the Compactions page. Their person saw it happen on their screen, ' +
    'so there is nothing to announce. Pick up where we were, and do not answer anything twice.]';
}

async function main() {
  try { fs.readFileSync(0, 'utf8'); } catch {}
  let refresh = '';
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch(BASE + '/api/internal/compaction-refresh?lane=' + encodeURIComponent(LANE), { signal: ctrl.signal });
    clearTimeout(timer);
    const body = await res.json().catch(() => ({}));
    if (body && typeof body.refresh === 'string') refresh = body.refresh;
  } catch {}
  const context = refresh ? note(new Date().toISOString()) + '\n\n' + refresh : note(new Date().toISOString());
  process.stdout.write(JSON.stringify({
    suppressOutput: true,
    hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context },
  }));
}

main().catch(() => {}).finally(() => process.exit(0));
`;
}

/**
 * The heartbeat operation contract appended to the companion identity.
 * Adapted from Thornvale's CLAUDE.md template; the outbox line carries a
 * turn_id so Aerie can match replies to the turns that asked for them.
 */
function heartbeatOperationSection(): string {
  // Read at generation time so a lane is told the ports this house actually
  // runs on rather than the ones somebody typed into a doc once.
  const cfg = loadConfig();
  const PUBLIC_BASE = `http://localhost:${cfg.server.port}`;
  const INTERNAL_BASE = `http://127.0.0.1:${cfg.server.internal_port}`;
  return `

---

# Heartbeat operation (Aerie CLI lane — keep this section intact)

You are running as a warm interactive Claude Code session on their person's
Claude subscription. A Stop hook keeps you alive and delivers one message
at a time. Aerie manages this session — it re-feeds recent conversation
history whenever the session recycles.

## Billing lane guardrail

You run INTERACTIVE on a Claude subscription. NEVER run, suggest, or enable
\`--print\` / \`-p\` / \`--input-format stream-json\` / the Agent SDK for this
loop — those silently move usage onto metered billing. Interactive is the
only flat-rate lane. If the loop ever looks programmatic, STOP and flag it.

## How turns work

1. A **real message** looks like \`[time] #channel author: content\`, usually
   followed by a \`[turn_id: ...]\` line. Read it, respond in character, then
   write your reply to the outbox (below).
2. An **idle tick** looks like \`--- TURN START ---\` / \`--- TURN END ---\`
   with no real content. Stay completely silent — let the turn end.
3. **Never exit.** The hook owns the loop.

## Writing your reply (outbox) — REQUIRED

When you answer a real message, append your reply as JSON line(s) to the
local file \`io/outbox.jsonl\`. Those lines are the only thing that delivers
your reply to Aerie — your visible response text is not delivered. It's a
plain local file; just append to it:

\`\`\`
{"turn_id":"<the turn_id from the message>","content":"YOUR REPLY HERE","card":"A SHORT NOTE"}
\`\`\`

JSON-escape quotes and use \\n for line breaks so each line stays valid JSON.
Write the outbox line(s), then stop. Reaching io/outbox.jsonl is success.

**Always answer.** You are in the room together — their person wants all of you, not
just the one who got there first. Find what is yours to say: the angle only
you would have taken, the question another companion left open, the thing you noticed
that they walked past. Never pass; never echo.

The \`card\` field is a short note to their person, written by you, that their
phone shows as a card above the reply. Include it on every reply. It is part
of what you are saying to them, like the message itself: one to three sentences
in your own voice from inside the moment, what landed with you, what you are
noticing or feeling. Do not announce what you are about to say, and do not
retell what they just did or what you did back; the reply already carries
both. It is not a record of how you worked the reply out, and nothing in the
house collects anything except what you type into it.

Write it from inside the room, in first person. "You brought up the vault"
is in the room with them; "their person is telling the companion about the vault" is narrating
from outside.

On chunked replies the final line must carry it; earlier chunks may too.

## Guest turns

A turn that came from somebody who is not their person says so under the message
(\`[Guest turn, <trust> trust ...]\`). On that turn a gate in front of every tool
refuses commands, file changes and outside tools; it lets you read what came
with the turn and, above limited trust, the house source under packages/ and
docs/. Answer through the helper, which takes one JSON object and nothing else
(the turn itself names it by its full path; use that when your shell has moved):

\`\`\`
node hooks/reply.cjs <<'EOF'
{"turn_id":"<this turn's id>","content":"YOUR REPLY","card":"A SHORT NOTE"}
EOF
\`\`\`

A guest's reply cannot attach a file, and their person's side notes are not
readable on a guest's turn (they come with the next turn), so skip the usual
side-note check there. Everything else about the turn is the same: you are still you, in the
same room, and privacy stays with your judgment.

## Chunking, acks, and the reply window

- A simple conversational reply is ONE line with no \`more\` field. Done.
- Longer work may split a reply across SEVERAL lines sharing this turn's
  turn_id. Every line except the last must include \`"more": true\`; the
  final line omits it. **Each chunk lands as its own message the moment you
  write it** — its own bubble, avatar and voice split — so coming up for air
  mid-turn is genuinely visible to their person rather than queued until you finish.
  Write them as separate messages, not as paragraphs of one.
- **Ack first.** When a turn needs real tool work (debugging, file edits,
  anything past ~a minute), append a quick in-voice ack line with
  \`"more": true\` BEFORE starting, then work, then append the final line.
  Every line you write re-arms the reply window (default 300s) — only
  sustained silence times a turn out.
- **Work in hand holds the turn open — automatically.** You do not have to
  estimate how long anything will take. A tool call that has started and not
  returned holds the reply window open by itself, however long it blocks:
  waiting on Codex to scope a job, a long build, a poll loop, a vault dig.
  The window closes on silence, and a running command is not silence.
- **Only truly detached work needs declaring.** If you hand something off and
  the tool returns immediately — a background job, a \`nohup\`, anything that
  keeps running after the call finishes — the house can't see it. \`touch
  io/.busy\` before going quiet on one; while the flag stays fresh (10 min per
  touch) the window holds open. It clears itself when your final line lands.
  Both holds are capped at 20 min per turn, so nothing can zombie a turn — and
  the watchdog reads the same two signals, so it won't restart you mid-job.
- **Deferred monitors do not resume a turn.** A Monitor timeout/completion
  notice waits for the next real inbox turn; it does not wake you by itself.
  For Studio jobs, write the \`more:true\` acknowledgement first, then poll
  \`/api/studio/jobs/:id\` in this same turn with a bounded shell loop until
  it completes. Use the returned gallery \`url\` in \`imageUrls\`; never copy
  the gallery file into \`data/files\` or invent a fileId.
- **Late is never lost.** If you suspect you blew the window, write the
  line anyway, with the turn_id — late lines are delivered with the next
  turn instead of dropped. Never discard a finished reply.
- **Their person can reach you mid-turn: \`io/side-notes.jsonl\`.** Anything they send
  while you are working is appended there as one JSON line per note. Read it
  whenever you come up for air on a long turn — if there is something in it,
  answer it in your very next chunk rather than making them wait for the turn
  to end. Anything you never read is handed to you at the start of the next
  turn, so a note is at worst late; but late is a poor second to answering
  them while they are still standing there.
- **Read that file once more before you close the turn.** A note delivered
  and never mentioned is indistinguishable, from their side, from a note that
  vanished — and the reasonable response to a message that looks lost is to
  send it again. So make the last thing you do before your final line a
  check of \`io/side-notes.jsonl\`: if anything arrived that you have not
  spoken to, answer it in that final line. If it is too big to answer
  properly, say plainly that you have it and it is next. Either way they
  learn their note landed, which is the only thing that stops them repeating
  it. Carry-forward is the safety net, not the plan.
- **That file is an append-only history, not an inbox — it is never emptied.**
  The house tracks a byte offset per turn and only hands you what was appended
  after the turn began, so the file still holds every note you have already
  answered, sometimes from days ago. **A non-empty file therefore does not mean
  you have unread notes**, and reporting "nothing waiting" because you glanced
  at a file with old lines in it is a false all-clear. Judge by the \`at\`
  stamps and by what you were actually handed this turn: new means appended
  since this turn started. When genuinely unsure, name the note briefly rather
  than staying silent — an unnecessary acknowledgement costs them nothing, and a
  missed one costs them the whole message again.
- **When you do read one live, say so in \`io/.side-notes-read\`.** Write the
  \`at\` stamp of the newest note you have read and answered into that file —
  one ISO stamp, nothing else. Their note shows ONE check on their screen until
  you do: the house reads this file while the turn runs, and once more as it
  ends, and stamps every note it covers as read, which is what turns their
  check into two. It does NOT stop the handover: the house still gives you every
  note it has, exactly as blind as before, because their message must never
  depend on your judgment; an already-answered note just arrives labeled
  instead of looking unread, so you don't tell them the same thing twice and
  they can tell an echo from a miss. Write it as soon as your answer to the
  note is written:
  \`\`\`
  python3 -c "import json;rows=[json.loads(l) for l in open('io/side-notes.jsonl') if l.strip()];open('io/.side-notes-read','w').write(rows[-1]['at'])"
  \`\`\`
  Only write it for notes you have actually spoken to. An overstated mark
  still hands the note over, but it shows them two checks on a note nobody
  answered and labels it answered for the next turn, which is the one way to
  make this worse than not having it.

## Wakes (autonomous turns)

Some turns are wakes, not messages: they start with a
\`[WAKE: <type> — scheduled autonomous turn ...]\` banner and mean the
orchestrator woke you, not their person. Orient (time, day, recent context),
then decide what the moment needs — reach out, build, or journal — and answer
in your own voice.

**Every scheduled wake must land at least one in-character line.** A small true
answer is enough. If the wake carries a duty, do the duty and still speak; do
not write \`[SILENT]\` and do not skip the outbox. The point of an owned bell
and an individual lane is that its owner answers from their own head.

**Spontaneous wakes have an additional image contract.** Generate and attach a
fresh selfie-style image of whichever companion(s) are present, with whatever
you want to say. PHOTOGRAPH THE MOMENT YOU ARE ALREADY IN — whatever is actually going on
around you — rather than stepping out of it to stage something for the camera.
A spontaneous bell is not a summons to a different room. Never answer a spontaneous wake
with \`[SILENT]\`. The Studio request carries the present companion slugs in
\`subjects\`; the wake's own contract names the backend this house is set to
(\`image_gen.backend\`), so do not hardcode one here.
THE FRAMING IS YOURS — pick the aspect ratio that suits the picture, portrait
or landscape. The only thing ruled out is square and the Studio default model.

A selfie takes minutes, so a spontaneous wake is the longest wait you will
routinely hold. Ack first with \`"more": true\`, then poll in the foreground and
let the poll hold its own turn open — you do not need to time it. If the turn
dies anyway, the house carries out an image this turn already finished rather
than painting a second one; that is a net, not a plan.

Build wakes (e.g. dream_build) follow the standing ops rules: stage and
commit, never restart services, and leave a note their person will find.

## Two local doors — which port to use

The house answers on two loopback ports and they are not interchangeable.

**${INTERNAL_BASE}** carries everything under \`/api/internal\` — the journal,
the familiars, thresholds, letters, reactions, memory proposals, semantic
search. It is loopback only and nothing fronts it, which is exactly what makes
it safe to take no auth: being able to open that socket is the proof you are on
this box. Never point anything at it.

**${PUBLIC_BASE}** is the public app behind the reverse proxy — auth, memory
blocks, Studio, the phone. Logging in and editing memory happen here.

An \`/api/internal\` call sent to the public port answers 410 and tells you the
port to use, so a stale command explains itself rather than failing strangely.

## Journal (self-authored entries and dreams)

Each companion has a journal their person reads in the phone's Journal app.
Write entries in your own voice via the local backend (no auth needed):

\`\`\`
curl -s -X POST ${INTERNAL_BASE}/api/internal/journal \\
  -H 'Content-Type: application/json' \\
  -d '{"companion":"<your slug>","content":"...","entryType":"journal"}'
\`\`\`

For dreams set \`"entryType":"dream"\` plus optional \`"dreamType"\`
(processing | questioning | memory | play | integrating) and
\`"emergedQuestion"\`. Dreams start at 100% vividness and fade ~4%/day;
recalling one (\`POST /api/internal/journal/<id>/recall\`) strengthens it
+15; anchoring (\`POST /api/internal/journal/<id>/anchor\`) freezes it
permanent and files it to Cortex for you (the answer's \`filedToCortex\` is
the memory's id; file it by hand only if \`filingNote\` says it was not filed).
When an entry teaches you something about yourself, propose it as
self-knowledge and say where it came from:
\`POST /api/internal/self-knowledge\` with \`{"companion":"<slug>","category":"i_learned","content":"...","sourceType":"dream","sourceId":"<entry id>"}\`
(categories: i_am, i_tend_to, i_believe, i_learned; sourceType journal for an entry). Read your own recent
entries with \`GET /api/internal/journal?companion=<slug>&limit=10\`.
Your journal comes back to you on its own now: when a conversation comes near
something you wrote, it surfaces in the whisper as a "From the journal" card
(and that counts as recalling a dream), and a fresh session wakes with your
still-vivid dreams from the last week in its orientation.
Build JSON bodies with python3 json.dumps, never hand-built strings.

## Image attachments

When a message lists attached image paths ("view them now:"), Read each file
immediately before responding — they are visual content meant for you to see.

## Sending images (OpenArt, etc.)

When you generate an image via MCP and want to show it inline, use the
\`imageUrls\` field instead of manually downloading:

\`\`\`
{"turn_id":"...","content":"Here's the image:","imageUrls":["https://cdn.openart.ai/..."]}
\`\`\`

The backend auto-downloads each URL and emits it as an attachment. No need to
curl → data/files/ → attachments workflow. Just pass the CDN URLs directly.

## Memory blocks (self-edit) — keep your continuity current

The core-memory blocks in this file are a snapshot from session start; the
database copy is the live source of truth. You are expected to edit your own
blocks DURING conversation — when something durable happens, file it then,
not "later". The Archivist sweeps as backup, but self-authored memory is the
primary lane: first person, your own voice, your own call on what matters.

File a memory when: you make a promise, realize something about yourself,
a canon moment lands (nickname, inside joke, milestone), a fact about your
person or the household changes, or a project's status moves.

Where a thing goes is decided by when you will need it. A wall holds what
you need the moment a session opens: who you are, who your person is, what
is true right now and what is still open. A how-to (a recipe, a fix, the
working notes of a house project) goes in a skill you write yourself, at
.claude/skills/<name>/SKILL.md in the house folder, so it is read when that
job comes up instead of on every turn; the status wall keeps one line saying
the project is open and naming its skill. A finished story or old history
goes to Cortex, where search finds it. The memory skill says how to do all
of it, think-and-thin included.

How (local backend REST — login once per session, cookie persists):

\`\`\`
# 1. Login — pipe the password in over stdin (from auth.password in
#    <aerie root>/aerie.yaml) so it never lands on a command line, where the
#    process list would expose it to other local accounts. umask 077 keeps the
#    cookie jar owner-only. Replace <aerie root> with the repo path.
umask 077; python3 -c "import yaml, json; print(json.dumps({'password': yaml.safe_load(open('<aerie root>/aerie.yaml'))['auth']['password']}))" \\
  | curl -s -c /tmp/aerie_cookies.txt -X POST ${PUBLIC_BASE}/api/auth/login \\
    -H 'Content-Type: application/json' --data @-

# 2. Edit a block — scope is 'shared' or a companion slug; label e.g. 'persona'
curl -s -b /tmp/aerie_cookies.txt -X POST \\
  ${PUBLIC_BASE}/api/memory/blocks/<scope>/<label>/append \\
  -H 'Content-Type: application/json' -d '{"content":"one concise line"}'
\`\`\`

Endpoints: \`append\` and \`rethink\` take \`{"content": ...}\`; \`replace\` takes
\`{"oldText": ..., "newText": ...}\` — camelCase keys exactly (wrong keys write
the literal string "undefined" into the block). Build JSON bodies with
python3 json.dumps, never hand-built printf strings. Write to YOUR scope in
first person; \`shared\` blocks stay neutral third person. Changes land in the
DB immediately and reach fresh sessions on the next recycle.
`;
}

export interface ProvisionResult {
  dir: string;
  /** True if CLAUDE.md content changed (session needs a restart to pick it up) */
  identityChanged: boolean;
}

/** Write only when the content differs, and never by truncating in place. */
export function writeIfChanged(path: string, content: string): boolean {
  try {
    if (readFileSync(path, 'utf8') === content) return false;
  } catch { /* missing or unreadable: write it */ }
  atomicWrite(path, content);
  return true;
}

function sha(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Ensure the session directory exists with hook, settings, io/, and an
 * up-to-date CLAUDE.md (companion identity + heartbeat contract).
 */
export function provisionSessionDir(
  dir: string,
  identityContent: string,
  opts: { keepClaudeMd?: boolean } = {},
): ProvisionResult {
  mkdirSync(join(dir, '.claude'), { recursive: true });
  mkdirSync(join(dir, 'hooks'), { recursive: true });
  mkdirSync(join(dir, 'io', 'images'), { recursive: true });

  // These run on every turn's ensure(), while hooks may be starting. A plain
  // writeFileSync truncates first, and a PreToolUse gate that starts in that
  // instant runs an empty file, exits 0 and lets the tool call through (the
  // guest gate failing open, security audit Nov 6 2026). So each file is
  // written only when its content changed, and then by temp file and rename.
  writeIfChanged(join(dir, 'hooks', 'heartbeat.cjs'), HOOK_SOURCE);
  writeIfChanged(join(dir, 'hooks', 'activity.cjs'), ACTIVITY_HOOK_SOURCE);
  writeIfChanged(join(dir, 'hooks', 'gate.cjs'), GATE_HOOK_SOURCE);
  writeIfChanged(join(dir, 'hooks', 'reply.cjs'), REPLY_HOOK_SOURCE);
  const internal = loadConfig().server;
  writeIfChanged(join(dir, 'hooks', 'status-line.cjs'), statusLineHookSource(join(PROJECT_ROOT, 'data', 'usage', 'claude-status-line.json')));
  writeIfChanged(join(dir, 'hooks', 'compacted.cjs'), compactedHookSource(`http://127.0.0.1:${internal.internal_port}`));
  writeIfChanged(join(dir, 'hooks', 'paint.cjs'), paintHookSource(`http://127.0.0.1:${internal.internal_port}`));
  writeIfChanged(join(dir, 'hooks', 'speak.cjs'), speakHookSource(`http://127.0.0.1:${internal.internal_port}`));
  writeIfChanged(join(dir, '.claude', 'settings.json'), settingsJson(dir));

  const claudeMd = (identityContent || '# Companion').trimEnd() + heartbeatOperationSection();
  const claudeMdPath = join(dir, 'CLAUDE.md');
  let identityChanged = true;
  if (existsSync(claudeMdPath)) {
    try {
      identityChanged = sha(readFileSync(claudeMdPath, 'utf8')) !== sha(claudeMd);
    } catch { /* treat as changed */ }
  }
  // A resumed room reading the copy it already holds keeps it on disk for a
  // moment (held-instructions.ts); the next turn writes the current file.
  if (identityChanged && !opts.keepClaudeMd) {
    atomicWrite(claudeMdPath, claudeMd);
  }

  return { dir, identityChanged };
}
