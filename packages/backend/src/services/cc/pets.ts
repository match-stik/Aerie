// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Pets: who they are, what happened to them (vet visits, grooming), their
// medications, and what's coming due. The answers that go back to a companion
// are plain sentences.

import { today, uuid, resolvePetId, calculateNextDue } from './helpers.js';
import { change, insertRow, many, one, rowById } from './rows.js';

const DAY_MS = 86_400_000;
const MED_WITH_PET = 'SELECT m.*, p.name AS pet_name FROM pet_medications m JOIN pets p ON p.id = m.pet_id';

export function addPet(params: {
  name: string;
  species?: string;
  breed?: string;
  birthday?: string;
  weight?: string;
  notes?: string;
}): any {
  const id = uuid();
  insertRow('pets', {
    id,
    name: params.name,
    species: params.species || null,
    breed: params.breed || null,
    birthday: params.birthday || null,
    weight: params.weight || null,
    notes: params.notes || null,
  });
  return rowById('pets', id);
}

export function listPets(): any[] {
  return many('SELECT * FROM pets ORDER BY name');
}

export function logPetEvent(params: {
  pet_id?: string;
  pet_name?: string;
  event_type: string;
  title: string;
  notes?: string;
  date?: string;
  next_due?: string;
}): string {
  const petId = resolvePetId(params.pet_id, params.pet_name);
  if (!petId) return 'Pet not found';
  insertRow('pet_events', {
    id: uuid(),
    pet_id: petId,
    event_type: params.event_type,
    title: params.title,
    notes: params.notes || null,
    date: params.date || today(),
    next_due: params.next_due || null,
  });
  return `Logged ${params.event_type}: ${params.title}`;
}

export function addPetMedication(params: {
  pet_id?: string;
  pet_name?: string;
  name: string;
  dosage?: string;
  frequency?: string;
  next_due?: string;
  notes?: string;
}): string {
  const petId = resolvePetId(params.pet_id, params.pet_name);
  if (!petId) return 'Pet not found';
  insertRow('pet_medications', {
    id: uuid(),
    pet_id: petId,
    name: params.name,
    dosage: params.dosage || null,
    frequency: params.frequency || 'daily',
    next_due: params.next_due || null,
    notes: params.notes || null,
  });
  return `Added medication: ${params.name}`;
}

/** The medication meant, by its id or by its name on a pet; a sentence when there's none. */
function findMedication(params: { med_id?: string; med_name?: string; pet_id?: string; pet_name?: string }): any | string {
  if (params.med_id) return one(`${MED_WITH_PET} WHERE m.id = ?`, params.med_id) ?? 'Medication not found';
  if (!params.med_name) return 'Medication not found';
  const petId = resolvePetId(params.pet_id, params.pet_name);
  if (!petId) return 'Pet not found';
  return one(`${MED_WITH_PET} WHERE m.pet_id = ? AND LOWER(m.name) = LOWER(?)`, petId, params.med_name) ?? 'Medication not found';
}

/** A dose given: its next date moves on (unless it's as needed), and the dose goes in the pet's history. */
export function markMedGiven(params: {
  med_id?: string;
  med_name?: string;
  pet_id?: string;
  pet_name?: string;
}): string {
  const med = findMedication(params);
  if (typeof med === 'string') return med;
  const day = today();
  const nextDue = calculateNextDue(day, med.frequency);
  if (nextDue) change('UPDATE pet_medications SET next_due = ? WHERE id = ?', nextDue, med.id);
  insertRow('pet_events', {
    id: uuid(),
    pet_id: med.pet_id,
    event_type: 'medication',
    title: `${med.name} given`,
    notes: med.dosage ? `Dosage: ${med.dosage}` : null,
    date: day,
  });
  return `${med.name} given to ${med.pet_name}${nextDue ? `. Next due: ${nextDue}` : ''}`;
}

/** Medications and pet events due within `days`, overdue ones included, soonest first. */
export function upcomingPetCare(days = 7): any[] {
  const until = new Date(Date.now() + days * DAY_MS).toISOString().split('T')[0];
  const day = today();
  const when = (due: string) => ({ due, overdue: due < day, isToday: due === day });
  const meds = many(`${MED_WITH_PET} WHERE m.active = 1 AND m.next_due IS NOT NULL AND m.next_due <= ? ORDER BY m.next_due`, until)
    .map((m) => ({ type: 'medication', pet: m.pet_name, name: m.name, frequency: m.frequency, ...when(m.next_due) }));
  const events = many(
    'SELECT e.*, p.name AS pet_name FROM pet_events e JOIN pets p ON p.id = e.pet_id WHERE e.next_due IS NOT NULL AND e.next_due <= ? ORDER BY e.next_due',
    until,
  ).map((e) => ({ type: 'event', pet: e.pet_name, name: e.title, event_type: e.event_type, ...when(e.next_due) }));
  return [...meds, ...events].sort((a, b) => a.due.localeCompare(b.due));
}
