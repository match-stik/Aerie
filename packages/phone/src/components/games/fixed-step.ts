// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The arcade's steady clock.
//
// Ping, Firewall Breach and Signal Landing used to move one step every time
// the browser drew a frame, so on a 120Hz screen the ball and the lander ran
// twice as fast as on a 60Hz one. Real time goes in here and whole steps of a
// fixed length come out, so the game plays the same on any screen. Paused time
// never goes in, and a long gap (a tab switch, a stall) is cut short, so the
// game picks up where it was rather than racing to catch up.

/** One step at the speed the games were tuned at: a 60Hz screen's frame. */
export const STEP_60HZ_MS = 1000 / 60;

/** The most real time one frame may hand over. */
export const MAX_FRAME_MS = 250;

export interface StepClock {
  /** When the last frame was seen, or null before the first one. */
  last: number | null;
  /** Time handed over but not yet spent on a whole step. */
  acc: number;
}

export function stepClock(): StepClock {
  return { last: null, acc: 0 };
}

/**
 * How many steps to run for a frame drawn at `now`. While paused the clock
 * only notes the time, so the pause itself is never counted on resume.
 */
export function stepsDue(
  clock: StepClock,
  now: number,
  paused = false,
  stepMs = STEP_60HZ_MS,
  maxFrameMs = MAX_FRAME_MS,
): number {
  if (paused || clock.last === null) {
    clock.last = now;
    return 0;
  }
  clock.acc += Math.min(maxFrameMs, Math.max(0, now - clock.last));
  clock.last = now;
  // A hair of slack so two 120Hz frames that add up to one step in exact
  // arithmetic aren't read as just under it in floating point.
  const n = Math.floor((clock.acc + 1e-6) / stepMs);
  clock.acc = Math.max(0, clock.acc - n * stepMs);
  return n;
}

/**
 * Run a game: `step` on the fixed clock, `draw` on every frame the browser
 * gives. Returns the function that stops it.
 */
export function runFixedLoop(opts: {
  step: () => void;
  draw?: () => void;
  paused?: () => boolean;
  stepMs?: number;
}): () => void {
  const clock = stepClock();
  let raf = 0;
  const frame = (now: number) => {
    const n = stepsDue(clock, now, opts.paused?.() ?? false, opts.stepMs);
    for (let i = 0; i < n; i++) opts.step();
    opts.draw?.();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
