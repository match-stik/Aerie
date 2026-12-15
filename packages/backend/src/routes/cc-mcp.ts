// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Command Center as an MCP server, so a companion can use it from chat: one
// tool per room, each with an action, each answering in a plain sentence or a
// few lines. Spoken over JSON-RPC 2.0 on a single POST.

import { Router } from 'express';
import * as cc from '../services/cc.js';
import { getConfig, setConfig } from '../services/db.js';
import { getAerieConfig } from '../config.js';
import { currencySymbol } from '../services/cc-currency.js';
import { todayLocal } from '../services/time.js';

const router = Router();

type Args = Record<string, any>;

interface Tool {
  name: string;
  description: string;
  /** The arguments beyond the ones every tool reads; `required` defaults to the action. */
  properties: Record<string, unknown>;
  required?: string[];
  run: (args: Args) => string;
}

const text = (description?: string) => (description ? { type: 'string', description } : { type: 'string' });
const number = (description?: string) => (description ? { type: 'number', description } : { type: 'number' });
const actions = (names: string[], description = 'Action') => ({ type: 'string', enum: names, description });

const money = (amount: number) => `${currencySymbol()}${amount.toFixed(2)}`;
const housePerson = () => getAerieConfig().command_center.default_person;

/** A list's id from list_id, or from the list called list_name. */
const listIdFrom = (args: Args): string | undefined => args.list_id || cc.getListWithItems(undefined, args.list_name)?.id;

