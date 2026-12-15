// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from 'react';

// One way to list the house's models wherever a model is chosen: grouped under
// a heading for who makes them, inside a HouseSelect, which adds a search box
// once the list is long. The companion cards, the Archivist and a thread's own
// model all use it.

export interface ModelOption {
  id: string;
  name?: string;
  provider?: string;
}

// How each of the house's model lists reads as a heading in the model pickers.
export const PROVIDER_NAMES: Record<string, string> = {
  'claude-cli': 'Claude',
  codex: 'Codex',
  'codex-cli': 'Codex (warm)',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  ollama: 'Ollama',
  xai: 'xAI',
  huggingface: 'Hugging Face',
};

export function providerName(provider: string | undefined): string {
  if (!provider) return 'Other';
  return PROVIDER_NAMES[provider] ?? provider;
}

/** The models as <optgroup>s by provider, in the order the house lists them. */
export function modelOptionGroups(models: ModelOption[], current: string | null) {
  const groups = new Map<string, ModelOption[]>();
  for (const m of models) {
    const name = providerName(m.provider);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(m);
  }
  // A model saved before the list knew it still shows as chosen.
  const unknown = current && !models.some((m) => m.id === current) ? current : null;
  return (
    <>
      {unknown && <option value={unknown}>{unknown}</option>}
      {[...groups.entries()].map(([name, list]) => (
        <optgroup key={name} label={name}>
          {list.map((m) => <option key={`${m.provider}:${m.id}`} value={m.id}>{m.name || m.id}</option>)}
        </optgroup>
      ))}
    </>
  );
}

