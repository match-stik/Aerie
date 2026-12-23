// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Which loud frames count as somebody still talking.
//
// In a car, a voice turn kept recording after the last word because the
// blinker was on, or on road noise alone. The detector heard every tick as a
// voice, and each tick pushed the end of the turn back, so the silence it waits
// for never came.
//
// A word holds its loudness for a while: even a short syllable stays up for
// longer than a blinker's click, which is over in a few hundredths of a
// second. So a loud stretch only counts as speech once it has lasted
// MIN_RUN_MS, and a click that is over before then never moves the turn's
// end. The first stretch of a real word is counted back in once it qualifies,
// so the talking time still adds up the same.

export const MIN_RUN_MS = 80;

export interface VoiceGate {
  /** Feed one frame. Returns how much speaking time this frame adds (0 when it doesn't count). */
  frame(loud: boolean, frameMs: number): number;
  /** True while the current loud stretch has lasted long enough to be speech. */
  readonly speaking: boolean;
}

export function createVoiceGate(minRunMs = MIN_RUN_MS): VoiceGate {
  let runMs = 0;
  let qualified = false;
  return {
    frame(loud: boolean, frameMs: number): number {
      if (!loud) {
        runMs = 0;
        qualified = false;
        return 0;
      }
      runMs += frameMs;
      if (qualified) return frameMs;
      if (runMs >= minRunMs) {
        qualified = true;
        // Count the whole stretch, including the part before it qualified.
        return runMs;
      }
      return 0;
    },
    get speaking() {
      return qualified;
    },
  };
}
