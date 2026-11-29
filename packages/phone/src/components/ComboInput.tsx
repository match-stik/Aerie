// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// A typed field with the house's list beside it. For values that are usually
// one of a list the house can read (a model, a domain) but sometimes aren't:
// tap the list button and pick, or type over it as before.
import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';
import { PickerSheet, type PickOption } from './PickerSheet';

interface ComboInputProps {
  value: string;
  onChange: (value: string) => void;
  options: PickOption[];
  /** Names the field and the sheet. */
  label: string;
  placeholder?: string;
  /** The look of the whole field, the way an <input> in that room looks. */
  className?: string;
  inputClassName?: string;
  emptyText?: string;
  disabled?: boolean;
  /** Called after a pick from the list, for rooms that save on blur. */
  onPicked?: (value: string) => void;
}

export function ComboInput({
  value, onChange, options, label, placeholder, className, inputClassName, emptyText, disabled, onPicked,
}: ComboInputProps) {
  const [open, setOpen] = useState(false);
  const known = options.find((o) => o.value === value);

  return (
    <div className={cn('flex items-center gap-1 pr-1', className)}>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        disabled={disabled}
        className={cn('flex-1 min-w-0 bg-transparent outline-none', inputClassName)}
      />
      {known && known.label !== value && (
        <span className="hidden sm:block max-w-[40%] truncate text-xs opacity-70" aria-hidden>{known.label}</span>
      )}
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled || options.length === 0}
        aria-label={`Choose ${label.toLowerCase()} from a list`}
        title={options.length === 0 ? 'Nothing to list yet' : 'Choose from a list'}
        className="shrink-0 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-[var(--shape-chip)] opacity-80 hover:opacity-100 disabled:opacity-30"
      >
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && (
        <PickerSheet
          heading={label}
          options={options}
          selected={value ? [value] : []}
          searchable={options.length > 6}
          emptyText={emptyText}
          onPick={(v) => {
            setOpen(false);
            onChange(v);
            onPicked?.(v);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
