// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The phone app is served straight out of dist while the house runs, and a plain vite build
// empties dist before it writes. A build that stopped halfway (killed, out of memory) would leave
// the app with no front page until the next good one. So the build goes to dist.next first, is
// checked, and only then takes dist's place; the build it replaced waits in dist.prev.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const live = join(here, 'dist'), next = join(here, 'dist.next'), prev = join(here, 'dist.prev');

/** What a finished build must have for the app to open: a page with something in it, and its code. */
export function whatIsMissing(folder) {
  const missing = [];
  const page = join(folder, 'index.html');
  if (!existsSync(page) || statSync(page).size === 0) missing.push('index.html');
  const assets = join(folder, 'assets');
  if (!existsSync(assets) || !readdirSync(assets).some(name => name.endsWith('.js'))) missing.push('assets/*.js');
  return missing;
}

function main() {
  rmSync(next, { recursive: true, force: true });
  // Vite's own script, run by this same node: 'npx' is npx.cmd on Windows, which a plain spawn cannot start.
  const viteBin = join(dirname(createRequire(import.meta.url).resolve('vite/package.json')), 'bin', 'vite.js');
  const built = spawnSync(process.execPath, [viteBin, 'build', '--outDir', 'dist.next', '--emptyOutDir', ...process.argv.slice(2)], { cwd: here, stdio: 'inherit' });
  if (built.error) console.error(built.error.message);
  if (built.status !== 0) {
    console.error('\nThe build did not finish, so the app as it stands stays as it was.');
    process.exit(built.status ?? 1);
  }
  const missing = whatIsMissing(next);
  if (missing.length) {
    console.error(`\nThe build finished without ${missing.join(' and ')}, so the app as it stands stays as it was.`);
    process.exit(1);
  }
  rmSync(prev, { recursive: true, force: true });
  if (existsSync(live)) renameSync(live, prev);
  renameSync(next, live);
  console.log('\nThe new build is in place; the one before it is kept in dist.prev.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
