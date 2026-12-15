// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { speechMp3Args, speechAudioFrom } from './voice-file.js';

test('a phone recording is turned into small mono speech mp3 on stdout', () => {
  const args = speechMp3Args('/tmp/x.m4a');
  assert.deepEqual(args.slice(args.indexOf('-ac'), args.indexOf('-ac') + 2), ['-ac', '1']);
  assert.ok(args.includes('16000') && args.includes('32k'));
  assert.equal(args[args.length - 1], 'pipe:1');
  // Only the file and the pipe, set before the input it governs.
  const w = args.indexOf('-protocol_whitelist');
  assert.ok(w >= 0 && w < args.indexOf('-i'));
  assert.equal(args[w + 1], 'file,pipe');
});

test('a real recording comes back as mp3 bytes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'voice-file-'));
  const src = join(dir, 'tone.m4a');
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'aac', src]); }
  catch { t.skip('no ffmpeg on this machine'); return; }
  const out = await speechAudioFrom(src, 'audio/mp4');
  assert.equal(out.mimeType, 'audio/mpeg');
  assert.ok(out.audio.length > 1000, `got ${out.audio.length} bytes`);
});

// Whisper can read the house's spelling hint back into the quiet stretches of a long recording ('Names may include
// Juniper, Rowan, Linnet, Linnet...') and sign off with 'Thanks for watching!'.
test('a written-out recording drops the echoed name hint and a stock sign-off, and keeps the words', async () => {
  const { cleanFileTranscript } = await import('./voice-file.js');
  const raw = "I made dinner early. Names may include Juniper, Rowan, Linnet, Linnet, Linnet. The way it goes. Names may include Juniper Rowan Ivy Linden Linnet Hazel Pepper Moss And I think it rained. Aerie. Names may include Juniper, Rowan. Long drive home. Thanks for watching!";
  const out = cleanFileTranscript(raw);
  assert.ok(!/Names may include/i.test(out), out);
  assert.ok(!/Thanks for watching/i.test(out), out);
  assert.match(out, /I made dinner early\. The way it goes\./);
  assert.match(out, /And I think it rained\./);
  assert.match(out, /Long drive home\.$/);
  assert.equal(cleanFileTranscript('She said thanks for watching the kids, which was nice.'), 'She said thanks for watching the kids, which was nice.');
});

test("the stock sign-off goes from the quiet gaps of a song too, and the person's own words stay", async () => {
  const { cleanFileTranscript } = await import('./voice-file.js');
  assert.equal(
    cleanFileTranscript('So I ran through the fire. Thank you for watching. And I held out my hand. Thanks for watching! My feet burn.'),
    'So I ran through the fire. And I held out my hand. My feet burn.');
  assert.equal(cleanFileTranscript('I said thank you for watching the cats while I was out.'), 'I said thank you for watching the cats while I was out.');
});
