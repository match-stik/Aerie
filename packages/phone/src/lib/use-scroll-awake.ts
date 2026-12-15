// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Awake while the list is moving, asleep once it has sat still a moment: the
 * jump-to-latest arrow shows while she scrolls and fades away when she stops,
 * the way the bigger chat apps do it. Call poke() from the scroll
 * handler; awake turns false `ms` after the last poke.
 */
export function useScrollAwake(ms = 1800): [boolean, () => void] {
  const [awake, setAwake] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const poke = useCallback(() => {
    setAwake(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAwake(false), ms);
  }, [ms]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [awake, poke];
}
