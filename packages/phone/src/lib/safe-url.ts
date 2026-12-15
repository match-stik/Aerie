// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// One check for every address the app puts into a picture, a video, a link or a new tab that came from
// somewhere else (a message, an avatar, an emoji, the gallery). Only the kinds of address a picture or a
// download can honestly be are let through: the house's own paths, http and https, a blob the page made
// itself, and data: pictures, sounds and videos. Anything else (javascript:, file:, an odd scheme) comes back
// empty, so it draws nothing instead of doing something. Asked for after GitHub's code scanning flagged
// these places.

const DATA_MEDIA = /^data:(image|audio|video)\//i;

export function safeUrl(u: string | null | undefined): string | undefined {
  if (typeof u !== 'string') return undefined;
  const s = u.trim();
  if (!s) return undefined;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (DATA_MEDIA.test(s)) return s;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  if (!scheme) return s; // a relative address like "foo.png"
  const p = scheme[1].toLowerCase();
  return p === 'http' || p === 'https' || p === 'blob' ? s : undefined;
}
