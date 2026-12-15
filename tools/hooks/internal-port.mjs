// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The house's internal port: INTERNAL_PORT if set, else server.internal_port in
// the aerie.yaml two folders up, else the default 3012. A house that moved it
// is read, not assumed (the fourth kit sweep, Dec 9 2026,
// found 3013 typed in here, so a kit install's banner never arrived).
export function internalPort(env = process.env, yamlText = null) {
  const fromEnv = parseInt(env.INTERNAL_PORT || '', 10);
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv;
  let text = yamlText;
  if (text === null) {
    try { text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'aerie.yaml'), 'utf8'); } catch { text = ''; }
  }
  // An indented key, the way server: holds it; a commented-out line is skipped.
  const m = /^[ \t]+internal_port:[ \t]*(\d+)/m.exec(text.replace(/^[ \t]*#.*$/gm, ''));
  return m ? parseInt(m[1], 10) : 3012;
}

