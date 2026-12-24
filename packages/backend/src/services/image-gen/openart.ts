// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { promises as fs } from 'fs';
import { join, extname, basename } from 'path';
import { GALLERY_DIR, IMAGE_EXTS, VIDEO_EXTS, codexHome, getImageGenSettings } from './settings.js';
import { GenerateInput, GenerateResult, ImageGenError, MAX_REFS_PER_SUBJECT, newGalleryName, referencePreamble, resolveLabelledRefs, resolveSize, subjectBuildNotes, oneOffKindNotes } from './common.js';

/** OpenArt model ids that produce video. kling-3-omni does both; the
 *  request's openartMedia decides which mode family it runs in. */
const OPENART_VIDEO_ONLY = new Set([
  'grok-imagine-1-5', 'gemini-omni-flash', 'wan2-7', 'pixverseV6',
  'byte-plus-seedance-2', 'byte-plus-seedance-2-fast', 'byte-plus-seedance-2-mini',
  'gemini-omni-1-1-flash', 'veo3-1', 'fal-h3-max', 'fal-h3-max-turbo', 'kling-v3',
  'byte-plus-seedance-2-5', 'byte-plus-seedance-2-5-draft', 'minimax-h3', 'wan3-0',
  'gemini-omni-1-2-flash', 'kling-4-omni', 'flux-3-video',
]);

/** Models whose only video mode is image2video (no element/text modes). */
const OPENART_I2V_ONLY = new Set(['grok-imagine-1-5']);
/** Models without element2video — fall back to image2video when refs exist. */
const OPENART_NO_ELEMENT = new Set(['pixverseV6', 'grok-imagine-1-5', 'fal-h3-max-turbo', 'kling-v3', 'flux-3-video']);

function openartMode(media: 'image' | 'video', model: string, hasRefs: boolean): string {
  if (media === 'image') return hasRefs ? 'image2image' : 'text2image';
  if (OPENART_I2V_ONLY.has(model)) return 'image2video';
  if (!hasRefs) return 'text2video';
  return OPENART_NO_ELEMENT.has(model) ? 'image2video' : 'element2video';
}

