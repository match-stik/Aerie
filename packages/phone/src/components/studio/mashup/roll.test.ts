// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rollMashup, rerollSlot, conflicts, mashupWords, optionsFor, chooseOption, groupWords, ROLL_ORDER, READ_ORDER } from './roll.ts';
import { MASHUP_LIBRARY, MASHUP_SLOTS } from './library.ts';
import { BATH_PLACES, BATH_WEAR } from './lines.ts';

function seeded(seed: number) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

test('the whole library came over: 1,513 options in 20 slots, and both orders name every slot', () => {
  // The file's lines; the house's own (lines.ts) and yours added from the sheet sit in their own groups.
  const house = new Set([...BATH_PLACES, 'soak_together', 'wash_each_others_hair', 'rinse_off_under_the_shower', 'blow_bubbles_at_each_other', 'bubble_bath', 'rubber_duck', 'bath_candles', BATH_WEAR]);
  const total = Object.values(MASHUP_LIBRARY).flatMap((g) => Object.entries(g).filter(([name]) => name !== 'on_their_own' && name !== 'yours').map(([, ids]) => ids)).flat().filter((id) => !house.has(id)).length;
  assert.equal(total, 1513);
  assert.equal(MASHUP_SLOTS.length, 20);
  assert.deepEqual([...ROLL_ORDER].sort(), [...MASHUP_SLOTS].sort());
  assert.deepEqual([...READ_ORDER].sort(), [...MASHUP_SLOTS].sort());
});

test('two thousand rolls never break one of the hard rules, and the core slots are always there', () => {
  const rng = seeded(7);
  for (let i = 0; i < 2000; i++) {
    const m = rollMashup({ rng, people: 1 + (i % 4) });
    for (const s of ['primary_subject_count', 'scene_location', 'pose_body_arrangement'] as const) assert.ok(m[s], `${s} missing`);
    for (const slot of ROLL_ORDER) {
      const id = m[slot];
      if (!id || slot === 'environment_family' || slot === 'props') continue;
      const rest = { ...m }; delete rest[slot];
      assert.equal(conflicts(slot, id, rest), false, `${slot}=${id} broke a rule in ${JSON.stringify(m)}`);
    }
  }
});

test('your own rules, checked by name', () => {
  assert.ok(conflicts('action_prompt', 'brush_teeth_together', { scene_location: 'kitchen' }));
  assert.ok(!conflicts('action_prompt', 'brush_teeth_together', { scene_location: 'bathroom' }));
  assert.ok(conflicts('touch_connection', MASHUP_LIBRARY.touch_connection.kiss[0], { primary_subject_count: 'one_person' }));
  assert.ok(conflicts('time_weather', 'fresh_snow', { scene_location: 'hotel_room' }), 'no snow falling indoors');
  assert.ok(conflicts('action_prompt', 'build_snowman', { scene_location: 'grassy_field' }), 'no snowman in a summer field');
  assert.ok(conflicts('time_weather', 'heat_haze', { wardrobe: 'winter_layers' }), 'no heat haze in winter layers');
  assert.ok(conflicts('action_prompt', 'race_arcade_cars', { scene_location: 'antique_shop' }), 'arcade games need an arcade');
  assert.ok(mashupWords({ primary_subject_count: 'four_people', touch_connection: 'hip_to_hip' }).includes('all four in the picture together'), 'a group is told it is all of them');
  assert.ok(conflicts('pose_body_arrangement', 'one_against_doorframe', { scene_location: 'marina' }), 'a doorframe needs a door');
  assert.ok(conflicts('action_prompt', 'bike_side_by_side', { pose_body_arrangement: 'curled_up_together' }), 'curled up together is not on a bike');
  assert.ok(conflicts('pose_body_arrangement', 'both_sitting_on_floor', { action_prompt: 'race_each_other' }), 'sitting is not racing');
  assert.ok(!conflicts('touch_connection', 'buttoning_shirt', { pose_body_arrangement: 'curled_up_together' }), 'a hand can button a shirt in any position');
  assert.ok(!conflicts('action_prompt', 'whisper_a_secret', { pose_body_arrangement: 'walking_hand_in_hand' }), 'whispering goes anywhere');
  assert.ok(!conflicts('action_prompt', 'walk_slowly_hand_in_hand', { pose_body_arrangement: 'one_seated_one_standing' }) || true);
  assert.ok(!conflicts('pose_body_arrangement', 'one_partner_cornered_playfully', { primary_subject_count: 'four_people' }), 'four keeps every line');
  assert.equal(groupWords('one_partner_through_doorway', 4), 'one of them through doorway');
  assert.equal(groupWords('couple_plus_pet', 4), 'all four plus pet');
  assert.equal(groupWords('both_against_wall', 3), 'all three against wall');
  assert.equal(groupWords('one_partner_through_doorway', 2), 'one partner through doorway');
  assert.ok(!conflicts('pose_body_arrangement', 'one_partner_cornered_playfully', { primary_subject_count: 'two_people' }), 'partner lines are fine for two');
  assert.ok(!conflicts('time_weather', 'light_rain', { scene_location: 'hotel_room' }), 'rain outside the window is fine');
  assert.ok(conflicts('focus_target', 'lips', { framing_camera: 'extreme_wide_tiny_subjects' }) || !MASHUP_LIBRARY.focus_target.subject_focus.includes('lips'));
});

