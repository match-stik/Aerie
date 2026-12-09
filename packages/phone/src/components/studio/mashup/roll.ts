// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The roll for the Couples Photo Prompt Mash-Up. The file is the design and this follows it: slots in the generation order (section 7), the
// optional ones by the probabilities (section 6), the hard conflicts rejected and rerolled one slot at a time
// (4.1, 4.2, 4.4, 4.5, 4.6, 4.12), and the soft matches leaned on by weight (4.3, 4.7, 4.9, 4.10, 4.11), so the
// scene stays put and the rest feels chosen rather than chaotic. A locked slot keeps its pick through a reroll.
import { MASHUP_LIBRARY, MASHUP_PROBABILITY, MASHUP_SLOTS, type MashupSlot } from './library';
import { SOLO_TOUCH_GROUP, OWN_GROUP, BATH_PLACES, BATH_WEAR } from './lines';
import { PLACE_OFFERS, GROUP_NEEDS, LINE_NEEDS } from './tags';

export type Mashup = Partial<Record<MashupSlot, string>>;
export type Rng = () => number;

/** The generation order, section 7. */
export const ROLL_ORDER: MashupSlot[] = [
  'primary_subject_count', 'subject_configuration', 'scene_location', 'environment_family',
  'pose_body_arrangement', 'action_prompt', 'touch_connection', 'face_gaze_expression', 'relationship_beat',
  'mood_energy', 'lighting', 'time_weather', 'framing_camera', 'movement_shutter', 'wardrobe', 'props',
  'visual_treatment', 'composition_tricks', 'focus_target', 'background_people',
];

/** The order a prompt reads in, the section 1 formula. */
export const READ_ORDER: MashupSlot[] = [
  'primary_subject_count', 'subject_configuration', 'background_people', 'pose_body_arrangement', 'touch_connection',
  'face_gaze_expression', 'action_prompt', 'scene_location', 'environment_family', 'framing_camera',
  'movement_shutter', 'lighting', 'time_weather', 'mood_energy', 'relationship_beat', 'wardrobe', 'props',
  'visual_treatment', 'composition_tricks', 'focus_target',
];

const groupOf = (slot: MashupSlot, id: string | undefined): string | undefined => {
  if (!id) return undefined;
  for (const [g, ids] of Object.entries(MASHUP_LIBRARY[slot])) if (ids.includes(id)) return g;
  return undefined;
};

/** Scene group -> the environment family (section 3's families). */
const SCENE_FAMILY: Record<string, string> = {
  home_domestic: 'domestic_private', studio_editorial: 'studio_editorial', food_nightlife: 'food_nightlife',
  retail_culture: 'retail_culture', transit_travel: 'transit_travel', urban: 'urban_public',
  nature_outdoor: 'nature_outdoor', entertainment_event: 'entertainment_event',
};

/** 4.3: which action groups a scene family leans toward, and away from. */
const FAMILY_ACTIONS: Record<string, { prefer: string[]; avoid: string[] }> = {
  domestic_private: { prefer: ['home_life', 'connection_prompts', 'food_drink', 'grooming_clothing'], avoid: ['travel_transport', 'retail_browse'] },
  studio_editorial: { prefer: ['connection_prompts', 'romantic_motion', 'cinematic_micro_actions'], avoid: ['retail_browse', 'travel_transport', 'home_life', 'games_play', 'seasonal', 'outdoor_story'] },
  food_nightlife: { prefer: ['food_drink', 'connection_prompts'], avoid: ['playful_physical', 'seasonal'] },
  retail_culture: { prefer: ['retail_browse', 'games_play'], avoid: ['home_life'] },
  transit_travel: { prefer: ['travel_transport', 'walking_motion', 'cinematic_micro_actions'], avoid: ['home_life', 'grooming_clothing'] },
  urban_public: { prefer: ['walking_motion', 'romantic_motion', 'cinematic_micro_actions'], avoid: ['grooming_clothing', 'home_life', 'games_play', 'retail_browse'] },
  nature_outdoor: { prefer: ['outdoor_story', 'walking_motion', 'playful_physical'], avoid: ['grooming_clothing', 'retail_browse', 'games_play', 'home_life'] },
  entertainment_event: { prefer: ['playful_physical', 'outdoor_story', 'photo_camera', 'food_drink'], avoid: ['home_life'] },
};

/** 4.2: scenes a body state usually can't happen in, matched on the scene ids. */
const POSE_SCENE_REJECT: Record<string, RegExp> = {
  lying_reclining: /elevator|crosswalk|platform|grocery/,
  lifts_carries: /elevator|bathroom|train_car|aisle/,
  walking_running: /bathroom|elevator/,
  kneeling_crouching: /taxi|bus_interior|train_car|car_interior/,
  dance_spin: /aisle/,
};

/** 4.4: actions that only happen in certain places. */
const ACTION_NEEDS_SCENE: Array<[RegExp, RegExp]> = [
  [/^brush_teeth_together$/, /^bathroom/],
  [/^(cook_|stir_pot_together)/, /^kitchen$/],
  [/^(jump_on_bed|pillow_fight)$/, /^(bedroom|hotel_room|motel_room)$/],
  [/^do_photobooth_strip$/, /^photobooth$/],
  [/^(push_partner_in_cart|spin_in_shopping_cart)$/, /^(grocery_store|parking_lot)$/],
  [/^(play_arcade_game|compete_at_air_hockey)$/, /^arcade$/],
  [/^bowl_together$/, /^bowling_alley$/],
  [/^roller_skate_together$/, /^(roller_rink|boardwalk)$/],
  [/^(run_for_train|wait_on_platform)$/, /^(train_platform|subway_platform)$/],
  [/^ride_in_taxi$/, /^taxi_backseat$/],
  [/^sit_in_backseat_together$/, /^(taxi_backseat|car_interior)$/],
  [/^dance_at_gas_station$/, /^gas_station$/],
  [/^ride_ferris_wheel$/, /^(carnival|fairground|amusement_park)$/],
  [/^browse_records$/, /^record_store$/],
  [/^browse_books$/, /^(bookstore|library)$/],
];

/** 4.5: actions that bring their own prop. */
const ACTION_PROP: Record<string, string> = {
  take_polaroids: 'polaroid_camera', photograph_each_other: 'film_camera', share_ice_cream: 'ice_cream_cones',
  steal_a_fry: 'fries_and_burgers', split_a_milkshake: 'milkshake', share_takeout: 'takeout_boxes',
  share_picnic: 'picnic_blanket', play_pool: 'pool_cue', play_cards: 'deck_of_cards', play_board_game: 'board_game',
  roller_skate_together: 'roller_skates', bike_side_by_side: 'bicycles', light_sparklers: 'sparklers',
  wrap_gifts: 'wrapped_gifts', map_route_on_phone: 'phone',
};

/** 4.7: lighting that wants certain times. */
const LIGHT_TIME: Array<[RegExp, RegExp]> = [
  [/^sunset_backlight$/, /sunset|golden_hour|dusk/],
  [/^(direct_midday_sun)$/, /late_morning|midday|afternoon/],
  [/^(open_shade_daylight|dappled_tree_light|overcast_natural_light|bright_window_backlight|hard_window_light|north_window_light|skylight_soft_light)$/, /morning|midday|afternoon/],
  [/^golden_hour/, /golden_hour|sunset/],
  [/^blue_hour/, /blue_hour|dusk/],
  [/^(streetlamp|theater_marquee|candlelight|headlights)/, /evening|night/],
  [/^neon/, /dusk|evening|night/],
  [/^soft_window_light$/, /morning|midday|afternoon|dusk/],
];

/** 4.9: mood group -> treatments that suit it. */
const MOOD_TREATMENT: Record<string, RegExp> = {
  soft: /soft_grayscale|warm_color_grade|35mm_film|dreamy_diffusion|pastel_film|halation|bloom/,
  romantic: /warm_color_grade|35mm_film|dreamy_diffusion|halation|soft_highlights|pastel_film/,
  playful: /full_color|high_saturation|disposable_camera|hard_flash/,
  cinematic_editorial: /noir|high_contrast|crushed_blacks|glossy_editorial|cinema_negative|fine_grain|documentary_film|neon_color_grade/,
};

