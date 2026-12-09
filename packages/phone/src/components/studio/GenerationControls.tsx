// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { useState } from 'react';
import type React from 'react';
import type { CSSProperties } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sparkles, Loader2, Plus, X, User, Palette, Wand2, Compass, Dices, Images } from 'lucide-react';
import { RefPickSheet } from './RefPickSheet';
import { cn, withAlpha } from '../../lib/utils';
import { ONE_OFF_KIND_NAMES, type Backend, type OneOffKind, type GenerationControlsProps } from './types';
import { ImageLightbox } from '../ImageLightbox';
import { ACCENT_TEXT_COLOR_BY_THEME, CODEX_MODELS, PROMPT_STYLES, PROMPT_DIRECTIVES, SIZE_PRESETS, MIN_DIMENSION, MAX_DIMENSION, clampDimension } from './constants';
import { MashupSheet } from './mashup/MashupSheet';
import { StudioModelPicker } from './StudioModelPicker';
import { surface } from '../../ui/surface';

const BACKEND_BUTTONS: ReadonlyArray<{ key: Backend; label: string }> = [
  { key: 'codex', label: 'Codex' },
  { key: 'openart', label: 'OpenArt' },
];

// A size field holds what you typed until you leave it. Clamping on every
// keystroke made the box impossible to type into: the 9 on the way to 906
// became the 256 minimum, the next digit landed on that, and an emptied box
// refilled itself instantly — so pasting a finished number was the only way in.
// The draft owns the text while it has focus; the clamp waits for blur.
function DimensionInput({ value, onCommit, placeholder, className }: {
  value: number;
  onCommit: (next: number) => void;
  placeholder: string;
  className: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const typed = parseInt(draft ?? '', 10);
    onCommit(Number.isFinite(typed) ? clampDimension(typed) : value);
    setDraft(null);
  };
  return (
    <input
      type="number"
      inputMode="numeric"
      value={draft ?? String(value)}
      onChange={e => {
        setDraft(e.target.value);
        // Keep the parent current without clamping, so tapping Generate can
        // never read a stale number if blur has not landed yet.
        const typed = parseInt(e.target.value, 10);
        if (Number.isFinite(typed)) onCommit(typed);
      }}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className={className}
      placeholder={placeholder}
      min={MIN_DIMENSION}
      max={MAX_DIMENSION}
    />
  );
}

