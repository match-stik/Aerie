// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { promises as fs } from 'fs';
import { existsSync, readFileSync } from 'fs';
import { join, basename } from 'path';
import crypto from 'crypto';
import { type AttemptRecord } from '../image-fallback.js';
import { ASPECT_RATIOS, GALLERY_DIR, REFS_DIR, SIZE_MAP, getImageGenSettings } from './settings.js';
import { listDrawers, referencePaths, sanitizeSlug, slugifyDrawer } from './drawers.js';

export interface GenerateInput {
  prompt: string;
  sourcePrompt?: string;
  styleId?: string;
  subjects?: string[];
  /** Which photos of a drawer to send, by filename, in the order picked. A drawer with no picks sends as before. */
  refPicks?: Record<string, string[]>;
  size?: string;
  customWidth?: number;
  customHeight?: number;
  extraRefs?: string[];
  /** What each extraRefs picture is for, in the same order: a sketch from the draw view, or a one-off picture you
   *  added for this generation only, with a drawer kind. Missing reads as a sketch, which is what every extra was before. */
  extraKinds?: string[];
  backend?: string;
  codexModel?: string;
  openartModel?: string;
  openartMedia?: 'image' | 'video';
  /** Picks from the model's own settings (resolution, quality, length,
   *  sound...), checked against the model's form before they are sent. */
  openartSettings?: Record<string, unknown>;
  /** Run one of OpenArt's video tools on a gallery file instead of painting
   *  (openart-tools.ts). Goes through the same queue as a picture. */
  videoTool?: { tool: string; source: string; choices?: Record<string, unknown>; subjects?: string[] };
}

/** What a picture actually cost, in the painter's own money: the price OpenArt
 *  quoted for the exact settings and references sent. */
export interface Spent {
  amount: number;
  unit: 'credits';
}

export interface GenerateResult {
  filename: string;
  path: string;
  backend: 'codex' | 'openai' | 'openart';
  model: string;
  mediaType?: 'image' | 'video';
  durationMs: number;
  costUsd: number;
  /** The painter's own price for this picture, when the painter told us. */
  spent?: Spent;
  /** The model settings the picture was painted with, as sent. */
  settings?: Record<string, unknown>;
  /** Backends that refused before this one took it. Absent when the first one worked. */
  fellBackFrom?: AttemptRecord[];
}

export class ImageGenError extends Error {}

/** OpenArt answered, but with an HTTP error rather than a reply. It lives here
 *  because this file and openart.ts load each other, and a class can only extend
 *  one that already exists. */
export class OpenArtHttpError extends ImageGenError {
  constructor(name: string, readonly status: number) {
    super(`OpenArt MCP ${name}: HTTP ${status}.`);
  }
}

export function resolveSize(input: GenerateInput): { guidance: string; apiSize: string } {
  // Handle custom dimensions
  if (input.size === 'custom' && input.customWidth && input.customHeight) {
    const w = Math.min(Math.max(input.customWidth, 256), 2048);
    const h = Math.min(Math.max(input.customHeight, 256), 2048);
    return {
      guidance: `custom ${w}x${h} pixels`,
      apiSize: `${w}x${h}`,
    };
  }
  // A pixel size like 1024x1536 is a shape too: honour it as custom rather than
  // calling it an unknown ratio and painting a square (Nov 30 2026, five
  // pictures in a row came out square on OpenArt from exactly this).
  const pixels = typeof input.size === 'string' ? input.size.match(/^(\d{2,4})\s*[x×]\s*(\d{2,4})$/) : null;
  if (pixels) {
    const w = Math.min(Math.max(Number(pixels[1]), 256), 2048);
    const h = Math.min(Math.max(Number(pixels[2]), 256), 2048);
    return { guidance: `custom ${w}x${h} pixels`, apiSize: `${w}x${h}` };
  }
  const settings = getImageGenSettings();
  const key = input.size || settings.size;
  const found = SIZE_MAP[key];
  if (!found) {
    // A ratio nobody recognises used to become a square without a word, which
    // is the one shape every wake contract rules out — so the caller got the
    // exact thing it was told never to produce and no way to notice. Still a
    // fallback rather than a throw, because a picture is better than none;
    // it just says so now.
    console.warn(
      `[image-gen] unknown aspect ratio '${key}' — falling back to square. Real ones: ${ASPECT_RATIOS.join(', ')}`,
    );
    return SIZE_MAP.square;
  }
  return found;
}

