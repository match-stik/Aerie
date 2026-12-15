// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Starting Codex on Windows: where it is found, and how it is launched. Both
// are worked out for Windows here on any machine; image-gen-cancel.test.ts
// starts and stops a real stand-in painter on whichever machine runs it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { win32 } from 'node:path';
import { toolLaunch } from './windows-shell.js';
import { defaultCodexBin } from './image-gen/settings.js';

test('elsewhere, and for a real .exe on Windows, a tool is started directly', () => {
  assert.deepEqual(toolLaunch('/home/a/.local/bin/codex', ['exec', '-'], 'linux'), { command: '/home/a/.local/bin/codex', args: ['exec', '-'], shell: false });
  assert.deepEqual(toolLaunch('C:\\Tools\\codex.exe', ['exec'], 'win32'), { command: 'C:\\Tools\\codex.exe', args: ['exec'], shell: false });
});

test('a .cmd shim on Windows goes through the shell with every piece quoted', () => {
  const launch = toolLaunch('C:\\Users\\Some One\\AppData\\Roaming\\npm\\codex.cmd', ['exec', '-m', 'gpt-5.5', '-i', 'C:\\refs\\a b.png', '-'], 'win32');
  assert.equal(launch.shell, true);
  assert.deepEqual(launch.args, []);
  assert.equal(launch.command, '"C:\\Users\\Some One\\AppData\\Roaming\\npm\\codex.cmd" exec -m gpt-5.5 -i "C:\\refs\\a b.png" -');
});

test('a piece cmd.exe would read as a command is refused on Windows, never passed', () => {
  for (const bad of ['C:\\work & calc', 'gpt"5', '%APPDATA%', 'a|b', 'a>b', 'line\nbreak', 'wow!']) {
    assert.throws(() => toolLaunch('C:\\npm\\codex.cmd', ['exec', '-C', bad], 'win32'), /Cannot pass/);
  }
  // Off Windows nothing goes through a shell, so nothing needs refusing.
  assert.equal(toolLaunch('/bin/codex', ['exec', '-C', 'a & b'], 'linux').shell, false);
});

test('Codex is looked for on the Path, then in the npm folder, on Windows', () => {
  const env = { Path: 'C:\\Windows;C:\\Tools', APPDATA: 'C:\\Users\\a\\AppData\\Roaming' };
  const has = (...found: string[]) => (p: string) => found.includes(p);
  assert.equal(defaultCodexBin('win32', env, has('C:\\Tools\\codex.exe', 'C:\\Users\\a\\AppData\\Roaming\\npm\\codex.cmd'), 'C:\\Users\\a'), 'C:\\Tools\\codex.exe');
  assert.equal(defaultCodexBin('win32', env, has('C:\\Users\\a\\AppData\\Roaming\\npm\\codex.cmd'), 'C:\\Users\\a'), 'C:\\Users\\a\\AppData\\Roaming\\npm\\codex.cmd');
  // Nothing installed names the npm shim, so the picker says not installed.
  assert.equal(defaultCodexBin('win32', env, () => false, 'C:\\Users\\a'), win32.join('C:\\Users\\a\\AppData\\Roaming', 'npm', 'codex.cmd'));
});

test('on Linux and macOS it is the standalone install in ~/.local/bin, as before', () => {
  assert.equal(defaultCodexBin('linux', {}, () => false, '/home/a'), '/home/a/.local/bin/codex');
});
