// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initDb } from './init.js';
import { cancelTrigger, createTrigger, listTriggers, markTriggerFired } from './triggers.js';

initDb(':memory:');

test('a fired impulse can be cleared off the list, and a pending one cancelled', () => {
  createTrigger({ id: 't-fired', kind: 'impulse', label: 'fired one', conditions: [{ type: 'agent_free' }], createdAt: new Date().toISOString() });
  createTrigger({ id: 't-pending', kind: 'impulse', label: 'pending one', conditions: [{ type: 'agent_free' }], createdAt: new Date().toISOString() });
  markTriggerFired('t-fired', new Date().toISOString());
  assert.ok(listTriggers().some((t) => t.id === 't-fired' && t.status === 'fired'));
  assert.equal(cancelTrigger('t-fired'), true);
  assert.equal(cancelTrigger('t-pending'), true);
  assert.deepEqual(listTriggers().map((t) => t.id), []);
  assert.equal(cancelTrigger('t-fired'), false, 'already gone');
});
