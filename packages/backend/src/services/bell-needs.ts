// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * A BELL THAT NEEDED A TOOL AND NEVER USED IT SAYS SO OUT LOUD.
 *
 * A scheduled run whose tool is missing should visibly FAIL instead of quietly
 * answering while skipping the work. A bell can now name what it needs in
 * `cron.<wakeType>.needs`, a comma list of words. Each word is matched,
 * case-blind, against every tool the bell's turn called, by name and by what
 * the tool was given (so `studio/generate` matches a curl to the Studio, and
 * `spotify` matches any Spotify tool). Anything never matched is a need the
 * bell did not meet, and the house posts that into the thread as a notice
 * you can see, rather than letting a nice paragraph stand in for the work.
 *
 * Unset means the bell needs nothing in particular, which is every bell until
 * somebody names a need. This only reads what happened; it never retries.
 */

export function parseBellNeeds(raw: string | null | undefined): string[] {
  const seen = new Set<string>();
  for (const part of (raw || '').split(',')) {
    const word = part.trim().toLowerCase();
    if (word) seen.add(word);
  }
  return [...seen];
}

/** The needs that no tool call in the turn matched. */
export function unmetBellNeeds(needs: string[], toolCalls: string[]): string[] {
  const calls = toolCalls.map((c) => c.toLowerCase());
  return needs.filter((need) => !calls.some((c) => c.includes(need)));
}

export function bellNeedsNotice(label: string, unmet: string[], answered: boolean): string {
  const list = unmet.join(', ');
  return answered
    ? `⚠ The bell "${label}" answered, but never used what it needs: ${list}. Whatever it said, that part of its job did not happen.`
    : `⚠ The bell "${label}" did not use what it needs (${list}) and said nothing either. That run did not do its job.`;
}
