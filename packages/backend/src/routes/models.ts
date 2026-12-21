// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { Router } from 'express';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { getAerieConfig } from '../config.js';
import { authMiddleware } from '../middleware/auth.js';
import { discoverCodexModels } from '../services/codex-model-discovery.js';
import { discoverClaudeModels } from '../services/claude-model-discovery.js';
import { filterByAccess, isOllamaCloud, needsCheck, readAccess, refreshAccess } from '../services/ollama-access.js';
import { heartbeatLaneModelState } from '../services/heartbeat/supervisor.js';
import { cliKnowsModels, ListingError, readModelListing } from '../services/claude-model-check.js';
import { getConfig, setConfig } from '../services/db/config.js';
import { loadProviderConfig } from '../services/router.js';
import { claudeCodeSignedIn, claudeRoad, readClaudeRoadChoice, writeClaudeRoadChoice } from '../services/claude-road.js';
import { installedVersion, latestVersion, readState, startInstall, updaterReady, UpdateRefused, VERSION_RE } from '../services/claude-code-update.js';
import {
  asModelInfo,
  CLAUDE_MODELS,
  CODEX_CLI_MODELS,
  CODEX_MODELS,
  EXTRA_MODEL_KEYS,
  extraModelsFor,
  type ModelInfo,
} from '../services/model-catalog.js';


/** Whether the codex program on this box has been signed in (its own
 *  `codex login`). Only the file's presence is checked; the house never reads
 *  or uses that sign-in itself. */
function isCodexLoggedIn(): boolean {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  return existsSync(join(home, 'auth.json'));
}

const router = Router();

export type { ModelInfo };

interface CodexModelCapability {
  default_reasoning_level?: string;
  supported_reasoning_levels?: Array<{ effort: string }>;
  service_tiers?: Array<{ id: string; name?: string }>;
  additional_speed_tiers?: string[];
}

/** Codex owns this cache and refreshes it from the account. Fail quiet if absent. */
function codexCapabilities(): Map<string, CodexModelCapability> {
  try {
    const parsed = JSON.parse(readFileSync(join(homedir(), '.codex', 'models_cache.json'), 'utf8'));
    return new Map((parsed.models || []).map((m: any) => [m.slug, m]));
  } catch {
    return new Map();
  }
}

function withCodexCapabilities(model: ModelInfo, caps: Map<string, CodexModelCapability>): ModelInfo {
  const cap = caps.get(model.id);
  if (!cap) return model;
  const speedTiers = new Set<string>(cap.additional_speed_tiers || []);
  if (cap.service_tiers?.some(t => t.id === 'priority')) speedTiers.add('fast');
  return {
    ...model,
    default_reasoning_level: cap.default_reasoning_level,
    reasoning_levels: cap.supported_reasoning_levels?.map(level => level.effort),
    speed_tiers: [...speedTiers],
  };
}

/**
 * GET /api/models — discovers available models from all configured providers.
 * Queries Ollama and OpenRouter live; returns static Claude list for SDK routing.
 */
