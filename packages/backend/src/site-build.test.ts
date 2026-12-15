// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The public site is built from docs/ by scripts/site/build.mjs. A guide that
// stops converting cleanly, or a link between guides that stops landing,
// would only show up on the live site, so both are checked here.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const md = await import(pathToFileURL(join(ROOT, 'scripts', 'site', 'markdown.mjs')).href);
const site = await import(pathToFileURL(join(ROOT, 'scripts', 'site', 'build.mjs')).href);

test('the converter covers what the guides use', () => {
  const html = md.markdownToHtml([
    '# Title',
    '',
    'Some **bold**, *soft*, `code <tag>`, a [link](KEYS.md#where) and <your-domain>.',
    '',
    '1. First',
    '2. Second',
    '',
    '   ```bash',
    '   npm ci',
    '   ```',
    '',
    '| Key | What |',
    '|-----|------|',
    '| `a` | one \\| two |',
    '',
    '> A note.',
    '',
    '---',
  ].join('\n'));
  assert.match(html, /<h1 id="title">Title<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>, <em>soft<\/em>, <code>code &lt;tag&gt;<\/code>/);
  assert.match(html, /<a href="KEYS.md#where">link<\/a> and &lt;your-domain&gt;\./);
  assert.match(html, /<ol>\n<li><p>First<\/p><\/li>\n<li><p>Second<\/p>\n<pre><code class="language-bash">npm ci<\/code><\/pre><\/li>\n<\/ol>/);
  assert.match(html, /<div class="table-wrap"><table>/);
  assert.match(html, /<td>one \| two<\/td>/);
  assert.match(html, /<blockquote>\n<p>A note\.<\/p>\n<\/blockquote>/);
  assert.match(html, /<hr>/);
});

test('headings get the same anchors GitHub gives them', () => {
  assert.equal(md.slugify('Step 1: Install Node.js'), 'step-1-install-nodejs');
  assert.equal(md.slugify('Context Injection & Hooks'), 'context-injection--hooks');
  const html = md.markdownToHtml('## Notes\n\n## Notes');
  assert.match(html, /id="notes"[\s\S]*id="notes-1"/);
});

test('links between guides land on their pages, the rest go to GitHub', () => {
  const guides = new Set(['KEYS.md', 'LOVENSE.md']);
  assert.equal(site.siteLink('KEYS.md#voice', guides), 'keys.html#voice');
  assert.equal(site.siteLink('../docs/LOVENSE.md', guides), 'lovense.html');
  assert.equal(site.siteLink('https://github.com/match-stik/Aerie/blob/main/docs/KEYS.md', guides), 'keys.html');
  assert.equal(site.siteLink('../SECURITY.md', guides), 'https://github.com/match-stik/Aerie/blob/main/SECURITY.md');
  assert.equal(site.siteLink('#here', guides), '#here');
  assert.equal(site.siteLink('https://example.com/x', guides), 'https://example.com/x');
});

test('a link that only names a guide file reads as the guide\'s name', () => {
  const titles = new Map([['SWITCHES.md', 'Every Switch: What It Does and Why'], ['LOVENSE.md', 'Lovense toys (optional)']]);
  assert.equal(site.nameGuideLinks('<a href="switches.html">SWITCHES.md</a>', titles), '<a href="switches.html">Every Switch</a>');
  assert.equal(site.nameGuideLinks('<a href="lovense.html#setup">docs/LOVENSE.md</a>', titles), '<a href="lovense.html#setup">Lovense toys</a>');
  assert.equal(site.nameGuideLinks('<a href="switches.html">the switches guide</a>', titles), '<a href="switches.html">the switches guide</a>');
});

test('every guide builds, and every link inside the site lands', () => {
  const out = mkdtempSync(join(tmpdir(), 'aerie-site-'));
  try {
    const { built } = site.build(out);
    const guides = readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md'));
    assert.equal(built.length, guides.length);

    const pages = readdirSync(out).filter((f) => f.endsWith('.html'));
    const ids = new Map(pages.map((p) => [p, new Set([...readFileSync(join(out, p), 'utf8').matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]));
    const broken: string[] = [];
    for (const page of pages) {
      const html = readFileSync(join(out, page), 'utf8');
      assert.ok(!html.includes('\u0000'), `${page} has a stray placeholder`);
      assert.ok(!/<a href="[a-z0-9-]+\.html[^"]*">[^<]*\.md<\/a>/.test(html), `${page} has a link that reads as a file name`);
      for (const [, href] of html.matchAll(/href="([^"]*)"/g)) {
        if (/^(https?:|mailto:)/.test(href) || href === '#') continue;
        const [path, anchor] = href.split('#');
        const target = path === '' ? page : path === './' ? 'index.html' : path;
        if (!existsSync(join(out, target))) broken.push(`${page} -> ${href}`);
        else if (anchor && ids.has(target) && !ids.get(target)!.has(anchor)) broken.push(`${page} -> ${href}`);
      }
    }
    assert.deepEqual(broken, []);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
