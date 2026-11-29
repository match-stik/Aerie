// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * The Claude models in the picker: the shipped list, plus whatever the house's
 * own Anthropic key can see when one is set.
 *
 * This used to read Claude Code's login out of ~/.claude/.credentials.json and
 * call /v1/models with it. Anthropic's terms bar an app from using a
 * subscription login on anybody's behalf, the CLI's own included, so that door
 * is closed: the only credential read here is the API key they set on the
 * Providers tab. No key, no call, and the caller shows CLAUDE_MODELS. A key
 * that reads once is kept in the config store, so a failed read later (or a
 * restart) still shows the last good list. Nothing is fetched on a schedule.
 */
import { getConfig, setConfig } from './db/config.js';
import { CLAUDE_MODELS, type ModelInfo } from './model-catalog.js';
import { loadProviderConfig } from './router.js';

// The last list the house key read. A new name, so nothing read with the old
// borrowed login is ever shown again.
const CACHE_KEY = 'models.claude_key_cache';
const FRESH_MS = 60 * 60 * 1000;
let memo: { at: number; models: ModelInfo[] } | null = null;

interface AnthropicModelRow {
  id?: unknown;
  display_name?: unknown;
  max_input_tokens?: unknown;
}

/** Anthropic's /v1/models reply turned into picker rows, newest first as Anthropic sends them. */
export function claudeModelsFromApi(parsed: unknown): ModelInfo[] {
  const rows = (parsed as { data?: unknown })?.data;
  if (!Array.isArray(rows)) return [];
  const known = new Map(CLAUDE_MODELS.map((m) => [m.id, m]));
  const out: ModelInfo[] = [];
  for (const row of rows as AnthropicModelRow[]) {
    if (typeof row?.id !== 'string' || !row.id.startsWith('claude-')) continue;
    const id = row.id;
    const name = typeof row.display_name === 'string' && row.display_name.trim() ? row.display_name.trim() : known.get(id)?.name ?? id;
    const window = typeof row.max_input_tokens === 'number' && row.max_input_tokens > 0
      ? row.max_input_tokens
      : known.get(id)?.context_length ?? 200000;
    out.push({ id, name, provider: 'anthropic', tier: 'included', context_length: window, supports_tools: true });
  }
  return out;
}

function lastGood(): ModelInfo[] {
  try {
    const cached = JSON.parse(getConfig(CACHE_KEY) || '[]');
    return Array.isArray(cached) ? (cached as ModelInfo[]) : [];
  } catch {
    return [];
  }
}

async function houseKey(): Promise<string> {
  try {
    return (await loadProviderConfig()).anthropic?.api_key?.trim() || '';
  } catch {
    return '';
  }
}

/**
 * The house key's Claude models, or [] when there is no key or it has never
 * read. Reads at most once an hour; a failed read hands back the last good list.
 */
export async function discoverClaudeModels(
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
  apiKey?: string,
): Promise<ModelInfo[]> {
  const key = apiKey ?? await houseKey();
  // No key: the shipped list only, and no call goes out.
  if (!key) return [];
  if (memo && now - memo.at < FRESH_MS) return memo.models;
  const fallback = lastGood();
  try {
    const res = await fetchImpl('https://api.anthropic.com/v1/models?limit=100', {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return fallback;
    const models = claudeModelsFromApi(await res.json());
    if (models.length === 0) return fallback;
    memo = { at: now, models };
    setConfig(CACHE_KEY, JSON.stringify(models));
    return models;
  } catch {
    return fallback;
  }
}

/** For tests: forget the hour's memo. */
export function resetClaudeModelMemo(): void {
  memo = null;
}