async function buildModelList(): Promise<ModelInfo[]> {
  const config = getAerieConfig();
  // The keys, read the way the router reads them: the sealed store first,
  // then any copy an older build left in aerie.yaml. Reading only the file
  // went blind the day the Providers save moved the keys into the store, and
  // the Ollama account check went off with it, so the picker offered models
  // their plan can't run.
  const providers = (await loadProviderConfig()) as any;
  const models: ModelInfo[] = [];

  // --- Claude models on the CLI lane (warm interactive Claude Code session,
  // subscription-billed via the heartbeat runtime). The retired SDK lane
  // redirects to CLI anyway, so only list these once.
  // The shipped list, or what the house's own Anthropic key reads when one is
  // set (services/claude-model-discovery.ts); never a borrowed login.
  const claudeAccount = await discoverClaudeModels();
  const claudeList = claudeAccount.length > 0 ? claudeAccount : CLAUDE_MODELS;
  const claudeIds = new Set(claudeList.map(m => m.id));
  // One Claude list, each model once, on the road the house uses (services/claude-road.ts): Claude Code when it is
  // signed in, the house's Anthropic key when that is all there is, and the Providers switch when it has both.
  const claudeProvider = claudeRoad({ signedIn: claudeCodeSignedIn(), hasKey: !!providers.anthropic?.api_key, choice: readClaudeRoadChoice() }) === 'key' ? 'anthropic' : 'claude-cli';
  models.push(...claudeList.map(m => ({ ...m, provider: claudeProvider })));
  models.push(...extraModelsFor('claude').filter(m => !claudeIds.has(m.id)).map(m =>
    asModelInfo(m, { provider: claudeProvider, tier: claudeProvider === 'anthropic' ? 'paid' : 'included' })));

  // --- Ollama (local inference — free!) ---
  if (providers.ollama?.base_url) {
    try {
      const baseUrl = providers.ollama.base_url.replace(/\/+$/, '');
      const ollamaKey = providers.ollama.api_key || '';
      const headers: Record<string, string> = {};
      if (ollamaKey) headers['Authorization'] = `Bearer ${ollamaKey}`;

      let ollamaModels: string[] = [];

      // Try OpenAI-compatible endpoint first (newer Ollama versions)
      try {
        const res = await fetch(`${baseUrl}/v1/models`, { headers, signal: AbortSignal.timeout(5000) });
        if (res.ok) {
          const data = await res.json() as any;
          ollamaModels = (data.data || []).map((m: any) => m.id);
        }
      } catch {
        // Fallback to native Ollama API
        try {
          const res = await fetch(`${baseUrl}/api/tags`, { headers, signal: AbortSignal.timeout(5000) });
          if (res.ok) {
            const data = await res.json() as any;
            ollamaModels = (data.models || []).map((m: any) => m.name);
          }
        } catch { /* Ollama unreachable */ }
      }

      // Ollama Cloud lists its whole catalog to everybody; show only what this
      // account can run (services/ollama-access.ts), and ask again in the
      // background when the record is a day old or the catalog grew.
      if (isOllamaCloud(baseUrl) && ollamaKey && ollamaModels.length) {
        const access = readAccess();
        if (needsCheck(ollamaModels, access)) void refreshAccess(baseUrl, ollamaKey, ollamaModels);
        ollamaModels = filterByAccess(ollamaModels, access);
      }

      for (const id of ollamaModels) {
        models.push({
          id,
          name: id,
          provider: 'ollama',
          tier: 'local',
          supports_tools: true,
        });
      }
    } catch { /* Ollama discovery failed silently */ }
  }

  // --- OpenRouter (big model hub — free + paid tiers) ---
  if (providers.openrouter?.api_key) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/models', {
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json() as any;
        for (const m of (data.data || [])) {
          const isFree = m.id?.endsWith(':free') ||
            (Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0);

          const supportsTools = Array.isArray(m.supported_parameters)
            ? m.supported_parameters.includes('tools')
            : undefined;

          models.push({
            id: m.id,
            name: m.name || m.id,
            provider: 'openrouter',
            tier: isFree ? 'free' : 'paid',
            description: m.description || undefined,
            context_length: m.context_length || undefined,
            supports_tools: supportsTools,
          });
        }
      }
    } catch { /* OpenRouter unreachable */ }
  }

  // --- Groq key is for Voice Mode STT only, not model routing ---

  // --- xAI (Grok) ---
  if (providers.xai?.api_key) {
    try {
      const baseUrl = (providers.xai.base_url || 'https://api.x.ai').replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/v1/models`, {
        headers: { 'Authorization': `Bearer ${providers.xai.api_key}` },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = await res.json() as any;
        for (const m of (data.data || [])) {
          models.push({
            id: m.id,
            name: m.id,
            provider: 'xai',
            tier: 'included',
          });
        }
      }
    } catch { /* xAI unreachable */ }
  }

  // --- OpenAI direct ---
  if (providers.openai?.api_key) {
    try {
      const baseUrl = (providers.openai.base_url || 'https://api.openai.com').replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/v1/models`, {
        headers: { 'Authorization': `Bearer ${providers.openai.api_key}` },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = await res.json() as any;
        // Only include chat models (skip embeddings, tts, etc)
        const chatModels = (data.data || []).filter((m: any) =>
          m.id.startsWith('gpt-') || m.id.startsWith('o1') || m.id.startsWith('o3') || m.id.startsWith('chatgpt')
        );
        for (const m of chatModels) {
          models.push({
            id: m.id,
            name: m.id,
            provider: 'openai',
            tier: 'included',
            supports_tools: true,
          });
        }
      }
    } catch { /* OpenAI unreachable */ }
  }

  // --- Codex (the warm Codex lane: the codex program on its own sign-in) ---
  // The lists themselves live in services/model-catalog.ts, alongside the two
  // config keys that extend them. One Codex entry per model. The plain
  // 'codex' rows were the old stateless road, since removed; picking one already went down the warm lane,
  // so the picker showed every model twice for one road.
  const codexExtras = extraModelsFor('codex');

  const codexCliCaps = codexCapabilities();
  const cliDiscovered = discoverCodexModels('codex-cli');
  const cliList = cliDiscovered.length > 0 ? cliDiscovered : CODEX_CLI_MODELS;
  models.push(...cliList.map(model => withCodexCapabilities(model, codexCliCaps)));
  models.push(...codexExtras.map(m =>
    withCodexCapabilities(
      asModelInfo(m, { provider: 'codex-cli', tier: 'included' }),
      codexCliCaps,
    )));

  // --- HuggingFace Inference Router ---
  if (providers.huggingface?.api_key) {
    try {
      const baseUrl = (providers.huggingface.base_url || 'https://router.huggingface.co').replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/v1/models`, {
        headers: { 'Authorization': `Bearer ${providers.huggingface.api_key}` },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = await res.json() as any;
        for (const m of (data.data || [])) {
          models.push({
            id: m.id,
            name: m.id,
            provider: 'huggingface',
            tier: 'free',
            supports_tools: true,
          });
        }
      }
    } catch { /* HuggingFace unreachable */ }
  }

  return models;
}

/**
 * The list is built by asking every provider live (Ollama, OpenRouter and the rest), which took half a second or
 * more each time and made every model picker slow to open. So the last list answers straight away, and a fresh one is built behind it whenever the last is more than
 * half a minute old; a picker opened twice in a row shows the newer list the second time.
 */
let modelListCache: { models: ModelInfo[]; at: number } | null = null;
let modelListBuilding: Promise<ModelInfo[]> | null = null;
const MODEL_LIST_FRESH_MS = 30_000;

/** Drop the cached list so the next GET builds it fresh. Called when the
 *  picker's own extras change: the list is served stale-while-revalidate, so
 *  without this a model just added came back missing from the read that
 *  followed the add, and the phone, which reads the list once per page load,
 *  kept that answer: the picker said added and nothing showed. */
export function forgetModelList(): void {
  modelListCache = null;
}

function refreshModelList(): Promise<ModelInfo[]> {
  if (!modelListBuilding) {
    modelListBuilding = buildModelList()
      .then((models) => { modelListCache = { models, at: Date.now() }; return models; })
      .finally(() => { modelListBuilding = null; });
  }
  return modelListBuilding;
}

router.get('/models', authMiddleware, async (_req, res) => {
  try {
    if (modelListCache) {
      if (Date.now() - modelListCache.at > MODEL_LIST_FRESH_MS) void refreshModelList().catch(() => undefined);
      res.json(modelListCache.models);
      return;
    }
    res.json(await refreshModelList());
  } catch (error) {
    console.error('[models] list failed:', error);
    res.status(500).json({ error: 'Could not list the models' });
  }
});

/**
 * GET /api/models/status — quick check of which providers are connected
 */
router.get('/models/status', authMiddleware, async (_req, res) => {
  const config = getAerieConfig();
  // The keys, read the way the router reads them: the sealed store first,
  // then any copy an older build left in aerie.yaml. Reading only the file
  // went blind the day the Providers save moved the keys into the store, and
  // the Ollama account check went off with it, so the picker offered models
  // their plan can't run.
  const providers = (await loadProviderConfig()) as any;

  const status: Record<string, { configured: boolean; url?: string }> = {
    ollama: { configured: !!providers.ollama?.base_url, url: providers.ollama?.base_url },
    openrouter: { configured: !!providers.openrouter?.api_key },
    xai: { configured: !!providers.xai?.api_key },
    openai: { configured: !!providers.openai?.api_key },
    codex: { configured: isCodexLoggedIn() },
    huggingface: { configured: !!providers.huggingface?.api_key },
  };

  res.json(status);
});

/**
 * GET /api/models/claude-road — which roads Claude can take in this house and the one it takes now; PUT { road:
 * 'auto' | 'cli' | 'key' } is the Providers switch for a house that has both.
 */
router.get('/models/claude-road', authMiddleware, async (_req, res) => {
  const providers = (await loadProviderConfig()) as any;
  const signedIn = claudeCodeSignedIn();
  const hasKey = !!providers.anthropic?.api_key;
  const choice = readClaudeRoadChoice();
  res.json({ signedIn, hasKey, choice, road: claudeRoad({ signedIn, hasKey, choice }) });
});
router.put('/models/claude-road', authMiddleware, async (req, res) => {
  const choice = writeClaudeRoadChoice((req.body ?? {}).road);
  const providers = (await loadProviderConfig()) as any;
  const signedIn = claudeCodeSignedIn();
  const hasKey = !!providers.anthropic?.api_key;
  res.json({ signedIn, hasKey, choice, road: claudeRoad({ signedIn, hasKey, choice }) });
});

/**
 * GET /api/models/claude-check — the Claude models Anthropic's models page
 * lists, each marked with whether the picker already has it and whether the
 * installed Claude Code carries it (services/claude-model-check.ts). Reads the
 * page fresh every time it is asked; nothing is added here.
 */
router.get('/models/claude-check', authMiddleware, async (_req, res) => {
  try {
    const listed = await readModelListing(undefined, { fresh: true });
    const inPicker = new Set([...(await discoverClaudeModels()).map(m => m.id), ...CLAUDE_MODELS.map(m => m.id), ...extraModelsFor('claude').map(m => m.id)]);
    const cli = await cliKnowsModels(listed.map(m => m.id));
    res.json({
      models: listed.map(m => ({
        id: m.id,
        label: m.label,
        inPicker: inPicker.has(m.id),
        // null: the program could not be found, so nothing is claimed either way.
        cliKnows: cli ? cli.get(m.id) === true : null,
      })),
    });
  } catch (err) {
    const message = err instanceof ListingError ? err.message : `Checking for new models failed: ${err instanceof Error ? err.message : String(err)}`;
    res.status(502).json({ error: message });
  }
});

/**
 * POST /api/models/claude-add { id } — put one model from the page into the
 * picker (models.extra_claude). Checked against the page again, so only an id
 * Anthropic states can be added, and refused while the installed Claude Code
 * does not carry it, because a lane on it would die on launch.
 */
router.post('/models/claude-add', authMiddleware, async (req, res) => {
  const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
  if (!id) {
    res.status(400).json({ error: 'Which model? Send its id.' });
    return;
  }
  try {
    const listed = await readModelListing();
    const model = listed.find(m => m.id === id);
    if (!model) {
      res.status(400).json({ error: `Anthropic's models page doesn't list ${id}, so it can't be added from here.` });
      return;
    }
    const cli = await cliKnowsModels([id]);
    if (cli && cli.get(id) !== true) {
      res.status(409).json({ error: `The Claude Code on this box doesn't know ${model.label} yet. Update Claude Code first, then add it.` });
      return;
    }
    const inPicker = new Set([...(await discoverClaudeModels()).map(m => m.id), ...CLAUDE_MODELS.map(m => m.id), ...extraModelsFor('claude').map(m => m.id)]);
    if (inPicker.has(id)) {
      res.json({ ok: true, already: true });
      return;
    }
    const existing = (getConfig(EXTRA_MODEL_KEYS.claude) || '').trim();
    const line = [id, model.label, model.contextLength ?? ''].join(' | ').replace(/ \| $/, '');
    setConfig(EXTRA_MODEL_KEYS.claude, existing ? `${existing}\n${line}` : line);
    forgetModelList();
    res.json({ ok: true, added: { id, label: model.label } });
  } catch (err) {
    const message = err instanceof ListingError ? err.message : `Adding the model failed: ${err instanceof Error ? err.message : String(err)}`;
    res.status(502).json({ error: message });
  }
});

