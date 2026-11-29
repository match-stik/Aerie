// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * The two things a key screen needs beyond saving: asking the house whether a
 * key works, and pasting without the long-press dance on a phone.
 *
 * The check runs on the house (POST /api/secrets/:name/test), which asks the
 * service itself; the browser never talks to the service and never gets the key
 * back. With a value it checks that draft before anything is saved; without
 * one it checks what is stored.
 */
import { apiFetch } from '../aerie';

export type KeyCheckStatus = 'ok' | 'rejected' | 'unsure' | 'unreachable' | 'malformed';

export interface KeyCheckResult {
  status: KeyCheckStatus;
  detail: string;
}

export async function checkKey(name: string, draft?: string): Promise<KeyCheckResult> {
  try {
    const res = await apiFetch(`/api/secrets/${encodeURIComponent(name)}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft && draft.trim() ? { value: draft } : {}),
    });
    if (res.status === 404) return { status: 'unsure', detail: 'This house is on an older version that can\'t test keys yet.' };
    if (!res.ok) return { status: 'unsure', detail: `The house couldn't run the test (${res.status}).` };
    const data = await res.json();
    const status = (['ok', 'rejected', 'unsure', 'unreachable', 'malformed'] as const).includes(data?.status) ? data.status : 'unsure';
    return { status, detail: typeof data?.detail === 'string' ? data.detail : '' };
  } catch {
    return { status: 'unreachable', detail: 'Couldn\'t reach the house to run the test.' };
  }
}

/** Whether a paste button can work here at all (a secure page with clipboard reading). */
export function canReadClipboard(): boolean {
  return typeof navigator !== 'undefined'
    && !!navigator.clipboard
    && typeof navigator.clipboard.readText === 'function'
    && (typeof window === 'undefined' || window.isSecureContext !== false);
}

/** The clipboard's text, or null when the browser or the person said no. */
export async function readClipboard(): Promise<string | null> {
  if (!canReadClipboard()) return null;
  try {
    const text = await navigator.clipboard.readText();
    return text || null;
  } catch {
    return null;
  }
}
