// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Cancelling a Studio picture: a refused picture sat out
// a ten-minute wait while every job behind it waited too. A running job is
// cancelled here against a painter that never finishes, through the real queue.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const scratch = mkdtempSync(join(tmpdir(), 'image-gen-cancel-'));
process.env.NODE_ENV = 'test';
process.env.AERIE_STUDIO_JOBS_FILE = join(scratch, 'studio-image-jobs.json');

const { initDb } = await import('./db/init.js');
const { setConfig } = await import('./db/config.js');
const { startGenerateJob, getJobStatus, cancelImageJob } = await import('./image-gen.js');

initDb(':memory:');
test.after(() => rmSync(scratch, { recursive: true, force: true }));

// A painter that hangs, and says when it started. It is Node, so the same one
// runs everywhere: on Windows behind a codex.cmd shim, the way npm installs
// Codex there, which is the launch (through cmd.exe) and the kill (the whole
// tree) this test exists to prove.
const pidFile = join(scratch, 'painter.pid');
const painter = join(scratch, 'painter.mjs');
writeFileSync(painter, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetTimeout(() => {}, 120000);\n`);
const fakeCodex = join(scratch, process.platform === 'win32' ? 'codex.cmd' : 'codex');
writeFileSync(fakeCodex, process.platform === 'win32'
  ? `@echo off\r\n"${process.execPath}" "${painter}" %*\r\n`
  : `#!/bin/sh\nexec "${process.execPath}" "${painter}" "$@"\n`);
chmodSync(fakeCodex, 0o755);

async function until(fn: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); }
  assert.fail(`never: ${label}`);
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('a running picture can be cancelled, its painter is killed, and the queue moves on', async () => {
  setConfig('image_gen.enabled', 'true');
  setConfig('image_gen.backend', 'codex');
  setConfig('image_gen.fallback_chain', '');
  setConfig('image_gen.codex_bin', fakeCodex);
  setConfig('image_gen.codex_home', scratch);
  const failures: string[] = [];
  const first = startGenerateJob({ prompt: 'A pumpkin on a porch.', backend: 'codex' }, undefined, (e) => { failures.push(e); });
  const second = startGenerateJob({ prompt: 'Another pumpkin.', backend: 'codex' });
  await until(() => getJobStatus(first)?.status === 'running' && existsSync(pidFile), 'first job running');
  const pid = Number(readFileSync(pidFile, 'utf8').trim());
  rmSync(pidFile);

  const out = cancelImageJob(first);
  assert.equal(out.ok, true);
  assert.equal(getJobStatus(first)!.status, 'cancelled');
  await until(() => !alive(pid), 'the painter was killed');
  await until(() => getJobStatus(second)?.status === 'running', 'the next job started');
  assert.deepEqual(failures, ['Cancelled.'], 'a caller keeping its own record hears it');

  // A pending job is skipped when its turn comes; cancel the running one too.
  const third = startGenerateJob({ prompt: 'A third.', backend: 'codex' });
  assert.equal(cancelImageJob(third).ok, true);
  assert.equal(cancelImageJob(second).ok, true);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(getJobStatus(third)!.status, 'cancelled', 'never started');
  // The kill is asynchronous (taskkill on Windows can take a moment), so wait
  // for it rather than reading once after a fixed pause.
  await until(() => !(existsSync(pidFile) && alive(Number(readFileSync(pidFile, 'utf8')))), 'no painter left running');
  assert.equal(cancelImageJob(first).ok, false, 'a finished job cannot be cancelled twice');
});