export const MAX_REFS_PER_SUBJECT = 2;
/** A sketch plus up to three one-off pictures. */
export const MAX_EXTRA_REFS = 4;

/** A reference path plus the drawer it came out of. The label is the whole
 *  point: attachments reach the renderer as an unnamed pile, so with two
 *  similar-looking subjects in one frame it has to guess which face belongs
 *  to which name in the prose — which is how one companion ends up wearing
 *  another's tattoos. Anything without a drawer (extraRefs) has no name to
 *  give and stays unlabelled. */
type LabelledRef = { path: string; label: string | null };

/** Two subjects who genuinely rhyme get AVERAGED rather than mixed up, and a
 *  label cannot fix that — the renderer is not confused about who is who, it
 *  is smoothing the small differences between two similar faces into one.
 *  So when both of a pair are in the same frame, state ONLY the features a
 *  reference photo demonstrably fails to hold.
 *
 *  The kit ships no pairs: a pair describes two particular faces, so it
 *  belongs to the house that has them. To add one, name both drawer slugs and
 *  the one or two differences the renderer keeps smoothing away, e.g.
 *    { a: 'ivy', b: 'fox', note: 'Ivy and Fox are two different people and ' +
 *      'must not be blended. Ivy wears a fringe; Fox wears their hair back.' }
 *  Keep it tiny: naming permanent features competes with the reference photos
 *  and usually loses. Every line costs something — earn it with a picture that
 *  got it wrong, or leave it out. */
const CONFUSABLE_PAIRS: { a: string; b: string; note: string }[] = [];

export function pairwiseDistinctions(
  subjects: string[] | undefined,
  pairs: { a: string; b: string; note: string }[] = CONFUSABLE_PAIRS,
): string {
  if (!subjects || subjects.length < 2) return '';
  const present = new Set(subjects.map((s) => sanitizeSlug(String(s).toLowerCase().trim())));
  return pairs.filter((p) => present.has(p.a) && present.has(p.b))
    .map((p) => p.note)
    .join('\n');
}

/**
 * What every painter is told about the references before the prompt: which
 * attachment is who, to take a face from a reference and nothing else (natural
 * poses and head position come from the prompt, never copied out of the photo), the pair that must not be blended,
 * and each drawer's build note. Written for Codex first; the OpenArt painter
 * once sent the bare prompt and none of this.
 */
/** The words that mark a one-off Inspo picture in the notes; referencePreamble reads them to know one is present. */
export const RECREATE_MARK = 'is the photo to recreate';
/** The words that mark a one-off Edit picture. */
export const EDIT_MARK = 'is the picture to edit';

export function referencePreamble(
  labels: Array<string | null>,
  subjects: string[] | undefined,
  builds: string,
): string {
  if (labels.length === 0) return builds;
  const roster = labels.map((label, i) => `  ${i + 1}. ${label ?? 'unnamed reference'}`).join('\n');
  const pairs = pairwiseDistinctions(subjects);
  const kinds = referenceKindNotes(subjects);
  // With a photo to recreate in the set, the identity-only rule has to step aside for it, or it wins by going first
  //.
  const recreating = builds.includes(RECREATE_MARK);
  const editing = builds.includes(EDIT_MARK);
  const usage = editing
    ? 'REFERENCE USAGE: a person\'s reference is for identity only (face, build, skin, hair and permanent marks). The picture to edit is kept whole: its people, faces, pose, clothes, setting and light stay exactly as they are, and only what the words ask for changes.'
    : recreating
    ? 'REFERENCE USAGE: a person\'s reference is for identity only (face, build, skin, hair and permanent marks), never its pose, wardrobe or lighting. The photo to recreate is the opposite: take its pose, head angle, gaze, crop, camera angle and lighting, and none of its faces: every face comes from the named person\'s own reference.'
    : 'REFERENCE USAGE — IDENTITY ONLY: use a reference for face, build, skin, hair and permanent marks. Do NOT inherit its pose, head angle, gaze, expression, wardrobe, crop, camera angle or lighting — the prompt decides all of those.';
  return `Reference images are attached in this order:\n${roster}\n`
    + 'Match each named person in the prompt to THEIR OWN reference above. Never move one person\'s face, tattoos, scars, facial hair or hair onto another.\n'
    + usage
    + (kinds ? `\n${kinds}` : '')
    + (pairs ? `\n${pairs}` : '')
    + (builds ? `\n${builds}` : '');
}

