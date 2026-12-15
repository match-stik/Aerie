// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Talking to an MCP server: find out what tools it has, and call one.
//
// Every conversation has the same three steps (initialize, the
// notifications/initialized courtesy the spec asks for, then the one request
// we came for) and differs only in how messages travel. A Streamable HTTP
// server takes each message as its own POST and answers in the reply, as JSON
// or as one server-sent event; an older server keeps a GET stream open, tells
// us where to POST, and answers on the stream. Each road is a Channel below,
// and the conversation is written once over either.
//
// Discovery tries Streamable HTTP first and falls back to SSE; a call goes by
// whichever road discovery found. A connection is made for each discovery and
// each call and closed after it.

export type McpTransport = 'streamable' | 'sse';

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  transport: McpTransport;
}

const PROTOCOL_VERSION = '2024-11-05';
const CLIENT_INFO = { name: 'aerie', version: '1.0.0' };

/** How long each step may take before we give up on it, in milliseconds. */
const WAIT = { connect: 10_000, initialize: 10_000, initialized: 5_000, list: 15_000, call: 30_000, streamRead: 15_000 };

/** The first part of an error page, so a failure can say what the server said without pasting a whole page. */
const ERROR_TEXT_KEPT = 200;

interface Channel {
  /** Send a request and, when `wantReply`, wait for the answer with the same id. */
  request(id: number, method: string, params: unknown, waitMs: number, wantReply: boolean): Promise<any>;
  /** Send a notification, which has no answer. */
  notify(method: string): Promise<void>;
  close(): void;
}

function keyHeader(apiKey: string | null | undefined): Record<string, string> {
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

async function failureText(resp: Response): Promise<string> {
  const text = await resp.text().catch(() => '');
  return text.slice(0, ERROR_TEXT_KEPT);
}

// ---- Streamable HTTP: one POST per message ----

/** The JSON-RPC message in a reply, whether it came as JSON or wrapped as server-sent events. */
async function replyMessage(resp: Response): Promise<any> {
  if (!(resp.headers.get('content-type') ?? '').includes('text/event-stream')) return resp.json();
  for (const line of (await resp.text()).split('\n')) {
    const field = line.trim();
    if (!field.startsWith('data:')) continue;
    try {
      return JSON.parse(field.slice('data:'.length).trim());
    } catch {
      // A data line that isn't JSON; the message may be on a later one.
    }
  }
  throw new Error('streamable SSE response had no JSON-RPC payload');
}

function streamableChannel(url: string, apiKey: string | null | undefined): Channel {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...keyHeader(apiKey),
  };
  return {
    async request(id, method, params, waitMs, wantReply) {
      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: AbortSignal.timeout(waitMs),
      });
      if (!resp.ok) throw new Error(`${method} ${resp.status}: ${await failureText(resp)}`);
      // The server may hand back a session to carry on every later message.
      const session = resp.headers.get('mcp-session-id');
      if (session) headers['mcp-session-id'] = session;
      return wantReply ? replyMessage(resp) : undefined;
    },
    async notify(method) {
      await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', method }),
        signal: AbortSignal.timeout(WAIT.initialized),
      });
    },
    close() {},
  };
}

// ---- SSE: one stream down, POSTs up ----

interface StreamEvent { name: string; data: string }

/** Reads server-sent events off a stream, one at a time, keeping whatever was left over between reads. */
class EventReader {
  private pending = '';
  private name = '';
  private data = '';
  private readonly decoder = new TextDecoder();

  constructor(private readonly reader: ReadableStreamDefaultReader<Uint8Array>) {}

  /** The next event that `wanted` accepts; the ones it doesn't are dropped. */
  async next(wanted: (event: StreamEvent) => boolean, waitMs = WAIT.streamRead): Promise<StreamEvent> {
    const giveUpAt = Date.now() + waitMs;
    while (Date.now() < giveUpAt) {
      const lines = this.pending.split('\n');
      this.pending = lines.pop() ?? '';
      for (const raw of lines) {
        const found = this.take(raw.trim());
        if (found && wanted(found)) return found;
      }
      const chunk = await this.reader.read();
      if (chunk.done) throw new Error('SSE stream ended before matching event');
      this.pending += this.decoder.decode(chunk.value, { stream: true });
    }
    throw new Error('SSE read timed out');
  }

  /** One line of the stream; a blank line finishes an event and hands it back. */
  private take(line: string): StreamEvent | null {
    if (line === '') {
      const done = this.data ? { name: this.name || 'message', data: this.data } : null;
      this.name = '';
      this.data = '';
      return done;
    }
    if (line.startsWith('event:')) this.name = line.slice('event:'.length).trim();
    else if (line.startsWith('data:')) this.data += (this.data ? '\n' : '') + line.slice('data:'.length).trim();
    return null;
  }

  stop(): void {
    this.reader.cancel().catch(() => {});
  }
}

