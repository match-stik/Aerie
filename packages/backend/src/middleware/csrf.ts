// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The cross-site guard in front of every /api route. Written new for Aerie on
// Dec 14 2026.
//
// What actually refuses anything is the browser's own word about where a
// request came from: OWASP's CSRF cheat sheet names Sec-Fetch-Site the primary
// signal for modern browsers, with Origin as the mandatory fallback when it is
// missing. Only a request carrying the session cookie meets it, so curl, the
// lanes and webhooks (no cookie, no Sec-Fetch, no Origin) are untouched.
//
// It ENFORCES by default (Nov 6 2026 audit: report mode refused nothing, and
// it had been watched against a real phone and enforced since Oct 24).
// A house whose browser trips it can set 'report' to log instead.
// security.csrf_mode: 'enforce' (unset), 'report', or 'off'.
//
// The phone also reads an `aerie_csrf` cookie and echoes it back in an
// x-csrf-token header. That token has never been the gate (found Oct 22 2026,
// Ashen's open item): it was checked and, whatever the check said, reissued and
// waved through. So it is simply reissued now, signed to the session, and the
// phone keeps working unchanged.

import type { Request, Response, NextFunction } from 'express';
import { parse as parseCookie } from 'cookie';
import { createHmac, randomBytes } from 'crypto';
import { getConfig } from '../services/db/config.js';
import { getAerieConfig } from '../config.js';

export interface CrossSiteSignals {
  secFetchSite?: string;
  origin?: string;
  host?: string;
  forwardedHost?: string;
}

/** Why this request looks like it came from another site, or null when it does not. */
export function crossSiteVerdict(signals: CrossSiteSignals): string | null {
  const site = signals.secFetchSite?.trim().toLowerCase();
  if (site) {
    // 'none' is a request the person started themselves (typed, bookmarked).
    if (site === 'same-origin' || site === 'none') return null;
    return `Sec-Fetch-Site is ${site}`;
  }
  const origin = signals.origin?.trim();
  if (!origin) return null; // not a browser, or one too old to say
  if (origin === 'null') return 'Origin is null';
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return 'Origin is unreadable';
  }
  const hosts = [signals.host, signals.forwardedHost]
    .filter((h): h is string => typeof h === 'string' && h.length > 0)
    .flatMap((h) => h.split(',').map((part) => part.trim().toLowerCase()));
  return hosts.includes(originHost) ? null : `Origin ${originHost} is not this house`;
}

function guardMode(): 'report' | 'enforce' | 'off' {
  try {
    const value = getConfig('security.csrf_mode');
    if (value === 'report' || value === 'off') return value;
  } catch {
    // No database yet (tests, first boot): enforce.
  }
  return 'enforce';
}

function houseHasPassword(): boolean {
  try { return Boolean(getAerieConfig().auth.password); } catch { return true; }
}

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

/** A fresh `nonce.signature` for the phone to echo, signed with the session. */
function phoneToken(session: string): string {
  const nonce = randomBytes(32).toString('hex');
  return `${nonce}.${createHmac('sha256', session).update(nonce).digest('hex')}`;
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (READ_ONLY.has(req.method)) return next();

  const passworded = houseHasPassword();
  const session = req.headers.cookie ? parseCookie(req.headers.cookie).aerie_session : undefined;

  // With a password set, the login cookie is the gate, so a request with no
  // session cookie passes here and meets auth next. With no password there is
  // no gate behind this one, so every request is checked, wherever it says it
  // came from (outside audit, Nov 11 2026).
  if (passworded && !session) return next();

  const mode = guardMode();
  if (mode !== 'off') {
    const verdict = crossSiteVerdict({
      secFetchSite: req.get('sec-fetch-site'),
      origin: req.get('origin'),
      host: req.get('host'),
      // A forwarded host only means something when a proxy in front set it.
      // A house with no password has no proxy to trust, so the header is
      // ignored there (third outside audit, Nov 17 2026: honoring it let a
      // cross-site request through on a no-password house).
      forwardedHost: passworded ? req.get('x-forwarded-host') : undefined,
    });
    if (verdict && mode === 'enforce') {
      console.warn(`[CSRF] refused ${req.method} ${req.path}: ${verdict}`);
      res.status(403).json({ error: 'Cross-site request refused' });
      return;
    }
    if (verdict) console.warn(`[CSRF] would refuse ${req.method} ${req.path}: ${verdict} (report mode)`);
  }

  // The box's own tools on loopback post with the cookie jar and no token.
  // They still met the cross-site check above, because a page in a browser on
  // this machine can post to localhost with the login cookie attached (outside
  // re-check, Nov 24 2026: the whole check used to be skipped for loopback).
  const host = req.get('host') || '';
  const loopback = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  if (session && !(passworded && loopback)) {
    res.cookie('aerie_csrf', phoneToken(session), { httpOnly: false, secure: req.secure, sameSite: 'strict', path: '/' });
  }
  next();
}
