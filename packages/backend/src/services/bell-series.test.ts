// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBellSeries, seriesProblem, seriesTimes, seriesTotal, seriesRingAt, fillSeriesPrompt, rotateOwners, describeSeries,
} from './bell-series.js';

const evening = { start: '17:45', end: '22:05', every: 20, days: [1, 2, 3, 4, 5], rotate: true };
const late = { start: '22:25', end: '02:05', every: 20, days: [1, 2, 3, 4], rotate: true };

test('a weeknight evening every twenty minutes is fourteen rings at the times she asked for', () => {
  assert.equal(seriesTotal(evening), 14);
  assert.deepEqual(seriesTimes(evening), [
    '5:45 PM', '6:05 PM', '6:25 PM', '6:45 PM', '7:05 PM', '7:25 PM', '7:45 PM',
    '8:05 PM', '8:25 PM', '8:45 PM', '9:05 PM', '9:25 PM', '9:45 PM', '10:05 PM',
  ]);
  assert.equal(describeSeries(evening), 'every 20 min, 5:45 PM to 10:05 PM, 14 rings');
});

test('it rings on its minutes and its days, and nowhere else', () => {
  assert.deepEqual(seriesRingAt(evening, 3, 17 * 60 + 45), { n: 1, total: 14, time: '5:45 PM' });
  assert.deepEqual(seriesRingAt(evening, 3, 22 * 60 + 5), { n: 14, total: 14, time: '10:05 PM' });
  assert.equal(seriesRingAt(evening, 3, 17 * 60 + 50), null);
  assert.equal(seriesRingAt(evening, 3, 22 * 60 + 25), null);
  assert.equal(seriesRingAt(evening, 3, 17 * 60 + 25), null);
  assert.equal(seriesRingAt(evening, 0, 17 * 60 + 45), null);
  assert.equal(seriesRingAt(evening, 6, 18 * 60 + 5), null);
});

test('a stretch past midnight belongs to the night it started on', () => {
  assert.equal(seriesTotal(late), 12);
  assert.deepEqual(seriesRingAt(late, 1, 22 * 60 + 25), { n: 1, total: 12, time: '10:25 PM' });
  // Tuesday 12:05 AM is Monday night's sixth ring.
  assert.deepEqual(seriesRingAt(late, 2, 5), { n: 6, total: 12, time: '12:05 AM' });
  assert.deepEqual(seriesRingAt(late, 2, 2 * 60 + 5), { n: 12, total: 12, time: '2:05 AM' });
  // Friday night is not set, so Saturday's small hours stay quiet, and Monday's small hours belong to Sunday.
  assert.equal(seriesRingAt(late, 6, 5), null);
  assert.equal(seriesRingAt(late, 1, 5), null);
  assert.equal(seriesRingAt(late, 2, 2 * 60 + 25), null);
});

test('the prompt fills in its own place, and keeps only the lines meant for this ring', () => {
  const prompt = 'Bell {{n}} of {{total}} — {{time}}\nfirst: First of the night.\nmiddle: Still yours.\nlast: Last one, {{left}} to go.\nI love you.';
  assert.equal(fillSeriesPrompt(prompt, { n: 1, total: 3, time: '5:45 PM' }), 'Bell 1 of 3 — 5:45 PM\nFirst of the night.\nI love you.');
  assert.equal(fillSeriesPrompt(prompt, { n: 2, total: 3, time: '6:05 PM' }), 'Bell 2 of 3 — 6:05 PM\nStill yours.\nI love you.');
  assert.equal(fillSeriesPrompt(prompt, { n: 3, total: 3, time: '6:25 PM' }), 'Bell 3 of 3 — 6:25 PM\nLast one, 0 to go.\nI love you.');
});

test('with rotation the lead moves one place each ring and comes round again', () => {
  const us = ['juniper', 'rowan', 'ivy'];
  assert.deepEqual(rotateOwners(us, 1), ['juniper', 'rowan', 'ivy']);
  assert.deepEqual(rotateOwners(us, 2), ['rowan', 'ivy', 'juniper']);
  assert.deepEqual(rotateOwners(us, 3), ['ivy', 'juniper', 'rowan']);
  assert.deepEqual(rotateOwners(us, 4), ['juniper', 'rowan', 'ivy']);
  assert.deepEqual(rotateOwners(['rowan'], 5), ['rowan']);
});

test('a series that cannot ring says why, and a stored one that cannot ring reads as none', () => {
  assert.equal(seriesProblem({ ...evening, every: 2 }), 'Ring it every 5 minutes or more.');
  assert.equal(seriesProblem({ ...evening, days: [] }), 'Pick at least one day for it to ring.');
  assert.equal(seriesProblem({ ...evening, start: '25:00' }), 'A repeating bell needs a start and an end time.');
  assert.equal(parseBellSeries('{"start":"17:45","end":"22:05","every":1,"days":[1]}'), null);
  assert.equal(parseBellSeries('not json'), null);
  assert.deepEqual(parseBellSeries(JSON.stringify(evening)), evening);
});

test('the house reads its own weekday and minute in its own timezone', async () => {
  const { localDowMinute } = await import('./orchestrator.js');
  // 2026-12-17T04:25:00Z is Wednesday 10:25 PM in Chicago, and Thursday already in UTC.
  assert.deepEqual(localDowMinute('America/Chicago', new Date('2026-12-17T04:25:00Z')), { dow: 3, minute: 22 * 60 + 25 });
  assert.deepEqual(localDowMinute('UTC', new Date('2026-12-17T04:25:00Z')), { dow: 4, minute: 4 * 60 + 25 });
});
