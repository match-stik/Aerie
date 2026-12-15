// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Custom emoji doors, all behind sign-in: packs, emoji, uploading a picture and
// finding an emoji by its :name:. Pictures live in an emojis folder beside the
// house's database; an emoji's name is unique across every pack and is its
// file's name too.

import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'fs';
import { join, dirname } from 'path';
import { cropEveryFrame, cropBoxFrom } from '../services/animated-crop.js';
import { authMiddleware } from '../middleware/auth.js';
import {
  createEmoji,
  getEmoji,
  getEmojiByName,
  listEmojis,
  updateEmoji,
  deleteEmoji,
  createEmojiPack,
  getEmojiPack,
  getEmojiPackByName,
  listEmojiPacks,
  updateEmojiPack,
  deleteEmojiPack,
  getPacksWithEmojis,
} from '../services/db/emojis.js';
import { getAerieConfig } from '../config.js';

const router = Router();

/** Room for an animated emoji. */
const LARGEST_UPLOAD = 1024 * 1024;
const PICTURE_TYPES = ['image/png', 'image/webp', 'image/gif'];
/** Animated emoji are cut down to this many pixels across. */
const CROPPED_SIZE = 192;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LARGEST_UPLOAD },
  fileFilter: (_req, file, accept) => {
    if (PICTURE_TYPES.includes(file.mimetype)) accept(null, true);
    else accept(new Error('Only PNG, WebP, and GIF files are allowed'));
  },
});

/** One file named "file", with a refused upload answered as a 4xx that says why rather than a bare 500. */
function oneFile(req: Request, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large (max 1MB).' });
    return res.status(400).json({ error: err.message || 'Upload failed' });
  });
}

/** The emojis folder beside the house's database, made when needed. */
function emojiFolder(): string {
  const folder = join(dirname(getAerieConfig().server.db_path), 'emojis');
  if (!existsSync(folder)) mkdirSync(folder, { recursive: true });
  return folder;
}

function removePicture(filename: string): void {
  const path = join(emojiFolder(), filename);
  if (existsSync(path)) unlinkSync(path);
}

const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });
/** Emoji names keep lowercase letters, digits and the underscore; pack names only letters and digits. */
const emojiName = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9_]/g, '');
const packName = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9]/g, '');
const extensionFor = (type: string) => (type === 'image/webp' ? '.webp' : type === 'image/gif' ? '.gif' : '.png');

router.use(authMiddleware);

// ---- Packs ----

router.get('/packs', (_req, res) => res.json(listEmojiPacks()));

/** Every pack with its emoji, for the picker. */
router.get('/packs-with-emojis', (_req, res) => res.json(getPacksWithEmojis()));

router.post('/packs', (req, res) => {
  const { name, description, userOnly } = req.body;
  if (!name || typeof name !== 'string') return fail(res, 400, 'Name is required');
  if (getEmojiPackByName(name)) return fail(res, 409, 'Pack with this name already exists');
  const pack = createEmojiPack({
    id: crypto.randomUUID(),
    name: packName(name),
    description,
    userOnly: Boolean(userOnly),
    createdAt: new Date().toISOString(),
  });
  res.status(201).json(pack);
});

router.put('/packs/:id', (req, res) => {
  const { name, description, userOnly } = req.body;
  const pack = getEmojiPack(req.params.id);
  if (!pack) return fail(res, 404, 'Pack not found');
  if (name && name !== pack.name && getEmojiPackByName(name)) return fail(res, 409, 'Pack with this name already exists');
  updateEmojiPack(pack.id, { name: name ? packName(name) : undefined, description, userOnly });
  res.json(getEmojiPack(pack.id));
});

/** A pack, its emoji and their pictures. */
router.delete('/packs/:id', (req, res) => {
  if (!getEmojiPack(req.params.id)) return fail(res, 404, 'Pack not found');
  for (const emoji of listEmojis(req.params.id)) removePicture(emoji.filename);
  deleteEmojiPack(req.params.id);
  res.status(204).send();
});

// ---- Emoji ----

router.get('/', (req, res) => res.json(listEmojis(req.query.packId as string | undefined)));

/** The emoji a :name: means. */
router.get('/lookup', (req, res) => {
  const { name } = req.query;
  if (!name || typeof name !== 'string') return fail(res, 400, 'name query param required');
  const emoji = getEmojiByName(name);
  if (!emoji) return fail(res, 404, 'Emoji not found');
  res.json(emoji);
});

/** Aliases as sent: a JSON list in a form field, or already a list; anything unreadable is none. */
function aliasesFrom(raw: unknown): string[] {
  if (!raw) return [];
  if (typeof raw !== 'string') return raw as string[];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

/** A new emoji from an uploaded picture; an animated one framed on the phone is cut here, every frame. */
router.post('/', oneFile, async (req, res) => {
  try {
    if (!req.file) return fail(res, 400, 'No file uploaded');
    const { name, aliases, packId } = req.body;
    if (!name) return fail(res, 400, 'name is required');
    if (packId && !getEmojiPack(packId)) return fail(res, 404, 'Pack not found');
    const cleanName = emojiName(name);
    if (getEmojiByName(cleanName)) return fail(res, 409, 'Emoji with this name already exists');

    let picture: Buffer = req.file.buffer;
    let type: string = req.file.mimetype;
    const box = cropBoxFrom(req.body);
    if (box) ({ out: picture, mime: type } = await cropEveryFrame(picture, box, CROPPED_SIZE));

    const filename = `${cleanName}${extensionFor(type)}`;
    writeFileSync(join(emojiFolder(), filename), picture);
    const emoji = createEmoji({
      id: crypto.randomUUID(),
      name: cleanName,
      filename,
      aliases: aliasesFrom(aliases),
      packId: packId || null,
      createdAt: new Date().toISOString(),
    });
    res.status(201).json(emoji);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/UNIQUE/.test(message)) return fail(res, 409, 'An emoji with this name already exists.');
    console.error('[Emojis] Upload failed:', err);
    res.status(500).json({ error: message });
  }
});

/** A new name or aliases. A name another emoji already answers to is refused. */
function editEmoji(req: Request, res: Response) {
  const emoji = getEmoji(req.params.id as string);
  if (!emoji) return fail(res, 404, 'Emoji not found');
  const { name, aliases } = req.body;
  const cleanName = name ? emojiName(name) : undefined;
  if (cleanName !== undefined) {
    const holder = getEmojiByName(cleanName);
    if (holder && holder.id !== emoji.id) return fail(res, 409, 'Emoji with this name already exists');
  }
  updateEmoji(emoji.id, { name: cleanName, aliases });
  res.json(getEmoji(emoji.id));
}

router.patch('/:id', editEmoji);
router.put('/:id', editEmoji);

router.delete('/:id', (req, res) => {
  const emoji = getEmoji(req.params.id);
  if (!emoji) return fail(res, 404, 'Emoji not found');
  removePicture(emoji.filename);
  deleteEmoji(emoji.id);
  res.status(204).send();
});

export default router;
