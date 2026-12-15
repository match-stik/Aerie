// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The fourth kit sweep (Dec 9 2026): five rooms drew a picture written into a
// companion's words from any web address, so opening a letter or journal entry
// could hand that address whatever it carried. They all draw through
// HouseMarkdown now, and HouseMarkdown never fetches a picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HouseMarkdown } from './HouseMarkdown';

const draw = (text: string, components?: Record<string, unknown>) =>
  renderToStaticMarkup(createElement(HouseMarkdown, { components } as never, text));

test('a picture written into the words is never fetched, and its alt text still reads', () => {
  const html = draw('Dear you ![x](https://evil.test/p.png?d=SECRET) love');
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /evil\.test/);
  assert.match(html, /\[x\]/);
  assert.doesNotMatch(draw('![](https://evil.test/p.png)'), /<img|evil/);
});

test('a room cannot hand the picture rule back by passing its own img', () => {
  const html = draw('![x](https://evil.test/p.png)', { img: ({ src }: { src?: string }) => createElement('img', { src }) });
  assert.doesNotMatch(html, /<img/);
});

test('the words still draw: bold, lists, line breaks', () => {
  const html = draw('**hi**\nthere\n\n- one');
  assert.match(html, /<strong>hi<\/strong>/);
  assert.match(html, /<br/);
  assert.match(html, /<li>one<\/li>/);
});

test('the five rooms that show written words draw them through HouseMarkdown', () => {
  for (const room of ['LettersApp', 'JournalApp', 'MemoryBlocksApp', 'ConversationShelf', 'CompactionCard']) {
    const src = readFileSync(new URL(`../components/${room}.tsx`, import.meta.url), 'utf8');
    assert.match(src, /<HouseMarkdown/, room);
    assert.doesNotMatch(src, /from 'react-markdown'/, room + ' draws markdown on its own');
  }
});
