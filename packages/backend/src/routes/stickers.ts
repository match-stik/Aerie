// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Sticker doors, all behind sign-in: packs, stickers, uploading a picture,
// replacing or cropping one, and finding a sticker by its ::pack_name::
// reference. The database work is services/db/stickers.ts and the files are
// services/sticker-admin.ts.

import { Router, type Request, type Response, type NextFunction } from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';
import multer from 'multer';
import crypto from 'crypto';
import { cropEveryFrame, cropBoxFrom } from '../services/animated-crop.js';
import { authMiddleware } from '../middleware/auth.js';
import {
  createStickerPack,
  getStickerPack,
  getStickerPackByName,
  listStickerPacks,
  updateStickerPack,
  deleteStickerPack,
  createSticker,
  getSticker,
  listStickers,
  updateSticker,
  deleteSticker,
  getPacksWithStickers,
  getStickerByRef,
} from '../services/db/stickers.js';
import {
  getStickersDir,
  writeStickerFile,
  deleteStickerFile,
  deleteStickerPackFiles,
  stickerFilenameFor,
} from '../services/sticker-admin.js';

const router = Router();

/** Big enough for an animated sticker with a transparent background. */
const LARGEST_UPLOAD = 2 * 1024 * 1024;
const PICTURE_TYPES = ['image/png', 'image/webp', 'image/gif'];
/** Animated stickers are cut down to this many pixels across. */
const CROPPED_SIZE = 256;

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
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large (max 2MB).' });
    return res.status(400).json({ error: err.message || 'Upload failed' });
  });
}

const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });
/** Pack names keep only lowercase letters and digits; sticker names keep the underscore too. */
const packName = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9]/g, '');
const stickerName = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9_]/g, '');
const isUniqueClash = (err: unknown) => (err instanceof Error ? err.message : String(err)).includes('UNIQUE');

router.use(authMiddleware);

// ---- Packs ----

router.get('/packs', (_req, res) => res.json(listStickerPacks()));