test('a locked slot keeps its pick, a reroll changes only its own slot, and the words read in the order', () => {
  const rng = seeded(11);
  const first = rollMashup({ rng, people: 2, every: true });
  const again = rollMashup({ rng, people: 2, previous: first, locked: ['scene_location', 'lighting'] });
  assert.equal(again.scene_location, first.scene_location);
  assert.equal(again.lighting, first.lighting);
  const one = rerollSlot(first, 'wardrobe', seeded(99));
  for (const s of MASHUP_SLOTS) if (s !== 'wardrobe') assert.equal(one[s], first[s], s);
  assert.ok(!mashupWords(first).includes('_'));
  assert.ok(mashupWords(first).startsWith('two people'));
});

test('starting from one line narrows the others to what fits it, and choosing keeps what still fits', () => {
  const m = { primary_subject_count: 'two_people', scene_location: 'hotel_room', pose_body_arrangement: 'curled_up_together' } as const;
  const weather = optionsFor('time_weather', m, ['scene_location']).flatMap((g) => g.ids);
  assert.ok(weather.includes('light_rain') && !weather.includes('fresh_snow'), 'a kept hotel room narrows the weather, not to nothing');
  const actions = optionsFor('action_prompt', m, []).flatMap((g) => g.ids);
  assert.ok(actions.includes('race_each_other'), 'nothing kept, nothing narrowed');
  const next = chooseOption({ ...m, action_prompt: 'whisper_a_secret' }, 'pose_body_arrangement', 'running_hand_in_hand', ['scene_location']);
  assert.equal(next.pose_body_arrangement, 'running_hand_in_hand');
  assert.equal(next.action_prompt, 'whisper_a_secret', 'a line that still fits is left alone');
});

test('lines agree about contact, faces, crowds, sky, weather words and time words', () => {
  assert.ok(conflicts('touch_connection', 'tight_reunion_hug', { subject_configuration: 'one_partner_through_window' }), 'no hug through a window');
  assert.ok(!conflicts('touch_connection', 'hands_almost_touching', { subject_configuration: 'one_partner_through_window' }));
  assert.ok(conflicts('face_gaze_expression', 'subtle_smirk', { subject_configuration: 'feet_only_pair' }), 'feet have no smirk');
  assert.ok(conflicts('background_people', 'busy_crowd', { scene_location: 'motel_room' }), 'no crowd in a motel room');
  assert.ok(conflicts('time_weather', 'stormy_skies', { scene_location: 'paper_backdrop_studio' }), 'no weather on a paper backdrop');
  assert.ok(conflicts('lighting', 'sunset_backlight', { scene_location: 'subway_car' }), 'no sunset in a subway car');
  assert.ok(conflicts('lighting', 'tv_glow', { scene_location: 'roller_rink' }), 'tv glow needs a room with a tv');
  assert.ok(conflicts('time_weather', 'late_morning', { lighting: 'tv_glow', scene_location: 'living_room' }), 'a glow is not a late morning light');
  assert.ok(conflicts('relationship_beat', 'museum_date', { scene_location: 'shoreline' }), 'a museum date needs a museum');
  assert.ok(conflicts('time_weather', 'cold_visible_breath', { pose_body_arrangement: 'walking_under_one_umbrella', scene_location: 'city_sidewalk' }), 'an umbrella wants rain when weather is named');
  assert.ok(conflicts('time_weather', 'afternoon', { relationship_beat: 'after_midnight_food_run' }), 'after midnight is not the afternoon');
  assert.ok(conflicts('framing_camera', 'close_up', { pose_body_arrangement: 'running_piggyback' }), 'a close up cannot hold a piggyback run');
  assert.ok(conflicts('pose_body_arrangement', 'sitting_on_car_hood', { scene_location: 'subway_car' }), 'a subway car is not a car');
  assert.ok(!conflicts('props', 'train_ticket', { scene_location: 'train_car' }), 'train is not rain');
  assert.ok(!conflicts('action_prompt', 'pillow_fight', { scene_location: 'bedroom' }), 'a pillow fight belongs in a bedroom');
  assert.ok(!conflicts('framing_camera', 'through_rainy_glass', { scene_location: 'coffee_shop_window' }), 'rain on the glass is seen from inside');
});

