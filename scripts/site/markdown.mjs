// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A small Markdown to HTML converter for the public site's guides. It covers
// what docs/*.md actually use: headings, paragraphs, lists (nested, ordered,
// task boxes), fenced code, block quotes, tables, rules, links, images, code
// spans, bold, italics and strikethrough. Raw HTML in a guide is shown as text
// except an allowed handful of inline tags, so a placeholder like <your-domain>
// stays visible instead of vanishing. Written for this site, no dependency, so
// the build needs nothing installed.

const INLINE_TAGS = new Set(['br', 'sub', 'sup', 'kbd', 'small', 'mark', 'b', 'i', 'em', 'strong', 'u', 's', 'del']);

export function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes. */
export function slugify(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** Plain text of an inline Markdown string, for anchors, titles and descriptions. */
export function plainText(md) {
  return md
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/(\*\*|__|\*|~~)/g, '')
    .replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .trim();
}

// ---------- inline ----------

function inline(src, ctx) {
  const held = [];
  const hold = (html) => `\u0000${held.push(html) - 1}\u0000`;

  let s = src;
  // Backslash escapes first, so an escaped character means itself everywhere.
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, (_, c) => hold(escapeHtml(c)));
  // Code spans: one or more backticks, matched by the same number.
  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, ticks, code) => {
    let c = code;
    if (/^ .* $/.test(c) && c.trim()) c = c.slice(1, -1);
    return hold(`<code>${escapeHtml(c)}</code>`);
  });
  // Autolinks in angle brackets.
  s = s.replace(/<(https?:\/\/[^\s>]+)>/g, (_, url) => hold(`<a href="${escapeHtml(ctx.link(url))}">${escapeHtml(url)}</a>`));
  // Images, then links. Link text can hold code spans and emphasis.
  s = s.replace(/!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"([^"]*)")?\s*\)/g, (_, alt, url, title) =>
    hold(`<img src="${escapeHtml(ctx.image(url))}" alt="${escapeHtml(plainText(alt))}"${title ? ` title="${escapeHtml(title)}"` : ''} loading="lazy">`));
  s = s.replace(/\[((?:[^\[\]]|\[[^\]]*\])*)\]\(\s*<?([^\s)>]*)>?(?:\s+"([^"]*)")?\s*\)/g, (_, text, url, title) => {
    const inner = text.replace(/\u0000(\d+)\u0000/g, (m, i) => m); // keep holds as they are
    return hold(`<a href="${escapeHtml(ctx.link(url))}"${title ? ` title="${escapeHtml(title)}"` : ''}>${emphasis(escapeText(inner, hold))}</a>`);
  });
  // Bare web addresses in running text.
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<]*[^\s<.,:;"')\]])/g, (_, lead, url) =>
    lead + hold(`<a href="${escapeHtml(ctx.link(url))}">${escapeHtml(url)}</a>`));
  // Hard line breaks: two trailing spaces or a backslash before the newline.
  s = s.replace(/( {2,}|\\)\n/g, () => hold('<br>'));

  s = emphasis(escapeText(s, hold));
  // Put the held pieces back, innermost last (a link can hold a code span).
  let prev;
  do {
    prev = s;
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => held[+i]);
  } while (s !== prev);
  return s;
}

/** Escapes text, letting through only the allowed inline tags. */
function escapeText(s, hold) {
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)(\s[^<>]*)?\/?>/g, (tag, name) =>
    INLINE_TAGS.has(name.toLowerCase()) && !/\son\w+=|javascript:/i.test(tag) ? hold(tag) : tag);
  s = s.replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/g, '&amp;');
  return s.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function emphasis(s) {
  s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
  s = s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?![\w])/g, '$1<strong>$2</strong>');
  s = s.replace(/(^|[^*\w])\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w])_(?=[^\s_])([\s\S]*?[^\s_])_(?![\w])/g, '$1<em>$2</em>');
  return s;
}

// ---------- blocks ----------

const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const LIST = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const COMMENT = /^ {0,3}<!--/;

function isBlank(line) { return /^\s*$/.test(line); }

function startsBlock(line, next) {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || COMMENT.test(line)
    || LIST.test(line) || (line.includes('|') && next !== undefined && TABLE_SEP.test(next) && next.includes('-'));
}

