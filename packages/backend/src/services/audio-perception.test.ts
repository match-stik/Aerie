// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audioPerception, withListening, transcribeCallWithAstra } from './audio-perception.js';
import { existsSync, readFileSync } from 'node:fs';
import type { AgentRuntime, RuntimeTurnInput } from './runtimes/types.js';

const note = { type: 'localAudio' as const, path: '/test/voice.webm' };
const file = '11111111-2222-4333-8444-555555555555';
const sound = (model: string) => ['gpt-6.3-astra', 'native'].includes(model) ? [note] : [];
const input = { prompt: 'My transcript', model: 'plain' } as RuntimeTurnInput;
function mock() {
  const calls: string[] = [];
  const runtime = {
    async *runTurn(turn: RuntimeTurnInput) { calls.push(turn.prompt); yield { type: 'done', finishReason: 'complete' }; },
    abort: () => false,
  } as unknown as AgentRuntime;
  return { calls, runtime };
}
async function run(runtime: AgentRuntime) {
  const events: unknown[] = [];
  for await (const event of runtime.runTurn(input)) events.push(event);
  return events;
}

test('direct audio skips the helper; two other lanes share one pass without changing chat history', async () => {
  let reads = 0;
  const listen = audioPerception([file], async files => {
    reads++;
    assert.deepEqual(files, [note]);
    return 'A pause and three chimes.';
  }, sound);
  const { calls, runtime } = mock();
  assert.equal(withListening(runtime, listen, 'native'), runtime);
  assert.equal(reads, 0);
  await Promise.all([run(withListening(runtime, listen)), run(withListening(runtime, listen, 'plain'))]);
  assert.equal(reads, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
  assert.match(calls[0], /Astra.*secondhand/s);
  assert.ok(calls[0].includes('three chimes') && calls[0].endsWith(input.prompt));
  assert.equal(input.prompt, 'My transcript');
});

test('disabled, missing model, or a failed listen still sends the transcript', async () => {
  const { calls, runtime } = mock();
  assert.equal(withListening(runtime, undefined), runtime);
  let count = 0;
  const fail = async () => { count++; throw Error('unavailable'); };
  await run(withListening(runtime, audioPerception([file], fail, () => [])));
  await run(withListening(runtime, audioPerception([file], fail, sound)));
  assert.equal(count, 1);
  assert.ok(calls.every(p => p.includes('unavailable') && p.endsWith(input.prompt)));
});

test('stop while listening prevents the pending chat turn', async () => {
  const { calls, runtime } = mock();
  const listen = audioPerception([file], (_, signal) => new Promise(resolve => {
    signal.addEventListener('abort', () => resolve('discard'));
  }), sound);
  const wrapped = withListening(runtime, listen);
  const result = run(wrapped);
  assert.equal(wrapped.abort('stop'), true);
  assert.deepEqual(await result, [{ type: 'done', finishReason: 'aborted' }]);
  assert.deepEqual(calls, []);
});

test('Astra writes a recording out, and anything short of words hands it back to the transcribers', async () => {
  const { transcribeWithAstra } = await import('./audio-perception.js');
  const file = () => [{ type: 'localAudio' as const, path: '/x.m4a' }];
  assert.equal(await transcribeWithAstra('a', async () => '  hello there \n', file), 'hello there');
  assert.equal(await transcribeWithAstra('a', async () => { throw new Error('no plan'); }, file), '');
  assert.equal(await transcribeWithAstra('a', async () => '   ', file), '');
  let asked = false;
  assert.equal(await transcribeWithAstra('a', async () => { asked = true; return 'x'; }, () => []), '');
  assert.equal(asked, false);
});

test('a polite no about song lyrics is not a transcript', async () => {
  const { transcribeWithAstra, isListeningRefusal } = await import('./audio-perception.js');
  const file = () => [{ type: 'localAudio' as const, path: '/x.mp3' }];
  const no = 'Sorry, I can’t provide the full song lyrics. I can summarize the lyrics or transcribe a short excerpt.';
  assert.equal(isListeningRefusal(no.replace('’', "'")), true);
  assert.equal(await transcribeWithAstra('a', async () => no, file), '');
  assert.equal(isListeningRefusal('I can’t provide the lyrics to that one.'), true);
  assert.equal(isListeningRefusal('Sorry I was late, babes, traffic on the way home.'), false);
  assert.equal(await transcribeWithAstra('a', async () => 'Why are we sitting in silence?', file), 'Why are we sitting in silence?');
});

test('a call turn goes to Astra as a private temp file that is gone afterwards; no words or no audio model hands it back', async () => {
  const audio = Buffer.from('fake webm bytes');
  let seen = '';
  let bytes = '';
  const heard = await transcribeCallWithAstra(audio, 'audio/webm;codecs=opus', new AbortController().signal,
    async (files) => { seen = files[0].path; bytes = readFileSync(seen, 'utf8'); return '  pre-sort on a Wednesday  '; },
    () => true);
  assert.equal(heard, 'pre-sort on a Wednesday');
  assert.equal(bytes, 'fake webm bytes');
  assert.match(seen, /turn\.webm$/);
  assert.equal(existsSync(seen), false);

  assert.equal(await transcribeCallWithAstra(audio, 'audio/webm', new AbortController().signal, async () => '', () => true), '');
  assert.equal(await transcribeCallWithAstra(audio, 'audio/webm', new AbortController().signal, async () => { throw new Error('down'); }, () => true), '');
  let asked = false;
  assert.equal(await transcribeCallWithAstra(audio, 'audio/webm', new AbortController().signal, async () => { asked = true; return 'x'; }, () => false), '');
  assert.equal(asked, false);
});

test('the wait for a call turn grows with the recording, and stops growing at three minutes', async () => {
  const { callListenTimeoutMs } = await import('./audio-perception.js');
  assert.equal(callListenTimeoutMs(0), 30_000);
  assert.ok(callListenTimeoutMs(10 * 1024 * 1024) >= 120_000, 'ten minutes of talk gets two minutes');
  assert.equal(callListenTimeoutMs(500 * 1024 * 1024), 180_000);
});