/** 4.11: framing -> focus targets that suit it. */
const FRAMING_FOCUS: Array<[RegExp, RegExp]> = [
  [/^extreme_close_up$/, /lips|eyes|hands|jewelry|cheek|neck/],
  [/^close_up$/, /both_faces|one_face|profile/],
  [/^waist_up$/, /touch|body_language|clothing/],
  [/^full_body$/, /pose|movement|wardrobe/],
  [/^wide_environmental$/, /environment|movement|silhouette/],
  [/^extreme_wide_tiny_subjects$/, /architecture|landscape|environment/],
];

const peopleOf = (m: Mashup): number => {
  const c = m.primary_subject_count;
  return c === 'one_person' ? 1 : c === 'two_people' ? 2 : c === 'three_people' ? 3 : c === 'four_people' ? 4 : c === 'five_people' ? 5 : c === 'six_plus_people' ? 6 : 2;
};

// Place words. The file names a
// handful of place-bound actions by hand; this reads the place words in every line, so a pose, an action, a light,
// a prop or an outfit that names a place has to agree with Where.
const OUTDOOR = /beach|shore|dock|field|forest|overlook|roadside|street|pool|pier|marina|orchard|vineyard|garden|meadow|dunes|waterfall|campfire|porch|road|lake|clearing|bridge|river|deck|sidewalk|crosswalk|alley|plaza|courtyard|archway|marquee|street_corner|meter|scaffold|steps|stop$|park|graffiti|exterior|canopy|carnival|fair|festival|crowd|outdoor|drive_in|amusement|queue|market|balcony|rooftop|fire_escape|backyard|patio|truck|parking_lot|gas_station|platform|boardwalk|walkway|car_wash|rest_area|ferry_deck|underpass|tunnel|snowy|cliff|desert|mountain|farm|sunflower|picnic|grassy|fireworks|neon_storefront|neighborhood|downtown/;
const isOutdoor = (scene: string) => OUTDOOR.test(scene);
const PLACE_RULES: Array<[RegExp, RegExp]> = [
  [/field|grass|wildflower|meadow/, /field|meadow|grassy|picnic|orchard|garden|sunflower|vineyard|farm|clearing|park/],
  [/beach|shoreline|ocean|seashell|skip_stones|watch_the_ocean/, /beach|shore|lake|pier|dock|river|boardwalk|rocky|marina/],
  [/dock/, /dock|pier|marina|lake|ferry/],
  [/(^|_)bed(_|$)|pillow|blanket_fort|headboard|wake_up_together|tangled_on_bed|feet_touching_across_bed|back_to_back_on_bed|face_to_face_under_blanket|heads_on_same_pillow/, /bedroom|hotel_room|motel_room|studio_apartment|bed_edge/],
  [/kitchen|cook_|stir_pot|bake_|wash_dishes|fridge|oven|make_midnight_snack|clean_up_after_dinner/, /kitchen|studio_apartment/],
  [/couch|sofa|living_room/, /living_room|couch|studio_apartment|apartment_floor|sunroom/],
  [/rearview|windshield|car_window|backseat|center_console|passenger_seat|dashboard|share_snacks_in_car|car_door/, /^(car_interior|parked_car|car_wash|car_trunk|taxi_backseat|rideshare_backseat)|parking|gas_station|road|drive_in|garage|rest_area|motel_exterior|motel_walkway|pull_off|street|street_corner|overlook|desert/],
  [/side_mirror|car_hood|trunk|car_roof|run_to_car|running_to_car|headlights|taillight|pull_over|load_car|against_car|opposite_sides_of_car|in_car_one_outside/, /^(parked_car|car_wash|car_trunk)|parking|gas_station|road|drive_in|garage|rest_area|motel_exterior|motel_walkway|pull_off|street|street_corner|overlook|desert|crosswalk|alley/],
  [/^(car|vintage_car|motorcycle|taxi)$/, /^(parked_car|car_wash|car_trunk|car_interior|taxi_backseat|rideshare_backseat)|parking|gas_station|road|drive_in|garage|rest_area|motel_exterior|motel_walkway|pull_off|street|street_corner|overlook|desert|crosswalk|alley|bridge|marquee|canopy|neighborhood|ferry_terminal/],
  [/diner|booth/, /diner|restaurant_booth|empty_restaurant|bar|cafe/],
  [/train|platform/, /train|subway|platform|station/],
  [/airport/, /airport/],
  [/hotel/, /hotel/],
  [/motel/, /motel/],
  [/elevator/, /elevator|lobby|office_building/],
  [/hallway/, /hallway|corridor/],
  [/stairs|staircase/, /stair|steps|fire_escape|station_hall|grand_architecture|subway_stairs/],
  [/gas_station/, /gas_station/],
  [/marquee/, /marquee|theater|drive_in/],
  [/vending_machine/, /convenience_store|laundromat|subway|train|gas_station|motel|hallway|airport|arcade|bowling|parking_garage|station|lobby/],
  [/convenience_store/, /convenience_store|gas_station/],
  [/subway/, /subway/],
  [/parking_garage/, /parking_garage|parking_structure/],
  [/carnival|ferris|boardwalk_snack/, /carnival|fair|amusement|boardwalk|ferris|festival/],
  [/poolside|jump_into_pool/, /pool/],
  [/fountain/, /plaza|courtyard|park|garden|grand/],
  [/bus_stop/, /bus_stop|streetcar_stop/],
  [/washer|laundry/, /laundromat|laundry/],
  [/counter/, /kitchen|bar|diner|cafe|bakery|pizza|ice_cream|store/],
  [/rooftop/, /rooftop/],
  [/balcony/, /balcony/],
  [/curb/, /street|sidewalk|crosswalk|street_corner|parking|neighborhood|stop/],
  [/shopping_cart|grocery_cart|cart_ride/, /grocery|parking_lot|store/],
  [/office_chair/, /office|studio|loft/],
  [/movie_theater|leave_movie/, /movie_theater|drive_in|outdoor_movie|theater/],
  [/orchard|pumpkins/, /orchard|farm|field|market|fair/],
  [/swing/, /park|backyard|porch|garden|field/],
  [/cliff/, /cliff|overlook|mountain|rocky/],
  [/ski_lodge/, /snow|mountain|cabin/],
  [/beachwear|beach_towel|beach_lift/, /beach|shore|pool|lake|pier|dock|boardwalk|dunes|marina/],
  [/pajamas/, /bedroom|hotel|motel|studio_apartment|living_room|kitchen|couch|bed|bathroom|sunroom|apartment|home/],
  [/vehicle_light|light_streak/, /street|road|car|taxi|rideshare|bridge|highway|parking|city|crosswalk|rooftop|overpass|gas_station|drive|street_corner|intersection/],
  [/make_coffee|pour_coffee/, /kitchen|cafe|coffee|studio_apartment|diner|bakery|apartment/],
  [/doorframe|doorway/, /room|hallway|corridor|apartment|kitchen|bedroom|hotel|motel|house|home|cafe|bar|shop|store|porch|entrance|lobby|studio|loft|diner|bakery|restaurant|bookstore|laundromat|museum|theater|station|alley|brownstone|stoop|barn|cabin|greenhouse/],
  [/grocery|shop_for_groceries|push_partner_in_cart|compare_snacks/, /grocery|store|market|supermarket|convenience/],
  [/crossing_street|cross_street|crosswalk/, /street|crosswalk|city|downtown|intersection|sidewalk|street_corner|avenue|neighborhood/],
  [/records/, /record|music|vinyl|thrift|vintage|store|shop|market|flea/],
  [/arcade/, /arcade|carnival|fair|bowling|boardwalk|amusement|mall|roller_rink/],
  [/roller_skate/, /roller_rink|boardwalk|park|street|parking/],
  [/fireplace/, /living_room|cabin|hotel|bar|lodge|bedroom|sunroom|home|studio_apartment/],
  [/bedside_lamp/, /bed|hotel_room|motel_room|studio_apartment/],
  [/tungsten_kitchen|fridge_light|oven_light/, /kitchen|studio_apartment/],
  [/bathroom_vanity/, /bathroom/],
  [/tv_glow/, /living_room|couch|bed|hotel_room|motel_room|studio_apartment|apartment_floor/],
  [/restaurant_practical/, /restaurant|diner|cafe|bar|bakery|pizza|dessert|ice_cream|coffee/],
  [/fluorescent_store/, /store|shop|laundromat|market|arcade|newsstand|photo_lab|bowling|gas_station/],
  [/city_billboard|traffic_signal/, /street|sidewalk|crosswalk|street_corner|downtown|city|plaza|rooftop|bridge|alley|parking|neon|marquee|stop/],
  [/storefront/, /store|shop|cafe|diner|bakery|street|market|laundromat|arcade|restaurant|bar|downtown|neon|street_corner|sidewalk|gallery|theater|newsstand|photo_lab|coffee|pizza|ice_cream|city/],
  [/museum/, /museum|gallery/],
  [/at_station/, /station|platform|train|terminal/],
  [/boardwalk_date/, /boardwalk|pier|beach|carnival|amusement|fair/],
  [/holiday_market/, /market|fair|festival/],
  [/road_trip|road_movie/, /^(car_interior|parked_car|car_wash|car_trunk)|road|gas_station|motel|parking|rest_area|diner|overlook|desert|drive_in|pull_off|covered_bridge|ferry/],
  [/play_pool|pool_cue|darts|table_tennis|foosball|pinball|skee_ball|claw_machine|air_hockey/, /arcade|bowling|bar|roller_rink|carnival|fair|boardwalk|amusement|garage_at_home|living_room/],
  [/bowl_together|bowling_ball/, /bowling/],
  [/board_game|play_cards|deck_of_cards|video_game/, /room|apartment|kitchen|couch|dining|bed|porch|backyard|balcony|cabin|picnic|cafe|coffee|bar|diner|booth|train_car|airport_gate|rooftop|patio|window_seat|home_office/],
  [/decorate_tree|hang_ornaments|wrap_gifts|wrapped_gifts|carve_pumpkin|exchange_small_gifts/, /room|apartment|kitchen|couch|dining|bed|porch|cabin|holiday_market|entryway|window_seat|hallway|stairwell/],
  [/milkshake/, /diner|ice_cream|cafe|drive_in|boardwalk|carnival|fair|restaurant|bar|dessert|parking|amusement|food_truck|bakery|pizza|kitchen|car_interior|parked_car/],
  [/bus_ticket/, /bus|station|terminal/],
  [/luggage_cart/, /airport|station|hotel|terminal|platform/],
];
const OUTDOOR_ONLY = /street_dance|(?<!t)rain|puddle|bicycles|skateboard|basketball|sprinkler|snowball|snowman|snow_angel|fireworks|watch_sunset|throw_leaves|bike|walk_through_fog|watch_storm|lie_in_grass|lying_in_grass|direct_midday_sun|open_shade|dappled_tree|overcast_natural|fog_diffused|streetlamp|wet_street|stand_under_holiday_lights|light_sparklers|share_picnic|umbrella/;
// Weather you can see through a window from inside.
const WINDOW_WEATHER = /^(light_rain|heavy_rain|drizzle|wind_driven_rain|snowfall|light_snow|light_flurries|stormy_skies|summer_thunderstorm|overcast|clear_sunny|sun_after_rain)$/;
// Sunlight that can't be there in a storm, and gray light that can't be there in clear sun.
const SUN_LIGHT = /direct_midday_sun|dappled_tree|sunset_backlight|golden_hour|hard_window_light/;
const GRAY_WEATHER = /overcast|foggy|misty|rain|drizzle|snowfall|light_snow|stormy|thunderstorm|flurries/;
const INDOOR_ONLY = /pizza_on_floor|window_light|window_backlight|blinds_shadow|skylight|bedside_lamp|tungsten_kitchen|bathroom_vanity|tv_glow|hallway_sconce|hotel_lamp|blanket_fort|fold_laundry|make_the_bed|do_face_masks|build_blanket_fort|sitting_on_window_ledge/;

