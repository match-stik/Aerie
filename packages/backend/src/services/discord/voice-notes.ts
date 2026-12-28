// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Voice messages on Discord reach the companions written out (one six-minute voice message once
// arrived as an empty message and had to be pulled through the bot by hand). A Discord voice
// message is a message with no words and one audio attachment (voice-message.ogg, flag 8192); any other
// audio file sent in the room is written out the same way. The words ride in with the message, labeled,
// so the stored row and the prompt both carry them.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { speechAudioFrom, cleanFileTranscript } from '../voice-file.js';
import { getVoiceService } from '../ws/handlers/voice-handlers.js';
import { transcribeWithAstra } from '../audio-perception.js';
import { saveFile } from '../files.js';
import { getConfigBool } from '../db.js';

/** Discord's flag for a message recorded with its voice-message button. */
export const VOICE_MESSAGE_FLAG = 1 << 13;
/** The largest recording we fetch to write out; past this the line says it was too long. */
export const MAX_VOICE_BYTES = 50 * 1024 * 1024;

export interface AudioAttachment { url: string; contentType?: string | null; name?: string | null; size?: number }
export interface VoiceMessageLike { attachments: { values(): Iterable<AudioAttachment> } }

export function isAudio(att: AudioAttachment): boolean {
  const type = (att.contentType ?? '').toLowerCase();
  if (type.startsWith('audio/')) return true;
  return /\.(ogg|oga|opus|m4a|mp3|wav|aac|flac|amr|3gp)$/i.test(att.name ?? '');
}

/** One labeled line per recording in the batch, in order; a recording that could not be written out still
 *  gets a line, so it never reaches them as nothing. */
export async function voiceNoteLines(
  messages: VoiceMessageLike[],
  transcribe: (att: AudioAttachment) => Promise<string>,
): Promise<string[]> {
  const lines: string[] = [];
  for (const msg of messages) {
    for (const att of msg.attachments.values()) {
      if (!isAudio(att)) continue;
      if ((att.size ?? 0) > MAX_VOICE_BYTES) { lines.push('[A voice note came through, too long to write out here.]'); continue; }
      let text = '';
      try { text = (await transcribe(att)).trim(); } catch (err) {
        console.warn('[Discord] writing out a voice note failed:', err instanceof Error ? err.message : err);
      }
      lines.push(text ? `[Voice note, written out] ${text}` : '[A voice note came through, but it could not be written out.]');
    }
  }
  return lines;
}

/** The batch's words with its voice notes' words after them. */
export function withVoiceLines(combined: string, lines: string[]): string {
  return [combined, ...lines].filter((s) => s.trim()).join('\n');
}

/** Fetch a recording off Discord's CDN and write it out with the same ears as the chat's voice notes:
 *  Astra first when assisted listening is on (the recording is kept in the house for it, as a chat voice
 *  note's is), the house's transcribers when Astra is off or gives back no words. */
export async function transcribeDiscordAudio(att: AudioAttachment): Promise<string> {
  const res = await fetch(att.url);
  if (!res.ok) throw new Error(`the recording answered ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const name = (att.name ?? 'voice-message.ogg').replace(/[^\w.-]/g, '_');
  const mime = att.contentType || 'audio/ogg';
  if (getConfigBool('voice.assisted_listening', false)) {
    try {
      const kept = saveFile(bytes, name, mime.split(';')[0]);
      const heard = await transcribeWithAstra(kept.fileId);
      if (heard) return heard;
      console.warn('[Discord] Astra gave no words for a voice note; falling back to the transcribers');
    } catch (err) {
      console.warn('[Discord] Astra could not hear a voice note:', err instanceof Error ? err.message : err);
    }
  }
  const voice = getVoiceService();
  if (!voice) return '';
  const dir = await mkdtemp(join(tmpdir(), 'aerie-discord-voice-'));
  try {
    const path = join(dir, name);
    await writeFile(path, bytes);
    const { audio, mimeType } = await speechAudioFrom(path, mime);
    return cleanFileTranscript(await voice.transcribe(audio, mimeType));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
