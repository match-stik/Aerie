// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
  listMcpServers,
  addMcpServer,
  deleteMcpServer,
  toggleMcpServer,
} from '../services/db.js';
import { discoverManagedServer, invalidateManagedServer } from '../services/tools-bridge.js';
import { discoverMcpTools } from '../services/mcp-client.js';

const router = Router();

/**
 * GET /api/mcp-servers — list all managed MCP servers
 */
router.get('/mcp-servers', authMiddleware, (_req, res) => {
  const servers = listMcpServers();
  res.json(servers.map(s => ({
    id: s.id,
    name: s.name,
    url: s.url,
    hasApiKey: !!s.api_key,
    enabled: !!s.enabled,
    toolCount: s.tools_cache ? JSON.parse(s.tools_cache).length : 0,
    lastDiscovered: s.last_discovered,
    createdAt: s.created_at,
  })));
});

/**
 * POST /api/mcp-servers — add a new MCP server
 * Body: { name: string, url: string, api_key?: string }
 */
router.post('/mcp-servers', authMiddleware, (req, res) => {
  const { name, url, api_key } = req.body;
  if (!name || !url) {
    return res.status(400).json({ error: 'name and url are required' });
  }

  try {
    const server = addMcpServer(name, url, api_key);
    res.status(201).json({
      id: server.id,
      name: server.name,
      url: server.url,
      hasApiKey: !!server.api_key,
      enabled: !!server.enabled,
      toolCount: 0,
      lastDiscovered: null,
      createdAt: server.created_at,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/**
 * DELETE /api/mcp-servers/:id — remove an MCP server
 */
router.delete('/mcp-servers/:id', authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'invalid id' });

  invalidateManagedServer(id);
  const deleted = deleteMcpServer(id);
  if (!deleted) return res.status(404).json({ error: 'not found' });

  res.json({ ok: true });
});

/**
 * PUT /api/mcp-servers/:id/toggle — enable or disable an MCP server
 * Body: { enabled: boolean }
 */
router.put('/mcp-servers/:id/toggle', authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'invalid id' });

  const { enabled } = req.body;
  if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be boolean' });

  invalidateManagedServer(id);
  const updated = toggleMcpServer(id, enabled);
  if (!updated) return res.status(404).json({ error: 'not found' });

  res.json({ ok: true, enabled });
});

/**
 * POST /api/mcp-servers/test — connect to a url + key without saving
 * anything. Used by the add-server form so the user can verify the URL
 * is reachable and reports tools before they commit to creating the
 * row. Returns { ok, toolCount } on success, { ok: false, error } on
 * any kind of failure (network, auth, malformed response).
 */
router.post('/mcp-servers/test', authMiddleware, async (req, res) => {
  try {
    const { url, apiKey } = req.body as { url?: string; apiKey?: string };
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ ok: false, error: 'url required' });
    }
    const tools = await discoverMcpTools(url, apiKey || null);
    res.json({ ok: true, toolCount: tools.length });
  } catch (err) {
    // 424, not 502: the house is fine, the server it tried is what failed, and a
    // 502 is swapped for the tunnel's own HTML error page on the way to the phone,
    // so the reason never arrived (Unexpected token '<').
    res.status(424).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * POST /api/mcp-servers/:id/discover — test connection and discover tools
 */
router.post('/mcp-servers/:id/discover', authMiddleware, async (req, res) => {
  const id = Number(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'invalid id' });

  try {
    const toolCount = await discoverManagedServer(id);
    res.json({ ok: true, toolCount });
  } catch (err) {
    // 424, not 502: the house is fine, the server it tried is what failed, and a
    // 502 is swapped for the tunnel's own HTML error page on the way to the phone,
    // so the reason never arrived (Unexpected token '<').
    res.status(424).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

export default router;
