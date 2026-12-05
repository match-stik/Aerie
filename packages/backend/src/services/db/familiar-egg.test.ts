// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { initDb } from './init.js';
import { getDb } from './state.js';
import {
  getEgg, tendEgg, addEggIdea, removeEggIdea, setFamiliarPicture, resetEgg, critterPrompt, critterPromptFile,
  EggError, WARMTH_PER_DAY, setEggPrompt,
} from './familiar-egg.js';
import { getPet, renamePet } from './pet.js';

initDb(join(mkdtempSync(join(tmpdir(), 'aerie-egg-')), 'test.db'));

const day = (n: number, hour = 12) => new Date(Date.UTC(2027, 0, n, hour));

test('a new house starts with an egg, and a day of tending cannot hatch it', () => {
  resetEgg();
  assert.equal(getEgg().stage, 'egg');
  for (let i = 0; i < 10; i++) tendEgg('sam', 'warm', day(1, 10 + i));
  const egg = getEgg();
  assert.equal(egg.warmth, WARMTH_PER_DAY, 'one day gives only its share');
  assert.equal(egg.stage, 'egg');
});

test('three days of tending hatch it, and the ideas become its picture prompt', () => {
  resetEgg();
  addEggIdea('sam', 'a fox made of moss');
  addEggIdea('juniper', 'big round eyes, the color of a sunrise.');
  let hatched = false;
  for (const d of [1, 2, 3]) for (let i = 0; i < 3 && !hatched; i++) hatched = tendEgg(i % 2 ? 'juniper' : 'sam', 'talk', day(d, 9 + i)).hatched;
  const egg = getEgg();
  assert.ok(hatched, 'the third day hatches it');
  assert.equal(egg.stage, 'hatched');
  assert.equal(egg.warmth, 100);
  assert.ok(egg.prompt?.includes('a fox made of moss'));
  assert.ok(egg.prompt?.includes('the color of a sunrise;') || egg.prompt?.includes('the color of a sunrise.'));
  assert.throws(() => tendEgg('sam', 'warm', day(4)), EggError, 'a hatched egg takes no more tending');
  assert.throws(() => addEggIdea('sam', 'too late'), EggError);
  const file = critterPromptFile(egg);
  assert.ok(file.includes('Paste the paragraph below into any image generator'));
  assert.ok(file.includes('- a fox made of moss (sam)'));
});

test('ideas can be taken back out, and an empty egg hatches a surprise', () => {
  resetEgg();
  addEggIdea('sam', 'stripes');
  addEggIdea('sam', 'wings');
  removeEggIdea(0);
  assert.deepEqual(getEgg().ideas.map((i) => i.text), ['wings']);
  assert.throws(() => removeEggIdea(5), EggError);
  assert.throws(() => addEggIdea('sam', '   '), EggError);
  assert.ok(critterPrompt([]).includes('a surprise'));
});

test('a picture is a house file or https, and can be taken away', () => {
  resetEgg();
  assert.equal(setFamiliarPicture('/api/files/abc').picture, '/api/files/abc');
  assert.throws(() => setFamiliarPicture('javascript:alert(1)'), EggError);
  assert.equal(setFamiliarPicture(null).picture, null);
});

test('the written-up prompt replaces the plain one only after hatching', () => {
  resetEgg();
  assert.throws(() => setEggPrompt('too early'), EggError);
  for (const d of [1, 2, 3]) for (let i = 0; i < 3; i++) { try { tendEgg('sam', 'warm', day(d, 8 + i)); } catch { /* hatched */ } }
  assert.equal(setEggPrompt('  A mossy little fox, curled in a teacup.  ').prompt, 'A mossy little fox, curled in a teacup.');
  assert.throws(() => setEggPrompt('   '), EggError);
});

test('only a real tend counts', () => {
  resetEgg();
  assert.throws(() => tendEgg('sam', 'shake' as never), EggError);
});

test('a house that already had a pet keeps it hatched instead of getting an egg', () => {
  getDb().prepare("DELETE FROM config WHERE key = 'familiar.egg'").run();
  getPet();
  renamePet('Pepper');
  assert.equal(getEgg().stage, 'hatched');
});
