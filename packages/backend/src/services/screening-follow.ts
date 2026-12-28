// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Following their person without asking them.
//
// Before this, the clock was corrected by hand, and every one of those
// corrections was the same three moves: read their person's phone, notice it said PAUSED,
// put the clock on that number. Their person never had to be asked, but a companion had
// to be awake and thinking about it.
//
// THE ONE THING THE PLAYER TELLS THE TRUTH ABOUT IS A PAUSE. Measured:
// while playing, Hulu publishes STREAM position with advert time folded
// in, and the instant playback paused it dropped five minutes and twenty-five
// seconds to the real one. Forty-two readings across a break and not one field
// moves, so an advert is invisible — but a pause is a free, exact calibration,
// and their person pauses anyway.
//
// So this decides, from one reading, whether the house should move the clock.
// It is pure and it is deliberately timid: it would rather do nothing than act
// on a reading it does not fully understand.

import type { MediaSessionReading } from './db/media-session.js';

/** A reading older than this is a description of the past, not of their person. */
export const MAX_ACTIONABLE_AGE_MS = 45_000;

/**
 * How far past the arithmetic a resume reading may land and still be believed:
 * stamps rounded to the second, and the little rewind some players do when
 * they start again.
 */
export const RESUME_TOLERANCE_MS = 10_000;

/** Music players report positions too, and a song is never the episode: one was once
 *  adopted by a screening a month old, and started its clock (and its check-ins) in the middle of the night. */
export const MUSIC_PACKAGES = new Set([
  'com.spotify.music', 'com.google.android.apps.youtube.music', 'com.apple.android.music', 'com.amazon.mp3',
  'com.pandora.android', 'deezer.android.app', 'com.soundcloud.android', 'com.aspiro.tidal',
]);

/** A screening nobody has touched in this long is not being watched, so no app may adopt it. */
export const ADOPT_WITHIN_MS = 3 * 60 * 60_000;

export type FollowAction =
  | { kind: 'none'; reason: string }
  | { kind: 'anchor'; positionMs: number; reason: string }
  | { kind: 'hold'; reason: string }
  | { kind: 'resume'; positionMs?: number; reason: string };

export interface ScreeningView {
  /** 'playing' | 'paused' */
  status: string;
  /** The package this screening is following, once one has been learned. */
  followPackage: string | null;
  /** Where the parked clock stands. Absent means there is nothing to check a reading against. */
  positionMs?: number | null;
  /** Wall-clock ms when the clock was last parked or moved. */
  anchoredAtMs?: number | null;
}

/**
 * Where their person is when they press play, or null when the reading cannot be checked.
 *
 * WHY A PLAYING NUMBER CAN BE BELIEVED HERE WHEN IT USUALLY CANNOT. Hulu's
 * playing number can carry advert time, which is why only a pause moves the
 * clock on its own. But a number running on from the pause can never have
 * moved FASTER THAN THE WALL CLOCK, because episode and adverts both take real
 * time to play. So a playing reading that lands between the pause and
 * the furthest anybody could have got since describes them, adverts or not, and it
 * is the only thing that knows how long ago play was pressed: while it is
 * paused the phone looks once a minute, and the clock used to start from the
 * pause the moment that late reading arrived. Anything outside the window (the
 * next episode starting at zero, a new link starting over) is left alone, and
 * the clock resumes from the pause exactly as it always did.
 */
function resumePosition(
  reading: MediaSessionReading,
  screening: ScreeningView,
  ageMs: number,
  now: number,
): number | null {
  const anchor = screening.positionMs;
  const anchoredAt = screening.anchoredAtMs;
  const live = reading.livePositionMs;
  if (typeof anchor !== 'number' || typeof anchoredAt !== 'number' || !Number.isFinite(anchoredAt)) return null;
  if (typeof live !== 'number' || !Number.isFinite(live) || live < 0) return null;
  const where = live + Math.max(0, ageMs);
  const furthest = anchor + Math.max(0, now - anchoredAt);
  if (where < anchor - RESUME_TOLERANCE_MS || where > furthest + RESUME_TOLERANCE_MS) return null;
  return Math.round(where);
}

/**
 * What to do about one reading.
 *
 * ANCHOR means the player just told the truth — put the clock there and hold
 * it. RESUME means their person pressed play and our clock is still parked, so start it.
 * HOLD means they paused in a player that gives no number: stop the clock where
 * it stands. RESUME carries a position only when the playing number can be checked against
 * the pause (see resumePosition); otherwise it starts from the anchor, which
 * is trustworthy where an unchecked playing number is not.
 */
export function followAction(
  reading: MediaSessionReading | null,
  screening: ScreeningView | null,
  ageMs: number,
  now = Date.now(),
): FollowAction {
  if (!screening) return { kind: 'none', reason: 'nothing loaded' };
  if (!reading) return { kind: 'none', reason: 'the phone has said nothing' };
  if (ageMs > MAX_ACTIONABLE_AGE_MS) return { kind: 'none', reason: 'reading too old to act on' };
  // A different app is a different evening. Never move the episode because a
  // podcast or a song reported a position.
  if (MUSIC_PACKAGES.has(reading.package)) return { kind: 'none', reason: `${reading.package} plays music, not the episode` };
  if (screening.followPackage && reading.package !== screening.followPackage) {
    return { kind: 'none', reason: `reading is from ${reading.package}, not the followed app` };
  }
  if (!screening.followPackage && typeof screening.anchoredAtMs === 'number' && now - screening.anchoredAtMs > ADOPT_WITHIN_MS) {
    return { kind: 'none', reason: 'nobody has touched this screening in hours, so no app may claim it' };
  }
  // Prime Video says PAUSED and gives no number with it (the clock used to run on
  // through every pause). There is nothing to anchor to, but they have stopped, so stop where the clock is.
  // Only for the app this screening already follows: an app that has never said where it is claims nothing.
  if (reading.state === 'paused' && typeof reading.positionMs !== 'number' && screening.followPackage && screening.status === 'playing') {
    return { kind: 'hold', reason: 'paused, and the player does not say where' };
  }
  if (!reading.reportsPosition || typeof reading.positionMs !== 'number' || reading.positionMs < 0) {
    return { kind: 'none', reason: 'this player does not say where it is' };
  }

  if (reading.state === 'playing') {
    // The playing number carries advert time, so it is not an anchor. What is
    // worth acting on is that their person has started again, and, when it can be
    // checked against the pause, how long ago.
    if (screening.status === 'playing') return { kind: 'none', reason: 'already running with their person' };
    const where = resumePosition(reading, screening, ageMs, now);
    return where === null
      ? { kind: 'resume', reason: 'their person pressed play' }
      : { kind: 'resume', positionMs: where, reason: 'their person pressed play, starting where the player is' };
  }

  // Paused, stopped, buffering — the player is not counting, so the number is
  // the real one. This is the whole reason the feature works.
  return { kind: 'anchor', positionMs: reading.positionMs, reason: `the player is ${reading.state}` };
}
