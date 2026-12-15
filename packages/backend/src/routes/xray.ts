// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Identity app's files: the files the companions' rooms are built from,
// the old single CLAUDE.md, and the warm lane's own memory folder, each read
// whole and saved whole, with the version it replaced kept beside it as
// <file>.backup. Written new for Aerie on Dec 14 2026.
//
// The addresses still say xray: that is the name the phone has always asked
// by, from the panel this screen grew out of (an idea from Byte-Light, see
// NOTICE). The panel's other tabs went elsewhere long ago: wake prompts to
// the orchestrator, and the context and hooks tabs were retired.

import { Router, type Response } from 'express';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { basename, dirname, join, resolve, sep } from 'path';
import { fileURLToPath } from 'url';
import { listCompanions } from '../services/db/companions.js';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const OLD_SINGLE_FILE = join(REPO, 'CLAUDE.md');

// Claude Code keeps a project's auto-memory under ~/.claude/projects, in a
// folder named for the repo path with every character that is not a letter,
// digit or dash turned into a dash (underscores too). There never was a
// .claude/memory folder in the repo itself.
const LANE_MEMORY = join(homedir(), '.claude', 'projects', REPO.replace(/[^a-zA-Z0-9-]/g, '-'), 'memory');

/** Writes `text` to `file`, keeping whatever was there as `file.backup` first. */
function saveKeepingOld(file: string, text: string): void {
  if (existsSync(file)) writeFileSync(`${file}.backup`, readFileSync(file, 'utf-8'), 'utf-8');
  writeFileSync(file, text, 'utf-8');
}

/** Runs a handler and turns anything it throws into a 500 with the reason. */
function guarded(res: Response, work: () => void): void {
  try {
    work();
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

// The files the rooms are actually built from: each companion's own file and
// the shared base beside it (companions/_shared.md). CLAUDE.md in the repo
// root was the old single file; a house with companions has none, so the
// Identity tab showed it as not found.
function companionFilePaths(): string[] {
  const shared: string[] = [];
  const own: string[] = [];
  for (const companion of listCompanions()) {
    const file = companion.claude_md_path;
    if (!file) continue;
    const base = join(dirname(file), '_shared.md');
    if (existsSync(base) && !shared.includes(base)) shared.unshift(base);
    // Only files that are there: a house whose companions point at nothing
    // keeps the old CLAUDE.md card, which says so plainly.
    if (existsSync(file) && !own.includes(file) && !shared.includes(file)) own.push(file);
  }
  return [...shared, ...own];
}

const router = Router();

router.get('/xray/identity', (_req, res) => guarded(res, () => {
  if (!existsSync(OLD_SINGLE_FILE)) {
    res.json({ content: null, error: 'CLAUDE.md not found', path: OLD_SINGLE_FILE });
    return;
  }
  res.json({ content: readFileSync(OLD_SINGLE_FILE, 'utf-8'), path: OLD_SINGLE_FILE });
}));

router.put('/xray/identity', (req, res) => guarded(res, () => {
  const text = req.body?.content;
  if (typeof text !== 'string') {
    res.status(400).json({ error: 'content required' });
    return;
  }
  saveKeepingOld(OLD_SINGLE_FILE, text);
  res.json({ success: true, path: OLD_SINGLE_FILE });
}));

router.get('/xray/companion-files', (_req, res) => guarded(res, () => {
  res.json({
    files: companionFilePaths().map((file) => ({
      name: basename(file),
      path: file,
      content: existsSync(file) ? readFileSync(file, 'utf-8') : null,
    })),
  });
}));

router.put('/xray/companion-files', (req, res) => guarded(res, () => {
  const { path: asked, content: text } = req.body ?? {};
  if (typeof asked !== 'string' || typeof text !== 'string') {
    res.status(400).json({ error: 'path and content required' });
    return;
  }
  // Only a file on the list: the path is matched, never trusted.
  const file = companionFilePaths().find((known) => known === asked);
  if (!file) {
    res.status(404).json({ error: 'Not one of the companion files' });
    return;
  }
  saveKeepingOld(file, text);
  res.json({ success: true, path: file });
}));

router.get('/xray/memory', (_req, res) => guarded(res, () => {
  const indexFile = join(LANE_MEMORY, 'MEMORY.md');
  const index = existsSync(indexFile) ? readFileSync(indexFile, 'utf-8') : null;
  const files = existsSync(LANE_MEMORY)
    ? readdirSync(LANE_MEMORY)
      .filter((name) => name.endsWith('.md') && name !== 'MEMORY.md')
      .map((name) => {
        const file = join(LANE_MEMORY, name);
        return { name, path: file, content: readFileSync(file, 'utf-8') };
      })
    : [];
  res.json({ index, files, memoryDir: LANE_MEMORY });
}));

router.put('/xray/memory/:filename', (req, res) => guarded(res, () => {
  const text = req.body?.content;
  if (typeof text !== 'string') {
    res.status(400).json({ error: 'content required' });
    return;
  }
  const file = join(LANE_MEMORY, req.params.filename);
  // Inside the folder, separator included: a bare prefix match once let
  // '../memory.md' land beside it.
  if (!resolve(file).startsWith(resolve(LANE_MEMORY) + sep)) {
    res.status(400).json({ error: 'Invalid path' });
    return;
  }
  saveKeepingOld(file, text);
  res.json({ success: true, path: file });
}));

export default router;
