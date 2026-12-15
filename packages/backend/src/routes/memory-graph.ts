// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// routes/memory-graph.ts — the Constellation map's data. Mounted after the
// login gate, beside the memory blocks.
import { Router } from 'express';
import { buildMemoryGraph, searchStars, starByKey, wholeText, type StarKind } from '../services/memory-graph.js';

const router = Router();
const KINDS: StarKind[] = ['memory', 'dream', 'journal', 'self_knowledge'];

router.get('/memory/graph', (req, res) => {
  try {
    const kinds = String(req.query.kinds ?? '').split(',').filter((k): k is StarKind => (KINDS as string[]).includes(k));
    const focus = typeof req.query.focus === 'string' && req.query.focus ? req.query.focus : undefined;
    const hops = Number(req.query.hops) || 2;
    res.json(buildMemoryGraph({ focus, hops, kinds, sky: req.query.sky === '1' }));
  } catch (err) {
    console.error('[memory-graph] build failed:', err);
    res.status(500).json({ error: 'The map could not be drawn just now.' });
  }
});

router.get('/memory/graph/star', (req, res) => {
  const star = starByKey(String(req.query.key ?? ''));
  if (!star) { res.status(404).json({ error: 'No star by that name.' }); return; }
  res.json({ star, whole: wholeText(star.key) ?? star.text });
});

router.get('/memory/graph/search', (req, res) => {
  res.json({ results: searchStars(String(req.query.q ?? '')) });
});

export default router;
