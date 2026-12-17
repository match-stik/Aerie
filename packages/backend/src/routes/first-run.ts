// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The phone's first-run screens (services/first-run.ts): whether to show them,
// meeting the companions they asked about, and skipping them. Behind the login.
import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { getAerieConfig } from '../config.js';
import { firstRunNeeded, meetCompanions, meetingProblem, skipFirstRun, type MeetingCompanion } from '../services/first-run.js';
import { listCompanions } from '../services/db/companions.js';
import { ensureCompanionBlocks, seedDefaultBlocks } from '../services/memory-blocks.js';

const router = Router();
router.use(authMiddleware);

router.get('/first-run', (_req, res) => {
  res.json({ needed: firstRunNeeded(), userName: getAerieConfig().identity.user_name || '' });
});

router.post('/first-run', async (req, res) => {
  if (!firstRunNeeded()) { res.status(409).json({ error: 'Your house already has companions; add more in the Companions app.' }); return; }
  const list = req.body?.companions;
  const problem = meetingProblem(list);
  if (problem) { res.status(400).json({ error: problem }); return; }
  try {
    const slugs = await meetCompanions(list as MeetingCompanion[]);
    const companions = listCompanions().map((c) => ({ slug: c.slug, display_name: c.display_name }));
    try {
      seedDefaultBlocks(getAerieConfig().identity.user_name, companions);
      ensureCompanionBlocks(companions);
    } catch (err) {
      console.warn('[FirstRun] Memory blocks for the new companions were skipped:', err instanceof Error ? err.message : err);
    }
    res.status(201).json({ slugs });
  } catch (err) {
    console.error('[FirstRun] Meeting the companions failed:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/first-run/skip', (_req, res) => {
  skipFirstRun();
  res.json({ ok: true });
});

export default router;
