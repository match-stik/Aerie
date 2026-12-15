// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
export type AgentRouting = 'sdk' | 'api' | 'auto' | 'cli' | 'codex-cli';

/** Claude Code model ids accepted by the Anthropic SDK/CLI lanes. */
export function isClaudeModelId(model: string): boolean {
  const lower = model.trim().toLowerCase();
  return lower.startsWith('claude-') || lower.startsWith('anthropic/');
}

/** Codex model ids exposed by Aerie's ChatGPT/Codex lanes. */
export function isCodexModelId(model: string): boolean {
  const lower = model.trim().toLowerCase();
  if (lower.startsWith('codex/') || lower === 'gpt-5' || lower.startsWith('gpt-5.')) return true;
  // gpt-6 and on (gpt-6-sol, gpt-6.1-terra): every one so far is a Codex model.
  // gpt-5-mini and the like stay with the API router, as they always have.
  const m = /^gpt-(\d+)(?:\.\d+)?(?:-[a-z0-9.-]+)?$/.exec(lower);
  return !!m && Number(m[1]) >= 6;
}

export interface ResolvedAgentRoute {
  routing: AgentRouting;
  corrected: boolean;
  reason?: string;
}

/**
 * Provider label for one turn after its route has been resolved.
 *
 * `agent.provider` is a house-wide API-router preference, not a reliable label
 * for either warm lane: the interactive model can be Codex while autonomous
 * wakes remain Claude (or the reverse). Warm routes name their own provider;
 * explicit API routing keeps the configured provider because the same model id
 * may deliberately be served by OpenRouter, Anthropic, or another backend.
 */
export function effectiveAgentProvider(
  model: string,
  routing: AgentRouting,
  configuredProvider?: string,
): string | undefined {
  if (routing === 'codex-cli') return 'codex';
  if (routing === 'cli' || routing === 'sdk') return 'anthropic';
  if (routing === 'auto') {
    if (isClaudeModelId(model)) return 'anthropic';
    if (isCodexModelId(model)) return 'codex';
  }
  // Anthropic serves only Claude models. A house set to Anthropic asked for
  // somebody else's model (a thread on an Ollama model)
  // lets the router read the provider off the model instead of sending an
  // Ollama model to Anthropic.
  if (configuredProvider === 'anthropic' && !isClaudeModelId(model)) return undefined;
  return configuredProvider;
}

/**
 * The road for a thread's own model. A thread picked onto
 * a model that is neither Claude nor Codex (an Ollama Cloud model, say) cannot
 * ride Claude Code: it went there anyway, Claude Code refused the name, and
 * the shared room fell over with it. Such a model goes to the router, which
 * works out its provider. Only for a THREAD's model, and never written back
 * into the house's setting: one thread's pick must not move everybody's road.
 */
export function threadModelRoute(model: string, requested: AgentRouting): AgentRouting {
  if ((requested === 'cli' || requested === 'sdk') && !isClaudeModelId(model) && !isCodexModelId(model)) return 'api';
  return requested;
}

/**
 * Keep a model away from an incompatible warm lane before either session is
 * opened. The selected model is authoritative: Claude models belong to the
 * Claude CLI/SDK family and Codex models belong to the Codex family.
 *
 * Explicit `api` remains untouched because it intentionally supports a wider
 * provider set. A known Codex model on `auto`, however, belongs on Aerie's
 * warm Codex CLI lane: the stateless provider runtime does not carry the
 * companion-session contracts used by interactive turns.
 */
export function resolveCompatibleAgentRoute(
  model: string,
  requested: AgentRouting,
): ResolvedAgentRoute {
  if (isClaudeModelId(model)) {
    if (requested === 'codex-cli') {
      return {
        routing: 'cli',
        corrected: true,
        reason: `Claude model ${model} cannot run in the Codex CLI lane`,
      };
    }
    return { routing: requested, corrected: false };
  }

  if (isCodexModelId(model)) {
    if (requested === 'cli' || requested === 'sdk' || requested === 'auto') {
      return {
        routing: 'codex-cli',
        corrected: true,
        reason: requested === 'auto'
          ? `Codex model ${model} uses the warm Codex CLI lane for companion turns`
          : `Codex model ${model} cannot run in the Claude ${requested === 'cli' ? 'CLI' : 'SDK'} lane`,
      };
    }
    return { routing: requested, corrected: false };
  }

  // Leave provider models and future aliases alone. We only correct model
  // families whose incompatibility is certain.
  return { routing: requested, corrected: false };
}
