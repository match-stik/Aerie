// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Portions derive from Thornvale-resonant (Sidney) — the Codex image generation workflow — see NOTICE.
import { killTree, spawnTool } from '../windows-shell.js';
import { promises as fs } from 'fs';
import { existsSync } from 'fs';
import { join, extname } from 'path';
import { homedir } from 'os';
import { codexHold, codexHoldMessage, holdCodex, holdFromText, CODEX_DEFAULT_HOLD_MS } from '../codex-breaker.js';
import { GALLERY_DIR, IMAGE_EXTS, codexBin, codexHome, getImageGenSettings } from './settings.js';
import { currentCodexModel } from '../codex-retired-models.js';
import { DEFAULT_CODEX_IMAGE_MODEL, GenerateInput, GenerateResult, ImageGenError, newGalleryName, referencePreamble, resolveLabelledRefs, resolveSize, subjectBuildNotes, oneOffKindNotes } from './common.js';
import { onRunningJobCancel } from './cancel.js';
import { openSync, readSync, closeSync } from 'fs';

/** Pull the agent's own closing words out of a `codex exec` stdout tail.
 *  Codex prints `[timestamp] codex` before each thing it says and
 *  `[timestamp] tokens used:` at the end; everything else is progress noise.
 *  Used only on the failure path, to give a refusal an actual reason. */
function lastCodexMessage(stdout: string): string {
  const lines = stdout.split(/\r?\n/);
  const spoken: string[] = [];
  let inMessage = false;
  for (const raw of lines) {
    const line = raw.replace(/^\[[^\]]+\]\s*/, '');
    if (/^codex$/i.test(line.trim())) { inMessage = true; spoken.length = 0; continue; }
    if (/^(thinking|exec|tokens used|turn diff)\b/i.test(line.trim())) { inMessage = false; continue; }
    if (inMessage && line.trim()) spoken.push(line.trim());
  }
  const text = (spoken.length ? spoken : lines.map((l) => l.trim()).filter(Boolean).slice(-6)).join(' ');
  return text.replace(/\s+/g, ' ').trim().slice(-500);
}

