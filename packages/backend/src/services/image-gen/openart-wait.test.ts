// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A picture OpenArt has taken is already paid for, so a dropped connection
// while waiting must ask again rather than give the picture up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadOpenArtResult, waitForOpenArtRun } from './openart.js';
import { ImageGenError, OpenArtHttpError } from './common.js';

const pause = async (): Promise<void> => undefined;
const DONE = JSON.stringify({ status: 'COMPLETED', resources: [{ url: 'https://x/y.png' }] });
function script(steps: Array<string | Error>) {
  let i = 0;
  const call = async (): Promise<string> => {
    const step = steps[Math.min(i++, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step;
  };
  return { call, calls: () => i };
}
const opts = (call: () => Promise<string>) => ({ label: 'The picture', timeoutMs: 60_000, call, pause });

test('a dropped line, a 503, a 429 and a garbled answer are all asked again', async () => {
  const s = script([new TypeError('fetch failed'), new OpenArtHttpError('wait', 503), new OpenArtHttpError('wait', 429), 'not json', '{"status":"RUNNING"}', DONE]);
  const done = await waitForOpenArtRun('run-1', opts(s.call));
  assert.equal(done.resources?.[0]?.url, 'https://x/y.png');
  assert.equal(s.calls(), 6);
});

test('a refusal is not asked again', async () => {
  for (const no of [new OpenArtHttpError('wait', 401), new ImageGenError('OpenArt wait: unknown run')]) {
    const s = script([no, DONE]);
    await assert.rejects(waitForOpenArtRun('run-1', opts(s.call)), (e) => e === no);
    assert.equal(s.calls(), 1);
  }
});

test('a failed run says so plainly', async () => {
  const s = script(['{"status":"FAILED","error":"flagged"}']);
  await assert.rejects(waitForOpenArtRun('run-1', opts(s.call)), /The picture failed: flagged/);
});

test('ten faults in a row, or the deadline, end it and name the run', async () => {
  const s = script([new TypeError('fetch failed')]);
  await assert.rejects(waitForOpenArtRun('run-9', opts(s.call)), /run run-9 in your OpenArt history/);
  assert.equal(s.calls(), 10);
  const late = script(['{"status":"RUNNING"}']);
  await assert.rejects(waitForOpenArtRun('run-9', { ...opts(late.call), startedAt: Date.now() - 120_000 }), /longer than 1 min.*run-9/);
});

test('the download is tried again when the line drops, and not when the file is gone', async () => {
  let n = 0;
  const flaky = (async () => { n++; if (n < 3) throw new TypeError('terminated'); return new Response('png'); }) as unknown as typeof fetch;
  assert.equal((await downloadOpenArtResult('https://x', { timeoutMs: 1000, get: flaky, pause })).toString(), 'png');
  assert.equal(n, 3);
  let m = 0;
  const gone = (async () => { m++; return new Response('', { status: 404 }); }) as unknown as typeof fetch;
  await assert.rejects(downloadOpenArtResult('https://x', { timeoutMs: 1000, get: gone, pause }), /404.*OpenArt history/);
  assert.equal(m, 1);
});
