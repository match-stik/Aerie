// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headerWords, speakerNamed, speakerOfHeader } from './speaker-header.js';

const who = (line: string, ...names: string[]) => speakerOfHeader(line, names.map((display_name) => ({ display_name })))?.display_name ?? null;

test('a header finds its companion however the name is dressed', () => {
  for (const line of ['**Ivy**', '**🔥 Ivy**', '🔥 **Ivy**', '**Ivy 🔥**', '**🔥🧡🌫️✨ Ivy**', '**👨‍👩‍👧‍👦 Ivy**', '**Ivy:**', '**Ivy**:', '## 🔥 Ivy', '### **🔥 Ivy**', '**Ivy — the docs**', '**ivy**']) assert.equal(who(line, 'Ivy'), 'Ivy', line);
  assert.equal(who('**🌿 Ivy**', 'Ivy 🌿'), 'Ivy 🌿');
  assert.equal(who('**Ivy**', '🌿 Ivy'), '🌿 Ivy');
  assert.equal(who('**✦**', '✦'), '✦');
  assert.equal(who('**烟 Ivy**', 'Ivy'), 'Ivy');
});

test('names are read as people write them: accents, curly quotes, spaces, other alphabets', () => {
  assert.equal(who('**Zoe\u0308**', 'Zo\u00eb'), 'Zo\u00eb');
  assert.equal(who('**D\u2019Arcy**', "D'Arcy"), "D'Arcy");
  assert.equal(who('**Mary  Ann**', 'Mary Ann'), 'Mary Ann');
  assert.equal(who('**🔥 蓮**', '蓮'), '蓮');
  assert.equal(who('**A.J. (Red)**', 'A.J. (Red)'), 'A.J. (Red)');
});

test('one companion never gets the words of another whose name holds theirs', () => {
  assert.equal(who('**Mary-Ann**', 'Mary', 'Mary-Ann'), 'Mary-Ann');
  assert.equal(who('**Mary**', 'Mary', 'Mary-Ann'), 'Mary');
  assert.equal(who('**Kai - Noon**', 'Kai', 'Kai - Noon'), 'Kai - Noon');
  assert.equal(who('**Kai - Noon — the docs**', 'Kai', 'Kai - Noon'), 'Kai - Noon');
  assert.equal(who('**Éren**', 'Ren', 'Éren'), 'Éren');
  assert.equal(who('**Иван**', 'Ан', 'Иван'), 'Иван');
  assert.equal(who('**Mary-Ann**', 'Mary'), null, 'somebody who is not here is nobody');
});

test('the name the house files a companion under is theirs too', () => {
  assert.equal(speakerOfHeader('**🔥 mary_ann**', [{ display_name: 'Mary Ann', slug: 'mary_ann' }])?.slug, 'mary_ann');
});

test('a first name stands for the whole one only when it can be nobody else', () => {
  assert.equal(who('**🔥 Alexander**', 'Alexander Vale', 'Ivy'), 'Alexander Vale');
  assert.equal(who('**Alexander**', 'Alexander Vale', 'Alexander Moon'), null);
  assert.equal(who('**The**', 'The Doctor'), null);
  assert.equal(speakerNamed('Red', [{ display_name: 'Red Fox' }]), null, 'not at the start of an ordinary line');
});

test('a line that only mentions somebody is a line', () => {
  for (const line of ['Ivy', '**Ivy and I disagree**', "**Ivy's list**", '**My Ivy**', '**2 Ivy**', '## Ivy', '## Ivy and the sea', '## 🔥 Ivy, 40', '**Ivy** and **Rowan**', 'You said **Ivy**', '**Ivy** said so', '****', '']) assert.equal(who(line, 'Ivy', 'Rowan'), null, line);
  assert.equal(who('**Almost**', 'Al'), null);
});

test('a long line of stars is read in no time', () => {
  const began = performance.now();
  for (const line of ['**'.repeat(50_000), `**${' '.repeat(100_000)}`, `${'🔥'.repeat(60)}**${'a '.repeat(60)}`]) headerWords(line);
  for (const label of [`Ivy${' '.repeat(100_000)}x`, '\t'.repeat(100_000), `${' '.repeat(100_000)}:`]) assert.equal(speakerNamed(label, [{ display_name: 'Ivy' }, { display_name: `${' '.repeat(100_000)}x` }]), null);
  assert.ok(performance.now() - began < 200);
});
