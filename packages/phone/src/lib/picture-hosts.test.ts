// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pictureLoadsItself } from './picture-hosts';

const HOUSE = 'https://house.example';

test('the house, OpenArt, Giphy, Tenor and Discord load by themselves', () => {
  for (const src of [
    '/api/studio/gallery/img.png', '/stickers/pack/a.png', 'https://house.example/api/files/x.png',
    'https://cdn.openart.ai/a.png', 'https://i.giphy.com/x.gif', 'https://media2.giphy.com/x.gif',
    'https://media.tenor.com/x.gif', 'https://static.klipy.com/ii/a/x.webp', 'https://cdn.discordapp.com/emojis/1.png', 'https://media.discordapp.net/x.png',
    'data:image/png;base64,AAAA',
  ]) assert.equal(pictureLoadsItself(src, HOUSE), true, src);
});

test('anything else waits for a tap', () => {
  for (const src of [
    'https://evil.test/p.png?d=SECRET', 'http://cdn.openart.ai/a.png', 'https://openart.ai.evil.test/a.png',
    'https://notgiphy.com/x.gif', 'https://klipy.com.evil.test/x.webp', '//evil.test/p.png', 'javascript:alert(1)', 'data:text/html,hi', 'http://house.example.evil/x.png', '',
  ]) assert.equal(pictureLoadsItself(src, HOUSE), false, src);
  assert.equal(pictureLoadsItself(undefined, HOUSE), false);
});

test('chat asks the list before drawing any picture written into a message', async () => {
  const { readFileSync } = await import('node:fs');
  const bubble = readFileSync(new URL('../components/MessageBubble.tsx', import.meta.url), 'utf8');
  assert.match(bubble, /if \(pictureLoadsItself\(safeSrc, here\)\) return picture\(\);/);
  assert.match(bubble, /<TapPicture host=/);
  assert.match(bubble, /alt\?\.startsWith\('sticker:'\) && src && pictureLoadsItself\(src, here\)/);
  assert.match(bubble, /demoji-big:'\)\) && src && pictureLoadsItself\(src, here\)/);
  const segments = readFileSync(new URL('../components/MessageSegments.tsx', import.meta.url), 'utf8');
  assert.match(segments, /alt\?\.startsWith\('sticker:'\) && src && pictureLoadsItself\(src,/);
});

test('the tap card names the site and draws no picture until tapped', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { TapPicture } = await import('../components/TapPicture');
  const html = renderToStaticMarkup(createElement(TapPicture, { host: 'evil.test', children: () => createElement('img', { src: 'https://evil.test/p.png' }) }));
  assert.match(html, /Picture from evil\.test/);
  assert.doesNotMatch(html, /<img/);
});
