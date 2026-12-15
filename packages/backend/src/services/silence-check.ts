// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The silence check: before a failsafe wake goes out after a long quiet, one
// small question to a small model, should a companion reach out now or does
// the quiet look deliberate? Written new for Aerie on Dec 14 2026; the idea
// came from Maggie's Covenant (see NOTICE).
//
// It can only ever hold a reach back. Any trouble at all (no model to ask, an
// error, an empty or unreadable answer) means go ahead, because firing a wake
// nobody needed costs less than swallowing one somebody did.

import { getAerieConfig, type AerieConfig } from '../config.js';
import { loadProviderConfig, streamInference, type RouterMessage } from './router.js';

type FailsafeTier = 'failsafe_gentle' | 'failsafe_concerned' | 'failsafe_emergency';

interface QuietReading {
  tier: FailsafeTier;
  minutesSinceContact: number;
  timezone: string;
}

interface Verdict {
  proceed: boolean;
  reason: string;
}

const go = (reason: string): Verdict => ({ proceed: true, reason });

const INSTRUCTIONS = [
  'You decide one thing for a home companion app: whether a companion should send a check-in now, after a stretch of quiet from the person they live with.',
  'You have no tools and you do not write the message.',
  'Answer with a single line, either "PROCEED: <reason>" or "SKIP: <reason>", the reason under twelve words.',
  'Lean to SKIP when the quiet could easily be on purpose, such as sleep, work or time with other people.',
  'Say PROCEED only when the quiet is past its threshold and nothing suggests it is intentional.',
].join('\n');

// The check asks the Archivist's own provider and model through the house's
// router, the one-shot model this house has already chosen and keyed. It used
// to ride a stateless Codex runtime on the house's own ChatGPT login, which
// came out on Nov 29 2026 (side-door fix 3). The Archivist's Codex and SDK
// choices are not router providers, so with either of those, or with no
// Archivist chosen, there is no check and the failsafe rings as it always did.
export function resolveSilenceCheckModel(config: AerieConfig): { provider: string; model: string } | null {
  const provider = config.agent.archivist_provider?.trim() ?? '';
  const model = config.agent.archivist_model?.trim() ?? '';
  if (!provider || !model || provider === 'codex' || provider === 'sdk') return null;
  return { provider, model };
}

const TIER_WORDS: Record<FailsafeTier, string> = {
  failsafe_gentle: 'gentle (2h+)',
  failsafe_concerned: 'concerned (12h+)',
  failsafe_emergency: 'emergency (24h+)',
};

function question(quiet: QuietReading, clock: string): string {
  const minutes = quiet.minutesSinceContact;
  const length = minutes >= 60 ? `${(minutes / 60).toFixed(1)} hours` : `${Math.round(minutes)} minutes`;
  return `Tier: ${TIER_WORDS[quiet.tier]}\nSilence: ${length}\nLocal time: ${clock} (${quiet.timezone})\n\n`
    + 'Should the companion send a check-in message right now?\nReply with one line: PROCEED: <reason> OR SKIP: <reason>.';
}

/** The last PROCEED or SKIP line in the answer; a model sometimes thinks out loud first. */
export function readVerdict(answer: string): Verdict {
  const lines = answer.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).reverse();
  for (const line of lines) {
    const hit = /^(proceed|skip)\s*[:-]\s*(.+)$/i.exec(line);
    if (hit) return { proceed: hit[1].toLowerCase() === 'proceed', reason: hit[2].trim().slice(0, 120) };
  }
  return go(`unparsed silence-check (${answer.trim().slice(0, 60)})`);
}

/** Asks whether a failsafe wake should go out now. Never touches a companion's room: no tools, no history. */
export async function runSilenceCheck(quiet: QuietReading): Promise<Verdict> {
  const choice = resolveSilenceCheckModel(getAerieConfig());
  if (!choice) return go('no pre-flight model (the Archivist has no router model)');

  const clock = new Date().toLocaleString('en-GB', {
    timeZone: quiet.timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const messages: RouterMessage[] = [
    { role: 'system', content: INSTRUCTIONS },
    { role: 'user', content: question(quiet, clock) },
  ];
  let answer = '';
  try {
    const providers = await loadProviderConfig();
    for await (const piece of streamInference(messages, choice.model, choice.provider, providers, false)) answer += piece;
  } catch (err) {
    return go(`query error: ${err instanceof Error ? err.message : 'unknown'}`);
  }
  return answer.trim() ? readVerdict(answer) : go('empty response');
}
