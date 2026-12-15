// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { Router } from 'express';
import { fileIdsInUse } from '../../services/file-references.js';
import multer from 'multer';
import { basename } from 'path';
import { getDb } from '../../services/db.js';
import { saveFile, deleteFile, listFiles } from '../../services/files.js';
import { fileThumbnail } from '../../services/image-gen.js';
import { keepFiles } from '../../services/file-keep.js';
import { shelveFile, restoreFile, dropShelved, listShelf, shelvedPath, SHELF_DAYS } from '../../services/file-shelf.js';
import rateLimit from 'express-rate-limit';

const router = Router();

// --- File upload/download ---

const upload = multer({
  storage: multer.memoryStorage(),
  // 95 MB: a phone screen
  // recording fits, and it stays under the 100 MB a request may carry through Cloudflare to the house's front door.
  limits: { fileSize: 95 * 1024 * 1024 },
});

const uploadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: 'Too many uploads, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: false },
});

// File upload
router.post('/files', uploadRateLimiter, upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file provided' });
      return;
    }

    // Security: sanitize filename (basename + character filter + length cap)
    const rawName = req.file.originalname || 'unnamed';
    const safeName = basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 255);
    // The same bytes sent twice (a picture re-picked after a refresh) come back
    // as the copy already stored, so the first pick is not left an orphan.
    const fileMeta = saveFile(req.file.buffer, safeName, req.file.mimetype, undefined, { reuseIdentical: true });
    // An Inbox drop is something they handed us on purpose: kept, whatever names it.
    if ((req.body as { keep?: string } | undefined)?.keep === '1') keepFiles([fileMeta.fileId]);
    res.json(fileMeta);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Upload failed';
    console.error('File upload error:', msg);
    res.status(400).json({ error: msg });
  }
});


// Clear unused: every file fileIdsInUse() does not name goes onto the holding
// shelf rather than being deleted.
// It is out of the house at once, stays on the shelf to look at and put back,
// and goes for good after SHELF_DAYS.
router.post('/files/clean-orphans', (req, res) => {
  try {
    const files = listFiles();
    const db = getDb();
    const usedFileIds = fileIdsInUse(db);
    const now = new Date();

    let shelved = 0;
    for (const f of files) {
      if (!usedFileIds.has(f.fileId)) {
        if (shelveFile(f.fileId, now)) shelved++;
      }
    }
    res.json({ success: true, shelved, deleted: 0, days: SHELF_DAYS });
  } catch (err) {
    console.error('Error shelving unused files:', err);
    res.status(500).json({ error: 'Failed to clear unused files' });
  }
});

// The holding shelf: what is on it, a look at one, put one back, let one go now.
router.get('/files/shelf', (_req, res) => {
  try {
    const items = listShelf();
    res.json({ items, days: SHELF_DAYS, totalSize: items.reduce((n, i) => n + i.size, 0) });
  } catch (err) {
    console.error('Error listing the shelf:', err);
    res.status(500).json({ error: 'Failed to list the shelf' });
  }
});

router.get('/files/shelf/:id/raw', async (req, res) => {
  try {
    const found = shelvedPath(req.params.id);
    if (!found) { res.status(404).json({ error: 'Not on the shelf' }); return; }
    res.setHeader('Cache-Control', 'private, max-age=300');
    // ?w= gives a small copy for the shelf's rows, the same as /api/files.
    const thumbnail = await fileThumbnail({ path: found.path, filename: found.path }, req.query?.w);
    if (thumbnail) { res.setHeader('Content-Type', 'image/webp'); res.sendFile(thumbnail); return; }
    res.sendFile(found.path);
  } catch (err) {
    console.error('Error serving a shelved file:', err);
    res.status(500).json({ error: 'Failed to serve that file' });
  }
});

router.post('/files/shelf/restore', (req, res) => {
  const ids = (req.body as { ids?: unknown }).ids;
  if (!Array.isArray(ids) || ids.length === 0) { res.status(400).json({ error: 'ids[] required' }); return; }
  let restored = 0;
  const back: string[] = [];
  for (const id of ids) if (typeof id === 'string' && restoreFile(id)) { restored++; back.push(id); }
  // Putting one back is saying they want it, so the next Clear unused leaves it.
  keepFiles(back);
  res.json({ success: true, restored });
});

router.post('/files/shelf/drop', (req, res) => {
  const ids = (req.body as { ids?: unknown }).ids;
  if (!Array.isArray(ids) || ids.length === 0) { res.status(400).json({ error: 'ids[] required' }); return; }
  let dropped = 0;
  for (const id of ids) if (typeof id === 'string' && dropShelved(id)) dropped++;
  res.json({ success: true, dropped });
});

// Bulk delete a list of file ids in one request.
router.post('/files/bulk-delete', (req, res) => {
  try {
    const ids = (req.body as { ids?: string[] }).ids;
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ error: 'ids[] required' });
      return;
    }
    let deleted = 0;
    for (const id of ids) {
      if (typeof id === 'string' && deleteFile(id)) deleted++;
    }
    res.json({ success: true, deleted });
  } catch (err) {
    console.error('Error bulk-deleting files:', err);
    res.status(500).json({ error: 'Failed to bulk delete' });
  }
});

// Delete a file
router.delete('/files/:id', (req, res) => {
  try {
    const deleted = deleteFile(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting file:', error);
    res.status(500).json({ error: 'Failed to delete file' });
  }
});

export default router;
