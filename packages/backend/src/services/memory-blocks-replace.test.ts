// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A replace puts the new words in exactly as written. String.replace reads $&,
// $' and $$ in its second argument as patterns, so a wall line with a price or
// a dollar sign in it came out mangled.
import assert from 'node:assert/strict';
import test from 'node:test';
import { initDb } from './db/init.js';
import * as memoryBlocks from './memory-blocks.js';

initDb(':memory:');
memoryBlocks.initMemoryBlocks();

test('dollar patterns in the new text land literally', () => {
  memoryBlocks.setBlock('shared', 'status', 'COSTS: about NNN a month.');
  const out = memoryBlocks.replaceInBlock('shared', 'status', 'NNN', "$157 ($$, $& and $' kept)");
  assert.equal(out, "COSTS: about $157 ($$, $& and $' kept) a month.");
});
