// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdForPendingRelaunch } from './relaunch-hold.js';

const base = { replyTimeoutMs: 300_000, workingMaxMs: 1_200_000 };

test('a retry scheduled four seconds after the window would close holds the turn past it', () => {
  const start = 0;
  const r = holdForPendingRelaunch({ ...base, now: 1_000, deadline: start + 300_000, turnStartedAt: start, relaunchAt: 304_000, heldFor: 0 });
  assert.equal(r.deadline, 604_000);
  assert.equal(r.heldFor, 304_000);
});

test('no pending relaunch leaves the window alone', () => {
  const r = holdForPendingRelaunch({ ...base, now: 1_000, deadline: 300_000, turnStartedAt: 0, relaunchAt: 0, heldFor: 0 });
  assert.deepEqual(r, { deadline: 300_000, heldFor: 0 });
});

test('a second relaunch after the first one failed is not waited on', () => {
  const r = holdForPendingRelaunch({ ...base, now: 610_000, deadline: 604_000, turnStartedAt: 0, relaunchAt: 910_000, heldFor: 304_000 });
  assert.deepEqual(r, { deadline: 604_000, heldFor: 304_000 });
});

test('the hold never runs past the per-turn cap', () => {
  const r = holdForPendingRelaunch({ ...base, now: 1_000, deadline: 300_000, turnStartedAt: 0, relaunchAt: 1_100_000, heldFor: 0 });
  assert.equal(r.deadline, 1_200_000);
});

test('a relaunch time already in the past is not a pending relaunch', () => {
  const r = holdForPendingRelaunch({ ...base, now: 500_000, deadline: 300_000, turnStartedAt: 0, relaunchAt: 400_000, heldFor: 0 });
  assert.deepEqual(r, { deadline: 300_000, heldFor: 0 });
});
