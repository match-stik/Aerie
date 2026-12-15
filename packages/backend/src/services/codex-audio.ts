// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { readFileSync } from 'node:fs';
import { codexModelCachePath } from './codex-model-discovery.js';
import { getFile } from './files.js';

// Only the phone's upload metadata is an attachment. Never scan text, history,
// replies, imported documents or a transcript for paths to send to a provider.
export function recordingIds(metadata: unknown): string[] {
  const ids = (metadata as { audioFileIds?: unknown } | null)?.audioFileIds;
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.slice(0, 8).filter((id): id is string =>
    typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))];
}

function modelCache(): unknown {
  try {
    return JSON.parse(readFileSync(codexModelCachePath(), 'utf8'));
  } catch {
    return null; // No evidence of audio support: keep the ordinary transcript.
  }
}

export function codexAudioInputs(model: string, ids: readonly string[], lookup = getFile, cache = modelCache()) {
  const rows = (cache as { models?: unknown } | null)?.models;
  const modes = Array.isArray(rows) && rows.find(row => row?.slug === model)?.input_modalities;
  if (!Array.isArray(modes) || !modes.includes('audio')) return [];
  return ids.flatMap(id => {
    const file = lookup(id);
    return file?.mimeType.startsWith('audio/') ? [{ type: 'localAudio' as const, path: file.path }] : [];
  });
}
