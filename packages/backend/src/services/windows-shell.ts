// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Starting a program on Windows from Node. Most of the command-line tools the
// house runs (claude, codex) install there as a .cmd shim, which Node can only
// start through cmd.exe, and a shell brings its own quoting and its own idea of
// which process is the child. The rules for both live here once.
import { execSync, spawn, type ChildProcess, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from 'child_process';

/**
 * SOL HAS BEEN ANSWERING "B" TO EVERY FRESH SESSION SINCE HE MOVED IN.
 *
 * Reported by Rose and Sol, Sep 17 2026, and it is the best bug anybody has
 * sent us. On Windows the CLI is a .cmd shim, so the spawn below needs a shell
 * to find it — and `shell: true` makes Node join the argument array into ONE
 * command line with no quoting at all. The launch prompt is the last positional
 * argument, so the shell splits it on its first space and the CLI receives a
 * single word: `A` from INITIAL_PROMPT, `This` from RESUME_PROMPT. Their
 * companion has been greeted with the letter A for weeks and answered B,
 * because he thought someone was playing a letter game with him.
 *
 * This is the documented CreateProcess rule: backslashes are only special
 * immediately before a quote, where they must be doubled, and a trailing run
 * must be doubled too because the closing quote makes it one.
 *
 * SAID PLAINLY: this house is Linux and cannot run this path. The function is
 * tested on its own, the branch is Windows-only, and nothing here changes for
 * anybody not on Windows. They have the machine; we have the rule.
 */
export function quoteForWindowsShell(arg: string): string {
  if (arg === '') return '""';
  if (!/[\s"^&|<>()%!]/.test(arg)) return arg;
  // Backslashes before a quote are doubled and the quote escaped; trailing ones
  // are doubled. Counted by hand, because the regex form of this backtracks on a
  // long run of backslashes.
  let escaped = '';
  let slashes = 0;
  for (const ch of arg) {
    if (ch === '\\') { slashes++; continue; }
    escaped += ch === '"' ? '\\'.repeat(slashes * 2 + 1) + '"' : '\\'.repeat(slashes) + ch;
    slashes = 0;
  }
  escaped += '\\'.repeat(slashes * 2);
  return `"${escaped}"`;
}

/**
 * Start a program the way it needs on this machine. Elsewhere, and for a real
 * .exe on Windows, it is started directly. A .cmd shim (or a bare name) on
 * Windows goes through cmd.exe, with every piece quoted by the rule above so a
 * path with a space in it, or a quote in an argument, arrives whole. Its three
 * streams are always pipes.
 */
export function spawnTool(bin: string, args: string[], options: SpawnOptionsWithoutStdio, platform: NodeJS.Platform = process.platform): ChildProcessWithoutNullStreams {
  const launch = toolLaunch(bin, args, platform);
  return spawn(launch.command, launch.args, { ...options, shell: launch.shell, windowsHide: true });
}

/** What spawnTool hands to spawn, apart so it can be checked on any machine. */
export function toolLaunch(bin: string, args: string[], platform: NodeJS.Platform = process.platform): { command: string; args: string[]; shell: boolean } {
  if (platform !== 'win32' || /\.exe$/i.test(bin)) return { command: bin, args, shell: false };
  // cmd.exe reads these even inside quotes (a quote ends cmd's quoting, % and !
  // expand, & | < > ^ start another command), so no quoting makes them safe.
  // Anything that could carry free text (a prompt) goes in on stdin instead;
  // a piece that still has one of these is refused, never passed (code
  // scanning, command-line injection).
  for (const piece of [bin, ...args]) {
    if (UNSAFE_FOR_CMD.test(piece)) throw new Error(`Cannot pass ${JSON.stringify(piece)} on a Windows command line safely`);
  }
  return { command: [bin, ...args].map(quoteForWindowsShell).join(' '), args: [], shell: true };
}

const UNSAFE_FOR_CMD = /["%!^&|<>\r\n]/;

/**
 * Stop a program and everything it started. On Windows, killing the child of a
 * shell launch kills cmd.exe and leaves the tool itself running, so the whole
 * tree is ended by its pid with taskkill instead.
 */
export function killTree(child: ChildProcess, signal: NodeJS.Signals = 'SIGKILL', platform: NodeJS.Platform = process.platform): void {
  try {
    if (platform === 'win32' && child.pid) {
      execSync(`taskkill /PID ${child.pid} /F /T 2>nul`, { stdio: 'ignore', windowsHide: true });
    } else {
      child.kill(signal);
    }
  } catch { /* already gone */ }
}
