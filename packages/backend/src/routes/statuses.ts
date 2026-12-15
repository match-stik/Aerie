// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Their phone's side of the statuses (services/statuses.ts): read them all, and
// change any one of them from a contact card or the sheet under the faces.
// Behind their person login. The companions set theirs through the loopback door,
// POST /api/internal/status.

import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { FADE_KEY, readStatuses, setStatus, statusFadeMs, STATUS_HOURS } from '../services/statuses.js';
import { nudgeMinutes } from '../services/heartbeat/our-status.js';
import { setConfig } from '../services/db/config.js';

const router = Router();
router.use(authMiddleware);

router.get('/', (_req, res) => {
  res.json(readStatuses());
});

// The Statuses card's two settings: how long ours last
// before fading back to Home, and how long before we are reminded to update
// them; 3, 6 or 12 hours, or never (null).
function timing() {
  const fade = statusFadeMs();
  const remind = nudgeMinutes();
  return {
    fadeHours: fade === null ? null : fade / 3_600_000,
    remindHours: Number.isFinite(remind) ? remind / 60 : null,
    choices: STATUS_HOURS,
  };
}

router.get('/timing', (_req, res) => {
  res.json(timing());
});

router.put('/timing', (req, res) => {
  const pick = (v: unknown): string | undefined =>
    v === null ? 'never' : (STATUS_HOURS as readonly number[]).includes(Number(v)) ? String(Number(v)) : undefined;
  const fade = pick(req.body?.fadeHours);
  const remind = pick(req.body?.remindHours);
  if (req.body && 'fadeHours' in req.body) {
    if (fade === undefined) { res.status(400).json({ error: 'Fade after is 3, 6 or 12 hours, or never' }); return; }
    setConfig(FADE_KEY, fade);
  }
  if (req.body && 'remindHours' in req.body) {
    if (remind === undefined) { res.status(400).json({ error: 'Remind after is 3, 6 or 12 hours, or never' }); return; }
    setConfig('status.nudge_minutes', remind === 'never' ? 'never' : String(Number(remind) * 60));
  }
  res.json(timing());
});

router.put('/:who', (req, res) => {
  const result = setStatus(req.params.who, req.body ?? {}, 'owner');
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error });
    return;
  }
  res.json({ ok: true, ...result.statuses });
});

export default router;
