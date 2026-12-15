// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { isSecretConfigKey } from './secrets.js';
/**
 * What GET /api/settings may hand the phone.
 *
 * The config table also holds every stored secret under a `secret:` key (bot
 * tokens, provider keys, the push service account), and the settings route
 * used to return the whole table, so any logged-in page could read every one
 * of them in plain text (found by an outside audit). The phone never read
 * them from here: it asks /api/secrets, which reveals only an allowlist. So
 * they are simply left out.
 */

export function settingsForClient(config: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (isSecretConfigKey(key)) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Settings that name a program the house will later run. Whoever can write one
 * chooses what runs on the machine, so they are set in aerie.yaml or by hand on
 * the box, never through the settings door (third outside audit, Nov 17 2026).
 * A new setting of this kind ends in _bin or _path and runs something; add it
 * here by name if it doesn't.
 */
const PROGRAM_SETTING_KEYS = new Set(['image_gen.codex_bin', 'videos.ytdlp_path',
  // Not programs, but folders the house trusts: which folders a lane may
  // publish files from, and where the Codex and OpenArt sign-ins are read.
  // Set by hand on the box, the same as the programs (the fourth kit sweep,
  // Dec 9 2026, wrote both through the door).
  'files.share_roots', 'image_gen.codex_home']);

/** Keys the generic settings door (PUT /api/settings) must never write. */
export function isGuardedSettingKey(key: string): boolean {
  const k = key.trim().toLowerCase();
  return k.startsWith('secret:') || k.startsWith('security.') || k.startsWith('auth.') || k === 'app_settings'
    || PROGRAM_SETTING_KEYS.has(k) || k.endsWith('_bin');
}

