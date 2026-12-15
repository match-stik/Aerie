// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// WHAT A DRAWER'S PICTURES ARE FOR.
//
// A cat's drawer used to be read as a person, because every drawer was. A drawer now has a kind (person, pet,
// object, place, inspo or style), set once, and the painter is told what each one that isn't a person is for.
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.NODE_ENV = 'test';
const { loadConfig } = await import('../config.js');
loadConfig();
const { initDb } = await import('./db/init.js');
initDb(':memory:');

const { referenceKindNotes, createDrawer, setDrawerKind, listDrawers, kindOf } = await import('./image-gen.js');

test('a drawer is a person until it is told otherwise, and a kind sticks', () => {
  createDrawer('Mittens');
  assert.equal(kindOf('mittens'), 'person');
  assert.equal(setDrawerKind('mittens', 'pet').kind, 'pet');
  assert.equal(listDrawers().find((d) => d.slug === 'mittens')?.kind, 'pet');
  setDrawerKind('mittens', 'person');
  assert.equal(kindOf('mittens'), 'person', 'person clears the entry');
  assert.throws(() => setDrawerKind('mittens', 'robot'));
  assert.throws(() => setDrawerKind('nobody-here', 'pet'));
});

test('the painter is told what each non-person reference is for, and people say nothing here', () => {
  const drawers = [
    { slug: 'ivy', label: 'Ivy', kind: 'person' }, { slug: 'mit', label: 'Mittens', kind: 'pet' },
    { slug: 'ring', label: 'The ring', kind: 'object' }, { slug: 'loft', label: 'The loft', kind: 'place' },
    { slug: 'mood', label: 'Mood board', kind: 'inspo' }, { slug: 'ink', label: 'Ink wash', kind: 'style' },
  ];
  const notes = referenceKindNotes(['ivy', 'mit', 'ring', 'loft', 'mood', 'ink'], drawers);
  assert.match(notes, /^WHAT THE OTHER REFERENCES ARE FOR/);
  assert.match(notes, /Mittens is an animal, not a person/);
  assert.match(notes, /The ring is an object/);
  assert.match(notes, /The loft is the place/);
  assert.match(notes, /Mood board is inspiration only/);
  assert.match(notes, /Ink wash is the visual style/);
  assert.ok(!notes.includes('Ivy'), 'a person is matched by face, not described here');
  assert.equal(referenceKindNotes(['ivy'], drawers), '', 'a house with only people reads as before');
});

test('a one-off picture is named in the roster and told what it is for; a sketch stays unnamed', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { oneOffKindNotes, resolveLabelledRefs } = await import('./image-gen.js');
  const dir = mkdtempSync(join(tmpdir(), 'one-off-'));
  const files = ['sketch.png', 'cat.png', 'room.png'].map((f) => { const p = join(dir, f); writeFileSync(p, 'x'); return p; });
  const kinds = ['sketch', 'pet', 'place'];
  const refs = await resolveLabelledRefs({ prompt: '', extraRefs: files, extraKinds: kinds });
  assert.deepEqual(refs.map((r) => r.label), [null, 'Picture 1', 'Picture 2']);
  const notes = oneOffKindNotes(files, kinds);
  assert.match(notes, /Picture 1 is an animal, not a person/);
  assert.match(notes, /Picture 2 is the place/);
  assert.match(oneOffKindNotes([files[1]], ['person']), /Picture 1 is a person/);
  assert.equal(oneOffKindNotes(files, undefined), '', 'extras with no kinds read as sketches, as before');
});

// Recreating a photo used to mean typing the swap out by hand every time. A one-off marked Inspo is the photo
// being recreated: its pose, framing and setting are wanted, and its people are stand-ins for the named ones.
test('a one-off inspo picture is the photo to recreate, with the named people swapped in for its own', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { oneOffKindNotes } = await import('./image-gen.js');
  const dir = mkdtempSync(join(tmpdir(), 'one-off-inspo-'));
  const pin = join(dir, 'pin.png'); writeFileSync(pin, 'x');
  const cat = join(dir, 'cat.png'); writeFileSync(cat, 'x');
  const notes = oneOffKindNotes([pin, cat], ['inspo', 'pet']);
  assert.match(notes, /^WHAT THE OTHER REFERENCES ARE FOR/);
  assert.match(notes, /Picture 1 is the photo to recreate: keep its pose, framing, setting, light and mood/);
  assert.match(notes, /stand-ins/);
  assert.match(notes, /never as the faces in it/);
  assert.match(notes, /Picture 2 is an animal/);
  assert.equal((notes.match(/WHAT THE OTHER REFERENCES ARE FOR/g) ?? []).length, 1, 'one header, not two');
});

// The identity-only rule ('do NOT inherit its pose ... or lighting') once sat above the Inspo line and won, so the
// painter drew a stranger standing at a gray wall instead of the photo being recreated.
test('with a photo to recreate, the identity-only rule steps aside for it and the pose comes from the photo', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { oneOffKindNotes, referencePreamble } = await import('./image-gen.js');
  const dir = mkdtempSync(join(tmpdir(), 'one-off-recreate-'));
  const pin = join(dir, 'pin.png'); writeFileSync(pin, 'x');
  const withPin = referencePreamble(['Ivy', 'Picture 1'], ['ivy'], oneOffKindNotes([pin], ['inspo']));
  assert.ok(!/Do NOT inherit its pose/.test(withPin), withPin);
  assert.match(withPin, /photo to recreate is the opposite: take its pose, head angle, gaze, crop, camera angle and lighting/);
  assert.match(withPin, /every face comes from the named person's own reference/);
  const plain = referencePreamble(['Ivy'], ['ivy'], '');
  assert.match(plain, /Do NOT inherit its pose/, 'without one, every reference stays identity only');
});

// An Edit picture is kept as it is, faces included, and changed only where the words say.
test('a one-off Edit picture is kept as it is and changed only where the words say', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { oneOffKindNotes, referencePreamble } = await import('./image-gen.js');
  const dir = mkdtempSync(join(tmpdir(), 'one-off-edit-'));
  const pic = join(dir, 'pic.png'); writeFileSync(pic, 'x');
  const notes = oneOffKindNotes([pic], ['edit']);
  assert.match(notes, /Picture 1 is the picture to edit: keep everything in it exactly as it is/);
  const pre = referencePreamble(['Picture 1'], [], notes);
  assert.ok(!/Do NOT inherit its pose/.test(pre), 'the identity-only rule steps aside for the picture being edited');
  assert.match(pre, /The picture to edit is kept whole/);
});
