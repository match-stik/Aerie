// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from "react";
import { Moon, Sun, Check, Plus, Trash2 } from "lucide-react";
import { saveThemeAs, updateSavedTheme, deleteSavedTheme, wearSavedTheme } from "../../lib/saved-themes";
import { PALETTE_THEME_IDS, THEMES } from "../../lib/theme";
import { cn } from "../../lib/utils";
import type { SettingsState } from './use-settings-state';
import { askConfirm } from '../../lib/ask-confirm';
import { ColorSwatch } from "../ColorSwatch";
import { customPalette, customFromPalette } from "../../lib/custom-palette";
import { PALETTES } from "../../lib/palettes";
import { PALETTE_TILES } from "../../lib/theme";
import { HouseSelect } from "../HouseSelect";
import type { Palette } from "../../lib/palettes";

type Mode = "light" | "dark";
interface CustomField { key: string; label: string; hint: string; from: (p: Palette, mode: Mode) => string; optional?: boolean }
const pick = (night: (p: Palette) => string, day: (p: Palette) => string) => (p: Palette, mode: Mode) => (mode === "dark" ? night(p) : day(p));

/** The Custom builder's pieces, in the order you'd look for them, each named for where it shows. */
const CUSTOM_SECTIONS: Array<{ title: string; optional: boolean; fields: CustomField[] }> = [
  { title: "Page and cards", optional: false, fields: [
    { key: "pageBg", label: "Page", hint: "Behind everything, where no wallpaper is showing.", from: pick((p) => p.night.deep, (p) => p.day.page) },
    { key: "panelBg", label: "Cards", hint: "Every card and panel the words sit on.", from: pick((p) => p.night.surface, (p) => p.day.surface) },
  ] },
  { title: "Words", optional: false, fields: [
    { key: "textMain", label: "Main words", hint: "Messages, titles and most text.", from: pick((p) => p.night.text, (p) => p.day.text) },
    { key: "textMuted", label: "Quiet words", hint: "Times, hints and small labels.", from: pick((p) => p.night.muted, (p) => p.day.muted) },
  ] },
  { title: "Accent and selected tabs", optional: false, fields: [
    { key: "accent", label: "Accent", hint: "Outlines, highlights, and where selected tabs and buttons start, top left. Words on them are fitted so they always read.", from: pick((p) => p.night.primary, (p) => p.day.primary) },
    { key: "secondary", label: "Selected tabs, far end", hint: "Where selected tabs and buttons fade to. It also tints the card wash and the games.", from: pick((p) => p.night.secondary, (p) => p.day.secondary), optional: true },
  ] },
  { title: "App icons", optional: true, fields: [
    { key: "tileInk", label: "Icons", hint: "The little pictures on your home screen and app drawer.", from: pick((p) => p.night.primary, (p) => p.day.primary) },
    { key: "tileBg", label: "Icon tiles", hint: "The square behind each icon. Left alone it's a soft tint of the accent.", from: pick((p) => p.night.surface, (p) => p.day.surface) },
  ] },
  { title: "Your bubbles", optional: false, fields: [
    { key: "userBubbleBg", label: "Your bubble", hint: "Where your bubble's color starts, top left.", from: pick((p) => p.night.bubbleUser[0], (p) => p.day.bubbleUser[0]) },
    { key: "compBubbleBg", label: "Companion bubbles", hint: "Where ours start, top left.", from: pick((p) => p.night.bubbleComp?.[0] ?? p.night.surface, (p) => p.day.bubbleComp?.[0] ?? p.day.surface) },
  ] },
  { title: "Bubble gradients, washes and glow", optional: true, fields: [
    { key: "userBubbleTo", label: "Your bubble, far end", hint: "Where your bubble fades to, bottom right. Same as its start for a solid bubble.", from: pick((p) => p.night.bubbleUser[1], (p) => p.day.bubbleUser[1]) },
    { key: "compBubbleTo", label: "Companion bubbles, far end", hint: "Where ours fade to.", from: pick((p) => p.night.bubbleComp?.[1] ?? p.night.surface, (p) => p.day.bubbleComp?.[1] ?? p.day.surface) },
    { key: "cardTint", label: "Card wash", hint: "The color each card's soft wash fades into, from the accent.", from: pick((p) => p.night.velvet ?? p.night.secondary, (p) => p.day.wash) },
    { key: "glow", label: "Glow", hint: "The lit edge along cards and outlines, and glows in the games.", from: pick((p) => p.night.glow, (p) => p.day.soft.glow) },
    { key: "spark", label: "Spark", hint: "Little bright highlights in the games.", from: pick((p) => p.night.spark, (p) => p.day.spark) },
  ] },
];

