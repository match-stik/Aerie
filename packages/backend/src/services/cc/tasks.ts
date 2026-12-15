// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Tasks: what to do, for whom, in which project, on which day or by when.

import { getAerieConfig } from '../../config.js';
import { uuid } from './helpers.js';
import { addDays } from './days.js';
import { change, insertRow, many, one, patchRow } from './rows.js';

export interface Task {
  id: string;
  text: string;
  project_id: string | null;
  project_name?: string;
  date: string | null;
  due_date: string | null;
  person: string;
  priority: number;
  status: string;
  sort_order: number;
  created_by: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** How many days back a day's list reaches for tasks still open from earlier. */
const CARRY_DAYS = 3;
const WITH_PROJECT = 'SELECT t.*, p.name AS project_name FROM tasks t LEFT JOIN projects p ON p.id = t.project_id';
const FINISH = "UPDATE tasks SET status = 'completed', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?";

/** The project of that name, regardless of case, made active when there's none yet. */
function projectNamed(name: string): string {
  const found = one<{ id: string }>('SELECT id FROM projects WHERE LOWER(name) = LOWER(?)', name);
  if (found) return found.id;
  const id = uuid();
  insertRow('projects', { id, name, status: 'active' });
  return id;
}

export function addTask(params: {
  text: string;
  project?: string;
  date?: string;
  due_date?: string;
  person?: string;
  priority?: number;
  created_by?: string;
}): Task {
  const id = uuid();
  insertRow('tasks', {
    id,
    text: params.text,
    project_id: params.project ? projectNamed(params.project) : null,
    date: params.date || null,
    due_date: params.due_date || null,
    person: params.person || getAerieConfig().command_center.default_person,
    priority: params.priority || 0,
    status: 'active',
    created_by: params.created_by || null,
  });
  return one<Task>(`${WITH_PROJECT} WHERE t.id = ?`, id)!;
}

export function listTasks(params: {
  status?: string;
  project?: string;
  date?: string;
  person?: string;
  due_before?: string;
  carry_forward?: boolean;
}): Task[] {
  const where: string[] = [];
  const args: unknown[] = [];
  const when = (clause: string, ...values: unknown[]) => { where.push(clause); args.push(...values); };

  if (!params.status) when("t.status = 'active'");
  else if (params.status !== 'all') when('t.status = ?', params.status);
  if (params.project) when('LOWER(p.name) = LOWER(?)', params.project);
  if (params.person) when('t.person = ?', params.person);
  if (params.due_before) when('t.due_date <= ?', params.due_before);
  // A day's list, optionally with what's still open from the few days before it.
  if (params.date && params.carry_forward) {
    when('(t.date = ? OR (t.date >= ? AND t.date < ? AND t.status = ?))', params.date, addDays(params.date, -CARRY_DAYS), params.date, 'active');
  } else if (params.date) {
    when('t.date = ?', params.date);
  }

  const tasks = many<Task>(
    `${WITH_PROJECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.priority DESC, t.due_date, t.sort_order`,
    ...args,
  );
  if (!(params.carry_forward && params.date)) return tasks;
  // A task carried forward and one on the day with the same words show once.
  const seen = new Set<string>();
  return tasks.filter((task) => {
    const key = task.text.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Finish a task by its id, or the first active one whose words contain `text`. */
export function completeTask(id?: string, text?: string): string {
  if (id) {
    if (!change(FINISH, id)) return 'Task not found';
    return `Completed: ${one<{ text: string }>('SELECT text FROM tasks WHERE id = ?', id)!.text}`;
  }
  if (!text) return 'Provide task id or text to complete';
  const match = one<{ id: string; text: string }>("SELECT id, text FROM tasks WHERE text LIKE ? AND status = 'active' LIMIT 1", `%${text}%`);
  if (!match) return 'No matching active task found';
  change(FINISH, match.id);
  return `Completed: ${match.text}`;
}

const EDITABLE = ['text', 'date', 'due_date', 'person', 'priority', 'status', 'sort_order', 'project_id'] as const;

export function updateTask(id: string, updates: Partial<{
  text: string;
  project: string;
  date: string;
  due_date: string;
  person: string;
  priority: number;
  status: string;
  sort_order: number;
}>): boolean {
  const { project, ...rest } = updates;
  const fields: Record<string, unknown> = { ...rest };
  // A project name joins or makes that project.
  if (project !== undefined) fields.project_id = projectNamed(project);
  return patchRow('tasks', id, fields, EDITABLE) > 0;
}
