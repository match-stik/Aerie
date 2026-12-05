// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Where your own Mash-up lines are kept: on this device, and in the house so the phone and the laptop roll the same
// lists. The lines themselves, and how they join the library, are in lines.ts.
import { apiFetch } from '../../../aerie';
import { applyLines, cleanLines, type OwnLines } from './lines';

const KEEP = 'aerie-studio-mashup-lines';

export function readLocalLines(): OwnLines {
  try { return cleanLines(JSON.parse(localStorage.getItem(KEEP) || '{}')); } catch { return {}; }
}

function writeLocalLines(lines: OwnLines) {
  try { localStorage.setItem(KEEP, JSON.stringify(lines)); } catch { /* private mode: still right for this visit */ }
}

/** The lines from the house, or null if the house can't answer yet (an older backend answers its page instead). */
export async function fetchHouseLines(): Promise<OwnLines | null> {
  try {
    const res = await apiFetch('/api/studio/mashup/lines');
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    const body = await res.json() as { lines?: unknown };
    return body && typeof body === 'object' && 'lines' in body ? cleanLines(body.lines) : null;
  } catch { return null; }
}

/** Keep the lines here and in the house. */
export async function saveLines(lines: OwnLines): Promise<void> {
  writeLocalLines(lines);
  applyLines(lines);
  try {
    await apiFetch('/api/studio/mashup/lines', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines }) });
  } catch { /* the house catches up on the next save */ }
}

// The house's own lines are in from the first roll, with whatever you added on this device.
applyLines(readLocalLines());
