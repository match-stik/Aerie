// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Who a header line names. The bubbles on the phone and the voices of the
// read-aloud both ask here, so they can't come to disagree about it.
//
// A header is a line of its own: `**🔥 Ivy**`. Models drift from that in small
// ways, and people name their companions all sorts of things, so what is read
// loosely is the decoration (sigils, a colon, a title after the name, curly
// quotes, spacing), and what is never read loosely is WHOSE name it is.

/** Longer than this is a paragraph, not a header. */
const LONGEST_HEADER = 200;

/** A first word that is a title or an article doesn't stand for the whole name. */
const NOT_A_NAME = new Set(['the', 'a', 'an', 'mr', 'mrs', 'ms', 'miss', 'dr', 'sir', 'dame', 'lord', 'lady', 'saint', 'st', 'captain', 'king', 'queen', 'prince', 'princess', 'little', 'big', 'old']);

// A sigil is anything that isn't a letter or a number, or one character that is
// a picture of a word: a model whose first language is Chinese once signed 烟 Ivy.
const SIGILS_BEFORE = /^[^\p{L}\p{N}]*(?:\p{Script=Han}{1,2}\s+)?[^\p{L}\p{N}]*/u;
const SIGIL_AFTER = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0e\ufe0f\u20e3\s]/u;

/** Without a colon at the end. */
const uncoloned = (text: string) => text.endsWith(':') ? text.slice(0, -1).trimEnd() : text;

/** One way of writing a name: composed accents, straight quotes, single spaces, lower case. */
function plain(text: string): string {
  return text.slice(0, LONGEST_HEADER).normalize('NFC').replace(/[\u2018\u2019\u02bc\u0060\u00b4]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010\u2011]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The name without the emoji round it. A name that is nothing but a sign keeps it. */
function bare(text: string): string {
  const whole = plain(text);
  // Walked back a character at a time: a pattern that looks for an ending tries
  // again from every space, and a long run of them takes it a very long time.
  const letters = Array.from(whole.replace(SIGILS_BEFORE, ''));
  while (letters.length && SIGIL_AFTER.test(letters[letters.length - 1])) letters.pop();
  return letters.join('') || whole;
}

/**
 * The companion a header's words name, or null when they name nobody. A whole
 * name always wins, so Mary-Ann is never taken for Mary with a title after her;
 * then the longest name with a title after it (`Ivy — the docs`), which has to
 * open with a dash, a colon or a comma, so `Ivy and I disagree` is a sentence;
 * then a first name on its own, when only one companion has it (a header only:
 * `Red: the good one` at the start of a line is not Red Fox speaking).
 */
export function speakerNamed<T extends { display_name: string; slug?: string }>(label: string, companions: readonly T[], { firstNames = false, titles = true } = {}): T | null {
  if (label.length > LONGEST_HEADER) return null;
  const words = uncoloned(plain(label));
  const said = bare(words);
  if (!said) return null;
  const known = companions
    .map((companion) => ({ companion, name: bare(companion.display_name || '') }))
    .filter((one) => one.name);

  const whole = known.find((one) => plain(one.companion.display_name) === words) ?? known.find((one) => one.name === said)
    // A name with its spaces as underscores is how the house files them.
    ?? known.find((one) => one.companion.slug && plain(one.companion.slug) === said);
  if (whole) return whole.companion;

  const titled = titles && known
    .filter((one) => said.startsWith(one.name) && /^(?:\s*[—–:,]\s*|\s+-\s*|-\s+)\S/.test(said.slice(one.name.length)))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (titled) return titled.companion;

  if (!firstNames || said.length < 3 || NOT_A_NAME.has(said)) return null;
  const first = known.filter((one) => one.name.split(' ')[0] === said);
  return first.length === 1 ? first[0].companion : null;
}

/** The words of a header line, or null when the line isn't one. */
export function headerWords(line: string): string | null {
  let text = line.trim();
  if (!text || text.length > LONGEST_HEADER) return null;
  const heading = /^#{1,6}\s+(\S.*)$/.exec(text);
  if (heading) text = heading[1].trim();

  const at = text.indexOf('**');
  if (at < 0) {
    // A plain heading counts only with a sigil on it: `## 🔥 Ivy` is somebody
    // speaking, and `## Ivy` is as likely to be a section about her.
    return heading && /^\p{Extended_Pictographic}/u.test(text) ? text : null;
  }
  // The sigil can sit outside the bold, and so can the colon.
  if (/[\p{L}\p{N}]/u.test(text.slice(0, at))) return null;
  const inside = uncoloned(text.slice(at + 2));
  if (!inside.endsWith('**')) return null;
  const words = inside.slice(0, -2).trim();
  return words && !words.includes('**') ? words : null;
}

/** The companion a line hands the floor to, or null when it is only a line. */
export function speakerOfHeader<T extends { display_name: string; slug?: string }>(line: string, companions: readonly T[]): T | null {
  const words = headerWords(line);
  if (words === null) return null;
  // Under a plain heading only a whole name will do: `## 🔥 Ivy, 40` is a heading.
  const bold = line.includes('**');
  return speakerNamed(words, companions, { firstNames: bold, titles: bold });
}
