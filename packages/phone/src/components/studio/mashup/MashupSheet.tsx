// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Mash-up, in the Studio. Roll the library, lock what you like, reroll one
// line or the rest, then send it to the prompt box either as the bare words or written up by the Studio's wand,
// so you can see which paints better.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dices, Lock, LockOpen, RefreshCw, X, Loader2, Wand2, Type, Shirt, UserCheck, Eraser, ArrowLeft, Search, Plus, PawPrint } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { apiFetch } from '../../../aerie';
import type { ThemeConfig } from '../../../lib/theme';
import { rollMashup, rerollSlot, mashupWords, words, groupWords, mashupPeople, optionsFor, chooseOption, countId, ROLL_ORDER, type Mashup } from './roll';
import type { MashupSlot } from './library';
import { OWN_GROUP, lineId, type OwnLines } from './lines';
import { readLocalLines, fetchHouseStore, saveLines, readLocalAnimals, saveAnimals } from './house-lines';
import { DRAWER_KIND_NAMES, type DrawerKind } from '../types';

/** The last roll, locks and switches, kept so opening the sheet again shows the same scene instead of a new one
 * . */
const KEEP = 'aerie-studio-mashup';
interface Kept { m: Mashup; locked: MashupSlot[]; off: MashupSlot[]; every: boolean; newOutfits: boolean; likeness: boolean; people: number }
function readKept(): Partial<Kept> {
  try { return JSON.parse(localStorage.getItem(KEEP) || '{}'); } catch { return {}; }
}
function keep(k: Kept) {
  try { localStorage.setItem(KEEP, JSON.stringify(k)); } catch { /* private mode: still right for this visit */ }
}

/** Put in front of what you send when New outfits is on, so the painter dresses people fresh instead of copying
 *  the clothes in their reference photos; words from the first nights of use. */
export const NEW_OUTFITS = 'Change outfits from the references.';
/** Put in front when Keep likeness is on. */
export const KEEP_LIKENESS = 'Maintain likeness from the character references.';

const SLOT_NAMES: Record<MashupSlot, string> = {
  primary_subject_count: 'Who',
  subject_configuration: 'How they sit in the frame',
  background_people: 'People behind',
  pose_body_arrangement: 'Pose',
  touch_connection: 'Touch',
  face_gaze_expression: 'Faces and eyes',
  action_prompt: 'Doing',
  scene_location: 'Where',
  environment_family: 'Kind of place',
  framing_camera: 'Camera',
  movement_shutter: 'Motion',
  lighting: 'Light',
  time_weather: 'Time and weather',
  mood_energy: 'Mood',
  relationship_beat: 'The moment',
  wardrobe: 'Wearing',
  props: 'Props',
  visual_treatment: 'Film look',
  composition_tricks: 'Composition',
  focus_target: 'Focus on',
};