router.post('/packs', (req, res) => {
  const { name, description, userOnly } = req.body;
  if (!name || typeof name !== 'string') return fail(res, 400, 'Name is required');
  if (getStickerPackByName(name)) return fail(res, 409, 'Pack with this name already exists');
  const pack = createStickerPack({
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
  const pack = getStickerPack(req.params.id);
  if (!pack) return fail(res, 404, 'Pack not found');
  if (name && name !== pack.name && getStickerPackByName(name)) return fail(res, 409, 'Pack with this name already exists');
  updateStickerPack(pack.id, { name: name ? packName(name) : undefined, description, userOnly });
  res.json(getStickerPack(pack.id));
});

/** A pack, its stickers and its folder. */
router.delete('/packs/:id', (req, res) => {
  if (!getStickerPack(req.params.id)) return fail(res, 404, 'Pack not found');
  deleteStickerPackFiles(req.params.id);
  deleteStickerPack(req.params.id);
  res.status(204).send();
});

// ---- Stickers ----

router.get('/', (req, res) => res.json(listStickers(req.query.packId as string | undefined)));

/** Every pack with its stickers, for the picker. */
router.get('/packs-with-stickers', (_req, res) => res.json(getPacksWithStickers()));

/** The sticker a ::pack_name:: means. */
router.get('/lookup', (req, res) => {
  const { pack, name } = req.query;
  if (typeof pack !== 'string' || typeof name !== 'string' || !pack || !name) return fail(res, 400, 'pack and name query params required');
  const sticker = getStickerByRef(pack, name);
  if (!sticker) return fail(res, 404, 'Sticker not found');
  res.json(sticker);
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

/**
 * A new sticker from an uploaded picture. An animated one framed on the phone
 * arrives with its box and is cut here, every frame, before anything is kept.
 * The row goes in before the file is written: a name the pack already holds is
 * refused by the database, and writing first had let a refused upload replace
 * the live picture behind an error, or leave a stray file beside it.
 */
router.post('/', oneFile, async (req, res) => {
  try {
    if (!req.file) return fail(res, 400, 'No file uploaded');
    const { packId, name, aliases } = req.body;
    if (!packId || !name) return fail(res, 400, 'packId and name are required');
    if (!getStickerPack(packId)) return fail(res, 404, 'Pack not found');

    let picture: Buffer = req.file.buffer;
    let type: string = req.file.mimetype;
    const box = cropBoxFrom(req.body);
    if (box) ({ out: picture, mime: type } = await cropEveryFrame(picture, box, CROPPED_SIZE));

    const filename = stickerFilenameFor(name, type);
    const sticker = createSticker({
      id: crypto.randomUUID(),
      packId,
      name: stickerName(name),
      filename,
      aliases: aliasesFrom(aliases),
      createdAt: new Date().toISOString(),
    });
    writeStickerFile(packId, filename, picture);
    res.status(201).json(sticker);
  } catch (err) {
    if (isUniqueClash(err)) return fail(res, 409, 'A sticker with this name already exists in the pack.');
    console.error('[Stickers] Upload failed:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/**
 * Renames a sticker, changes its aliases or description, or (with a file)
 * replaces its picture under a fresh address. A rename onto a name the pack
 * already has is answered by name: fixing typos is this screen's job, and the
 * right spelling is often already taken. The row changes before the new file
 * is written, so a refused rename leaves no file behind.
 */
function editSticker(req: Request, res: Response) {
  const sticker = getSticker(req.params.id as string);
  if (!sticker) return fail(res, 404, 'Sticker not found');
  // A form sends every field as words; a JSON edit sends the list itself.
  let { aliases } = req.body;
  if (typeof aliases === 'string') {
    try { aliases = JSON.parse(aliases); } catch { aliases = undefined; }
  }
  const name = req.body.name ? stickerName(req.body.name) : undefined;
  const filename = req.file ? stickerFilenameFor(name ?? sticker.name, req.file.mimetype) : undefined;
  // What it looks like, for our shelf: left alone when absent, '' clears it.
  const description = typeof req.body?.description === 'string' ? req.body.description : undefined;
  try {
    updateSticker(sticker.id, { name, aliases, filename, description });
  } catch (err) {
    if ((err instanceof Error ? err.message : String(err)).includes('UNIQUE constraint failed')) {
      return fail(res, 409, `This pack already has a sticker called "${name}"`);
    }
    throw err;
  }
  if (req.file && filename) {
    writeStickerFile(sticker.pack_id, filename, req.file.buffer);
    if (filename !== sticker.filename) deleteStickerFile(sticker.pack_id, sticker.filename);
  }
  res.json(getSticker(sticker.id));
}

/**
 * Crops a sticker where it lives, every frame of it. The phone crops a still
 * itself, but a canvas keeps only one frame, so an animated sticker is framed
 * on the phone and cut here, keeping its timing and its loop. The new file is
 * written before the row points at it, since a row pointing at a missing file
 * is worse than leaving the sticker as it was.
 */
router.post('/:id/crop', async (req, res) => {
  const sticker = getSticker(req.params.id);
  if (!sticker) return fail(res, 404, 'Sticker not found');
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((key) => Number(req.body?.[key]));
  if (![x, y, width, height].every(Number.isFinite) || width < 1 || height < 1) return fail(res, 400, 'x, y, width and height are required');
  try {
    const picture = readFileSync(join(getStickersDir(), sticker.pack_id, sticker.filename));
    const { out, mime } = await cropEveryFrame(picture, { x, y, width, height }, CROPPED_SIZE);
    const filename = stickerFilenameFor(sticker.name, mime);
    writeStickerFile(sticker.pack_id, filename, out);
    updateSticker(sticker.id, { filename });
    if (filename !== sticker.filename) deleteStickerFile(sticker.pack_id, sticker.filename);
    res.json(getSticker(sticker.id));
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Crop failed' });
  }
});

router.put('/:id', oneFile, editSticker);
router.patch('/:id', oneFile, editSticker);

router.delete('/:id', (req, res) => {
  const sticker = getSticker(req.params.id);
  if (!sticker) return fail(res, 404, 'Sticker not found');
  deleteStickerFile(sticker.pack_id, sticker.filename);
  deleteSticker(sticker.id);
  res.status(204).send();
});

export default router;
