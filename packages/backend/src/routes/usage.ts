// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Usage app's three readings: each turn's token row, the rows summed into
// buckets, and how often each tool was called. Read-only, behind the login.
// Written new for Aerie on Dec 14 2026.

import { Router, type Request, type Response } from 'express';
import { getToolCallAggregate, getUsageAggregate, listUsageEvents } from '../services/db/usage.js';
import { authMiddleware } from '../middleware/auth.js';

/** A query value when it was given once as text; anything else is ignored. */
function text(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** A whole number from the query, or the fallback when it isn't one. */
function whole(req: Request, key: string, fallback: number): number {
  const n = Number.parseInt(text(req, key) ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

const MODES = ['interactive', 'autonomous'] as const;
const GROUPS = ['model', 'platform', 'mode', 'wake_type', 'thread_id', 'day'] as const;
const oneOf = <T extends string>(allowed: readonly T[], value: string | undefined): T | undefined =>
  allowed.find((a) => a === value);

/** Answers with what `read` returns under `key`, or a 500 with the reason. */
function reading(key: string, read: (req: Request) => unknown) {
  return (req: Request, res: Response) => {
    try {
      res.json({ [key]: read(req) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  };
}

const router = Router();

router.get('/usage/events', authMiddleware, reading('events', (req) => listUsageEvents({
  limit: Math.min(whole(req, 'limit', 100) || 100, 500),
  offset: whole(req, 'offset', 0),
  since: text(req, 'since'),
  until: text(req, 'until'),
  threadId: text(req, 'threadId'),
  platform: text(req, 'platform'),
  // An unknown mode still filters (to nothing), as it always has.
  mode: text(req, 'mode') as (typeof MODES)[number] | undefined,
  model: text(req, 'model'),
})));

router.get('/usage/aggregate', authMiddleware, reading('buckets', (req) => getUsageAggregate({
  since: text(req, 'since'),
  until: text(req, 'until'),
  groupBy: oneOf(GROUPS, text(req, 'groupBy')),
})));

router.get('/usage/tools', authMiddleware, reading('tools', (req) => getToolCallAggregate({
  since: text(req, 'since'),
  until: text(req, 'until'),
})));

export default router;