// Clothes for the cold don't go with sticky heat.
const HOT_WEATHER = /^(heat_haze|humid_summer)/;
const WARM_WEAR = /coat|winter|puffer|knit|sweater|ski_lodge|autumn_layers|stormy_weather_layers|wool/;

/** True when a line naming a place disagrees with Where. */
function placeClash(id: string, scene: string): boolean {
  if (!scene) return false;
  for (const [word, place] of PLACE_RULES) if (word.test(id) && !place.test(scene)) return true;
  if (OUTDOOR_ONLY.test(id) && !WINDOW_WEATHER.test(id) && !/glass|at_home/.test(id) && !isOutdoor(scene)) return true;
  if (INDOOR_ONLY.test(id) && isOutdoor(scene)) return true;
  return false;
}
const PLACE_SLOTS: MashupSlot[] = ['pose_body_arrangement', 'action_prompt', 'lighting', 'props', 'wardrobe', 'time_weather', 'touch_connection', 'composition_tricks', 'movement_shutter', 'framing_camera', 'subject_configuration', 'background_people', 'relationship_beat'];

// Lines that only make sense in one season. Snow beside heat haze, or snowball fights in a sunflower field, is the
// kind of strange combination the roll kept making.
const SNOWY = /snow|winter_layers|hot_chocolate|^scarf$/;
const WARM = /heat_haze|humid_summer|summer|sunflower|wildflower|meadow|grassy|ice_cream|sparkler|beach|tank_top|swim|lie_in_grass|lying_in_grass|poolside|sprinkler/;
const FALL = /leaves|autumn|orchard|pumpkin/;
function seasonOf(id: string): 'snow' | 'warm' | 'fall' | null {
  if (SNOWY.test(id)) return 'snow';
  if (WARM.test(id)) return 'warm';
  if (FALL.test(id)) return 'fall';
  return null;
}
function seasonsClash(a: string, b: string): boolean {
  const x = seasonOf(a), y = seasonOf(b);
  return !!x && !!y && x !== y && !(x === 'fall' && y === 'snow') && !(x === 'snow' && y === 'fall');
}

