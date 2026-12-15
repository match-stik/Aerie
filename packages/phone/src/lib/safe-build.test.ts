// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { whatIsMissing } from '../../scripts/safe-build.mjs';

test('a build only takes the live app\'s place with a page and its code in it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'safe-build-'));
  assert.deepEqual(whatIsMissing(folder), ['index.html', 'assets/*.js'], 'an empty folder is missing both');
  writeFileSync(join(folder, 'index.html'), '');
  mkdirSync(join(folder, 'assets'));
  assert.deepEqual(whatIsMissing(folder), ['index.html', 'assets/*.js'], 'an empty page and no code is still missing both');
  writeFileSync(join(folder, 'index.html'), '<!doctype html>');
  writeFileSync(join(folder, 'assets', 'index.js'), 'x');
  assert.deepEqual(whatIsMissing(folder), []);
});