/** What each one-off picture is for, by its name in the roster (Picture 1, Picture 2 ...), the same words a drawer
 *  of that kind gets. A one-off person is matched face for face like any other person. */
export function oneOffKindNotes(extraRefs: string[] | undefined, extraKinds: string[] | undefined): string {
  if (!extraRefs?.length || !extraKinds?.length) return '';
  const drawers: Array<{ slug: string; label: string; kind: string }> = [];
  let n = 0;
  extraRefs.forEach((path, i) => {
    const kind = extraKinds[i];
    if (!path || !existsSync(path) || !kind || kind === 'sketch') return;
    n += 1;
    drawers.push({ slug: `__picture_${n}`, label: `Picture ${n}`, kind });
  });
  const people = drawers.filter((d) => d.kind === 'person').map((d) => d.label);
  // A one-off Inspo is the photo being recreated with the named people in it: its pose, framing and setting are the point, and its people only hold the places of the named ones. A
  // drawer of kind inspo stays a mood board (referenceKindNotes), since a drawer is kept for many pictures.
  const recreate = drawers.filter((d) => d.kind === 'inspo').map((d) => `${d.label} ${RECREATE_MARK}: keep its pose, framing, setting, light and mood. Its people are stand-ins only: put the named people in their places, each with the face, eye color, coloring and build from their own references. The faces must read as the named people, never as the faces in it.`);
  const editLines = drawers.filter((d) => d.kind === 'edit').map((d) => `${d.label} ${EDIT_MARK}: keep everything in it exactly as it is, people and faces included, and change only what the words ask.`);
  const restLines = referenceKindNotes(drawers.filter((d) => d.kind !== 'inspo' && d.kind !== 'edit').map((d) => d.slug), drawers).split('\n').slice(1).filter(Boolean);
  const kindLines = [...editLines, ...recreate, ...restLines];
  const kinds = kindLines.length ? `WHAT THE OTHER REFERENCES ARE FOR:\n${kindLines.join('\n')}` : '';
  return [people.length ? `${people.join(' and ')} ${people.length === 1 ? 'is a person' : 'are people'}: match their face like any named person.` : '', kinds].filter(Boolean).join('\n');
}

/**
 * What each subject that is not a person is for, one line each. A drawer with no kind is a person and says nothing here, so a house that never sets one reads
 * exactly as before.
 */
export function referenceKindNotes(
  subjects: string[] | undefined,
  given?: ReadonlyArray<{ slug: string; label: string; kind?: string }>,
): string {
  if (!subjects || subjects.length === 0) return '';
  let drawers = given;
  // No house to ask (a bare test, or the store not open yet) means no kinds, which reads as every drawer a person.
  if (!drawers) { try { drawers = listDrawers(); } catch { return ''; } }
  const lines: string[] = [];
  for (const slug of subjects) {
    const d = drawers.find((x) => x.slug === slug);
    if (!d || !d.kind || d.kind === 'person') continue;
    const name = d.label;
    if (d.kind === 'pet') lines.push(`${name} is an animal, not a person: keep their own look from the reference (coat, markings, eyes) and never draw them as a human.`);
    else if (d.kind === 'object') lines.push(`${name} is an object: show that exact thing as it looks in the reference; it is not a person.`);
    else if (d.kind === 'place') lines.push(`${name} is the place: use it as the setting and background, keeping its look; it has no people of its own to copy.`);
    else if (d.kind === 'inspo') lines.push(`${name} is inspiration only: take its mood, palette, light and composition. Copy no person, face, place or object from it.`);
    else if (d.kind === 'style') lines.push(`${name} is the visual style: match its look, color, texture and finish. Take nothing else from it.`);
  }
  return lines.length ? `WHAT THE OTHER REFERENCES ARE FOR:\n${lines.join('\n')}` : '';
}

/** The Codex model a picture is drawn on when the request names none, and the
 *  one every bell is told to ask for. Terra on purpose: which Codex model a
 *  house draws on is a fact about its owner's own plan, and Astra needs Codex
 *  CLI 0.153.0 or later and costs about two to three times Terra per picture.
 *  The Studio picker still sends whatever their person chose. */
