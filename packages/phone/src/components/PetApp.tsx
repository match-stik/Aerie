// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Brush, Gamepad2, Heart, Moon, PawPrint, RotateCcw, Sparkles, X, Utensils, Flame, RefreshCw, MessageCircle, Download, Copy, Wand2, ImagePlus, Lightbulb, Bell } from 'lucide-react';
import { AppShell } from './AppShell';
import type { ThemeConfig } from '../lib/theme';
import { cn, haptic } from '../lib/utils';
import { apiFetch } from '../aerie';
import { useBackHandler } from '../lib/use-back-handler';
import { askConfirm } from '../lib/ask-confirm';

interface PetAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

type PetAction = 'feed' | 'play' | 'nap' | 'pet';

interface PetState {
  name: string;
  hunger: number;
  joy: number;
  energy: number;
  bond: number;
  /** Derived server-side and sent with the row; see getMood below. */
  mood?: Mood;
  visits: number;
  createdAt: number;
  updatedAt: number;
}

interface PetEvent {
  id: number;
  actor: string;
  action: string;
  created_at: string;
}

const PET_ACCENT = '#ff7900';

// Who acted on the pet: a companion, or their person. Companion emblems come from
// the companion records themselves rather than a list baked in here, so a house
// with different companions gets its own faces on the ledger.
const OWNER_SIGIL = '🧡';
// The four needs and their buttons. These names are placeholders: call them whatever suits your familiar, here and
// in the ledger verbs below. The backend only ever sees feed, play, nap and pet.
const ACTION_LABELS: Record<PetAction, string> = { feed: 'Feed', play: 'Play', nap: 'Nap', pet: 'Pet' };
const EVENT_VERBS: Record<string, string> = { feed: 'fed it', play: 'played with it', nap: 'tucked it in', pet: 'petted it' };

// The egg a new house starts with (backend services/db/familiar-egg.ts). Tends warm it; it hatches on about the third
// day, and the ideas dropped in while it waits become the picture prompt for what hatches.
type EggAction = 'warm' | 'turn' | 'talk';
interface EggIdea { who: string; text: string; at: string }
interface FamiliarEgg {
  stage: 'egg' | 'hatched';
  warmth: number;
  ideas: EggIdea[];
  tends: Array<{ who: string; action: EggAction; at: string }>;
  hatchedAt: string | null;
  prompt: string | null;
  picture: string | null;
}
const EGG_VERBS: Record<EggAction, string> = { warm: 'kept it warm', turn: 'turned it', talk: 'talked to it' };

