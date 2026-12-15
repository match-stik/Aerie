// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// One mood as a round stone: its gradient with a little shine on it and its emoji painted in the middle. The picker sheet
// and the Mood Ring app both draw these, so they always look the same.
import type { Mood } from '../lib/mood-ring';
import { moodGradient } from '../lib/mood-ring';
import { cn } from '../lib/utils';

export function MoodSwatch({ mood, size = 44, selected = false, className }: { mood: Mood; size?: number; selected?: boolean; className?: string }) {
  return (
    <span
      className={cn('relative flex shrink-0 items-center justify-center rounded-full transition-transform', className)}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 31% 25%, #ffffff95 0%, #ffffff00 34%), ${moodGradient(mood)}`,
        boxShadow: selected ? `0 0 0 3px var(--aerie-selected-fill), 0 0 14px ${mood.color}` : `0 0 6px ${mood.color}66`,
        transform: selected ? 'scale(1.08)' : undefined,
      }}
    >
      {/* A thin dark outline round the emoji, so it reads on any stone. A white dimple behind it was tried first and swallowed the white ones
          (the ghost, the cup, the cloud). */}
      <span
        aria-hidden="true"
        style={{
          fontSize: Math.round(size * 0.44),
          lineHeight: 1,
          // text-shadow, not a filter: three drop-shadow filters on thirty stones made the sheet slow to open.
          textShadow: '0 0 1px rgba(0,0,0,0.85), 0 0 2px rgba(0,0,0,0.6), 0 1px 2px rgba(0,0,0,0.45)',
        }}
      >
        {mood.emoji}
      </span>
    </span>
  );
}

/** The mood's word under its stone, fitted to the column so a long one like Overwhelmed doesn't run off the edge
 * . */
export function MoodWord({ word, className }: { word: string; className?: string }) {
  const long = word.length > 9;
  return (
    <span
      className={cn('block w-full min-w-0 text-center leading-tight', long ? 'tracking-tight' : '', className)}
      style={{ fontSize: long ? 9.5 : 11 }}
    >
      {word}
    </span>
  );
}
