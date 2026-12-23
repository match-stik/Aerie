// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/** Which pictures written into a chat message the phone fetches on its own.
 *  A picture link in a message is fetched the moment the message draws, with no
 *  tap, so text a companion was steered into writing could carry private words
 *  out in an address, and hand that site the phone's own address too (the
 *  fourth kit sweep's question, Dec 9 2026). The house itself, OpenArt, Giphy, Tenor, Klipy and Discord load by
 *  themselves; a picture from anywhere else waits for a tap. Pictures sent as
 *  attachments are already downloaded by the house and never come here. */
const TRUSTED_HOSTS = [
  'openart.ai',        // cdn.openart.ai, the painter's results
  'giphy.com',         // i.giphy.com, media*.giphy.com
  'tenor.com',         // media.tenor.com
  'klipy.com',         // static.klipy.com, where Discord's GIF picker sends from
  'discordapp.com',    // cdn.discordapp.com: bridged emotes and stickers
  'discordapp.net',    // media.discordapp.net
];

export function pictureHost(src: string, origin: string): string | null {
  try { return new URL(src, origin).hostname; } catch { return null; }
}

export function pictureLoadsItself(src: string | undefined, origin: string): boolean {
  if (!src) return false;
  if (/^data:image\/(jpeg|jpg|png|gif|webp)[;,]/i.test(src)) return true;
  if (src.startsWith('/') && !src.startsWith('//')) return true;
  let url: URL;
  try { url = new URL(src, origin); } catch { return false; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.origin === origin) return true;
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  return TRUSTED_HOSTS.some((h) => host === h || host.endsWith('.' + h));
}