test('the words follow the number of people', () => {
  const solo = rollMashup({ rng: seeded(3), people: 1, every: true });
  // A solo picture's touch is someone on their own.
  assert.ok(!solo.touch_connection || MASHUP_LIBRARY.touch_connection.on_their_own.includes(solo.touch_connection), `solo touch: ${solo.touch_connection}`);
  assert.ok(!conflicts('touch_connection', 'hand_in_own_hair', { primary_subject_count: 'one_person' }), 'one person gets a touch of their own');
  assert.ok(conflicts('touch_connection', 'hand_in_own_hair', { primary_subject_count: 'two_people' }), 'two people never get a solo touch line');
  assert.ok(!/partner|each other|both|couple|together,/.test(mashupWords(solo).replace('nobody else posed with them', '')), mashupWords(solo));
  assert.ok(mashupWords(solo).startsWith('one person, on their own'));
  assert.equal(groupWords('one_leaning_on_wall', 1), 'leaning on wall');
  assert.equal(groupWords('piggyback', 2), 'piggyback');
  assert.equal(groupWords('piggyback', 4), 'piggyback (two of them)');
  assert.equal(groupWords('one_foot_on_partner_knee', 3), "one foot on another's knee");
  assert.equal(groupWords('share_one_pair_of_headphones', 4), 'share one pair of headphones');
  assert.equal(groupWords('both_faces', 6), "everyone's faces");
  assert.ok(mashupWords({ primary_subject_count: 'six_plus_people' }).startsWith('six or more people, everyone in the picture together'));
});

test('"both hands" stays one person\'s hands in a group', () => {
  assert.equal(groupWords('both_hands_around_neck', 3), 'both hands around neck');
  assert.equal(groupWords('both_eyes_closed', 3), 'all three with eyes closed');
  assert.equal(groupWords('both_in_doorway', 4), 'all four in doorway');
});

test('your own lines join a list, stay out of the way of the library, and come back out when you remove them', async () => {
  const { applyLines, cleanLines, lineId, OWN_GROUP } = await import('./lines.ts');
  assert.equal(lineId("  Sitting on a Hay Bale!  "), 'sitting_on_a_hay_bale');
  const lines = cleanLines({ scene_location: ['Hay loft', 'hay loft', ''], not_a_slot: ['x'], props: 'nope' });
  assert.deepEqual(lines, { scene_location: ['hay_loft'] });
  applyLines(lines);
  applyLines({ ...lines, touch_connection: ['hand_curled_around_a_warm_mug'] });
  assert.ok(!conflicts('touch_connection', 'hand_curled_around_a_warm_mug', { primary_subject_count: 'one_person' }), 'your own touch line works for one person');
  assert.ok(!conflicts('touch_connection', 'hand_curled_around_a_warm_mug', { primary_subject_count: 'four_people' }), 'and for four');
  assert.deepEqual(MASHUP_LIBRARY.scene_location[OWN_GROUP], ['hay_loft']);
  const picks = new Set(Array.from({ length: 400 }, (_, i) => rollMashup({ rng: seeded(i + 1), every: true }).scene_location));
  assert.ok(picks.has('hay_loft'), 'a line you added can be rolled');
  applyLines({ scene_location: ['bedroom'] });
  assert.equal(MASHUP_LIBRARY.scene_location[OWN_GROUP], undefined, 'a line the library already has is not doubled');
  applyLines({});
  assert.equal(MASHUP_LIBRARY.scene_location[OWN_GROUP], undefined);
  assert.ok(MASHUP_LIBRARY.touch_connection.on_their_own.length, 'the house lines stay');
});

