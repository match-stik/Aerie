// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Two small helps for putting a key in from a phone.
//
// 1. Tidying what was pasted. A key copied out of a .env file, a dashboard or a
//    chat arrives as `ELEVENLABS_API_KEY=sk_…`, wrapped in quotes, behind
//    "Bearer ", or broken across a line, and the service then refuses it with
//    nothing to say why. normalizeSecretValue takes those wrappings off and
//    leaves anything that is not a plain key (JSON, a URL with spaces) alone.
//
// 2. Asking the service whether a key works. Each check is one fixed, read-only
//    request to that service's own address, so nothing here can be pointed
//    anywhere else by what was typed. The answer is a status and one plain
//    sentence. Nothing the service sends back is passed on, and the key itself
//    is never logged or returned.
//
// No import from the database or the secrets store, so this can be tested on
// its own, and the route decides which value (a draft or the stored one) to check.

export type CheckStatus = 'ok' | 'rejected' | 'unsure' | 'unreachable' | 'malformed';

export interface CheckResult {
  status: CheckStatus;
  /** One sentence for the screen. Never holds the key or the service's own words. */
  detail: string;
}

type FetchLike = (url: string, init: { method?: string; headers: Record<string, string>; signal?: AbortSignal }) => Promise<{
  status: number;
  ok: boolean;
  text: () => Promise<string>;
}>;

interface HttpCheck {
  service: string;
  /** A wrong shape is caught before any request goes out. */
  shape?: (value: string) => string | null;
  /** GET unless a service only answers who-am-I on another method. */
  request: (value: string) => { url: string; headers: Record<string, string>; method?: string };
  /** Who the key belongs to, from a 2xx body, when the service says so. */
  who?: (json: any) => string | null;
  /** A special case on a non-2xx answer; null falls through to the usual reading. */
  special?: (status: number, body: string) => CheckResult | null;
}

interface LocalCheck {
  service: string;
  local: (value: string) => CheckResult;
}

type Check = HttpCheck | LocalCheck;

const TIMEOUT_MS = 8000;

function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
}

const CHECKS: Record<string, Check> = {
  elevenlabs_api_key: {
    service: 'ElevenLabs',
    request: (v) => ({ url: 'https://api.elevenlabs.io/v1/user', headers: { 'xi-api-key': v, Accept: 'application/json' } }),
    // A key made with limited permissions can speak but not read the account.
    // Aerie only needs it to speak, so that answer still means it works.
    special: (status, body) =>
      status === 401 && body.includes('missing_permissions')
        ? { status: 'ok', detail: 'Works. ElevenLabs accepted it (it can\'t read account details, which Aerie doesn\'t need).' }
        : null,
  },
  groq_api_key: {
    service: 'Groq',
    request: (v) => ({ url: 'https://api.groq.com/openai/v1/models', headers: bearer(v) }),
  },
  telegram_bot_token: {
    service: 'Telegram',
    // The token goes in the address itself, so its shape is checked first.
    shape: (v) => (/^\d+:[A-Za-z0-9_-]{20,}$/.test(v) ? null : 'That doesn\'t look like a bot token. It should be numbers, a colon, then a long run of letters, as @BotFather gives it.'),
    request: (v) => ({ url: `https://api.telegram.org/bot${v}/getMe`, headers: { Accept: 'application/json' } }),
    who: (json) => (json?.result?.username ? `@${json.result.username}` : null),
    // Telegram answers a wrong token with 404 as well as 401.
    special: (status) =>
      status === 404 ? { status: 'rejected', detail: 'Telegram doesn\'t know this token. Check it was copied whole, or ask @BotFather for a new one.' } : null,
  },
  discord_bot_token: {
    service: 'Discord',
    request: (v) => ({ url: 'https://discord.com/api/v10/users/@me', headers: { Authorization: `Bot ${v}`, Accept: 'application/json' } }),
    who: (json) => (typeof json?.username === 'string' ? json.username : null),
  },
  giphy_api_key: {
    service: 'Giphy',
    request: (v) => ({ url: `https://api.giphy.com/v1/gifs/trending?limit=1&api_key=${encodeURIComponent(v)}`, headers: { Accept: 'application/json' } }),
  },
  opensubtitles_api_key: {
    service: 'OpenSubtitles',
    request: (v) => ({
      url: 'https://api.opensubtitles.com/api/v1/infos/formats',
      headers: { 'Api-Key': v, 'User-Agent': 'AerieScreeningRoom v0.1', Accept: 'application/json' },
    }),
  },
  github_token: {
    service: 'GitHub',
    // rate_limit answers any valid token whatever it may read, so a read-only
    // token with only the alert permissions still passes.
    request: (v) => ({
      url: 'https://api.github.com/rate_limit',
      headers: { ...bearer(v), 'User-Agent': 'Aerie', 'X-GitHub-Api-Version': '2022-11-28' },
    }),
  },
  fcm_service_account: {
    service: 'Firebase',
    local: (v) => {
      let parsed: any;
      try {
        parsed = JSON.parse(v);
      } catch {
        return { status: 'malformed', detail: 'This isn\'t the whole file. Paste everything from the first { to the last }.' };
      }
      if (!parsed || typeof parsed !== 'object') return { status: 'malformed', detail: 'This isn\'t a service account file.' };
      const missing = ['project_id', 'client_email', 'private_key'].filter((k) => typeof parsed[k] !== 'string' || !parsed[k]);
      if (missing.length) return { status: 'malformed', detail: `The file is missing ${missing.join(', ')}. Generate a new private key in Firebase and paste the whole file.` };
      if (!String(parsed.private_key).includes('PRIVATE KEY')) return { status: 'malformed', detail: 'The private key in this file looks cut off. Paste the whole file again.' };
      return { status: 'ok', detail: `Looks right: a service account for the Firebase project ${String(parsed.project_id)}.` };
    },
  },
  openrouter_api_key: {
    service: 'OpenRouter',
    request: (v) => ({ url: 'https://openrouter.ai/api/v1/key', headers: bearer(v) }),
  },
  openai_api_key: {
    service: 'OpenAI',
    request: (v) => ({ url: 'https://api.openai.com/v1/models', headers: bearer(v) }),
  },
  xai_api_key: {
    service: 'xAI',
    request: (v) => ({ url: 'https://api.x.ai/v1/models', headers: bearer(v) }),
    // xAI answers a key it doesn't know with 400 rather than 401.
    special: (status) => (status === 400 ? { status: 'rejected', detail: 'xAI turned this key down. Check it was copied whole, or make a new one.' } : null),
  },
  huggingface_api_key: {
    service: 'Hugging Face',
    request: (v) => ({ url: 'https://huggingface.co/api/whoami-v2', headers: bearer(v) }),
    who: (json) => (typeof json?.name === 'string' ? json.name : null),
  },
  // Ollama Cloud's own who-am-I answers POST only; a key it doesn't know gets
  // "invalid credentials". Its model list answers anyone, so it proves nothing
  // (measured Nov 28 2026).
  ollama_api_key: {
    service: 'Ollama Cloud',
    request: (v) => ({ url: 'https://ollama.com/api/me', method: 'POST', headers: bearer(v) }),
    who: (json) => (typeof json?.Name === 'string' && json.Name ? json.Name : null),
  },
  anthropic_api_key: {
    service: 'Anthropic',
    request: (v) => ({ url: 'https://api.anthropic.com/v1/models', headers: { 'x-api-key': v, 'anthropic-version': '2023-06-01', Accept: 'application/json' } }),
  },
};

