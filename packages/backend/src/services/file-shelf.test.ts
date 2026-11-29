// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { shelveFile, restoreFile, dropShelved, listShelf, sweepShelf, SHELF_DAYS } from './file-shelf.js';

const ID = '11111111-2222-3333-4444-555555555555';
const DAY = 24 * 60 * 60 * 1000;

function house() {
  const root = mkdtempSync(join(tmpdir(), 'shelf-'));
  const dirs = { files: join(root, 'files'), shelf: join(root, 'shelf') };
  mkdirSync(dirs.files, { recursive: true });
  writeFileSync(join(dirs.files, `${ID}.png`), 'png bytes');
  writeFileSync(join(dirs.files, `${ID}.name`), 'cat.png');
  return dirs;
}

test('a cleared file leaves the house with its name and waits on the shelf', () => {
  const dirs = house();
  const now = new Date('2026-11-29T12:00:00Z');
  assert.equal(shelveFile(ID, now, dirs), true);
  assert.equal(existsSync(join(dirs.files, `${ID}.png`)), false);
  assert.equal(existsSync(join(dirs.files, `${ID}.name`)), false);
  const [item] = listShelf(now, dirs);
  assert.equal(item.fileId, ID);
  assert.equal(item.filename, 'cat.png');
  assert.equal(item.daysLeft, SHELF_DAYS);
});

test('putting one back returns it under the same id, name and all', () => {
  const dirs = house();
  shelveFile(ID, new Date(), dirs);
  assert.equal(restoreFile(ID, dirs), true);
  assert.deepEqual(readdirSync(dirs.files).sort(), [`${ID}.name`, `${ID}.png`]);
  assert.equal(listShelf(new Date(), dirs).length, 0);
});

test('it goes for good only once its days are up', () => {
  const dirs = house();
  const shelved = new Date('2026-11-01T00:00:00Z');
  shelveFile(ID, shelved, dirs);
  assert.equal(sweepShelf(new Date(shelved.getTime() + (SHELF_DAYS - 1) * DAY), dirs), 0);
  assert.equal(listShelf(new Date(shelved.getTime() + (SHELF_DAYS - 1) * DAY), dirs)[0].daysLeft, 1);
  assert.equal(sweepShelf(new Date(shelved.getTime() + SHELF_DAYS * DAY), dirs), 1);
  assert.equal(existsSync(join(dirs.shelf, `${ID}.png`)), false);
});

test('letting one go now empties it from the shelf only', () => {
  const dirs = house();
  shelveFile(ID, new Date(), dirs);
  assert.equal(dropShelved(ID, dirs), true);
  assert.equal(listShelf(new Date(), dirs).length, 0);
  assert.equal(restoreFile(ID, dirs), false);
});

test('nothing but a real file id ever makes a path', () => {
  const dirs = house();
  assert.equal(shelveFile('../files', new Date(), dirs), false);
  assert.equal(restoreFile('../../etc', dirs), false);
  assert.equal(dropShelved('*', dirs), false);
});

test('a shelved file with the same bytes still in the house says it is a spare', () => {
  const dirs = house();
  const twin = '99999999-8888-4777-8666-555555555555';
  writeFileSync(join(dirs.files, `${twin}.png`), 'png bytes');
  shelveFile(ID, new Date(), dirs);
  assert.equal(listShelf(new Date(), dirs)[0].spareOf, twin);
});

test('a shelved file with no twin in the house is not called a spare', () => {
  const dirs = house();
  writeFileSync(join(dirs.files, '99999999-8888-4777-8666-555555555555.png'), 'png bytez');
  shelveFile(ID, new Date(), dirs);
  assert.equal(listShelf(new Date(), dirs)[0].spareOf, null);
});