/**
 * GET /api/claude-code — which Claude Code is on the box, the newest release,
 * whether their one-time setup is done, and the last install's outcome
 * (services/claude-code-update.ts).
 */
router.get('/claude-code', authMiddleware, async (_req, res) => {
  const last = readState();
  res.json({
    installed: installedVersion(),
    latest: await latestVersion(),
    ready: updaterReady(),
    last,
    // What Roll back returns to: the version an update moved away from.
    previous: last && last.state === 'done' && last.action === 'update' ? last.from : null,
  });
});

/**
 * POST /api/claude-code/install { version, action } — update to the newest
 * release ('latest') or roll back to an exact version. Runs on after this
 * answers; GET /api/claude-code reports how it went.
 */
router.post('/claude-code/install', authMiddleware, async (req, res) => {
  const action = req.body?.action === 'rollback' ? 'rollback' : 'update';
  let version = typeof req.body?.version === 'string' ? req.body.version.trim() : '';
  if (version === 'latest') version = (await latestVersion()) || '';
  if (!VERSION_RE.test(version)) {
    res.status(400).json({ error: 'A version number, or latest.' });
    return;
  }
  try {
    res.json({ ok: true, state: startInstall(version, action) });
  } catch (err) {
    res.status(err instanceof UpdateRefused ? 409 : 500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
