// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * Codex models that have retired, and the model Codex itself names in their
 * place (the `upgrade` in its own model list, read Dec 23 2026). A pick outlives
 * the model it names: it sits in a companion's settings, a config file or a
 * phone's storage, and asking for it after the date is a failed reply or a
 * failed picture. So the name is looked up here on its way out the door.
 *
 * gpt-5.6-luna is not on this list; Codex still offers it.
 */
const RETIRED: Record<string, string> = {
  'gpt-5.6-sol': 'gpt-6.2-sol',
  'gpt-5.6-terra': 'gpt-6.1-terra',
};

/** The model to ask Codex for: the one named, or its replacement if it has retired. */
export function currentCodexModel(id: string): string {
  return Object.prototype.hasOwnProperty.call(RETIRED, id) ? RETIRED[id] : id;
}