export function MashupSheet({ colors, subjects, style, onUse, onClose }: {
  colors: ThemeConfig['dark'];
  /** Who you have picked in the Studio. Who follows the people among them every time the sheet opens; with nobody picked, the last Who
   *  stays. The ones marked as not a person (a pet, a familiar) ride along as animals instead. */
  subjects: Array<{ slug: string; label: string; kind?: DrawerKind }>;
  /** The picked Studio style, so a written prompt comes out in it. */
  style?: string;
  onUse: (text: string) => void;
  onClose: () => void;
}) {
  const kept = useMemo(readKept, []);
  const [animalSlugs, setAnimalSlugs] = useState<string[]>(readLocalAnimals);
  // A drawer's own kind wins once the house knows kinds; before then, the paw marks on this sheet stand in for pets.
  const kindOf = (s: { slug: string; kind?: DrawerKind }): DrawerKind => s.kind ?? (animalSlugs.includes(s.slug) ? 'pet' : 'person');
  const kindsKnown = subjects.some((s) => s.kind !== undefined);
  const ofKind = (k: DrawerKind) => subjects.filter((s) => kindOf(s) === k).map((s) => s.label);
  const animals = subjects.filter((s) => kindOf(s) === 'pet');
  const people = subjects.filter((s) => kindOf(s) === 'person').length;
  const startCount = people > 0 ? people : (kept.people ?? (subjects.length ? 1 : 2));
  const [count, setCount] = useState<number>(startCount);
  const [every, setEvery] = useState(kept.every ?? false);
  const [newOutfits, setNewOutfits] = useState(kept.newOutfits ?? true);
  const [likeness, setLikeness] = useState(kept.likeness ?? true);
  const [locked, setLocked] = useState<Set<MashupSlot>>(() => new Set(kept.locked ?? []));
  const [off, setOff] = useState<Set<MashupSlot>>(() => new Set(kept.off ?? []));
  const [m, setM] = useState<Mashup>(() => {
    if (!kept.m || !Object.keys(kept.m).length) return rollMashup({ people: startCount });
    // The last roll stays, with Who brought up to date and only the lines that stop fitting rolled again.
    return kept.m.primary_subject_count === countId(startCount) ? kept.m : chooseOption(kept.m, 'primary_subject_count', countId(startCount), kept.locked ?? []);
  });
  useEffect(() => { keep({ m, locked: [...locked], off: [...off], every, newOutfits, likeness, people: count }); }, [m, locked, off, every, newOutfits, likeness, count]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const animalNames = animals.map((a) => a.label);
  const refsKey = subjects.map((s) => `${s.slug}:${kindOf(s)}`).join('|');
  const text = useMemo(() => mashupWords(m, animalNames, { objects: ofKind('object'), places: ofKind('place'), inspo: ofKind('inspo'), styles: ofKind('style') }), [m, refsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Who comes first; everything under it rolls again for the new count, top to bottom.
  const pickCount = (n: number) => { setCount(n); setM((prev) => rollMashup({ previous: prev, locked, off, people: n, every })); };
  // A full roll brings cleared lines back; the
  // eraser is for the words going out now, and only kept lines carry over.
  const roll = () => { setOff(new Set()); setM((prev) => rollMashup({ previous: prev, locked, off: [], people: count, every })); };
  const rollLine = (slot: MashupSlot) => {
    if (locked.has(slot)) return;
    setOff((o) => { const n = new Set(o); n.delete(slot); return n; });
    setM((prev) => rerollSlot(prev, slot));
  };
  const clearLine = (slot: MashupSlot) => {
    if (locked.has(slot)) return;
    setOff((o) => new Set(o).add(slot));
    setM((prev) => { const n = { ...prev }; delete n[slot]; return n; });
  };
  // Choosing a line instead of rolling it: tap a line's words for every option that fits what's kept; a pick is kept too.
  const [picking, setPicking] = useState<MashupSlot | null>(null);
  const [find, setFind] = useState('');
  // Your own lines: this device's
  // straight away, then the house's, with anything only one side had kept on both.
  const [lines, setLines] = useState<OwnLines>(readLocalLines);
  useEffect(() => {
    let live = true;
    fetchHouseStore().then((store) => {
      if (!live || !store) return;
      // The house's marks win once it has any, so the phone and the laptop agree on who is a person.
      if (store.animals) { setAnimalSlugs(store.animals); void saveAnimals(store.animals); }
      const house = store.lines;
      const local = readLocalLines();
      const merged: OwnLines = { ...house };
      for (const [slot, ids] of Object.entries(local) as Array<[MashupSlot, string[]]>) merged[slot] = [...new Set([...(house[slot] ?? []), ...ids])];
      setLines(merged);
      void saveLines(merged);
    });
    return () => { live = false; };
  }, []);
  const [adding, setAdding] = useState('');
  const addLine = (slot: MashupSlot) => {
    const id = lineId(adding);
    if (!id) return;
    const next: OwnLines = { ...lines, [slot]: [...new Set([...(lines[slot] ?? []), id])] };
    setLines(next);
    void saveLines(next);
    setAdding('');
    choose(slot, id);
  };
  const removeLine = (slot: MashupSlot, id: string) => {
    const next: OwnLines = { ...lines, [slot]: (lines[slot] ?? []).filter((x) => x !== id) };
    setLines(next);
    void saveLines(next);
    if (m[slot] === id) setM((prev) => rerollSlot(prev, slot));
  };
  const choices = useMemo(() => (picking ? optionsFor(picking, m, locked) : []), [picking, m, locked, lines]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownChoices = useMemo(() => {
    const q = find.trim().toLowerCase().replace(/\s+/g, '_');
    return q ? choices.map((g) => ({ group: g.group, ids: g.ids.filter((id) => id.includes(q)) })).filter((g) => g.ids.length) : choices;
  }, [choices, find]);
  const choose = (slot: MashupSlot, id: string) => {
    setOff((o) => { const n = new Set(o); n.delete(slot); return n; });
    setM((prev) => chooseOption(prev, slot, id, locked));
    setLocked((l) => new Set(l).add(slot));
    setPicking(null);
    setFind('');
  };
  // Mark a picked subject as not a person, or back; Who follows the people left.
  const toggleAnimal = (slug: string) => {
    const next = animalSlugs.includes(slug) ? animalSlugs.filter((x) => x !== slug) : [...animalSlugs, slug];
    setAnimalSlugs(next);
    void saveAnimals(next);
    const n = Math.max(1, subjects.filter((s) => (s.kind ?? (next.includes(s.slug) ? 'pet' : 'person')) === 'person').length);
    if (n !== count) pickCount(n);
  };
  const toggleLock = (slot: MashupSlot) => setLocked((l) => { const n = new Set(l); if (n.has(slot)) n.delete(slot); else n.add(slot); return n; });
  const dressed = (t: string) => {
    let out = t;
    if (newOutfits && !out.includes(NEW_OUTFITS)) out = `${NEW_OUTFITS} ${out}`;
    if (likeness && !out.includes(KEEP_LIKENESS)) out = `${KEEP_LIKENESS} ${out}`;
    return out;
  };
  const useWords = () => { onUse(dressed(text)); onClose(); };
  const writeIt = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch('/api/studio/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: `A photograph of: ${text}`, ...(style ? { style } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.enhanced) throw new Error(data.error || `The wand answered ${res.status}`);
      onUse(dressed(data.enhanced));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The wand could not write it.');
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean, onClick: () => void, children: React.ReactNode, title?: string) => (
    <button
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={cn('flex shrink-0 items-center gap-1 rounded-[var(--shape-chip)] border px-2.5 py-1.5 text-xs', on ? 'border-transparent' : cn(colors.panelBorder, colors.textMuted))}
      style={on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
    >
      {children}
    </button>
  );

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      {/* One size, whatever the words are. */}
      <div
        className={cn('mx-4 my-3 flex h-[min(88vh,46rem)] w-[calc(100%-2rem)] max-w-md flex-col rounded-[var(--shape-surface)] border', colors.panelBorder)}
        style={{ background: 'var(--aerie-panel-solid, #151014)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 pt-4 pb-2">
          <Dices size={16} style={{ color: 'var(--aerie-accent)' }} />
          <div className={cn('flex-1 text-sm font-semibold', colors.textMain)}>Mash-up</div>
          <button onClick={onClose} className={cn('rounded-full p-1', colors.textMuted)} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="space-y-2 px-4 pb-2">
          <div className="flex items-center gap-1.5">
            <span className={cn('mr-1 text-[10px] uppercase tracking-wide', colors.textMuted)}>Who</span>
            {[1, 2, 3, 4, 5, 6].map((n) => chip(count === n, () => pickCount(n), <span key={n}>{n === 6 ? '6+' : n}</span>, `${n === 6 ? '6 or more' : n} ${n === 1 ? 'person' : 'people'}`))}
          </div>
          {subjects.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cn('mr-1 text-[10px] uppercase tracking-wide', colors.textMuted)}>Picked</span>
              {kindsKnown
                // The house knows each drawer's kind: show it; it is changed in the drawer itself, under References.
                ? subjects.map((s) => (
                    <span key={s.slug} className={cn('flex items-center gap-1 rounded-[var(--shape-chip)] border px-2.5 py-1.5 text-xs', colors.panelBorder, colors.textMuted)}>
                      {kindOf(s) === 'pet' && <PawPrint size={12} />}{s.label}{kindOf(s) !== 'person' && <span className="opacity-70">· {DRAWER_KIND_NAMES[kindOf(s)].toLowerCase()}</span>}
                    </span>
                  ))
                : subjects.map((s) => chip(animalSlugs.includes(s.slug), () => toggleAnimal(s.slug),
                    <span key={s.slug} className="flex items-center gap-1">{animalSlugs.includes(s.slug) && <PawPrint size={12} />}{s.label}</span>,
                    animalSlugs.includes(s.slug) ? `${s.label} is in the picture as an animal; tap if they're a person` : `Tap if ${s.label} isn't a person`))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {chip(every, () => setEvery((v) => !v), <>Every line</>, 'Fill every line instead of leaving some out by the odds')}
            {chip(likeness, () => setLikeness((v) => !v), <><UserCheck size={13} /> Keep likeness</>, 'Tell the painter to keep faces true to the character references')}
            {chip(newOutfits, () => setNewOutfits((v) => !v), <><Shirt size={13} /> New outfits</>, 'Tell the painter to change the clothes from the reference photos')}
          </div>
          <button
            onClick={roll}
            className="flex w-full items-center justify-center gap-1.5 rounded-[var(--shape-control)] py-2 text-sm font-semibold"
            style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
          >
            <Dices size={15} /> Roll{locked.size ? ' the rest' : ''}
          </button>
        </div>
        {!picking && <div className={cn('px-4 pb-2 text-[11px]', colors.textMuted)}>Tap a line's words to pick it yourself from everything that fits.</div>}

        {picking ? (
          <div className="flex min-h-0 flex-1 flex-col px-4 pb-2">
            <div className="flex items-center gap-2 pb-2">
              <button onClick={() => { setPicking(null); setFind(''); }} className={cn('rounded-full p-1.5', colors.textMuted)} aria-label="Back to the lines"><ArrowLeft size={16} /></button>
              <div className="min-w-0 flex-1">
                <div className={cn('text-sm', colors.textMain)}>{SLOT_NAMES[picking]}</div>
                <div className={cn('text-[11px]', colors.textMuted)}>
                  {choices.reduce((n, g) => n + g.ids.length, 0)} that fit {[...locked].filter((k) => k !== picking && m[k]).length ? 'what you kept' : 'anything'}
                </div>
              </div>
            </div>
            <div className={cn('mb-2 flex items-center gap-2 rounded-[var(--shape-control)] border px-2.5', colors.panelBorder)}>
              <Search size={14} className={colors.textMuted} />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find one" className={cn('min-h-[36px] flex-1 bg-transparent text-sm outline-none', colors.textMain)} />
            </div>
            <form className={cn('mb-2 flex items-center gap-2 rounded-[var(--shape-control)] border px-2.5', colors.panelBorder)}
              onSubmit={(e) => { e.preventDefault(); addLine(picking); }}>
              <Plus size={14} className={colors.textMuted} />
              <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add your own line" maxLength={80}
                className={cn('min-h-[36px] flex-1 bg-transparent text-sm outline-none', colors.textMain)} />
              {adding.trim() && <button type="submit" className="rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}>Add</button>}
            </form>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto scrollbar-hide">
              {shownChoices.map((g) => (
                <div key={g.group}>
                  <div className={cn('pb-1 text-[10px] uppercase tracking-wide', colors.textMuted)}>{g.group === OWN_GROUP ? 'yours' : words(g.group)}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {g.ids.map((id) => g.group === OWN_GROUP ? (
                      <span key={id} className="inline-flex items-center gap-0.5">
                        {chip(m[picking] === id, () => choose(picking, id), groupWords(id, mashupPeople(m)))}
                        <button onClick={() => removeLine(picking, id)} className={cn('rounded-full p-1', colors.textMuted)} aria-label={`Remove ${words(id)}`}><X size={12} /></button>
                      </span>
                    ) : chip(m[picking] === id, () => choose(picking, id), groupWords(id, mashupPeople(m))))}
                  </div>
                </div>
              ))}
              {!shownChoices.length && <div className={cn('text-sm', colors.textMuted)}>Nothing here fits what you kept.</div>}
            </div>
          </div>
        ) : (
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 pb-2 scrollbar-hide">
          {ROLL_ORDER.filter((s) => s !== 'environment_family' && s !== 'primary_subject_count').map((slot) => {
            const id = m[slot];
            const isLocked = locked.has(slot);
            const isOff = off.has(slot);
            return (
              <div key={slot} className={cn('flex min-h-[3.25rem] items-center gap-1 rounded-[var(--shape-control)] border px-2.5 py-1.5', colors.panelBorder)}
                style={isLocked ? { borderColor: 'var(--aerie-accent)' } : undefined}>
                <button className="min-w-0 flex-1 text-left" onClick={() => setPicking(slot)} aria-label={`Choose ${SLOT_NAMES[slot]}`}>
                  <div className={cn('text-[10px] uppercase tracking-wide', colors.textMuted)}>{SLOT_NAMES[slot]}{isLocked ? ' · kept' : ''}</div>
                  <div className={cn('break-words text-sm leading-snug', id ? colors.textMain : colors.textMuted)}>{id ? groupWords(id, mashupPeople(m)) : isOff ? 'cleared' : 'left out this roll'}</div>
                </button>
                <button
                  onClick={() => clearLine(slot)}
                  disabled={isLocked || !id}
                  className={cn('rounded-full p-1.5 disabled:opacity-25', colors.textMuted)}
                  aria-label={`Clear ${SLOT_NAMES[slot]}`}
                ><Eraser size={14} /></button>
                <button
                  onClick={() => rollLine(slot)}
                  disabled={isLocked}
                  className={cn('rounded-full p-1.5 disabled:opacity-25', colors.textMuted)}
                  aria-label={`Roll ${SLOT_NAMES[slot]} again`}
                ><RefreshCw size={14} /></button>
                <button
                  onClick={() => toggleLock(slot)}
                  className={cn('rounded-full p-1.5', isLocked ? '' : colors.textMuted)}
                  style={isLocked ? { color: 'var(--aerie-accent)' } : undefined}
                  aria-label={isLocked ? `Unlock ${SLOT_NAMES[slot]}` : `Keep ${SLOT_NAMES[slot]}`}
                  aria-pressed={isLocked}
                >{isLocked ? <Lock size={14} /> : <LockOpen size={14} />}</button>
              </div>
            );
          })}
        </div>
        )}

        {error && <div className="px-4 pb-1 text-xs" style={{ color: '#ff6b6b' }}>{error}</div>}
        <div className="flex gap-2 px-4 pb-4 pt-2">
          <button
            onClick={useWords}
            className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-[var(--shape-control)] border py-2 text-sm', colors.panelBorder, colors.textMain)}
            title="Send the words to the prompt box as they are"
          >
            <Type size={14} /> Use the words
          </button>
          <button
            onClick={writeIt}
            disabled={busy}
            className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-[var(--shape-control)] border py-2 text-sm disabled:opacity-50', colors.panelBorder, colors.textMain)}
            title="Have the Studio's wand write the words up as a prompt first"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />} Write it up
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