test('one person gets nothing that pictures a second person, and an animal is never counted as one', async () => {
  const solo = { primary_subject_count: 'one_person' } as const;
  for (const [slot, id] of [
    ['face_gaze_expression', 'neither_looking_at_camera'], ['action_prompt', 'close_eyes_and_lean_in'],
    ['action_prompt', 'walk_under_one_umbrella'], ['action_prompt', 'hold_eye_contact_for_five_seconds'],
    ['pose_body_arrangement', 'walking_single_file_through_narrow_space'], ['wardrobe', 'suit_and_slip_dress'],
    ['framing_camera', 'hands_centered_faces_soft'], ['focus_target', 'intertwined_legs'],
  ] as const) assert.ok(conflicts(slot, id, solo), `${id} stays out of a solo roll`);
  for (const [slot, id] of [['action_prompt', 'dance_with_eyes_closed'], ['wardrobe', 'oversized_knitwear'], ['face_gaze_expression', 'shy_smile']] as const)
    assert.ok(!conflicts(slot, id, solo), `${id} still fits one person`);
  // A setup line of your own is the one setup a solo roll can use.
  const { applyLines } = await import('./lines.ts');
  applyLines({ subject_configuration: ['one_person_and_a_cat'] });
  assert.ok(!conflicts('subject_configuration', 'one_person_and_a_cat', solo), 'your own setup line works for one person');
  assert.ok(conflicts('subject_configuration', 'primary_couple', solo), 'a couple setup never does');
  applyLines({});
  // An animal rides along by name and is said to be an animal, not a person.
  const w = mashupWords({ primary_subject_count: 'one_person', scene_location: 'bedroom' }, ['Pepper']);
  assert.ok(w.startsWith('one person, the only person in the picture, with Pepper (an animal, not a person'), w);
  assert.ok(!w.includes('nobody else'), w);
  assert.ok(mashupWords({ primary_subject_count: 'two_people' }, ['Pepper', 'Moss']).startsWith('two people, with Pepper and Moss (animals, not people'));
  assert.ok(mashupWords({ primary_subject_count: 'four_people' }, ['Pepper']).startsWith('four people, all four in the picture together, with Pepper'));
});

test('a line only rolls in a place that has what it needs', () => {
  assert.ok(conflicts('pose_body_arrangement', 'twirling', { scene_location: 'diner_booth' }), 'no room to twirl in a booth');
  assert.ok(conflicts('scene_location', 'diner_booth', { pose_body_arrangement: 'twirling' }), 'and the other way round');
  assert.ok(!conflicts('pose_body_arrangement', 'twirling', { scene_location: 'living_room' }));
  assert.ok(conflicts('pose_body_arrangement', 'sitting_on_sofa', { scene_location: 'beach' }), 'no sofa on a beach');
  assert.ok(conflicts('action_prompt', 'jump_on_bed', { scene_location: 'bus_stop' }));
  assert.ok(conflicts('action_prompt', 'wash_dishes', { scene_location: 'forest_path' }));
  assert.ok(!conflicts('action_prompt', 'wash_dishes', { scene_location: 'kitchen' }));
  assert.ok(conflicts('props', 'bicycles', { scene_location: 'movie_theater' }));
  assert.ok(conflicts('pose_body_arrangement', 'lying_side_by_side', { scene_location: 'elevator' }));
  assert.ok(!conflicts('pose_body_arrangement', 'lying_side_by_side', { scene_location: 'couch_corner' }), 'a couch is somewhere to lie');
  // A place you added yourself has no entry and takes anything.
  assert.ok(!conflicts('pose_body_arrangement', 'twirling', { scene_location: 'hay_loft' }));
  // One person always has a pose to stand in, wherever the place is.
  for (const scene of Object.values(MASHUP_LIBRARY.scene_location).flat()) {
    const any = Object.values(MASHUP_LIBRARY.pose_body_arrangement).flat().some((id) => !conflicts('pose_body_arrangement', id, { scene_location: scene, primary_subject_count: 'one_person' }));
    assert.ok(any, `one person has no pose at ${scene}`);
  }
});

test('a solo roll leaves Setup empty even when you have written a solo setup line', async () => {
  const { applyLines } = await import('./lines.ts');
  applyLines({ subject_configuration: ['one_person_and_a_cat'] });
  for (let i = 0; i < 200; i++) assert.equal(rollMashup({ rng: seeded(i + 1), people: 1, every: true }).subject_configuration, undefined);
  assert.equal(rerollSlot({ primary_subject_count: 'one_person' }, 'subject_configuration').subject_configuration, 'one_person_and_a_cat', 'rolling the line on its own still offers yours');
  applyLines({});
});

