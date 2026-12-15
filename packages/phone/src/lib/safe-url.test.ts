// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeUrl } from './safe-url.ts';

test('the house, the web, blobs and media data pass', () => {
  for (const u of ['/api/files/abc.png', 'https://cdn.example.com/a.png', 'http://x/y.gif', 'blob:https://h/123', 'data:image/png;base64,AAA', 'data:audio/mpeg;base64,AA', 'pic.png']) {
    assert.equal(safeUrl(u), u);
  }
});

test('script and odd schemes come back empty', () => {
  for (const u of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'vbscript:x', '', null, undefined]) {
    assert.equal(safeUrl(u as string), undefined);
  }
});
