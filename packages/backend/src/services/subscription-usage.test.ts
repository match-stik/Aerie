// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeUsageFromStatusLine, getClaudeUsage, parseCodexLiveUsage, parseCodexTokenCountLine, parseStatusLineReading } from './subscription-usage.js';

test('the status-line reading becomes the meter, and says only what it knows', () => {
  const reading = parseStatusLineReading({
    readAt: '2026-11-29T17:56:46.302Z',
    fiveHour: { percent: 42, resetsAt: '2026-11-30T00:53:20.000Z' },
    sevenDay: { percent: 61, resetsAt: '2026-12-04T16:00:00.000Z' },
  });
  assert.ok(reading);
  const usage = claudeUsageFromStatusLine(reading);
  assert.equal(usage.fiveHourPercent, 42);
  assert.equal(usage.weeklyPercent, 61);
  assert.equal(usage.readAt, '2026-11-29T17:56:46.302Z');
  assert.equal(usage.source, 'status-line');
  assert.deepEqual(usage.limits.map((l) => [l.kind, l.percent]), [['session', 42], ['weekly_all', 61]]);
  // Nothing it cannot see is claimed: no extra-usage state, no plan name.
  assert.equal(usage.extraUsage, null);
  assert.equal(usage.subscriptionType, 'unknown');
});

test('a reading with no numbers or no time is not a reading', () => {
  assert.equal(parseStatusLineReading({ readAt: '2026-11-29T17:56:46Z' }), null);
  assert.equal(parseStatusLineReading({ fiveHour: { percent: 3 } }), null);
  assert.equal(parseStatusLineReading('<html>'), null);
});

test('the meter reads the file the hook wrote, and says plainly when there is none', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-'));
  const file = join(dir, 'claude-status-line.json');
  const screenFile = join(dir, 'claude-usage-screen.json');
  await assert.rejects(() => getClaudeUsage(file, { screenFile }), /No reading yet/);
  writeFileSync(file, JSON.stringify({ readAt: '2026-11-29T18:00:00Z', fiveHour: { percent: 7, resetsAt: null }, sevenDay: null }));
  const usage = await getClaudeUsage(file, { screenFile });
  assert.equal(usage.fiveHourPercent, 7);
  assert.equal(usage.limits.length, 1);
});

test('parses a real-shaped Codex token_count stamp', () => {
  const usage = parseCodexTokenCountLine({
    timestamp: '2026-07-22T06:45:10.410Z',
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: { total_token_usage: { total_tokens: 22151 } },
      rate_limits: {
        limit_id: 'codex',
        primary: { used_percent: 88.0, window_minutes: 10080, resets_at: 1785259844 },
        secondary: null,
        plan_type: 'plus',
      },
    },
  });
  assert.ok(usage);
  assert.equal(usage.usedPercent, 88);
  assert.equal(usage.windowMinutes, 10080);
  assert.equal(usage.resetsAt, new Date(1785259844 * 1000).toISOString());
  assert.equal(usage.planType, 'plus');
  assert.equal(usage.capturedAt, '2026-07-22T06:45:10.410Z');
  assert.equal(usage.secondary, null);
  assert.equal(usage.limitReached, null);
});

test('Codex secondary window, credits, and limit-reached pass through', () => {
  const usage = parseCodexTokenCountLine({
    timestamp: '2026-07-22T06:45:10.410Z',
    payload: {
      type: 'token_count',
      rate_limits: {
        primary: { used_percent: 42.0, window_minutes: 300, resets_at: 1785259844 },
        secondary: { used_percent: 88.0, window_minutes: 10080, resets_at: 1785259900 },
        credits: { has_credits: true, unlimited: false, balance: '12.50' },
        plan_type: 'plus',
        rate_limit_reached_type: 'secondary',
      },
    },
  });
  assert.ok(usage);
  assert.equal(usage.usedPercent, 42);
  assert.ok(usage.secondary);
  assert.equal(usage.secondary.usedPercent, 88);
  assert.equal(usage.secondary.windowMinutes, 10080);
  assert.equal(usage.secondary.resetsAt, new Date(1785259900 * 1000).toISOString());
  assert.equal(usage.creditsBalance, '12.50');
  assert.equal(usage.hasCredits, true);
  assert.equal(usage.creditsUnlimited, false);
  assert.equal(usage.limitReached, 'secondary');
});

test('non-token_count lines and stamps without rate limits return null', () => {
  assert.equal(parseCodexTokenCountLine({ type: 'event_msg', payload: { type: 'agent_message' } }), null);
  assert.equal(
    parseCodexTokenCountLine({ type: 'event_msg', payload: { type: 'token_count', info: {} } }),
    null,
  );
  assert.equal(
    parseCodexTokenCountLine({
      payload: { type: 'token_count', rate_limits: { primary: { used_percent: 'high' } } },
    }),
    null,
  );
});

test('parses the live Codex usage answer into the stamp shape', () => {
  const readAt = new Date('2026-11-01T13:20:00.000Z');
  const usage = parseCodexLiveUsage({
    plan_type: 'plus',
    rate_limit: {
      limit_reached: false,
      primary_window: { used_percent: 12, limit_window_seconds: 18000, reset_at: 1793557166 },
      secondary_window: { used_percent: 55, limit_window_seconds: 604800, reset_at: 1793783807 },
    },
    credits: { has_credits: false, unlimited: false, balance: '0' },
  }, readAt);
  assert.ok(usage);
  assert.equal(usage.usedPercent, 12);
  assert.equal(usage.windowMinutes, 300);
  assert.equal(usage.resetsAt, new Date(1793557166 * 1000).toISOString());
  assert.equal(usage.secondary?.usedPercent, 55);
  assert.equal(usage.secondary?.windowMinutes, 10080);
  assert.equal(usage.capturedAt, readAt.toISOString());
  assert.equal(usage.planType, 'plus');
  assert.equal(usage.creditsBalance, '0');
  assert.equal(usage.limitReached, null);
});

test('a live Codex answer with no window is not a reading', () => {
  assert.equal(parseCodexLiveUsage({ plan_type: 'plus' }, new Date()), null);
  assert.equal(parseCodexLiveUsage({ rate_limit: { primary_window: {} } }, new Date()), null);
});

// Two programs rotating one token can sign Claude Code out (outside review,
// Nov 20 2026): the meter leaves the refresh to the CLI unless a house asks.