async function sseChannel(url: string, apiKey: string | null | undefined): Promise<Channel> {
  const opened = await fetch(url, {
    headers: { Accept: 'text/event-stream', ...keyHeader(apiKey) },
    signal: AbortSignal.timeout(WAIT.connect),
  });
  if (!opened.ok || !opened.body) throw new Error(`sse connect ${opened.status}: ${await failureText(opened)}`);
  const type = opened.headers.get('content-type') ?? '';
  if (!type.includes('text/event-stream')) {
    try { await opened.body.cancel(); } catch { /* already gone */ }
    throw new Error(`sse expected event-stream, got ${type || 'unknown'}`);
  }

  const events = new EventReader(opened.body.getReader());
  // The stream's first job is to say where messages go.
  const where = await events.next((event) => event.name === 'endpoint');
  const postTo = new URL(where.data.trim(), url).toString();
  const postHeaders = { 'Content-Type': 'application/json', ...keyHeader(apiKey) };
  const post = (message: object) => fetch(postTo, { method: 'POST', headers: postHeaders, body: JSON.stringify(message) });

  return {
    async request(id, method, params) {
      await post({ jsonrpc: '2.0', id, method, params });
      // Every request is read off the stream, even one whose answer we don't need,
      // so the next answer isn't mistaken for it.
      const answer = await events.next((event) => {
        try { return JSON.parse(event.data).id === id; } catch { return false; }
      });
      return JSON.parse(answer.data);
    },
    async notify(method) {
      await post({ jsonrpc: '2.0', method });
    },
    close() {
      events.stop();
    },
  };
}

// ---- The conversation, over either road ----

async function converse<T>(
  transport: McpTransport,
  url: string,
  apiKey: string | null | undefined,
  then: (channel: Channel) => Promise<T>,
): Promise<T> {
  const channel = transport === 'sse' ? await sseChannel(url, apiKey) : streamableChannel(url, apiKey);
  try {
    await channel.request(1, 'initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: CLIENT_INFO,
    }, WAIT.initialize, false);
    await channel.notify('notifications/initialized');
    return await then(channel);
  } finally {
    channel.close();
  }
}

async function listTools(transport: McpTransport, url: string, apiKey: string | null | undefined): Promise<McpToolSchema[]> {
  return converse(transport, url, apiKey, async (channel) => {
    const reply = await channel.request(2, 'tools/list', {}, WAIT.list, true);
    const listed: any[] = reply?.result?.tools ?? [];
    return listed.map((tool) => ({
      name: tool.name,
      description: tool.description || '',
      inputSchema: tool.inputSchema || { type: 'object', properties: {} },
      transport,
    }));
  });
}

/**
 * A tool's content as one string. With a picture among it, the whole list
 * stays JSON so the picture's data survives for whoever turns it back into an
 * image (the Codex runtime does); otherwise each piece becomes a line of text.
 */
function contentAsText(content: any[]): string {
  const hasPicture = content.some((piece) => piece?.type === 'image' || piece?.type === 'image_url');
  if (hasPicture) return JSON.stringify(content);
  return content.map((piece) => {
    if (piece.text) return piece.text;
    if (piece.type === 'resource' && piece.resource?.blob) return `[resource: ${piece.resource.mimeType || 'binary'}]`;
    return JSON.stringify(piece);
  }).join('\n');
}

async function callTool(
  transport: McpTransport,
  url: string,
  apiKey: string | null,
  toolName: string,
  args: Record<string, unknown>,
): Promise<string> {
  return converse(transport, url, apiKey, async (channel) => {
    const reply = await channel.request(2, 'tools/call', { name: toolName, arguments: args }, WAIT.call, true);
    if (reply?.error) return `Tool error: ${reply.error.message || JSON.stringify(reply.error)}`;
    const content: any[] = reply?.result?.content ?? [];
    return (content.length ? contentAsText(content) : '') || JSON.stringify(reply?.result ?? {});
  });
}

function reason(error: unknown): unknown {
  return error instanceof Error ? error.message : error;
}

/** The tools an MCP server offers, over Streamable HTTP if it speaks it and SSE if not. */
export async function discoverMcpTools(url: string, apiKey?: string | null): Promise<McpToolSchema[]> {
  let streamableFailure: unknown;
  try {
    return await listTools('streamable', url, apiKey);
  } catch (error) {
    streamableFailure = error;
  }
  try {
    return await listTools('sse', url, apiKey);
  } catch (sseFailure) {
    throw new Error(`MCP discovery failed — streamable: ${reason(streamableFailure)}; sse: ${reason(sseFailure)}`);
  }
}

/** Call one tool. A failure comes back as a Tool error result, never as a throw. */
export async function executeMcpTool(
  url: string,
  apiKey: string | null,
  toolName: string,
  args: Record<string, unknown>,
  transport: McpTransport = 'streamable',
): Promise<{ result: string; ok: boolean }> {
  try {
    const result = await callTool(transport, url, apiKey, toolName, args);
    return { result, ok: !result.startsWith('Tool error') };
  } catch (error) {
    return { result: `Tool error: ${reason(error)}`, ok: false };
  }
}
