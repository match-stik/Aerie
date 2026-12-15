// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResetUtc, parseUsageScreen } from './claude-usage-screen.js';

const NOW = new Date('2026-11-30T13:30:00Z');

// The /usage screen as Claude Code 2.1.330 drew it on Nov 30 2026, with some of
// its colour and cursor codes left in (\x1b[2C is two spaces, \x1b[38;5;…m is colour).
const SCREEN = [
  '\x1b[38;5;174m Settings Status   Config   Usage Stats\x1b[39m',
  ' Current session',
  '  █████████▌\x1b[40C19%used',
  '  Resets 3pm (UTC)',
  ' Current week (all models)',
  '  ████████████████████████████████████████▌         81%used',
  '  Resets Dec 1, 12pm (UTC)',
  "  What's contributing to your usage?",
  '  Refeshing usage…',
  '  Estimated cost:         $0.0000',
  ' Current week (Fable)',
  '  ████████                                          16%used',
  '  Resets Dec 1, 11:59am (UTC)',
  '  Usagecredits',
  '  Usage credits are off · /usage-credits to turn them on',
].join('\r\n');

test('the /usage screen reads as three bars with their resets', () => {
  const r = parseUsageScreen(SCREEN, NOW);
  assert.ok(r);
  assert.deepEqual(r.session, { percent: 19, resetsAt: '2026-11-30T15:00:00.000Z' });
  assert.deepEqual(r.week, { percent: 81, resetsAt: '2026-12-01T12:00:00.000Z' });
  assert.deepEqual(r.model, { label: 'Fable', percent: 16, resetsAt: '2026-12-01T11:59:00.000Z' });
  assert.equal(r.creditsOn, false);
});

test('a repainted screen keeps the latest number for each bar', () => {
  const r = parseUsageScreen(`${SCREEN}\r\n Current session\r\n  ██ 23%used\r\n  Resets 3pm (UTC)`, NOW);
  assert.equal(r?.session?.percent, 23);
});

test('a screen with no bars on it is not a reading', () => {
  assert.equal(parseUsageScreen('Do you trust the files in this folder?\r\n❯ Yes, proceed', NOW), null);
});

test('reset times: a bare time already past is tomorrow, a date keeps its year', () => {
  assert.equal(parseResetUtc('9am', NOW), '2026-12-01T09:00:00.000Z');
  assert.equal(parseResetUtc('12am', NOW), '2026-12-01T00:00:00.000Z');
  assert.equal(parseResetUtc('Jan 3, 4:30pm', NOW), '2027-01-03T16:30:00.000Z');
  assert.equal(parseResetUtc('soon', NOW), null);
});

// The screen as Claude Code draws it: each reset line now ends with how far into its window it is.
test('a reset line with the window progress after it still reads its time', () => {
  const now = new Date('2026-12-13T04:49:00Z');
  const r = parseUsageScreen([
    ' Current session',
    '  ███████▌       ┃                                  15%used',
    '  Resets 6:20am (UTC) · 1h 31m of 5h',
    ' Current week (all models)',
    '  ███████████▌                    ┃                 23%used',
    '  Resets Dec 15, 12pm (UTC) · day 5 of 7',
  ].join('\r\n'), now);
  assert.ok(r);
  assert.deepEqual(r.session, { percent: 15, resetsAt: '2026-12-13T06:20:00.000Z' });
  assert.deepEqual(r.week, { percent: 23, resetsAt: '2026-12-15T12:00:00.000Z' });
});
