// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The house's list sheet, shared by every picker: HouseSelect (one value),
// ChipPicker (several) and ComboInput (a typed field with a list beside it).
// It opens from the bottom on a phone and in the middle on a wide screen, in
// the house's palette, its accent and its corner setting.
//
// A long list gets a search box so a phone never scrolls past three hundred
// models to find one. The box only takes the keyboard by itself where there is
// a mouse: on a phone the keyboard would cover half the list before anyone
// asked to type.
import React, { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Search, X } from 'lucide-react';

export interface PickOption {
  value: string;
  label: string;
  /** A second, quieter line: an ID, a provider, a channel's server. */
  hint?: string;
  group?: string;
  disabled?: boolean;
}

/** Lists longer than this get a search box unless the picker says otherwise. */
export const SEARCH_FROM = 12;

/** Every word typed has to appear somewhere in the option, in any order. */
export function matchesQuery(option: PickOption, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = `${option.label} ${option.value} ${option.hint ?? ''} ${option.group ?? ''}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Pasted lists of IDs arrive with commas, spaces or new lines between them. */
export function splitTyped(text: string): string[] {
  return text.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
}

function hasMouse(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches;
  } catch {
    return false;
  }
}

export interface PickerSheetProps {
  heading?: string;
  options: PickOption[];
  /** The values that show a check. */
  selected: string[];
  /** Several values: a tap toggles and the sheet stays open until Done. */
  multiple?: boolean;
  /** Undefined means: a search box once the list is long. */
  searchable?: boolean;
  searchPlaceholder?: string;
  /**
   * Lets what was typed in the search box be used as it is, for a value the
   * list doesn't know yet (a model the house hasn't listed, an ID pasted from
   * Discord). The function words the row: (typed) => `Use "${typed}"`.
   */
  customLabel?: (typed: string) => string;
  /** A custom row takes each piece of a pasted list as its own value. */
  splitCustom?: boolean;
  emptyText?: string;
  /** Something extra on an option's row, such as a voice's play button. */
  aside?: (option: PickOption) => ReactNode;
  onPick: (value: string) => void;
  onPickMany?: (values: string[]) => void;
  onClose: () => void;
}

export function PickerSheet({
  heading, options, selected, multiple, searchable, searchPlaceholder, customLabel, splitCustom,
  emptyText, aside, onPick, onPickMany, onClose,
}: PickerSheetProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const showSearch = searchable ?? (options.length > SEARCH_FROM || !!customLabel);
  const chosen = useMemo(() => new Set(selected), [selected]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-chosen="true"]')?.scrollIntoView({ block: 'center' });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // Only on open: scrolling to the chosen row again on every tap would jump.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(() => options.filter((o) => matchesQuery(o, query)), [options, query]);
  const typed = query.trim();
  const typedValues = splitCustom ? splitTyped(typed) : (typed ? [typed] : []);
  const offerCustom = !!customLabel && typedValues.length > 0
    && !(typedValues.length === 1 && options.some((o) => o.value === typedValues[0]));

  const takeTyped = () => {
    if (!offerCustom) return;
    if (onPickMany) onPickMany(typedValues);
    else typedValues.forEach((v) => onPick(v));
    setQuery('');
  };

  let lastGroup: string | undefined;
  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-black/50 sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md m-3 max-h-[70dvh] flex flex-col rounded-[var(--shape-surface)] border bg-[var(--pal-surface,#151014)] text-[var(--pal-text,#fff)]"
        style={{ borderColor: 'color-mix(in srgb, var(--aerie-accent) 30%, transparent)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {(heading || multiple) && (
          <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
            <div className="text-sm font-semibold min-w-0 truncate">{heading}</div>
            {multiple && (
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 min-h-[36px] px-3 rounded-[var(--shape-chip)] text-sm font-semibold"
                style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
              >
                Done
              </button>
            )}
          </div>
        )}
        {showSearch && (
          <div className="px-3 pb-2">
            <div
              className="flex items-center gap-2 rounded-[var(--shape-chip)] border px-3"
              style={{ borderColor: 'color-mix(in srgb, var(--pal-text, #fff) 20%, transparent)' }}
            >
              <Search size={14} className="shrink-0 opacity-70" aria-hidden />
              <input
                type="search"
                value={query}
                autoFocus={hasMouse()}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  const only = shown.length === 1 && !shown[0].disabled ? shown[0] : null;
                  if (only) onPick(only.value);
                  else takeTyped();
                }}
                placeholder={searchPlaceholder ?? (customLabel ? 'Search, or type your own' : 'Search')}
                aria-label={searchPlaceholder ?? 'Search'}
                className="flex-1 min-w-0 bg-transparent py-2.5 text-base sm:text-sm outline-none"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="p-1 opacity-70">
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        )}
        <div role="listbox" aria-label={heading} aria-multiselectable={multiple || undefined} ref={listRef} className="overflow-y-auto pb-2">
          {offerCustom && (
            <button
              type="button"
              onClick={takeTyped}
              className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-medium"
              style={{ color: 'var(--pal-accent-text, var(--aerie-accent))' }}
            >
              <Plus size={16} className="shrink-0" aria-hidden />
              <span className="min-w-0 break-all">{customLabel!(typedValues.length > 1 ? `${typedValues.length} IDs` : typedValues[0])}</span>
            </button>
          )}
          {shown.length === 0 && !offerCustom && (
            <div className="px-4 py-6 text-center text-sm opacity-70">
              {query ? 'Nothing matches that.' : (emptyText ?? 'Nothing to pick yet.')}
            </div>
          )}
          {shown.map((o, i) => {
            const showGroup = o.group !== lastGroup && !!o.group;
            lastGroup = o.group;
            const on = chosen.has(o.value);
            return (
              <Fragment key={`${o.group ?? ''}:${o.value}:${i}`}>
                {showGroup && (
                  <div className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-wider opacity-70">{o.group}</div>
                )}
                <div className="flex items-center">
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    data-chosen={on}
                    disabled={o.disabled}
                    onClick={() => onPick(o.value)}
                    className={`flex-1 min-w-0 flex items-center justify-between gap-3 px-4 py-3 text-left text-sm transition-colors disabled:opacity-40 ${on ? 'font-semibold' : ''}`}
                    style={on ? {
                      color: 'var(--pal-accent-text, var(--aerie-accent))',
                      background: 'color-mix(in srgb, var(--aerie-accent) 12%, transparent)',
                    } : undefined}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{o.label || ' '}</span>
                      {o.hint && <span className="block truncate text-xs font-normal opacity-70">{o.hint}</span>}
                    </span>
                    {on && <Check size={16} className="shrink-0" aria-hidden />}
                  </button>
                  {aside && <div className="shrink-0 pr-2">{aside(o)}</div>}
                </div>
              </Fragment>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
