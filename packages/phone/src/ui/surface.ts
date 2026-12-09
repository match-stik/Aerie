// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A card's look, in one place: the panel wash, the panel border, and the corner from the shape slider
// (--shape-surface). About a hundred and twenty cards across the rooms used to spell this out by hand on a fixed
// rounded-2xl, which only matched the slider by arithmetic; now they all ask here, and the extra classes (padding,
// margin) ride along.
import { cn } from '../lib/utils';
import type { ClassValue } from 'clsx';

export function surface(colors: { panelBg?: string; panelBorder?: string }, ...extra: ClassValue[]): string {
  return cn('rounded-[var(--shape-surface)] border', colors.panelBg, colors.panelBorder, ...extra);
}
