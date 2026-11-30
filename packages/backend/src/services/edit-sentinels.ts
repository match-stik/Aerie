// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * An edited message's text without the picture and file markers its own
 * attachments already draw. The phone shows a message's attachments by adding
 * [IMG]:/[FILE:]/[VIDEO]: markers after its text; an edit box seeded from that
 * text handed them back on save, so every edit stored one more copy and the
 * picture showed once more each time. The attachments stay in the message's own record either way.
 */
export function withoutOwnAttachmentMarkers(content: string, metadata: unknown): string {
  const atts = metadata && typeof metadata === 'object' ? (metadata as { attachments?: unknown }).attachments : undefined;
  const urls = (Array.isArray(atts) ? atts : [])
    .map((a) => (a && typeof a === 'object' ? (a as { url?: unknown }).url : undefined))
    .filter((u): u is string => typeof u === 'string' && u.length > 0);
  let out = content;
  for (const url of urls) {
    // Every copy of a marker for this url, whatever kind it is.
    const escaped = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\s*\\[(?:IMG|VIDEO|FILE:[^\\]]*)\\]:\\s*${escaped}`, 'g'), '');
  }
  return out.trim();
}
