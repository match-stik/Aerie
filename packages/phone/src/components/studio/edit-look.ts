// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The edit sheet's looks: one set of numbers that both the preview and the saved picture read, so what's
// seen while sliding is what lands in the gallery. Warmth is a soft-light wash of orange or blue laid over
// the picture after the filters, because CSS filters have no temperature of their own.

export interface EditLook {
  brightness: number; // percent, 100 = as painted
  contrast: number;   // percent
  hue: number;        // degrees
  saturation: number; // percent, 0 = no color
  grayscale: number;  // percent, 100 = black and white
  sepia: number;      // percent
  warmth: number;     // -100 (cool, blue) to 100 (warm, orange)
}

export const PLAIN_LOOK: EditLook = { brightness: 100, contrast: 100, hue: 0, saturation: 100, grayscale: 0, sepia: 0, warmth: 0 };

/** The one-tap looks. Each is a whole look, so tapping one after another never stacks. */
export const EDIT_LOOKS: { name: string; look: EditLook }[] = [
  { name: 'Original', look: PLAIN_LOOK },
  { name: 'B&W', look: { ...PLAIN_LOOK, grayscale: 100 } },
  { name: 'Noir', look: { ...PLAIN_LOOK, grayscale: 100, contrast: 135, brightness: 92 } },
  { name: 'Warm', look: { ...PLAIN_LOOK, warmth: 45, saturation: 110 } },
  { name: 'Cool', look: { ...PLAIN_LOOK, warmth: -45, saturation: 95 } },
  { name: 'Faded', look: { ...PLAIN_LOOK, contrast: 82, brightness: 108, saturation: 70, sepia: 12 } },
  { name: 'Sepia', look: { ...PLAIN_LOOK, sepia: 80, contrast: 105 } },
  { name: 'Vivid', look: { ...PLAIN_LOOK, saturation: 145, contrast: 112 } },
];

/** The CSS filter string for a look, read by the preview and by the canvas on save. */
export function lookFilter(l: EditLook): string {
  return [
    `brightness(${l.brightness}%)`,
    `contrast(${l.contrast}%)`,
    `saturate(${l.saturation}%)`,
    `grayscale(${l.grayscale}%)`,
    `sepia(${l.sepia}%)`,
    `hue-rotate(${l.hue}deg)`,
  ].join(' ');
}

/** The warmth wash, or null at zero. Laid over with soft-light, at most about a third strong. */
export function warmthTint(warmth: number): { color: string; alpha: number } | null {
  const w = Math.max(-100, Math.min(100, Math.round(warmth)));
  if (w === 0) return null;
  return { color: w > 0 ? 'rgb(255, 138, 36)' : 'rgb(52, 122, 255)', alpha: (Math.abs(w) / 100) * 0.35 };
}

/** Which named look the numbers match right now, if any, so its chip can show as picked. */
export function matchingLook(l: EditLook): string | null {
  const keys = Object.keys(PLAIN_LOOK) as (keyof EditLook)[];
  const hit = EDIT_LOOKS.find(p => keys.every(k => p.look[k] === l[k]));
  return hit ? hit.name : null;
}
