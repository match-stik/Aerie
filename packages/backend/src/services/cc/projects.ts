// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Projects: a name, an owner and a deadline that tasks gather under.

import { uuid } from './helpers.js';
import { change, deleteById, insertRow, many, patchRow, rowById } from './rows.js';

export interface Project {
  id: string;
  name: string;
  description: string | null;
  owner: string | null;
  deadline: string | null;
  status: string;
  color: string | null;
  sort_order: number;
  active_tasks?: number;
  created_at: string;
  updated_at: string;
}

const EDITABLE = ['name', 'description', 'owner', 'deadline', 'status', 'color', 'sort_order'] as const;

export function addProject(params: {
  name: string;
  description?: string;
  owner?: string;
  deadline?: string;
  color?: string;
}): Project {
  const id = uuid();
  insertRow('projects', {
    id,
    name: params.name,
    description: params.description || null,
    owner: params.owner || 'us',
    deadline: params.deadline || null,
    color: params.color || null,
    status: 'active',
  });
  return rowById<Project>('projects', id)!;
}

/** Projects with a count of their active tasks: the active ones by default, one status, or 'all'. */
export function listProjects(status?: string): Project[] {
  const filter = !status ? "WHERE p.status = 'active'" : status === 'all' ? '' : 'WHERE p.status = ?';
  const args = status && status !== 'all' ? [status] : [];
  return many<Project>(
    `SELECT p.*, COUNT(CASE WHEN t.status = 'active' THEN 1 END) AS active_tasks
     FROM projects p LEFT JOIN tasks t ON t.project_id = p.id
     ${filter} GROUP BY p.id ORDER BY p.sort_order, p.name`,
    ...args,
  );
}

export function updateProject(id: string, updates: Partial<{
  name: string;
  description: string;
  owner: string;
  deadline: string;
  status: string;
  color: string;
  sort_order: number;
}>): boolean {
  return patchRow('projects', id, updates, EDITABLE) > 0;
}

export function deleteProject(id: string): boolean {
  // Its tasks come back to the inbox instead of pointing at a project that is gone;
  // foreign keys are off here, so SET NULL never ran.
  change('UPDATE tasks SET project_id = NULL WHERE project_id = ?', id);
  return deleteById('projects', id);
}
