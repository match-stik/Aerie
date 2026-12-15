// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Spotify for Aerie: a Cloudflare Worker that signs one person in to Spotify and answers the house's
// Spotify room over MCP (JSON-RPC on POST /mcp). Written from Spotify's Web API reference and the MCP
// specification (Dec 14 2026).
//
// Doors:
//   GET  /          a short page saying what this is (open)
//   GET  /auth      starts the Spotify sign-in (locked)
//   GET  /callback  where Spotify sends the person back (checked by the one-time state /auth left)
//   POST /mcp       the tools (locked)
// Locked means the MCP_SECRET has to come along, as "Authorization: Bearer <secret>" or ?key=<secret>.
// With no MCP_SECRET set every locked door stays shut, unless ALLOW_UNAUTHENTICATED is "true".
//
// Storage (the SPOTIFY_KV namespace): refresh_token (from a sign-in; SPOTIFY_REFRESH_TOKEN is the
// fallback), access_token (a short-lived copy), me_id (whose playlists are whose), auth_state:<state>.

const VERSION = '2.0.0';
const API = 'https://api.spotify.com/v1';
const ACCOUNTS = 'https://accounts.spotify.com';

// What the sign-in asks Spotify for, one line per thing the tools need.
const PERMISSIONS = [
  'user-read-playback-state', // player state, devices
  'user-modify-playback-state', // play, pause, skip, queue, shuffle, repeat, volume, seek, transfer
  'user-read-currently-playing', // now playing
  'user-read-recently-played', // recently played
  'user-top-read', // top tracks and artists
  'playlist-read-private', // their own playlists
  'playlist-read-collaborative',
  'playlist-modify-private', // making and changing playlists
  'playlist-modify-public',
  'ugc-image-upload', // playlist pictures
  'user-library-read', // liked songs, is it liked
  'user-library-modify', // heart and unheart
];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Session-Id, Mcp-Protocol-Version',
};

const URI = /^spotify:[a-z]+:[A-Za-z0-9]{1,64}$/;
const COVER_MOST = 256 * 1024;

// ---------- small helpers ----------

class AskError extends Error {} // the caller asked for something that cannot be done; nothing was sent

const asJson = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

const page = (html, status = 200) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Spotify for Aerie</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5">${html}</body>`, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', ...CORS },
  });

const clamp = (n, low, high, fallback) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(high, Math.max(low, Math.round(v))) : fallback;
};

const names = (people) => (Array.isArray(people) ? people.map((p) => p && p.name).filter(Boolean).join(', ') : '');

const firstPicture = (images) => {
  const url = Array.isArray(images) && images[0] && images[0].url;
  return url ? [{ url }] : [];
};

