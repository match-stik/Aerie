// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
/**
 * HOLD A TURN OPEN FOR ONE RETRY THAT IS ALREADY ON THE CLOCK.
 *
 * When the box's Claude sign-in runs out, a message arrives, the room dies at
 * the door, and the supervisor schedules its next try five minutes out. The
 * turn's reply window is also five minutes and both clocks start on the same
 * message, so the turn used to give up a few seconds before the retry began.
 * If the sign-in was fixed in between, the retry got through and answered, and
 * the person was left looking at the timeout box with no sign the room was back.
 *
 * So: while a relaunch is scheduled, the turn stays open until a full reply
 * window after that relaunch fires. Exactly ONE relaunch per turn is waited
 * on. If that retry dies too and the supervisor schedules another, the turn
 * goes back to the ordinary window, because a second wait would mostly be
 * somebody staring at dots for a door nobody has opened. The per-turn cap still bounds
 * all of it.
 */
export interface RelaunchHoldInput {
  now: number;
  deadline: number;
  turnStartedAt: number;
  /** When the supervisor's scheduled relaunch fires; 0 when none is pending. */
  relaunchAt: number;
  /** The relaunchAt this turn has already waited on, or 0. */
  heldFor: number;
  replyTimeoutMs: number;
  workingMaxMs: number;
}

export function holdForPendingRelaunch(i: RelaunchHoldInput): { deadline: number; heldFor: number } {
  if (!i.relaunchAt || i.relaunchAt <= i.now) return { deadline: i.deadline, heldFor: i.heldFor };
  // Already waited on a different relaunch this turn: that one failed too.
  if (i.heldFor && i.heldFor !== i.relaunchAt) return { deadline: i.deadline, heldFor: i.heldFor };
  const cap = i.turnStartedAt + i.workingMaxMs;
  const held = Math.min(i.relaunchAt + i.replyTimeoutMs, cap);
  return { deadline: Math.max(i.deadline, held), heldFor: i.relaunchAt };
}
