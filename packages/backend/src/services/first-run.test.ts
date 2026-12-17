// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The first-run screens: a house with nobody in it asks, the companions met
// there get a file each and move in, and the first room takes everyone.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig, getAerieConfig } from '../config.js';
import { initDb } from './db/init.js';
import { getCompanionBySlug, getThreadCompanions, listCompanions } from './db/companions.js';
import { createThread } from './db/threads.js';
import { firstRunNeeded, meetCompanions, meetingProblem, skipFirstRun } from './first-run.js';
import { setConfig } from './db/config.js';

const root = mkdtempSync(join(tmpdir(), 'first-run-'));
loadConfig(join(root, 'no-aerie.yaml'));
initDb(':memory:');
after(() => rmSync(root, { recursive: true, force: true }));

test('what the screens send is checked in plain words', () => {
  assert.equal(meetingProblem([]), 'Name at least one companion.');
  assert.equal(meetingProblem([{ name: '  ' }]), 'Every companion needs a name.');
  assert.match(meetingProblem([{ name: 'x'.repeat(61) }])!, /60 letters/);
  assert.match(meetingProblem([{ name: 'Juniper', identity: 'x'.repeat(9000) }])!, /under 8000/);
  assert.equal(meetingProblem([{ name: 'Juniper', identity: 'Warm.', appearance: 'Tall.' }]), null);
  assert.match(meetingProblem([{ name: 'Juniper', picture: 'data:text/html;base64,PGI+' }])!, /PNG, JPEG/);
  assert.match(meetingProblem([{ name: 'Juniper', picture: 'https://example.com/me.png' }])!, /PNG, JPEG/);
});

test('a house with nobody in it asks, and the companions met move in with a file each', async () => {
  getAerieConfig().identity.user_name = 'Alex';
  getAerieConfig().identity.companion_name = 'Echo';
  writeFileSync(join(root, 'aerie.yaml'), 'identity:\n  companion_name: "Echo"\n  user_name: "Alex"\n');
  assert.equal(firstRunNeeded(), true);
  const first = createThread({ id: 'first-room', name: 'Echo', type: 'named', createdAt: new Date().toISOString() });
  createThread({ id: 'card-room', name: 'The Card Room', type: 'named', createdAt: new Date().toISOString() });
  setConfig('cards.thread_id', 'card-room');

  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const saved: Array<[string, number]> = [];
  const slugs = await meetCompanions([
    { name: 'Juniper', identity: 'Warm, dry, loves old maps.', appearance: 'Tall, green sweater.', picture: PNG },
    { name: 'Rowan Ash', identity: '' },
  ], root, async (slug, _name, buf) => { saved.push([slug, buf.length]); });
  // Juniper's picture is her face on the chat and goes in a Studio drawer of her own; Rowan had none.
  assert.equal(getCompanionBySlug('juniper')!.avatar_url, PNG);
  assert.equal(getCompanionBySlug('rowan_ash')!.avatar_url, null);
  assert.deepEqual(saved.map(([slug]) => slug), ['juniper']);
  assert.ok(saved[0][1] > 50);
  assert.deepEqual(slugs, ['juniper', 'rowan_ash']);

  const juniper = readFileSync(join(root, 'companions', 'juniper.md'), 'utf8');
  assert.match(juniper, /## Who you are\n\nWarm, dry, loves old maps\./);
  assert.match(juniper, /## How you look\n\nTall, green sweater\./);
  assert.match(readFileSync(join(root, 'companions', 'rowan_ash.md'), 'utf8'), /\(Who Rowan Ash is:/);
  const shared = readFileSync(join(root, 'companions', '_shared.md'), 'utf8');
  assert.match(shared, /Alex\./);
  assert.match(shared, /Juniper and Rowan Ash\./);

  assert.equal(getCompanionBySlug('juniper')!.is_primary, 1);
  assert.equal(getCompanionBySlug('juniper')!.claude_md_path, './companions/juniper.md');
  assert.equal(getCompanionBySlug('rowan_ash')!.is_primary, 0);
  // The first room takes everyone; a game room keeps to itself.
  assert.equal(getThreadCompanions(first.id).length, 2);
  assert.equal(getThreadCompanions('card-room').length, 0);
  // The house's name for its main companion follows, in memory and on disk.
  assert.equal(getAerieConfig().identity.companion_name, 'Juniper');
  assert.match(readFileSync(join(root, 'aerie.yaml'), 'utf8'), /companion_name: "Juniper"/);
  assert.equal(firstRunNeeded(), false);
  assert.equal(listCompanions().length, 2);
});

test('a file that is already there is kept, and skipping keeps the screens away', async () => {
  writeFileSync(join(root, 'companions', 'ivy.md'), '# Ivy, by hand\n');
  await meetCompanions([{ name: 'Ivy', identity: 'new words' }], root, async () => {});
  assert.equal(readFileSync(join(root, 'companions', 'ivy.md'), 'utf8'), '# Ivy, by hand\n');
  assert.ok(existsSync(join(root, 'companions', '_shared.md')));
  setConfig('setup.first_run_done', '');
  skipFirstRun();
  assert.equal(firstRunNeeded(), false);
});
