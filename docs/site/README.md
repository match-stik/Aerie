<!-- Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before. -->
# The public Aerie page

The public site is the front page, `docs/index.html`, plus one page for every
guide in `docs/*.md`. `scripts/site/build.mjs` builds both into `_site/`, and
the `site` workflow runs it on every push that touches `docs/`. On `main` it
also publishes the result to the `gh-pages` branch. It lives at
https://match-stik.github.io/Aerie/. Everything here is public: nothing from a
real house goes on it, no house names, companion names, Discord names, notes or
history.

## The guide pages

Each guide becomes a page named after its file in small letters
(`ROOM-BY-ROOM.md` becomes `room-by-room.html`), in the front page's look with
its top bar and footer. Change the guide, never the page: the next push to
`main` rebuilds it. Links between guides go to their pages, links to anything
else in the kit go to GitHub, and every page has a View on GitHub link. A guide
with six or more sections gets an "On this page" list, open beside it on a wide
screen and folded above it on a phone. Tables scroll sideways in their own box.

To see the site before pushing, run `node scripts/site/build.mjs` and open
`_site/index.html`. It needs nothing installed.

A manual card on the front page with `data-needs-doc="SOME-GUIDE.md" hidden`
stays hidden until that guide is in `docs/`, then shows on the next build.

## Where Pages serves from

Settings > Pages > Source should be "Deploy from a branch", branch `gh-pages`,
folder `/ (root)`. Before the first build reaches `main`, it was branch `main`,
folder `/docs`, which serves the front page alone with its manual links going
to GitHub. Change it over only after the `site` workflow has run green on `main`
once and the `gh-pages` branch exists: Pages keeps serving the old site until
the new one is up, so there's no gap.

| File | What it is |
| --- | --- |
| `index.html` | The front page |
| `site/guide.js` | Opens the "On this page" list on a wide screen |
| `site/style.css` | Its look: dark by default with a light version, one orange accent, system font |
| `site/whats-new.txt` | The What's new list |
| `site/whats-new.js` | Reads that list and shows it newest first |
| `site/theme.js` | The light and dark switch (the page opens dark; a visitor's choice is kept in their browser) |
| `site/screens/` | The screenshots |
| `site/og-card.png` | The picture a shared link shows (1200 x 630) |
| `site/favicon.svg` | The tab icon |
| `.nojekyll` | Tells Pages to serve the folder as it is |
| `../scripts/site/` | The build: `markdown.mjs` turns a guide into HTML, `build.mjs` makes the site |

## Adding a What's new line

Each time something goes out to the kit, add one line to the bottom of
`site/whats-new.txt`:

```
2026-12-20 | One or two plain sentences, written for people, about what changed.
```

Date first, then ` | `, then the words. The page sorts by date, so order in the
file doesn't matter, and it shows the newest six (on the same date, the line added last first) with a button for the rest.
Write it for someone deciding whether to try Aerie, not as a commit message.

## Swapping a screenshot

Drop a new file over the old one with the same name, and the page picks it up
with no other change. Every picture comes from a pretend house with made-up
companions and made-up words, never a real one.

| File | Screen | Size |
| --- | --- | --- |
| `screens/laptop.webp` | The laptop desk: a room open in the middle (Games or Home) and a short made-up conversation beside it | 1440 x 900 window, saved at 2x (2880 x 1800) |
| `screens/phone-chat.webp` | Messages, two made-up companions mid-conversation | 412 x 915 window, saved at 2x (824 x 1830) |
| `screens/phone-lock.webp` | The lock screen with its clock | 412 x 915, at 2x |
| `screens/phone-home.webp` | The app drawer | 412 x 915, at 2x |
| `screens/phone-games.webp` | The games room | 412 x 915, at 2x |

Before saving, check each shot for anything real: names, photos or wallpapers
from a house, notification text, an address bar, an account email, a server
address or a usage meter. Keep each file under about 150 KB. To turn a PNG into
WebP, either of these works:

```
cwebp -q 84 shot.png -o laptop.webp
python3 -c "from PIL import Image; Image.open('shot.png').convert('RGB').save('laptop.webp', quality=84, method=6)"
```

The pictures there now are the demo house from `docs/screenshots/`.

If the chat screenshot changes, `og-card.png` can be remade to match: a 1200 x 630
PNG with the name, the headline and the phone. Discord and other apps keep an old
preview for a while after it changes.

## Switching on the Ko-fi button

In the footer of `index.html` there's a link with `id="kofi"`. Put the Ko-fi page
address in its `href` and delete the word `hidden`. That's all.
