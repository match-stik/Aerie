// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// MCP servers the house keeps for itself and never hands to a companion.
//
// Spotify's Developer Policy, effective 7 January 2027, forbids an agent or
// assistant, including any AI agent or AI assistant, that lets a user control
// Spotify, and it has long forbidden putting Spotify content into an AI model.
// So the Spotify server is the house's own: the Spotify app reads and plays
// through it for the person holding the phone, and no companion turn is given
// its tools, whichever way the server was added (Integrations > MCP or a lane's
// .mcp.json).

/** A server is the house's alone when its name or address says Spotify. */
export function isHouseOnlyServer(name: string | null | undefined, url?: string | null): boolean {
  return /spotify/i.test(`${name ?? ''} ${url ?? ''}`);
}

/** The same rule over a name-keyed set of server configs, as the agent SDK takes them. */
export function withoutHouseOnly<T>(servers: Record<string, T>): Record<string, T> {
  const kept: Record<string, T> = {};
  for (const [name, config] of Object.entries(servers)) {
    const url = config && typeof config === 'object' && 'url' in config ? String((config as { url?: unknown }).url ?? '') : '';
    if (!isHouseOnlyServer(name, url)) kept[name] = config;
  }
  return kept;
}
