// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// OpenArt's video tools on a file already in the gallery. Every tool's choices are read off the tool itself; the
// price is OpenArt's check against the real file, shown before anything runs,
// and a run goes into the same queue as a picture.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, ChevronLeft } from 'lucide-react';
import { apiFetch } from '../../aerie';
import { cn } from '../../lib/utils';
import type { GeneratedImage, RefDrawer } from './types';
import type { ThemeColors } from '../../lib/theme';

interface ToolField {
  name: string;
  label: string;
  kind: 'choice' | 'multi' | 'toggle' | 'text' | 'preset';
  options?: Array<{ value: string; label: string; group?: string }>;
  default?: unknown;
  maxLength?: number;
  required?: boolean;
}
interface ToolForm {
  tool: string;
  name: string;
  does: string;
  notFor: string | null;
  fields: ToolField[];
  subjects: { min: number; max: number } | null;
}

export function VideoToolsSheet({ colors, image, drawers, onClose, onStarted }: {
  colors: ThemeColors;
  image: GeneratedImage;
  drawers: RefDrawer[];
  onClose: () => void;
  onStarted: () => void;
}) {
  const media = image.mediaType === 'video' ? 'video' : 'image';
  const [tools, setTools] = useState<ToolForm[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<ToolForm | null>(null);
  const [choices, setChoices] = useState<Record<string, unknown>>({});
  const [subjects, setSubjects] = useState<string[]>([]);
  const [price, setPrice] = useState<{ credits: number | null; issues: string[] } | null>(null);
  const [busy, setBusy] = useState<'price' | 'run' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/api/studio/tools?media=${media}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { tools?: ToolForm[]; error?: string } | null) => {
        if (cancelled) return;
        if (data?.tools?.length) setTools(data.tools);
        else setLoadError(data?.error ?? 'OpenArt did not answer with its tools.');
      })
      .catch(() => { if (!cancelled) setLoadError('Could not reach the house.'); });
    return () => { cancelled = true; };
  }, [media]);

  const pick = (tool: ToolForm) => {
    const start: Record<string, unknown> = {};
    for (const f of tool.fields) if (f.default !== undefined && f.kind !== 'text') start[f.name] = f.default;
    setPicked(tool); setChoices(start); setSubjects([]); setPrice(null); setError(null);
  };
  const set = (name: string, value: unknown) => { setChoices((c) => ({ ...c, [name]: value })); setPrice(null); };

  const body = () => JSON.stringify({ tool: picked!.tool, source: image.id, choices, subjects });
  const askPrice = async () => {
    setBusy('price'); setError(null);
    try {
      const r = await apiFetch('/api/studio/tools/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body() });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setPrice({ credits: typeof data.credits === 'number' ? data.credits : null, issues: Array.isArray(data.issues) ? data.issues : [] });
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not get a price.'); }
    finally { setBusy(null); }
  };
  const run = async () => {
    setBusy('run'); setError(null);
    try {
      const r = await apiFetch('/api/studio/tools/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body() });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      onStarted();
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'It would not start.'); }
    finally { setBusy(null); }
  };

  const chip = (key: string, label: string, on: boolean, onClick: () => void) => (
    <button
      key={key}
      onClick={onClick}
      className={cn("px-2.5 py-1 rounded-[var(--shape-chip)] text-xs font-medium border transition-colors", on ? "border-transparent" : cn(colors.panelBorder, colors.textMuted))}
      style={on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
    >
      {label}
    </button>
  );
  const heading = (text: string) => <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>{text}</label>;

  const field = (f: ToolField) => {
    const v = choices[f.name];
    if (f.kind === 'preset') {
      const groups = [...new Set((f.options ?? []).map((o) => o.group ?? ''))];
      return (
        <div key={f.name} className="space-y-2">
          {heading(f.label)}
          {groups.map((g) => (
            <div key={g}>
              {g && <div className={cn("text-[11px] mb-1", colors.textMuted)}>{g}</div>}
              <div className="flex gap-1.5 flex-wrap">
                {(f.options ?? []).filter((o) => (o.group ?? '') === g).map((o) => chip(o.value, o.label, v === o.value, () => set(f.name, o.value)))}
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (f.kind === 'choice') {
      return <div key={f.name}>{heading(f.label)}<div className="flex gap-1.5 flex-wrap">{(f.options ?? []).map((o) => chip(o.value, o.label, String(v) === o.value, () => set(f.name, o.value)))}</div></div>;
    }
    if (f.kind === 'multi') {
      const list = Array.isArray(v) ? (v as string[]) : [];
      return (
        <div key={f.name}>
          {heading(f.label)}
          <div className="flex gap-1.5 flex-wrap">
            {(f.options ?? []).map((o) => chip(o.value, o.label, list.includes(o.value), () => set(f.name, list.includes(o.value) ? list.filter((x) => x !== o.value) : [...list, o.value])))}
          </div>
          <p className={cn("mt-1 text-[11px]", colors.textMuted)}>Each one you pick is its own video and its own charge.</p>
        </div>
      );
    }
    if (f.kind === 'toggle') {
      return <div key={f.name}>{heading(f.label)}<div className="flex gap-1.5">{chip('on', 'On', v === true, () => set(f.name, true))}{chip('off', 'Off', v === false, () => set(f.name, false))}</div></div>;
    }
    return (
      <div key={f.name}>
        {heading(f.label)}
        <textarea
          value={typeof v === 'string' ? v : ''}
          onChange={(e) => set(f.name, e.target.value)}
          maxLength={f.maxLength}
          rows={3}
          placeholder="Optional"
          className={cn("w-full px-3 py-2 rounded-lg border text-sm resize-y", colors.panelBg, colors.panelBorder, colors.textMain, "placeholder:opacity-50 focus:outline-none")}
        />
      </div>
    );
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-[calc(100%-2rem)] max-w-md mx-4 my-3 max-h-[85vh] overflow-y-auto p-4 space-y-4 rounded-[var(--shape-surface)] border bg-[var(--pal-surface,#151014)]"
        style={{ borderColor: 'color-mix(in srgb, var(--aerie-accent) 30%, transparent)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          {picked && (
            <button onClick={() => setPicked(null)} className={cn("p-1 rounded", colors.textMuted)} title="All tools"><ChevronLeft className="w-4 h-4" /></button>
          )}
          <div className={cn("flex-1 text-sm font-semibold", colors.textMain)}>{picked ? picked.name : media === 'video' ? 'Video tools' : 'Tools for this picture'}</div>
          <button onClick={onClose} className={cn("p-1 rounded", colors.textMuted)} title="Close"><X className="w-4 h-4" /></button>
        </div>

        {!picked && (
          tools ? (
            <div className="space-y-2">
              {tools.map((t) => (
                <button key={t.tool} onClick={() => pick(t)} className={cn("w-full text-left p-3 rounded-xl border transition-colors", colors.panelBorder)}>
                  <div className={cn("text-sm font-medium", colors.textMain)}>{t.name}</div>
                  <div className={cn("text-xs mt-0.5", colors.textMuted)}>{t.does}</div>
                </button>
              ))}
            </div>
          ) : (
            <p className={cn("text-xs", colors.textMuted)}>{loadError ?? 'Asking OpenArt what it can do…'}</p>
          )
        )}

        {picked && (
          <>
            <p className={cn("text-xs", colors.textMuted)}>{picked.does}{picked.notFor ? ` Not for: ${picked.notFor}` : ''}</p>
            {picked.fields.map(field)}
            {picked.subjects && (
              <div>
                {heading('Swap in')}
                <div className="flex gap-1.5 flex-wrap">
                  {drawers.filter((d) => d.refs.length > 0).map((d) => chip(d.slug, `${d.emoji ? `${d.emoji} ` : ''}${d.label}`, subjects.includes(d.slug), () => {
                    setSubjects((s) => (s.includes(d.slug) ? s.filter((x) => x !== d.slug) : [...s, d.slug].slice(0, picked.subjects!.max)));
                    setPrice(null);
                  }))}
                </div>
              </div>
            )}

            {price && (
              <div className={cn("text-xs", colors.textMuted)}>
                {price.issues.length
                  ? <span style={{ color: '#ff6b6b' }}>{price.issues.join(' ')}</span>
                  : price.credits != null
                    ? <>This run costs <span className={colors.textMain}>{price.credits} credits</span>.</>
                    : 'OpenArt checked it but did not give a price.'}
              </div>
            )}
            {error && <div className="text-xs" style={{ color: '#ff6b6b' }}>{error}</div>}

            <div className="flex gap-2">
              <button
                onClick={askPrice}
                disabled={busy !== null}
                className={cn("flex-1 py-2.5 rounded-xl text-sm font-medium border disabled:opacity-50 flex items-center justify-center gap-2", colors.panelBorder, colors.textMain)}
              >
                {busy === 'price' && <Loader2 className="w-4 h-4 animate-spin" />}Check the price
              </button>
              <button
                onClick={run}
                disabled={busy !== null || !price || price.issues.length > 0}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
                style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
              >
                {busy === 'run' && <Loader2 className="w-4 h-4 animate-spin" />}Run it
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
