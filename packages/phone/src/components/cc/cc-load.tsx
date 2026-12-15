// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Command Center's page loads, all through one door. Each page used to ask for its pieces with Promise.all and
// swallow any failure, so one call that failed blanked the whole page with no word: an empty day and a broken one
// looked the same. Now every piece that fails comes back as {} and the page gets told how many failed.
import React from 'react';
import { apiFetch } from '../../aerie';
import { cn } from '../../lib/utils';

export const CC_API = '/api/cc';

/** Fetch each path; a failed or non-JSON answer comes back as {} and is counted in `failed`. */
export async function ccLoad(paths: string[]): Promise<{ results: any[]; failed: number }> {
  const settled = await Promise.allSettled(paths.map(async (p) => {
    const r = await apiFetch(`${CC_API}${p}`);
    if (!r.ok) throw new Error(String(r.status));
    const body = await r.json();
    if (!body || typeof body !== 'object') throw new Error('not json');
    return body;
  }));
  return {
    results: settled.map((s) => (s.status === 'fulfilled' ? s.value : {})),
    failed: settled.filter((s) => s.status === 'rejected').length,
  };
}

/** The line a page shows when part of it did not load, with a way to try again. */
export function CcLoadError({ failed, onRetry, className }: { failed: number; onRetry: () => void; className?: string }) {
  if (!failed) return null;
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs', className)} style={{ borderColor: '#f87171', color: '#f87171' }} role="alert">
      <span>{failed === 1 ? 'Part of this page did not load.' : `${failed} parts of this page did not load.`}</span>
      <button type="button" onClick={onRetry} className="shrink-0 underline">Try again</button>
    </div>
  );
}