/** True when the file starts with PNG, JPEG, GIF or WEBP magic bytes. */
export function looksLikeImageFile(path: string): boolean {
  try {
    const fd = openSync(path, 'r');
    const head = Buffer.alloc(12);
    try { readSync(fd, head, 0, 12, 0); } finally { closeSync(fd); }
    return (head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG')
      || (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
      || head.toString('latin1', 0, 4) === 'GIF8'
      || (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP');
  } catch {
    return false;
  }
}

/** Pictures already handed to a job, so two jobs running together never both take the newest one. */
const claimedCodexImages = new Set<string>();

async function findNewestCodexImage(since: number): Promise<string | null> {
  const root = join(codexHome(), 'generated_images');
  if (!existsSync(root)) return null;
  let best: { path: string; t: number } | null = null;
  const sessions = await fs.readdir(root).catch(() => [] as string[]);
  for (const sess of sessions) {
    const dir = join(root, sess);
    let files: string[];
    try {
      const st = await fs.stat(dir);
      if (!st.isDirectory()) continue;
      files = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const f of files) {
      if (!IMAGE_EXTS.has(extname(f).toLowerCase())) continue;
      const p = join(dir, f);
      try {
        const st = await fs.stat(p);
        if (!claimedCodexImages.has(p) && st.mtimeMs >= since - 1000 && (!best || st.mtimeMs > best.t)) {
          best = { path: p, t: st.mtimeMs };
        }
      } catch { /* skip */ }
    }
  }
  if (best) {
    claimedCodexImages.add(best.path);
    if (claimedCodexImages.size > 500) claimedCodexImages.delete(claimedCodexImages.values().next().value as string);
  }
  return best?.path ?? null;
}

export async function generateViaCodex(input: GenerateInput): Promise<GenerateResult> {
  // While Codex has asked the house to wait, a picture does not go either; the
  // refusal hands it down their person fallback chain like any other (codex-breaker.ts).
  const hold = codexHold();
  if (hold) throw new ImageGenError(codexHoldMessage(hold));
  const start = Date.now();
  const { guidance: sizeDesc } = resolveSize(input);
  const sizeGuidance = sizeDesc ? `Make it ${sizeDesc}.` : '';
  const quality = getImageGenSettings().quality;
  const qualityLine = quality !== 'auto' ? `Render at ${quality} quality and detail.` : '';
  const labelled = await resolveLabelledRefs(input);
  const refs = labelled.map((r) => r.path);

  // Each attachment is named in the order it is sent (referencePreamble).
  // Without this the renderer gets N unnamed faces and a prompt full of
  // names, and pairs them by guess.
  const preamble = referencePreamble(labelled.map((r) => r.label), input.subjects, [subjectBuildNotes(input.subjects), oneOffKindNotes(input.extraRefs, input.extraKinds)].filter(Boolean).join('\n'));

  const instruction =
    `Generate ONE image with your built-in image_gen tool.${sizeGuidance ? ' ' + sizeGuidance : ''}${qualityLine ? ' ' + qualityLine : ''}\n` +
    `${preamble}\n` +
    `Use ONLY the built-in image_gen tool. Do NOT use any CLI, API, or OPENAI_API_KEY path.\n\n` +
    `--- PROMPT ---\n${input.prompt}\n--- END PROMPT ---\n\n` +
    `After it is saved, output as the final line exactly: RESULT_PATH=<absolute path>`;

  // Use the requested model, or the house default (see DEFAULT_CODEX_IMAGE_MODEL).
  // This used to fall back to gpt-5.4, which left ChatGPT-signed Codex on
  // Aug 31 2026, so a request naming no model failed here and was handed down
  // the fallback chain with nobody told.
  const codexModel = currentCodexModel(input.codexModel || DEFAULT_CODEX_IMAGE_MODEL);

  const args = [
    'exec',
    '--skip-git-repo-check',
    // -m rather than -c model="...": no quote in it, so it can go on a
    // Windows command line too (windows-shell.ts).
    '-m', codexModel,
    ...refs.flatMap((r) => ['-i', r]),
    '-',
  ];

  const bin = codexBin();
  const env = {
    ...process.env,
    HOME: process.env.HOME || homedir(),
  };

  const produced = await new Promise<string>((resolve, reject) => {
    // spawnTool goes through cmd.exe for the codex.cmd shim on Windows, and
    // killTree ends the whole tree there, not just the shell in front of it.
    const child = spawnTool(bin, args, { env });
    const unregisterCancel = onRunningJobCancel(() => killTree(child, 'SIGKILL'));
    let stderr = '';
    let stdout = '';
    let settled = false;
    let lastSize = -1;
    let stableHits = 0;
    let foundPath: string | null = null;
    let stdoutPath: string | null = null;

    const noteStdout = (chunk: string) => {
      // Always drain stdout. Codex can emit enough progress text to backpressure
      // an unconsumed pipe, which makes Studio feel much slower than interactive
      // Codex runs. Keep only a small tail for RESULT_PATH parsing.
      stdout = (stdout + chunk).slice(-20_000);
      const match = stdout.match(/RESULT_PATH=(\/[^\r\n]+)/);
      // Only a path that is really a picture: a prompt that talked Codex into
      // printing some other file's path would otherwise copy it into the
      // gallery (security audit, Nov 6 2026).
      if (match?.[1] && looksLikeImageFile(match[1].trim())) stdoutPath = match[1].trim();
    };

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(killer);
      unregisterCancel();
      clearInterval(poll);
      fn();
    };

    const killer = setTimeout(() => {
      killTree(child, 'SIGKILL');
      settle(() => reject(new ImageGenError('Image generation timed out (10 min).')));
    }, 600_000);

    const checkForImage = () => {
      void (async () => {
        try {
          const p = foundPath ?? stdoutPath ?? (await findNewestCodexImage(start));
          if (!p) return;
          foundPath = p;
          const sz = (await fs.stat(p)).size;
          if (sz > 0 && sz === lastSize) {
            if (++stableHits >= 2) {
              killTree(child, 'SIGTERM');
              settle(() => resolve(p));
            }
          } else {
            lastSize = sz;
            stableHits = 0;
          }
        } catch { /* keep polling */ }
      })();
    };

    const poll = setInterval(checkForImage, 500);

    child.stdin.write(instruction);
    child.stdin.end();
    child.stdout.on('data', (d) => { noteStdout(String(d)); });
    child.stderr.on('data', (d) => { stderr += String(d); });
    checkForImage();
    child.on('error', (err) => {
      settle(() => reject(new ImageGenError(`Could not run codex CLI (${bin}): ${err.message}`)));
    });
    child.on('close', async (code) => {
      const p = stdoutPath ?? (await findNewestCodexImage(start).catch(() => null));
      if (p) settle(() => resolve(p));
      else {
        // When Codex declines a prompt it usually exits 0 and says why on
        // stdout — stderr is empty. Reporting stderr alone leaves their person
        // with a blank reason, so fall back to the tail of what it actually
        // said before giving up.
        const said = stderr.trim() || lastCodexMessage(stdout);
        if (said && /usage.?limit|rate.?limit|\b429\b/i.test(said)) {
          holdCodex(holdFromText(said) ?? Date.now() + CODEX_DEFAULT_HOLD_MS, said);
        }
        settle(() => reject(new ImageGenError(
          said
            ? `Codex finished without an image. It said: ${said}`
            : `codex exec exited ${code} with no image and gave no reason.`,
        )));
      }
    });
  });

  const filename = await newGalleryName();
  const dest = join(GALLERY_DIR, filename);
  await fs.copyFile(produced, dest);

  return {
    filename,
    path: dest,
    backend: 'codex',
    model: codexModel,
    durationMs: Date.now() - start,
    costUsd: 0,
  };
}
