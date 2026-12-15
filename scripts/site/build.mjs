// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Builds the public site into _site/: the front page from docs/index.html and
// one page for every guide in docs/*.md, in the front page's look. The guides
// stay the only source, so a page can never say something its guide doesn't.
//
//   node scripts/site/build.mjs            build into _site/
//   node scripts/site/build.mjs --out DIR  build somewhere else
//
// Needs nothing installed. The Site workflow runs it on every push and, on
// main, publishes the result to the gh-pages branch.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeHtml, markdownToHtml, plainText, slugify } from './markdown.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOCS = join(ROOT, 'docs');
const REPO = 'https://github.com/match-stik/Aerie';
const SITE = 'https://match-stik.github.io/Aerie/';
const COPYRIGHT = '<!-- Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before. -->';

/** The page name a guide gets: docs/ROOM-BY-ROOM.md -> room-by-room.html. */
export function pageName(mdFile) {
  return `${mdFile.replace(/\.md$/i, '').toLowerCase()}.html`;
}

/** A table of contents is worth having once a page has this many sections. */
const TOC_MIN = 6;

/**
 * Where a link in a guide should point on the site. A guide's link to another
 * guide goes to that guide's page; anything else in the repository goes to
 * GitHub, because the site only carries the guides.
 */
export function siteLink(url, guides) {
  if (!url || url.startsWith('#') || /^(mailto|tel):/i.test(url)) return url;
  const own = url.match(/^https:\/\/github\.com\/match-stik\/Aerie\/blob\/main\/docs\/([^/#?]+\.md)(#.*)?$/i);
  if (own && guides.has(own[1])) return pageName(own[1]) + (own[2] || '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) return url;

  const [path, hash = ''] = url.split(/(?=#)/);
  const inRepo = posix.normalize(posix.join('docs', path));
  if (inRepo.startsWith('..')) return url;
  const m = inRepo.match(/^docs\/([^/]+\.md)$/i);
  if (m && guides.has(m[1])) return pageName(m[1]) + hash;
  const full = join(ROOT, inRepo);
  const kind = existsSync(full) && statSync(full).isDirectory() ? 'tree' : 'blob';
  return `${REPO}/${kind}/main/${inRepo.replace(/\/$/, '')}${hash}`;
}

function firstParagraph(md) {
  for (const block of md.split(/\n\s*\n/)) {
    const b = block.trim();
    if (!b || /^(#|```|~~~|>|\||[-*+] |\d+\. |<!--|---)/.test(b)) continue;
    return plainText(b.replace(/\n/g, ' '));
  }
  return '';
}

function clip(text, n) {
  if (text.length <= n) return text;
  const cut = text.slice(0, n - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 60 ? cut.lastIndexOf(' ') : cut.length).replace(/[,;:.]$/, '')}…`;
}

/** Converts one guide. Returns its title, description, body and headings. */
export function buildGuide(mdFile, md, guides) {
  const headings = [];
  const used = new Map();
  let title = '';
  const html = markdownToHtml(md, {
    link: (u) => siteLink(u, guides),
    image: (u) => siteLink(u, guides).replace(`${REPO}/blob/`, `${REPO}/raw/`),
    heading: (level, text, inner) => {
      const plain = plainText(text);
      if (level === 1 && !title) {
        title = plain;
        return `<h1>${inner}</h1>`;
      }
      let id = slugify(plain) || 'section';
      const n = used.get(id) || 0;
      used.set(id, n + 1);
      if (n) id = `${id}-${n}`;
      if (level === 2 || level === 3) headings.push({ level, id, text: plain });
      const anchor = level <= 4 ? ` <a class="anchor" href="#${id}" aria-label="Link to this part">#</a>` : '';
      return `<h${level} id="${id}">${inner}${anchor}</h${level}>`;
    },
  });
  return { title: title || mdFile.replace(/\.md$/, ''), description: clip(firstParagraph(md), 180), html, headings };
}

/** The name a guide goes by on the site: its own title, without a subtitle after a colon. */
export function shortTitle(title) {
  return title.replace(/:\s.*$/, '').replace(/\s*\([^)]*\)$/, '').trim();
}

/**
 * A link between guides whose words are only the file name (APPS.md,
 * docs/REMOTE-ACCESS.md) reads as the page's name instead. The guides keep
 * their file names, which is what reads right on GitHub.
 */
export function nameGuideLinks(html, titles) {
  return html.replace(/<a href="([a-z0-9-]+\.html)(#[^"]*)?">(<code>)?(?:\.\.\/)?(?:docs\/)?([A-Za-z0-9_-]+\.md)(?:#[^<]*)?(<\/code>)?<\/a>/g,
    (all, page, hash = '', open, file, close) => {
      const title = titles.get(file);
      if (!title || pageName(file) !== page || Boolean(open) !== Boolean(close)) return all;
      return `<a href="${page}${hash}">${escapeHtml(shortTitle(title))}</a>`;
    });
}

function tocHtml(headings) {
  if (headings.length < TOC_MIN) return '';
  let out = '';
  let open = false;
  for (const h of headings) {
    const link = `<a href="#${h.id}">${escapeHtml(h.text)}</a>`;
    if (h.level === 2) {
      if (open) { out += '</ul></li>'; open = false; }
      out += `<li>${link}`;
      const next = headings[headings.indexOf(h) + 1];
      if (next && next.level === 3) { out += '<ul>'; open = true; } else out += '</li>';
    } else if (open) {
      out += `<li>${link}</li>`;
    } else {
      out += `<li class="sub">${link}</li>`;
    }
  }
  if (open) out += '</ul></li>';
  return `<details class="toc" id="toc"><summary>On this page</summary><nav aria-label="On this page"><ul>${out}</ul></nav></details>`;
}

/** Pulls one element out of the front page, so every page shares it word for word. */
function piece(html, re, what) {
  const m = html.match(re);
  if (!m) throw new Error(`docs/index.html has no ${what}; the build copies it onto every guide page.`);
  return m[0];
}

/** Front-page links to a guide on GitHub become links to its page here. */
export function localiseFrontPage(html, guides) {
  return html.replace(/https:\/\/github\.com\/match-stik\/Aerie\/blob\/main\/docs\/([^"#?]+\.md)(#[^"]*)?"/g,
    (all, file, hash = '') => (guides.has(file) ? `${pageName(file)}${hash}"` : all));
}

/** A manual card marked data-needs-doc shows only once its guide is in docs/. */
function showReadyCards(html, guides) {
  return html.replace(/<li([^>]*?)\sdata-needs-doc="([^"]+)"([^>]*?)\shidden>/g, (all, a, file, b) =>
    (guides.has(file) ? `<li${a} data-needs-doc="${file}"${b}>` : all));
}

