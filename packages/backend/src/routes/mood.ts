// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The phone's side of the person's mood ring (services/mood.ts): read it, set it, clear it. Behind the login.
import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { readBoard, readMood, readOurMoods, setMood, writeBoard } from '../services/mood.js';

const router = Router();
router.use(authMiddleware);

router.get('/', (_req, res) => {
  res.json({ mood: readMood(), companions: readOurMoods() });
});

router.put('/', (req, res) => {
  const key = req.body?.key === null ? null : typeof req.body?.key === 'string' ? req.body.key : undefined;
  if (key === undefined) { res.status(400).json({ error: 'Send a mood key, or null to clear it' }); return; }
  const result = setMood(key, new Date(), 'owner', req.body ?? {});
  if (!result.ok) { res.status(400).json({ error: result.error }); return; }
  res.json({ mood: result.mood });
});

// The board: the person's own colors and emoji for the preset stones, and the moods they saved.
router.get('/board', (_req, res) => {
  res.json({ board: readBoard() });
});

router.put('/board', (req, res) => {
  res.json({ board: writeBoard(req.body?.board) });
});

export default router;
