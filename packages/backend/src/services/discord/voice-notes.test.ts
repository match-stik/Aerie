// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAudio, voiceNoteLines, withVoiceLines, type AudioAttachment } from './voice-notes.js';

const msg = (...atts: AudioAttachment[]) => ({ attachments: { values: () => atts } });

test('a Discord voice message and other audio files count as recordings; pictures do not', () => {
  assert.equal(isAudio({ url: 'u', contentType: 'audio/ogg', name: 'voice-message.ogg' }), true);
  assert.equal(isAudio({ url: 'u', contentType: null, name: 'ramble.m4a' }), true);
  assert.equal(isAudio({ url: 'u', contentType: 'image/png', name: 'cat.png' }), false);
});

test('a voice message arrives with its words, labeled, after whatever was typed', async () => {
  const lines = await voiceNoteLines(
    [msg({ url: 'https://cdn/voice-message.ogg', contentType: 'audio/ogg', name: 'voice-message.ogg', size: 1000 }), msg({ url: 'https://cdn/a.png', contentType: 'image/png' })],
    async (att) => (att.url.endsWith('.ogg') ? ' I am driving in now ' : 'never'),
  );
  assert.deepEqual(lines, ['[Voice note, written out] I am driving in now']);
  assert.equal(withVoiceLines('', lines), '[Voice note, written out] I am driving in now');
  assert.equal(withVoiceLines('hi', lines), 'hi\n[Voice note, written out] I am driving in now');
});

test('a recording that cannot be written out still says it came, never nothing', async () => {
  const failed = await voiceNoteLines([msg({ url: 'x', contentType: 'audio/ogg' })], async () => { throw new Error('down'); });
  assert.deepEqual(failed, ['[A voice note came through, but it could not be written out.]']);
  const blank = await voiceNoteLines([msg({ url: 'x', contentType: 'audio/ogg' })], async () => '');
  assert.deepEqual(blank, ['[A voice note came through, but it could not be written out.]']);
});
