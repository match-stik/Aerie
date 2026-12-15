// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert';
import { dailyWord, dayKey, emptyStats, keyStatus, packFor, parseStats, recordGame, scoreGuess, PACKS } from './passcode-logic';

test('a letter guessed twice against a key that holds it once is marked once, on the green', () => {
  // PIXEL has one E, in the fourth place; LEVEL's first E must not show yellow.
  assert.deepStrictEqual(scoreGuess('LEVEL', 'PIXEL'), ['absent', 'absent', 'absent', 'correct', 'correct']);
});

test('a green elsewhere uses up the only copy', () => {
  assert.deepStrictEqual(scoreGuess('EERIE', 'CACHE'), ['absent', 'absent', 'absent', 'absent', 'correct']);
  assert.deepStrictEqual(scoreGuess('TOKEN', 'NODES'), ['absent', 'correct', 'absent', 'correct', 'present']);
  assert.deepStrictEqual(scoreGuess('ADDED', 'BYTES'), ['absent', 'absent', 'absent', 'correct', 'absent']);
});

test('yellows go to the first copies out of place, no more than the key holds', () => {
  // SEEDS holds two E's; one is matched green, so EERIE gets one yellow, on its first E.
  assert.deepStrictEqual(scoreGuess('EERIE', 'SEEDS'), ['present', 'correct', 'absent', 'absent', 'absent']);
  // EMBER holds two E's, none in place: GEESE's first two E's are yellow, the third is not.
  assert.deepStrictEqual(scoreGuess('GEESE', 'EMBER'), ['absent', 'present', 'present', 'absent', 'absent']);
});

test('only as many yellows as the key has copies', () => {
  assert.deepStrictEqual(scoreGuess('SALSA', 'STACK'), ['correct', 'present', 'absent', 'absent', 'absent']);
  assert.deepStrictEqual(scoreGuess('ERROR', 'ARRAY'), ['absent', 'correct', 'correct', 'absent', 'absent']);
});

test('the right word is all green', () => {
  assert.deepStrictEqual(scoreGuess('QUEUE', 'QUEUE'), Array(5).fill('correct'));
});

test('a key shows the best mark its letter has earned', () => {
  assert.strictEqual(keyStatus('E', ['LEVEL'], 'PIXEL'), 'correct');
  assert.strictEqual(keyStatus('V', ['LEVEL'], 'PIXEL'), 'absent');
  assert.strictEqual(keyStatus('L', ['LEVEL'], 'PIXEL'), 'correct');
  assert.strictEqual(keyStatus('Q', ['LEVEL'], 'PIXEL'), 'unused');
  assert.strictEqual(keyStatus('E', ['TOKEN', 'LEVEL'], 'PIXEL'), 'correct');
});

test('every pack word is five capital letters, with no repeats', () => {
  for (const p of PACKS) {
    assert.ok(p.words.length >= 30, p.id);
    assert.equal(new Set(p.words).size, p.words.length, p.id);
    for (const w of p.words) assert.match(w, /^[A-Z]{5}$/, `${p.id} ${w}`);
  }
});

test('the daily word holds for a day and a pack, and moves on', () => {
  const tech = packFor('tech');
  assert.equal(dailyWord(tech, '2026-11-29'), dailyWord(tech, '2026-11-29'));
  assert.ok(tech.words.includes(dailyWord(tech, '2026-11-29')));
  const days = Array.from({ length: 20 }, (_, i) => dailyWord(tech, `2026-12-${String(i + 1).padStart(2, '0')}`));
  assert.ok(new Set(days).size > 5);
});

test('the day key is the local date', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('a win grows the streak and the spread; a loss ends the streak', () => {
  let s = emptyStats();
  s = recordGame(s, true, 3);
  s = recordGame(s, true, 4, { pack: 'night', day: '2026-11-29' });
  assert.equal(s.streak, 2);
  assert.equal(s.bestStreak, 2);
  assert.deepEqual(s.spread, [0, 0, 1, 1, 0, 0]);
  assert.equal(s.dailyDone.night, '2026-11-29');
  s = recordGame(s, false, 6);
  assert.equal(s.streak, 0);
  assert.equal(s.bestStreak, 2);
  assert.equal(s.played, 3);
  assert.equal(s.won, 2);
});

test('broken saved stats fall back to fresh ones', () => {
  assert.deepEqual(parseStats('nope'), emptyStats());
  assert.deepEqual(parseStats(null), emptyStats());
  const s = parseStats(JSON.stringify({ played: 4, won: -2, spread: [1, 2], dailyDone: { tech: '2026-11-28', x: 'y' } }));
  assert.equal(s.played, 4);
  assert.equal(s.won, 0);
  assert.deepEqual(s.spread, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(s.dailyDone, { tech: '2026-11-28' });
});
