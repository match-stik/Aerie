// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// OpenArt's video tools, run on a picture or video already in the gallery
//. Relight, a new background, a new shape, swapping people in,
// dubbing and a depth map: each tool describes itself through
// openart_tool_form_get, so the choices shown are read off the tool and
// nothing about one is typed in here except a friendlier label. A run goes
// through the same picture queue as everything else, so it shows in the tray,
// can be cancelled, and lands in the gallery.
import { promises as fs } from 'fs';
import { join, extname, basename } from 'path';
import { GALLERY_DIR, IMAGE_EXTS, VIDEO_EXTS } from './settings.js';
import { GenerateInput, GenerateResult, ImageGenError, newGalleryName, resolveLabelledRefs } from './common.js';
import { normalizeGalleryFilename, recordGalleryMeta } from './gallery.js';
import { contentTypeFor, openartCall, parseFirstJson } from './openart.js';

export const OPENART_VIDEO_TOOLS = ['relight-video', 'replace-background', 'resize-video', 'video-swap', 'dub-video', 'depth-map'] as const;
export type OpenArtVideoTool = typeof OPENART_VIDEO_TOOLS[number];

export function isVideoTool(value: unknown): value is OpenArtVideoTool {
  return typeof value === 'string' && (OPENART_VIDEO_TOOLS as readonly string[]).includes(value);
}

/** What a run asks for: the tool, the gallery file it works on, the choices,
 *  and (Swap Anything only) whose drawers go in. */
export interface VideoToolRequest {
  tool: OpenArtVideoTool;
  source: string;
  choices?: Record<string, unknown>;
  subjects?: string[];
}

export interface ToolField {
  name: string;
  label: string;
  kind: 'choice' | 'multi' | 'toggle' | 'text' | 'preset';
  options?: Array<{ value: string; label: string; group?: string }>;
  default?: unknown;
  maxLength?: number;
  required?: boolean;
}

export interface ToolForm {
  tool: OpenArtVideoTool;
  name: string;
  does: string;
  notFor: string | null;
  /** Which files it can start from. */
  takes: Array<'video' | 'image'>;
  fields: ToolField[];
  /** Swap Anything: how many drawers (people, outfits, places) it takes. */
  subjects: { min: number; max: number } | null;
}

const FIELD_LABELS: Record<string, string> = {
  selectedPresetId: 'Look', prompt: 'In your words', maxResolution: 'Resolution', resolution: 'Resolution',
  aspectRatios: 'New shapes', aspectRatio: 'Shape', generateAudio: 'Sound', lipsync: 'Lip sync',
  targetLanguages: 'Languages', keepOriginalSound: 'Keep the sound',
};

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English', zh_cn: 'Chinese', ja: 'Japanese', ko: 'Korean', pt: 'Portuguese', pt_br: 'Portuguese (Brazil)',
  es: 'Spanish', es_419: 'Spanish (Latin America)', de: 'German', fr: 'French', it: 'Italian', ru: 'Russian',
  th: 'Thai', ar: 'Arabic', tr: 'Turkish', vi: 'Vietnamese', id: 'Indonesian', ta: 'Tamil', ml: 'Malayalam',
  kn: 'Kannada', gu: 'Gujarati', pa_in: 'Punjabi', sd_in: 'Sindhi', hi: 'Hindi',
};

/** Fields the house fills itself rather than asking. */
const HOUSE_FILLED = new Set(['videoReference', 'video', 'image', 'visualReferences', 'referenceImage', 'videoCount']);

type Schema = Record<string, unknown>;

/** The tool's form, flattened. Depth map is a choice of an image branch or a
 *  video branch; the one that matches the file is used. */
function toolBranches(jsonSchema: Schema | undefined): Schema[] {
  if (!jsonSchema) return [];
  const variants = (jsonSchema.anyOf ?? jsonSchema.oneOf) as Schema[] | undefined;
  return variants?.length ? variants : [jsonSchema];
}

function branchFor(jsonSchema: Schema | undefined, media: 'video' | 'image'): Schema | null {
  const branches = toolBranches(jsonSchema);
  const sourceOf = (b: Schema) => {
    const props = (b.properties ?? {}) as Record<string, Schema>;
    if (props.videoReference || props.video) return 'video';
    if (props.image) return 'image';
    return null;
  };
  return branches.find((b) => sourceOf(b) === media) ?? null;
}

