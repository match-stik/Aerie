// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A bell that rings again and again through a stretch of the evening (hers, Dec 16 2026,
// after the date and late-shift bells went to every twenty minutes by hand, fourteen rows
// and twelve prompts to renumber: 'add something to the new bell options where you can
// change frequency through a time frame and whether the turns should rotate through them').
//
// One bell, one prompt. It rings every `every` minutes from `start` to `end` on the days
// it is set for, the day being the one the stretch STARTS on, so a stretch from 10:25 PM
// to 2:05 AM set for Monday rings into Tuesday morning as Monday's. Its prompt can say
// {{n}}, {{total}}, {{left}} and {{time}}, and a line starting 'first:', 'last:' or
// 'middle:' is kept only on that ring. With `rotate` on, who leads moves one place along
// the bell's companions on every ring.

export interface BellSeries {
  /** 'HH:MM', 24-hour. */
  start: string;
  /** 'HH:MM', 24-hour; earlier than start means the stretch runs past midnight. */
  end: string;
  /** Minutes between rings, 5 or more. */
  every: number;
  /** Days the stretch starts on, 0 = Sunday. */
  days: number[];
  rotate: boolean;
}

export interface SeriesRing {
  n: number;
  total: number;
  time: string;
}

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function minutesOf(hhmm: string): number | null {
  const m = HHMM.exec(hhmm.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** The stored series, or null when the text is missing or not a series this house can ring. */
export function parseBellSeries(raw: string | null | undefined): BellSeries | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<BellSeries>;
    const series: BellSeries = {
      start: String(v.start ?? ''),
      end: String(v.end ?? ''),
      every: Number(v.every),
      days: Array.isArray(v.days) ? [...new Set(v.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [],
      rotate: v.rotate === true,
    };
    return seriesProblem(series) ? null : series;
  } catch {
    return null;
  }
}

/** What is wrong with a series, in a sentence for the form, or null when it can ring. */
export function seriesProblem(series: BellSeries): string | null {
  const start = minutesOf(series.start);
  const end = minutesOf(series.end);
  if (start === null || end === null) return 'A repeating bell needs a start and an end time.';
  if (!Number.isInteger(series.every) || series.every < 5 || series.every > 720) return 'Ring it every 5 minutes or more.';
  if (series.days.length === 0) return 'Pick at least one day for it to ring.';
  if (series.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return 'Days run from Sunday (0) to Saturday (6).';
  return null;
}

function span(series: BellSeries): number {
  const start = minutesOf(series.start)!;
  const end = minutesOf(series.end)!;
  return (end - start + 1440) % 1440;
}

function clock(totalMinutes: number): string {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m % 60).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}

/** How many times it rings in one stretch. */
export function seriesTotal(series: BellSeries): number {
  return Math.floor(span(series) / series.every) + 1;
}

/** Every ring's time, in order, as she would read it ('10:25 PM'). */
export function seriesTimes(series: BellSeries): string[] {
  const start = minutesOf(series.start)!;
  return Array.from({ length: seriesTotal(series) }, (_, i) => clock(start + i * series.every));
}

/**
 * The ring that falls on this local minute, or null. `dow` and `minuteOfDay` are the
 * house's own clock (its timezone), read by the caller.
 */
export function seriesRingAt(series: BellSeries, dow: number, minuteOfDay: number): SeriesRing | null {
  const start = minutesOf(series.start)!;
  let into = minuteOfDay - start;
  let startDay = dow;
  if (into < 0) {
    into += 1440;
    startDay = (dow + 6) % 7;
  }
  if (into > span(series) || into % series.every !== 0) return null;
  if (!series.days.includes(startDay)) return null;
  const n = into / series.every + 1;
  return { n, total: seriesTotal(series), time: clock(start + into) };
}

/** The prompt as this ring reads it. */
export function fillSeriesPrompt(prompt: string, ring: SeriesRing): string {
  const place = ring.n === 1 ? 'first' : ring.n === ring.total ? 'last' : 'middle';
  return prompt
    .split('\n')
    .flatMap((line) => {
      const tagged = /^\s*(first|last|middle):\s?(.*)$/i.exec(line);
      if (!tagged) return [line];
      return tagged[1].toLowerCase() === place ? [tagged[2]] : [];
    })
    .join('\n')
    .replace(/\{\{n\}\}/g, String(ring.n))
    .replace(/\{\{total\}\}/g, String(ring.total))
    .replace(/\{\{left\}\}/g, String(ring.total - ring.n))
    .replace(/\{\{time\}\}/g, ring.time);
}

/** The bell's companions with the lead moved along by one for each ring after the first. */
export function rotateOwners<T>(owners: T[], n: number): T[] {
  if (owners.length < 2) return owners;
  const by = (n - 1) % owners.length;
  return [...owners.slice(by), ...owners.slice(0, by)];
}

/** One line for the bell's row: 'every 20 min, 5:45 PM to 10:05 PM, 14 rings'. */
export function describeSeries(series: BellSeries): string {
  const times = seriesTimes(series);
  return `every ${series.every} min, ${times[0]} to ${times[times.length - 1]}, ${times.length} rings`;
}
