// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { withoutOwnAttachmentMarkers } from './edit-sentinels.js';

const meta = { attachments: [{ url: '/api/files/a6ec', contentType: 'image' }, { url: '/api/files/zz9', filename: 'notes.zip' }] };

test("an edit hands back its own pictures' markers and they are not stored again", () => {
  assert.equal(withoutOwnAttachmentMarkers('Hello there. [IMG]:/api/files/a6ec', meta), 'Hello there.');
  // Two edits' worth, and a file marker with its name in it.
  assert.equal(withoutOwnAttachmentMarkers('Hi [IMG]:/api/files/a6ec [IMG]:/api/files/a6ec [FILE:notes.zip]:/api/files/zz9', meta), 'Hi');
});

test('a marker for something that is not this message\'s own attachment is left alone', () => {
  assert.equal(withoutOwnAttachmentMarkers('Look [IMG]:/api/files/other', meta), 'Look [IMG]:/api/files/other');
  assert.equal(withoutOwnAttachmentMarkers('No pictures here.', null), 'No pictures here.');
});
