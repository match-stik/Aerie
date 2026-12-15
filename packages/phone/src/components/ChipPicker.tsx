// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Several values out of a list, as chips: Discord servers, channels, people.
// The list is what the house already knows; an ID it doesn't know can still be
// typed or pasted into the sheet's search box, a whole comma list at once, so
// nothing that worked by hand before stops working.
import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { PickerSheet, type PickOption } from './PickerSheet';

interface ChipPickerProps {
  values: string[];
  onChange: (values: string[]) => void;
  options: PickOption[];
  /** Names the sheet and the add button: "Ignored channels". */
  label: string;
  /** Words for the add button when nothing is picked yet. */
  emptyLabel?: string;
  /** Lets an ID the list doesn't know be typed or pasted. On by default. */
  allowCustom?: boolean;
  emptyText?: string;
  className?: string;
  chipClassName?: string;
}

export function ChipPicker({
  values, onChange, options, label, emptyLabel, allowCustom = true, emptyText, className, chipClassName,
}: ChipPickerProps) {
  const [open, setOpen] = useState(false);
  const byValue = new Map(options.map((o) => [o.value, o]));

  const toggle = (value: string) => {
    onChange(values.includes(value) ? values.filter((v) => v !== value) : [...values, value]);
  };
  const addMany = (more: string[]) => {
    onChange([...values, ...more.filter((v) => !values.includes(v))]);
  };

  const chip = cn(
    'inline-flex items-center gap-1 min-h-[32px] max-w-full rounded-[var(--shape-chip)] border pl-2.5 pr-1 text-xs',
    chipClassName,
  );

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {values.map((v) => {
        const known = byValue.get(v);
        return (
          <span key={v} className={chip} title={known ? `${known.label} · ${v}` : v}>
            <span className={cn('min-w-0 truncate', !known && 'font-mono')}>{known?.label ?? v}</span>
            <button
              type="button"
              onClick={() => toggle(v)}
              aria-label={`Remove ${known?.label ?? v}`}
              className="p-1.5 -my-1 opacity-70 hover:opacity-100"
            >
              <X size={12} />
            </button>
          </span>
        );
      })}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(chip, 'border-dashed pr-2.5 opacity-80 hover:opacity-100')}
        aria-label={`Add to ${label}`}
      >
        <Plus size={12} aria-hidden />
        {values.length === 0 ? (emptyLabel ?? 'Add') : 'Add'}
      </button>
      {open && (
        <PickerSheet
          heading={label}
          options={options}
          selected={values}
          multiple
          searchable
          customLabel={allowCustom ? (typed) => `Add ${typed}` : undefined}
          splitCustom
          emptyText={emptyText}
          onPick={toggle}
          onPickMany={addMany}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
