// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { getAerieConfig, type AerieConfig } from '../config.js';
import { loadProviderConfig, streamInference, type RouterMessage } from './router.js';

interface SilenceCheckContext {
  tier: 'failsafe_gentle' | 'failsafe_concerned' | 'failsafe_emergency';
  minutesSinceContact: number;
  timezone: string;
}

interface SilenceCheckResult {
  proceed: boolean;
  reason: string;
}

const SLIM_SYSTEM = `You are a pre-flight silence-check for a household AI companion system. \
Your only job: decide whether the companion should reach out to the user RIGHT NOW given how long they have been silent. \
You do not have access to tools. You do not write the message. You only return a decision.

Reply with exactly one line in this format:
PROCEED: <one short reason>
SKIP: <one short reason>

Bias toward SKIP when the silence might be deliberate (sleep window, work focus, social time). \
Bias toward PROCEED only when the silence has crossed the threshold AND there is no obvious reason it would be intentional. \
Keep the reason under 12 words.`;

// The pre-flight rides the Archivist's own provider and model through the
// house's router: the one-shot model the house has already chosen and keyed.
// It used to ride a stateless Codex runtime on the house's own ChatGPT login,
// which came out on Nov 29 2026 (side-door fix 3). The Archivist's Codex and
// SDK choices are not router providers, so with either of those, or with no
// Archivist chosen, there is no pre-flight and the failsafe rings as it would
// have before the check existed.
export function resolveSilenceCheckModel(config: AerieConfig): { provider: string; model: string } | null {
  const provider = (config.agent.archivist_provider || '').trim();
  const model = (config.agent.archivist_model || '').trim();
  if (!provider || !model || provider === 'codex' || provider === 'sdk') return null;
  return { provider, model };
}

function tierLabel(tier: SilenceCheckContext['tier']): string {
  return tier === 'failsafe_emergency' ? 'emergency (24h+)'
       : tier === 'failsafe_concerned' ? 'concerned (12h+)'
       : 'gentle (2h+)';
}

function buildPrompt(ctx: SilenceCheckContext, localTime: string): string {
  const hours = ctx.minutesSinceContact >= 60
    ? `${(ctx.minutesSinceContact / 60).toFixed(1)} hours`
    : `${Math.round(ctx.minutesSinceContact)} minutes`;
  return [
    `Tier: ${tierLabel(ctx.tier)}`,
    `Silence: ${hours}`,
    `Local time: ${localTime} (${ctx.timezone})`,
    '',
    'Should the companion send a check-in message right now?',
    'Reply with one line: PROCEED: <reason> OR SKIP: <reason>.',
  ].join('\n');
}

function parseResult(text: string): SilenceCheckResult {
  const cleaned = text.trim();
  // Find the last line that starts with PROCEED: or SKIP: (model may add explanation before).
  const lines = cleaned.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(/^(PROCEED|SKIP)\s*[:\-]\s*(.+)$/i);
    if (m) {
      return {
        proceed: m[1].toUpperCase() === 'PROCEED',
        reason: m[2].trim().slice(0, 120),
      };
    }
  }
  // Couldn't parse — default to proceed (don't suppress on parse failure)
  return { proceed: true, reason: `unparsed silence-check (${cleaned.slice(0, 60)})` };
}

/**
 * Slim pre-flight before a failsafe wake, on the Archivist's model with no
 * tools, history or MCP servers, so it can never alter a companion's room.
 *
 * On any error or parse failure, or with no model to ask, returns PROCEED so
 * the caller falls back to the original behavior: better to fire a wake we
 * did not need than to suppress one we did.
 */
export async function runSilenceCheck(ctx: SilenceCheckContext): Promise<SilenceCheckResult> {
  const config = getAerieConfig();
  const choice = resolveSilenceCheckModel(config);
  if (!choice) return { proceed: true, reason: 'no pre-flight model (the Archivist has no router model)' };

  const localTime = new Date().toLocaleString('en-GB', {
    timeZone: ctx.timezone,
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const messages: RouterMessage[] = [
    { role: 'system', content: SLIM_SYSTEM },
    { role: 'user', content: buildPrompt(ctx, localTime) },
  ];
  let collected = '';
  try {
    const providers = await loadProviderConfig();
    for await (const chunk of streamInference(messages, choice.model, choice.provider, providers, false)) {
      collected += chunk;
    }
  } catch (err) {
    return { proceed: true, reason: `query error: ${(err as Error)?.message || 'unknown'}` };
  }
  if (!collected.trim()) return { proceed: true, reason: 'empty response' };
  return parseResult(collected);
}
