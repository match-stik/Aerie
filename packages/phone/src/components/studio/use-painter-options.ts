// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// What the picked painter and model actually offer, read off the painter
// rather than typed here: OpenArt's live model list, each model's shapes and
// settings, and the price of exactly what is set up, references counted.
// Before this the Studio told a painter four things and left every other
// setting at its default, so a model listed as 4K painted at 1K.
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../aerie';
import type { AspectRatioValue, Backend, GeneratedImage, PainterSetting } from './types';

export interface OpenArtChoice {
  key: string;
  id: string;
  media: 'image' | 'video';
  name: string;
  desc: string;
}

/** A saved picker key from before the list was live ('seedream-4-5') becomes
 *  the live key ('image:byte-plus-seedream-4-5'). */
export function migrateOpenArtKey(saved: string, typed: ReadonlyArray<{ key: string; id: string; media: 'image' | 'video' }>): string {
  if (saved.includes(':') && /^(image|video):/.test(saved)) return saved;
  const old = typed.find((m) => m.key === saved);
  return old ? `${old.media}:${old.id}` : saved;
}

export interface Quote {
  amount: number | null;
  unit?: 'credits' | 'gems';
  exact?: boolean;
  references?: number;
  /** Pictures left out because the model takes fewer than were picked. */
  dropped?: number;
  loading: boolean;
  /** What OpenArt actually charged the last time this same setup was painted. */
  lastCharge?: { amount: number; unit: 'credits' | 'gems' };
}

/** The ratio among `allowed` closest to `current`'s shape. */
export function nearestRatio(current: string, allowed: string[]): string | null {
  if (!allowed.length) return null;
  const val = (r: string) => {
    const legacy: Record<string, string> = { square: '1:1', portrait: '2:3', landscape: '3:2' };
    const [w, h] = (legacy[r] ?? r).split(':').map(Number);
    return w && h ? w / h : 1;
  };
  const target = val(current);
  return allowed.reduce((best, r) => (Math.abs(val(r) - target) < Math.abs(val(best) - target) ? r : best), allowed[0]);
}

function storageKey(backend: Backend, model: string) {
  return `aerie-studio-settings:${backend}:${model}`;
}