export function parseToolForm(tool: OpenArtVideoTool, body: Record<string, unknown> | null, media?: 'video' | 'image'): ToolForm {
  const info = (body?.tool ?? {}) as Record<string, unknown>;
  const jsonSchema = body?.jsonSchema as Schema | undefined;
  const takes = (['video', 'image'] as const).filter((m) => branchFor(jsonSchema, m));
  const branch = branchFor(jsonSchema, media && takes.includes(media) ? media : takes[0] ?? 'video') ?? {};
  const props = (branch.properties ?? {}) as Record<string, Schema>;
  const required = new Set((branch.required ?? []) as string[]);
  const presetGroups = ((body?.options as Record<string, unknown> | undefined)?.selectedPresetId ?? null) as Record<string, Array<{ id: string; label: string }>> | null;

  const fields: ToolField[] = [];
  for (const [name, schema] of Object.entries(props)) {
    if (HOUSE_FILLED.has(name)) continue;
    const label = FIELD_LABELS[name] ?? name;
    if (name === 'selectedPresetId' && presetGroups) {
      const options = Object.entries(presetGroups).flatMap(([group, items]) => items.map((i) => ({ value: i.id, label: i.label, group })));
      fields.push({ name, label, kind: 'preset', options, required: required.has(name) });
    } else if (Array.isArray(schema.enum)) {
      fields.push({ name, label, kind: 'choice', options: schema.enum.map((v) => ({ value: String(v), label: String(v) })), default: schema.default, required: required.has(name) });
    } else if (schema.type === 'array' && Array.isArray((schema.items as Schema | undefined)?.enum)) {
      const values = ((schema.items as Schema).enum as unknown[]).map(String);
      fields.push({ name, label, kind: 'multi', options: values.map((v) => ({ value: v, label: LANGUAGE_NAMES[v] ?? v })), required: required.has(name) });
    } else if (schema.type === 'boolean') {
      fields.push({ name, label, kind: 'toggle', default: schema.default, required: required.has(name) });
    } else if (schema.type === 'string') {
      fields.push({ name, label, kind: 'text', maxLength: typeof schema.maxLength === 'number' ? schema.maxLength : undefined, required: required.has(name) });
    }
  }
  const refs = props.visualReferences as Schema | undefined;
  return {
    tool,
    name: typeof info.name === 'string' ? info.name : tool,
    does: typeof info.does === 'string' ? info.does : '',
    notFor: typeof info.notFor === 'string' ? info.notFor : null,
    takes,
    fields,
    subjects: refs ? { min: Number(refs.minItems) || 1, max: Number(refs.maxItems) || 10 } : null,
  };
}

const formCache = new Map<string, { at: number; body: Record<string, unknown> | null }>();
async function toolFormBody(tool: OpenArtVideoTool): Promise<Record<string, unknown> | null> {
  const hit = formCache.get(tool);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.body;
  const body = parseFirstJson(await openartCall('openart_tool_form_get', { tool }));
  formCache.set(tool, { at: Date.now(), body });
  return body;
}

export async function openartToolForm(tool: OpenArtVideoTool, media?: 'video' | 'image'): Promise<ToolForm> {
  return parseToolForm(tool, await toolFormBody(tool), media);
}

/** Keep only choices the tool's form takes, in the shape it takes them. */
export function cleanToolChoices(form: ToolForm, raw: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== 'object') return out;
  const given = raw as Record<string, unknown>;
  for (const field of form.fields) {
    const value = given[field.name];
    if (value === undefined || value === null || value === '') continue;
    const allowed = new Set((field.options ?? []).map((o) => o.value));
    if (field.kind === 'choice' || field.kind === 'preset') {
      if (allowed.has(String(value))) out[field.name] = String(value);
    } else if (field.kind === 'multi') {
      const list = (Array.isArray(value) ? value : [value]).map(String).filter((v) => allowed.has(v));
      if (list.length) out[field.name] = [...new Set(list)];
    } else if (field.kind === 'toggle') {
      if (typeof value === 'boolean') out[field.name] = value;
    } else if (field.kind === 'text') {
      const text = String(value).trim();
      if (text) out[field.name] = field.maxLength ? text.slice(0, field.maxLength) : text;
    }
  }
  return out;
}

/** What is still missing before a tool can run, in plain words. */
export function missingForTool(form: ToolForm, choices: Record<string, unknown>, subjectCount: number): string | null {
  for (const field of form.fields) {
    if (field.required && choices[field.name] === undefined) return `Pick ${field.label.toLowerCase()} first.`;
  }
  // Relight and a new background want a look to start from: OpenArt's own
  // guide says never to send words without a preset or a picture.
  if (form.fields.some((f) => f.kind === 'preset') && !choices.selectedPresetId) return 'Pick a look first.';
  if (form.subjects && subjectCount < form.subjects.min) return 'Pick at least one drawer to swap in.';
  return null;
}