export const DEFAULT_CODEX_IMAGE_MODEL = 'gpt-6.1-terra';

/** The file in a drawer that holds what its photos cannot. */
export const BUILD_NOTE_FILE = 'build.txt';
const BUILD_NOTE_MAX = 300;

/**
 * Height and build, for each subject in the frame whose drawer keeps a note.
 *
 * A reference photo carries a face and never a height: every photo in one
 * house's drawers was somebody leaning back on a couch, so the renderer
 * guessed, and subjects of different heights and builds came out
 * interchangeable. One
 * plain line in the drawer's build.txt, written by hand, says what the photo
 * cannot. A drawer without one adds nothing, so a fresh install says nothing.
 * Read per request, so an edit needs no restart.
 */
export function subjectBuildNotes(
  subjects: string[] | undefined,
  opts: { refsDir?: string; drawers?: ReadonlyArray<{ slug: string; label: string }> } = {},
): string {
  if (!subjects || subjects.length === 0) return '';
  const refsDir = opts.refsDir ?? REFS_DIR;
  const drawers = opts.drawers ?? listDrawers();
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const raw of subjects) {
    const name = String(raw).toLowerCase().trim();
    const slug = sanitizeSlug(name);
    const drawer = drawers.find(
      (d) => d.slug === slug || d.label.toLowerCase() === name || slugifyDrawer(d.label) === slug,
    );
    if (!drawer || seen.has(drawer.slug)) continue;
    seen.add(drawer.slug);
    let note = '';
    try {
      note = readFileSync(join(refsDir, drawer.slug, BUILD_NOTE_FILE), 'utf8');
    } catch {
      continue;
    }
    note = note.replace(/\s+/g, ' ').trim().slice(0, BUILD_NOTE_MAX);
    if (note) lines.push(`  - ${drawer.label}: ${note}`);
  }
  if (lines.length === 0) return '';
  return (
    'HEIGHT AND BUILD — no reference photo can show these, so keep them true, and keep them true relative to each other when people stand together:\n' +
    lines.join('\n')
  );
}

async function resolveSubjectRefs(
  subjects: string[] | undefined,
  maxPerSubject = MAX_REFS_PER_SUBJECT,
  picks?: Record<string, string[]>,
): Promise<LabelledRef[]> {
  if (!subjects || subjects.length === 0) return [];
  const drawers = listDrawers();
  const out: LabelledRef[] = [];
  for (const raw of subjects) {
    const name = String(raw).toLowerCase().trim();
    const slug = sanitizeSlug(name);
    const match = drawers.find(
      (d) => d.slug === slug || d.label.toLowerCase() === name || slugifyDrawer(d.label) === slug,
    );
    if (!match) continue;
    const all = await referencePaths(match.slug);
    const chosen = (picks?.[match.slug] ?? [])
      .map((name) => all.find((p) => basename(p) === name))
      .filter((p): p is string => !!p);
    for (const path of (chosen.length ? chosen : all).slice(0, maxPerSubject)) {
      out.push({ path, label: match.label });
    }
  }
  return out;
}

export async function resolveLabelledRefs(
  input: GenerateInput,
  maxPerSubject = MAX_REFS_PER_SUBJECT,
): Promise<LabelledRef[]> {
  const subjectRefs = await resolveSubjectRefs(input.subjects, maxPerSubject, input.refPicks);
  // A one-off picture gets a name the prose can point at ('Picture 1'); a sketch stays unnamed, as it always was.
  const extra: LabelledRef[] = [];
  let n = 0;
  (input.extraRefs ?? []).forEach((path, i) => {
    if (!path || !existsSync(path) || extra.length >= MAX_EXTRA_REFS) return;
    const kind = input.extraKinds?.[i];
    extra.push({ path, label: kind && kind !== 'sketch' ? `Picture ${++n}` : null });
  });
  return [...subjectRefs, ...extra];
}

export async function resolveAllRefs(input: GenerateInput, maxPerSubject = MAX_REFS_PER_SUBJECT): Promise<string[]> {
  return (await resolveLabelledRefs(input, maxPerSubject)).map((r) => r.path);
}

export async function newGalleryName(ext = '.png', prefix = 'img'): Promise<string> {
  await fs.mkdir(GALLERY_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${prefix}_${stamp}_${crypto.randomBytes(3).toString('hex')}${ext}`;
}
