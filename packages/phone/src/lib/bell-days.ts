// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Which days a bell rings, read from and written to the day-of-week field of its schedule
//. Before this the bell page only
// knew a time, and saving a new time wrote every day, so a weekdays-only bell started ringing
// on weekends the moment its time was changed.

/** Sunday first, as the schedule counts them (0 = Sunday). */
export const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The days a schedule rings on, or null when its day field is something this page can't show (it is then kept as it is). */
export function cronDays(cron: string): Set<number> | null {
  const field = cron.trim().split(/\s+/)[4];
  if (field === undefined || field === '*' || field === '?') return new Set([0, 1, 2, 3, 4, 5, 6]);
  const days = new Set<number>();
  for (const part of field.split(',')) {
    const m = /^(\d)(?:-(\d))?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (b < a || b > 7) return null;
    for (let d = a; d <= b; d++) days.add(d % 7);
  }
  return days;
}

/** A day field for these days: '*' for all seven, runs written as ranges (1-5), the rest as a list. */
export function daysField(days: Set<number>): string {
  const sorted = [...days].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (sorted.length === 7 || sorted.length === 0) return '*';
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j - i >= 2 ? `${sorted[i]}-${sorted[j]}` : sorted.slice(i, j + 1).join(','));
    i = j;
  }
  return parts.join(',');
}

/** A time (HH:MM) on these days, as a schedule. `keepField` is a day field to keep untouched when the days can't be shown. */
export function timeDaysToCron(time: string, days: Set<number> | null, keepField = '*'): string {
  const [hour, min] = time.split(':');
  const field = days ? daysField(days) : keepField;
  return `${parseInt(min, 10)} ${parseInt(hour, 10)} * * ${field}`;
}

/** The days in words for under the time: Every day, Weekdays, Weekends, or the days named. */
export function daysLabel(cron: string): string {
  const days = cronDays(cron);
  if (!days) return cron.trim().split(/\s+/)[4] ?? '';
  if (days.size === 7) return 'Every day';
  const key = daysField(days);
  if (key === '1-5') return 'Weekdays';
  if (key === '0,6') return 'Weekends';
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => days.has(d)).map((d) => DAY_NAMES[d]).join(', ');
}
