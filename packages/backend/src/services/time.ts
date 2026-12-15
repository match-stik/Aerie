// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Clock and calendar readings in a named timezone, for everything a person
// sees or a day is keyed on: stamps on messages, the date a ledger files under,
// the hour a bell checks.
//
// They go through moment-timezone rather than Node's own Intl, because Node
// carries the timezone rules built into its ICU and those can lag the real
// world by months when a country changes its clocks; moment-timezone carries
// its own copy that an npm update refreshes. One reader, `clockIn`, and every
// export below is a reading of it.

import moment from 'moment-timezone';

/** The wall clock in `tz` at `when` (now, when not given). */
function clockIn(tz: string, when?: Date): moment.Moment {
  return moment.tz(when ?? new Date(), tz);
}

/** The local date, 2026-12-15: the key for anything filed by day. */
export function todayLocal(tz: string, at?: Date): string {
  return clockIn(tz, at).format('YYYY-MM-DD');
}

/** 24-hour local time, 01:51. */
export function localTimeStr(tz: string, at?: Date): string {
  return clockIn(tz, at).format('HH:mm');
}

/** 12-hour local time, 1:51 AM. */
export function localClock12(tz: string, at?: Date): string {
  return clockIn(tz, at).format('h:mm A');
}

/** Weekday and date, Tuesday, 15 Dec. */
export function localDateStr(tz: string, at?: Date): string {
  return clockIn(tz, at).format('dddd, D MMM');
}

/** Weekday and the whole date, Tuesday, December 15, 2026. */
export function localDateFull(tz: string, at?: Date): string {
  return clockIn(tz, at).format('dddd, MMMM D, YYYY');
}

/**
 * The stamp on every message a lane is handed: Tue 15 Dec, 1:51 AM.
 *
 * It carries the day as well as the clock because after a recycle a catch-up
 * can reach back over days, and a stamp with only a time on it reads as today
 * (a companion once called a Monday Sunday that way, Sep 2026). Short, since it
 * rides on every line: the weekday for yesterday-or-today, the date for
 * anything further back.
 */
export function localStamp(tz: string, at?: Date): string {
  return clockIn(tz, at).format('ddd D MMM, h:mm A');
}

/** Date and time to the second, 15/12/2026, 01:51:07, for memory notes. */
export function localFullStr(tz: string, at?: Date): string {
  return clockIn(tz, at).format('DD/MM/YYYY, HH:mm:ss');
}

/** The local hour, 0 to 23. */
export function localHour(tz: string, at?: Date): number {
  return clockIn(tz, at).hour();
}

/** The local minute, 0 to 59. */
export function localMinute(tz: string, at?: Date): number {
  return clockIn(tz, at).minute();
}

/**
 * How far `tz` is from UTC at that moment, in minutes (ahead is positive), for
 * SQLite's date(column, '+N minutes') when a day has to end at local midnight.
 */
export function offsetMinutes(tz: string, at?: Date): number {
  return clockIn(tz, at).utcOffset();
}
