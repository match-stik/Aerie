// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseChangelog } from './commands.js';

test("Claude Code's changelog splits into versions, newest first, plain lines", () => {
  const text = [
    '# Changelog',
    '',
    '## 2.1.332',
    '',
    '- Added skills from MCP servers (beta). They show as `server:skill`',
    '- Fixed a freeze',
    '',
    '## 2.1.331',
    '* Fixed another thing',
  ].join('\n');
  const v = parseChangelog(text);
  assert.deepEqual(v.map((x) => x.version), ['2.1.332', '2.1.331']);
  assert.deepEqual(v[0].lines, ['Added skills from MCP servers (beta). They show as server:skill', 'Fixed a freeze']);
  assert.deepEqual(v[1].lines, ['Fixed another thing']);
});

test('a page with no version headings is no versions', () => {
  assert.deepEqual(parseChangelog('<html>not found</html>'), []);
});
