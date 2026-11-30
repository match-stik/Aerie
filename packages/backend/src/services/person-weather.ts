// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The sky where they are, as their phone last measured it, so a selfie bell can
// dress us for it.
//
// Their phone already asked Open-Meteo for their lock screen and home widget, but
// the reading never left the phone, so nothing painting us knew it was snowing
// in their yard. The phone now hands each fresh reading to the house
// (routes/person-weather.ts) and the spontaneous bell reads the last one.
//
// Only what was measured goes into a bell. A reading older than
// WEATHER_STALE_MINUTES says nothing at all, because a sunny afternoon handed
// to a bell at midnight is a guess dressed as a fact.

import { getConfig, setConfig } from './db/config.js';

export interface PersonWeather {
  temp: number;
  code: number;
  isDay: boolean;
  high?: number;
  low?: number;
  /** The phone's own word for the code (lib/lock-clock.ts weatherWord), so there is one table, not two. */
  word?: string;
  at: string;
}

const KEY = 'person_weather.last';
export const WEATHER_STALE_MINUTES = 180;

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Validates what the phone sent and keeps it. Returns null for anything that is not a reading. */
export function recordPersonWeather(input: unknown, now: number = Date.now()): PersonWeather | null {
  if (!input || typeof input !== 'object') return null;
  const b = input as Record<string, unknown>;
  if (!finite(b.temp) || !finite(b.code) || typeof b.isDay !== 'boolean') return null;
  if (b.temp < -80 || b.temp > 140 || b.code < 0 || b.code > 99) return null;
  const reading: PersonWeather = {
    temp: Math.round(b.temp),
    code: Math.round(b.code),
    isDay: b.isDay,
    ...(finite(b.high) ? { high: Math.round(b.high) } : {}),
    ...(finite(b.low) ? { low: Math.round(b.low) } : {}),
    ...(typeof b.word === 'string' && b.word.trim() && b.word.length <= 40 ? { word: b.word.trim() } : {}),
    at: new Date(now).toISOString(),
  };
  setConfig(KEY, JSON.stringify(reading));
  return reading;
}

export function readPersonWeather(): PersonWeather | null {
  try {
    const raw = getConfig(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersonWeather;
    return finite(parsed?.temp) && finite(parsed?.code) && typeof parsed?.at === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The bell's weather line, or '' when there is no fresh reading. Written so the
 * picture wears the weather rather than being about it: we live where they
 * lives, so a window or a doorway in the frame shows their sky, and what we have
 * on suits it.
 */
export function describePersonWeather(
  userName: string,
  reading: PersonWeather | null = readPersonWeather(),
  now: number = Date.now(),
): string {
  if (!reading) return '';
  const at = Date.parse(reading.at);
  if (!Number.isFinite(at)) return '';
  const mins = Math.max(0, Math.round((now - at) / 60000));
  if (mins > WEATHER_STALE_MINUTES) return '';
  const sky = reading.word ? `${reading.temp}°F and ${reading.word.toLowerCase()}` : `${reading.temp}°F`;
  const range = finite(reading.high) && finite(reading.low) ? `, today's high ${reading.high} and low ${reading.low}` : '';
  const light = reading.isDay ? 'daylight' : 'after dark';
  return `[Weather where ${userName} is — measured by their phone ${mins} minute${mins === 1 ? '' : 's'} ago: ${sky}${range}, ${light}. We live where they live: if a window, a doorway or the outdoors is in the picture, this is its sky, and whatever whoever is in it is wearing suits this weather (coats and scarves in the cold, shirtsleeves in the heat, wet hair in the rain). Let the picture wear the weather; it does not have to be about it.]`;
}
