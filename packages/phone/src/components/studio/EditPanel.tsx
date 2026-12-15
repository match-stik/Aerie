// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import type { ReactNode } from 'react';
import { Sun, Contrast, Palette, RotateCw, RotateCcw, Thermometer, Droplet, Eclipse } from 'lucide-react';
import Cropper from 'react-easy-crop';
import { cn } from '../../lib/utils';
import type { EditPanelProps } from './types';
import { EDIT_CROP_ASPECT_OPTIONS } from './constants';
import { EDIT_LOOKS, lookFilter, warmthTint, matchingLook, type EditLook } from './edit-look';

/** The warmth wash over a picture, the same one the save lays on, so the preview tells the truth. */
function WarmthWash({ warmth }: { warmth: number }) {
  const tint = warmthTint(warmth);
  if (!tint) return null;
  return <div className="absolute inset-0 pointer-events-none" style={{ background: tint.color, opacity: tint.alpha, mixBlendMode: 'soft-light' }} />;
}

export function EditPanel({
  colors,
  themeMode,
  currentImage,
  crop,
  setCrop,
  zoom,
  setZoom,
  rotation,
  setRotation,
  brightness,
  setBrightness,
  contrast,
  setContrast,
  hue,
  setHue,
  saturation,
  setSaturation,
  grayscale,
  setGrayscale,
  sepia,
  warmth,
  setWarmth,
  applyLook,
  cropAspect,
  setCropAspect,
  onCropComplete,
  resetEditState,
}: EditPanelProps) {
  const look: EditLook = { brightness, contrast, hue, saturation, grayscale, sepia, warmth };
  const picked = matchingLook(look);
  const slider = (icon: ReactNode, label: string, min: number, max: number, value: number, set: (v: number) => void, unit: string) => (
    <div className="flex items-center gap-3">
      {icon}
      <span className={cn("text-xs w-16 flex-shrink-0", colors.textMuted)}>{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => set(Number(e.target.value))} className="flex-1" style={{ accentColor: colors.accent }} aria-label={label} />
      <span className={cn("text-xs w-10 text-right", colors.textMuted)}>{value}{unit}</span>
    </div>
  );
  const iconClass = cn("w-4 h-4 flex-shrink-0", colors.textMuted);
  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="flex-1 relative" style={{ filter: lookFilter(look) }}>
        <Cropper
          image={currentImage.src}
          crop={crop}
          zoom={zoom}
          rotation={rotation}
          aspect={cropAspect}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={onCropComplete}
          showGrid={true}
          minZoom={0.1}
          maxZoom={5}
          restrictPosition={true}
        />
        <WarmthWash warmth={warmth} />
      </div>
      <div className={cn("p-4 space-y-3 overflow-y-auto max-h-[45vh]", colors.panelBg)}>
        {/* Looks: one tap sets a whole look, each with a tiny copy of the picture wearing it */}
        <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Looks">
          {EDIT_LOOKS.map(({ name, look: l }) => {
            const on = picked === name;
            return (
              <button
                key={name}
                role="radio"
                aria-checked={on}
                onClick={() => applyLook(l)}
                className={cn("flex-shrink-0 flex flex-col items-center gap-1 p-1 rounded-[var(--shape-chip)] border transition-colors", on ? "border-transparent" : colors.panelBorder)}
                style={on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : { background: 'var(--aerie-inner-fill)' }}
              >
                <span className="relative w-14 h-14 overflow-hidden rounded-[var(--shape-chip)]">
                  <img src={currentImage.src} alt="" className="w-full h-full object-cover" style={{ filter: lookFilter(l) }} />
                  <WarmthWash warmth={l.warmth} />
                </span>
                <span className={cn("text-[11px] leading-none", on ? "" : colors.textMuted)}>{name}</span>
              </button>
            );
          })}
        </div>
        {/* Crop aspect ratio */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={cn("text-xs font-medium uppercase tracking-wide mr-1", colors.textMuted)}>Crop:</span>
          {EDIT_CROP_ASPECT_OPTIONS.map(opt => (
            <button
              key={opt.label}
              onClick={() => setCropAspect(opt.value)}
              className={cn("px-2 py-0.5 rounded-[var(--shape-chip)] text-xs border transition-colors", cropAspect === opt.value ? "border-transparent" : cn(colors.panelBorder, colors.textMuted))}
              style={cropAspect === opt.value ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' } : undefined}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {slider(<Sun className={iconClass} />, 'Brightness', 50, 150, brightness, setBrightness, '%')}
        {slider(<Contrast className={iconClass} />, 'Contrast', 50, 150, contrast, setContrast, '%')}
        {slider(<Thermometer className={iconClass} />, 'Warmth', -100, 100, warmth, setWarmth, '')}
        {slider(<Droplet className={iconClass} />, 'Saturation', 0, 200, saturation, setSaturation, '%')}
        {slider(<Eclipse className={iconClass} />, 'B&W', 0, 100, grayscale, setGrayscale, '%')}
        {slider(<Palette className={iconClass} />, 'Hue', -180, 180, hue, setHue, '°')}
        {slider(<RotateCw className={iconClass} />, 'Rotate', -180, 180, rotation, setRotation, '°')}
        <button onClick={resetEditState} className={cn("w-full py-2 rounded-[var(--shape-control)] text-sm flex items-center justify-center gap-2", colors.panelBorder, "border")}>
          <RotateCcw className="w-4 h-4" />Reset
        </button>
      </div>
    </div>
  );
}
