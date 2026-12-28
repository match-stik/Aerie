// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../lib/utils';
import { ThemeConfig } from '../lib/theme';
import { ThemeMode } from '../types';
import { accentTriad, inkOn, threeDots } from '../lib/bubble-look';
import { moodRingStyle, type Mood } from '../lib/mood-ring';
import { useMood, useOurMoods } from '../lib/use-mood';
import { safeUrl } from '../lib/safe-url';

interface TypingIndicatorProps {
  themeConfig: ThemeConfig;
  themeMode: ThemeMode;
  /** Who is in the room, in house order: one dot each in their own color
   *  Empty keeps the
   *  bubble's ink, as before. */
  companions?: { slug: string; color?: string | null }[];
  /** With no companions passed (Dots on Theme), the dots wear the
   *  theme's accent, fitted to the bubble. */
  accent?: string;
  /** A multi-color palette's own colors, used for the Theme dots in place of
   *  the accent's neighbors. */
  themeColors?: string[];
  /** The faces of whoever is in the room, stacked beside the dots as at the
   *  tables. Empty draws no faces. */
  faces?: { slug: string; color?: string | null; avatar_url?: string | null; emoji?: string | null }[];
  /** Them Rings choice: the theme's ring instead of our house colors. */
  themeRing?: boolean;
  /** How the dots move, them pick in Look & feel. */
  motion?: 'bounce' | 'wave' | 'pulse' | 'breathe' | 'typing';
  /** Their own dots, on their side: mirrored to the right, their face after them
   * . */
  mine?: boolean;
}

/** Dots are marks, not words, so they only need the contrast a mark needs
 *  (3:1); held to the text bar, companion colors were darkened toward black in
 *  Daylight. */
const DOT_RATIO = 3;

export function TypingIndicator({ themeConfig, themeMode, companions = [], accent, themeColors, faces = [], themeRing = false, motion: dotMotion = 'bounce', mine = false }: TypingIndicatorProps) {
  const colors = themeConfig[themeMode];
  const reduceMotion = useReducedMotion();
  // A mood ring shows as the ring round the face beside the dots, not in the dots themselves.
  const ownerMood = useMood();
  const ourMoods = useOurMoods();
  const moodOf = (slug: string): Mood | null => (mine ? ownerMood : ourMoods[slug] ?? null);
  // Each dot is fitted to the bubble it sits on, read off the page, so a
  // navy dot does not vanish into a dark bubble (lib/bubble-look.ts inkOn).
  const bubbleRef = React.useRef<HTMLDivElement>(null);
  const [under, setUnder] = React.useState<string | null>(null);
  React.useLayoutEffect(() => {
    // Read once now and again a frame later: on a switch between Daylight and
    // Midnight the page color can still be the old mode's on the first read,
    // which once fitted the dots to a dark page and drew them black.
    const read = () => {
    const el = bubbleRef.current;
    if (!el) return;
    // With no card behind the dots, what they sit on is the page itself.
    const m = getComputedStyle(el).backgroundColor.match(/\d+(\.\d+)?/g);
    const clear = !m || m.length < 3 || (m.length >= 4 && Number(m[3]) === 0);
    if (!clear && m) { setUnder('#' + m.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('')); return; }
    const page = getComputedStyle(document.documentElement).getPropertyValue('--aerie-page').trim();
    setUnder(/^#[0-9a-f]{6}$/i.test(page) ? page : null);
    };
    read();
    const frame = requestAnimationFrame(read);
    const later = window.setTimeout(read, 300);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(later); };
  }, [themeConfig, themeMode]);
  const tone = themeMode === 'light' ? 'light' : 'dark';
  const backs = under ? [under] : [];
  const dots: (string | null)[] = companions.length > 0
    ? threeDots(companions, tone, backs, DOT_RATIO)
    : accent
      ? (themeColors && themeColors.length >= 3 ? themeColors.slice(0, 3) : accentTriad(accent))
          .map((c) => inkOn('', c, tone, backs, DOT_RATIO))
      : [null, null, null];

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: reduceMotion ? 0 : 0.2 }}
      className={cn("flex gap-3 mb-6", mine ? "justify-start flex-row-reverse" : "justify-start", faces.length > 0 ? "items-end" : "items-center")}
      aria-label={mine ? 'You are typing' : undefined}
    >
      {faces.length > 0 && (
        <div className="flex -space-x-2 shrink-0" aria-hidden="true">
          {faces.slice(0, 3).map((c) => (
            <div
              key={c.slug}
              className={cn('flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 text-sm', themeRing && !moodOf(c.slug) && 'aerie-theme-ring')}
              style={moodOf(c.slug) ? moodRingStyle(moodOf(c.slug)!) : themeRing ? undefined : { borderColor: c.color || 'var(--aerie-border)', backgroundColor: 'var(--aerie-surface-strong)' }}
            >
              {c.avatar_url ? <img src={safeUrl(c.avatar_url)} alt="" className="h-full w-full object-cover" /> : <span>{c.emoji || '✦'}</span>}
            </div>
          ))}
        </div>
      )}
      {/* No tail: a tail points at whoever said something, and while the dots
          are going nobody has yet. All four corners round. */}
      {/* Just the dots beside our faces, no card behind them. The dots are fitted to whatever they sit on, read off the page. */}
      {/* The dots sit level with the bottom of our faces, moving the way they picked. The row's
          own dots rest on its floor, not its middle; centered in a row half a
          face tall, they still sat at the face's middle (them eye, the same day). */}
      <div ref={bubbleRef} className={cn('px-1 pb-1', colors.compBubbleText)}>
        <div className={cn('flex gap-1.5 items-end h-5', `aerie-dots-${dotMotion}`)}>
          {dots.map((dot, i) => (
            <div
              key={i}
              className={cn('aerie-dot w-1.5 h-1.5 rounded-full', colors.compBubbleText)}
              style={{ backgroundColor: dot ?? 'currentColor', opacity: reduceMotion ? 0.7 : undefined }}
            />
          ))}
        </div>
      </div>
    </motion.div>
  );
}
