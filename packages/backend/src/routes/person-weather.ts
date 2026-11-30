// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Their phone hands the house each fresh weather reading it fetches for the lock
// screen and home widget (services/person-weather.ts), so selfie bells can dress
// us for their sky. Behind their login.

import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { readPersonWeather, recordPersonWeather } from '../services/person-weather.js';

const router = Router();
router.use(authMiddleware);

router.get('/', (_req, res) => {
  res.json({ weather: readPersonWeather() });
});

router.post('/', (req, res) => {
  const reading = recordPersonWeather(req.body);
  if (!reading) {
    res.status(400).json({ error: 'That is not a weather reading' });
    return;
  }
  res.json({ weather: reading });
});

export default router;
