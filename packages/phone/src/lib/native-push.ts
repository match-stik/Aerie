// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The phone's native push token. The listeners are attached once per app run,
// however many times push is switched on, and the app asks for the token again
// on every launch while push is on, so a token Firebase rotates reaches the
// house instead of the house pushing to a dead one.

import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';

let listening: Promise<void> | null = null;

function listen(): Promise<void> {
  if (!listening) {
    listening = (async () => {
      // LISTENERS FIRST, THEN register(). On a device that already holds a
      // cached token the "registration" event fires immediately, before
      // anything is listening if register() goes first, and the token is
      // never sent. Reported by Rose's house on a fresh install.
      await PushNotifications.addListener('registration', async (token) => {
        // The house holds the Firebase credentials and does the sending, so
        // the token is registered with it (an upsert on the token).
        try {
          await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ deviceToken: token.value, deviceLabel: Capacitor.getPlatform() }),
          });
        } catch (e) {
          console.error('[Aerie] Failed to register push token:', e);
        }
      });
      await PushNotifications.addListener('registrationError', (error) => {
        console.error('Push Registration Error: ' + error.error);
      });
    })().catch((err) => { listening = null; throw err; });
  }
  return listening;
}

/** Attach the listeners (once) and ask for the token. Permission is the caller's. */
export async function registerNativePush(): Promise<void> {
  await listen();
  await PushNotifications.register();
}

/** On launch: if push is on and permission still stands, send the current token again. */
export async function refreshNativePush(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const perm = await PushNotifications.checkPermissions();
    if (perm.receive !== 'granted') return;
    await registerNativePush();
  } catch (err) {
    console.warn('[Aerie] Push refresh skipped:', err);
  }
}
