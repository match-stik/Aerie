// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Where sticker pictures live on disk: data/stickers/<pack id>/<file>. The
// database says which file a sticker is; this file only reads and writes them.

import { existsSync, mkdirSync, writeFileSync, unlinkSync, rmSync, readdirSync } from 'fs';
import { join, basename, extname } from 'path';
import { PROJECT_ROOT } from '../config.js';

const STICKERS_DIR = join(PROJECT_ROOT, 'data/stickers');
const PICTURE_EXTENSIONS = ['.png', '.webp', '.gif'];
const FILENAME_LONGEST = 100;

/** Makes the folder when it isn't there yet. */
function folder(path: string): string {
  if (!existsSync(path)) mkdirSync(path, { recursive: true });
  return path;
}

export function ensureStickersDir(): void {
  folder(STICKERS_DIR);
}

/** A pack's folder, made when needed. */
export function ensurePackDir(packId: string): string {
  return folder(join(STICKERS_DIR, packId));
}

export function getStickersDir(): string {
  return folder(STICKERS_DIR);
}

/** A file name with no folder in it, only letters, digits, dot, dash and underscore, at most 100 characters. */
export function sanitizeStickerFilename(name: string): string {
  return basename(name).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, FILENAME_LONGEST);
}

/** The extension for a picture's type: WebP and GIF keep theirs, anything else is saved as PNG. */
export function extForSticker(mimetype: string): string {
  if (mimetype === 'image/webp') return '.webp';
  if (mimetype === 'image/gif') return '.gif';
  return '.png';
}

/**
 * A sticker's file name: its name, then a version token, then the extension.
 *
 * The token is there on every file, new or replaced, because a sticker's
 * address is built straight from its file name. A new picture under a name
 * that was used before would otherwise sit at the old address, and every cache
 * on the way (the browser, the phone's own index, any proxy) would keep
 * showing the old drawing. Uploads didn't get a token at first, so deleting a
 * sticker and uploading it again, the only way then to change a picture,
 * changed nothing on the screen. A new token is a new address.
 */
export function stickerFilenameFor(
  name: string,
  mimetype: string,
  version: string = Date.now().toString(36),
): string {
  return `${sanitizeStickerFilename(name)}-${version}${extForSticker(mimetype)}`;
}

/** Saves a picture into its pack's folder; the name it was saved under. */
export function writeStickerFile(packId: string, filename: string, buffer: Buffer): string {
  const saved = sanitizeStickerFilename(filename);
  writeFileSync(join(ensurePackDir(packId), saved), buffer);
  return saved;
}

/** Removes one picture; whether there was one. */
export function deleteStickerFile(packId: string, filename: string): boolean {
  const path = join(STICKERS_DIR, packId, filename);
  if (!existsSync(path)) return false;
  unlinkSync(path);
  return true;
}

/** Removes a pack's whole folder; whether there was one. */
export function deleteStickerPackFiles(packId: string): boolean {
  const path = join(STICKERS_DIR, packId);
  if (!existsSync(path)) return false;
  rmSync(path, { recursive: true, force: true });
  return true;
}

/** The picture files in a pack's folder. */
export function listPackFiles(packId: string): string[] {
  const path = join(STICKERS_DIR, packId);
  if (!existsSync(path)) return [];
  return readdirSync(path).filter((file) => PICTURE_EXTENSIONS.includes(extname(file).toLowerCase()));
}
