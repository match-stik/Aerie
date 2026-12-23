// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import { noticeFor, withGifPictures } from './message-words.js';
import { MessageDebouncer } from './debouncer.js';

// The real shapes, read back off Discord: a join is type 7 and a
// boost to level one is type 9, both with empty content and no embeds.
const gif = {
  url: 'https://klipy.com/gifs/gritito',
  title: 'Gritito: White Kitten Meowing',
  thumbnail: { url: 'https://static.klipy.com/ii/9/4f/ad/nhuF1MrI.webp' },
  data: { type: 'gifv' },
};
const PICTURE = '![GIF: Gritito: White Kitten Meowing](https://static.klipy.com/ii/9/4f/ad/nhuF1MrI.webp)';

test('a join and a boost say so instead of arriving empty', () => {
  assert.equal(noticeFor({ type: 7, content: '' }), '*just joined the server*');
  assert.equal(noticeFor({ type: 9, content: '' }), '*just boosted the server, and it reached level 1*');
});

test('a message somebody typed is not a notice', () => {
  assert.equal(noticeFor({ type: 0, content: 'hi' }), null);
  assert.equal(noticeFor({ type: 19, content: 'a reply' }), null);
});

test('a GIF link becomes its picture, and the words around it stay', () => {
  assert.equal(withGifPictures(gif.url, [gif]), PICTURE);
  assert.equal(withGifPictures(`look ${gif.url} hehe`, [gif]), `look ${PICTURE} hehe`);
});

test('no embed yet, a longer link, or another site: the link is left alone', () => {
  assert.equal(withGifPictures(gif.url, []), gif.url);
  assert.equal(withGifPictures(gif.url + '-2', [gif]), gif.url + '-2');
  const elsewhere = { ...gif, thumbnail: { url: 'https://evil.test/p.webp?d=SECRET' } };
  assert.equal(withGifPictures(gif.url, [elsewhere]), gif.url);
});

test('a title cannot break out of the picture', () => {
  const out = withGifPictures(gif.url, [{ ...gif, title: 'a](https://evil.test) [b' }]);
  assert.equal(out, '![GIF: a (https://evil.test) b](https://static.klipy.com/ii/9/4f/ad/nhuF1MrI.webp)');
});

test('the batch handed on carries the words', async () => {
  const d = new MessageDebouncer();
  const got: string[] = [];
  d.onBatch(async (b) => { got.push(b.combinedContent); });
  const base = { channelId: 'c', guildId: 'g', cleanContent: '', attachments: { size: 1 } };
  d.add({ ...base, author: { id: 'a' }, type: 7, content: '', embeds: [] } as never);
  d.add({ ...base, author: { id: 'b' }, type: 0, content: gif.url, cleanContent: gif.url, embeds: [gif] } as never);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(got, ['*just joined the server*', PICTURE]);
  d.destroy();
});
