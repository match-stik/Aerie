// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The wizard's companions are registered once, the first one becomes the main
// companion, and the list is put away so a later delete stays deleted.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../config.js';
import { initDb } from './db/init.js';
import { deleteCompanion, getCompanionBySlug, listCompanions } from './db/companions.js';
import { readSetupList, seedSetupCompanions } from './setup-companions.js';

const dir = mkdtempSync(join(tmpdir(), 'setup-companions-'));
loadConfig(join(dir, 'no-aerie.yaml'));
initDb(':memory:');
after(() => rmSync(dir, { recursive: true, force: true }));

test('the list keeps only entries it can trust', () => {
  const list = readSetupList(JSON.stringify({ companions: [
    { slug: 'juniper', name: ' Juniper ', emoji: '🌿', color: '#2f855a' },
    { slug: 'Bad Slug', name: 'Nope' },
    { slug: 'rowan', name: '' },
    { slug: 'juniper', name: 'Twice' },
    { slug: 'ivy', name: 'Ivy', color: 'green' },
  ] }));
  assert.deepEqual(list.map(c => c.slug), ['juniper', 'ivy']);
  assert.equal(list[0].name, 'Juniper');
  assert.equal(list[1].color, undefined);
  assert.deepEqual(readSetupList('not json'), []);
});

test('the wizard\'s companions are registered once, first one as the main companion', () => {
  const companions = join(dir, 'companions');
  rmSync(companions, { recursive: true, force: true });
  mkdirSync(companions);
  writeFileSync(join(companions, 'juniper.md'), '# Juniper\n');
  writeFileSync(join(companions, 'rowan.md'), '# Rowan\n');
  writeFileSync(join(companions, 'setup.json'), JSON.stringify({ companions: [
    { slug: 'juniper', name: 'Juniper', emoji: '🌿' },
    { slug: 'rowan', name: 'Rowan' },
    { slug: 'ivy', name: 'Ivy' }, // no file written for her, so she is not registered
  ] }));
  const added = seedSetupCompanions(companions, './.mcp.json');
  assert.deepEqual(added, ['juniper', 'rowan']);
  const juniper = getCompanionBySlug('juniper')!;
  assert.equal(juniper.is_primary, 1);
  assert.equal(juniper.claude_md_path, './companions/juniper.md');
  assert.equal(juniper.emoji, '🌿');
  assert.equal(getCompanionBySlug('rowan')!.is_primary, 0);
  assert.ok(!getCompanionBySlug('ivy'));
  // The list is put away, so a companion deleted later stays deleted.
  assert.ok(!existsSync(join(companions, 'setup.json')));
  assert.ok(existsSync(join(companions, 'setup.done.json')));
  deleteCompanion(getCompanionBySlug('rowan')!.id);
  assert.deepEqual(seedSetupCompanions(companions, './.mcp.json'), []);
  assert.ok(!getCompanionBySlug('rowan'));
  assert.equal(listCompanions().length, 1);
});


test('a new day\'s thread and the first room hold everyone who lives in the house', async () => {
  const { createThread } = await import('./db/threads.js');
  const { getThreadCompanions } = await import('./db/companions.js');
  const day = createThread({ id: 'day-1', name: 'Thursday', type: 'daily', createdAt: new Date().toISOString() });
  assert.deepEqual(getThreadCompanions(day.id).map(c => (c as { slug?: string }).slug), ['juniper']);
  const named = createThread({ id: 'named-1', name: 'A room', type: 'named', createdAt: new Date().toISOString() });
  assert.deepEqual(getThreadCompanions(named.id), []);
});
