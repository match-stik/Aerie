// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The house look, for the games. These are the same recipes Settings,
// Toys and Packs paint with, gathered in one place so a game reaches for the
// house instead of mixing its own accent by hand.
//
//  - A card is the theme's panel: solid, with the faint accent wash and the
//    palette's shadow (.aerie-theme-panel in index.css).
//  - Something selected, and the one main button, wear the two-tone selected
//    fill with the light ink fitted to it.
//  - Something not selected sits on the panel with its hairline, words in the
//    fitted accent ink.
//  - A tile (a card back, a key, a cell) wears the drawer tiles' fill.
import type { CSSProperties } from 'react';

/** Classes for a house card. Pair with a border colour. */
export const PANEL = 'aerie-theme-panel border';

/** The fitted accent ink the house writes accent words in. */
export const ACCENT_INK = 'var(--aerie-accent-ink, var(--aerie-accent))';

/** The two-tone fill for something selected, or the one main button. */
export const SELECTED: CSSProperties = {
  background: 'var(--aerie-selected-fill, var(--aerie-accent))',
  color: 'var(--aerie-on-accent)',
  borderColor: 'transparent',
};

/** A main button: Start, Play again, Resume. */
export const PRIMARY: CSSProperties = {
  background: 'var(--aerie-selected-fill, var(--aerie-accent))',
  color: 'var(--aerie-on-accent)',
};

/** A chip or tab that isn't picked: on the panel, its hairline, accent words. */
export function unselected(border: string): CSSProperties {
  return { borderColor: border, color: ACCENT_INK };
}

/** The drawer tiles' own fill, for card backs, keys and cells. */
export const TILE_FILL =
  'var(--aerie-tile-bg, linear-gradient(145deg, color-mix(in srgb, var(--aerie-accent) 7%, transparent), transparent 58%), color-mix(in srgb, var(--aerie-accent) 11%, var(--aerie-surface-strong, var(--aerie-panel-solid))))';

export const TILE: CSSProperties = {
  background: TILE_FILL,
  borderColor: 'var(--aerie-hairline, var(--aerie-border))',
  boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.06)',
};

/** A soft accent wash over the solid panel, for a field or a slide pad. */
export function wash(pct = 10): CSSProperties {
  return {
    background: `linear-gradient(160deg, color-mix(in srgb, var(--aerie-accent) ${pct}%, transparent), transparent 70%), var(--aerie-panel-solid)`,
  };
}

/** The small caps label over a group, as on the settings cards. */
export const EYEBROW = 'text-[10px] font-semibold uppercase tracking-[0.2em]';
