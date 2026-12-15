// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Command Center's REST doors, for the phone. Every answer is JSON with ok:
// true on success; a request that can't be done says why with ok: false. The
// work itself lives in services/cc; this file only reads requests and shapes
// answers.

import { Router, type Response } from 'express';
import * as cc from '../services/cc.js';
import { getAerieConfig } from '../config.js';
import { CURRENCIES, currencySymbol, setCurrencySymbol } from '../services/cc-currency.js';

const router = Router();

/** ok: true with the rest of the answer. */
function ok(res: Response, answer: object): void {
  res.json({ ok: true, ...answer });
}

/** ok: false with a status and the reason. */
function refuse(res: Response, status: number, error: string): void {
  res.status(status).json({ ok: false, error });
}

/** A whole number from a query value, or the fallback when there's none. */
function whole(value: unknown, fallback: number): number {
  return value ? parseInt(String(value)) : fallback;
}

/** Runs `work`; a throw comes back as `status` with its message (or `fallback` when it has none). Undefined on a throw. */
function attempt<T>(res: Response, status: number, work: () => T, fallback = ''): T | undefined {
  try {
    return work();
  } catch (err: any) {
    refuse(res, status, err?.message || fallback);
    return undefined;
  }
}

const query = (req: { query: unknown }) => req.query as Record<string, string | undefined>;
const personByDefault = () => getAerieConfig().command_center.default_person;

// ---- Settings and the day at a glance ----

router.get('/config', (_req, res) => {
  const settings = getAerieConfig().command_center;
  ok(res, { default_person: settings.default_person, currency_symbol: currencySymbol(), currencies: CURRENCIES, care_categories: settings.care_categories });
});

// The money sign, picked in the app.
router.put('/config/currency', (req, res) => {
  if (!setCurrencySymbol(req.body?.symbol)) return refuse(res, 400, 'Pick one of the listed signs');
  ok(res, { currency_symbol: currencySymbol() });
});

router.get('/status', (_req, res) => {
  const status = attempt(res, 500, () => cc.getCcStatus());
  if (status !== undefined) ok(res, { status });
});

// ---- Care ----

router.get('/care', (req, res) => {
  const { date, person } = query(req);
  if (!date) return refuse(res, 400, 'date required');
  ok(res, { entries: cc.getCareEntries(date, person) });
});

router.get('/care/history', (req, res) => {
  const { person, days } = query(req);
  if (!person) return refuse(res, 400, 'person required');
  ok(res, { entries: cc.getCareHistory(person, whole(days, 7)) });
});

router.put('/care', (req, res) => ok(res, { entry: cc.upsertCareEntry(req.body) }));
router.delete('/care/:id', (req, res) => ok(res, { deleted: cc.deleteCareEntry(req.params.id) }));

// ---- Tasks and projects ----

router.get('/tasks', (req, res) => {
  const { status, project, date, person, due_before, carry_forward } = query(req);
  ok(res, {
    tasks: cc.listTasks({
      status, project, date, person, due_before,
      carry_forward: carry_forward === 'true',
    }),
  });
});

router.post('/tasks', (req, res) => ok(res, { task: cc.addTask(req.body) }));
router.put('/tasks/:id', (req, res) => ok(res, { updated: cc.updateTask(req.params.id, req.body) }));
router.put('/tasks/:id/complete', (req, res) => ok(res, { result: cc.completeTask(req.params.id) }));
// A deleted task is kept, marked deleted.
router.delete('/tasks/:id', (req, res) => ok(res, { deleted: cc.updateTask(req.params.id, { status: 'deleted' }) }));

router.get('/projects', (req, res) => ok(res, { projects: cc.listProjects(query(req).status) }));
router.post('/projects', (req, res) => ok(res, { project: cc.addProject(req.body) }));
router.put('/projects/:id', (req, res) => ok(res, { updated: cc.updateProject(req.params.id, req.body) }));
router.delete('/projects/:id', (req, res) => ok(res, { deleted: cc.deleteProject(req.params.id) }));

// ---- Events ----

router.get('/events', (req, res) => {
  const { start_date, end_date, category } = query(req);
  ok(res, { events: cc.listEvents({ start_date, end_date, category }) });
});

router.post('/events', (req, res) => ok(res, { event: cc.addEvent(req.body) }));
router.put('/events/:id', (req, res) => ok(res, { updated: cc.updateEvent(req.params.id, req.body) }));
router.delete('/events/:id', (req, res) => ok(res, { deleted: cc.deleteEvent(req.params.id) }));

// ---- Cycle ----

router.get('/cycle/status', (_req, res) => ok(res, cc.getCycleStatus()));
router.get('/cycle/history', (req, res) => ok(res, { cycles: cc.getCycleHistory(whole(query(req).limit, 6)) }));
router.get('/cycle/predict', (_req, res) => ok(res, cc.getCyclePredict()));
router.post('/cycle/period/start', (req, res) => ok(res, { result: cc.startPeriod(req.body.date, req.body.notes) }));
router.post('/cycle/period/end', (req, res) => ok(res, { result: cc.endPeriod(req.body.date) }));
router.post('/cycle/log', (req, res) => ok(res, { result: cc.logCycleDaily(req.body) }));