// What the bodies are doing. Every
// line that says something about bodies is read for one of four states, and the lines in one roll have to agree:
// curled up together can't also be on a bike, and standing in a doorway can't also be sitting on the floor. A line
// that names two states (one seated, one standing) or none (whisper, fix hair) goes with anything.
const BODY_STATES: Array<[BodyState, RegExp]> = [
  ['lying', /lying|curled|spooning|tangled|head_in_lap|on_stomachs|on_back|reclined|on_bed|_pillow|under_blanket|resting_on_others|legs_tangled_only|feet_touching_across_bed|lounging|fall_asleep|wake_up|in_bed|lie_in_grass|snow_angel|cuddle_on_couch/],
  ['seated', /seated|sitting|^sit_|_sit_|perched|sharing_one_chair|armrest|table_edge|kneel|crouch|in_lap|between_others_knees|between_partners_legs|backseat|in_booth|order_at_diner|(?<!tangled_)on_floor|ride_in_taxi|ferris_wheel|passenger_seat|center_console|snacks_in_car|board_game|play_cards|video_game|read_together|read_separate|face_masks|office_chair|watch_sunset|watch_the_ocean|dock_edge|cliff_overlook|picnic|movie_theater|bus_stop/],
  ['standing', /^standing|_standing|^stand_|against_wall|leaning_on_wall|doorframe|in_doorway|leaning_into|leaning_back_into|hands_in_pockets|arms_crossed|cornered|between_wall|against_vending|on_opposite_sides_of_glass|opposite_sides_of_column|under_archway|^wait_for|^wait_at|^wait_on|lean_against/],
  ['moving', /walk|running|^run_|_run_|race|chase|skip|stride|jump|danc|twirl|spin|sway|dip|piggyback|carry|lift|bike|skate|splash|sprinkler|snowball|wrestle|pillow_fight|shove|shoulder_bump|bump_shoulders|cart_ride|swing|tug|pull_each_other|pulling_the_other|throw_leaves|^running_motion|^walking_motion|^jumping_motion|^dancing_motion|^spinning_motion|footstep_midair|while_running|stop_midwalk|wander|stroll/],
];
type BodyState = 'lying' | 'seated' | 'standing' | 'moving';
const BODY_SLOTS: MashupSlot[] = ['pose_body_arrangement', 'action_prompt', 'touch_connection', 'movement_shutter', 'subject_configuration'];
/** Every state a line names; empty for a line that says nothing about bodies. */
export function bodyStates(id: string): Set<BodyState> {
  const found = new Set<BodyState>();
  for (const [state, re] of BODY_STATES) if (re.test(id)) found.add(state);
  // office chairs and shopping carts spin while you sit in them
  if (found.has('seated') && found.has('moving') && /office_chair|cart/.test(id)) found.delete('moving');
  return found;
}
export function bodyState(id: string): BodyState | null {
  const found = bodyStates(id);
  return found.size === 1 ? [...found][0] : null;
}
// Legs across a lap or a foot on a knee need both people still.
const STILL_TOUCH = /foot_on_partner_knee|knees_between_partners_legs|calf_resting_across|leg_draped_over|legs_intertwined|feet_entwined|ankle_hook|head_in_lap|feet_touching|foot_hooked/;
// Places with no room to run, dance or be lifted.
const STILL_PLACE = /car_interior|taxi|backseat|booth|diner|train_car|subway_car|ferris|bus_interior|movie_theater|bathtub|bed_edge|photobooth|elevator|car_trunk|cafe_table/;
// Somewhere two people could actually lie down.
const LIE_PLACE = /bed|tub$|room|floor|grass|field|meadow|beach|blanket|picnic|couch|sofa|apartment|hotel|motel|cabin|rooftop|dock|(^|_)park(_|$)|lawn|tent|camp|sand|living|loft|studio|fort|hammock|garden|snow|dune|orchard|attic|porch|backseat|car_hood|truck_bed/;
/** Two lines clash when each names what the bodies are doing and they share no state. One seated, one standing goes
 *  with sitting or standing, but not with a run. */
function bodiesClash(a: string, b: string): boolean {
  const x = bodyStates(a), y = bodyStates(b);
  if ((STILL_TOUCH.test(a) && (y.has('moving') || (y.has('standing') && y.size === 1))) || (STILL_TOUCH.test(b) && (x.has('moving') || (x.has('standing') && x.size === 1)))) return true;
  if (!x.size || !y.size) return false;
  for (const st of x) if (y.has(st)) return false;
  return true;
}

// ── Lines that have to agree with each other, beyond place, season and body (twenty thousand
// rolls read for what still came out wrong). Each is a small table and a two-way check, so it holds whichever line
// is rolled, picked or locked first.

// Apart: a Who line or a pose that puts them in different places, so nothing that needs contact fits beside it.
const APART = /through_window|through_doorway|inside_one_outside|upstairs_one_downstairs|in_car_one_outside|opposite_sides|near_camera_one_far|off_frame|seen_in_mirror|seen_in_reflection|seen_as_shadow|seen_as_silhouette|foreground_one_background|different_depths|center_one_edge|in_reflection_one_direct|reflected_other_direct|separated_by_glass|far_end_of_hallway|walking_in_opposite_directions|one_ahead_one_behind|one_at_window_one_across_room|other_outside_frame|dancing_apart|under_archway_other_foreground/;
const CONTACT = /kiss|hug|embrace|spooning|piggyback|carry|(^|_)lift(_|$)|hand_in_hand|arm_in_arm|in_lap|curled|tangled|cheek_to_cheek|forehead|chin_on_shoulder|back_to_chest|(^|_)dip(_|$)|slow_danc|close_dancing|arms_around|leaning_into|leaning_back_into|bodies_touching|hip_to_hip|shoulder_to_shoulder|sharing_one_chair|resting_on_others|lying_across|same_pillow|smiling_into_neck|feed_each_other|wrapped|spinning_the_other|pulling_the_other|hands_linked|shove|wrestle|bump|pillow_fight|blanket_tug|on_back_of_bike|arms_around/;
const NO_CONTACT_TOUCH = /^(no_touching|hands_almost_touching)$/;
const BARELY_TOUCH = /^(no_touching|hands_almost_touching|shoulders_barely_touching|backs_barely_touching|knees_barely_touching)$/;
const CONTACT_SLOTS: MashupSlot[] = ['subject_configuration', 'pose_body_arrangement', 'touch_connection', 'action_prompt', 'face_gaze_expression'];
const isApart = (slot: MashupSlot, id: string) => (slot === 'subject_configuration' || slot === 'pose_body_arrangement') && APART.test(id);
const isContact = (slot: MashupSlot, id: string) => (slot === 'touch_connection' ? !NO_CONTACT_TOUCH.test(id) : CONTACT.test(id)) && !isApart(slot, id);
// A mouth kiss, and the looks that can't happen during one.
const MOUTH_KISS = /^(soft_closed_lip_kiss|dramatic_kiss|laughing_into_kiss|kiss_with_hand_on_face|kiss_with_forehead_touch|kiss_while_running_stop|kiss_under_umbrella|kiss_against_wall|kiss_in_backseat|kiss_in_doorway|mid_laugh_kiss|kiss_with_one_person_smiling)$/;
const FACE_CLOSE = /lips_nearly_touching|nose_touch|nose_brush|foreheads_and_noses|^forehead_touch$|almost_kiss/;
const NOT_WHILE_KISSING = /looking_at_camera|at_camera|same_direction|opposite_directions|both_looking_up|both_looking_down|looking_down_other_up|past_camera|over_shoulder|mid_sentence|whispering|open_mouth_laugh|head_tilted_back|full_laughter|unaware/;
function contactClash(slot: MashupSlot, id: string, m: Mashup): boolean {
  if (!CONTACT_SLOTS.includes(slot)) return false;
  const rest = CONTACT_SLOTS.filter((s) => s !== slot && m[s]).map((s) => [s, m[s]!] as const);
  if (isApart(slot, id) && rest.some(([s, x]) => isContact(s, x))) return true;
  if (isContact(slot, id) && rest.some(([s, x]) => isApart(s, x))) return true;
  // Barely touching can't sit beside a kiss, a carry or a lap.
  if (slot === 'touch_connection' && BARELY_TOUCH.test(id) && rest.some(([s, x]) => s !== 'subject_configuration' && CONTACT.test(x))) return true;
  if (slot !== 'touch_connection' && slot !== 'subject_configuration' && CONTACT.test(id) && BARELY_TOUCH.test(m.touch_connection ?? '')) return true;
  // One kiss a picture, and nobody grins at the camera through it.
  if (slot === 'action_prompt' && /kiss/.test(id) && /kiss/.test(m.touch_connection ?? '')) return true;
  if (slot === 'touch_connection' && /kiss/.test(id) && /kiss/.test(m.action_prompt ?? '')) return true;
  if (slot === 'face_gaze_expression' && NOT_WHILE_KISSING.test(id) && (MOUTH_KISS.test(m.touch_connection ?? '') || FACE_CLOSE.test(m.touch_connection ?? ''))) return true;
  if (slot === 'touch_connection' && (MOUTH_KISS.test(id) || FACE_CLOSE.test(id)) && NOT_WHILE_KISSING.test(m.face_gaze_expression ?? '')) return true;
  return false;
}

// Who lines with no faces in them, and the lines that are about a face.
const FACELESS = /^(hands_only_pair|feet_only_pair|shadow_pair|silhouette_pair)$/;
const FACE_FOCUS = /face|eyes|lips|^profile$/;
function faceClash(slot: MashupSlot, id: string, m: Mashup): boolean {
  if (slot === 'face_gaze_expression' && FACELESS.test(m.subject_configuration ?? '')) return true;
  if (slot === 'focus_target' && FACE_FOCUS.test(id) && FACELESS.test(m.subject_configuration ?? '')) return true;
  if (slot === 'subject_configuration' && FACELESS.test(id) && (!!m.face_gaze_expression || FACE_FOCUS.test(m.focus_target ?? ''))) return true;
  return false;
}

