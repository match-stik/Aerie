// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Command Center's money sign is picked in the app and wins over aerie.yaml.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NODE_ENV = 'test';
const { loadConfig } = await import('../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'cc-currency-')), 'none.yaml'));
const { initDb } = await import('./db/init.js');
initDb(':memory:');
const { currencySymbol, setCurrencySymbol } = await import('./cc-currency.js');

test('the house starts on the yaml sign, a pick wins, and only listed signs are taken', () => {
  assert.equal(currencySymbol(), '$');
  assert.equal(setCurrencySymbol('€'), true);
  assert.equal(currencySymbol(), '€');
  assert.equal(setCurrencySymbol('<script>'), false);
  assert.equal(setCurrencySymbol(5), false);
  assert.equal(currencySymbol(), '€');
});