function splitRow(line) {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  const cells = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === '\\' && row[i + 1] === '|') { cur += '\\|'; i++; continue; }
    if (c === '`') inCode = !inCode;
    if (c === '|' && !inCode) { cells.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

function blocks(lines, ctx) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }

    // HTML comments are notes for whoever edits the file: leave them out.
    if (COMMENT.test(line)) {
      while (i < lines.length && !lines[i].includes('-->')) i++;
      i++;
      continue;
    }

    let m = FENCE.exec(line);
    if (m) {
      const indent = m[1].length;
      const fence = m[2];
      const lang = m[3];
      const body = [];
      i++;
      while (i < lines.length && !new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`).test(lines[i])) {
        body.push(lines[i].replace(new RegExp(`^ {0,${indent}}`), ''));
        i++;
      }
      i++;
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(body.join('\n'))}</code></pre>`);
      continue;
    }

    m = HEADING.exec(line);
    if (m) {
      const level = m[1].length;
      const text = m[2] || '';
      out.push(ctx.heading(level, text, inline(text, ctx)));
      i++;
      continue;
    }

    if (RULE.test(line)) { out.push('<hr>'); i++; continue; }

    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : ''));
      const al = (k) => (aligns[k] ? ` style="text-align:${aligns[k]}"` : '');
      i += 2;
      const rows = [];
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) { rows.push(splitRow(lines[i])); i++; }
      const th = head.map((c, k) => `<th${al(k)}>${inline(c, ctx)}</th>`).join('');
      const trs = rows.map((r) => `<tr>${head.map((_, k) => `<td${al(k)}>${inline(r[k] ?? '', ctx)}</td>`).join('')}</tr>`).join('\n');
      out.push(`<div class="table-wrap"><table>\n<thead><tr>${th}</tr></thead>\n<tbody>\n${trs}\n</tbody>\n</table></div>`);
      continue;
    }

    if (QUOTE.test(line)) {
      const inner = [];
      while (i < lines.length && !isBlank(lines[i])) {
        const q = QUOTE.exec(lines[i]);
        if (q) inner.push(q[1]);
        else if (inner.length && !startsBlock(lines[i], lines[i + 1])) inner.push(lines[i]); // a lazy line
        else break;
        i++;
      }
      out.push(`<blockquote>\n${blocks(inner, ctx)}\n</blockquote>`);
      continue;
    }

    m = LIST.exec(line);
    if (m) {
      const ordered = /\d/.test(m[2]);
      const start = ordered ? parseInt(m[2], 10) : 1;
      const items = [];
      let loose = false;
      let sawBlank = false;
      while (i < lines.length) {
        const im = LIST.exec(lines[i]);
        if (!im || /\d/.test(im[2]) !== ordered || im[1].length > m[1].length + 1) break;
        if (sawBlank) loose = true;
        const contentIndent = im[1].length + im[2].length + Math.min(im[3].length || 1, 4);
        const body = [im[4]];
        i++;
        sawBlank = false;
        let blankInside = false;
        while (i < lines.length) {
          const l = lines[i];
          if (isBlank(l)) {
            // A blank line ends the item unless what follows is indented into it.
            let j = i;
            while (j < lines.length && isBlank(lines[j])) j++;
            if (j < lines.length && lines[j].match(/^ */)[0].length >= contentIndent) {
              for (let k = i; k < j; k++) body.push('');
              blankInside = true;
              i = j;
              continue;
            }
            sawBlank = true;
            i = j;
            break;
          }
          const indent = l.match(/^ */)[0].length;
          if (indent >= contentIndent) { body.push(l.slice(contentIndent)); i++; continue; }
          // An unindented line carries on the item's paragraph, unless it starts something new.
          if (!startsBlock(l, lines[i + 1]) && !isBlank(body[body.length - 1])) { body.push(l.trim()); i++; continue; }
          break;
        }
        if (blankInside) loose = true;
        items.push(body);
        if (i < lines.length && sawBlank && !LIST.test(lines[i])) break;
      }
      const lis = items.map((body) => {
        let first = body[0];
        let box = '';
        const task = /^\[([ xX])\]\s+/.exec(first);
        if (task) {
          box = `<input type="checkbox" disabled${task[1] !== ' ' ? ' checked' : ''}> `;
          body = [first.slice(task[0].length), ...body.slice(1)];
        }
        let html = blocks(body, ctx);
        if (!loose) html = html.replace(/^<p>([\s\S]*?)<\/p>/, '$1');
        return `<li>${box}${html}</li>`;
      }).join('\n');
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>\n${lis}\n</${tag}>`);
      continue;
    }

    // A paragraph: lines until a blank or the start of another block.
    const para = [line.trim()];
    i++;
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i], lines[i + 1])) {
      para.push(lines[i].replace(/^ +/, ''));
      i++;
    }
    out.push(`<p>${inline(para.join('\n'), ctx)}</p>`);
  }
  return out.join('\n');
}

/**
 * Converts Markdown to HTML.
 * ctx.link(url) and ctx.image(url) may rewrite addresses; ctx.heading(level,
 * markdownText, html) builds each heading. All three have plain defaults.
 */
export function markdownToHtml(md, ctx = {}) {
  const used = new Map();
  const full = {
    link: ctx.link || ((u) => u),
    image: ctx.image || ((u) => u),
    heading: ctx.heading || ((level, text, html) => {
      let id = slugify(plainText(text));
      const n = used.get(id) || 0;
      used.set(id, n + 1);
      if (n) id = `${id}-${n}`;
      return `<h${level} id="${id}">${html}</h${level}>`;
    }),
  };
  const lines = md.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  return blocks(lines, full);
}