export function contentTypeFor(file: string): string {
  const ext = extname(file).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

interface OpenArtCredEntry {
  server_url: string;
  client_id: string;
  access_token: string;
  expires_at: number;
  refresh_token: string;
}

/** Load the OpenArt bearer token from codex's credential store, refreshing
 *  it in place when it is about to expire. */
async function openartAuth(): Promise<{ url: string; token: string }> {
  const credFile = join(codexHome(), '.credentials.json');
  let creds: Record<string, OpenArtCredEntry>;
  try {
    creds = JSON.parse(await fs.readFile(credFile, 'utf8'));
  } catch {
    throw new ImageGenError('OpenArt is not logged in — run `codex mcp login openart` first.');
  }
  const key = Object.keys(creds).find((k) => k.startsWith('openart|'));
  if (!key) throw new ImageGenError('OpenArt is not logged in — run `codex mcp login openart` first.');
  const entry = creds[key];
  if (Number(entry.expires_at) < Date.now() + 60_000) {
    const resp = await fetch('https://openart.ai/suite/api/auth/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: entry.refresh_token,
        client_id: entry.client_id,
      }).toString(),
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) {
      throw new ImageGenError(`OpenArt token refresh failed (${resp.status}) — re-run \`codex mcp login openart\`.`);
    }
    const t = await resp.json() as { access_token: string; refresh_token?: string; expires_in?: number };
    entry.access_token = t.access_token;
    if (t.refresh_token) entry.refresh_token = t.refresh_token;
    entry.expires_at = Date.now() + (t.expires_in ? t.expires_in * 1000 : 3600_000);
    // Re-read just before writing so a token Codex refreshed meanwhile is not
    // overwritten, then swap the file in whole (temp file and rename), owner-only.
    let latest: Record<string, OpenArtCredEntry> = creds;
    try { latest = JSON.parse(await fs.readFile(credFile, 'utf8')); } catch { /* keep what we read */ }
    latest[key] = entry;
    const tmp = `${credFile}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(latest, null, 2), { mode: 0o600 });
    await fs.rename(tmp, credFile);
  }
  return { url: entry.server_url || 'https://mcp.openart.ai/mcp', token: entry.access_token };
}

/** One MCP tools/call round-trip; returns the joined text content. */
export async function openartCall(name: string, args: Record<string, unknown>): Promise<string> {
  const { url, token } = await openartAuth();
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!resp.ok) throw new OpenArtHttpError(name, resp.status);
  let raw = await resp.text();
  for (const line of raw.split('\n')) {
    if (line.startsWith('data:')) { raw = line.slice(5); break; }
  }
  const parsed = JSON.parse(raw) as {
    error?: { message?: string };
    result?: { isError?: boolean; content?: Array<{ type: string; text?: string }> };
  };
  if (parsed.error) throw new ImageGenError(`OpenArt ${name}: ${parsed.error.message || 'MCP error'}`);
  const text = (parsed.result?.content ?? [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n');
  if (parsed.result?.isError) throw new ImageGenError(`OpenArt ${name}: ${text.slice(0, 300)}`);
  return text;
}

/** OpenArt answered, but with an HTTP error rather than a reply. */
export class OpenArtHttpError extends ImageGenError {
  constructor(name: string, readonly status: number) {
    super(`OpenArt MCP ${name}: HTTP ${status}.`);
  }
}

/** Worth asking again: the line dropped, timed out or garbled, or OpenArt was
 *  busy or briefly down. A plain no from OpenArt is not. */
function isPassing(err: unknown): boolean {
  if (err instanceof OpenArtHttpError) return err.status === 408 || err.status === 429 || err.status >= 500;
  return !(err instanceof ImageGenError);
}

export interface OpenArtResult { status?: string; error?: string; resources?: Array<{ url?: string }> }

/**
 * Wait for a run OpenArt has already taken, and been paid for. A dropped
 * connection while asking only means asking again: the picture is still being
 * made over there. It gives up at the deadline, or after ten passing faults in
 * a row, and then names the run so it can be found in their OpenArt history.
 */
export async function waitForOpenArtRun(
  historyId: string,
  opts: {
    label: string; timeoutMs: number; startedAt?: number;
    call?: typeof openartCall; pause?: (ms: number) => Promise<void>;
  },
): Promise<OpenArtResult> {
  const call = opts.call ?? openartCall;
  const pause = opts.pause ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms); }));
  const deadline = (opts.startedAt ?? Date.now()) + opts.timeoutMs;
  const kept = `OpenArt may still finish it; it is run ${historyId} in your OpenArt history.`;
  let faults = 0;
  while (Date.now() < deadline) {
    let reply: OpenArtResult | null = null;
    let why = 'an answer it could not read';
    try {
      reply = parseFirstJson(await call('openart_creation_wait', { historyId, timeoutSeconds: 90 })) as OpenArtResult | null;
    } catch (err) {
      if (!isPassing(err)) throw err;
      why = err instanceof Error ? err.message : String(err);
    }
    if (!reply) {
      if (++faults >= 10) throw new ImageGenError(`Lost touch with OpenArt while waiting for ${opts.label} (${why}). ${kept}`);
      await pause(Math.min(faults * 2_000, 15_000));
      continue;
    }
    faults = 0;
    if (reply.status === 'COMPLETED') return reply;
    if (reply.status === 'FAILED' || reply.status === 'CANCELLED') {
      throw new ImageGenError(`${opts.label} ${reply.status.toLowerCase()}: ${reply.error || 'no reason given'}`);
    }
  }
  throw new ImageGenError(`${opts.label} took longer than ${Math.round(opts.timeoutMs / 60_000)} min. ${kept}`);
}

/** Fetch a finished result, trying again when the line drops partway. */
export async function downloadOpenArtResult(
  url: string,
  opts: { timeoutMs: number; get?: typeof fetch; pause?: (ms: number) => Promise<void> },
): Promise<Buffer> {
  const get = opts.get ?? fetch;
  const pause = opts.pause ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms); }));
  for (let attempt = 1; ; attempt++) {
    let why: string;
    try {
      const resp = await get(url, { signal: AbortSignal.timeout(opts.timeoutMs) });
      if (resp.ok) return Buffer.from(await resp.arrayBuffer());
      why = String(resp.status);
      if (resp.status < 500 && resp.status !== 408 && resp.status !== 429) attempt = 4;
    } catch (err) {
      why = err instanceof Error ? err.message : String(err);
    }
    if (attempt >= 4) throw new ImageGenError(`OpenArt finished, but the result would not download (${why}). It is in your OpenArt history.`);
    await pause(attempt * 2_000);
  }
}

/** Their OpenArt account as the house's own login sees it: the plan and the
 *  credits left. The raw reply goes to
 *  parseOpenArtAccount in image-credits.ts. */
export async function openartAccountText(): Promise<string> {
  return openartCall('openart_account_get', {});
}

/** Tool replies mix a JSON payload with prose instructions; dig the JSON out. */
export function parseFirstJson(text: string): Record<string, unknown> | null {
  try { return JSON.parse(text); } catch { /* fall through to per-line */ }
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try { return JSON.parse(t); } catch { /* keep looking */ }
  }
  return null;
}

/** Flatten a model form's jsonSchema (allOf layers) into properties + required.
 *  Some forms route property schemas through $defs — resolve one $ref level. */
function collectFormProps(form: Record<string, unknown> | null, mode: string): {
  props: Record<string, Record<string, unknown>>;
  required: Set<string>;
} {
  const props: Record<string, Record<string, unknown>> = {};
  const required = new Set<string>();
  type SchemaNode = Record<string, unknown>;
  const schema = form?.jsonSchema as SchemaNode | undefined;
  const defs = schema?.$defs ?? {};
  const resolve = (value: SchemaNode): SchemaNode => {
    let node = value;
    const seen = new Set<string>();
    while (typeof node?.$ref === 'string' && node.$ref.startsWith('#/$defs/')) {
      const key = node.$ref.slice('#/$defs/'.length);
      if (seen.has(key)) break;
      seen.add(key);
      const next = defs[key];
      if (!next || typeof next !== 'object') break;
      node = next as SchemaNode;
    }
    return node;
  };

  // OpenArt's element-video forms are frequently discriminated unions rather
  // than flat objects. Pick the element + single-shot branch instead of
  // merging mutually exclusive branches (which produces an impossible form).
  const desiredCreationMode = mode === 'element2video' ? 'element' : 'text';
  const branchScore = (value: SchemaNode): number => {
    const node = resolve(value);
    const p = (node.properties ?? {}) as Record<string, SchemaNode>;
    let score = 0;
    const creation = p.creationMode ? resolve(p.creationMode).const : undefined;
    if (creation === desiredCreationMode) score += 100;
    else if (creation !== undefined) score -= 100;
    const multiShot = p.multiShot ? resolve(p.multiShot).const : undefined;
    if (multiShot === false) score += 10;
    else if (multiShot === true) score -= 10;
    return score;
  };
  const visit = (value: SchemaNode): void => {
    const node = resolve(value);
    const nodeProps = (node.properties ?? {}) as Record<string, SchemaNode>;
    for (const [name, prop] of Object.entries(nodeProps)) props[name] = resolve(prop);
    for (const name of (node.required ?? []) as string[]) required.add(name);
    for (const child of (node.allOf ?? []) as SchemaNode[]) visit(child);
    const variants = ((node.oneOf ?? node.anyOf) ?? []) as SchemaNode[];
    if (variants.length) {
      const selected = variants.reduce((best, candidate) =>
        branchScore(candidate) > branchScore(best) ? candidate : best,
      );
      visit(selected);
    }
  };
  if (schema) visit(schema);
  return { props, required };
}

// ─── What OpenArt offers, read off OpenArt itself ─────────────────────
//
// The picker used to be a list typed into the phone, with prices typed beside
// it; in time it was missing about twenty models OpenArt offers and some
// prices were four times too high. It is now read off openart_model_list, and
// each model's own settings off its form, so a model OpenArt adds turns up on
// its own and every price is OpenArt's.

const STANDARD_MODES = new Set(['text2image', 'image2image', 'text2video', 'image2video', 'element2video']);

export interface OpenArtCatalogEntry {
  /** Picker key: media and id, since one model can paint both. */
  key: string;
  id: string;
  media: 'image' | 'video';
  name: string;
  description: string;
  /** The cheapest of its modes at the default settings, in credits. */
  credits: number | null;
  modes: string[];
}

let catalogCache: { at: number; list: OpenArtCatalogEntry[] } | null = null;

/** Turn openart_model_list's answer into one entry per model and media. */
export function parseOpenArtCatalog(body: Record<string, unknown> | null): OpenArtCatalogEntry[] {
  const out: OpenArtCatalogEntry[] = [];
  const models = Array.isArray(body?.models) ? body!.models as Array<Record<string, unknown>> : [];
  for (const m of models) {
    if (typeof m.id !== 'string') continue;
    const modesByMedia = (m.modes ?? {}) as Record<string, Array<{ mode?: string; totalCredits?: number }>>;
    for (const media of ['image', 'video'] as const) {
      const modes = (modesByMedia[media] ?? []).filter((x) => typeof x.mode === 'string' && STANDARD_MODES.has(x.mode));
      if (!modes.length) continue;
      const prices = modes.map((x) => x.totalCredits).filter((n): n is number => typeof n === 'number');
      out.push({
        key: `${media}:${m.id}`,
        id: m.id,
        media,
        name: typeof m.displayName === 'string' ? m.displayName : m.id,
        description: typeof m.description === 'string' ? m.description : '',
        credits: prices.length ? Math.min(...prices) : null,
        modes: modes.map((x) => x.mode!),
      });
    }
  }
  return out;
}

/** OpenArt's live model list, cached ten minutes. */
export async function openartCatalog(): Promise<OpenArtCatalogEntry[]> {
  if (catalogCache && Date.now() - catalogCache.at < 10 * 60_000) return catalogCache.list;
  const list = parseOpenArtCatalog(parseFirstJson(await openartCall('openart_model_list', {})));
  if (!list.length) throw new ImageGenError('OpenArt answered with no models.');
  catalogCache = { at: Date.now(), list };
  return list;
}

/** The mode a request runs in, from the modes the model actually has. The
 *  typed sets above are the answer only when the catalog cannot be read. */
export function pickOpenArtMode(modes: string[] | null, media: 'image' | 'video', model: string, hasRefs: boolean): string {
  if (!modes?.length) return openartMode(media, model, hasRefs);
  const has = (m: string) => modes.includes(m);
  if (media === 'image') return hasRefs && has('image2image') ? 'image2image' : has('text2image') ? 'text2image' : 'image2image';
  if (hasRefs) return has('element2video') ? 'element2video' : has('image2video') ? 'image2video' : 'text2video';
  return has('text2video') ? 'text2video' : 'image2video';
}

async function catalogModes(model: string, media: 'image' | 'video'): Promise<string[] | null> {
  try {
    return (await openartCatalog()).find((e) => e.id === model && e.media === media)?.modes ?? null;
  } catch { return null; }
}

/** Form fields the house fills itself, so they are never shown as settings. */
const SETTING_SKIP = new Set([
  'prompt', 'visualReferences', 'startFrame', 'endFrame', 'imageCount', 'videoCount',
  'aspectRatio', 'customWidth', 'customHeight', 'lockAspectRatio', 'outputCompression',
  'outputFormat', 'seed', 'autoEnhancePrompt', 'negativePrompt', 'creationMode', 'multiShot',
  // A series paints several pictures and the house keeps one, so it stays off.
  'resultType', 'seriesAmount',
]);

const SETTING_LABELS: Record<string, string> = {
  resolution: 'Resolution', resolutionTier: 'Resolution', quality: 'Quality',
  duration: 'Length (seconds)', generateAudio: 'Sound', mode: 'Speed',
  model_id: 'Version', thinking_level: 'Thinking', prompt_extend: 'Expand my words',
  web_search: 'Web search', image_search: 'Image search',
};

export interface OpenArtSetting {
  name: string;
  label: string;
  kind: 'choice' | 'toggle' | 'number';
  options?: string[];
  min?: number;
  max?: number;
  default?: string | number | boolean;
}

/** The settings a form offers that are left to choose. */
export function formSettings(props: Record<string, Record<string, unknown>>, skip: Set<string> = SETTING_SKIP): OpenArtSetting[] {
  const out: OpenArtSetting[] = [];
  for (const [name, schema] of Object.entries(props)) {
    if (skip.has(name) || schema.const !== undefined) continue;
    const label = SETTING_LABELS[name] ?? name.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
    const dflt = schema.default as string | number | boolean | undefined;
    if (Array.isArray(schema.enum) && schema.enum.length > 1) {
      out.push({ name, label, kind: 'choice', options: schema.enum.map((o) => String(o)), ...(dflt !== undefined ? { default: dflt } : {}) });
    } else if (schema.type === 'boolean') {
      out.push({ name, label, kind: 'toggle', ...(dflt !== undefined ? { default: dflt } : {}) });
    } else if ((schema.type === 'integer' || schema.type === 'number') && typeof schema.minimum === 'number' && typeof schema.maximum === 'number' && schema.maximum - schema.minimum <= 60) {
      out.push({ name, label, kind: 'number', min: schema.minimum, max: schema.maximum, ...(dflt !== undefined ? { default: dflt } : {}) });
    }
  }
  return out;
}

/** Keep only what the form takes, in the type it takes it. Anything else is
 *  dropped rather than sent, so a stale pick can never fail a picture. */
export function cleanSettings(props: Record<string, Record<string, unknown>>, raw: unknown, skip: Set<string> = SETTING_SKIP): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== 'object') return out;
  const allowed = new Map(formSettings(props, skip).map((s) => [s.name, s]));
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    const setting = allowed.get(name);
    if (!setting) continue;
    if (setting.kind === 'choice') {
      const match = (props[name].enum as unknown[]).find((o) => String(o) === String(value));
      if (match !== undefined) out[name] = match;
    } else if (setting.kind === 'toggle') {
      if (typeof value === 'boolean') out[name] = value;
    } else {
      const n = Number(value);
      if (Number.isInteger(n) && n >= setting.min! && n <= setting.max!) out[name] = n;
    }
  }
  return out;
}

const formCache = new Map<string, { at: number; form: Record<string, unknown> | null }>();
async function openartForm(model: string, mode: string): Promise<Record<string, unknown> | null> {
  const key = `${model}|${mode}`;
  const hit = formCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.form;
  const form = parseFirstJson(await openartCall('openart_model_form_get', { model, mode }));
  formCache.set(key, { at: Date.now(), form });
  return form;
}

export interface OpenArtOptions {
  model: string;
  media: 'image' | 'video';
  mode: string;
  /** The shapes this model paints, in OpenArt's order. */
  aspectRatios: string[];
  settings: OpenArtSetting[];
  /** How many reference pictures one request can carry. */
  maxRefs: number | null;
}

/** What one model offers for the request being set up. */
export async function openartOptions(model: string, media: 'image' | 'video', hasRefs: boolean): Promise<OpenArtOptions> {
  const mode = pickOpenArtMode(await catalogModes(model, media), media, model, hasRefs);
  const { props } = collectFormProps(await openartForm(model, mode), mode);
  const ratios = Array.isArray(props.aspectRatio?.enum)
    ? (props.aspectRatio.enum as unknown[]).filter((r): r is string => typeof r === 'string' && /^\d+:\d+$/.test(r))
    : [];
  const refs = props.visualReferences as { maxItems?: number } | undefined;
  return { model, media, mode, aspectRatios: ratios, settings: formSettings(props), maxRefs: typeof refs?.maxItems === 'number' ? refs.maxItems : null };
}

/** OpenArt's price for one exact request, or null when it would not say. */
export async function openartQuote(model: string, mode: string, params: Record<string, unknown>): Promise<number | null> {
  try {
    const body = parseFirstJson(await openartCall('openart_model_cost', { model, mode, params }));
    const item = Array.isArray(body?.items) ? (body!.items as Array<{ totalCredits?: unknown }>)[0] : undefined;
    return typeof item?.totalCredits === 'number' ? item.totalCredits : null;
  } catch { return null; }
}

/** The price, and if OpenArt will not price it with references in (video
 *  element modes check reference metadata a quote cannot have), the price
 *  without them, said as such. */
export async function openartQuoteWithRefs(model: string, mode: string, params: Record<string, unknown>): Promise<{ credits: number | null; refsCounted: boolean }> {
  const full = await openartQuote(model, mode, params);
  if (full !== null || (!params.visualReferences && !params.startFrame)) return { credits: full, refsCounted: full !== null };
  const { visualReferences: _v, startFrame: _s, ...bare } = params;
  return { credits: await openartQuote(model, mode, bare), refsCounted: false };
}

/** How many reference pictures a form takes, or null when it sets no limit. */
export function referenceLimit(props: Record<string, Record<string, unknown>>): number | null {
  const max = (props.visualReferences as { maxItems?: unknown } | undefined)?.maxItems;
  return typeof max === 'number' && max > 0 ? max : null;
}

/** Keep at most `limit` references, one per person first, in the order they
 *  were picked, then each person's second while there is room. */
export function fitReferences<T extends { label: string | null }>(refs: T[], limit: number | null): T[] {
  if (limit === null || refs.length <= limit) return refs;
  const groups: T[][] = [];
  const byLabel = new Map<string, T[]>();
  for (const r of refs) {
    const key = r.label ?? `__${groups.length}`;
    let g = byLabel.get(key);
    if (!g) { g = []; byLabel.set(key, g); groups.push(g); }
    g.push(r);
  }
  const out: T[] = [];
  for (let round = 0; out.length < limit; round++) {
    let added = false;
    for (const g of groups) {
      if (out.length >= limit) break;
      if (g[round]) { out.push(g[round]); added = true; }
    }
    if (!added) break;
  }
  return out;
}

/** What a quote can say about one reference picture without uploading it. */
export interface QuoteRefDetail { format?: string; width?: number; height?: number; fileSizeBytes?: number }

/** Stand-in references for a quote made before anything is uploaded. The
 *  price depends on the pictures' size as well as their count,
 *  so each stand-in carries its picture's format, size and bytes when known. */
export function quoteReferences(count: number, details: Array<QuoteRefDetail | null> = []): Array<Record<string, unknown>> {
  return Array.from({ length: count }, (_, i) => {
    const ref: Record<string, unknown> = { type: 'image', id: `quote-${i}`, url: `https://openart.ai/quote-${i}.png`, label: `reference ${i + 1}` };
    const d = details[i];
    if (d && d.width && d.height) {
      ref.metadata = {
        media_type: 'image',
        ...(d.format ? { format: d.format } : {}),
        width: d.width, height: d.height,
        ...(d.fileSizeBytes ? { file_size_bytes: d.fileSizeBytes } : {}),
      };
    }
    return ref;
  });
}

