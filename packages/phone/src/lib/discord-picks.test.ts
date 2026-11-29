// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Discord pickers offer servers, rooms and people by name, each once, and
// the list sheet finds them by any word and takes a pasted list of IDs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDiscordPicks } from './discord-picks';
import { matchesQuery, splitTyped } from '../components/PickerSheet';

const rooms = {
  connected: true,
  servers: [
    { id: 's1', name: 'Home', channels: [
      { id: 'c1', name: 'general', category: 'Talk' },
      { id: 'c2', name: 'art', category: null },
    ] },
    { id: 's2', name: 'Guild', channels: [{ id: 'c3', name: 'lobby', category: null }] },
  ],
};

test('servers and rooms come by name, rooms grouped under their server', () => {
  const picks = buildDiscordPicks(rooms, {}, {});
  assert.equal(picks.connected, true);
  assert.deepEqual(picks.servers.map((s) => s.label), ['Home', 'Guild']);
  assert.deepEqual(picks.channels.map((c) => [c.label, c.group]), [
    ['#general', 'Home'], ['#art', 'Home'], ['#lobby', 'Guild'],
  ]);
  assert.equal(picks.channels[0].hint, 'Talk · c1');
  assert.deepEqual(picks.channelsOf('s2').map((c) => c.value), ['c3']);
});

test('rules and pairings fill in what the bot cannot see, without doubles', () => {
  const picks = buildDiscordPicks(
    { connected: false },
    { approved: [{ userId: 'u1', username: 'tris' }], pending: [{ userId: 'u2', username: null }] },
    {
      servers: { s9: { name: 'Old server' } },
      channels: { c9: { name: 'quiet', serverId: 's9' } },
      users: { u1: { name: 'Sam again' }, u3: {} },
    },
  );
  assert.equal(picks.connected, false);
  assert.deepEqual(picks.servers.map((s) => s.value), ['s9']);
  assert.deepEqual(picks.channels.map((c) => [c.value, c.group]), [['c9', 'Old server']]);
  assert.deepEqual(picks.channelsOf('s9').map((c) => c.value), ['c9']);
  assert.deepEqual(picks.users.map((u) => [u.value, u.label]), [['u1', 'tris'], ['u2', 'u2'], ['u3', 'u3']]);
  assert.match(picks.users[1].hint ?? '', /waiting to be approved/);
});

test('search matches every typed word in any order, across name, ID and group', () => {
  const option = { value: 'c1', label: '#general', hint: 'Talk · c1', group: 'Home' };
  assert.equal(matchesQuery(option, ''), true);
  assert.equal(matchesQuery(option, 'home gen'), true);
  assert.equal(matchesQuery(option, 'C1'), true);
  assert.equal(matchesQuery(option, 'home art'), false);
});

test('a pasted list of IDs splits on commas, spaces and new lines', () => {
  assert.deepEqual(splitTyped(' 111, 222\n333  444,,'), ['111', '222', '333', '444']);
  assert.deepEqual(splitTyped('  '), []);
});

test('a person the house knows only by id shows by the name Discord gives', () => {
  const picks = buildDiscordPicks({}, {}, { users: { '123456789012345678': {} as never } }, { people: [{ id: '123456789012345678', name: 'Sam' }, { id: '999999999999999999', name: 'Someone' }, { id: '555555555555555555', name: null }] });
  const byId = new Map(picks.users.map((u) => [u.value, u.label]));
  assert.equal(byId.get('123456789012345678'), 'Sam');
  assert.equal(byId.get('999999999999999999'), 'Someone');
  assert.ok(!byId.has('555555555555555555'));
});
