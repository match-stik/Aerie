// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Familiar — the household virtual pet, phone-facing routes.
// Companions visit via /api/internal/pet — see routes/internal.ts.

import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
  getPet, applyPetAction, recordPetVisit, renamePet, resetPet, listPetEvents, withMood,
  getEgg, tendEgg, addEggIdea, removeEggIdea, setFamiliarPicture, resetEgg, critterPromptFile, EggError,
  type PetAction, type EggAction,
} from '../services/db.js';
import { registry } from '../services/ws.js';
import { getOwnerSlug } from '../config.js';

const router = Router();
router.use(authMiddleware);

const ACTIONS: PetAction[] = ['feed', 'play', 'nap', 'pet'];

router.get('/', (_req, res) => {
  res.json({ pet: withMood(getPet()), events: listPetEvents(10) });
});

router.post('/visit', (_req, res) => {
  res.json({ pet: withMood(recordPetVisit()), events: listPetEvents(10) });
});

router.post('/action', (req, res) => {
  const action = String(req.body?.action || '') as PetAction;
  if (!ACTIONS.includes(action)) {
    return res.status(400).json({ error: `action must be one of ${ACTIONS.join(', ')}` });
  }
  const { pet, event } = applyPetAction(getOwnerSlug(), action);
  const dressed = withMood(pet);
  registry.broadcast({ type: 'pet_update', pet: { ...dressed }, event: { ...event } });
  res.json({ pet: dressed, event });
});

router.post('/name', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'name is required' });
  res.json({ pet: withMood(renamePet(name)) });
});

router.post('/reset', (_req, res) => {
  // Starting over means a new egg too, so the next familiar hatches from new ideas.
  const egg = resetEgg();
  res.json({ pet: withMood(resetPet()), events: [], egg });
});

// ─── The egg every new house starts with (services/db/familiar-egg.ts) ───

function answerEggError(res: import('express').Response, error: unknown): void {
  if (error instanceof EggError) { res.status(error.status).json({ error: error.message }); return; }
  throw error;
}

router.get('/egg', (_req, res) => {
  res.json({ egg: getEgg() });
});

router.post('/egg/tend', (req, res) => {
  try {
    const { egg, hatched, gave } = tendEgg(getOwnerSlug(), String(req.body?.action || '') as EggAction);
    registry.broadcast({ type: 'egg_update', egg: { ...egg } });
    res.json({ egg, hatched, gave });
  } catch (error) { answerEggError(res, error); }
});

router.post('/egg/idea', (req, res) => {
  try {
    const egg = addEggIdea(getOwnerSlug(), String(req.body?.text || ''));
    registry.broadcast({ type: 'egg_update', egg: { ...egg } });
    res.json({ egg });
  } catch (error) { answerEggError(res, error); }
});

router.delete('/egg/idea/:index', (req, res) => {
  try {
    const egg = removeEggIdea(Number(req.params.index));
    registry.broadcast({ type: 'egg_update', egg: { ...egg } });
    res.json({ egg });
  } catch (error) { answerEggError(res, error); }
});

/** The picture prompt as a text file, to carry to any image generator. */
router.get('/egg/prompt.txt', (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="familiar-prompt.txt"');
  res.send(critterPromptFile(getEgg()));
});

router.post('/picture', (req, res) => {
  try {
    const url = req.body?.url === null ? null : String(req.body?.url || '');
    const egg = setFamiliarPicture(url || null);
    registry.broadcast({ type: 'egg_update', egg: { ...egg } });
    res.json({ egg });
  } catch (error) { answerEggError(res, error); }
});
export default router;
