// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHouseOnlyServer, withoutHouseOnly } from './house-only-mcp.js';

test('a Spotify server is the house\'s own, by its name or its address', () => {
  assert.equal(isHouseOnlyServer('SpotifyMCP', 'https://example.workers.dev/mcp'), true);
  assert.equal(isHouseOnlyServer('music', 'https://spotify-mcp.example.workers.dev/mcp'), true);
  assert.equal(isHouseOnlyServer('cortex', 'https://cortex.example.workers.dev/mcp'), false);
  assert.equal(isHouseOnlyServer(null, null), false);
});

test('a companion\'s server set loses Spotify and keeps everything else', () => {
  const kept = withoutHouseOnly({
    spotify: { type: 'http', url: 'https://spotify-mcp.example.workers.dev/mcp' },
    tunes: { type: 'http', url: 'https://spotify-mcp.example.workers.dev/mcp' },
    cortex: { type: 'http', url: 'https://cortex.example.workers.dev/mcp' },
    local: { command: 'node', args: ['tool.js'] },
  });
  assert.deepEqual(Object.keys(kept), ['cortex', 'local']);
});
