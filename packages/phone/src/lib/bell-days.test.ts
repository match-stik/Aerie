// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cronDays, daysField, daysLabel, timeDaysToCron } from './bell-days';

test('a weekdays bell keeps its weekdays when its time changes', () => {
  const days = cronDays('45 17 * * 1-5');
  assert.deepEqual([...days!].sort(), [1, 2, 3, 4, 5]);
  assert.equal(timeDaysToCron('18:30', days), '30 18 * * 1-5');
});

test('every day, weekends and lists read and write back', () => {
  assert.equal(cronDays('0 21 * * *')!.size, 7);
  assert.equal(daysField(new Set([0, 1, 2, 3, 4, 5, 6])), '*');
  assert.equal(daysField(new Set([0, 6])), '0,6');
  assert.equal(daysField(new Set([1, 3, 5])), '1,3,5');
  assert.equal(daysField(new Set([1, 2, 4])), '1,2,4');
  assert.equal(daysField(new Set([5, 6, 0])), '0,5,6');
  assert.deepEqual([...cronDays('0 9 * * 0,6')!].sort(), [0, 6]);
  assert.deepEqual([...cronDays('0 9 * * 7')!], [0]);
});

test('the days in words', () => {
  assert.equal(daysLabel('0 21 * * *'), 'Every day');
  assert.equal(daysLabel('45 17 * * 1-5'), 'Weekdays');
  assert.equal(daysLabel('0 9 * * 0,6'), 'Weekends');
  assert.equal(daysLabel('0 9 * * 1,3,5'), 'Mon, Wed, Fri');
  assert.equal(daysLabel('0 9 * * 0,1'), 'Mon, Sun');
});

test('a day field the page cannot show is kept as it was', () => {
  assert.equal(cronDays('0 9 * * */2'), null);
  assert.equal(timeDaysToCron('10:00', null, '*/2'), '0 10 * * */2');
});