// ─── Uploads, kept for an hour so pricing then running sends a file once ──

const uploads = new Map<string, { at: number; ref: Record<string, unknown> }>();

async function uploadToOpenArt(path: string, media: 'image' | 'video', label: string): Promise<Record<string, unknown>> {
  const stat = await fs.stat(path);
  const key = `${path}|${stat.mtimeMs}|${media}`;
  const hit = uploads.get(key);
  if (hit && Date.now() - hit.at < 60 * 60_000) return hit.ref;
  const bytes = await fs.readFile(path);
  const ext = extname(path).toLowerCase();
  const contentType = media === 'video' ? (ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : 'video/mp4') : contentTypeFor(path);
  const sign = parseFirstJson(await openartCall('openart_upload_sign', {
    mediaType: media, size: bytes.length, contentType, filename: basename(path), purpose: 'create-video',
  })) as { uploadId?: string; signURL?: string; accessURL?: string } | null;
  if (!sign?.signURL || !sign.uploadId || !sign.accessURL) throw new ImageGenError('OpenArt gave no upload link.');
  const put = await fetch(sign.signURL, { method: 'PUT', headers: { 'Content-Type': contentType }, body: bytes, signal: AbortSignal.timeout(300_000) });
  if (!put.ok) throw new ImageGenError(`Sending the file to OpenArt failed (${put.status}).`);
  let ref: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 10 && !ref; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 2_000));
    try {
      const meta = parseFirstJson(await openartCall('openart_upload_metadata_get', {
        mediaType: media, mediaUrl: sign.accessURL, uploadId: sign.uploadId, label,
      }));
      const candidate = meta?.visualReference;
      if (candidate && typeof candidate === 'object') ref = candidate as Record<string, unknown>;
    } catch { /* still processing */ }
  }
  if (!ref) throw new ImageGenError('OpenArt has not accepted the file yet. Try again in a minute.');
  uploads.set(key, { at: Date.now(), ref });
  return ref;
}

function galleryPath(source: string): { path: string; media: 'image' | 'video' } {
  const name = normalizeGalleryFilename(source);
  if (!name) throw new ImageGenError('That file is not in the gallery.');
  const ext = extname(name).toLowerCase();
  const media = VIDEO_EXTS.has(ext) ? 'video' : IMAGE_EXTS.has(ext) ? 'image' : null;
  if (!media) throw new ImageGenError('That file is neither a picture nor a video.');
  return { path: join(GALLERY_DIR, name), media };
}

/** The params one run sends: the choices, the file, and for Swap Anything the
 *  drawers' pictures, each labelled with the drawer's name. */
export async function buildToolParams(req: VideoToolRequest): Promise<{ form: ToolForm; params: Record<string, unknown> }> {
  const { path, media } = galleryPath(req.source);
  const form = await openartToolForm(req.tool, media);
  if (!form.takes.includes(media)) throw new ImageGenError(`${form.name} works on ${form.takes.join(' or ')}s, not ${media}s.`);
  const choices = cleanToolChoices(form, req.choices);
  const subjects = form.subjects ? (req.subjects ?? []).slice(0, form.subjects.max) : [];
  const missing = missingForTool(form, choices, subjects.length);
  if (missing) throw new ImageGenError(missing);

  const params: Record<string, unknown> = { ...choices };
  const body = await toolFormBody(req.tool);
  const branch = branchFor(body?.jsonSchema as Schema | undefined, media) ?? {};
  const props = (branch.properties ?? {}) as Record<string, Schema>;
  const sourceRef = await uploadToOpenArt(path, media, basename(path));
  const sourceField = props.videoReference ? 'videoReference' : props.video ? 'video' : 'image';
  params[sourceField] = media === 'image'
    ? { type: 'image', id: sourceRef.id, url: sourceRef.url, label: sourceRef.label ?? basename(path) }
    : sourceRef;
  if (props.videoCount) params.videoCount = 1;
  if (form.subjects && subjects.length) {
    const refs: Array<Record<string, unknown>> = [];
    for (const slug of subjects) {
      const [first] = await resolveLabelledRefs({ prompt: '', subjects: [slug], extraRefs: [] }, 1);
      if (!first) continue;
      const up = await uploadToOpenArt(first.path, 'image', first.label ?? slug);
      refs.push({ type: 'image', id: up.id, url: up.url, label: (first.label ?? slug).replace(/\s+/g, '_') });
    }
    if (!refs.length) throw new ImageGenError('Those drawers have no pictures in them to swap in.');
    params.visualReferences = refs;
  }
  return { form, params };
}