/** Whether this secret has a check behind a Test button. */
export function hasSecretCheck(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(CHECKS, name);
}

/** The service a secret's check talks to, for the screen. */
export function secretCheckService(name: string): string | null {
  return hasSecretCheck(name) ? CHECKS[name].service : null;
}

export async function runSecretCheck(name: string, value: string, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<CheckResult> {
  if (!hasSecretCheck(name)) return { status: 'unsure', detail: 'There\'s no check for this one yet.' };
  const check = CHECKS[name];
  if (!value) return { status: 'malformed', detail: 'Nothing to check yet.' };
  if ('local' in check) return check.local(value);

  const shapeProblem = check.shape?.(value);
  if (shapeProblem) return { status: 'malformed', detail: shapeProblem };

  const { url, headers, method } = check.request(value);
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchImpl(url, { method: method ?? 'GET', headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return { status: 'unreachable', detail: `Couldn't reach ${check.service} from your server. The key may be fine; try again in a moment.` };
  }

  let body = '';
  try {
    body = await res.text();
  } catch {
    /* an empty body reads the same as a missing one */
  }

  if (res.ok) {
    let who: string | null = null;
    if (check.who) {
      try {
        who = check.who(JSON.parse(body));
      } catch {
        who = null;
      }
    }
    return { status: 'ok', detail: who ? `Works. Signed in as ${who}.` : `Works. ${check.service} accepted it.` };
  }

  const special = check.special?.(res.status, body);
  if (special) return special;

  if (res.status === 401 || res.status === 403) {
    return { status: 'rejected', detail: `${check.service} turned this key down. Check it was copied whole, or make a new one.` };
  }
  if (res.status === 429) {
    return { status: 'unsure', detail: `${check.service} is busy right now (too many requests). Try again in a minute.` };
  }
  return { status: 'unsure', detail: `${check.service} answered with an error (${res.status}), so it can't be told yet whether the key works.` };
}

/**
 * Take off what commonly comes along with a pasted key. Only single-line
 * values are touched: a JSON file (the Firebase service account, a voice's
 * settings) is kept exactly as pasted apart from the ends being trimmed.
 */
export function normalizeSecretValue(name: string, raw: string, envVar?: string): string {
  let v = raw.trim();
  if (!v || v.startsWith('{') || v.startsWith('[')) return v;

  // `export NAME=value` or `NAME=value`, as copied out of a .env file.
  const names = [envVar, name.toUpperCase()].filter((n): n is string => !!n);
  for (const n of names) {
    const m = v.match(new RegExp(`^(?:export\\s+)?${n.replace(/[^A-Z0-9_]/gi, '')}\\s*[=:]\\s*`, 'i'));
    if (m) {
      v = v.slice(m[0].length).trim();
      break;
    }
  }

  // One pair of matching quotes around the whole thing.
  const q = v[0];
  if ((q === '"' || q === "'" || q === '`') && v.length >= 2 && v[v.length - 1] === q) v = v.slice(1, -1).trim();

  // An Authorization header copied whole.
  v = v.replace(/^Bearer\s+/i, '');
  if (name === 'discord_bot_token') v = v.replace(/^Bot\s+/i, '');

  // A key or token never holds a space or a line break; one that arrives with
  // them was broken while being copied. Addresses and other values keep theirs.
  if (/(?:_key|_token)$/.test(name)) v = v.replace(/\s+/g, '');

  return v;
}

/** The last four characters, so two saved keys can be told apart, for long values only. */
export function secretTail(value: string | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (v.length < 20 || v.startsWith('{') || /\s/.test(v)) return null;
  return v.slice(-4);
}
