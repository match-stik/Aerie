// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * The Archivist on a ChatGPT plan: one read of a conversation through the
 * real codex program, `codex exec`, signed in with the house's own `codex login`. The house never reads or holds
 * that sign-in; it starts the program the way a person would and keeps what it prints last. No image input, no
 * writing to the disk (read-only sandbox, a scratch folder of its own), one turn.
 */
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { killTree, spawnTool } from './windows-shell.js';
import { codexBin } from './image-gen/settings.js';

const TIMEOUT_MS = 300_000;

/** The arguments `codex exec` is started with, apart so a test can read them. */
export function archivistCodexArgs(model: string, outFile: string): string[] {
  return ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '-m', model, '-o', outFile, '-'];
}

export async function extractViaCodexExec(systemPrompt: string, prompt: string, model: string, timeoutMs = TIMEOUT_MS): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'aerie-archivist-'));
  const outFile = join(dir, 'last-message.txt');
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: process.env.HOME || homedir() };
    // The plan road, never a key: a stray key in the house's environment would bill it instead.
    delete env.OPENAI_API_KEY;
    const child = spawnTool(codexBin(), archivistCodexArgs(model, outFile), { env, cwd: dir });
    let stderr = '';
    child.stdout.on('data', () => { /* drained so a chatty run never blocks */ });
    child.stderr.on('data', (c: Buffer) => { stderr = (stderr + c.toString()).slice(-4000); });
    child.stdin.end(`${systemPrompt}\n\nAnswer with the JSON only. Do not run any commands.\n\n${prompt}`);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { killTree(child, 'SIGKILL'); reject(new Error('Codex took longer than five minutes reading the conversation')); }, timeoutMs);
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`codex exec ended with ${code}: ${stderr.trim().split('\n').slice(-2).join(' ').slice(0, 300)}`));
      });
    });
    const text = readFileSync(outFile, 'utf8');
    if (!text.trim()) throw new Error('Codex returned no text');
    return text;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