// How close the camera is: a face-tight frame can't hold a lift or a run, and a frame where they are tiny can't
// be about lips or a ring.
const CLOSE_FRAME = /^(extreme_close_up|close_up|head_and_shoulders)$/;
const BIG_POSE_GROUPS = /lifts_carries|walking_running|dance_spin|playful_dynamic/;
const TINY_FRAME = /extreme_wide_tiny|couple_tiny|subject_small|tiny_subject|architecture_dwarfing/;
const DETAIL_FOCUS = /^(lips|eyes|jewelry_detail|hands_and_ring_detail|one_face|both_faces|fabric_and_hands|touch_point_only|hands_only|feet_only)$/;
function frameClash(slot: MashupSlot, id: string, m: Mashup): boolean {
  const bigPose = (x?: string) => !!x && BIG_POSE_GROUPS.test(groupOf('pose_body_arrangement', x) ?? '');
  if (slot === 'framing_camera' && CLOSE_FRAME.test(id) && bigPose(m.pose_body_arrangement)) return true;
  if (slot === 'pose_body_arrangement' && bigPose(id) && CLOSE_FRAME.test(m.framing_camera ?? '')) return true;
  const tiny = TINY_FRAME.test(m.framing_camera ?? '') || TINY_FRAME.test(m.composition_tricks ?? '');
  if (slot === 'focus_target' && DETAIL_FOCUS.test(id) && tiny) return true;
  if ((slot === 'framing_camera' || slot === 'composition_tricks') && TINY_FRAME.test(id) && (DETAIL_FOCUS.test(m.focus_target ?? '') || CLOSE_FRAME.test(m.framing_camera ?? ''))) return true;
  if (slot === 'framing_camera' && CLOSE_FRAME.test(id) && TINY_FRAME.test(m.composition_tricks ?? '')) return true;
  return false;
}

// Crowds, glass and sky: what a kind of place can hold. These read the scene's family as well as its name.
const CROWD = /medium_crowd|busy_crowd|packed_crowd|passersby|through_crowd|crowd_motion_blur|walking_through_crowd|surrounded_by_strangers|inside_busy_crowd|street_performer|wedding_party|background_party|background_people_(running|dancing|motion_blurred|walking)|anonymous_person_crossing/;
const NOBODY = /^(no_background_people|one_background_figure)$/;
const GLASS = /through_window|through_fogged_window|through_rainy_glass|through_curtains|window_framing|window_grid|blind_shadow|curtain_edge|condensation_on_glass|rain_on_glass|shooting_through_glass|flash_through_glass/;
const STUDIO_ONLY_LIGHT = /softbox|beauty_dish|high_key_studio|low_key_studio|ring_light|hard_spotlight|colored_gel/;
// Places with no sky and no window: no weather to see and no daylight to use.
const SKYLESS = /elevator|subway_car|subway_platform|subway_stairs|pedestrian_tunnel|underpass|parking_garage|parking_structure|photobooth|movie_theater|^arcade$|bowling_alley|roller_rink|closet|hallway|stairwell|laundry_room|photo_lab|video_store|speakeasy/;
const noSky = (scene: string, group: string) => SKYLESS.test(scene) || (group === 'studio_editorial' && !/window_light|loft|warehouse/.test(scene));
const HOME_BEAT = /rainy_day_at_home|soft_domestic_intimacy|sleepy_sunday|quiet_morning_together/;
const CITY_BEAT = /city_night_escape|urban_strangers/;
/** True when a line can't happen in this kind of place. `slot` is the line's own slot. */
function sceneKindClash(slot: MashupSlot, id: string, scene: string): boolean {
  if (!scene) return false;
  const group = groupOf('scene_location', scene) ?? '';
  if (CROWD.test(id) && (/home_domestic|studio_editorial/.test(group) || STILL_PLACE.test(scene))) return true;
  if (slot === 'background_people' && id !== 'no_background_people' && group === 'studio_editorial') return true;
  if (/server_or_bartender/.test(id) && group !== 'food_nightlife') return true;
  if (GLASS.test(id) && group === 'nature_outdoor' && !/cabin/.test(scene)) return true;
  if (slot === 'lighting' && STUDIO_ONLY_LIGHT.test(id) && group === 'nature_outdoor') return true;
  if (slot === 'time_weather' && groupOf('time_weather', id) === 'weather' && noSky(scene, group)) return true;
  if (slot === 'lighting' && groupOf('lighting', id) === 'natural' && id !== 'doorway_backlight' && noSky(scene, group)) return true;
  if (slot === 'relationship_beat' && HOME_BEAT.test(id) && group !== 'home_domestic' && !/cabin/.test(scene)) return true;
  if (slot === 'relationship_beat' && CITY_BEAT.test(id) && /nature_outdoor|home_domestic/.test(group)) return true;
  return false;
}
const SCENE_KIND_SLOTS: MashupSlot[] = ['subject_configuration', 'background_people', 'framing_camera', 'movement_shutter', 'composition_tricks', 'pose_body_arrangement', 'lighting', 'time_weather', 'relationship_beat'];

// Words that name weather or a time of day, wherever they appear, have to agree with the When line if there is one.
const RAIN_WORDS = /(^|_)rain(_|y|coats|$)|puddle|umbrella|wet_street|stormy_weather/;
const RAINY = /rain|drizzle|storm|wet_streets/;
const SNOW_WORDS = /snow/;
const SNOWY_WEATHER = /snow|flurries|cold_visible_breath/;
const NIGHT_WORDS = /(^|_)night(_|$)|midnight|evening|after_party|afterparty|fireworks/;
const MORNING_WORDS = /morning|sunrise|wake_up|breakfast/;
const SUNSET_WORDS = /sunset/;
/** A line against the When line: `when` is a time_weather id. */
function whenClash(line: string, when: string): boolean {
  if (groupOf('time_weather', when) === 'weather') {
    if (RAIN_WORDS.test(line) && !RAINY.test(when)) return true;
    if (SNOW_WORDS.test(line) && !SNOWY_WEATHER.test(when)) return true;
    return false;
  }
  if (NIGHT_WORDS.test(line) && /^(dawn|early_morning|late_morning|midday|afternoon)$/.test(when)) return true;
  if (MORNING_WORDS.test(line) && !/dawn|morning/.test(when)) return true;
  if (SUNSET_WORDS.test(line) && !/sunset|golden_hour|dusk/.test(when)) return true;
  return false;
}
// Lamps and glows that read as wrong in the middle of the day.
const GLOW_LIGHT = /^(tv_glow|bedside_lamp_light|fairy_light_glow|string_light_glow|projector_light|candlelight|fireplace_light|hotel_lamp_light|hallway_sconce_light|phone_screen_light)$/;
/** A light against a time of day (the 4.7, plus the glows). */
function lightTimeClash(light: string, time: string): boolean {
  for (const [l, t] of LIGHT_TIME) if (l.test(light) && !t.test(time)) return true;
  if (groupOf('lighting', light) === 'natural' && /evening|night|after_midnight/.test(time) && !/blue_hour|sunset/.test(light)) return true;
  if (groupOf('lighting', light) === 'urban_night' && /morning|midday|afternoon|dawn/.test(time)) return true;
  if (GLOW_LIGHT.test(light) && /late_morning|midday|afternoon/.test(time)) return true;
  return false;
}

