// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The day at a glance for a companion (getCcStatus), the numbers behind the
// stats page, and a few small edits that have lived here: a pet's details and
// a list item's.

import { today } from './helpers.js';
import { daysBetween } from './days.js';
import { getCycleStatus, getCycleSettings } from './cycle.js';
import { listCountdowns } from './countdowns.js';
import { getDailyWins } from './wins.js';
import { upcomingPetCare } from './pets.js';
import { deleteById, many, one, patchRow } from './rows.js';

/** Things kept in order of first appearance, grouped by a key. */
function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

/** A care note as words: a list of {text} pieces joined, or the note as written. */
function careNote(entry: any): string {
  try {
    return `${entry.category}: ${JSON.parse(entry.note).map((piece: any) => piece.text).join('; ')}`;
  } catch {
    return `${entry.category}: ${entry.note}`;
  }
}

/** One person's care today in a line: what's done, the ratings out of 5, water out of 10, and any notes. */
function careLine(person: string, entries: any[]): string {
  const done = entries.filter((e) => e.value === 'true').map((e) => e.category);
  const rated = entries.filter((e) => e.value && !isNaN(Number(e.value)) && e.category !== 'water' && e.category !== 'mood');
  const water = entries.find((e) => e.category === 'water');
  const notes = entries.filter((e) => e.note).map(careNote);
  const parts = [
    ...(done.length ? [`Done: ${done.join(', ')}`] : []),
    ...(rated.length ? [rated.map((e) => `${e.category}: ${e.value}/5`).join(', ')] : []),
    ...(water ? [`Water: ${water.value}/10`] : []),
  ];
  const label = person.charAt(0).toUpperCase() + person.slice(1);
  return `**${label} care:** ${parts.length ? parts.join(' | ') : 'nothing logged yet'}${notes.length ? ` | Notes: ${notes.join(', ')}` : ''}`;
}

/** Everything Command Center knows about today, as a few bold-labeled lines for a companion to read. */
export function getCcStatus(): string {
  const day = today();
  const lines: string[] = [];

  const moods = many("SELECT * FROM care_entries WHERE date = ? AND category = 'mood'", day);
  if (moods.length) lines.push('**Moods:** ' + moods.map((m) => `${m.person}: ${m.value || ''}${m.note ? ' ' + m.note : ''}`).join(', '));

  for (const [person, entries] of groupBy(many('SELECT * FROM care_entries WHERE date = ?', day), (e) => e.person)) {
    lines.push(careLine(person, entries));
  }

  const todays = many('SELECT * FROM events WHERE start_date = ? ORDER BY start_time', day);
  if (todays.length) lines.push("**Today's events:** " + todays.map((e) => `${e.start_time || 'all day'} ${e.title} (${e.category})`).join(', '));

  const soon = many('SELECT * FROM events WHERE start_date > ? ORDER BY start_date, start_time LIMIT 5', day);
  if (soon.length) lines.push('**Upcoming:** ' + soon.map((e) => `${e.start_date} ${e.title}`).join(', '));

  const tasks = many("SELECT t.*, p.name AS project_name FROM tasks t LEFT JOIN projects p ON p.id = t.project_id WHERE t.status = 'active' ORDER BY t.priority DESC, t.due_date");
  if (tasks.length) {
    const byProject = [...groupBy(tasks, (t) => t.project_name || 'No project')].map(([project, inIt]) =>
      `${project}: ${inIt.map((t) => `${t.priority > 0 ? '!' : ''}${t.text}${t.due_date ? ' (due ' + t.due_date + ')' : ''}`).join(', ')}`);
    lines.push('**Tasks:** ' + byProject.join(' | '));
  }

  try {
    const cycle = getCycleStatus();
    if (!cycle.noData) {
      lines.push(`**Cycle:** Day ${cycle.cycleDay} (${cycle.phase})${cycle.inPMSWindow ? ' ⚠️ PMS window' : ''}${cycle.onPeriod ? ' 🔴 on period' : ''}`);
    }
  } catch {
    // No cycle data to speak of.
  }

  const ahead = listCountdowns().filter((c) => c.days_until >= 0).slice(0, 5);
  if (ahead.length) lines.push('**Countdowns:** ' + ahead.map((c) => `${c.emoji || ''} ${c.title} (${c.days_until}d)`).join(', '));

  const wins = getDailyWins(day);
  if (wins.length) lines.push('**Wins:** ' + wins.map((w) => `${w.who}: ${w.text}`).join(', '));

  const petCare = upcomingPetCare(2);
  if (petCare.length) {
    lines.push('**Pet care:** ' + petCare.map((p) => `${p.pet}: ${p.name}${p.overdue ? ' OVERDUE' : p.isToday ? ' TODAY' : ' due ' + p.due}`).join(', '));
  }

  return lines.length ? lines.join('\n') : 'No data for today yet.';
}

const PET_FIELDS = ['name', 'species', 'breed', 'birthday', 'weight', 'notes'] as const;