// ---- Pets ----

router.get('/pets', (_req, res) => ok(res, { pets: cc.listPets() }));
router.post('/pets', (req, res) => ok(res, { pet: cc.addPet(req.body) }));
router.post('/pets/events', (req, res) => ok(res, { result: cc.logPetEvent(req.body) }));
router.post('/pets/medications', (req, res) => ok(res, { result: cc.addPetMedication(req.body) }));
router.post('/pets/medications/given', (req, res) => ok(res, { result: cc.markMedGiven(req.body) }));
router.get('/pets/upcoming', (req, res) => ok(res, { items: cc.upcomingPetCare(whole(query(req).days, 7)) }));
router.put('/pets/:id', (req, res) => ok(res, { updated: cc.updatePet(req.params.id, req.body) }));

// ---- Lists ----

router.get('/lists', (_req, res) => ok(res, { lists: cc.getAllLists() }));
router.post('/lists', (req, res) => ok(res, { list: cc.createList(req.body) }));

router.get('/lists/:id', (req, res) => {
  const list = cc.getListWithItems(req.params.id);
  if (!list) return refuse(res, 404, 'List not found');
  ok(res, { list });
});

router.delete('/lists/:id', (req, res) => ok(res, { deleted: cc.deleteList(req.params.id) }));

// Several items as items: [...], or one as item.
router.post('/lists/:id/items', (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [req.body.item].filter(Boolean);
  ok(res, { count: cc.addListItems(req.params.id, items, req.body.added_by) });
});

// An edit to an item's words saves them (and a tick, if sent); anything else is a tick.
router.put('/lists/items/:itemId', (req, res) => {
  const { text, checked } = req.body;
  if (text === undefined) return ok(res, { checked: cc.checkListItem(req.params.itemId, checked ?? true) });
  ok(res, { updated: cc.updateListItem(req.params.itemId, { text, checked }) });
});

router.delete('/lists/items/:itemId', (req, res) => ok(res, { deleted: cc.deleteListItem(req.params.itemId) }));
router.delete('/lists/:id/items', (req, res) => ok(res, { cleared: cc.clearListItems(req.params.id, query(req).all === 'true') }));

// ---- Expenses, countdowns and wins ----

router.get('/expenses', (req, res) => {
  const { start_date, end_date, category, paid_by, limit } = query(req);
  ok(res, cc.listExpenses({ start_date, end_date, category, paid_by, limit: limit ? parseInt(limit) : undefined }));
});

router.post('/expenses', (req, res) => ok(res, { expense: cc.addExpense(req.body) }));
router.delete('/expenses/:id', (req, res) => ok(res, { deleted: cc.deleteExpense(req.params.id) }));

router.get('/expenses/stats', (req, res) => {
  const stats = attempt(res, 500, () => cc.getExpenseStats(query(req).period));
  if (stats !== undefined) ok(res, stats);
});

router.get('/countdowns', (_req, res) => ok(res, { countdowns: cc.listCountdowns() }));
router.post('/countdowns', (req, res) => ok(res, { countdown: cc.addCountdown(req.body) }));
router.delete('/countdowns/:id', (req, res) => ok(res, { deleted: cc.deleteCountdown(req.params.id) }));

router.get('/wins', (req, res) => ok(res, { wins: cc.getDailyWins(query(req).date) }));
router.post('/wins', (req, res) => ok(res, { win: cc.upsertDailyWin(req.body) }));

// ---- The scratchpad, the day's loose plan ----

router.get('/scratchpad', (_req, res) => ok(res, cc.getScratchpad()));

router.post('/scratchpad/notes', (req, res) => {
  const { text, created_by } = req.body;
  if (!text) return refuse(res, 400, 'text required');
  ok(res, { note: cc.addScratchpadNote(text, created_by) });
});

router.put('/scratchpad/notes/:id', (req, res) => {
  const note = attempt(res, 404, () => cc.updateScratchpadNote(req.params.id, req.body.text));
  if (note !== undefined) ok(res, { note });
});

router.delete('/scratchpad/notes/:id', (req, res) => ok(res, { deleted: cc.deleteScratchpadNote(req.params.id) }));
router.delete('/scratchpad/notes', (_req, res) => ok(res, { cleared: cc.clearScratchpadNotes() }));

// ---- Stats ----

router.get('/stats/tasks', (req, res) => {
  const stats = attempt(res, 500, () => cc.getTaskStats(whole(query(req).days, 14)));
  if (stats !== undefined) ok(res, stats);
});

router.get('/stats/care', (req, res) => {
  const { person, days } = query(req);
  const stats = attempt(res, 500, () => cc.getCareStats(person || personByDefault(), whole(days, 14)));
  if (stats !== undefined) ok(res, stats);
});

router.get('/stats/cycle', (_req, res) => {
  const stats = attempt(res, 500, () => cc.getCycleStats());
  if (stats !== undefined) ok(res, stats);
});

export default router;