function guidePage({ file, title, description, html, headings }, shell) {
  const url = `${SITE}${pageName(file)}`;
  const onGitHub = `${REPO}/blob/main/docs/${file}`;
  const toc = tocHtml(headings);
  const fullTitle = `${title} · Aerie`;
  return `<!DOCTYPE html>
${COPYRIGHT}
<!-- Built from docs/${file} by scripts/site/build.mjs. Change the guide, not this page. -->
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(fullTitle)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${url}">
  <meta name="theme-color" content="#d65e20">
  <link rel="icon" href="site/favicon.svg" type="image/svg+xml">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Aerie">
  <meta property="og:title" content="${escapeHtml(fullTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${SITE}site/og-card.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(fullTitle)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${SITE}site/og-card.png">
  <script>try{var t=localStorage.getItem('aerie-page-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}</script>
  <link rel="stylesheet" href="site/style.css">
</head>
<body class="guide">
  <a class="skip" href="#main">Skip to the page</a>

${shell.header}

  <main id="main">
    <div class="wrap">
      <header class="doc-head">
        <a class="back" href="./">← Back to the front page</a>
        <h1>${escapeHtml(title)}</h1>
        <p class="doc-meta"><a href="./#manual">The manual</a><span aria-hidden="true">·</span><a href="${onGitHub}">View on GitHub</a></p>
      </header>
      <div class="doc-layout${toc ? ' has-toc' : ''}">
        ${toc}
        <article class="doc">
${html.replace(/^<h1>[\s\S]*?<\/h1>\n?/, '')}
        </article>
      </div>
      <p class="doc-foot"><a href="./">← Back to the front page</a><a href="#main">Back to the top</a><a href="${onGitHub}">View on GitHub</a></p>
    </div>
  </main>

${shell.footer}

  <script src="site/theme.js" defer></script>
  <script src="site/guide.js" defer></script>
</body>
</html>
`;
}

export function build(out = join(ROOT, '_site')) {
  const files = readdirSync(DOCS).filter((f) => /\.md$/i.test(f)).sort();
  const guides = new Set(files);

  const front = showReadyCards(localiseFrontPage(readFileSync(join(DOCS, 'index.html'), 'utf8'), guides), guides);
  // The guide pages carry the front page's top bar and footer. Its in-page
  // links point back at the front page from there.
  const header = piece(front, /  <header class="top">[\s\S]*?<\/header>/, 'top bar')
    .replace(/href="#top"/, 'href="./"')
    .replace(/aria-label="Aerie, back to the top"/, 'aria-label="Aerie, back to the front page"')
    .replace(/href="#([a-z-]+)"/g, 'href="./#$1"');
  const footer = piece(front, /  <footer>[\s\S]*?<\/footer>/, 'footer');

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'index.html'), front);
  writeFileSync(join(out, '.nojekyll'), '');
  cpSync(join(DOCS, 'site'), join(out, 'site'), { recursive: true, filter: (src) => !/README\.md$/.test(src) });

  const converted = files.map((file) => ({ file, ...buildGuide(file, readFileSync(join(DOCS, file), 'utf8'), guides) }));
  const titles = new Map(converted.map((g) => [g.file, g.title]));
  const built = [];
  for (const guide of converted) {
    const { file } = guide;
    guide.html = nameGuideLinks(guide.html, titles);
    writeFileSync(join(out, pageName(file)), guidePage(guide, { header, footer }));
    built.push({ file, page: pageName(file), title: guide.title, toc: guide.headings.length >= TOC_MIN });
  }
  return { out, built };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const at = process.argv.indexOf('--out');
  const { out, built } = build(at > 0 ? process.argv[at + 1] : undefined);
  for (const b of built) console.log(`${b.page.padEnd(28)} ${b.toc ? 'contents  ' : '          '}${b.title}`);
  console.log(`\n${built.length} guide pages and the front page in ${relative(process.cwd(), out) || '.'}`);
}