/** The params a request sends, minus its references: words, shape, settings. */
function baseParams(props: Record<string, Record<string, unknown>>, prompt: string, apiSize: string, size: string | undefined, settings: unknown): Record<string, unknown> {
  const params: Record<string, unknown> = { prompt };
  if (props.imageCount) params.imageCount = 1;
  if (props.videoCount) params.videoCount = 1;
  if (props.aspectRatio) {
    const exact = typeof size === 'string' && Array.isArray(props.aspectRatio.enum) && props.aspectRatio.enum.includes(size) ? size : null;
    params.aspectRatio = exact ?? closestAspect(props.aspectRatio.enum, apiSize);
  }
  Object.assign(params, cleanSettings(props, settings));
  return params;
}

/** The price of a request set up but not painted, references counted. */
export async function openartQuoteFor(input: { model: string; media: 'image' | 'video'; size?: string; customWidth?: number; customHeight?: number; settings?: unknown; refCount: number; refDetails?: Array<QuoteRefDetail | null> }): Promise<{ credits: number | null; refsCounted: boolean; mode: string; params: Record<string, unknown> }> {
  const mode = pickOpenArtMode(await catalogModes(input.model, input.media), input.media, input.model, input.refCount > 0);
  const { props } = collectFormProps(await openartForm(input.model, mode), mode);
  const { apiSize } = resolveSize({ prompt: '', size: input.size, customWidth: input.customWidth, customHeight: input.customHeight });
  const params = baseParams(props, 'quote', apiSize, input.size, input.settings);
  const limit = referenceLimit(props);
  const refCount = limit === null ? input.refCount : Math.min(input.refCount, limit);
  if (refCount > 0) {
    if (props.visualReferences) params.visualReferences = quoteReferences(refCount, input.refDetails ?? []);
    if (props.startFrame) params.startFrame = quoteReferences(1, input.refDetails ?? [])[0];
  }
  return { ...(await openartQuoteWithRefs(input.model, mode, params)), mode, params };
}