export function updatePet(id: string, updates: Partial<{
  name: string; species: string; breed: string; birthday: string; weight: string; notes: string;
}>): boolean {
  return patchRow('pets', id, updates, PET_FIELDS, false) > 0;
}

/** A list item's words or tick. */
export function updateListItem(itemId: string, updates: { text?: string; checked?: boolean }): boolean {
  const fields: Record<string, unknown> = { text: updates.text };
  if (updates.checked !== undefined) fields.checked = updates.checked ? 1 : 0;
  return patchRow('list_items', itemId, fields, ['text', 'checked'], false) > 0;
}

export function deleteListItem(itemId: string): boolean {
  return deleteById('list_items', itemId);
}

/** The day `days` ago by the server's clock, as YYYY-MM-DD. */
function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().split('T')[0];
}

const count = (sql: string, ...args: unknown[]) => one<{ c: number }>(sql, ...args)!.c;

export function getTaskStats(days = 14): any {
  const since = daysAgo(days);
  return {
    active: count("SELECT COUNT(*) AS c FROM tasks WHERE status = 'active'"),
    overdue: count("SELECT COUNT(*) AS c FROM tasks WHERE status = 'active' AND due_date IS NOT NULL AND due_date < ?", today()),
    completed: count("SELECT COUNT(*) AS c FROM tasks WHERE status = 'completed' AND completed_at >= ?", since),
    completedPerDay: many(
      `SELECT date(completed_at) AS date, COUNT(*) AS count FROM tasks
       WHERE status = 'completed' AND completed_at >= ? GROUP BY date(completed_at) ORDER BY date`,
      since,
    ),
    byProject: many(
      `SELECT COALESCE(p.name, 'Ungrouped') AS name,
         COUNT(CASE WHEN t.status = 'completed' AND t.completed_at >= ? THEN 1 END) AS completed,
         COUNT(CASE WHEN t.status = 'active' THEN 1 END) AS active
       FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
       WHERE t.status IN ('active', 'completed')
       GROUP BY COALESCE(p.name, 'Ungrouped') ORDER BY active DESC`,
      since,
    ),
  };
}

/** One person's care over the last `days` days: each day's numbers, and how many days had two meals or any movement. */
export function getCareStats(person: string, days = 14): any {
  const newestFirst = Array.from({ length: days }, (_, i) => daysAgo(i));
  const entries = many('SELECT * FROM care_entries WHERE person = ? AND date >= ? ORDER BY date', person, newestFirst[newestFirst.length - 1]);
  const onDay = (date: string) => entries.filter((e) => e.date === date);
  const reading = (dayEntries: any[], category: string) => {
    const value = dayEntries.find((e) => e.category === category)?.value;
    return value ? parseFloat(value) : null;
  };
  const oldestFirst = [...newestFirst].reverse();
  const dailyAverages = oldestFirst.map((date) => {
    const dayEntries = onDay(date);
    return {
      date,
      sleep: reading(dayEntries, 'sleep'),
      energy: reading(dayEntries, 'energy'),
      wellbeing: reading(dayEntries, 'wellbeing'),
      mood: reading(dayEntries, 'mood'),
      water: reading(dayEntries, 'water'),
    };
  });
  const ticked = (dayEntries: any[], category: string) => dayEntries.some((e) => e.category === category && e.value === 'true');
  const mealDays = oldestFirst.filter((date) => ['breakfast', 'lunch', 'dinner'].filter((meal) => ticked(onDay(date), meal)).length >= 2).length;
  const movementDays = oldestFirst.filter((date) => ticked(onDay(date), 'movement')).length;
  return { dailyAverages, mealDays, movementDays, totalDays: days };
}

/** Energy averaged by day of the cycle (the first 35 days), from the logged days that fall inside a recorded period. */
export function getCycleStats(): any {
  const status = getCycleStatus();
  const settings = getCycleSettings();
  if (status.noData) return { noData: true };
  const logs = many('SELECT * FROM cycle_daily_logs WHERE energy IS NOT NULL ORDER BY date DESC LIMIT 90');
  const cycles = many('SELECT * FROM cycles ORDER BY start_date DESC LIMIT 12');
  const byDay = new Map<number, number[]>();
  for (const log of logs) {
    const cycle = cycles.find((c) => log.date >= c.start_date && (!c.end_date || log.date <= c.end_date));
    if (!cycle) continue;
    const cycleDay = daysBetween(cycle.start_date, log.date) + 1;
    if (cycleDay > 0 && cycleDay <= 35) byDay.set(cycleDay, [...(byDay.get(cycleDay) ?? []), log.energy]);
  }
  const energyByDay = [...byDay]
    .map(([cycleDay, values]) => ({ cycleDay, avgEnergy: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 }))
    .sort((a, b) => a.cycleDay - b.cycleDay);
  return {
    avgCycleLength: settings.average_cycle_length,
    avgPeriodLength: settings.average_period_length,
    currentPhase: status.phase,
    cycleDay: status.cycleDay,
    energyByDay,
  };
}
