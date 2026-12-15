// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recordingIds, codexAudioInputs } from './codex-audio.js';

const first = '11111111-2222-4333-8444-555555555555';
const second = 'cfdff41c-f652-45fb-9ada-03a1bfefb910';
const audio = { path: '/house/note.webm', mimeType: 'audio/webm', filename: 'note.webm' };
const lookup = (id: string) => id === first ? audio : id === second
  ? { ...audio, path: '/house/photo.jpg', mimeType: 'image/jpeg' } : null;
const cache = { models: [
  { slug: 'spoken', input_modalities: ['text', 'audio'] },
  { slug: 'silent', input_modalities: ['text', 'image'] },
] };

test('only explicit current recording IDs, never a link or pasted transcript, can attach sound', () => {
  assert.deepEqual(recordingIds({ text: '/api/files/' + first }), []);
  assert.deepEqual(recordingIds({ audioFileIds: first }), []);
  assert.deepEqual(recordingIds({ audioFileIds: [null, '../../x', first, second, first] }), [first, second]);
});

test('native audio follows the selected model, not its name or another model in the cache', () => {
  const never = () => { throw Error('should not open a file'); };
  for (const model of ['silent', 'unknown']) {
    assert.deepEqual(codexAudioInputs(model, [first], never, cache), []);
  }
  assert.deepEqual(codexAudioInputs('spoken', [first], never, {}), []);
  assert.deepEqual(codexAudioInputs('spoken', [first], never, { models: [null] }), []);
  assert.deepEqual(codexAudioInputs('spoken', [first, second, 'missing'], lookup, cache),
    [{ type: 'localAudio', path: audio.path }]);
});
