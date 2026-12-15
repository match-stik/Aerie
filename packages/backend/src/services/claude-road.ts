// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * Which road a Claude model runs on. A house signed in to Claude Code runs Claude there, on its plan; a house with only an Anthropic key runs
 * the same models through the key. When a house has both, the Providers page has one switch, and nothing else in
 * the house has to know which.
 *
 * The sign-in is checked by its file being there and nothing more; the house never reads or uses it.
 */
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { getConfig, setConfig } from './db/config.js';
import { installedVersion } from './claude-code-update.js';

export type ClaudeRoadChoice = 'auto' | 'cli' | 'key';
export const CLAUDE_ROAD_KEY = 'models.claude_road';

export function claudeCodeSignedIn(): boolean {
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return true;
  const home = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  if (existsSync(join(home, '.credentials.json'))) return true;
  // macOS keeps the sign-in in the keychain, where a file check can't see it; an installed Claude Code stands in.
  return process.platform === 'darwin' && !!installedVersion();
}

export function readClaudeRoadChoice(): ClaudeRoadChoice {
  const v = (getConfig(CLAUDE_ROAD_KEY) || '').trim();
  return v === 'cli' || v === 'key' ? v : 'auto';
}

export function writeClaudeRoadChoice(choice: unknown): ClaudeRoadChoice {
  const v: ClaudeRoadChoice = choice === 'cli' || choice === 'key' ? choice : 'auto';
  setConfig(CLAUDE_ROAD_KEY, v);
  return v;
}

/** The road Claude takes now. With neither, it is the Claude Code road, so the list still shows what setting it up gives. */
export function claudeRoad(opts: { signedIn: boolean; hasKey: boolean; choice: ClaudeRoadChoice }): 'cli' | 'key' {
  if (opts.choice === 'key' && opts.hasKey) return 'key';
  if (opts.choice === 'cli' && opts.signedIn) return 'cli';
  if (opts.signedIn) return 'cli';
  if (opts.hasKey) return 'key';
  return 'cli';
}