// One person. The list is written for two, so a solo picture keeps only the lines that still make sense with nobody
// else in them; touch is someone on their own (the house's lines in lines.ts), and two or more never get those.
const NEEDS_TWO = /partner|each_other|the_other|others|_other(_|$)|both|couple|_pair|two_shot|together|kiss|hug|embrace|hand_in_hand|arm_in_arm|side_by_side|face_to_face|back_to_back|head_to_head|cheek_to_cheek|between|shared|share_|sharing|spooning|piggyback|carry|(^|_)lift(_|$)|(^|_)dip(_|$)|dancing_apart|close_dancing|slow_danc|in_lap|one_.*_one_|^one_.*_other|chasing|tangled|curled_up|shoulder_to_shoulder|hip_to_hip|knees_touching|opposite_directions|across_table|same_pillow|same_level|bump|wrestle|pillow_fight|shove|blanket_tug|back_to_chest|hands_linked|feed_|clink|split_a|steal|race_|whisper|(^|_)date(_|$)|relationship|lovers|reunion|goodbye|confession|argument|anniversary|affair|romance|bonnie|strangers|matching|his_shirt_on_her|one_formal_one_casual|intentional_mismatch|contrasting_black|same_color|color_coordination|complementary|forehead_touch|leaning_into|into_neck|inside_joke|best_friends|secret_expression|while_dancing|spins_under_arm|stand_close|against_the_world|arms_around|touching|different_levels|pull_close|cuddle|and_talk|same_drink|swap_|compare|meet_|intimacy|in_love|long_term/;
// Lines NEEDS_TWO lets through that still picture a second person beside one on their own: nobody else to look at, lean into, walk in step
// with, share an umbrella or a lap with, play a two-player game against, or dress opposite.
const SOLO_NEEDS_SOMEONE = /neither|eye_contact|lean_in|single_file|one_umbrella|out_of_sync|under_one_arm|one_person_laughs|say_something|from_cheek|on_lap|tug_of_war|chase_with|snowball_fight|exchange_|opposite_sides|over_center_console|table_tennis|foosball|board_game|angled_inward|protective|_and_(slip_dress|minimal_gown)|intertwined|back_of_heads|touch_point|through_arms|faces_soft|cropped_faces/;
const SOLO_SLOTS: MashupSlot[] = ['pose_body_arrangement', 'face_gaze_expression', 'action_prompt', 'framing_camera', 'movement_shutter', 'mood_energy', 'relationship_beat', 'wardrobe', 'props', 'composition_tricks', 'focus_target'];

// ── The place has to have what the line needs. The
// tables are in tags.ts: what each place offers, and what each line needs from one. A bed or a couch is also
// somewhere to lie and to sit. A place or a line you wrote yourself has no entry and goes anywhere.
const NEED_SLOTS: MashupSlot[] = ['pose_body_arrangement', 'action_prompt', 'props', 'touch_connection'];
function offersOf(scene: string): Set<string> | null {
  const raw = PLACE_OFFERS[scene];
  if (raw === undefined) return null;
  const offers = new Set(raw.split(' '));
  if (offers.has('bed') || offers.has('couch')) { offers.add('lie'); offers.add('seat'); }
  return offers;
}
export function needsOf(slot: MashupSlot, id: string): string {
  if (LINE_NEEDS[id] !== undefined) return LINE_NEEDS[id];
  const g = groupOf(slot, id);
  return slot === 'pose_body_arrangement' && g ? GROUP_NEEDS[g] ?? '' : '';
}
/** True when the place is known and lacks something the line needs. */
export function placeLacks(slot: MashupSlot, id: string, scene: string): boolean {
  if (!scene || !NEED_SLOTS.includes(slot)) return false;
  const offers = offersOf(scene);
  const need = needsOf(slot, id).trim();
  if (!offers || !need) return false;
  return need.split(/\s+/).some((word) => !word.split('|').some((alt) => offers.has(alt)));
}

export function conflicts(slot: MashupSlot, id: string, m: Mashup): boolean {
  if (placeLacks(slot, id, m.scene_location ?? '')) return true;
  if (slot === 'scene_location' && NEED_SLOTS.some((s) => m[s] && placeLacks(s, m[s]!, id))) return true;
  if (contactClash(slot, id, m) || faceClash(slot, id, m) || frameClash(slot, id, m)) return true;
  if (BODY_SLOTS.includes(slot)) for (const other of BODY_SLOTS) if (other !== slot && m[other] && bodiesClash(id, m[other]!)) return true;
  if (BODY_SLOTS.includes(slot) && bodyState(id) === 'moving' && STILL_PLACE.test(m.scene_location ?? '')) return true;
  if (BODY_SLOTS.includes(slot) && bodyState(id) === 'lying' && m.scene_location && !LIE_PLACE.test(m.scene_location)) return true;
  if (slot === 'scene_location' && !LIE_PLACE.test(id) && BODY_SLOTS.some((s) => m[s] && bodyState(m[s]!) === 'lying')) return true;
  if (slot === 'scene_location' && STILL_PLACE.test(id) && BODY_SLOTS.some((s) => m[s] && bodyState(m[s]!) === 'moving')) return true;
  for (const other of MASHUP_SLOTS) if (other !== slot && m[other] && seasonsClash(id, m[other]!)) return true;
  if (PLACE_SLOTS.includes(slot) && placeClash(id, m.scene_location ?? '')) return true;
  if (slot === 'scene_location' && PLACE_SLOTS.some((s) => m[s] && placeClash(m[s]!, id))) return true;
  if (SCENE_KIND_SLOTS.includes(slot) && sceneKindClash(slot, id, m.scene_location ?? '')) return true;
  if (slot === 'scene_location' && SCENE_KIND_SLOTS.some((s) => m[s] && sceneKindClash(s, m[s]!, id))) return true;
  // Nobody in the background can't sit beside a crowd line, whichever comes first.
  if (slot === 'background_people' && NOBODY.test(id) && MASHUP_SLOTS.some((s) => s !== slot && m[s] && CROWD.test(m[s]!))) return true;
  if (slot !== 'background_people' && CROWD.test(id) && NOBODY.test(m.background_people ?? '')) return true;
  // Weather and time words anywhere agree with When; a light is checked against the time by lightTimeClash instead.
  if (slot === 'time_weather') { for (const other of MASHUP_SLOTS) if (other !== slot && other !== 'lighting' && m[other] && whenClash(m[other]!, id)) return true; }
  else if (slot !== 'lighting' && m.time_weather && whenClash(id, m.time_weather)) return true;
  // A black and white treatment beside a light or a trick that is all color.
  if (slot === 'visual_treatment' && groupOf(slot, id) === 'monochrome' && (/neon|colored_gel/.test(m.lighting ?? '') || /neon_bokeh|prism|disco/.test(m.composition_tricks ?? ''))) return true;
  if (slot === 'composition_tricks' && /neon_bokeh|prism|disco/.test(id) && groupOf('visual_treatment', m.visual_treatment) === 'monochrome') return true;
  if (slot === 'lighting' && /neon|colored_gel/.test(id) && groupOf('visual_treatment', m.visual_treatment) === 'monochrome') return true;
  if (slot === 'time_weather') {
    const g = groupOf('time_weather', id);
    const scene = m.scene_location ?? '';
    // Indoors, only weather you'd see through a window.
    if (g === 'weather' && scene && !isOutdoor(scene) && !WINDOW_WEATHER.test(id)) return true;
    if (g === 'weather' && m.lighting && SUN_LIGHT.test(m.lighting) && GRAY_WEATHER.test(id)) return true;
    if (g === 'weather' && m.lighting && /overcast_natural|fog_diffused/.test(m.lighting) && /clear_sunny|heat_haze/.test(id)) return true;
    if (g === 'time' && m.lighting && lightTimeClash(m.lighting, id)) return true;
  }
  if (slot === 'lighting') {
    const g = groupOf('lighting', id);
    const w = m.time_weather && groupOf('time_weather', m.time_weather) === 'weather' ? m.time_weather : '';
    if (m.time_weather && !w && lightTimeClash(id, m.time_weather)) return true;
    if (w && SUN_LIGHT.test(id) && GRAY_WEATHER.test(w)) return true;
    if (w && /overcast_natural|fog_diffused/.test(id) && /clear_sunny|heat_haze/.test(w)) return true;
    const scene = m.scene_location ?? '';
    if (scene && g === 'practical_indoor' && isOutdoor(scene) && !/candle|fairy|string_light|phone_screen|projector/.test(id)) return true;
    if (scene && g === 'urban_night' && !/urban|transit_travel|entertainment_event|food_nightlife|retail_culture/.test(groupOf('scene_location', scene) ?? '')) return true;
  }
  const people = peopleOf(m);
  const scene = m.scene_location ?? '';
  const sceneGroup = groupOf('scene_location', scene) ?? '';
  if (slot === 'subject_configuration') {
    const g = groupOf(slot, id);
    // One person gets none of the file's couple setups, only lines you wrote yourself.
    if (people === 1) return g !== OWN_GROUP;
    if (people === 2 && g === 'couple_plus_others') return true;
    // Three or more get the whole line, its couple words read for the group (groupWords)re all
    // technically couples ... I don't want to limit things just cuz there's four of us'.
  }
  // A solo picture's touch is someone on their own; those lines never go
  // to two or more.
  // A line you wrote yourself is yours to use at any count.
  if (slot === 'touch_connection' && groupOf(slot, id) !== OWN_GROUP && (people === 1) !== (groupOf(slot, id) === SOLO_TOUCH_GROUP)) return true;
  if (slot === 'pose_body_arrangement' && groupOf(slot, id) === SOLO_TOUCH_GROUP && people !== 1) return true;
  if (people === 1 && SOLO_SLOTS.includes(slot) && (NEEDS_TWO.test(id) || SOLO_NEEDS_SOMEONE.test(id))) return true;
  if (people === 1 && slot === 'background_people' && /friends_cheering/.test(id)) return false;
  if (slot === 'pose_body_arrangement') {
    const g = groupOf(slot, id) ?? '';
    if (people === 1 && /lifts_carries/.test(g)) return true;
    if (people === 1 && /^(piggyback|bridal_carry|waist_lift|midair_lift)$/.test(id)) return true;
    const reject = POSE_SCENE_REJECT[g];
    if (reject && reject.test(scene)) return true;
  }
  if (slot === 'action_prompt') {
    for (const [action, place] of ACTION_NEEDS_SCENE) if (action.test(id) && !place.test(scene)) return true;
  }
  if (slot === 'time_weather') {
    if (/^(heavy_rain|snowfall|post_rain_wet_streets|windy)/.test(id) && sceneGroup === 'studio_editorial') return true;
    if (/^snowfall/.test(id) && /beach|pool/.test(scene)) return true;
    if (/^post_rain_wet_streets/.test(id) && sceneGroup === 'home_domestic') return true;
  }
  // In a tub or a shower, robes and towels or nothing named; robes and towels only there.
  if (slot === 'wardrobe' && BATH_PLACES.includes(m.scene_location ?? '') !== (id === BATH_WEAR)) return true;
  if (slot === 'scene_location' && m.wardrobe && BATH_PLACES.includes(id) !== (m.wardrobe === BATH_WEAR)) return true;
  if (slot === 'wardrobe') {
    const w = m.time_weather ?? '';
    if (/^snowfall|cold_visible_breath/.test(w) && /beach|swim|bikini/.test(id)) return true;
    if (HOT_WEATHER.test(w) && WARM_WEAR.test(id)) return true;
  }
  // And the other way round, when the weather is rolled or rerolled after the clothes.
  if (slot === 'time_weather' && HOT_WEATHER.test(id) && WARM_WEAR.test(m.wardrobe ?? '')) return true;
  if (slot === 'focus_target') {
    const s = m.subject_configuration ?? '';
    if (s === 'hands_only_pair' && /both_faces/.test(id)) return true;
    if (s === 'silhouette_pair' && /eyes/.test(id)) return true;
  }
  return false;
}