/** Pick the enum aspect ratio closest to the requested pixel size. */
export function closestAspect(options: unknown, apiSize: string): string {
  const opts = Array.isArray(options) ? options.filter((o): o is string => typeof o === 'string') : [];
  if (!opts.length) return '1:1';
  const [w, h] = apiSize.split('x').map(Number);
  const target = w && h ? w / h : 1;
  let best = opts[0];
  let bestDiff = Infinity;
  for (const opt of opts) {
    const [ow, oh] = opt.split(':').map(Number);
    if (!ow || !oh) continue;
    const diff = Math.abs(ow / oh - target);
    if (diff < bestDiff) { bestDiff = diff; best = opt; }
  }
  return best;
}

export async function generateViaOpenArt(input: GenerateInput): Promise<GenerateResult> {
  const start = Date.now();
  const settings = getImageGenSettings();
  const model = input.openartModel || settings.openartModel;
  const media: 'image' | 'video' =
    input.openartMedia || (OPENART_VIDEO_ONLY.has(model) ? 'video' : 'image');
  // A video model needs one distinct element per selected subject, not two
  // alternate portraits of the same subject. Sending both drawer images made
  // Seedance treat one person as two visual elements (and sometimes reject
  // visualRef outright); it also let I2V models choose the weaker likeness as
  // their opening frame.
  const allLabelled = await resolveLabelledRefs(input, media === 'video' ? 1 : MAX_REFS_PER_SUBJECT);
  if (OPENART_I2V_ONLY.has(model) && allLabelled.length === 0) {
    throw new ImageGenError(`${model} is image-to-video only — select at least one reference subject.`);
  }
  const mode = pickOpenArtMode(await catalogModes(model, media), media, model, allLabelled.length > 0);
  const { apiSize } = resolveSize(input);
  const form = await openartForm(model, mode);
  const { props, required } = collectFormProps(form, mode);
  // A model takes only so many reference pictures (Grok 3, Ideogram 5), and
  // four people at two pictures each is eight, which OpenArt refuses outright
  //. One picture per
  // person goes first so every face gets in, the second of each only while
  // there is room.
  const labelled = fitReferences(allLabelled, referenceLimit(props));
  const refs = labelled.map((r) => r.path);

  // Upload each reference ourselves: sign, PUT the bytes, keep the handle.
  const visualReferences: Array<Record<string, unknown>> = [];
  for (const ref of refs) {
    const bytes = await fs.readFile(ref);
    const ct = contentTypeFor(ref);
    const sign = parseFirstJson(await openartCall('openart_upload_sign', {
      mediaType: 'image', size: bytes.length, contentType: ct, purpose: `create-${media}`,
    })) as { uploadId?: string; signURL?: string; accessURL?: string } | null;
    if (!sign?.signURL || !sign.uploadId) throw new ImageGenError('OpenArt upload_sign returned no signed URL.');
    const put = await fetch(sign.signURL, {
      method: 'PUT',
      headers: { 'Content-Type': ct },
      body: bytes,
      signal: AbortSignal.timeout(300_000),
    });
    if (!put.ok) throw new ImageGenError(`OpenArt reference upload failed (${put.status}).`);
    let visualReference: Record<string, unknown> = {
      type: 'image', id: sign.uploadId, url: sign.accessURL,
      label: basename(ref),
    };
    // Element-video adapters (notably Seedance and Kling) validate the source
    // dimensions and file size even though some published schemas do not mark
    // metadata required. Ask OpenArt to probe the completed upload and use its
    // canonical reference object. I2V startFrame is narrowed back to four
    // fields below because Grok explicitly forbids metadata there.
    if (media === 'video') {
      let probed: Record<string, unknown> | null = null;
      for (let attempt = 0; attempt < 5 && !probed; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 1_000));
        try {
          const metadata = parseFirstJson(await openartCall('openart_upload_metadata_get', {
            mediaType: 'image', mediaUrl: sign.accessURL,
            uploadId: sign.uploadId, label: basename(ref),
          }));
          const candidate = metadata?.visualReference;
          if (candidate && typeof candidate === 'object') probed = candidate as Record<string, unknown>;
        } catch { /* the freshly uploaded asset may still be processing */ }
      }
      if (!probed) throw new ImageGenError('OpenArt could not read the uploaded reference metadata.');
      visualReference = probed;
    }
    visualReferences.push(visualReference);
  }

  // The form, read above, says what this model/mode takes; fill it deterministically.
  const params = baseParams(props, openartPrompt(input.prompt, media, labelled.map((r) => r.label), input.subjects, [subjectBuildNotes(input.subjects), oneOffKindNotes(input.extraRefs, input.extraKinds)].filter(Boolean).join('\n')), apiSize, input.size, input.openartSettings);
  const chosen = cleanSettings(props, input.openartSettings);
  if (props.visualReferences) {
    if (visualReferences.length) params.visualReferences = visualReferences;
    else if (required.has('visualReferences')) params.visualReferences = [];
  }
  // image2video forms take a single startFrame object with a strict shape
  // ({type,id,url,label} only — additionalProperties:false rejects extras).
  if (props.startFrame && visualReferences.length) {
    const first = visualReferences[0];
    params.startFrame = { type: 'image', id: first.id, url: first.url, label: 'start frame' };
  }
  const formDefaults = (form?.defaults ?? {}) as Record<string, unknown>;
  for (const [name, schema] of Object.entries(props)) {
    if (name in params || !required.has(name)) continue;
    if ('default' in schema) params[name] = schema.default;
    else if (name in formDefaults) params[name] = formDefaults[name];
    else if ('const' in schema) params[name] = schema.const;
    else if (Array.isArray(schema.enum) && schema.enum.length) params[name] = schema.enum[0];
  }

  // The price of exactly this request, references included, asked before it
  // is sent; a quote OpenArt will not give leaves the picture unpriced
  // rather than stopping it.
  const { credits } = await openartQuoteWithRefs(model, mode, params);

  const timeoutMs = media === 'video' ? 900_000 : 480_000;
  const genText = await openartCall(
    media === 'video' ? 'openart_generate_video' : 'openart_generate_image',
    { model, mode, params },
  );
  const gen = parseFirstJson(genText) as { status?: string; historyId?: string; error?: string } | null;
  if (!gen?.historyId || gen.historyId === 'submit-failed' || gen.status === 'FAILED') {
    throw new ImageGenError(`OpenArt rejected the generation: ${gen?.error || genText.slice(0, 300)}`);
  }

  const done = await waitForOpenArtRun(gen.historyId, { label: 'OpenArt generation', timeoutMs, startedAt: start });
  const url = done.resources?.[0]?.url;
  if (!url) throw new ImageGenError('OpenArt finished but returned no resource URL.');

  const buf = await downloadOpenArtResult(url, { timeoutMs: 180_000 });

  const urlExt = extname(new URL(url).pathname).toLowerCase();
  const ext = (media === 'video')
    ? (VIDEO_EXTS.has(urlExt) ? urlExt : '.mp4')
    : (IMAGE_EXTS.has(urlExt) ? urlExt : '.png');
  const filename = await newGalleryName(ext, media === 'video' ? 'vid' : 'img');
  const dest = join(GALLERY_DIR, filename);
  await fs.writeFile(dest, buf);

  return {
    filename,
    path: dest,
    backend: 'openart',
    model,
    mediaType: media,
    durationMs: Date.now() - start,
    costUsd: 0,
    ...(credits !== null ? { spent: { amount: credits, unit: 'credits' as const } } : {}),
    ...(Object.keys(chosen).length ? { settings: chosen } : {}),
  };
}

/**
 * The prompt OpenArt is sent: for a picture, the same reference preamble the
 * Codex painter has always carried (common.ts, referencePreamble), then theirs.
 * A video keeps its bare prompt, since its one reference is a start frame,
 * not a face to keep.
 */
export function openartPrompt(
  prompt: string,
  media: 'image' | 'video',
  labels: Array<string | null>,
  subjects: string[] | undefined,
  builds = subjectBuildNotes(subjects),
): string {
  if (media === 'video') return prompt;
  const preamble = referencePreamble(labels, subjects, builds);
  return preamble ? `${preamble}\n\n${prompt}` : prompt;
}
