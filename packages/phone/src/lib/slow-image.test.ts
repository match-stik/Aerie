// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { slowImageDetail, SLOW_MS } from './slow-image.ts';

test('a fast picture says nothing', () => {
  assert.equal(slowImageDetail({ kind: 'sticker', src: '/stickers/a/b.webp', mountedAt: 0, shownAt: SLOW_MS - 1 }), null);
});

test('a slow picture is split into waiting, downloading and showing, with the path and no host', () => {
  const d = slowImageDetail({
    kind: 'picture', src: 'https://house.example/api/files/abc?w=768', mountedAt: 1000, shownAt: 6000,
    entry: { startTime: 3000, duration: 1500, responseEnd: 4500 },
    connection: { effectiveType: '3g', rtt: 400, downlink: 1.2 }, hidden: 'visible', width: 768,
  });
  assert.deepEqual(d, {
    kind: 'picture', ms: 5000, waitedBeforeAsking: 2000, download: 1500, afterArriving: 1500,
    net: '3g', rtt: 400, downlink: 1.2, hidden: 'visible', w: 768, path: '/api/files/abc?w=768',
  });
});

test('with no timing entry it says so rather than guessing', () => {
  const d = slowImageDetail({ kind: 'sticker', src: '/stickers/a/b.webp', mountedAt: 0, shownAt: 3000 });
  assert.equal(d?.timing, 'none (likely from the cache)');
});