/** How much a pick suits what is already chosen (the soft matches); 1 is neutral. */
function weightOf(slot: MashupSlot, id: string, m: Mashup): number {
  const g = groupOf(slot, id) ?? '';
  return baseWeight(slot, id, m, g);
}

function baseWeight(slot: MashupSlot, id: string, m: Mashup, g: string): number {
  if (slot === 'action_prompt') {
    const fam = FAMILY_ACTIONS[m.environment_family ?? ''];
    if (fam?.prefer.includes(g)) return 6;
    if (fam?.avoid.includes(g)) return 0.05;
    if (fam) return 0.6;
  }
  if (slot === 'time_weather' && m.lighting) {
    for (const [light, time] of LIGHT_TIME) if (light.test(m.lighting)) return time.test(id) ? 3 : g === 'time' ? 0.3 : 1;
  }
  if (slot === 'visual_treatment' && m.mood_energy) {
    const want = MOOD_TREATMENT[groupOf('mood_energy', m.mood_energy) ?? ''];
    if (want) return want.test(id) ? 3 : 1;
  }
  if (slot === 'focus_target' && m.framing_camera) {
    for (const [frame, focus] of FRAMING_FOCUS) if (frame.test(m.framing_camera)) return focus.test(id) ? 3 : 0.5;
  }
  return 1;
}

function pickFrom(slot: MashupSlot, m: Mashup, rng: Rng): string | undefined {
  const all = Object.values(MASHUP_LIBRARY[slot]).flat().filter((id) => !conflicts(slot, id, m));
  if (!all.length) return undefined;
  const weights = all.map((id) => weightOf(slot, id, m));
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < all.length; i++) { r -= weights[i]; if (r <= 0) return all[i]; }
  return all[all.length - 1];
}

/**
 * Roll a whole mash-up. `locked` slots keep what `previous` had; everything else is rolled fresh in the order,
 * each optional slot only by its odds. `people` fixes the count to the number of people in the picture.
 */
export function rollMashup(opts: { previous?: Mashup; locked?: Iterable<MashupSlot>; off?: Iterable<MashupSlot>; people?: number; rng?: Rng; every?: boolean } = {}): Mashup {
  const rng = opts.rng ?? Math.random;
  const locked = new Set(opts.locked ?? []);
  const off = new Set(opts.off ?? []);
  const m: Mashup = {};
  // Locked lines are in place before anything rolls, so every new line is checked against them, Where included.
  for (const slot of ROLL_ORDER) if (locked.has(slot) && opts.previous?.[slot]) m[slot] = opts.previous[slot];
  for (const slot of ROLL_ORDER) {
    // A line you cleared stays out until you roll that line on its own.
    if (off.has(slot)) continue;
    if (locked.has(slot) && opts.previous?.[slot]) { m[slot] = opts.previous[slot]; continue; }
    if (slot === 'primary_subject_count' && opts.people) {
      m[slot] = ['one_person', 'two_people', 'three_people', 'four_people', 'five_people'][Math.min(opts.people, 6) - 1] ?? 'six_plus_people';
      continue;
    }
    if (slot === 'environment_family') {
      const fam = SCENE_FAMILY[groupOf('scene_location', m.scene_location) ?? ''];
      if (fam) m[slot] = fam;
      continue;
    }
    // A solo roll never fills Setup by itself: the only setups one person can have are lines you wrote, and rolling
    // them made one line come up every time. You pick one or roll
    // that line on its own.
    if (slot === 'subject_configuration' && peopleOf(m) === 1) continue;
    if (!opts.every && rng() * 100 >= (MASHUP_PROBABILITY[slot] ?? 100)) continue;
    const pick = pickFrom(slot, m, rng);
    if (pick) m[slot] = pick;
  }
  // An action that brings its own prop brings it (4.5).
  const prop = m.action_prompt ? ACTION_PROP[m.action_prompt] : undefined;
  if (prop && !locked.has('props') && !off.has('props')) {
    const rest = { ...m }; delete rest.props;
    if (!conflicts('props', prop, rest)) m.props = prop;
  }
  return m;
}

