# Spotify worker

A small Cloudflare Worker that connects a house to one Spotify account. The
house's Spotify room reaches it over MCP: what's
playing, play and pause, skip, queue, search, recent and top songs and
artists, playlists (read, make, rename, add, remove, reorder, picture), liked
songs and hearts, shuffle, repeat, volume, seek, devices and moving playback
between them.

Spotify is for you, not your companions. Spotify's Developer Policy, effective
7 January 2027, forbids an agent or assistant, including any AI agent or AI
assistant, that lets a user control Spotify, and it already forbids putting
Spotify content into an AI model. So the house uses this worker for its own
Spotify app and never hands it to a companion: a server whose name or address
says Spotify is left out of every companion turn
(`packages/backend/src/services/house-only-mcp.ts`), and nothing here gives a
lane the key.

`index.js` is the whole worker, one file. The version it reports when a caller
connects says which one is running.

## Setting it up

1. In Spotify's developer dashboard (developer.spotify.com/dashboard), create
   an app. Its redirect URI is your worker's address plus `/callback`, for
   example `https://spotify-mcp.<your-subdomain>.workers.dev/callback`.
2. Deploy this folder as a Cloudflare Worker (the steps are at the top of
   `wrangler.toml`, or paste `index.js` into the dashboard). Bind a KV
   namespace as `SPOTIFY_KV` and set four secrets: `SPOTIFY_CLIENT_ID` and
   `SPOTIFY_CLIENT_SECRET` from the dashboard, `SPOTIFY_REDIRECT_URI` (the
   same address as step 1), and `MCP_SECRET`, any long random string. That
   last one is the lock, below; with none set the worker refuses everything.
3. Open `/auth?key=<your MCP_SECRET>` on the worker once and say yes to
   Spotify. The sign-in is kept in the worker's KV, so if it ever lapses,
   opening `/auth` again is the whole fix.
4. In Aerie, add the worker's `/mcp` address under Integrations > MCP, with
   your `MCP_SECRET` in its API key field. Any name with "spotify" in it (or
   in the address) is how the Spotify room finds it.

## The lock

Whoever can call the worker can play music, read your listening history and
change your playlists, and anyone who could open `/auth` could sign their own
Spotify in over yours. So:

- `/mcp` answers 401 unless the call carries the key, as an
  `Authorization: Bearer <key>` header or as `?key=<key>` on the address.
- `/auth` needs the key too, and leaves a one-time state that has to come back
  to `/callback` within ten minutes. A sign-in that didn't start at your own
  `/auth` is refused.
- With `MCP_SECRET` unset, everything stays shut, unless you set
  `ALLOW_UNAUTHENTICATED` to `true` on purpose.
- Only the front page answers without the key; every other address is a 404.

The house sends the key itself; anything that only takes an address can use
`?key=<key>` on the end. Don't give the key to a companion lane (see the top of
this page for why).

## The Android app

To let the Android app wake Spotify on the phone when it's closed, add the app
to the same Spotify app's settings as an Android package: its package name (the
`applicationId` in `packages/phone/android/app/build.gradle`) and the SHA1
fingerprint of the key your APK is signed with. The phone reads the client id
and redirect off the worker's `/auth` page, so there's nothing else to set.

## Good to know

- With nothing playing anywhere, `spotify_play` picks a device itself (the
  active one, else a phone, else the first) and tries once more. A device you
  name is never swapped.
- Search returns ten results at most, which is Spotify's own limit.
- Playlist songs are read from `/playlists/{id}/items`, the address Spotify
  moved them to in 2026.

`test.mjs` runs every tool against a pretend Spotify, so nothing reaches your
account: `node workers/spotify-mcp/test.mjs $PWD/workers/spotify-mcp/index.js`.

## History

Version 2.0.0 (Dec 14 2026) was written new, from Spotify's Web API reference
and the MCP specification. Earlier versions of this worker were built on
Kay's Spotify-MCP; none of that code is in this version.
