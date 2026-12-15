// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Familiar — the household virtual pet, phone-facing routes.
// Companions visit via /api/internal/pet — see routes/internal.ts.

import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
  getPet, applyPetAction, recordPetVisit, renamePet, resetPet, listPetEvents, withMood,
  getEgg, tendEgg, addEggIdea, removeEggIdea, setFamiliarPicture, resetEgg, critterPromptFile, setEggPrompt, critterPrompt, EggError,
  type PetAction, type EggAction,
} from '../services/db.js';
import { registry } from '../services/ws.js';
import { getOwnerSlug, getAerieConfig } from '../config.js';
import { ENHANCE_SYSTEM, enhanceRequest, enhanceWithCodex } from '../services/studio-enhance.js';
import { archivistChoice } from '../services/memory-extraction.js';
import { extractViaClaudeSdk } from '../services/archivist-sdk.js';
import { textCompletion, loadProviderConfig } from '../services/router.js';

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

/**
 * Write the hatch prompt up properly, on whatever the house already runs its text work on: the Archivist's provider
 * if one is chosen, else the Studio wand's Codex lane, else Ollama if it is set up. The plain prompt stays if none of
 * them can answer, so the egg never loses its words.
 */
async function writeUp(plain: string): Promise<string> {
  const request = enhanceRequest(plain);
  const choice = archivistChoice(getAerieConfig().agent);
  const tried: string[] = [];
  if (choice) {
    try {
      if (choice.provider === 'sdk') return (await extractViaClaudeSdk(ENHANCE_SYSTEM, request, choice.model)).text;
      if (choice.provider !== 'codex') return await textCompletion(ENHANCE_SYSTEM, request, choice.model, choice.provider, await loadProviderConfig());
    } catch (error) { tried.push(`${choice.provider}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  try { return await enhanceWithCodex(plain); } catch (error) { tried.push(`codex: ${error instanceof Error ? error.message : String(error)}`); }
  const config = await loadProviderConfig();
  if (config.ollama?.base_url) {
    try { return await textCompletion(ENHANCE_SYSTEM, request, getAerieConfig().agent.archivist_model || 'deepseek-v4-pro', 'ollama', config); }
    catch (error) { tried.push(`ollama: ${error instanceof Error ? error.message : String(error)}`); }
  }
  throw new EggError(`Nothing in the house could write it up (${tried.join('; ') || 'no text model set up'}). The plain prompt is still there.`, 502);
}

router.post('/egg/write', async (_req, res) => {
  try {
    const egg = getEgg();
    if (egg.stage !== 'hatched') throw new EggError('It has not hatched yet.', 409);
    const written = (await writeUp(critterPrompt(egg.ideas))).replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const saved = setEggPrompt(written);
    registry.broadcast({ type: 'egg_update', egg: { ...saved } });
    res.json({ egg: saved });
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
