// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type KlondikeView, type TableauCard, EMPTY_STATS, autoTarget, findHint, isLegal, parseStats, recordGame } from './klondike-moves.js';

const up = (card: string): TableauCard => ({ card, faceUp: true });
const down = (card: string): TableauCard => ({ card, faceUp: false });

function table(over: Partial<KlondikeView>): KlondikeView {
  return {
    drawCount: 1,
    stock: [],
    waste: [],
    foundations: { spades: [], hearts: [], clubs: [], diamonds: [] },
    tableau: [[], [], [], [], [], [], []],
    moves: 0,
    wonAt: null,
    ...over,
  };
}

test('a second tap sends a card home before it looks at the columns', () => {
  const g = table({
    foundations: { spades: [], hearts: ['hearts-ace'], clubs: [], diamonds: [] },
    tableau: [[up('clubs-3')], [up('hearts-2')], [], [], [], [], []],
    waste: ['hearts-2'],
  });
  assert.deepEqual(autoTarget(g, { from: 'waste', card: 'hearts-2', count: 1 }), { to: 'foundation', toSuit: 'hearts' });
});

test('an ace goes to its own labelled slot', () => {
  const g = table({ waste: ['diamonds-ace'] });
  assert.deepEqual(autoTarget(g, { from: 'waste', card: 'diamonds-ace' }), { to: 'foundation', toSuit: 'diamonds' });
});

test('otherwise the first column that takes it, left to right', () => {
  const g = table({
    tableau: [[up('spades-9')], [up('hearts-6')], [up('clubs-6')], [], [], [], []],
    waste: ['diamonds-5'],
  });
  assert.deepEqual(autoTarget(g, { from: 'waste', card: 'diamonds-5' }), { to: 'tableau', toIndex: 2 });
});

test('a run moves as a whole onto a column, never onto its own', () => {
  const g = table({
    tableau: [[down('spades-2'), up('hearts-8'), up('clubs-7')], [up('spades-9')], [], [], [], [], []],
  });
  const run = { from: 'tableau' as const, index: 0, count: 2, card: 'hearts-8' };
  assert.deepEqual(autoTarget(g, run), { to: 'tableau', toIndex: 1 });
  assert.equal(isLegal(g, run, { to: 'tableau', toIndex: 0 }), false);
  // Two cards never go to a foundation at once.
  assert.equal(isLegal(g, run, { to: 'foundation', toSuit: 'hearts' }), false);
});

test('a king alone in its column is not shuffled to another empty one', () => {
  const g = table({ tableau: [[up('spades-king')], [], [], [], [], [], []] });
  assert.equal(autoTarget(g, { from: 'tableau', index: 0, count: 1, card: 'spades-king' }), null);
});

test('the hint picks a card home first, then a move that uncovers a card', () => {
  const home = table({ tableau: [[up('clubs-ace')], [], [], [], [], [], []], stock: ['x'] });
  assert.deepEqual(findHint(home), { kind: 'move', pick: { from: 'tableau', index: 0, count: 1, card: 'clubs-ace' }, target: { to: 'foundation', toSuit: 'clubs' } });

  const uncover = table({
    tableau: [[down('clubs-2'), up('hearts-5')], [up('spades-6')], [], [], [], [], []],
    stock: ['x'],
  });
  const hint = findHint(uncover);
  assert.equal(hint?.kind, 'move');
  if (hint?.kind === 'move') assert.deepEqual(hint.target, { to: 'tableau', toIndex: 1 });
});

test('with no move on the table the hint is to draw, and with nothing left it is none', () => {
  assert.deepEqual(findHint(table({ stock: ['spades-4'], tableau: [[up('spades-9')], [], [], [], [], [], []] })), { kind: 'draw' });
  assert.equal(findHint(table({ tableau: [[up('spades-9')], [up('clubs-9')], [], [], [], [], []] })), null);
});

test('stats count a deal once and a win once, keeping the best time and fewest moves', () => {
  let s = { ...EMPTY_STATS };
  const startedAt = '2026-11-28T10:00:00.000Z';
  s = recordGame(s, { startedAt, wonAt: null, moves: 3 });
  s = recordGame(s, { startedAt, wonAt: null, moves: 9 });
  assert.equal(s.played, 1);
  s = recordGame(s, { startedAt, wonAt: '2026-11-28T10:05:00.000Z', moves: 120 });
  s = recordGame(s, { startedAt, wonAt: '2026-11-28T10:05:00.000Z', moves: 120 });
  assert.deepEqual([s.played, s.won, s.bestSeconds, s.fewestMoves], [1, 1, 300, 120]);
  const second = '2026-11-28T11:00:00.000Z';
  s = recordGame(s, { startedAt: second, wonAt: '2026-11-28T11:10:00.000Z', moves: 95 });
  assert.deepEqual([s.played, s.won, s.bestSeconds, s.fewestMoves], [2, 2, 300, 95]);
});

test('stats that are missing or damaged read as a fresh start', () => {
  assert.deepEqual(parseStats(null), EMPTY_STATS);
  assert.deepEqual(parseStats('{not json'), EMPTY_STATS);
  assert.equal(parseStats('{"played":4,"won":"x"}').played, 4);
  assert.equal(parseStats('{"played":4,"won":"x"}').won, 0);
});