export function usePainterOptions({
  backend, openartKey, setOpenartKey, typedOpenArt,
  size, setSize, customWidth, customHeight, subjects, sketchIds, refPicks, history,
}: {
  backend: Backend;
  openartKey: string;
  setOpenartKey: (k: string) => void;
  typedOpenArt: ReadonlyArray<{ key: string; id: string; media: 'image' | 'video'; name: string; desc: string }>;
  refPicks?: Record<string, string[]>;
  history?: GeneratedImage[];
  size: AspectRatioValue;
  setSize: (s: AspectRatioValue) => void;
  customWidth: number;
  customHeight: number;
  subjects: string[];
  /** The sketch and any one-off pictures going with the next generation. */
  sketchIds: string[];
}) {
  // OpenArt's live list; the typed one stands in only until it answers, or if it can't.
  const [liveOpenArt, setLiveOpenArt] = useState<OpenArtChoice[] | null>(null);
  const [openartListError, setOpenartListError] = useState<string | null>(null);
  useEffect(() => {
    if (backend !== 'openart' || liveOpenArt) return;
    let cancelled = false;
    apiFetch('/api/studio/openart/models')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { models?: Array<{ key: string; id: string; media: 'image' | 'video'; name: string; credits: number | null }>; error?: string } | null) => {
        if (cancelled) return;
        const models = Array.isArray(data?.models) ? data!.models.filter((m) => m && typeof m.key === 'string') : [];
        if (models.length) {
          setLiveOpenArt(models.map((m) => ({ key: m.key, id: m.id, media: m.media, name: m.name, desc: m.credits != null ? `from ${m.credits} credits` : '' })));
          setOpenartListError(null);
        } else {
          setOpenartListError(data?.error ?? 'OpenArt did not answer with its models; showing the saved list.');
        }
      })
      .catch(() => { if (!cancelled) setOpenartListError('Could not reach the house for OpenArt\'s models; showing the saved list.'); });
    return () => { cancelled = true; };
  }, [backend, liveOpenArt]);

  const openartChoices: OpenArtChoice[] = useMemo(() => liveOpenArt
    ?? typedOpenArt.map((m) => ({ key: `${m.media}:${m.id}`, id: m.id, media: m.media, name: m.name, desc: m.desc })),
  [liveOpenArt, typedOpenArt]);

  // A key saved before the list went live is carried over once.
  useEffect(() => {
    const migrated = migrateOpenArtKey(openartKey, typedOpenArt);
    if (migrated !== openartKey) setOpenartKey(migrated);
  }, [openartKey, typedOpenArt, setOpenartKey]);

  const currentOpenArt = openartChoices.find((m) => m.key === openartKey) ?? null;
  const hasRefs = subjects.length > 0 || sketchIds.length > 0;

  // The picked OpenArt model's shapes and settings.
  const [openartOptions, setOpenartOptions] = useState<{ key: string; aspectRatios: string[]; settings: PainterSetting[] } | null>(null);
  useEffect(() => {
    if (backend !== 'openart' || !currentOpenArt) return;
    let cancelled = false;
    const q = new URLSearchParams({ model: currentOpenArt.id, media: currentOpenArt.media, refs: hasRefs ? '1' : '0' });
    apiFetch(`/api/studio/openart/options?${q}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { aspectRatios?: string[]; settings?: PainterSetting[] } | null) => {
        if (cancelled || !data) return;
        setOpenartOptions({ key: currentOpenArt.key, aspectRatios: data.aspectRatios ?? [], settings: data.settings ?? [] });
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [backend, currentOpenArt?.key, hasRefs]); // eslint-disable-line react-hooks/exhaustive-deps

  const modelKey = backend === 'openart' ? (currentOpenArt?.key ?? '') : '';
  // Only the options fetched for the model now picked; while the next one is
  // on its way, nothing (so a shape is never filtered by the wrong model).
  const fresh = openartOptions && currentOpenArt && openartOptions.key === currentOpenArt.key ? openartOptions : null;
  const ratios: string[] | null = backend === 'openart'
    ? (fresh ? fresh.aspectRatios : null)
    : null;
  const settings: PainterSetting[] = backend === 'openart'
    ? (fresh ? fresh.settings : [])
    : [];

  // The picks, remembered per painter and model.
  const [values, setValues] = useState<Record<string, unknown>>({});
  useEffect(() => {
    if (!modelKey) { setValues({}); return; }
    try { setValues(JSON.parse(localStorage.getItem(storageKey(backend, modelKey)) || '{}')); } catch { setValues({}); }
  }, [backend, modelKey]);
  const setSetting = (name: string, value: unknown) => {
    setValues((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[name]; else next[name] = value;
      try { localStorage.setItem(storageKey(backend, modelKey), JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  };
  // Only picks this model still takes are sent or shown as picked.
  const picked = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const s of settings) {
      const v = values[s.name];
      if (v === undefined) continue;
      if (s.kind === 'choice' && !(s.options ?? []).includes(String(v))) continue;
      out[s.name] = v;
    }
    return out;
  }, [settings, values]);

  // A shape the model cannot paint moves to the nearest one it can.
  useEffect(() => {
    if (!ratios?.length) return;
    if (size === 'custom' || !ratios.includes(size)) {
      const next = nearestRatio(size === 'custom' ? `${customWidth}:${customHeight}` : size, ratios);
      if (next) setSize(next as AspectRatioValue);
    }
  }, [ratios?.join(','), size]); // eslint-disable-line react-hooks/exhaustive-deps

  // The price of exactly this picture, asked a moment after the settings stop changing.
  const [quote, setQuote] = useState<Quote>({ amount: null, loading: false });
  const seq = useRef(0);
  useEffect(() => {
    if (backend === 'codex' || !modelKey) { setQuote({ amount: null, loading: false }); return; }
    const mine = ++seq.current;
    setQuote((q) => ({ ...q, loading: true }));
    const timer = window.setTimeout(() => {
      apiFetch('/api/studio/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          backend,
          model: currentOpenArt?.id,
          media: currentOpenArt?.media,
          size, customWidth, customHeight,
          settings: picked,
          subjects,
          ...(refPicks && subjects.some((x) => refPicks[x]?.length) ? { refPicks: Object.fromEntries(subjects.filter((x) => refPicks[x]?.length).map((x) => [x, refPicks[x]])) } : {}),
          sketchIds: sketchIds.length ? sketchIds : undefined,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: Omit<Quote, 'loading'> | null) => {
          if (mine !== seq.current) return;
          setQuote({ amount: typeof data?.amount === 'number' ? data.amount : null, unit: data?.unit, exact: data?.exact, references: data?.references, dropped: data?.dropped, loading: false });
        })
        .catch(() => { if (mine === seq.current) setQuote({ amount: null, loading: false }); });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [backend, modelKey, size, customWidth, customHeight, JSON.stringify(picked), subjects.join(','), sketchIds.join(','), JSON.stringify(refPicks ?? {})]); // eslint-disable-line react-hooks/exhaustive-deps

  // The last real charge for this same setup: same painter and model, same settings, same people.
  const lastCharge = useMemo(() => {
    if (!history?.length || backend === 'codex') return undefined;
    const sameModel = (m?: string | null) => !!m && m === currentOpenArt?.id;
    const settingsKey = (o: Record<string, unknown> | null | undefined) => JSON.stringify(Object.entries(o ?? {}).sort());
    const want = settingsKey(picked);
    const who = [...subjects].sort().join(',');
    const hit = history.find((h) => h.spent && sameModel(h.model)
      && settingsKey(h.settings) === want
      && [...(h.references ?? [])].sort().join(',') === who);
    return hit?.spent;
  }, [history, backend, currentOpenArt?.id, JSON.stringify(picked), subjects.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    openartChoices, openartListError, currentOpenArt,
    ratios, settings, picked, setSetting, quote: { ...quote, lastCharge },
  };
}

export type PainterOptions = ReturnType<typeof usePainterOptions>;
