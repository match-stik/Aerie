// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The tidy-up card sits on the Cortex dashboard and only ever settles a pair
// when a button is pressed, read as source like journal-live.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the Cortex dashboard shows the nightly tidy-up', () => {
  const app = read('./CortexApp.tsx');
  assert.match(app, /import \{ CortexTidy \} from '\.\/CortexTidy'/);
  assert.match(app, /<CortexTidy themeConfig=\{themeConfig\} themeMode=\{themeMode\} \/>/);
});

test('a pair is settled only by a press, through the house', () => {
  const card = read('./CortexTidy.tsx');
  assert.match(card, /apiFetch\('\/api\/cortex\/tidy'\)/);
  assert.match(card, /onClick=\{\(\) => settle\(p\.id, 'keep_newer'\)\}/);
  assert.match(card, /onClick=\{\(\) => settle\(p\.id, 'keep_both'\)\}/);
  assert.match(card, /min-h-\[36px\]/, 'buttons big enough to tap on the phone');
});
