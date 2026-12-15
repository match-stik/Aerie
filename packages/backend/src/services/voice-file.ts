// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A whole recording from the phone, written out in one go. The mic in the message box listens for pauses and
// ends the turn on one, which cuts a ramble off; a file has no pauses to listen for, so nothing ends it early.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** ffmpeg arguments that turn any phone recording into small mono speech audio a transcriber takes: 16 kHz,
 *  32 kbps mp3, so even a long ramble stays well under the hosted transcribers' 25 MB door. */
export function speechMp3Args(input: string): string[] {
  // Only the file itself and the pipe: a playlist passed off as audio could
  // otherwise make ffmpeg open other local files or fetch addresses (the fourth
  // kit sweep, Dec 9 2026).
  return ['-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', '-f', 'mp3', 'pipe:1'];
}

/** The recording at `path` as speech mp3 bytes. Falls back to the file as it is when ffmpeg cannot read it. */
export async function speechAudioFrom(path: string, mimeType: string): Promise<{ audio: Buffer; mimeType: string }> {
  try {
    const { stdout } = await run('ffmpeg', speechMp3Args(path), { encoding: 'buffer', maxBuffer: 200 * 1024 * 1024, timeout: 180_000 });
    if (stdout.length > 0) return { audio: stdout as Buffer, mimeType: 'audio/mpeg' };
  } catch (err) {
    console.warn('[voice-file] ffmpeg could not convert the recording, sending it as it is:', err instanceof Error ? err.message : err);
  }
  return { audio: await readFile(path), mimeType };
}

/** Whisper reads the house's spelling hint ('Aerie. Names may include ...') back into quiet stretches of a long
 *  recording, sometimes with the punctuation dropped, and can close on a stock video sign-off. Both go; the
 *  words stay as they are. */
export function cleanFileTranscript(text: string): string {
  // A name is a capitalised word that is not one of the ordinary words a sentence starts with, so the
  // run stops where the speech picks back up even when Whisper dropped the full stop.
  const STARTERS = 'And|I|The|But|So|Yeah|Oh|Okay|Ok|Well|With|That|This|It|You|We|She|He|They|My|Me|Like|Just|Now|Then|Anyway|Because|If|When|What|Um|Uh|Also|Or|Not|No|Yes|Names';
  const NAME = String.raw`(?!(?:${STARTERS})\b)[A-Z][A-Za-z'’-]*`;
  const hint = new RegExp(String.raw`(?:Aerie\.\s*)?Names may include\s+${NAME}(?:,?\s+(?:and\s+)?${NAME})*\.?\s*`, 'g');
  let out = text.replace(hint, '');
  out = out.replace(/\s*(?:thank you|thanks) (?:so much )?for watching[.!]*\s*$/i, '');
  // It also says it in the quiet stretches between verses; only a whole sentence of nothing else goes, so the person's own words around it stay.
  out = out.replace(/(^|[.!?]\s+|\n\s*)(?:thank you|thanks) (?:so much )?for watching[.!]*(?=\s|$)/gi, '$1');
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}
