// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The cycle tracker: when each period started and ended, a daily log, and the
// averages that predict the next one. The averages learn from up to the last
// twelve periods and fall back to 28 and 5 days until there's enough to go on.

import { today, uuid } from './helpers.js';
import { addDays, daysBetween } from './days.js';
import { change, insertRow, many, one } from './rows.js';

interface Averages { average_cycle_length: number; average_period_length: number }

const USUAL: Averages = { average_cycle_length: 28, average_period_length: 5 };
/** Gaps between starts outside this many days, or periods outside this many, are taken as mistakes and left out. */
const PLAUSIBLE_CYCLE_DAYS = 60;
const PLAUSIBLE_PERIOD_DAYS = 15;
/** The days before a period counted as its run-up. */
const PMS_DAYS = 10;
const FERTILE_DAYS_BEFORE_OVULATION = 5;

const SAVE_AVERAGES = `INSERT INTO cycle_settings (id, average_cycle_length, average_period_length) VALUES ('1', ?, ?)
  ON CONFLICT(id) DO UPDATE SET average_cycle_length = excluded.average_cycle_length,
    average_period_length = excluded.average_period_length, updated_at = datetime('now')`;

/** The averages in use, saved as the usual ones the first time they're read. */
export function getCycleSettings(): Averages {
  const saved = one<Averages>('SELECT * FROM cycle_settings LIMIT 1');
  if (!saved) {
    change("INSERT INTO cycle_settings (id, average_cycle_length, average_period_length) VALUES ('1', ?, ?)", USUAL.average_cycle_length, USUAL.average_period_length);
    return { ...USUAL };
  }
  return { average_cycle_length: saved.average_cycle_length, average_period_length: saved.average_period_length };
}

function roundedMean(values: number[], otherwise: number): number {
  return values.length ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length) : otherwise;
}

/** Learns the averages again from the recent periods that have ended. Needs at least two periods on record. */
export function updateCycleAverages(): void {
  const recent = many('SELECT * FROM cycles ORDER BY start_date DESC LIMIT 12');
  if (recent.length < 2) return;
  const ended = recent.filter((cycle) => cycle.end_date);
  const cycleDays = ended.slice(0, -1)
    .map((cycle, i) => daysBetween(ended[i + 1].start_date, cycle.start_date))
    .filter((days) => days > 0 && days < PLAUSIBLE_CYCLE_DAYS);
  const periodDays = ended
    .map((cycle) => daysBetween(cycle.start_date, cycle.end_date) + 1)
    .filter((days) => days > 0 && days < PLAUSIBLE_PERIOD_DAYS);
  change(SAVE_AVERAGES, roundedMean(cycleDays, USUAL.average_cycle_length), roundedMean(periodDays, USUAL.average_period_length));
}

/** A period starting (today, unless a day is given). One still open is closed the day before. */
export function startPeriod(date?: string, notes?: string): string {
  const day = date || today();
  change("UPDATE cycles SET end_date = ?, updated_at = datetime('now') WHERE end_date IS NULL", addDays(day, -1));
  insertRow('cycles', { id: uuid(), start_date: day, notes: notes || null });
  updateCycleAverages();
  return `Period started on ${day}`;
}

export function endPeriod(date?: string): string {
  const day = date || today();
  if (!change("UPDATE cycles SET end_date = ?, updated_at = datetime('now') WHERE end_date IS NULL", day)) return 'No open period to end';
  updateCycleAverages();
  return `Period ended on ${day}`;
}

/** A day's log. Saying it again the same day fills in what was given and keeps the rest. */
export function logCycleDaily(params: {
  date?: string;
  flow?: string;
  symptoms?: string;
  mood?: string;
  energy?: number;
  notes?: string;
}): string {
  const day = params.date || today();
  change(
    `INSERT INTO cycle_daily_logs (id, date, flow, symptoms, mood, energy, notes) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       flow = COALESCE(excluded.flow, flow),
       symptoms = COALESCE(excluded.symptoms, symptoms),
       mood = COALESCE(excluded.mood, mood),
       energy = COALESCE(excluded.energy, energy),
       notes = COALESCE(excluded.notes, notes),
       updated_at = datetime('now')`,
    uuid(), day, params.flow || null, params.symptoms || null, params.mood || null, params.energy ?? null, params.notes || null,
  );
  return `Logged cycle data for ${day}`;
}

/** Day of the cycle (the start is day 1) to the phase it's usually in. */
function phaseOn(cycleDay: number, bleeding: boolean, periodLength: number): string {
  if (bleeding && cycleDay <= periodLength) return 'menstrual';
  if (cycleDay <= 13) return 'follicular';
  if (cycleDay <= 16) return 'ovulation';
  return 'luteal';
}

export function getCycleStatus(): Record<string, any> {
  const settings = getCycleSettings();
  const open = one('SELECT * FROM cycles WHERE end_date IS NULL ORDER BY start_date DESC LIMIT 1');
  const lastEnded = one('SELECT * FROM cycles WHERE end_date IS NOT NULL ORDER BY start_date DESC LIMIT 1');
  const recentLogs = many('SELECT * FROM cycle_daily_logs ORDER BY date DESC LIMIT 5');
  const lastStart: string | undefined = open?.start_date || lastEnded?.start_date;
  if (!lastStart) return { noData: true, settings, recentLogs };

  const day = today();
  const cycleDay = daysBetween(lastStart, day) + 1;
  const nextPeriod = addDays(lastStart, settings.average_cycle_length);
  const pmsFrom = addDays(nextPeriod, -PMS_DAYS);
  return {
    onPeriod: Boolean(open),
    periodStarted: open?.start_date || null,
    phase: phaseOn(cycleDay, Boolean(open), settings.average_period_length),
    cycleDay,
    cycleLength: settings.average_cycle_length,
    nextPeriodPredicted: nextPeriod,
    daysUntilPeriod: daysBetween(day, nextPeriod),
    inPMSWindow: day >= pmsFrom && day < nextPeriod,
    lastPeriodStart: lastStart,
    lastPeriodEnd: lastEnded?.end_date || open?.end_date || null,
    settings,
    recentLogs,
  };
}

export function getCycleHistory(limit = 6): any[] {
  return many('SELECT * FROM cycles ORDER BY start_date DESC LIMIT ?', limit);
}

/** The next period, ovulation, and the fertile and run-up windows, from the last start and the averages. */
export function getCyclePredict(): Record<string, any> {
  const settings = getCycleSettings();
  const status = getCycleStatus();
  if (status.noData) return { error: 'No cycle data available' };
  const start: string = status.lastPeriodStart;
  const nextPeriod = addDays(start, settings.average_cycle_length);
  const ovulation = addDays(start, Math.round(settings.average_cycle_length / 2) - 1);
  const fertileFrom = addDays(ovulation, -FERTILE_DAYS_BEFORE_OVULATION);
  const pmsFrom = addDays(nextPeriod, -PMS_DAYS);
  const day = today();
  return {
    nextPeriod,
    ovulation,
    fertileWindow: { start: fertileFrom, end: ovulation },
    pmsWindow: { start: pmsFrom, end: addDays(nextPeriod, -1) },
    inFertileWindow: day >= fertileFrom && day <= ovulation,
    inPMSWindow: day >= pmsFrom && day < nextPeriod,
  };
}