const TOOLS: Tool[] = [
  {
    name: 'cc_status',
    description: "Everything for today in one read: tasks, events, care, the cycle, pets, countdowns and wins. Takes no arguments.",
    properties: {},
    required: [],
    run: () => cc.getCcStatus(),
  },
  {
    name: 'cc_task',
    description: 'Tasks: add, list, complete, update or delete one.',
    properties: {
      action: actions(['add', 'list', 'complete', 'update', 'delete'], 'What to do'),
      id: text('The task (to complete, update or delete)'),
      text: text("The task's words (to add), or part of them (to complete)"),
      project: text('Project name; a new name makes the project'),
      date: text('The day it belongs to, YYYY-MM-DD'),
      due_date: text('When it is due, YYYY-MM-DD'),
      priority: number('0 normal, 1 high, 2 urgent'),
      status: text('Which to list: active, completed or all'),
    },
    run: (args) => {
      switch (args.action) {
        case 'add': {
          const task = cc.addTask({ text: args.text, project: args.project, date: args.date, due_date: args.due_date, priority: args.priority, created_by: args.created_by });
          return `Task added: ${task.text} (${task.id})`;
        }
        case 'list': {
          const tasks = cc.listTasks({ status: args.status, project: args.project, date: args.date, due_before: args.due_before, carry_forward: Boolean(args.date) });
          if (!tasks.length) return 'No tasks found.';
          return tasks.map((t) =>
            `${t.priority > 0 ? '!' : ' '} [${t.status === 'completed' ? 'x' : ' '}] ${t.text}${t.project_name ? ` (${t.project_name})` : ''}${t.due_date ? ` due ${t.due_date}` : ''}`).join('\n');
        }
        case 'complete': return cc.completeTask(args.id, args.text);
        case 'update': cc.updateTask(args.id, args); return 'Task updated.';
        case 'delete': cc.updateTask(args.id, { status: 'deleted' }); return 'Task deleted.';
        default: return 'Unknown action. Use: add, list, complete, update, delete.';
      }
    },
  },
  {
    name: 'cc_project',
    description: 'Projects: add, list, update or delete one.',
    properties: {
      action: actions(['add', 'list', 'update', 'delete']),
      id: text('The project (to update or delete)'),
      name: text('Its name'),
      description: text(),
      owner: text(),
      deadline: text('YYYY-MM-DD'),
      color: text('A hex color'),
      status: text('active, completed or all'),
    },
    run: (args) => {
      switch (args.action) {
        case 'add': { const project = cc.addProject(args as any); return `Project created: ${project.name} (${project.id})`; }
        case 'list': {
          const projects = cc.listProjects(args.status);
          if (!projects.length) return 'No projects.';
          return projects.map((p) => `${p.name} — ${p.active_tasks} active tasks${p.deadline ? `, due ${p.deadline}` : ''}`).join('\n');
        }
        case 'update': cc.updateProject(args.id, args); return 'Project updated.';
        case 'delete': cc.deleteProject(args.id); return 'Project deleted.';
        default: return 'Unknown action.';
      }
    },
  },
  {
    name: 'cc_care',
    description: 'Daily care: meals, sleep, energy, mood, water, movement, medication. Set one, read a day, or read back over days.',
    properties: {
      action: actions(['set', 'get', 'history']),
      person: text('Whose care'),
      category: text('breakfast, lunch, dinner, snacks, medication, movement, shower, sleep, energy, wellbeing, mood or water'),
      value: text('true or false for something done, 1 to 5 for a rating, 0 to 10 for water'),
      note: text('A note, if any (a JSON list stacks several)'),
      date: text('YYYY-MM-DD; today when left out'),
      days: number('How many days back for history; 7 when left out'),
    },
    run: (args) => {
      switch (args.action) {
        case 'set': {
          const entry = cc.upsertCareEntry({ date: args.date, person: args.person, category: args.category, value: args.value, note: args.note });
          return `Care logged: ${entry.person} ${entry.category} = ${entry.value || ''}${entry.note ? ' (note)' : ''}`;
        }
        case 'get': {
          // Today in the house's own timezone (this read London's clock until Dec 15 2026).
          const entries = cc.getCareEntries(args.date || cc.today(), args.person);
          if (!entries.length) return 'No care entries for this day.';
          return entries.map((e) => `${e.person} ${e.category}: ${e.value || '-'}${e.note ? ' [has notes]' : ''}`).join('\n');
        }
        case 'history': {
          const entries = cc.getCareHistory(args.person || housePerson(), args.days || 7);
          if (!entries.length) return 'No care history.';
          return entries.map((e) => `${e.date} ${e.category}: ${e.value || '-'}`).join('\n');
        }
        default: return 'Unknown action. Use: set, get, history.';
      }
    },
  },
  {
    name: 'cc_event',
    description: 'Calendar events, which can repeat: add, list, update or delete one.',
    properties: {
      action: actions(['add', 'list', 'update', 'delete']),
      id: text('The event (to update or delete)'),
      title: text(),
      start_date: text('YYYY-MM-DD'),
      start_time: text('HH:MM'),
      end_date: text(),
      end_time: text(),
      category: text('default, work, personal, health or home'),
      description: text(),
      recurrence: text('A repeat as JSON: {type:"weekly"|"monthly"|"yearly", interval:1}'),
    },
    run: (args) => {
      switch (args.action) {
        case 'add': { const event = cc.addEvent(args as any); return `Event added: ${event.title} on ${event.start_date} (${event.id})`; }
        case 'list': {
          const events = cc.listEvents(args);
          if (!events.length) return 'No events found.';
          return events.map((e) => `${e.start_date} ${e.start_time || 'all day'} — ${e.title} (${e.category})`).join('\n');
        }
        case 'update': cc.updateEvent(args.id, args); return 'Event updated.';
        case 'delete': cc.deleteEvent(args.id); return 'Event deleted.';
        default: return 'Unknown action.';
      }
    },
  },
  {
    name: 'cc_cycle',
    description: 'The cycle tracker: where things are, what is predicted, starting or ending a period, and a daily log.',
    properties: {
      action: actions(['status', 'history', 'predict', 'start_period', 'end_period', 'log']),
      date: text('YYYY-MM-DD'),
      flow: text('none, spotting, light, medium or heavy'),
      symptoms: text(),
      mood: text(),
      energy: number('1 to 5'),
      notes: text(),
    },
    run: (args) => {
      switch (args.action) {
        case 'status': {
          const now = cc.getCycleStatus();
          if (now.noData) return 'No cycle data yet.';
          return `Day ${now.cycleDay} (${now.phase}). ${now.onPeriod ? 'On period.' : `Next period in ~${now.daysUntilPeriod} days.`}${now.inPMSWindow ? ' PMS window.' : ''}`;
        }
        case 'history':
          return cc.getCycleHistory(args.limit || 6).map((c) => `${c.start_date} — ${c.end_date || 'ongoing'}${c.notes ? ': ' + c.notes : ''}`).join('\n') || 'No history.';
        case 'predict': {
          const p = cc.getCyclePredict();
          if (p.error) return p.error;
          return [
            `Next period: ${p.nextPeriod}`,
            `Ovulation: ${p.ovulation}`,
            `Fertile: ${p.fertileWindow.start} — ${p.fertileWindow.end}`,
            `PMS: ${p.pmsWindow.start} — ${p.pmsWindow.end}`,
          ].join('\n');
        }
        case 'start_period': return cc.startPeriod(args.date, args.notes);
        case 'end_period': return cc.endPeriod(args.date);
        case 'log': return cc.logCycleDaily(args);
        default: return 'Unknown action.';
      }
    },
  },
  {
    name: 'cc_pet',
    description: "Pets: who they are, what happened to them, their medications, and what's coming due.",
    properties: {
      action: actions(['add', 'list', 'update', 'log', 'med_add', 'med_given', 'upcoming']),
      id: text('The pet (to update)'),
      pet_name: text(),
      name: text("The pet's name (to add), or the medication's"),
      species: text(),
      breed: text(),
      birthday: text(),
      weight: text(),
      notes: text(),
      event_type: text('vet, vaccination, grooming, weight_check or note'),
      title: text(),
      dosage: text(),
      frequency: text('daily, weekly, monthly, quarterly, yearly or as_needed'),
      days: number('How many days ahead for upcoming; 7 when left out'),
    },
    run: (args) => {
      switch (args.action) {
        case 'add': return `Pet added: ${cc.addPet(args as any).name}`;
        case 'list':
          return cc.listPets().map((p) => `${p.name}${p.species ? ` (${p.species})` : ''}${p.birthday ? `, born ${p.birthday}` : ''}`).join('\n') || 'No pets.';
        case 'update': cc.updatePet(args.id, args); return 'Pet updated.';
        case 'log': return cc.logPetEvent(args as any);
        case 'med_add': return cc.addPetMedication(args as any);
        case 'med_given': return cc.markMedGiven(args);
        case 'upcoming':
          return cc.upcomingPetCare(args.days || 7)
            .map((i) => `${i.pet}: ${i.name} (${i.type}) — ${i.overdue ? 'OVERDUE' : i.isToday ? 'TODAY' : i.due}`).join('\n') || 'No upcoming care.';
        default: return 'Unknown action.';
      }
    },
  },
  {
    name: 'cc_list',
    description: 'Lists and what is on them: make one, see one or all, add to one, tick, delete or clear.',
    properties: {
      action: actions(['create', 'view', 'list_all', 'add', 'check', 'delete_list', 'delete_item', 'clear']),
      list_id: text(),
      list_name: text('Instead of list_id'),
      name: text("A new list's name"),
      items: { type: 'array', items: { type: 'string' }, description: 'Things to add' },
      item: text('One thing to add'),
      item_id: text('The item (to tick or delete)'),
      checked: { type: 'boolean', description: 'Ticked or not; ticked when left out' },
      all: { type: 'boolean', description: 'Clear everything, not only what is ticked' },
    },
    run: (args) => {
      switch (args.action) {
        case 'create': return `List created: ${cc.createList({ name: args.name, icon: args.icon, color: args.color }).name}`;
        case 'list_all':
          return cc.getAllLists().map((l) => `${l.name}: ${l.unchecked_count}/${l.item_count} items`).join('\n') || 'No lists.';
        case 'view': {
          const list = cc.getListWithItems(args.list_id, args.list_name);
          if (!list) return 'List not found.';
          const lines = (list.items || []).map((i: any) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`).join('\n');
          return `${list.name}\n${lines || '(empty)'}`;
        }
        case 'add': {
          const id = listIdFrom(args);
          if (!id) return 'List not found.';
          return `Added ${cc.addListItems(id, args.items || (args.item ? [args.item] : []), args.added_by)} item(s).`;
        }
        case 'check': cc.checkListItem(args.item_id, args.checked ?? true); return 'Item updated.';
        case 'delete_list': cc.deleteList(args.list_id); return 'List deleted.';
        case 'delete_item': cc.deleteListItem(args.item_id); return 'Item deleted.';
        case 'clear': {
          const id = listIdFrom(args);
          if (!id) return 'List not found.';
          return `Cleared ${cc.clearListItems(id, args.all)} item(s).`;
        }
        default: return 'Unknown action.';
      }
    },
  },
  {
    name: 'cc_expense',
    description: 'Spending: log an expense, list them, or totals for a week, month or year.',
    properties: {
      action: actions(['add', 'list', 'stats']),
      amount: number(),
      category: text('groceries, bills, dining, transport, entertainment, health, home or other'),
      description: text(),
      paid_by: text(),
      date: text(),
      period: text('week, month or year (for totals)'),
    },
    run: (args) => {
      switch (args.action) {
        case 'add': cc.addExpense(args as any); return `Expense logged: ${currencySymbol()}${args.amount} (${args.category || 'other'})`;
        case 'list': {
          const { expenses, total } = cc.listExpenses(args);
          if (!expenses.length) return 'No expenses.';
          return expenses.map((e) => `${e.date} ${money(e.amount)} ${e.category} — ${e.description || ''}`).join('\n') + `\nTotal: ${money(total)}`;
        }
        case 'stats': {
          const s = cc.getExpenseStats(args.period);
          const byCategory = (s.byCategory || []).map((c: any) => `  ${c.category}: ${money(c.total)}`).join('\n');
          return `${s.period}: ${money(s.total)} total, ${money(s.dailyAverage)}/day, ${s.count} entries\n` + byCategory;
        }
        default: return 'Unknown action.';
      }
    },
  },
  {
    name: 'cc_countdown',
    description: 'Countdowns to a date: add, list or delete one.',
    properties: {
      action: actions(['add', 'list', 'delete']),
      id: text('The countdown (to delete)'),
      title: text(),
      target_date: text('YYYY-MM-DD'),
      emoji: text(),
    },
    run: (args) => {
      switch (args.action) {
        case 'add': cc.addCountdown(args as any); return `Countdown added: ${args.title} (${args.target_date})`;
        case 'list':
          return cc.listCountdowns().map((c) => {
            const when = c.days_until === 0 ? 'TODAY' : c.days_until > 0 ? `${c.days_until} days` : `${Math.abs(c.days_until)} days ago`;
            return `${c.emoji || ''} ${c.title} — ${when}`;
          }).join('\n') || 'No countdowns.';
        case 'delete': cc.deleteCountdown(args.id); return 'Countdown deleted.';
        default: return 'Unknown action.';
      }
    },
  },
  {
    name: 'cc_daily_win',
    description: "The day's win, one for each person each day.",
    properties: {
      text: text("Today's win"),
      who: text('Whose; the house default when left out'),
      date: text('YYYY-MM-DD; today when left out'),
    },
    required: ['text'],
    run: (args) => {
      cc.upsertDailyWin({ text: args.text, who: args.who, date: args.date });
      return `Win logged for ${args.who || housePerson()}: ${args.text}`;
    },
  },
  {
    name: 'cc_scratchpad',
    description: 'The scratchpad, where notes and loose tasks stay until removed: see it all, add a note, task or event, remove one, or clear the notes.',
    properties: {
      action: actions(['status', 'add_note', 'add_task', 'add_event', 'remove_note', 'remove_task', 'clear_notes']),
      text: text("The note's or task's words, or the event's title"),
      id: text('The note or task (to remove)'),
      start_date: text("The event's day, YYYY-MM-DD; today when left out"),
      start_time: text("The event's time, HH:MM"),
    },
    run: (args) => scratchpad(args),
  },
  {
    name: 'cc_presence',
    description: 'Read or set the away status: an emoji and a few words.',
    properties: {
      action: actions(['get', 'set']),
      emoji: text('The emoji'),
      label: text('The words'),
    },
    run: (args) => {
      if (args.action === 'get') {
        return JSON.stringify({ emoji: getConfig('user_status_emoji') || '', label: getConfig('user_status_label') || '' });
      }
      if (args.action === 'set') {
        if (args.emoji) setConfig('user_status_emoji', args.emoji);
        if (args.label) setConfig('user_status_label', args.label);
        return `Status set: ${args.emoji || ''} ${args.label || ''}`;
      }
      return 'Unknown action. Use: get, set.';
    },
  },
];

/** The scratchpad tool. What a companion adds is signed with the companion's name. */
function scratchpad(args: Args): string {
  const settings = getAerieConfig();
  const companion = settings.identity.companion_name.toLowerCase();
  const needs = (field: string) => `Error: ${field} is required for ${args.action}.`;
  switch (args.action) {
    case 'status': {
      const pad = cc.getScratchpad();
      const lines = ['**Scratchpad**'];
      const by = (who: string | null) => (who ? ' (' + who + ')' : '');
      if (pad.events.length) lines.push("**Today's events:**", ...pad.events.map((e: any) => `  ${e.start_time || 'all day'} — ${e.title}${by(e.created_by)}`));
      if (pad.tasks.length) lines.push('**Tasks:**', ...pad.tasks.map((t: any) => `  [ ] ${t.text}${by(t.created_by)}`));
      if (pad.notes.length) lines.push('**Notes:**', ...pad.notes.map((n: any) => `  • ${n.text} (${n.created_by})`));
      if (!pad.counts.events && !pad.counts.notes && !pad.counts.tasks) lines.push('Nothing on the scratchpad yet.');
      lines.push(`\n${pad.counts.events} events today, ${pad.counts.tasks} tasks, ${pad.counts.notes} notes`);
      return lines.join('\n');
    }
    case 'add_note': {
      if (!args.text) return needs('text');
      const note = cc.addScratchpadNote(args.text, companion);
      return `Note added: "${note.text}" (${note.id})`;
    }
    case 'add_task': {
      if (!args.text) return needs('text');
      const task = cc.addTask({ text: args.text, created_by: companion });
      return `Task added to scratchpad: "${task.text}" (${task.id})`;
    }
    case 'add_event': {
      if (!args.text) return needs('text');
      const event = cc.addEvent({
        title: args.text,
        start_date: args.start_date || todayLocal(settings.identity.timezone),
        start_time: args.start_time,
        created_by: companion,
      });
      return `Event added: "${event.title}" on ${event.start_date}${event.start_time ? ' at ' + event.start_time : ''} (${event.id})`;
    }
    case 'remove_note':
      if (!args.id) return needs('id');
      return cc.deleteScratchpadNote(args.id) ? 'Note removed.' : 'Note not found.';
    case 'remove_task':
      if (!args.id) return needs('id');
      cc.updateTask(args.id, { status: 'deleted' });
      return 'Task removed.';
    case 'clear_notes':
      return `Cleared ${cc.clearScratchpadNotes()} note(s).`;
    default:
      return 'Unknown action. Use: status, add_note, add_task, remove_note, remove_task, clear_notes.';
  }
}

/** The tools as tools/list gives them. */
const LISTED = TOOLS.map(({ name, description, properties, required }) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required: required ?? ['action'] },
}));

const SERVER_INFO = { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'command-center', version: '1.0.0' } };

router.post('/', (req, res) => {
  const { jsonrpc, method, id, params } = req.body;
  const answer = (result: unknown) => res.json({ jsonrpc: '2.0', id, result });
  const fail = (code: number, message: string) => res.json({ jsonrpc: '2.0', id, error: { code, message } });

  if (jsonrpc !== '2.0') return fail(-32600, 'Invalid Request');
  try {
    if (method === 'initialize') return answer(SERVER_INFO);
    if (method === 'notifications/initialized') return answer({});
    if (method === 'tools/list') return answer({ tools: LISTED });
    if (method === 'tools/call') {
      const { name, arguments: given } = params || {};
      const tool = TOOLS.find((t) => t.name === name);
      const reply = tool ? tool.run(given || {}) : `Unknown tool: ${name}`;
      return answer({ content: [{ type: 'text', text: reply }] });
    }
    return fail(-32601, `Method not found: ${method}`);
  } catch (err: any) {
    return answer({ content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true });
  }
});

export default router;
