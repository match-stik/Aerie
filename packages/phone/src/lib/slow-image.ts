// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * A recorder for pictures that are slow to show in the chat.
 *
 * The house hands a picture over in a few milliseconds and a sticker carries a month-long cache, so the wait is
 * somewhere between the box and the screen, and nothing on the box can see which part. When a picture takes
 * longer than SLOW_MS from the moment its bubble drew to the moment it showed, this posts one line to the error
 * log as [client-error] slow-image, split into the parts the phone can see: how long the picture waited before
 * it was asked for, how long the download took, and how long after arriving it took to show, with the
 * connection as the phone reports it. One every fifteen seconds at most, twenty a session.
 */
import { apiFetch } from '../aerie';

export const SLOW_MS = 2500;
const GAP_MS = 15_000;
const MAX_PER_SESSION = 20;

let sent = 0;
let lastAt = 0;
let bufferSized = false;

/** The parts of one slow load, as the phone saw them. Exported for the test. */
export function slowImageDetail(input: {
  kind: string;
  src: string;
  mountedAt: number;
  shownAt: number;
  entry?: { startTime: number; duration: number; responseEnd: number } | null;
  connection?: { effectiveType?: string; rtt?: number; downlink?: number; saveData?: boolean } | null;
  hidden?: string;
  width?: number;
}): Record<string, unknown> | null {
  const total = Math.round(input.shownAt - input.mountedAt);
  if (!(total >= SLOW_MS)) return null;
  let path = input.src;
  try { const u = new URL(input.src, 'https://house.invalid'); path = u.pathname + u.search; } catch { /* keep it */ }
  const e = input.entry;
  return {
    kind: input.kind,
    ms: total,
    ...(e ? {
      waitedBeforeAsking: Math.max(0, Math.round(e.startTime - input.mountedAt)),
      download: Math.round(e.duration),
      afterArriving: Math.max(0, Math.round(input.shownAt - e.responseEnd)),
    } : { timing: 'none (likely from the cache)' }),
    ...(input.connection ? {
      net: input.connection.effectiveType, rtt: input.connection.rtt, downlink: input.connection.downlink,
      ...(input.connection.saveData ? { saveData: true } : {}),
    } : {}),
    hidden: input.hidden,
    w: input.width,
    path: path.slice(0, 160),
  };
}

// When each picture first came on screen. A picture below the fold, or in a lazy grid, can sit for minutes
// before anybody scrolls to it, and timing it from when its bubble drew counted that as waiting: grid
// pictures were logged at five minutes and an hour. The clock starts when it is first seen instead.
const seenAt = new WeakMap<Element, number>();
let watcher: IntersectionObserver | null = null;

/** Pass as a picture's ref so the recorder knows when it came on screen. */
export function watchImage(img: HTMLImageElement | null): void {
  if (!img || typeof IntersectionObserver === 'undefined') return;
  watcher ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting && !seenAt.has(e.target)) {
        seenAt.set(e.target, performance.now());
        watcher?.unobserve(e.target);
      }
    }
  });
  watcher.observe(img);
}

/** Call from a picture's onLoad with the time its bubble drew (performance.now()). */
export function noteImageShown(img: HTMLImageElement, mountedAt: number, kind: string): void {
  try {
    if (watcher) {
      const seen = seenAt.get(img);
      watcher.unobserve(img);
      // Loaded before it was ever on screen: nobody waited for it.
      if (seen === undefined) return;
      mountedAt = Math.max(mountedAt, seen);
    }
    if (!bufferSized && typeof performance.setResourceTimingBufferSize === 'function') {
      performance.setResourceTimingBufferSize(1500);
      bufferSized = true;
    }
    const shownAt = performance.now();
    if (shownAt - mountedAt < SLOW_MS) return;
    if (sent >= MAX_PER_SESSION || Date.now() - lastAt < GAP_MS) return;
    const src = img.currentSrc || img.src;
    const entries = performance.getEntriesByName(src) as PerformanceResourceTiming[];
    const entry = entries.length ? entries[entries.length - 1] : null;
    const detail = slowImageDetail({
      kind, src, mountedAt, shownAt,
      entry: entry && entry.startTime >= mountedAt - 50 ? entry : null,
      connection: (navigator as unknown as { connection?: { effectiveType?: string; rtt?: number; downlink?: number; saveData?: boolean } }).connection ?? null,
      hidden: document.visibilityState,
      width: img.naturalWidth,
    });
    if (!detail) return;
    sent += 1;
    lastAt = Date.now();
    void apiFetch('/api/client-errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ where: 'slow-image', message: JSON.stringify(detail) }),
    }).catch(() => {});
  } catch { /* a recorder never breaks a picture */ }
}
