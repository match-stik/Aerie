// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The MCP client against three pretend servers on this machine: one that
// answers in plain JSON, one that wraps its answers as server-sent events,
// and an old-style one that only speaks the SSE transport. Nothing leaves the box.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { discoverMcpTools, executeMcpTool } from './mcp-client.js';

const servers: Array<{ close: () => void }> = [];
after(() => { for (const s of servers) s.close(); });

function body(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : null); } catch { resolve(null); } });
  });
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  servers.push({ close: () => server.close() });
  server.unref();
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
}

const TOOLS = [
  { name: 'echo', description: 'Says it back', inputSchema: { type: 'object', properties: { word: { type: 'string' } } } },
  { name: 'bare' },
];

function answerFor(msg: any): any {
  if (msg.method === 'tools/list') return { jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } };
  const name = msg.params?.name;
  const word = msg.params?.arguments?.word;
  if (name === 'echo') return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `you said ${word}` }, { type: 'resource', resource: { blob: 'xx', mimeType: 'audio/ogg' } }, { type: 'other', n: 1 }] } };
  if (name === 'picture') return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'see' }, { type: 'image', data: 'AAAA', mimeType: 'image/png' }] } };
  if (name === 'empty') return { jsonrpc: '2.0', id: msg.id, result: { content: [], note: 'nothing' } };
  return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `no tool ${name}` } };
}

function streamable(wrap: boolean, seen: string[]) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const msg = await body(req);
    seen.push(`${req.method} ${msg?.method ?? ''} key=${req.headers.authorization ?? '-'} session=${req.headers['mcp-session-id'] ?? '-'}`);
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    if (msg.method === 'initialize') {
      res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'sess-1' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }));
      return;
    }
    if (msg.method === 'notifications/initialized') { res.writeHead(202).end(); return; }
    const answer = answerFor(msg);
    if (wrap) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`event: message\nid: 9\ndata: not json\ndata: ${JSON.stringify(answer)}\n\n`);
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer));
    }
  };
}

function sseOnly(seen: string[]) {
  let stream: ServerResponse | null = null;
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === 'GET') {
      seen.push(`GET key=${req.headers.authorization ?? '-'}`);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': hello\r\n\r\nevent: endpoint\r\ndata: /messages?s=1\r\n\r\n');
      stream = res;
      return;
    }
    const msg = await body(req);
    seen.push(`POST ${req.url} ${msg?.method ?? ''}`);
    if (req.url === '/mcp') { res.writeHead(405).end('streamable not here'); return; }
    res.writeHead(202).end();
    if (msg.method === 'notifications/initialized') return;
    const answer = msg.method === 'initialize' ? { jsonrpc: '2.0', id: msg.id, result: {} } : answerFor(msg);
    stream?.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 99, result: {} })}\n\n`);
    stream?.write(`event: message\ndata: ${JSON.stringify(answer)}\n\n`);
  };
}

test('discovery over plain JSON, with defaults for a bare tool and the key and session carried', async () => {
  const seen: string[] = [];
  const url = await listen(streamable(false, seen));
  const tools = await discoverMcpTools(url, 'k1');
  assert.deepEqual(tools, [
    { name: 'echo', description: 'Says it back', inputSchema: TOOLS[0].inputSchema, transport: 'streamable' },
    { name: 'bare', description: '', inputSchema: { type: 'object', properties: {} }, transport: 'streamable' },
  ]);
  assert.deepEqual(seen, [
    'POST initialize key=Bearer k1 session=-',
    'POST notifications/initialized key=Bearer k1 session=sess-1',
    'POST tools/list key=Bearer k1 session=sess-1',
  ]);
});

test('calls over plain JSON: text, a picture, an empty result and an error', async () => {
  const url = await listen(streamable(false, []));
  assert.deepEqual(await executeMcpTool(url, null, 'echo', { word: 'hi' }), {
    ok: true,
    result: 'you said hi\n[resource: audio/ogg]\n{"type":"other","n":1}',
  });
  const pic = await executeMcpTool(url, null, 'picture', {});
  assert.equal(pic.ok, true);
  assert.deepEqual(JSON.parse(pic.result), [{ type: 'text', text: 'see' }, { type: 'image', data: 'AAAA', mimeType: 'image/png' }]);
  assert.deepEqual(await executeMcpTool(url, null, 'empty', {}), { ok: true, result: '{"content":[],"note":"nothing"}' });
  assert.deepEqual(await executeMcpTool(url, null, 'nope', {}), { ok: false, result: 'Tool error: no tool nope' });
});

test('answers wrapped as server-sent events are unwrapped', async () => {
  const url = await listen(streamable(true, []));
  assert.equal((await discoverMcpTools(url)).length, 2);
  assert.deepEqual(await executeMcpTool(url, null, 'echo', { word: 'yo' }), {
    ok: true,
    result: 'you said yo\n[resource: audio/ogg]\n{"type":"other","n":1}',
  });
});

test('an SSE-only server is found by falling back, and called over SSE', async () => {
  const seen: string[] = [];
  const url = await listen(sseOnly(seen));
  const tools = await discoverMcpTools(url, 'k2');
  assert.deepEqual(tools.map((t) => [t.name, t.transport]), [['echo', 'sse'], ['bare', 'sse']]);
  assert.deepEqual(await executeMcpTool(url, 'k2', 'echo', { word: 'there' }, 'sse'), {
    ok: true,
    result: 'you said there\n[resource: audio/ogg]\n{"type":"other","n":1}',
  });
  assert.deepEqual(await executeMcpTool(url, 'k2', 'gone', {}, 'sse'), { ok: false, result: 'Tool error: no tool gone' });
  assert.ok(seen.includes('GET key=Bearer k2'));
  assert.ok(seen.includes('POST /messages?s=1 tools/call'));
});

test('a server that answers neither way says both reasons', async () => {
  const url = await listen((req, res) => { res.writeHead(500).end(req.method === 'GET' ? 'no stream' : 'broken'); });
  await assert.rejects(discoverMcpTools(url), {
    message: 'MCP discovery failed — streamable: initialize 500: broken; sse: sse connect 500: no stream',
  });
  assert.deepEqual(await executeMcpTool(url, null, 'echo', {}), { ok: false, result: 'Tool error: initialize 500: broken' });
  assert.deepEqual(await executeMcpTool(url, null, 'echo', {}, 'sse'), { ok: false, result: 'Tool error: sse connect 500: no stream' });
});

test('a GET that is not an event stream is refused by name', async () => {
  const url = await listen((req, res) => {
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/html' }).end('<p>hi</p>'); return; }
    res.writeHead(404).end('');
  });
  await assert.rejects(discoverMcpTools(url), {
    message: 'MCP discovery failed — streamable: initialize 404: ; sse: sse expected event-stream, got text/html',
  });
});

test('a list or call that fails after the handshake names the step', async () => {
  const url = await listen(async (req, res) => {
    const msg = await body(req);
    if (msg?.method === 'initialize' || msg?.method === 'notifications/initialized') { res.writeHead(200, { 'content-type': 'application/json' }).end('{}'); return; }
    res.writeHead(503).end('busy '.repeat(60));
  });
  assert.deepEqual(await executeMcpTool(url, null, 'echo', {}), { ok: false, result: `Tool error: tools/call 503: ${'busy '.repeat(60).slice(0, 200)}` });
  await assert.rejects(discoverMcpTools(url), /^Error: MCP discovery failed — streamable: tools\/list 503: busy/);
});
