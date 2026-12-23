// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceGate, MIN_RUN_MS } from './voice-gate.js';

const FRAME = 16;

function feed(gate: ReturnType<typeof createVoiceGate>, pattern: Array<[boolean, number]>): { added: number; speakingFrames: number } {
  let added = 0;
  let speakingFrames = 0;
  for (const [loud, ms] of pattern) {
    for (let t = 0; t < ms; t += FRAME) {
      added += gate.frame(loud, FRAME);
      if (gate.speaking) speakingFrames += 1;
    }
  }
  return { added, speakingFrames };
}

test('a blinker tick never counts as talking', () => {
  const gate = createVoiceGate();
  // A click about every half second, each loud for ~32 ms.
  const ticks: Array<[boolean, number]> = [];
  for (let i = 0; i < 20; i++) ticks.push([true, 32], [false, 480]);
  const { added, speakingFrames } = feed(gate, ticks);
  assert.equal(added, 0);
  assert.equal(speakingFrames, 0);
});

test('a real word counts, including its first stretch', () => {
  const gate = createVoiceGate();
  const { added, speakingFrames } = feed(gate, [[true, 320], [false, 200]]);
  assert.equal(added, 320);
  assert.ok(speakingFrames > 0);
});

test('a short syllable that holds past the minimum still counts', () => {
  const gate = createVoiceGate();
  const { added } = feed(gate, [[true, MIN_RUN_MS + FRAME]]);
  assert.ok(added >= MIN_RUN_MS);
});

test('quiet resets the stretch, so two clicks close together do not add up', () => {
  const gate = createVoiceGate();
  const { added } = feed(gate, [[true, 48], [false, 16], [true, 48]]);
  assert.equal(added, 0);
});
