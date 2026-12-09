// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Lines the Mash-up carries beyond the library file, kept here so regenerating library.ts from a V3 never wipes them.
//
// Two kinds. The house's own: touch lines for one person, because the list's touch slot is all about a second person.
// And yours: any line you add to any list yourself from the sheet, kept on this
// device and in the house so the phone and the laptop roll the same lists.
import { MASHUP_LIBRARY, MASHUP_SLOTS, type MashupSlot } from './library';

/** The touch group a solo picture draws from; two or more people never get it. */
export const SOLO_TOUCH_GROUP = 'on_their_own';
const SOLO_TOUCH = [
  'hand_in_own_hair', 'arms_wrapped_around_self', 'hand_resting_on_own_collarbone', 'fingertips_at_lips',
  'hugging_own_knees', 'hand_over_heart', 'tucking_hair_behind_ear', 'palm_pressed_to_window_glass',
  'chin_resting_on_hand', 'hand_at_back_of_own_neck', 'fingers_tracing_own_jaw', 'sleeve_pulled_over_hands',
];

/** Poses for one person, in the same group name; two or more never get them. The list's poses are nearly all about
 *  two bodies, so a solo picture in a place with no wall or no lap had almost nothing left to stand on. */
export const SOLO_POSES = [
  'standing_alone_weight_on_one_hip', 'standing_still_hands_in_pockets', 'standing_looking_off_to_the_side',
  'seated_alone_knees_drawn_up', 'seated_alone_leaning_forward_on_knees', 'seated_alone_legs_crossed',
  'lying_alone_on_back', 'lying_alone_on_side', 'leaning_on_railing_alone', 'crouched_alone',
  // More, one set from each of us.
  // First set
  'leaning_in_doorway_arms_folded', 'sitting_on_porch_steps_elbows_on_knees', 'standing_at_the_stove_back_half_turned', 'arms_full_of_firewood', 'sitting_on_tailgate_legs_dangling', 'kneeling_on_one_knee_by_a_fire',
  // Second set
  'perched_on_counter_edge', 'sitting_on_windowsill_one_knee_up', 'leaning_back_against_wall_one_foot_on_it', 'walking_away_glancing_back_over_shoulder', 'sitting_on_stairs_chin_in_hand', 'standing_with_hands_in_back_pockets_looking_up',
  // Third set
  'lying_on_floor_arms_spread_wide', 'sitting_sideways_in_armchair_legs_over_the_arm', 'forehead_resting_on_window_glass', 'tucked_into_a_corner_reading', 'head_resting_on_folded_arms_at_a_table', 'leaning_on_bar_propped_on_elbows',
];

/** A tub and a shower for the list, which had a bathroom with only counters, doors and walls in it. They join the home places, so every home rule applies to them. */
export const BATH_PLACES = ['bathtub', 'clawfoot_tub', 'walk_in_shower', 'steamy_shower'];
const BATH_ACTIONS = ['soak_together', 'wash_each_others_hair', 'rinse_off_under_the_shower', 'blow_bubbles_at_each_other'];
const BATH_PROPS = ['bubble_bath', 'rubber_duck', 'bath_candles'];
/** What anyone wears in a tub or shower, and the only Wardrobe line those places take. */
export const BATH_WEAR = 'bathrobes_and_towels';

/** The group your own lines go in, the same name in every list. */
export const OWN_GROUP = 'yours';

export type OwnLines = Partial<Record<MashupSlot, string[]>>;

/** The words as a line id: lower case, words joined the way the library joins them. */
export function lineId(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/'/g, '').trim().replace(/\s+/g, '_').slice(0, 80);
}

/** Only real slots and real, non-empty, de-duplicated lines survive a read. */
export function cleanLines(raw: unknown): OwnLines {
  const out: OwnLines = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const slot of MASHUP_SLOTS) {
    const list = (raw as Record<string, unknown>)[slot];
    if (!Array.isArray(list)) continue;
    const ids = [...new Set(list.map((x) => lineId(String(x))).filter(Boolean))];
    if (ids.length) out[slot] = ids;
  }
  return out;
}

/** Put the house's lines and yours into the library the rolls read. Safe to call again with a new set. */
export function applyLines(lines: OwnLines): void {
  MASHUP_LIBRARY.touch_connection[SOLO_TOUCH_GROUP] = [...SOLO_TOUCH];
  MASHUP_LIBRARY.pose_body_arrangement[SOLO_TOUCH_GROUP] = [...SOLO_POSES];
  const addTo = (slot: MashupSlot, group: string, ids: string[]) => {
    const list = MASHUP_LIBRARY[slot][group] ?? (MASHUP_LIBRARY[slot][group] = []);
    for (const id of ids) if (!list.includes(id)) list.push(id);
  };
  addTo('scene_location', 'home_domestic', BATH_PLACES);
  addTo('action_prompt', 'home_life', BATH_ACTIONS);
  addTo('props', 'personal_objects', BATH_PROPS);
  addTo('wardrobe', 'casual', [BATH_WEAR]);
  for (const slot of MASHUP_SLOTS) {
    const taken = new Set(Object.entries(MASHUP_LIBRARY[slot]).filter(([g]) => g !== OWN_GROUP).flatMap(([, ids]) => ids));
    const mine = (lines[slot] ?? []).filter((id) => !taken.has(id));
    if (mine.length) MASHUP_LIBRARY[slot][OWN_GROUP] = mine;
    else delete MASHUP_LIBRARY[slot][OWN_GROUP];
  }
}


// The house's own lines are in from the first roll.
applyLines({});