async function eggApi(path: string, init?: { method?: string; body?: Record<string, unknown> }): Promise<{ egg?: FamiliarEgg; error?: string } | null> {
  try {
    const res = await apiFetch(`/api/pet${path}`, {
      method: init?.method ?? (init?.body ? 'POST' : 'GET'),
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    // An older house answers the app's page for a route it does not have; that is not an egg.
    if (!(res.headers.get('content-type') || '').includes('json')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** The bell that sends the companions to tend it. Off unless someone turns it on. */
const TEND_BELL = 'familiar_tending';
const TEND_PROMPT = [
  'Time to look in on the Familiar.',
  'Read it first: GET /api/internal/pet, or GET /api/internal/pet/egg while it is still an egg.',
  'If it is an egg, tend it with POST /api/internal/pet/egg/tend {"companion": "<your slug>", "action": "warm" | "turn" | "talk"}, and if you have an idea for what should hatch, add it with POST /api/internal/pet/egg/idea {"companion": "<your slug>", "text": "..."}.',
  'If it has hatched, do whatever it needs most with POST /api/internal/pet/action {"companion": "<your slug>", "action": "feed" | "play" | "nap" | "pet"}.',
  'Use the internal door your operating notes name. Then say a line to your person about how it is doing.',
].join(' ');

function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
const ACTION_HOLD_MS: Record<PetAction, number> = {
  feed: 2200,
  play: 2400,
  nap: 3200,
  pet: 3000,
};

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

function freshPet(): PetState {
  const now = Date.now();
  return {
    name: 'Pet',
    hunger: 76,
    joy: 82,
    energy: 68,
    bond: 12,
    visits: 1,
    createdAt: now,
    updatedAt: now,
  };
}

// It lives on the house server, so every companion can reach it.
interface ServerPet {
  name: string;
  hunger: number;
  joy: number;
  energy: number;
  bond: number;
  visits: number;
  created_at: string;
  updated_at: string;
}

function petFromServer(p: ServerPet): PetState {
  return {
    name: p.name,
    hunger: p.hunger,
    joy: p.joy,
    energy: p.energy,
    bond: p.bond,
    visits: p.visits,
    createdAt: new Date(p.created_at).getTime(),
    updatedAt: new Date(p.updated_at).getTime(),
  };
}

async function petApi(path: string, body?: Record<string, unknown>): Promise<{ pet?: ServerPet; events?: PetEvent[] } | null> {
  try {
    const res = await fetch(`/api/pet${path}`, {
      method: path === '' ? 'GET' : 'POST',
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function Creature({ mood, action, zooming, picture }: { mood: Mood; action: PetAction | null; zooming: boolean; picture?: string | null }) {
  // Drawn rather than shipped. Whoever runs this should give their familiar a
  // face of its own — swap this component for artwork and it will behave the
  // same. Until then it is a placeholder that at least reacts.
  const eyes = action === 'nap' || mood === 'sleepy'
    ? 'closed'
    : mood === 'lowPower'
      ? 'dim'
      : mood === 'lonely'
        ? 'down'
        : 'open';

  const motionState = action === 'play' || (mood === 'radiant' && zooming)
    ? { rotate: [0, -6, 6, -4, 0], scale: [1, 1.05, .97, 1.04, 1] }
    : action === 'pet'
      ? { scale: [1, 1.07, .98, 1.04, 1] }
      : action === 'feed'
        ? { y: [0, -5, 0, -2, 0] }
        : { y: [0, -3, 0] };

  if (picture) {
    return (
      <motion.div className="h-full w-full flex items-center justify-center select-none" initial={false} animate={motionState}
        transition={{ duration: action ? .62 : 2.8, repeat: action ? 0 : Infinity, ease: 'easeInOut' }} role="img" aria-label={`${mood} familiar`}>
        <img src={picture} alt="" className="h-full w-full rounded-[var(--shape-surface)] object-cover" style={{ filter: mood === 'lowPower' || mood === 'sleepy' ? 'saturate(.7) brightness(.9)' : undefined }} />
      </motion.div>
    );
  }

  return (
    <motion.div
      className="h-full w-full flex items-center justify-center select-none"
      initial={false}
      animate={motionState}
      transition={{ duration: action ? .62 : 2.8, repeat: action ? 0 : Infinity, ease: 'easeInOut' }}
      role="img"
      aria-label={`${mood} familiar`}
    >
      <svg viewBox="0 0 120 120" className="h-full w-full" style={{ filter: 'drop-shadow(0 14px 18px rgba(0,0,0,.35))' }}>
        <g fill="none" stroke={PET_ACCENT} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          {/* ears */}
          <path d="M38 34 L34 16 L52 26" />
          <path d="M82 34 L86 16 L68 26" />
          {/* head */}
          <rect x="30" y="30" width="60" height="52" rx="18" />
          {/* body */}
          <path d="M40 82 q20 18 40 0" />
          {/* eyes */}
          {eyes === 'closed' && <><path d="M45 56 q6 5 12 0" /><path d="M63 56 q6 5 12 0" /></>}
          {eyes === 'open' && <><circle cx="51" cy="55" r="5" /><circle cx="69" cy="55" r="5" /></>}
          {eyes === 'dim' && <><circle cx="51" cy="55" r="5" opacity=".35" /><circle cx="69" cy="55" r="5" opacity=".35" /></>}
          {eyes === 'down' && <><path d="M45 58 q6 -5 12 0" /><path d="M63 58 q6 -5 12 0" /></>}
          {/* nose + whiskers */}
          <path d="M57 67 q3 4 6 0" />
          <path d="M30 62 L18 60 M30 68 L18 70 M90 62 L102 60 M90 68 L102 70" opacity=".5" />
        </g>
      </svg>
    </motion.div>
  );
}
type Mood = 'radiant' | 'happy' | 'sleepy' | 'lowPower' | 'lonely';

// The mood ladder lives in the backend (services/db/pet.ts, petMood) and rides
// in on every pet payload, so the rule has exactly one definition. The only
// thing done here is reading it. 'happy' covers a backend older than this
// bundle — a plain default, deliberately not a second copy of the thresholds.
function getMood(pet: PetState): Mood {
  return pet.mood ?? 'happy';
}

const MOOD_PHRASES: Record<Mood, string[]> = {
  radiant: [
    'glowing like a tiny sun',
    'buzzing with happy energy',
    'doing a very small victory dance',
    'achieving maximum floof density',
    'emitting suspicious levels of contentment',
  ],
  happy: [
    'feeling pretty good about things',
    'plotting a little mischief',
    'considering knocking something off a table',
    'ready for zoomies',
    'watching everyone with great interest',
  ],
  sleepy: [
    'performing a very important slow blink',
    'curling up for a nap',
    'dreaming small dreams',
    'loafing',
    'saving its energy for later',
  ],
  lowPower: [
    'making tragic little hungry noises',
    'running on empty',
    'staring meaningfully at the food bowl',
    'looking very hungry',
    'hoping someone remembers dinner',
  ],
  lonely: [
    'saving all its mischief for you',
    'staring at the door with big eyes',
    'rehearsing its welcome zoomies',
    'missing everyone',
    'waiting for someone to come and play',
  ],
};

// Pick a consistent phrase for this session (changes on page load, not every render)
const moodPhraseIndex = Math.floor(Math.random() * 5);
const MOOD_COPY: Record<Mood, string> = Object.fromEntries(
  Object.entries(MOOD_PHRASES).map(([mood, phrases]) => [mood, phrases[moodPhraseIndex % phrases.length]])
) as Record<Mood, string>;


export function PetApp({ onClose, themeConfig, themeMode }: PetAppProps) {
  const colors = themeConfig[themeMode];
  const [pet, setPet] = useState<PetState>(freshPet);
  const [events, setEvents] = useState<PetEvent[]>([]);
  // slug -> emblem, straight from the companion records.
  const [sigils, setSigils] = useState<Record<string, string>>({});
  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch('/api/companions');
        const data = res.ok ? await res.json().catch(() => null) : null;
        const map: Record<string, string> = {};
        for (const c of (data?.companions ?? [])) {
          if (c?.slug && c?.emoji) map[String(c.slug)] = String(c.emoji);
        }
        setSigils(map);
      } catch { /* the ledger falls back to a paw print */ }
    })();
  }, []);
  // The egg, and what hatched from it.
  const [egg, setEgg] = useState<FamiliarEgg | null>(null);
  const [idea, setIdea] = useState('');
  const [eggNote, setEggNote] = useState<string | null>(null);
  const [painting, setPainting] = useState(false);
  useEffect(() => { eggApi('/egg').then((data) => data?.egg && setEgg(data.egg)); }, []);
  async function tend(a: EggAction) {
    haptic(40);
    const data = await eggApi('/egg/tend', { body: { action: a } });
    if (data?.egg) setEgg(data.egg);
    if (data?.error) setEggNote(data.error);
    else if (data?.egg?.stage === 'hatched') setEggNote(null);
    else if (data && (data as { gave?: number }).gave === 0) setEggNote('It is as warm as it can get today. Come back tomorrow.');
    else setEggNote(null);
  }
  async function addIdea() {
    const text = idea.trim();
    if (!text) return;
    const data = await eggApi('/egg/idea', { body: { text } });
    if (data?.egg) { setEgg(data.egg); setIdea(''); }
    if (data?.error) setEggNote(data.error);
  }
  async function dropIdea(index: number) {
    const data = await eggApi(`/egg/idea/${index}`, { method: 'DELETE' });
    if (data?.egg) setEgg(data.egg);
  }
  async function setPicture(url: string | null) {
    const data = await eggApi('/picture', { body: { url } });
    if (data?.egg) setEgg(data.egg);
  }
  // Paint it in the Studio from the hatch prompt, if the house has a painter set up.
  async function paintIt() {
    if (!egg?.prompt) return;
    setPainting(true);
    setEggNote(null);
    try {
      const res = await apiFetch('/api/studio/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: egg.prompt, size: 'portrait' }) });
      const start = await res.json().catch(() => null) as { jobId?: string; error?: string } | null;
      if (!start?.jobId) throw new Error(start?.error || 'The Studio could not start a picture. Is a painter set up?');
      for (let i = 0; i < 90; i++) {
        await new Promise((r) => setTimeout(r, 4000));
        const job = await (await apiFetch(`/api/studio/jobs/${start.jobId}`)).json().catch(() => null) as { status?: string; url?: string; error?: string } | null;
        if (job?.status === 'completed' && job.url) { await setPicture(job.url); return; }
        if (job?.status === 'failed' || job?.status === 'error') throw new Error(job.error || 'The painter could not make it.');
      }
      throw new Error('The picture is taking a long time. It will be in the Studio gallery when it lands.');
    } catch (error) {
      setEggNote(error instanceof Error ? error.message : String(error));
    } finally {
      setPainting(false);
    }
  }
  async function uploadPicture(file: File) {
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await apiFetch('/api/files', { method: 'POST', body: form });
      const data = await res.json().catch(() => null) as { url?: string; fileId?: string } | null;
      const url = data?.url || (data?.fileId ? `/api/files/${data.fileId}` : '');
      if (url) await setPicture(url);
    } catch { setEggNote('That picture would not upload.'); }
  }
  async function copyPrompt() {
    if (!egg?.prompt) return;
    try { await navigator.clipboard.writeText(egg.prompt); setEggNote('Copied.'); } catch { setEggNote('Could not copy; the download has it too.'); }
  }
  // The tending bell: a bell of the house's own, made and removed here.
  const [bell, setBell] = useState<{ on: boolean; time: string } | null>(null);
  useEffect(() => {
    apiFetch('/api/orchestrator/status').then((r) => r.ok ? r.json() : null).then((data) => {
      const task = (data?.tasks as Array<{ wakeType: string; cronExpr: string }> | undefined)?.find((t) => t.wakeType === TEND_BELL);
      const [m, h] = (task?.cronExpr || '0 14').split(' ');
      setBell({ on: Boolean(task), time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` });
    }).catch(() => setBell({ on: false, time: '14:00' }));
  }, []);
  async function setTendBell(on: boolean, time: string) {
    const [h, m] = time.split(':').map((x) => Number(x) || 0);
    if (bell?.on) await apiFetch(`/api/orchestrator/tasks/${TEND_BELL}`, { method: 'DELETE' }).catch(() => null);
    if (on) {
      await apiFetch('/api/orchestrator/tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wakeType: TEND_BELL, cronExpr: `${m} ${h} * * *`, label: 'Tend the familiar', prompt: TEND_PROMPT }),
      }).catch(() => null);
    }
    setBell({ on, time });
  }
  // A known companion gets its own emblem; the only other actor is their person.
  const actorSigil = (actor: string): string => sigils[actor] || OWNER_SIGIL;
  const [action, setAction] = useState<PetAction | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(pet.name);
  const mood = useMemo(() => getMood(pet), [pet]);
  // Radiant cats zoom, then loaf — victory laps first, breathing after.
  const [zooming, setZooming] = useState(true);
  useBackHandler(editing, () => setEditing(false));
  useEffect(() => {
    if (mood !== 'radiant') return;
    setZooming(true);
    const timer = window.setTimeout(() => setZooming(false), 4500);
    return () => window.clearTimeout(timer);
  }, [mood]);

  useEffect(() => {
    petApi('/visit').then((data) => {
      if (data?.pet) {
        setPet(petFromServer(data.pet));
        setDraftName(data.pet.name);
      }
      if (data?.events) setEvents(data.events);
    });
  }, []);

  function interact(nextAction: PetAction) {
    if (action) return;
    haptic(nextAction === 'pet' ? 35 : 65);
    setAction(nextAction);
    setPet((current) => ({
      ...current,
      hunger: clamp(current.hunger + (nextAction === 'feed' ? 24 : nextAction === 'play' ? -5 : 0)),
      joy: clamp(current.joy + (nextAction === 'play' ? 22 : nextAction === 'pet' ? 12 : 2)),
      energy: clamp(current.energy + (nextAction === 'nap' ? 28 : nextAction === 'play' ? -11 : 0)),
      bond: clamp(current.bond + (nextAction === 'pet' ? 3 : 1)),
      updatedAt: Date.now(),
    }));
    petApi('/action', { action: nextAction }).then((data) => {
      if (data?.pet) setPet(petFromServer(data.pet));
      petApi('').then((fresh) => fresh?.events && setEvents(fresh.events));
    });
    window.setTimeout(() => setAction(null), ACTION_HOLD_MS[nextAction]);
  }

  function saveName() {
    const name = draftName.trim().slice(0, 18);
    if (name) {
      setPet((current) => ({ ...current, name }));
      petApi('/name', { name }).then((data) => data?.pet && setPet(petFromServer(data.pet)));
    }
    setEditing(false);
  }

  async function resetPet() {
    if (!(await askConfirm('Start over with a new egg?', { yes: 'Start over' }))) return;
    petApi('/reset').then((data) => {
      if (data?.pet) {
        setPet(petFromServer(data.pet));
        setDraftName(data.pet.name);
      }
      setEvents([]);
      eggApi('/egg').then((fresh) => fresh?.egg && setEgg(fresh.egg));
    });
    setEditing(false);
  }

  const actions = [
    { id: 'feed' as const, label: ACTION_LABELS.feed, Icon: Utensils },
    { id: 'play' as const, label: ACTION_LABELS.play, Icon: Gamepad2 },
    { id: 'nap' as const, label: ACTION_LABELS.nap, Icon: Moon },
    { id: 'pet' as const, label: ACTION_LABELS.pet, Icon: Heart },
  ];

  return (
    <AppShell
      title="Familiar"
      icon={PawPrint}
      onClose={onClose}
      themeConfig={themeConfig}
      themeMode={themeMode}
      headerRight={(
        <button onClick={() => setEditing(true)} className={cn('rounded-full p-2 transition-colors hover:bg-black/10 dark:hover:bg-white/10', colors.textMuted)} title="Customize familiar">
          <Brush size={17} />
        </button>
      )}
    >
      {egg?.stage === 'egg' ? (
        <EggRoom egg={egg} colors={colors} actorSigil={actorSigil} idea={idea} setIdea={setIdea} onTend={tend} onIdea={addIdea} onDropIdea={dropIdea} note={eggNote} />
      ) : (
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col gap-3 pb-4">
        {egg?.stage === 'hatched' && !egg.picture && egg.prompt && (
          <section className={cn('rounded-2xl border p-4 backdrop-blur-md', colors.panelBg, colors.panelBorder, colors.textMain)}>
            <div className="text-sm font-semibold">It hatched!</div>
            <p className={cn('mt-1 text-xs leading-relaxed', colors.textMuted)}>Its picture prompt is ready, written from everyone's ideas. Paint it here, or take the prompt to any image generator and bring a picture back.</p>
            <p className={cn('mt-2 rounded-xl border p-2.5 text-xs leading-relaxed', colors.panelBorder)}>{egg.prompt}</p>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-semibold">
              <button onClick={paintIt} disabled={painting} className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 disabled:opacity-60" style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}><Wand2 size={14} /> {painting ? 'Painting...' : 'Paint it'}</button>
              <a href="/api/pet/egg/prompt.txt" download className={cn('flex items-center justify-center gap-1.5 rounded-xl border py-2.5', colors.panelBorder)}><Download size={14} /> Prompt file</a>
              <button onClick={copyPrompt} className={cn('flex items-center justify-center gap-1.5 rounded-xl border py-2.5', colors.panelBorder)}><Copy size={14} /> Copy prompt</button>
              <label className={cn('flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-2.5', colors.panelBorder)}><ImagePlus size={14} /> My own picture
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPicture(f); e.target.value = ''; }} /></label>
            </div>
            {eggNote && <p className={cn('mt-2 text-xs', colors.textMuted)}>{eggNote}</p>}
          </section>
        )}
        <section className={cn('relative overflow-hidden rounded-xl border backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
          <div
            className="absolute inset-0 opacity-70"
            style={{
              backgroundColor: '#17191c',
              backgroundImage: `linear-gradient(${PET_ACCENT}0d 1px, transparent 1px), linear-gradient(90deg, ${PET_ACCENT}0d 1px, transparent 1px), radial-gradient(circle at 50% 38%, ${PET_ACCENT}2b, transparent 48%)`,
              backgroundSize: '12px 12px, 12px 12px, 100% 100%',
            }}
          />
          <AnimatePresence>
            {(mood === 'radiant' || action === 'pet') && [...Array(6)].map((_, index) => (
              <motion.div
                key={`${action}-${index}`}
                className="absolute"
                style={{ left: `${15 + index * 14}%`, top: `${12 + (index % 3) * 18}%`, color: PET_ACCENT }}
                initial={{ opacity: 0, scale: 0, y: 10 }}
                animate={{ opacity: [0, 1, 0], scale: [0, 1, .4], y: -24 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.8, delay: index * .16, repeat: mood === 'radiant' && !action ? Infinity : 0 }}
              >
                <Sparkles size={14} />
              </motion.div>
            ))}
          </AnimatePresence>

          <div className="relative flex h-[290px] items-center justify-center px-5 pt-3">
            <button onClick={() => interact('pet')} className="h-[250px] w-[250px] touch-manipulation" aria-label={`Boop ${pet.name}`}>
              <Creature mood={mood} action={action} zooming={zooming} picture={egg?.picture} />
            </button>
          </div>
          <div className="relative border-t border-black/5 px-5 py-4 text-center dark:border-white/5">
            <div className="flex items-center justify-center gap-2">
              <h2 className={cn('text-2xl font-semibold tracking-tight', colors.textMain)}>{pet.name}</h2>
              <span className="rounded-[var(--shape-control)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: PET_ACCENT, backgroundColor: `${PET_ACCENT}18` }}>
                bond {pet.bond}
              </span>
            </div>
            <p className={cn('mt-1 text-xs', colors.textMuted)}>{pet.name} is {MOOD_COPY[mood]}.</p>
          </div>
        </section>

        {/* Stacked bars and buttons in the theme's own accent. */}
        <section className={cn('grid gap-3 rounded-2xl border p-4 backdrop-blur-md', colors.panelBg, colors.panelBorder, colors.textMain)}>
          <FlintBar label="Food" value={pet.hunger} color={colors.accent} />
          <FlintBar label="Joy" value={pet.joy} color={colors.accent} />
          <FlintBar label="Energy" value={pet.energy} color={colors.accent} />
        </section>

        <div className="grid grid-cols-4 gap-2">
          {actions.map(({ id, label, Icon }) => (
            <motion.button
              key={id}
              whileTap={{ scale: .94 }}
              onClick={() => interact(id)}
              disabled={Boolean(action)}
              className={cn('flex flex-col items-center gap-1.5 rounded-2xl border px-1 py-3 text-center text-xs font-semibold leading-tight backdrop-blur-md disabled:opacity-50', colors.panelBg, colors.panelBorder, colors.textMain)}
            >
              <Icon size={19} style={{ color: colors.accentInk }} />
              {label}
            </motion.button>
          ))}
        </div>

        {events.length > 0 && (
          <section className={cn('rounded-2xl border px-4 py-3 backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
            <div className={cn('mb-1.5 text-[10px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>Visit ledger</div>
            <div className="flex flex-col gap-1">
              {events.slice(0, 4).map((event) => (
                <div key={event.id} className={cn('flex items-center justify-between text-xs', colors.textMain)}>
                  <span>{actorSigil(event.actor)} {EVENT_VERBS[event.action] || event.action}</span>
                  <span className={cn('text-[10px]', colors.textMuted)}>{timeAgo(event.created_at)}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className={cn('flex items-center justify-center gap-5 py-1 text-[10px] uppercase tracking-[0.12em]', colors.textMuted)}>
          <span>{pet.visits} visits</span><span>•</span><span>{Math.max(1, Math.floor((Date.now() - pet.createdAt) / 86_400_000) + 1)} days together</span>
        </div>
      </div>
      )}

      <AnimatePresence>
        {editing && (
          <motion.div className="absolute inset-0 z-50 flex items-end bg-black/45" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setEditing(false)}>
            <motion.div
              className={cn('w-full rounded-t-[calc(32px*var(--shape-scale,1))] border-t p-5 pb-[calc(var(--sab)+1.25rem)] shadow-2xl', colors.pageBg, colors.panelBorder, colors.textMain)}
              initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mb-5 flex items-center justify-between">
                <div><div className="text-lg font-semibold">Make it yours</div><div className={cn('text-xs', colors.textMuted)}>It lives on the house server, so everyone can visit.</div></div>
                <button onClick={() => setEditing(false)} className={cn('rounded-full p-2', colors.textMuted)}><X size={19} /></button>
              </div>

              <label className={cn('mb-2 block text-[10px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>Name</label>
              <div className="mb-5 flex gap-2">
                <input value={draftName} onChange={(event) => setDraftName(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && saveName()} maxLength={18} className={cn('aerie-field min-w-0 flex-1 rounded-xl px-3 py-2.5 text-sm outline-none', colors.textMain)} />
                <button onClick={saveName} className="rounded-xl px-4 text-sm font-semibold text-white" style={{ backgroundColor: PET_ACCENT }}>Save</button>
              </div>

              {egg?.stage === 'hatched' && (
                <>
                  <label className={cn('mb-2 block text-[10px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>Picture</label>
                  <div className="mb-5 flex flex-wrap gap-2 text-xs font-semibold">
                    <label className={cn('flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2', colors.panelBorder)}><ImagePlus size={14} /> {egg.picture ? 'Change picture' : 'Add a picture'}
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPicture(f); e.target.value = ''; }} /></label>
                    {egg.picture && <button onClick={() => setPicture(null)} className={cn('rounded-xl border px-3 py-2', colors.panelBorder)}>Use the drawing</button>}
                    {egg.prompt && <a href="/api/pet/egg/prompt.txt" download className={cn('flex items-center gap-1.5 rounded-xl border px-3 py-2', colors.panelBorder)}><Download size={14} /> Prompt file</a>}
                  </div>
                </>
              )}
              {bell && (
                <>
                  <label className={cn('mb-2 block text-[10px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>Send the companions to tend it</label>
                  <div className="mb-5 flex items-center gap-2">
                    <button onClick={() => setTendBell(!bell.on, bell.time)} aria-pressed={bell.on}
                      className={cn('flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold', colors.panelBorder)}
                      style={bell.on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}>
                      <Bell size={14} /> {bell.on ? 'On, every day at' : 'Off'}
                    </button>
                    <input type="time" value={bell.time} onChange={(e) => bell.on ? setTendBell(true, e.target.value) : setBell({ ...bell, time: e.target.value })}
                      className={cn('aerie-field rounded-xl px-3 py-2 text-sm outline-none', colors.textMain)} aria-label="Time to tend it" />
                  </div>
                </>
              )}
              <button onClick={resetPet} className={cn('flex items-center gap-2 text-xs', colors.textMuted)}><RotateCcw size={14} /> Start over</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </AppShell>
  );
}

function EggRoom({ egg, colors, actorSigil, idea, setIdea, onTend, onIdea, onDropIdea, note }: {
  egg: FamiliarEgg;
  colors: ThemeConfig['dark'];
  actorSigil: (who: string) => string;
  idea: string;
  setIdea: (v: string) => void;
  onTend: (a: EggAction) => void;
  onIdea: () => void;
  onDropIdea: (index: number) => void;
  note: string | null;
}) {
  const [wobble, setWobble] = useState(0);
  const tend = (a: EggAction) => { setWobble((w) => w + 1); onTend(a); };
  const warmth = Math.max(0, Math.min(100, egg.warmth));
  return (
    <div className="mx-auto flex min-h-full w-full max-w-md flex-col gap-3 pb-4">
      <section className={cn('relative overflow-hidden rounded-xl border backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
        <div className="absolute inset-0 opacity-70" style={{ backgroundColor: '#17191c', backgroundImage: `radial-gradient(circle at 50% 45%, ${PET_ACCENT}${warmth > 60 ? '40' : '22'}, transparent 55%)` }} />
        <div className="relative flex h-[260px] items-center justify-center">
          <motion.img key={wobble} src="/familiar/egg.webp" alt="The egg" className="h-[236px] w-auto select-none" draggable={false}
            initial={{ rotate: 0 }} animate={{ rotate: [0, -6, 5, -3, 0], y: [0, -4, 0] }} transition={{ duration: .7 }}
            style={{ filter: `drop-shadow(0 14px 18px rgba(0,0,0,.35)) drop-shadow(0 0 ${Math.round(warmth / 4)}px ${PET_ACCENT}88)` }} />
        </div>
        <div className="relative border-t border-black/5 px-5 py-4 text-center dark:border-white/5">
          <h2 className={cn('text-2xl font-semibold tracking-tight', colors.textMain)}>An egg</h2>
          <p className={cn('mt-1 text-xs', colors.textMuted)}>
            {warmth >= 70 ? 'Something is moving in there.' : warmth >= 35 ? 'It feels warm, and a little restless.' : 'Quiet, and waiting. Keep it warm.'}
          </p>
        </div>
      </section>

      <section className={cn('grid gap-2 rounded-2xl border p-4 backdrop-blur-md', colors.panelBg, colors.panelBorder, colors.textMain)}>
        <FlintBar label="Warmth" value={warmth} color={colors.accent} />
        <p className={cn('text-[11px]', colors.textMuted)}>Everyone's tending warms it, a little each day. It hatches in about three days.</p>
      </section>

      <div className="grid grid-cols-3 gap-2">
        {([['warm', 'Warm', Flame], ['turn', 'Turn', RefreshCw], ['talk', 'Talk to it', MessageCircle]] as Array<[EggAction, string, typeof Flame]>).map(([id, label, Icon]) => (
          <motion.button key={id} whileTap={{ scale: .94 }} onClick={() => tend(id)}
            className={cn('flex flex-col items-center gap-1.5 rounded-2xl border px-1 py-3 text-center text-xs font-semibold leading-tight backdrop-blur-md', colors.panelBg, colors.panelBorder, colors.textMain)}>
            <Icon size={19} style={{ color: colors.accentInk }} />
            {label}
          </motion.button>
        ))}
      </div>
      {note && <p className={cn('text-center text-xs', colors.textMuted)}>{note}</p>}

      <section className={cn('rounded-2xl border p-4 backdrop-blur-md', colors.panelBg, colors.panelBorder, colors.textMain)}>
        <div className="flex items-center gap-1.5 text-sm font-semibold"><Lightbulb size={15} style={{ color: colors.accentInk }} /> What might be inside?</div>
        <p className={cn('mt-1 text-[11px]', colors.textMuted)}>A color, an animal, a feeling, anything. Everyone's ideas go into what hatches, companions' too.</p>
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); onIdea(); }}>
          <input value={idea} onChange={(e) => setIdea(e.target.value)} maxLength={140} placeholder="Add an idea"
            className={cn('aerie-field min-w-0 flex-1 rounded-xl px-3 py-2 text-sm outline-none', colors.textMain)} />
          <button type="submit" disabled={!idea.trim()} className="rounded-xl px-4 text-sm font-semibold disabled:opacity-50" style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}>Add</button>
        </form>
        {egg.ideas.length > 0 && (
          <div className="mt-3 flex flex-col gap-1.5">
            {egg.ideas.map((i, index) => (
              <div key={`${i.at}-${index}`} className="flex items-center gap-2 text-xs">
                <span>{actorSigil(i.who)}</span>
                <span className="min-w-0 flex-1 break-words">{i.text}</span>
                <button onClick={() => onDropIdea(index)} className={cn('rounded-full p-1', colors.textMuted)} aria-label={`Take out ${i.text}`}><X size={12} /></button>
              </div>
            ))}
          </div>
        )}
      </section>

      {egg.tends.length > 0 && (
        <section className={cn('rounded-2xl border px-4 py-3 backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
          <div className={cn('mb-1.5 text-[10px] font-bold uppercase tracking-[0.12em]', colors.textMuted)}>Who's been tending</div>
          <div className="flex flex-col gap-1">
            {egg.tends.slice(0, 4).map((t, index) => (
              <div key={`${t.at}-${index}`} className={cn('flex items-center justify-between text-xs', colors.textMain)}>
                <span>{actorSigil(t.who)} {EGG_VERBS[t.action] || t.action}</span>
                <span className={cn('text-[10px]', colors.textMuted)}>{timeAgo(t.at)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function FlintBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.12em]">
        <span>{label}</span><span>{value}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
        <motion.div className="h-full rounded-full" style={{ backgroundColor: color }} animate={{ width: `${value}%` }} />
      </div>
    </div>
  );
}
