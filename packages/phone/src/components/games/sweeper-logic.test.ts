// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio } from './arcade-kit.js';
import {
  type Board, LEVELS, chord, countNeighbours, emptyBoard, flagsAround, isCleared, layMines,
  neighbours, numberInk, reveal, revealMines, toggleFlag,
} from './sweeper-logic.js';

/** A board from a picture: '*' is a mine, anything else is safe. */
function boardOf(rows: string[]): Board {
  const b = emptyBoard(rows.length, rows[0].length);
  rows.forEach((line, r) => [...line].forEach((ch, c) => { b[r][c].isMine = ch === '*'; }));
  return countNeighbours(b);
}

test('a corner has three neighbours, an edge five, the middle eight', () => {
  assert.equal(neighbours(9, 9, 0, 0).length, 3);
  assert.equal(neighbours(9, 9, 0, 4).length, 5);
  assert.equal(neighbours(9, 9, 4, 4).length, 8);
});

test('every safe cell counts the mines touching it', () => {
  const b = boardOf([
    '*..',
    '...',
    '..*',
  ]);
  assert.deepEqual(b.map((row) => row.map((c) => (c.isMine ? '*' : String(c.neighborMines))).join('')), [
    '*10',
    '121',
    '01*',
  ]);
});

test('the first tap is never a mine, nor the ring around it, at every level', () => {
  for (const level of LEVELS) {
    for (let run = 0; run < 25; run++) {
      const r = Math.floor(Math.random() * level.rows);
      const c = Math.floor(Math.random() * level.cols);
      const b = layMines(emptyBoard(level.rows, level.cols), r, c, level.mines);
      const mines = b.flat().filter((cell) => cell.isMine).length;
      assert.equal(mines, level.mines, level.id);
      for (const [nr, nc] of [[r, c] as [number, number], ...neighbours(level.rows, level.cols, r, c)]) {
        assert.equal(b[nr][nc].isMine, false, `${level.id} mine at ${nr},${nc} beside the first tap`);
      }
      assert.equal(reveal(b, r, c).hit, null);
    }
  }
});

test('a tap on a quiet cell floods open, and a flag is never opened', () => {
  const b = toggleFlag(boardOf([
    '....',
    '....',
    '...*',
  ]), 0, 3);
  const { board, hit } = reveal(b, 0, 0);
  assert.equal(hit, null);
  assert.equal(board[0][3].isRevealed, false);
  assert.equal(board[1][1].isRevealed, true);
  assert.equal(board[2][3].isRevealed, false);
});

test('chording a number whose flags match opens the rest of its neighbours', () => {
  let b = boardOf([
    '*..',
    '...',
    '...',
  ]);
  b = reveal(b, 1, 1).board; // a 1
  b = toggleFlag(b, 0, 0);
  assert.equal(flagsAround(b, 1, 1), 1);
  const { board, hit } = chord(b, 1, 1);
  assert.equal(hit, null);
  assert.ok(isCleared(board));
});

test('chording with too few flags does nothing, and with a wrong flag it hits the mine', () => {
  let b = boardOf([
    '*..',
    '...',
    '...',
  ]);
  b = reveal(b, 1, 1).board;
  assert.equal(chord(b, 1, 1).board, b);
  const wrong = toggleFlag(b, 0, 1);
  const { hit } = chord(wrong, 1, 1);
  assert.deepEqual(hit, [0, 0]);
});

test('flagging leaves the board it was given untouched', () => {
  const b = boardOf(['..', '.*']);
  const flagged = toggleFlag(b, 0, 0);
  assert.equal(b[0][0].isFlagged, false);
  assert.equal(flagged[0][0].isFlagged, true);
  assert.equal(toggleFlag(flagged, 0, 0)[0][0].isFlagged, false);
});

test('a loss shows every unflagged mine', () => {
  const b = revealMines(toggleFlag(boardOf(['*.', '.*']), 0, 0));
  assert.equal(b[1][1].isRevealed, true);
  assert.equal(b[0][0].isRevealed, false);
  assert.equal(b[0][0].isFlagged, true);
});

test('each number reads at 4.5 to 1 on dark and light panels', () => {
  for (const panel of ['#0d0d14', '#16161f', '#1f1b2e']) {
    for (let n = 1; n <= 8; n++) assert.ok(contrastRatio(numberInk(n, false), panel) >= 4.5, `${n} on ${panel}`);
  }
  for (const panel of ['#ffffff', '#f4efe9', '#ece7f2']) {
    for (let n = 1; n <= 8; n++) assert.ok(contrastRatio(numberInk(n, true), panel) >= 4.5, `${n} on ${panel}`);
  }
});

test('the numbers wear their theme: four accents and their text-leaning twins, each readable on the open cell', async () => {
  const { themedNumberInks } = await import('./sweeper-logic');
  const { PALETTES } = await import('../../lib/palettes');
  for (const pal of PALETTES) {
    for (const light of [true, false]) {
      const side: any = light ? pal.day : pal.night;
      const behind = side.surface;
      const inks = themedNumberInks([side.primary, side.secondary, side.glow, side.spark], side.text, behind, light);
      assert.equal(inks.length, 8);
      inks.forEach((c, i) => assert.ok(contrastRatio(c, behind) >= 4.5, `${pal.id} ${light ? 'day' : 'night'} ${i + 1}: ${c} on ${behind}`));
    }
  }
  // The control: the classic set's 1 is a fixed blue whatever the theme; theirs is not.
  const garnet = themedNumberInks(['#9B1B30', '#6E1423', '#C9CCD3', '#7F91B2'], '#EEE4E2', '#1B1214', false);
  assert.notEqual(garnet[0].toLowerCase(), '#7cb4ff');
});
