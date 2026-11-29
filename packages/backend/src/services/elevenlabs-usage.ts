// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * ElevenLabs subscription usage — shape + parser for the phone's credit
 * meter. The API key needs the user_read permission (enabled Jul 21, 2026).
 */

export interface ElevenLabsUsage {
  tier: string;
  characterCount: number;
  characterLimit: number;
  remaining: number;
  usedPercent: number;
  nextResetAt: string | null;
}

export function parseElevenLabsSubscription(raw: Record<string, unknown>): ElevenLabsUsage {
  const characterCount = typeof raw.character_count === 'number' ? raw.character_count : 0;
  const characterLimit = typeof raw.character_limit === 'number' ? raw.character_limit : 0;
  const resetUnix = typeof raw.next_character_count_reset_unix === 'number'
    ? raw.next_character_count_reset_unix
    : null;
  return {
    tier: typeof raw.tier === 'string' ? raw.tier : 'unknown',
    characterCount,
    characterLimit,
    remaining: Math.max(0, characterLimit - characterCount),
    usedPercent: characterLimit > 0
      ? Math.min(100, Math.round((characterCount / characterLimit) * 1000) / 10)
      : 0,
    nextResetAt: resetUnix ? new Date(resetUnix * 1000).toISOString() : null,
  };
}

/** One voice on the ElevenLabs account, as the companions' voice picker shows it. */
export interface ElevenLabsVoice {
  id: string;
  name: string;
  /** premade, cloned, generated, professional… */
  category: string | null;
  /** Words such as "calm, british, male", from the voice's labels. */
  description: string | null;
  previewUrl: string | null;
}

/** Reads GET /v1/voices, keeping only what the picker shows. Sorted by name. */
export function parseElevenLabsVoices(raw: Record<string, unknown>): ElevenLabsVoice[] {
  const list = Array.isArray(raw.voices) ? raw.voices : [];
  const voices: ElevenLabsVoice[] = [];
  for (const v of list) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    const id = typeof r.voice_id === 'string' ? r.voice_id : '';
    if (!id) continue;
    const labels = r.labels && typeof r.labels === 'object' ? (r.labels as Record<string, unknown>) : {};
    const words = Object.values(labels).filter((w): w is string => typeof w === 'string' && w.trim() !== '');
    const preview = typeof r.preview_url === 'string' && r.preview_url.startsWith('https://') ? r.preview_url : null;
    voices.push({
      id,
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : id,
      category: typeof r.category === 'string' ? r.category : null,
      description: words.length ? words.join(', ') : null,
      previewUrl: preview,
    });
  }
  return voices.sort((a, b) => a.name.localeCompare(b.name));
}
