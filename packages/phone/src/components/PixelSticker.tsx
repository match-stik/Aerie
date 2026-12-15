// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { safeUrl } from '../lib/safe-url';
// Stickers from the `pixel` pack are true pixel art: drawn at their own size,
// one picture pixel per screen point, with hard square pixels, because the
// ordinary sticker path stretches them to a set height and lets the browser
// smooth them.
export const PIXEL_PACK_PREFIX = 'pixel_';
export const PIXEL_MAX = 200;

export function isPixelSticker(ref: string | undefined | null): boolean {
  return !!ref && ref.startsWith(PIXEL_PACK_PREFIX);
}

export function pixelScale(w: number, h: number, max = PIXEL_MAX): number {
  const big = Math.max(w, h);
  if (!big) return 1;
  return Math.max(1, Math.floor(max / big));
}

export function PixelSticker({ src, alt }: { src: string; alt: string }) {
  // No state on purpose. ReactMarkdown builds its components fresh on every
  // render, so a tap on the bubble remounts this picture; a size kept in state
  // started over hidden each time and the stickers blinked out and the bubble
  // collapsed. At their own size the browser
  // already knows how big to draw them.
  return (
    <img
      src={safeUrl(src)}
      alt={alt}
      referrerPolicy="no-referrer"
      className="!inline-block !my-0 align-bottom w-auto"
      style={{ imageRendering: 'pixelated', maxWidth: '100%' }}
    />
  );
}
