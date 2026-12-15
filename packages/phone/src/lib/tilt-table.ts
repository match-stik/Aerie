// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A table you can spin and tip: the shared camera for any look of the memory map that lies flat and
// is looked at from an angle.
export const TAU = Math.PI * 2;
/** spin turns the table round its middle; tilt is 0 looking straight down and grows toward edge-on. */
export interface TiltView { spin: number; tilt: number; zoom: number; focusX: number; focusY: number }
export interface TableHit { key: string; x: number; y: number; radius: number }
export const MAX_TILT = 1.36;

/** Table units to screen pixels: spin about the middle, then tip the table away from the eye.
 *  `thickness` lowers the middle a little as it tips, for a table with a visible side. */
export function projector(view: TiltView, w: number, h: number, thickness = 0) {
  const scale = Math.min(w, h) * .9 * view.zoom;
  const cos = Math.cos(view.spin), sin = Math.sin(view.spin), flat = Math.cos(view.tilt), rise = Math.sin(view.tilt);
  const pull = Math.max(0, Math.min(1, view.zoom - 1));
  const fx = view.focusX * pull, fy = view.focusY * pull;
  const cx = w / 2, cy = h / 2 + scale * thickness * rise * .5;
  return {
    scale, flat, rise,
    /** The canvas matrix that lays table units onto the tipped table (apply after any device scaling). */
    matrix: [scale * cos, scale * flat * sin, -scale * sin, scale * flat * cos,
      cx - scale * (cos * fx - sin * fy), cy - scale * flat * (sin * fx + cos * fy)] as const,
    /** A point on the table, lifted `lift` table units straight up off it. */
    at(x: number, y: number, lift = 0) {
      const px = x - fx, py = y - fy;
      const depth = sin * px + cos * py;
      return { x: cx + scale * (cos * px - sin * py), y: cy + scale * (flat * depth - rise * lift), depth };
    },
  };
}
