// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { useEffect, useState } from 'react';
import { cachedMood, cachedOurMoods, MOOD_EVENT, type Mood } from './mood-ring';

/** The person's mood ring as it stands, kept fresh when they change it anywhere. */
export function useMood(): Mood | null {
  const [mood, setMood] = useState<Mood | null>(() => cachedMood());
  useEffect(() => {
    const reload = () => setMood(cachedMood());
    window.addEventListener(MOOD_EVENT, reload);
    return () => window.removeEventListener(MOOD_EVENT, reload);
  }, []);
  return mood;
}

/** The companions' rings, by slug, kept fresh the same way. */
export function useOurMoods(): Record<string, Mood> {
  const [moods, setMoods] = useState<Record<string, Mood>>(() => cachedOurMoods());
  useEffect(() => {
    const reload = () => setMoods(cachedOurMoods());
    window.addEventListener(MOOD_EVENT, reload);
    return () => window.removeEventListener(MOOD_EVENT, reload);
  }, []);
  return moods;
}