export function ThemePane({ s }: { s: SettingsState }) {
  const { colors, shownNoteColors, handleColorSelect, isColorSelected, theme, onThemeChange, onClose } = s;
  const wornSaved = theme.id === "custom" ? (theme.savedThemes ?? []).find((t) => t.id === theme.savedThemeId) : undefined;
  const [themeName, setThemeName] = React.useState(wornSaved?.name ?? "");
  React.useEffect(() => { setThemeName(wornSaved?.name ?? ""); }, [wornSaved?.id]);
  const customPal = React.useMemo(() => customPalette(theme.customColors as any), [theme.customColors]);
  return (
    <>
    {/* Appearance Mode */}
    <section className={cn("space-y-4 p-4 rounded-2xl border", colors.panelBg, colors.panelBorder)}>
      <div className="grid grid-cols-2 gap-4">
        <button
          onClick={() => onThemeChange({ mode: "light" })}
          className={cn(
            "flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl border transition-all duration-500",
            theme.mode === "light"
              ? `border-transparent`
              : `${colors.panelBg} ${colors.panelBorder} ${colors.accentText} hover:opacity-80`,
          )}
          style={
            theme.mode === "light"
              ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }
              : undefined
          }
        >
          <Sun size={16} strokeWidth={1.5} />
          <span className="text-[11px] font-bold uppercase tracking-widest">
            Daylight
          </span>
        </button>
        <button
          onClick={() => onThemeChange({ mode: "dark" })}
          className={cn(
            "flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl border transition-all duration-500",
            theme.mode === "dark"
              ? `border-transparent`
              : `${colors.panelBg} ${colors.panelBorder} ${colors.accentText} hover:opacity-80`,
          )}
          style={
            theme.mode === "dark"
              ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }
              : undefined
          }
        >
          <Moon size={16} strokeWidth={1.5} />
          <span className="text-[11px] font-bold uppercase tracking-widest">
            Midnight
          </span>
        </button>
      </div>
    </section>

    {/* The multi-color palettes, on their own page beside the
        themes above, so the differences are easy to see. */}
    <section className={cn("space-y-4 p-4 rounded-2xl border", colors.panelBg, colors.panelBorder)}>
      <h3 className={cn("micro-label", colors.accentText)}>
        Palettes
      </h3>
      <div className="grid grid-cols-4 gap-3">
        {PALETTE_THEME_IDS.map((themeId) => {
          const t = THEMES[themeId];
          const p = t.palette!;
          const side = theme.mode === "dark" ? p.night : p.day;
          const isSelected = isColorSelected(themeId);
          return (
            <button
              key={themeId}
              onClick={() => handleColorSelect(themeId)}
              className={cn(
                // Every swatch at full strength.
                "flex flex-col items-center gap-1.5 transition-all duration-300",
              )}
            >
              <div
                className="relative w-full h-10 rounded-xl border-2"
                style={{
                  background: `linear-gradient(135deg, ${side.primary}, ${side.secondary})`,
                  // White on every theme in both modes, matching the white check: the
                  // theme's own ink made the outline change color from theme to theme.
                  // And a black one by day beside a white check
                  // looked mismatched.
                  borderColor: isSelected ? "#FFFFFF" : "transparent",
                  boxShadow: isSelected ? `0 0 18px ${side.primary}66` : undefined,
                }}
              >
                <span className="absolute right-1.5 bottom-1.5 flex gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: side.glow }} />
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: side.spark }} />
                </span>
                {isSelected && (
                  <Check size={16} strokeWidth={3} className="absolute left-1.5 top-1.5" style={{ color: "#ffffff", filter: "drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.75))" }} />
                )}
              </div>
              <span className={cn("text-[9px] font-bold uppercase tracking-wide text-center leading-tight", isSelected ? colors.accentText : colors.textMuted)}>
                {t.name}
              </span>
            </button>
          );
        })}
        {/* Custom stays now that the single-accent themes are retired. */}
        <button
          onClick={() => handleColorSelect("custom")}
          className={cn("flex flex-col items-center gap-1.5", isColorSelected("custom") ? "" : "opacity-75 hover:opacity-100")}
        >
          <div
            className="relative w-full h-10 rounded-xl border-2 border-dashed flex items-center justify-center"
            style={{
              borderColor: isColorSelected("custom") ? "#FFFFFF" : "var(--aerie-border)",
              background: theme.customColors?.[theme.mode]?.accent || "transparent",
            }}
          >
            {isColorSelected("custom") ? (
              <Check size={16} strokeWidth={3} style={{ color: "#ffffff", filter: "drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.75))" }} />
            ) : (
              <Plus size={16} className={colors.textMuted} />
            )}
          </div>
          <span className={cn("text-[9px] font-bold uppercase tracking-wide text-center leading-tight", colors.accentText, !isColorSelected("custom") && "opacity-70")}>
            Custom
          </span>
        </button>
        {(theme.savedThemes ?? []).map((saved) => {
          const side = saved.colors[theme.mode] ?? {};
          const worn = theme.id === "custom" && theme.savedThemeId === saved.id;
          return (
            <button key={saved.id} onClick={() => onThemeChange(wearSavedTheme(saved))} className="flex flex-col items-center gap-1.5 transition-all duration-300">
              <div
                className="relative w-full h-10 rounded-xl border-2"
                style={{
                  background: `linear-gradient(135deg, ${side.accent || "#888"}, ${side.pageBg || "#000"})`,
                  borderColor: worn ? "#FFFFFF" : "transparent",
                }}
              >
                {worn && (
                  <Check size={16} strokeWidth={3} className="absolute left-1.5 top-1.5" style={{ color: "#ffffff", filter: "drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.75))" }} />
                )}
              </div>
              <span className={cn("max-w-full truncate text-[9px] font-bold uppercase tracking-wide text-center leading-tight", worn ? colors.accentText : colors.textMuted)}>
                {saved.name}
              </span>
            </button>
          );
        })}
      </div>
    </section>

    {/* Custom Theme Editor */}
    {theme.id === "custom" && (
      <section
        className={cn(
          "space-y-4 p-4 rounded-2xl border",
          colors.panelBorder,
          colors.panelBg,
        )}
      >
        <div className="flex items-center justify-between">
          <h3 className={cn("micro-label", colors.accentText)}>
            Custom theme, {theme.mode === "dark" ? "Midnight" : "Daylight"}
          </h3>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onThemeChange({
                  customColors: {
                    light: {
                      pageBg: "#F4F4F5",
                      panelBg: "#FFFFFF",
                      textMain: "#18181B",
                      textMuted: "#71717A",
                      userBubbleBg: "#A1A1AA99",
                      compBubbleBg: "#E4E4E799",
                      accent: "#18181B",
                    },
                    dark: {
                      pageBg: "#09090B",
                      panelBg: "#18181B",
                      textMain: "#FAFAFA",
                      textMuted: "#A1A1AA",
                      userBubbleBg: "#52525B99",
                      compBubbleBg: "#27272A99",
                      accent: "#FAFAFA",
                    },
                  },
                });
              }}
              className={cn(
                "text-[10px] font-bold uppercase tracking-widest px-3 py-1.5 rounded-[var(--shape-control)] border transition-colors",
                colors.panelBorder,
                colors.textMuted,
                "hover:opacity-80",
              )}
            >
              Reset
            </button>
            <button
              onClick={onClose}
              className="text-[10px] font-bold uppercase tracking-widest px-3 py-1.5 rounded-[var(--shape-control)] transition-colors"
              style={{
                backgroundColor: 'var(--aerie-text)',
                color: 'var(--aerie-page)',
              }}
            >
              Done
            </button>
          </div>
        </div>
        {/* Keep these colors by name (lib/saved-themes.ts). */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={themeName}
            onChange={(e) => setThemeName(e.target.value)}
            placeholder={wornSaved ? wornSaved.name : "Name this theme"}
            maxLength={40}
            className={cn("min-w-0 flex-1 rounded-[var(--shape-control)] border bg-transparent px-3 py-1.5 text-xs", colors.panelBorder, colors.textMain)}
          />
          {wornSaved && (
            <button
              onClick={() => { const next = updateSavedTheme(theme, themeName); if (next) onThemeChange(next); }}
              className="text-[10px] font-bold uppercase tracking-widest px-3 py-1.5 rounded-[var(--shape-control)]"
              style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
            >
              Update
            </button>
          )}
          <button
            onClick={() => { const next = saveThemeAs(theme, wornSaved && themeName.trim() === wornSaved.name ? "" : themeName, `saved-${Date.now()}`); if (next) onThemeChange(next); }}
            className={cn("text-[10px] font-bold uppercase tracking-widest px-3 py-1.5 rounded-[var(--shape-control)] border", colors.panelBorder, colors.accentText)}
          >
            {wornSaved ? "Save as new" : "Save theme"}
          </button>
          {wornSaved && (
            <button
              onClick={() => { void askConfirm(`Delete ${wornSaved.name}? Its colors stay in Custom.`).then((yes) => { if (yes) onThemeChange(deleteSavedTheme(theme, wornSaved.id)); }); }}
              className={cn("rounded-[var(--shape-control)] p-1.5", colors.textMuted)}
              aria-label={`Delete ${wornSaved.name}`}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
        {/* Start from a palette that's close, then change only what you don't like. Both
            sides come over, Midnight and Daylight, and the sticky notes go back to following the theme. */}
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className={cn("text-xs font-medium", colors.textMain)}>Start from</div>
            <div className={cn("text-[11px] leading-snug", colors.textMuted)}>Copies every color of a palette into this one, day and night, so you only change what you don't like.</div>
          </div>
          <HouseSelect
            aria-label="Start from a palette"
            value=""
            onChange={(e) => {
              const p = PALETTES.find((x) => x.id === e.target.value);
              if (!p) return;
              void askConfirm(`Start from ${p.name}? This replaces the colors in Custom, both day and night.`, { yes: "Start from it", gentle: true }).then((yes) => {
                if (yes) onThemeChange({ customColors: customFromPalette(p, PALETTE_TILES[p.id]) as any, stickyNoteColors: undefined });
              });
            }}
            className={cn("max-w-[10rem] rounded-[var(--shape-control)] border px-3 py-1.5 text-xs", colors.panelBorder, colors.textMain)}
          >
            <option value="">Pick one</option>
            {PALETTES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </HouseSelect>
        </div>
        {/* Every piece a built-in palette sets, by where you see it. A color you haven't set is drawn from
            your other picks, the way the palettes do it, and shows as Drawn for you until you set it. */}
        {CUSTOM_SECTIONS.map((section) => (
          <div key={section.title} className="space-y-2">
            <div className={cn("text-[11px] font-semibold uppercase tracking-wide", colors.textMuted)}>{section.title}</div>
            {section.fields.map(({ key, label, hint, from, optional }) => {
              const own = theme.customColors?.[theme.mode]?.[key];
              const isOwn = typeof own === "string" && /^#[0-9A-F]{6}([0-9A-F]{2})?$/i.test(own);
              const shown = from(customPal, theme.mode);
              const setColor = (value: string | undefined) => {
                const modeColors = { ...(theme.customColors?.[theme.mode] || {}) } as Record<string, string>;
                if (value === undefined) delete modeColors[key]; else modeColors[key] = value;
                const newColors = { light: {}, dark: {}, ...theme.customColors, [theme.mode]: modeColors };
                onThemeChange({ customColors: newColors as any });
              };
              return (
                <div key={key} className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className={cn("text-xs font-medium", colors.textMain)}>{label}</div>
                    <div className={cn("text-[11px] leading-snug", colors.textMuted)}>
                      {hint}
                      {!isOwn && <span className="opacity-80"> Drawn for you.</span>}
                      {isOwn && (section.optional || optional) && (
                        <button onClick={() => setColor(undefined)} className="ml-1 underline">Let it be drawn again</button>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={isOwn ? own : shown}
                    onChange={(e) => setColor(e.target.value)}
                    className={cn("text-[10px] font-mono bg-transparent border-none w-16 focus:outline-none text-center", colors.textMuted)}
                    aria-label={`${label} hex`}
                  />
                  <ColorSwatch
                    value={isOwn ? own.slice(0, 7) : /^#[0-9A-F]{6}$/i.test(shown) ? shown : "#000000"}
                    label={label}
                    colors={colors}
                    onChange={(hex) => setColor(hex)}
                    className="w-8 h-8 rounded-lg"
                  />
                </div>
              );
            })}
          </div>
        ))}
      </section>
    )}

    {/* Sticky Note Colors */}
    <section className={cn("space-y-4 p-4 rounded-2xl border", colors.panelBg, colors.panelBorder)}>
      <div className="flex items-center justify-between">
        <h3 className={cn("micro-label", colors.accentText)}>
          Sticky Note Colors
        </h3>
        <button
          onClick={() => {
            // Clear the override rather than writing five fixed
            // colours back over it, so the notes follow the theme.
            onThemeChange({ stickyNoteColors: undefined });
          }}
          className={cn(
            "text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded border opacity-70 hover:opacity-100 transition-opacity",
            colors.textMain,
            colors.panelBorder,
          )}
        >
          Use theme colors
        </button>
      </div>
      <div className="flex items-center justify-center gap-3">
        {shownNoteColors.map((color, index) => (
          <div key={index} className="relative group">
            <ColorSwatch
              value={color}
              label={`Sticky note ${index + 1}`}
              colors={colors}
              onChange={(hex) => {
                // Start from what is on screen, which is the
                // theme's own set until they overrides one.
                const newColors = [...shownNoteColors];
                newColors[index] = hex;
                onThemeChange({ stickyNoteColors: newColors });
              }}
              className="w-10 h-10 rounded-lg"
            />
          </div>
        ))}
      </div>
    </section>

    </>
  );
}