function sameSecret(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function letIn(request, env) {
  if (!env.MCP_SECRET) return env.ALLOW_UNAUTHENTICATED === 'true';
  const header = request.headers.get('Authorization') || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : null;
  const key = new URL(request.url).searchParams.get('key');
  return sameSecret(bearer, env.MCP_SECRET) || sameSecret(key, env.MCP_SECRET);
}

async function forget(env, key) {
  if (typeof env.SPOTIFY_KV.delete === 'function') await env.SPOTIFY_KV.delete(key);
}

// ---------- Spotify sign-in and tokens ----------

function clientAuth(env) {
  return 'Basic ' + btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`);
}

async function tokenRequest(env, form) {
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: clientAuth(env) },
    body: new URLSearchParams(form).toString(),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok || !data) throw new Error(`Spotify sign-in error (${res.status}): ${text}`);
  return data;
}

async function accessToken(env) {
  const kept = await env.SPOTIFY_KV.get('access_token');
  if (kept) {
    try {
      const saved = JSON.parse(kept);
      if (saved.access_token && saved.expires_at > Date.now() + 60_000) return saved.access_token;
    } catch { /* an unreadable copy is simply refreshed */ }
  }
  const refresh = (await env.SPOTIFY_KV.get('refresh_token')) || env.SPOTIFY_REFRESH_TOKEN;
  if (!refresh) throw new Error('Not signed in to Spotify yet: open /auth on this worker and say yes to Spotify.');
  const data = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: refresh });
  const expiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  await env.SPOTIFY_KV.put('access_token', JSON.stringify({ access_token: data.access_token, expires_at: expiresAt }));
  if (data.refresh_token) await env.SPOTIFY_KV.put('refresh_token', data.refresh_token);
  return data.access_token;
}

async function startSignIn(env) {
  const state = crypto.randomUUID().replace(/-/g, '');
  await env.SPOTIFY_KV.put(`auth_state:${state}`, '1', { expirationTtl: 600 });
  const to = new URL(`${ACCOUNTS}/authorize`);
  to.searchParams.set('client_id', env.SPOTIFY_CLIENT_ID || '');
  to.searchParams.set('response_type', 'code');
  to.searchParams.set('redirect_uri', env.SPOTIFY_REDIRECT_URI || '');
  to.searchParams.set('scope', PERMISSIONS.join(' '));
  to.searchParams.set('state', state);
  return new Response(null, { status: 302, headers: { Location: to.toString(), ...CORS } });
}

async function finishSignIn(request, env) {
  const url = new URL(request.url);
  const state = url.searchParams.get('state');
  // The state /auth left has to come back, once; anything else is turned away before Spotify is asked.
  if (!state || !(await env.SPOTIFY_KV.get(`auth_state:${state}`))) {
    return page('<p>This sign-in did not start here. Open <code>/auth</code> on this worker to sign in.</p>', 400);
  }
  await forget(env, `auth_state:${state}`);
  const code = url.searchParams.get('code');
  if (!code) return page('<p>Spotify did not send a sign-in code back. Start again at <code>/auth</code>.</p>', 400);
  try {
    const data = await tokenRequest(env, { grant_type: 'authorization_code', code, redirect_uri: env.SPOTIFY_REDIRECT_URI || '' });
    if (!data.refresh_token) throw new Error('Spotify sent no refresh token.');
    await env.SPOTIFY_KV.put('refresh_token', data.refresh_token);
    await forget(env, 'access_token');
    await forget(env, 'me_id');
  } catch (err) {
    return page(`<p>Spotify did not finish the sign-in: ${String(err.message || err).replace(/[<>&]/g, '')}</p>`, 502);
  }
  return page('<h1>Signed in</h1><p>Spotify is connected. You can close this page and go back to the house.</p>');
}

// ---------- the Web API ----------

async function spotify(env, method, path, { query, body, raw, type } = {}) {
  const token = await accessToken(env);
  const qs = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])).toString() : '';
  const headers = { Authorization: `Bearer ${token}` };
  let payload;
  if (raw !== undefined) { payload = raw; headers['Content-Type'] = type || 'application/octet-stream'; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  const res = await fetch(`${API}${path}${qs ? `?${qs}` : ''}`, { method, headers, body: payload });
  const text = res.status === 204 ? '' : await res.text();
  if (!res.ok) throw new Error(`Spotify API error (${res.status}): ${text || res.statusText || 'no details'}`);
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

async function myId(env) {
  const kept = await env.SPOTIFY_KV.get('me_id');
  if (kept) return kept;
  const me = await spotify(env, 'GET', '/me');
  if (me && me.id) await env.SPOTIFY_KV.put('me_id', me.id);
  return me && me.id;
}

const songRow = (song, extra = {}) => ({
  track: song.name,
  artist: names(song.artists),
  album: song.album && song.album.name,
  album_uri: song.album && song.album.uri,
  uri: song.uri,
  duration_ms: song.duration_ms,
  images: firstPicture(song.album && song.album.images),
  ...extra,
});

function uriList(value, most) {
  const list = (Array.isArray(value) ? value : [value]).filter((u) => typeof u === 'string' && URI.test(u));
  if (!list.length) throw new AskError('No Spotify addresses (spotify:track:...) were given.');
  if (list.length > most) throw new AskError(`At most ${most} at a time.`);
  return list;
}

function playlistId(args) {
  const id = String(args.playlist_id || '').replace(/^spotify:playlist:/, '');
  if (!/^[A-Za-z0-9]{1,64}$/.test(id)) throw new AskError('A playlist id is needed.');
  return id;
}

// ---------- the tools ----------

const S = (properties = {}, required = []) => ({ type: 'object', properties, required });
const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });
const bool = (description) => ({ type: 'boolean', description });
const strings = (description) => ({ type: 'array', items: { type: 'string' }, description });

const TOOLS = {
  spotify_now_playing: {
    description: 'What is playing right now, if anything.',
    input: S(),
    async run(env) {
      const now = await spotify(env, 'GET', '/me/player/currently-playing');
      if (!now || !now.item) return { playing: false };
      return { playing: now.is_playing === true, progress_ms: now.progress_ms, ...songRow(now.item) };
    },
  },
  spotify_player_state: {
    description: 'The whole player: playing or not, shuffle, repeat, volume, device and song.',
    input: S(),
    async run(env) {
      const p = await spotify(env, 'GET', '/me/player');
      if (!p || !p.device) return { active: false };
      const song = p.item || {};
      return {
        active: true,
        playing: p.is_playing === true,
        shuffle: p.shuffle_state === true,
        repeat: p.repeat_state || 'off',
        progress_ms: p.progress_ms,
        duration_ms: song.duration_ms,
        track: song.name,
        artist: names(song.artists),
        uri: song.uri,
        device: {
          id: p.device.id,
          name: p.device.name,
          type: p.device.type,
          volume_percent: p.device.volume_percent,
          supports_volume: p.device.supports_volume,
        },
      };
    },
  },
  spotify_play: {
    description: 'Play: carry on, or start a song, a playlist, or an album or playlist at a given song.',
    input: S({
      track_uri: str('One song to play.'),
      playlist_uri: str('A playlist to play.'),
      context_uri: str('An album or playlist to play.'),
      offset_uri: str('The song inside context_uri to start at.'),
      device_id: str('Which device; the active one if left out.'),
    }),
    async run(env, a) {
      let body;
      if (a.track_uri) body = { uris: uriList(a.track_uri, 1) };
      else if (a.context_uri || a.playlist_uri) {
        body = { context_uri: uriList(a.context_uri || a.playlist_uri, 1)[0] };
        if (a.offset_uri) body.offset = { uri: uriList(a.offset_uri, 1)[0] };
      }
      try {
        await spotify(env, 'PUT', '/me/player/play', { query: { device_id: a.device_id }, body });
      } catch (err) {
        // Nothing is playing anywhere, so Spotify has no device in mind. Pick one (the active one, else a
        // phone, else the first) and ask once more. A device that was named is never swapped.
        if (a.device_id || !/NO_ACTIVE_DEVICE|no active device/i.test(String(err.message))) throw err;
        const got = await spotify(env, 'GET', '/me/player/devices');
        const list = (got && got.devices) || [];
        const pick = list.find((d) => d.is_active) || list.find((d) => d.type === 'Smartphone') || list[0];
        if (!pick) throw err;
        await spotify(env, 'PUT', '/me/player/play', { query: { device_id: pick.id }, body });
      }
      return { ok: true };
    },
  },
  spotify_pause: {
    description: 'Pause.',
    input: S(),
    async run(env) { await spotify(env, 'PUT', '/me/player/pause'); return { ok: true }; },
  },
  spotify_skip: {
    description: 'Skip to the next song or back to the previous one.',
    input: S({ direction: { type: 'string', enum: ['next', 'previous'] } }),
    async run(env, a) {
      const way = a.direction === 'previous' ? 'previous' : 'next';
      await spotify(env, 'POST', `/me/player/${way}`);
      return { ok: true, direction: way };
    },
  },
  spotify_queue: {
    description: 'Add a song to the queue.',
    input: S({ uri: str('The song.') }, ['uri']),
    async run(env, a) {
      await spotify(env, 'POST', '/me/player/queue', { query: { uri: uriList(a.uri || a.track_uri, 1)[0] } });
      return { ok: true };
    },
  },
  spotify_search: {
    description: 'Search Spotify. Up to ten results.',
    input: S({ query: str('What to look for.'), type: { type: 'string', enum: ['track', 'album', 'artist', 'playlist'] }, limit: num('1 to 10.') }, ['query']),
    async run(env, a) {
      const kind = ['track', 'album', 'artist', 'playlist'].includes(a.type) ? a.type : 'track';
      const q = String(a.query || '').trim();
      if (!q) throw new AskError('Nothing to search for.');
      const found = await spotify(env, 'GET', '/search', { query: { q, type: kind, limit: clamp(a.limit, 1, 10, 10) } });
      const list = (found && found[`${kind}s`] && found[`${kind}s`].items || []).filter(Boolean);
      if (kind === 'track') return list.map((song) => songRow(song));
      return list.map((x) => ({ name: x.name, uri: x.uri, id: x.id, artist: names(x.artists), images: firstPicture(x.images) }));
    },
  },
  spotify_recently_played: {
    description: 'Songs played lately, newest first.',
    input: S({ limit: num('1 to 50.') }),
    async run(env, a) {
      const got = await spotify(env, 'GET', '/me/player/recently-played', { query: { limit: clamp(a.limit, 1, 50, 20) } });
      return (got && got.items || []).filter((x) => x && x.track).map((x) => songRow(x.track, { played_at: x.played_at }));
    },
  },
  spotify_top_tracks: {
    description: 'Their most played songs.',
    input: S({ time_range: { type: 'string', enum: ['short_term', 'medium_term', 'long_term'] }, limit: num('1 to 50.') }),
    async run(env, a) {
      const range = ['short_term', 'medium_term', 'long_term'].includes(a.time_range) ? a.time_range : 'medium_term';
      const got = await spotify(env, 'GET', '/me/top/tracks', { query: { time_range: range, limit: clamp(a.limit, 1, 50, 20) } });
      return (got && got.items || []).map((song) => songRow(song));
    },
  },
  spotify_top_artists: {
    description: 'Their most played artists.',
    input: S({ time_range: { type: 'string', enum: ['short_term', 'medium_term', 'long_term'] }, limit: num('1 to 50.') }),
    async run(env, a) {
      const range = ['short_term', 'medium_term', 'long_term'].includes(a.time_range) ? a.time_range : 'medium_term';
      const got = await spotify(env, 'GET', '/me/top/artists', { query: { time_range: range, limit: clamp(a.limit, 1, 50, 20) } });
      return (got && got.items || []).map((x) => ({ name: x.name, uri: x.uri, genres: x.genres || [], images: firstPicture(x.images) }));
    },
  },
  spotify_get_playlists: {
    description: 'Their playlists, with which ones are their own.',
    input: S({ limit: num('1 to 50.'), offset: num('Where to start.') }),
    async run(env, a) {
      const me = await myId(env);
      const got = await spotify(env, 'GET', '/me/playlists', { query: { limit: clamp(a.limit, 1, 50, 50), offset: clamp(a.offset, 0, 100000, 0) } });
      return (got && got.items || []).filter(Boolean).map((p) => ({
        name: p.name,
        id: p.id,
        uri: p.uri,
        mine: Boolean(me && p.owner && p.owner.id === me),
        public: p.public,
        tracks: (p.items && p.items.total) ?? (p.tracks && p.tracks.total) ?? null,
        images: firstPicture(p.images),
      }));
    },
  },
  spotify_get_playlist_tracks: {
    description: 'The songs in one playlist.',
    input: S({ playlist_id: str('The playlist.'), limit: num('1 to 100.'), offset: num('Where to start.') }, ['playlist_id']),
    async run(env, a) {
      const id = playlistId(a);
      const got = await spotify(env, 'GET', `/playlists/${id}/items`, { query: { limit: clamp(a.limit, 1, 100, 50), offset: clamp(a.offset, 0, 100000, 0) } });
      return (got && got.items || [])
        .map((entry) => ({ song: entry && (entry.item || entry.track), added_at: entry && entry.added_at }))
        .filter((x) => x.song && x.song.uri)
        .map((x) => songRow(x.song, { added_at: x.added_at }));
    },
  },
  spotify_create_playlist: {
    description: 'Make a new playlist.',
    input: S({ name: str('Its name.'), description: str('A line about it.'), public: bool('Public or not; private if left out.') }, ['name']),
    async run(env, a) {
      const name = String(a.name || '').trim();
      if (!name) throw new AskError('A playlist needs a name.');
      const made = await spotify(env, 'POST', '/me/playlists', { body: { name, description: String(a.description || ''), public: a.public === true } });
      return { id: made && made.id, uri: made && made.uri, name: made && made.name };
    },
  },
  spotify_update_playlist: {
    description: 'Rename a playlist, change its line, or make it public or private.',
    input: S({ playlist_id: str('The playlist.'), name: str('New name.'), description: str('New line.'), public: bool('Public or not.') }, ['playlist_id']),
    async run(env, a) {
      const id = playlistId(a);
      const change = {};
      if (typeof a.name === 'string' && a.name.trim()) change.name = a.name.trim();
      if (typeof a.description === 'string') change.description = a.description;
      if (typeof a.public === 'boolean') change.public = a.public;
      if (!Object.keys(change).length) throw new AskError('Nothing to change.');
      await spotify(env, 'PUT', `/playlists/${id}`, { body: change });
      return { ok: true };
    },
  },
  spotify_add_tracks: {
    description: 'Add songs to a playlist.',
    input: S({ playlist_id: str('The playlist.'), track_uris: strings('The songs, up to 100.') }, ['playlist_id', 'track_uris']),
    async run(env, a) {
      const got = await spotify(env, 'POST', `/playlists/${playlistId(a)}/items`, { body: { uris: uriList(a.track_uris, 100) } });
      return { snapshot_id: got && got.snapshot_id };
    },
  },
  spotify_remove_tracks: {
    description: 'Take songs out of a playlist.',
    input: S({ playlist_id: str('The playlist.'), track_uris: strings('The songs, up to 100.') }, ['playlist_id', 'track_uris']),
    async run(env, a) {
      const items = uriList(a.track_uris, 100).map((uri) => ({ uri }));
      const got = await spotify(env, 'DELETE', `/playlists/${playlistId(a)}/items`, { body: { items } });
      return { snapshot_id: got && got.snapshot_id };
    },
  },
  spotify_reorder_tracks: {
    description: 'Move songs within a playlist.',
    input: S({ playlist_id: str('The playlist.'), range_start: num('Where the songs to move start.'), insert_before: num('Where they go.'), range_length: num('How many; one if left out.') }, ['playlist_id', 'range_start', 'insert_before']),
    async run(env, a) {
      const body = {
        range_start: clamp(a.range_start, 0, 100000, NaN),
        insert_before: clamp(a.insert_before, 0, 100000, NaN),
        range_length: clamp(a.range_length, 1, 100000, 1),
      };
      if (Number.isNaN(body.range_start) || Number.isNaN(body.insert_before)) throw new AskError('range_start and insert_before are needed.');
      const got = await spotify(env, 'PUT', `/playlists/${playlistId(a)}/items`, { body });
      return { snapshot_id: got && got.snapshot_id };
    },
  },
  spotify_playlist_cover: {
    description: "Set a playlist's picture: a JPEG as base64, 256 KB at most.",
    input: S({ playlist_id: str('The playlist.'), image_base64: str('The JPEG, base64 (a data: address is fine).') }, ['playlist_id', 'image_base64']),
    async run(env, a) {
      const id = playlistId(a);
      const picture = String(a.image_base64 || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
      if (!picture) throw new AskError('No picture was given.');
      if (picture.length > COVER_MOST) throw new AskError('That picture is over the 256 KB Spotify takes.');
      await spotify(env, 'PUT', `/playlists/${id}/images`, { raw: picture, type: 'image/jpeg' });
      return { ok: true };
    },
  },
  spotify_devices: {
    description: 'The devices Spotify can play on.',
    input: S(),
    async run(env) {
      const got = await spotify(env, 'GET', '/me/player/devices');
      return (got && got.devices || []).map((d) => ({ id: d.id, name: d.name, type: d.type, is_active: d.is_active === true, volume_percent: d.volume_percent }));
    },
  },
  spotify_transfer: {
    description: 'Move playback to another device.',
    input: S({ device_id: str('The device.'), play: bool('Start playing there; yes if left out.') }, ['device_id']),
    async run(env, a) {
      if (!a.device_id) throw new AskError('A device id is needed.');
      await spotify(env, 'PUT', '/me/player', { body: { device_ids: [String(a.device_id)], play: a.play !== false } });
      return { ok: true };
    },
  },
  spotify_shuffle: {
    description: 'Shuffle on or off.',
    input: S({ state: bool('On or off.') }, ['state']),
    async run(env, a) {
      await spotify(env, 'PUT', '/me/player/shuffle', { query: { state: a.state === true } });
      return { ok: true };
    },
  },
  spotify_repeat: {
    description: 'Repeat the song, the playlist or album, or nothing.',
    input: S({ state: { type: 'string', enum: ['track', 'context', 'off'] } }, ['state']),
    async run(env, a) {
      const state = ['track', 'context'].includes(a.state) ? a.state : 'off';
      await spotify(env, 'PUT', '/me/player/repeat', { query: { state } });
      return { ok: true };
    },
  },
  spotify_volume: {
    description: 'Set the volume, 0 to 100.',
    input: S({ percent: num('0 to 100.') }, ['percent']),
    async run(env, a) {
      await spotify(env, 'PUT', '/me/player/volume', { query: { volume_percent: clamp(a.percent, 0, 100, 50) } });
      return { ok: true };
    },
  },
  spotify_seek: {
    description: 'Jump to a point in the song.',
    input: S({ position_ms: num('Where, in milliseconds.') }, ['position_ms']),
    async run(env, a) {
      await spotify(env, 'PUT', '/me/player/seek', { query: { position_ms: clamp(a.position_ms, 0, 24 * 3600 * 1000, 0) } });
      return { ok: true };
    },
  },
  spotify_saved_tracks: {
    description: 'Their liked songs.',
    input: S({ limit: num('1 to 50.'), offset: num('Where to start.') }),
    async run(env, a) {
      const got = await spotify(env, 'GET', '/me/tracks', { query: { limit: clamp(a.limit, 1, 50, 50), offset: clamp(a.offset, 0, 100000, 0) } });
      return (got && got.items || []).filter((x) => x && x.track).map((x) => songRow(x.track, { added_at: x.added_at }));
    },
  },
  spotify_save: {
    description: 'Heart songs (add them to their library).',
    input: S({ uris: strings('Spotify addresses, up to 40.') }, ['uris']),
    async run(env, a) {
      const uris = uriList(a.uris, 40);
      await spotify(env, 'PUT', '/me/library', { query: { uris: uris.join(',') }, body: { uris } });
      return { ok: true };
    },
  },
  spotify_unsave: {
    description: 'Unheart songs (take them out of their library).',
    input: S({ uris: strings('Spotify addresses, up to 40.') }, ['uris']),
    async run(env, a) {
      const uris = uriList(a.uris, 40);
      await spotify(env, 'DELETE', '/me/library', { query: { uris: uris.join(',') }, body: { uris } });
      return { ok: true };
    },
  },
  spotify_is_saved: {
    description: 'Whether each song is in their library.',
    input: S({ uris: strings('Spotify addresses, up to 40.') }, ['uris']),
    async run(env, a) {
      const uris = uriList(a.uris, 40);
      const answers = await spotify(env, 'GET', '/me/library/contains', { query: { uris: uris.join(',') } });
      return Object.fromEntries(uris.map((uri, i) => [uri, Array.isArray(answers) && answers[i] === true]));
    },
  },
};

// ---------- MCP ----------

async function answer(message, env) {
  const { id = null, method, params = {} } = message || {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: params.protocolVersion || '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'spotify', version: VERSION },
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: t.input })) });
    case 'tools/call': {
      const tool = TOOLS[params.name];
      if (!tool) return fail(-32602, `No tool called ${params.name}.`);
      try {
        const value = await tool.run(env, params.arguments || {});
        return reply({ content: [{ type: 'text', text: JSON.stringify(value) }] });
      } catch (err) {
        return fail(err instanceof AskError ? -32602 : -32000, String(err.message || err));
      }
    }
    default:
      if (typeof method === 'string' && method.startsWith('notifications/')) return null;
      return fail(-32601, `Unknown method ${method}.`);
  }
}

async function mcp(request, env) {
  let message;
  try { message = await request.json(); } catch { return asJson({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON.' } }, 400); }
  if (Array.isArray(message)) {
    const out = (await Promise.all(message.map((m) => answer(m, env)))).filter(Boolean);
    return out.length ? asJson(out) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await answer(message, env);
  return out ? asJson(out) : new Response(null, { status: 202, headers: CORS });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (pathname === '/' && request.method === 'GET') {
      return page('<h1>Spotify for Aerie</h1><p>This worker connects a house to one Spotify account. Its tools answer at <code>/mcp</code>; sign in at <code>/auth</code> with the worker key.</p>');
    }
    if (pathname === '/callback' && request.method === 'GET') return finishSignIn(request, env);
    if (pathname === '/auth' || pathname === '/mcp') {
      if (!letIn(request, env)) return asJson({ error: 'This worker needs its key.' }, 401);
      if (pathname === '/auth' && request.method === 'GET') return startSignIn(env);
      if (pathname === '/mcp' && request.method === 'POST') return mcp(request, env);
      return asJson({ error: 'Method not allowed.' }, 405);
    }
    return asJson({ error: 'Not found.' }, 404);
  },
};