/** OpenArt's check of one run against the real file: the price, or what it
 *  objects to. Free; nothing is charged. */
export async function quoteVideoTool(req: VideoToolRequest): Promise<{ credits: number | null; issues: string[] }> {
  const { params } = await buildToolParams(req);
  const body = parseFirstJson(await openartCall('openart_tool_form_get', { tool: req.tool, params }));
  const check = (body?.check ?? body) as Record<string, unknown> | null;
  const issues = Array.isArray(check?.issues) ? (check!.issues as unknown[]).map((i) => (typeof i === 'string' ? i : JSON.stringify(i))) : [];
  const credits = typeof check?.totalCredits === 'number' ? check.totalCredits
    : Array.isArray(check?.items) && typeof (check!.items as Array<{ totalCredits?: unknown }>)[0]?.totalCredits === 'number'
      ? (check!.items as Array<{ totalCredits: number }>).reduce((sum, i) => sum + i.totalCredits, 0)
      : null;
  return { credits, issues };
}

/** Run a tool as a picture job: every result OpenArt hands back goes into the
 *  gallery (Resize and Dub make one per shape or language), and the first is
 *  the job's result. */
export async function runOpenArtVideoTool(input: GenerateInput, req: VideoToolRequest): Promise<GenerateResult> {
  const start = Date.now();
  const { form, params } = await buildToolParams(req);
  let credits: number | null = null;
  try { credits = (await quoteVideoTool(req)).credits; } catch { /* unpriced, not stopped */ }
  const runText = await openartCall('openart_run_video_tool', { tool: req.tool, params });
  const run = parseFirstJson(runText) as { historyId?: string; status?: string; error?: string } | null;
  if (!run?.historyId) throw new ImageGenError(`OpenArt would not run ${form.name}: ${run?.error || runText.slice(0, 300)}`);

  interface WaitStatus { status?: string; error?: string; resources?: Array<{ url?: string }> }
  let done: WaitStatus | null = null;
  const timeoutMs = 30 * 60_000;
  while (Date.now() - start < timeoutMs) {
    const w = parseFirstJson(await openartCall('openart_creation_wait', { historyId: run.historyId, timeoutSeconds: 90 })) as WaitStatus | null;
    if (w?.status === 'COMPLETED') { done = w; break; }
    if (w?.status === 'FAILED' || w?.status === 'CANCELLED') throw new ImageGenError(`${form.name} ${w.status.toLowerCase()}: ${w.error || 'no reason given'}`);
  }
  if (!done) throw new ImageGenError(`${form.name} took longer than half an hour.`);
  const urls = (done.resources ?? []).map((r) => r.url).filter((u): u is string => !!u);
  if (!urls.length) throw new ImageGenError(`${form.name} finished but sent nothing back.`);

  const saved: Array<{ filename: string; path: string; media: 'image' | 'video' }> = [];
  for (const url of urls) {
    const resp = await fetch(url, { signal: AbortSignal.timeout(300_000) });
    if (!resp.ok) throw new ImageGenError(`Could not download the result (${resp.status}).`);
    const buf = Buffer.from(await resp.arrayBuffer());
    const urlExt = extname(new URL(url).pathname).toLowerCase();
    const media: 'image' | 'video' = IMAGE_EXTS.has(urlExt) ? 'image' : 'video';
    const ext = media === 'image' ? urlExt : (VIDEO_EXTS.has(urlExt) ? urlExt : '.mp4');
    const filename = await newGalleryName(ext, media === 'video' ? 'vid' : 'img');
    const dest = join(GALLERY_DIR, filename);
    await fs.writeFile(dest, buf);
    saved.push({ filename, path: dest, media });
  }
  // The extras get their own gallery entry now; the first is recorded by the
  // job's own completion like any other picture.
  for (const extra of saved.slice(1)) {
    await recordGalleryMeta(extra.filename, {
      createdAt: new Date().toISOString(), prompt: input.prompt, sourcePrompt: input.sourcePrompt,
      model: req.tool, backend: 'openart', settings: params.aspectRatios || params.targetLanguages ? { ...summaryOf(params) } : undefined,
    });
  }
  return {
    filename: saved[0].filename,
    path: saved[0].path,
    backend: 'openart',
    model: req.tool,
    mediaType: saved[0].media,
    durationMs: Date.now() - start,
    costUsd: 0,
    ...(credits !== null ? { spent: { amount: credits, unit: 'credits' as const } } : {}),
    settings: summaryOf(params),
  };
}

/** The choices worth keeping on the finished file: no upload handles. */
function summaryOf(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (HOUSE_FILLED.has(k)) continue;
    out[k] = v;
  }
  return out;
}