export function GenerationControls({
  colors, themeMode,
  backend, setBackend,
  backendStatus,
  codexModel, setCodexModel,
  openartModel, setOpenartModel,
  size, setSize,
  customWidth, setCustomWidth,
  customHeight, setCustomHeight,
  drawers, selectedSubjects, refPicks, setRefPicks, toggleSubject, showSubjects, setShowSubjects,
  prompt, setPrompt,
  selectedStyle, setSelectedStyle,
  selectedDirective, setSelectedDirective,
  showStylePicker, setShowStylePicker,
  showDirectivePicker, setShowDirectivePicker,
  generating, handleGenerate,
  enhancing, handleEnhance,
  error,
  painter,
  oneOffs, canGenerate, addingOneOff, addOneOff, setOneOffKind, removeOneOff,
}: GenerationControlsProps) {
  const selectedStatus = backendStatus.find((s) => s.key === backend);
  const [showMashup, setShowMashup] = useState(false);
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  // Tap a picture for this one to see it big.
  const [bigOneOff, setBigOneOff] = useState<string | null>(null);
  const editAt = oneOffs.findIndex((o) => o.kind === 'edit');
  // With OpenArt, only the shapes the picked model paints; Codex
  // takes any of them and a size of your own.
  const shapes = painter.ratios?.length
    ? SIZE_PRESETS.filter((p) => painter.ratios!.includes(p.value))
    : backend === 'codex' ? SIZE_PRESETS : SIZE_PRESETS.filter((p) => p.value !== 'custom');
  return (
    <div className={surface(colors, "p-4 backdrop-blur-md space-y-4")}>
      {/* Backend Picker */}
      <div>
        <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>Backend</label>
        <div className="flex gap-2">
          {BACKEND_BUTTONS.map(({ key, label }) => {
            const status = backendStatus.find((s) => s.key === key);
            const unavailable = status ? !status.ready : false;
            const selected = backend === key;
            return (
              <button
                key={key}
                onClick={() => setBackend(key)}
                className={cn(
                  "flex-1 px-3 py-2 rounded-[var(--shape-chip)] border text-sm font-medium transition-colors",
                  selected ? "border-transparent" : cn(colors.panelBorder, colors.textMuted),
                  unavailable && !selected && "opacity-50",
                )}
                style={selected ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
              >
                {label}
                {unavailable && (
                  <span className="block text-[10px] font-normal leading-tight opacity-80">not set up</span>
                )}
              </button>
            );
          })}
        </div>
        {selectedStatus && !selectedStatus.ready && (
          <div className={cn("mt-2 rounded-lg border px-2.5 py-2 text-[11px] leading-snug", colors.panelBg, colors.panelBorder, colors.textMuted)}>
            <div className={colors.textMain}>{selectedStatus.reason}</div>
            {selectedStatus.fix && (
              <div className="mt-1 font-mono text-[10px] break-all" style={{ color: colors.accentInk }}>
                {selectedStatus.fix}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Model pickers: the house's own model sheet, names only, the same for all three painters. */}
      {backend === 'codex' && (
        <div>
          <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>GPT Model</label>
          <StudioModelPicker
            colors={colors}
            value={codexModel}
            onPick={setCodexModel}
            choices={CODEX_MODELS.map(m => ({ value: m.id, label: m.name }))}
          />
        </div>
      )}

      {backend === 'openart' && (
        <div>
          <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>OpenArt Model</label>
          <StudioModelPicker
            colors={colors}
            value={openartModel}
            onPick={setOpenartModel}
            choices={[
              ...painter.openartChoices.filter(m => m.media === 'image').map(m => ({ value: m.key, label: m.name, group: 'Images' })),
              ...painter.openartChoices.filter(m => m.media === 'video').map(m => ({ value: m.key, label: m.name, group: 'Video' })),
            ]}
          />
          {painter.openartListError && <p className={cn("mt-1 text-[11px]", colors.textMuted)}>{painter.openartListError}</p>}
        </div>
      )}

      {/* Size */}
      <div>
        <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>Size</label>
        <div className="flex gap-1.5 flex-wrap">
          {shapes.map(p => (
            <button
              key={p.label}
              onClick={() => setSize(p.value)}
              className={cn("px-2.5 py-1 rounded-[var(--shape-chip)] text-xs font-medium border transition-colors", size === p.value ? "border-transparent" : cn(colors.panelBorder, colors.textMuted))}
              style={size === p.value ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
              title={p.dims}
            >
              {p.label}
            </button>
          ))}
        </div>
        {size === 'custom' && (
          <div className="flex gap-2 mt-2 items-center">
            <DimensionInput
              value={customWidth}
              onCommit={setCustomWidth}
              placeholder="Width"
              className={cn("w-20 px-2 py-1 rounded text-xs border", colors.panelBg, colors.panelBorder, colors.textMain)}
            />
            <span className={colors.textMuted}>×</span>
            <DimensionInput
              value={customHeight}
              onCommit={setCustomHeight}
              placeholder="Height"
              className={cn("w-20 px-2 py-1 rounded text-xs border", colors.panelBg, colors.panelBorder, colors.textMain)}
            />
            <span className={cn("text-xs", colors.textMuted)}>px</span>
          </div>
        )}
      </div>

      {/* The model's own settings, as the painter describes them */}
      {painter.settings.length > 0 && backend === 'openart' && (
        <div className="space-y-2.5">
          {painter.settings.map((st) => {
            const current = painter.picked[st.name] ?? st.default;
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
            let body: React.ReactNode = null;
            if (st.kind === 'choice') {
              body = (st.options ?? []).map((o) => chip(o, o, String(current) === o, () => painter.setSetting(st.name, o)));
            } else if (st.kind === 'toggle') {
              body = [chip('on', 'On', current === true, () => painter.setSetting(st.name, true)), chip('off', 'Off', current === false, () => painter.setSetting(st.name, false))];
            } else if (st.kind === 'number' && st.min != null && st.max != null) {
              const values = Array.from({ length: st.max - st.min + 1 }, (_, i) => st.min! + i);
              body = values.length <= 16
                ? values.map((n) => chip(String(n), String(n), Number(current) === n, () => painter.setSetting(st.name, n)))
                : (
                  <input
                    type="number" inputMode="numeric" min={st.min} max={st.max}
                    value={current == null ? '' : String(current)}
                    onChange={(e) => { const n = parseInt(e.target.value, 10); painter.setSetting(st.name, Number.isFinite(n) ? n : undefined); }}
                    className={cn("w-20 px-2 py-1 rounded text-xs border", colors.panelBg, colors.panelBorder, colors.textMain)}
                  />
                );
            }
            return (
              <div key={st.name}>
                <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>{st.label}</label>
                <div className="flex gap-1.5 flex-wrap">{body}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* What this exact picture costs */}
      {backend === 'openart' && (
        <div className={cn("text-xs", colors.textMuted)}>
          {painter.quote.loading && painter.quote.amount == null
            ? 'Asking for the price…'
            : painter.quote.amount == null
              ? 'The painter did not give a price for this one.'
              : painter.quote.exact
                ? painter.quote.lastCharge && painter.quote.lastCharge.amount !== painter.quote.amount
                  ? <>OpenArt estimates <span className={colors.textMain}>{painter.quote.amount} {painter.quote.unit}</span>{painter.quote.references ? ` with ${painter.quote.references} reference${painter.quote.references === 1 ? '' : 's'}` : ''}; your last one like this actually cost <span className={colors.textMain}>{painter.quote.lastCharge.amount} {painter.quote.lastCharge.unit}</span>.</>
                  : <>This picture costs <span className={colors.textMain}>{painter.quote.amount} {painter.quote.unit}</span>{painter.quote.references ? `, ${painter.quote.references} reference${painter.quote.references === 1 ? '' : 's'} counted` : ''}.</>
                : <>OpenArt estimates <span className={colors.textMain}>{painter.quote.amount} {painter.quote.unit}</span>; the real charge shows on the picture.</>}
          {painter.quote.dropped ? (
            <div className="mt-0.5">This model takes {painter.quote.references} reference pictures, so {painter.quote.dropped} of yours stay out: one picture of each person goes first.</div>
          ) : null}
        </div>
      )}

      {/* Pictures for this one only,
          up to three, each with what it is for. They never go into a drawer, and they stay for the next picture until
          you take them off. An Inspo one is the photo being recreated, with the people swapped in. */}
      {(backend === 'codex' || backend === 'openart') && (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className={cn('text-xs font-medium uppercase tracking-wide', colors.textMuted)}>Pictures for this one</label>
            {oneOffs.length < 3 && (
              <>
                <input id="studio-one-off-picture" type="file" accept="image/*" multiple className="hidden"
                  onChange={async (e) => { const files = Array.from(e.target.files ?? []).slice(0, 3 - oneOffs.length); e.target.value = ''; for (const f of files) await addOneOff(f); }} />
                <label htmlFor="studio-one-off-picture" className={cn('flex min-h-9 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs', colors.textMuted, addingOneOff && 'pointer-events-none opacity-50')}>
                  {addingOneOff ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add picture
                </label>
              </>
            )}
          </div>
          {oneOffs.length > 0 && (
            <div className="space-y-2">
              {oneOffs.map((o, i) => (
                <div key={o.id} className={cn('flex items-start gap-2 rounded-[var(--shape-control)] border p-2', colors.panelBorder)}>
                  <button type="button" onClick={() => setBigOneOff(o.preview)} aria-label={`See picture ${i + 1} bigger`} className="shrink-0">
                    <img src={o.preview} alt={`Picture ${i + 1}`} className="h-14 w-14 rounded-md object-cover" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className={cn('mb-1 text-xs', colors.textMain)}>Picture {i + 1}</div>
                    <div className="flex flex-wrap gap-1" role="group" aria-label={`What picture ${i + 1} is`}>
                      {(Object.keys(ONE_OFF_KIND_NAMES) as OneOffKind[]).map((k) => (
                        <button key={k} type="button" onClick={() => setOneOffKind(o.id, k)} aria-pressed={o.kind === k}
                          className={cn('rounded-[var(--shape-chip)] border px-2 py-0.5 text-[11px]', o.kind === k ? 'border-transparent' : cn(colors.panelBorder, colors.textMuted))}
                          style={o.kind === k ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}>
                          {ONE_OFF_KIND_NAMES[k]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button type="button" onClick={() => removeOneOff(o.id)} className={cn('rounded-full p-1', colors.textMuted)} aria-label={`Remove picture ${i + 1}`}><X className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Reference Subjects (Codex/OpenArt) */}
      {(backend === 'codex' || backend === 'openart') && drawers.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className={cn("text-xs font-medium uppercase tracking-wide", colors.textMuted)}>Reference Subjects</label>
            <button onClick={() => setShowSubjects(!showSubjects)} className={cn("p-1 rounded", colors.textMuted)}>
              <User className="w-3.5 h-3.5" />
            </button>
          </div>
          <AnimatePresence>
            {showSubjects && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <div className="flex gap-1.5 flex-wrap py-2">
                  {drawers.map(d => {
                    const on = selectedSubjects.includes(d.slug);
                    const picked = refPicks[d.slug]?.length ?? 0;
                    return (
                      <span
                        key={d.slug}
                        className={cn("rounded-[var(--shape-chip)] text-xs border transition-colors flex items-center", on ? "border-transparent" : cn(colors.panelBorder, colors.textMuted))}
                        style={on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
                      >
                        <button onClick={() => toggleSubject(d.slug)} className="px-2 py-1 flex items-center gap-1">
                          {d.emoji && <span>{d.emoji}</span>}
                          {d.label}
                          {d.refs.length > 0 && <span className="opacity-50">({picked > 0 && on ? `${picked} of ${d.refs.length}` : d.refs.length})</span>}
                        </button>
                        {/* Which of their photos go, right on the chip once they're picked. */}
                        {on && d.refs.length > 1 && (
                          <button
                            onClick={() => setPickingFor(d.slug)}
                            className="flex items-center gap-0.5 border-l border-current/30 pl-1.5 pr-2 py-1"
                            title={`Pick which of ${d.label}'s photos go`}
                            aria-label={`Pick which of ${d.label}'s photos go`}
                          >
                            <Images className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {selectedSubjects.length > 0 && !showSubjects && (
            <div className="flex gap-1 flex-wrap">
              {selectedSubjects.map(slug => {
                const d = drawers.find(x => x.slug === slug);
                const picked = refPicks[slug]?.length ?? 0;
                return d ? (
                  <span key={slug} className="flex items-center rounded-[var(--shape-control)] text-xs" style={{ background: withAlpha(colors.accent, 0.13), color: colors.accentInk }}>
                    {d.refs.length > 1 && (
                      <button
                        onClick={() => setPickingFor(slug)}
                        className="flex items-center gap-0.5 pl-2 py-0.5"
                        title={`Pick which of ${d.label}'s photos go`}
                        aria-label={`Pick which of ${d.label}'s photos go`}
                      >
                        <Images className="w-3 h-3" />{picked > 0 && <span>{picked}</span>}
                      </button>
                    )}
                    <button
                      onClick={() => toggleSubject(slug)}
                      className="px-2 py-0.5 flex items-center gap-1"
                      title={`Remove ${d.label} reference`}
                    >
                      {d.label}
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ) : null;
              })}
            </div>
          )}
        </div>
      )}

      {/* Prompt with Style */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className={cn("text-xs font-medium uppercase tracking-wide", colors.textMuted)}>Prompt</label>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowMashup(true)}
              className={cn("flex items-center gap-1 text-xs px-2 py-0.5 rounded-[var(--shape-control)] border transition-colors", colors.panelBorder, colors.textMuted)}
              title="Mash-up: roll a picture idea"
              aria-label="Mash-up: roll a picture idea"
            >
              <Dices className="w-3 h-3" />
            </button>
            <button
              onClick={handleEnhance}
              disabled={!prompt.trim() || enhancing}
              className={cn("flex items-center gap-1 text-xs px-2 py-0.5 rounded-[var(--shape-control)] border transition-colors disabled:opacity-50", colors.panelBorder, colors.textMuted)}
              title="Enhance prompt with AI"
            >
              {enhancing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
            </button>
            {/* A directive sits beside the style rather than inside it: one says
                how to treat the input, the other says what the output looks
                like, and both can be on at once. */}
            <button
              onClick={() => setShowDirectivePicker(!showDirectivePicker)}
              className={cn("flex items-center gap-1 text-xs px-2 py-0.5 rounded-[var(--shape-chip)] border transition-colors", selectedDirective ? "border-transparent" : cn(colors.panelBorder, colors.textMuted))}
              style={selectedDirective ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
            >
              <Compass className="w-3 h-3" />
              {selectedDirective || 'Directive'}
            </button>
            <button
              onClick={() => setShowStylePicker(!showStylePicker)}
              className={cn("flex items-center gap-1 text-xs px-2 py-0.5 rounded-[var(--shape-chip)] border transition-colors", selectedStyle ? "border-transparent" : cn(colors.panelBorder, colors.textMuted))}
              style={selectedStyle ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
            >
              <Palette className="w-3 h-3" />
              {selectedStyle || 'Style'}
            </button>
          </div>
        </div>
        <AnimatePresence>
          {showDirectivePicker && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden mb-2">
              <div className="flex gap-1.5 flex-wrap py-2">
                {PROMPT_DIRECTIVES.map(d => (
                  <button
                    key={d.name}
                    onClick={() => { setSelectedDirective(d.name === 'None' ? '' : d.name); setShowDirectivePicker(false); }}
                    className={cn("px-2 py-0.5 rounded-[var(--shape-chip)] text-xs border transition-colors", (selectedDirective === d.name || (d.name === 'None' && !selectedDirective)) ? "border-transparent" : cn(colors.panelBorder, colors.textMuted))}
                    style={(selectedDirective === d.name || (d.name === 'None' && !selectedDirective)) ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
                  >
                    {d.name}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
          {showStylePicker && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden mb-2">
              <div className="flex gap-1.5 flex-wrap py-2">
                {PROMPT_STYLES.map(s => (
                  <button
                    key={s.name}
                    onClick={() => { setSelectedStyle(s.name === 'None' ? '' : s.name); setShowStylePicker(false); }}
                    className={cn("px-2 py-0.5 rounded-[var(--shape-chip)] text-xs border transition-colors", (selectedStyle === s.name || (s.name === 'None' && !selectedStyle)) ? "border-transparent" : cn(colors.panelBorder, colors.textMuted))}
                    style={(selectedStyle === s.name || (s.name === 'None' && !selectedStyle)) ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <textarea
          id="aerie-studio-prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={editAt >= 0 ? `What should change in Picture ${editAt + 1}? Everything else stays as it is.` : 'Describe what you want to create...'}
          rows={8}
          className={cn("w-full px-3 py-2 rounded-lg border text-sm resize-y overflow-y-auto", colors.panelBg, colors.panelBorder, colors.textMain, "placeholder:opacity-50 focus:outline-none focus:ring-2")}
          // Prompts can run a thousand characters and more, so the box grows
          // with what is in it (field-sizing) between a floor and most of the
          // screen, and can still be dragged taller by hand.
          style={{ '--tw-ring-color': colors.accent, fieldSizing: 'content', minHeight: '10rem', maxHeight: '60vh' } as CSSProperties}
        />
      </div>

      {/* Generate */}
      <button
        onClick={handleGenerate}
        disabled={!canGenerate}
        className={cn("w-full py-3 rounded-xl font-semibold text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2")}
        style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
      >
        {generating ? <><Loader2 className="w-4 h-4 animate-spin" />Queue another</> : <><Sparkles className="w-4 h-4" />Generate</>}
      </button>

      {error && <div className="text-sm text-center py-2 px-3 rounded-lg" style={{ color: '#ff6b6b' }}>{error}</div>}
      {pickingFor && drawers.find((x) => x.slug === pickingFor) && (
        <RefPickSheet
          colors={colors}
          drawer={drawers.find((x) => x.slug === pickingFor)!}
          picks={refPicks[pickingFor] ?? []}
          onPicks={(names) => setRefPicks(pickingFor, names)}
          onClose={() => setPickingFor(null)}
        />
      )}
      {bigOneOff && <ImageLightbox src={bigOneOff} onClose={() => setBigOneOff(null)} />}
      {showMashup && (
        <MashupSheet
          colors={colors}
          subjects={[
            ...selectedSubjects.map((slug) => { const d = drawers.find((x) => x.slug === slug); return { slug, label: d?.label ?? slug, kind: d?.kind }; }),
            ...oneOffs.map((o, i) => ({ slug: o.id, label: `Picture ${i + 1}`, kind: o.kind })).filter((o): o is { slug: string; label: string; kind: Exclude<OneOffKind, 'edit'> } => o.kind !== 'edit'),
          ]}
          style={selectedStyle ? PROMPT_STYLES.find((x) => x.name === selectedStyle)?.style : undefined}
          onUse={(text) => setPrompt(text)}
          onClose={() => setShowMashup(false)}
        />
      )}
    </div>
  );
}