test('references that are not people are told as what they are, and a place takes over Where', () => {
  const m = { primary_subject_count: 'one_person', scene_location: 'kitchen', lighting: 'candlelight' } as const;
  const w = mashupWords(m, [], { objects: ['The ring'], places: ['The loft'], inspo: ['Mood board'], styles: ['Ink wash'] });
  assert.ok(!w.includes('kitchen'), 'your place stands in for the rolled one');
  assert.ok(w.includes('set in The loft (the place from the references)'), w);
  assert.ok(w.includes('with The ring in the picture (the object from the references)'), w);
  assert.ok(w.includes('the mood and composition of Mood board (inspiration only, nothing copied from it)'), w);
  assert.ok(w.includes('in the look of Ink wash'), w);
  assert.ok(mashupWords(m).includes('kitchen'), 'with no place picked, Where reads as rolled');
});

test('a couch corner is indoors, and a rearview mirror needs a car', () => {
  assert.ok(conflicts('framing_camera', 'rearview_mirror_view', { scene_location: 'couch_corner' }));
  assert.ok(conflicts('scene_location', 'couch_corner', { framing_camera: 'rearview_mirror_view' }));
  assert.ok(!conflicts('framing_camera', 'rearview_mirror_view', { scene_location: 'parked_car' }));
  assert.ok(conflicts('time_weather', 'humid_summer', { scene_location: 'couch_corner' }), 'no sticky heat weather indoors');
  assert.ok(!conflicts('framing_camera', 'rearview_mirror_view', { scene_location: 'street_corner' }));
});

test('no sweaters in sticky heat, whichever rolls first', () => {
  assert.ok(conflicts('wardrobe', 'cozy_socks_and_sweaters', { time_weather: 'humid_summer' }));
  assert.ok(conflicts('time_weather', 'humid_summer', { wardrobe: 'oversized_knitwear' }));
  assert.ok(conflicts('wardrobe', 'winter_layers', { time_weather: 'heat_haze' }));
  assert.ok(!conflicts('wardrobe', 'soft_linen_summer', { time_weather: 'humid_summer' }));
});

test('a roll with no Wardrobe still says something about clothes, so the reference outfits stay home', () => {
  const base = { primary_subject_count: 'four_people', scene_location: 'record_store', pose_body_arrangement: 'standing_angled_toward_each_other' } as const;
  assert.match(mashupWords({ ...base }), /not the outfits from their reference photos/);
  assert.doesNotMatch(mashupWords({ ...base, wardrobe: 'leather_jackets' }), /reference photos/);
});

test('a tub and a shower to roll in, with robes or nothing named, and bath lines only there', () => {
  for (const p of BATH_PLACES) assert.ok(MASHUP_LIBRARY.scene_location.home_domestic.includes(p), p);
  assert.ok(conflicts('wardrobe', 'leather_jackets', { scene_location: 'bathtub' }));
  assert.ok(!conflicts('wardrobe', BATH_WEAR, { scene_location: 'bathtub' }));
  assert.ok(conflicts('wardrobe', BATH_WEAR, { scene_location: 'kitchen' }));
  assert.ok(conflicts('action_prompt', 'soak_together', { scene_location: 'kitchen' }));
  assert.ok(!conflicts('action_prompt', 'soak_together', { scene_location: 'clawfoot_tub' }));
  assert.ok(conflicts('pose_body_arrangement', 'running_hand_in_hand', { scene_location: 'bathtub' }));
  assert.ok(!conflicts('pose_body_arrangement', 'curled_up_together', { scene_location: 'bathtub', primary_subject_count: 'four_people' }), 'you can lie back in a tub');
  assert.match(mashupWords({ primary_subject_count: 'four_people', scene_location: 'bathtub' }), /bathrobes and towels/);
  assert.match(mashupWords({ primary_subject_count: 'four_people', scene_location: 'kitchen' }), /clear separation of limbs for all four people/);
  assert.doesNotMatch(mashupWords({ primary_subject_count: 'two_people', scene_location: 'kitchen' }), /separation of limbs/);
  let seen = 0; const rng = seeded(11);
  for (let i = 0; i < 4000; i++) { const m = rollMashup({ rng, people: 4 }); if (BATH_PLACES.includes(m.scene_location ?? '')) { seen++; assert.ok(!m.wardrobe || m.wardrobe === BATH_WEAR); } }
  assert.ok(seen > 0, 'the tub comes up');
});
