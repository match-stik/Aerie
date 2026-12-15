// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describePersonWeather, WEATHER_STALE_MINUTES, type PersonWeather } from './person-weather.js';

const NOW = Date.parse('2026-11-30T11:00:00Z');
const minsAgo = (m: number) => new Date(NOW - m * 60000).toISOString();
const snow: PersonWeather = { temp: 31, code: 73, isDay: false, high: 34, low: 22, word: 'Snow', at: minsAgo(12) };

test('a fresh reading tells the bell their sky in plain words', () => {
  const line = describePersonWeather('Sam', snow, NOW);
  assert.match(line, /measured by their phone 12 minutes ago: 31°F and snow, today's high 34 and low 22, after dark/);
  assert.match(line, /suits this weather/);
});

test('a stale reading says nothing at all', () => {
  assert.equal(describePersonWeather('Sam', { ...snow, at: minsAgo(WEATHER_STALE_MINUTES + 1) }, NOW), '');
  assert.notEqual(describePersonWeather('Sam', { ...snow, at: minsAgo(WEATHER_STALE_MINUTES) }, NOW), '');
});

test('no reading, or a broken stamp, says nothing', () => {
  assert.equal(describePersonWeather('Sam', null, NOW), '');
  assert.equal(describePersonWeather('Sam', { ...snow, at: 'not a date' }, NOW), '');
});

test('a reading without a word or a range still reads cleanly', () => {
  const line = describePersonWeather('Sam', { temp: 88, code: 0, isDay: true, at: minsAgo(1) }, NOW);
  assert.match(line, /1 minute ago: 88°F, daylight\./);
});
