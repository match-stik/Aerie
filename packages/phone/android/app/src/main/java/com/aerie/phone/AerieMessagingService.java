// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
package com.aerie.phone;

import androidx.annotation.NonNull;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * The app's one listener for pushes (it stands in for Capacitor's, which the
 * manifest removes, and hands every ordinary push on to it unchanged).
 *
 * One push is ours: a companion calling rings like a phone call
 * (AerieIncomingCall). Companions don't get Spotify in the kit (Spotify's
 * Developer Policy forbids AI agents controlling it, see
 * services/house-only-mcp.ts), so there is no push here that wakes it; their
 * own tap still does, through SpotifyWaker.
 */
public class AerieMessagingService extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        if (AerieIncomingCall.RING_KIND.equals(data.get("kind"))) {
            AerieIncomingCall.ring(this, data.get("title"));
            return;
        }
        super.onMessageReceived(message);
    }
}
