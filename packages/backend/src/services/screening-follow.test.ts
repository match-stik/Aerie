// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { followAction, MAX_ACTIONABLE_AGE_MS, type ScreeningView } from './screening-follow.js';
import type { MediaSessionReading } from './db/media-session.js';

const reading = (over: Partial<MediaSessionReading> = {}): MediaSessionReading => ({
  id: 'r', package: 'com.hulu.plus', state: 'paused', reportsPosition: true,
  positionMs: 633_000, livePositionMs: 633_000, durationMs: null, speed: 1,
  title: null, receivedAtMs: 0, ...over,
});
const screening = (over: Partial<ScreeningView> = {}): ScreeningView =>
  ({ status: 'playing', followPackage: 'com.hulu.plus', ...over });

test('a paused reading is the truth and becomes the anchor', () => {
  // Measured on a real phone: playing said 28:08, and the instant playback paused it
  // said 22:43. The pause is the only honest number the player publishes.
  const a = followAction(reading({ positionMs: 1_363_850 }), screening(), 1_000);
  assert.equal(a.kind, 'anchor');
  assert.equal(a.kind === 'anchor' && a.positionMs, 1_363_850);
});

test('a PLAYING reading that cannot be checked never moves the position, because it counts adverts', () => {
  const a = followAction(reading({ state: 'playing' }), screening({ status: 'paused' }), 1_000);
  assert.equal(a.kind, 'resume', 'should start the clock');
  assert.ok(!('positionMs' in a), 'must not carry a position');
});

test('already running with their person is left alone', () => {
  assert.equal(followAction(reading({ state: 'playing' }), screening({ status: 'playing' }), 1_000).kind, 'none');
});

test('ANOTHER APP IS A DIFFERENT EVENING — a song must never move the episode', () => {
  const a = followAction(reading({ package: 'com.spotify.music' }), screening(), 1_000);
  assert.equal(a.kind, 'none');
});

test('with nothing followed yet, the first reading is allowed to anchor', () => {
  const a = followAction(reading(), screening({ followPackage: null }), 1_000);
  assert.equal(a.kind, 'anchor');
});

test('a stale reading describes the past, not the present', () => {
  assert.equal(followAction(reading(), screening(), MAX_ACTIONABLE_AGE_MS).kind, 'anchor');
  assert.equal(followAction(reading(), screening(), MAX_ACTIONABLE_AGE_MS + 1).kind, 'none');
});

test('a player that will not say where it is changes nothing', () => {
  assert.equal(followAction(reading({ reportsPosition: false }), screening(), 1_000).kind, 'none');
  assert.equal(followAction(reading({ positionMs: -1 }), screening(), 1_000).kind, 'none');
});

test('nothing loaded means nothing to follow', () => {
  assert.equal(followAction(reading(), null, 1_000).kind, 'none');
  assert.equal(followAction(null, screening(), 1_000).kind, 'none');
});

// --- pressing play after a gap ---------------------------------------------
// Measured on Hulu: while the player is paused the phone only looks
// once a minute, so the first PLAYING reading after play is pressed can land
// most of a minute late, and the clock used to start from the pause as if play
// had been pressed that very second. The subtitles then trailed the picture until the
// next pause.

const NOW = 1_800_000_000_000;
const parked = (positionMs: number, agoMs: number): ScreeningView =>
  ({ status: 'paused', followPackage: 'com.hulu.plus', positionMs, anchoredAtMs: NOW - agoMs });

test('pressing play starts the clock where the player is, not where it paused', () => {
  // Paused at 10:00, then play was pressed, and the reading saying so arrived 40s in.
  const a = followAction(
    reading({ state: 'playing', positionMs: 600_000, livePositionMs: 640_000 }),
    parked(600_000, 90_000), 0, NOW);
  assert.equal(a.kind, 'resume');
  assert.equal(a.kind === 'resume' && a.positionMs, 640_000);
});

test('the reading is carried forward by its own age', () => {
  const a = followAction(
    reading({ state: 'playing', livePositionMs: 640_000 }),
    parked(600_000, 90_000), 2_000, NOW);
  assert.equal(a.kind === 'resume' && a.positionMs, 642_000);
});

test('a playing number further on than the wall clock allows is not believed', () => {
  // Paused twenty seconds ago, and the player claims five minutes more: an
  // advert count or nonsense. Resume from the pause, as before.
  const a = followAction(
    reading({ state: 'playing', livePositionMs: 900_000 }),
    parked(600_000, 20_000), 0, NOW);
  assert.equal(a.kind, 'resume');
  assert.ok(!('positionMs' in a), 'must not carry a position');
});

test('the next episode starting at zero never drags this one back', () => {
  const a = followAction(
    reading({ state: 'playing', positionMs: 4_000, livePositionMs: 5_000 }),
    parked(1_200_000, 30_000), 0, NOW);
  assert.equal(a.kind, 'resume');
  assert.ok(!('positionMs' in a), 'must not carry a position');
});

test('a reading with no carried-forward number cannot be checked, so it only resumes', () => {
  const a = followAction(
    reading({ state: 'playing', livePositionMs: null }),
    parked(600_000, 90_000), 0, NOW);
  assert.equal(a.kind, 'resume');
  assert.ok(!('positionMs' in a), 'must not carry a position');
});

test('a song on a music app never moves a screening, followed or not', () => {
  const song = reading({ package: 'com.spotify.music', state: 'playing', positionMs: 4_500 });
  assert.equal(followAction(song, screening({ status: 'paused', followPackage: null }), 1_000).kind, 'none');
  assert.equal(followAction(song, screening({ status: 'paused', followPackage: 'com.spotify.music' }), 1_000).kind, 'none', 'even one that already learned it');
});

test('a screening nobody has touched in hours cannot be adopted by a new app', () => {
  const now = 10 * 60 * 60_000;
  const old = screening({ status: 'paused', followPackage: null, positionMs: 0, anchoredAtMs: now - 26 * 24 * 60 * 60_000 });
  assert.equal(followAction(reading(), old, 1_000, now).kind, 'none');
  const fresh = screening({ status: 'paused', followPackage: null, positionMs: 0, anchoredAtMs: now - 60_000 });
  assert.equal(followAction(reading(), fresh, 1_000, now).kind, 'anchor', 'a fresh one still learns its app');
});

test('a pause with no number holds the clock where it is (Prime Video)', () => {
  const pause = reading({ package: 'com.amazon.avod.thirdpartyclient', state: 'paused', positionMs: null, livePositionMs: null });
  const following = screening({ status: 'playing', followPackage: 'com.amazon.avod.thirdpartyclient' });
  assert.equal(followAction(pause, following, 1_000).kind, 'hold');
  assert.equal(followAction({ ...pause, reportsPosition: false }, following, 1_000).kind, 'hold', 'either way the phone says it');
  assert.equal(followAction(pause, { ...following, status: 'paused' }, 1_000).kind, 'none', 'already stopped');
  assert.equal(followAction(pause, { ...following, followPackage: null }, 1_000).kind, 'none', 'an app nobody has followed claims nothing');
  assert.equal(followAction(pause, { ...following, followPackage: 'com.hulu.plus' }, 1_000).kind, 'none', 'another app pausing is not the episode');
});
