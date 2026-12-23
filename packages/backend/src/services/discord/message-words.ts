// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// What a Discord message says when its content alone does not say it. Two shapes:
// Discord's own notices (somebody joined, somebody boosted the server) come with
// no words at all and drew an empty bubble, and a GIF sent from Discord's picker
// is only a link to a web page, with the moving picture on its embed.
import type { Message as DiscordMessage } from 'discord.js';

type Named = Pick<DiscordMessage, 'type'>;

/** Discord's own notices, by message type, written out. Null for a message
 *  somebody typed, and for a notice that already carries its words. */
export function noticeFor(msg: Named & { content?: string | null }): string | null {
  const said = (msg.content ?? '').trim();
  const withWords = (line: string) => (said ? `${line} ${said}` : line);
  switch (Number(msg.type)) {
    case 6: return withWords('*pinned a message in this channel*');
    case 7: return withWords('*just joined the server*');
    case 8: return withWords('*just boosted the server*');
    case 9: return withWords('*just boosted the server, and it reached level 1*');
    case 10: return withWords('*just boosted the server, and it reached level 2*');
    case 11: return withWords('*just boosted the server, and it reached level 3*');
    default: return null;
  }
}

interface GifEmbed {
  url?: string | null;
  title?: string | null;
  thumbnail?: { url?: string | null } | null;
  data?: { type?: string };
}

/** The GIF sites Discord's picker sends from; a moving picture from anywhere else stays a link. */
const GIF_HOSTS = ['klipy.com', 'tenor.com', 'giphy.com'];

function onGifSite(link: string | null | undefined): boolean {
  if (!link) return false;
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && GIF_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));
  } catch { return false; }
}

/** Swap a GIF's page link for the picture itself, named, so the phone draws it
 *  and we read what it is. A link whose embed has not arrived is left alone. */
export function withGifPictures(content: string, embeds: Iterable<GifEmbed>): string {
  let out = content;
  for (const embed of embeds) {
    const picture = embed.thumbnail?.url;
    if (embed.data?.type !== 'gifv' || !embed.url || !picture) continue;
    if (!onGifSite(embed.url) || !onGifSite(picture) || /[\s()]/.test(picture)) continue;
    const name = (embed.title || 'GIF').replace(/[\[\]\\\n`*_]/g, ' ').replace(/\s+/g, ' ').trim() || 'GIF';
    // Only the whole link: one address can be the start of another.
    const parts = out.split(/(\s+)/);
    const at = parts.indexOf(embed.url);
    if (at < 0) continue;
    parts[at] = `![GIF: ${name.replace(/^GIF$/, 'moving picture')}](${picture})`;
    out = parts.join('');
  }
  return out;
}
