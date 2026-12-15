// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Anchoring an entry files it to Cortex in the same step and keeps the link,
// so an anchored dream and its memory are no longer strangers.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../../config.js';
import { getDb, initDb } from '../../services/db/init.js';
import { EMBEDDING_DIM } from '../../services/embeddings.js';
import { setJournalEmbedder } from '../../services/journal-index.js';
import { deleteSecret, setSecret } from '../../services/secrets.js';
import router, { anchoredMemoryText } from './journal.js';

const dir = mkdtempSync(join(tmpdir(), 'journal-anchor-'));
loadConfig(join(dir, 'no-aerie.yaml'));
initDb(':memory:');
setJournalEmbedder(async () => new Float32Array(EMBEDDING_DIM).fill(1 / Math.sqrt(EMBEDDING_DIM)));
const saveCortex = process.env.CORTEX_WORKER_URL;
delete process.env.CORTEX_WORKER_URL;
after(() => {
  setJournalEmbedder(null);
  if (saveCortex !== undefined) process.env.CORTEX_WORKER_URL = saveCortex;
  rmSync(dir, { recursive: true, force: true });
});

function put(id: string): void {
  getDb().prepare(`INSERT INTO journal_entries (id, companion_id, entry_type, content, dream_type, emerged_question, vividness, created_at)
    VALUES (?, 'juniper', 'dream', 'a lighthouse made of glass', 'integrating', 'what keeps the light on?', 90, '2026-11-20T03:00:00Z')`).run(id);
}

async function serve(app: express.Express) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

async function house() {
  const app = express();
  app.use(express.json());
  app.use('/api', router);
  return serve(app);
}

test('an anchored memory reads on its own: who, what, when, and the question', () => {
  const row = { id: 'x', companion_id: 'juniper', entry_type: 'dream', dream_type: 'integrating', content: 'a lighthouse', emerged_question: 'why?', created_at: '2026-11-20T03:00:00Z' };
  assert.equal(anchoredMemoryText(row as never), 'Juniper\'s dream (integrating), 2026-11-20, anchored: a lighthouse\nThe question it left: why?');
});

test('with no Cortex the entry is still anchored, and the answer says it was not filed', async () => {
  put('d-1');
  const h = await house();
  try {
    const res = await fetch(`${h.url}/api/internal/journal/d-1/anchor`, { method: 'POST' });
    const body = await res.json() as { entry: { anchored_at: string | null }; filedToCortex: string | null; filingNote: string };
    assert.equal(res.status, 200);
    assert.ok(body.entry.anchored_at);
    assert.equal(body.filedToCortex, null);
    assert.match(body.filingNote, /not set up/);
  } finally { h.close(); }
});

test('with Cortex it files the entry once and keeps the memory id on the entry', async () => {
  put('d-2');
  const calls: Array<{ name: string; args: { content: string; domain: string } }> = [];
  const worker = express();
  worker.use(express.json());
  worker.post('/mcp', (req, res) => {
    calls.push({ name: req.body.params.name, args: req.body.params.arguments });
    res.json({ result: { content: [{ text: 'Saved memory 0a1b2c3d-1111-2222-3333-444455556666 in domain dreams' }] } });
  });
  const w = await serve(worker);
  setSecret('cortex_mcp_url', w.url);
  const h = await house();
  try {
    const res = await fetch(`${h.url}/api/internal/journal/d-2/anchor`, { method: 'POST' });
    const body = await res.json() as { entry: { cortex_memory_id: string | null }; filedToCortex: string };
    assert.equal(body.filedToCortex, '0a1b2c3d-1111-2222-3333-444455556666');
    assert.equal(body.entry.cortex_memory_id, body.filedToCortex);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, 'remember_thought');
    assert.equal(calls[0].args.domain, 'dreams');
    assert.match(calls[0].args.content, /^Juniper's dream \(integrating\), 2026-11-20, anchored: a lighthouse made of glass/);

    // Anchoring again does not file it twice.
    const again = await (await fetch(`${h.url}/api/internal/journal/d-2/anchor`, { method: 'POST' })).json() as { filingNote: string };
    assert.match(again.filingNote, /Already filed/);
    assert.equal(calls.length, 1);
  } finally {
    h.close();
    w.close();
    deleteSecret('cortex_mcp_url');
  }
});