/** Roll one slot again, keeping the rest; a pick that fails the rules is never offered. */
export function rerollSlot(m: Mashup, slot: MashupSlot, rng: Rng = Math.random): Mashup {
  const next = { ...m };
  delete next[slot];
  const pick = slot === 'environment_family'
    ? SCENE_FAMILY[groupOf('scene_location', m.scene_location) ?? '']
    : pickFrom(slot, next, rng);
  if (pick) next[slot] = pick;
  if (slot === 'scene_location') {
    next.environment_family = SCENE_FAMILY[groupOf('scene_location', next.scene_location) ?? ''] ?? next.environment_family;
  }
  return next;
}

/**
 * Every option for one line that fits the lines you've kept, grouped the way the file groups them.
 * Only kept lines and the number of people narrow it, so starting from one line leaves the rest wide open.
 */
export function optionsFor(slot: MashupSlot, m: Mashup, kept: Iterable<MashupSlot>): Array<{ group: string; ids: string[] }> {
  const base: Mashup = {};
  for (const k of kept) if (k !== slot && m[k]) base[k] = m[k];
  if (m.primary_subject_count) base.primary_subject_count = m.primary_subject_count;
  if (base.scene_location) base.environment_family = SCENE_FAMILY[groupOf('scene_location', base.scene_location) ?? ''] ?? m.environment_family;
  return Object.entries(MASHUP_LIBRARY[slot])
    .map(([group, ids]) => ({ group, ids: ids.filter((id) => !conflicts(slot, id, base)) }))
    .filter((g) => g.ids.length);
}

/**
 * Put the pick on a line, then roll again only the unkept lines that no longer fit beside it, so everything you
 * didn't touch stays as it was.
 */
export function chooseOption(m: Mashup, slot: MashupSlot, id: string, kept: Iterable<MashupSlot>, rng: Rng = Math.random): Mashup {
  let next: Mashup = { ...m, [slot]: id };
  if (slot === 'scene_location') next.environment_family = SCENE_FAMILY[groupOf('scene_location', id) ?? ''] ?? next.environment_family;
  const keep = new Set(kept); keep.add(slot);
  for (const other of ROLL_ORDER) {
    if (keep.has(other) || !next[other] || other === 'environment_family' || other === 'primary_subject_count') continue;
    const rest = { ...next }; delete rest[other];
    if (conflicts(other, next[other]!, rest)) next = rerollSlot(next, other, rng);
  }
  return next;
}

/** An id as words: post_rain_wet_streets -> post rain wet streets. */
export const words = (id: string): string => id.replace(/_/g, ' ');

/**
 * A line in words for this many people. The list is written for two. One person drops the leading 'one' ('one
 * leaning on wall' is just 'leaning on wall'). Three or more read the couple words for the group, so every line
 * still fits a picture of four,
 * and a line only two bodies can do (a kiss, a piggyback, a lap) says it is two of them, so the painter doesn't
 * try to fold four people into one kiss or quietly leave two of them out.
 */
const PAIR_ONLY = /kiss|piggyback|bridal_carry|(^|_)lift(_|$)|carry_over|shoulder_carry|staircase_carry|spooning|in_lap|(^|_)dip(_|$)|slow_danc|back_to_chest|face_to_face|nose_|cheek_to_cheek|forehead|back_hug|two_shot|chin_on_shoulder|lips_nearly|spins_under_arm|hands_linked_mid_spin|on_back_of_bike|back_to_back|head_to_head/;
const countWord = (people: number) => (people === 3 ? 'three' : people === 4 ? 'four' : people === 5 ? 'five' : '');
export function groupWords(id: string, people: number): string {
  const w = words(id);
  if (people === 1) return w.replace(/^one (person )?/, '');
  if (people < 3) return w;
  const n = countWord(people);
  const all = n ? `all ${n}` : 'everyone';
  const out = w
    .replace(/^(primary |anonymous )?couple\b/, all)
    .replace(/\bcouple\b/g, all)
    .replace(/^(hands|feet) only pair$/, `only the $1 of ${all}`)
    .replace(/^(silhouette|shadow|reflection) pair$/, `$1s of ${all}`)
    .replace(/\bsecond partner\b/g, 'another of them')
    .replace(/\bone partners (\w+)\b/g, "one of their $1s")
    .replace(/\bone partner\b/g, 'one of them')
    .replace(/\b(?:each |the )?(?:partners|others) (legs|knees|sleeve|jacket|hood|hat|chest|stomach|bags)\b/g, "another's $1")
    .replace(/\bon partner (\w+)\b/g, "on another's $1")
    .replace(/^partners\b/, all)
    .replace(/\bpartners\b/g, 'the others')
    .replace(/\bpartner\b/g, 'another')
    .replace(/\bthe other\b/g, 'another')
    .replace(/^both (faces|bodies)$/, n ? `all ${n} $1` : "everyone's $1")
    .replace(/^both eyes closed$/, `${all} with eyes closed`)
    // "both hands on face" is one person's two hands, at any count
    .replace(/^both (?!arms |hands )/, `${all} `);
  return PAIR_ONLY.test(id) && !/^(all|one of them)\b/.test(out) ? `${out} (two of them)` : out;
}

/**
 * The mash-up in words. `animals` are the picked subjects marked as not a person (a cat, a familiar): they never
 * count toward Who, and the words say they are in the picture as animals so the painter doesn't make a person of
 * them.
 */
/** The picked references that aren't people, by what they are for. */
export interface MashupRefs { objects?: string[]; places?: string[]; inspo?: string[]; styles?: string[] }
const listWords = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export function mashupWords(m: Mashup, animals: string[] = [], refs: MashupRefs = {}): string {
  const people = peopleOf(m);
  const places = (refs.places ?? []).filter(Boolean);
  // A place from your drawers is the setting, so the rolled Where and its family step aside for it.
  const parts = READ_ORDER.filter((s) => m[s] && s !== 'environment_family' && !(places.length && s === 'scene_location'))
    .map((s) => (s === 'primary_subject_count' ? (m[s] === 'six_plus_people' ? 'six or more people' : words(m[s]!)) : groupWords(m[s]!, people)));
  const named = animals.map((a) => a.trim()).filter(Boolean);
  if (people === 1) parts.splice(1, 0, named.length ? 'the only person in the picture' : 'on their own, nobody else posed with them');
  if (people >= 3) parts.splice(1, 0, `${countWord(people) ? `all ${countWord(people)}` : 'everyone'} in the picture together`);
  if (named.length) {
    const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
    parts.splice(people === 2 ? 1 : 2, 0, `with ${list} (${named.length === 1 ? 'an animal, not a person' : 'animals, not people'}, from the references)`);
  }
  const objects = (refs.objects ?? []).filter(Boolean);
  if (objects.length) parts.push(`with ${listWords(objects)} in the picture (${objects.length === 1 ? 'the object' : 'the objects'} from the references)`);
  if (places.length) parts.push(`set in ${listWords(places)} (the place from the references)`);
  const inspo = (refs.inspo ?? []).filter(Boolean);
  if (inspo.length) parts.push(`the mood and composition of ${listWords(inspo)} (inspiration only, nothing copied from it)`);
  const styles = (refs.styles ?? []).filter(Boolean);
  if (styles.length) parts.push(`in the look of ${listWords(styles)}`);
  // With no Wardrobe line nothing says what anyone wears, and the painter copies the reference photos' outfits
  //.
  // Four people in water got refused as sexual twice, swimsuits too; robes and towels painted fine.
  if (!m.wardrobe && BATH_PLACES.includes(m.scene_location ?? '')) parts.push('everyone wrapped in thick bathrobes and towels');
  else if (!m.wardrobe) parts.push('everyone in fresh clothes that suit the place and the weather, not the outfits from their reference photos');
  // Added after a pile of painted feet nobody could count.
  if (people >= 3) parts.push(`clear separation of limbs for ${countWord(people) ? `all ${countWord(people)} people` : 'everyone'}`);
  return parts.join(', ');
}

/** The Who line's id for a number of people. */
export const countId = (n: number): string => ['one_person', 'two_people', 'three_people', 'four_people', 'five_people'][Math.min(Math.max(n, 1), 6) - 1] ?? 'six_plus_people';

/** How many people a mash-up is for. */
export const mashupPeople = (m: Mashup): number => peopleOf(m);
