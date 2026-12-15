// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The time readings, pinned at one moment in a few zones that disagree about
// it, including one ahead of UTC by a half hour and one that keeps no summer time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  todayLocal, localTimeStr, localClock12, localDateStr, localDateFull,
  localStamp, localFullStr, localHour, localMinute, offsetMinutes,
} from './time.js';

const AT = new Date('2026-12-15T07:51:07Z');

test('every reading of one moment in Chicago', () => {
  const tz = 'America/Chicago';
  assert.equal(todayLocal(tz, AT), '2026-12-15');
  assert.equal(localTimeStr(tz, AT), '01:51');
  assert.equal(localClock12(tz, AT), '1:51 AM');
  assert.equal(localDateStr(tz, AT), 'Tuesday, 15 Dec');
  assert.equal(localDateFull(tz, AT), 'Tuesday, December 15, 2026');
  assert.equal(localStamp(tz, AT), 'Tue 15 Dec, 1:51 AM');
  assert.equal(localFullStr(tz, AT), '15/12/2026, 01:51:07');
  assert.equal(localHour(tz, AT), 1);
  assert.equal(localMinute(tz, AT), 51);
  assert.equal(offsetMinutes(tz, AT), -360);
});

test('the same moment is a different day and hour elsewhere', () => {
  assert.equal(todayLocal('Pacific/Honolulu', AT), '2026-12-14');
  assert.equal(localStamp('Asia/Kolkata', AT), 'Tue 15 Dec, 1:21 PM');
  assert.equal(offsetMinutes('Asia/Kolkata', AT), 330);
  assert.equal(offsetMinutes('America/Chicago', new Date('2026-07-01T12:00:00Z')), -300);
});

test('with no moment given, it reads the clock now', () => {
  const before = Date.now();
  const hour = localHour('UTC');
  assert.equal(hour, new Date(before).getUTCHours() === hour ? hour : new Date().getUTCHours());
  assert.match(todayLocal('UTC'), /^\d{4}-\d{2}-\d{2}$/);
});
