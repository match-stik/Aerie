// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The house's own picker. A native <select> opens Android's system list,
// gray and blind to the house's palette, so every room's picker comes through here
// instead: the closed control keeps whatever look its room gave it, and the
// list opens as a sheet in the house's palette, its accent and its corner setting.
//
// It takes the same children a <select> does (<option>, <optgroup>, fragments,
// mapped arrays) and hands onChange an event-shaped object whose target.value
// is the chosen value, so a room swaps <select> for <HouseSelect> and nothing
// else in it changes. The sheet itself is PickerSheet, which adds a search box
// once a list is long.
import React, {
  Children, Fragment, isValidElement, useState,
  type CSSProperties, type ReactNode,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { PickerSheet } from './PickerSheet';

export interface HouseSelectOption {
  value: string;
  label: string;
  disabled: boolean;
  group?: string;
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

/** Reads <option>/<optgroup> children the way a browser would. */
export function readOptions(children: ReactNode, group?: string): HouseSelectOption[] {
  const out: HouseSelectOption[] = [];
  for (const child of Children.toArray(children)) {
    if (!isValidElement<{ children?: ReactNode; value?: unknown; label?: string; disabled?: boolean }>(child)) continue;
    if (child.type === Fragment) { out.push(...readOptions(child.props.children, group)); continue; }
    if (child.type === 'optgroup') { out.push(...readOptions(child.props.children, child.props.label)); continue; }
    if (child.type === 'option') {
      const label = textOf(child.props.children);
      const value = child.props.value === undefined ? label : String(child.props.value);
      out.push({ value, label, disabled: !!child.props.disabled, group });
    }
  }
  return out;
}

export interface HouseSelectChange {
  target: { value: string };
  currentTarget: { value: string };
}

interface Props {
  value?: string | number | null;
  onChange?: (event: HouseSelectChange) => void;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
  title?: string;
  id?: string;
  'aria-label'?: string;
  /** A search box over the list. Unset: one appears once the list is long. */
  searchable?: boolean;
  children?: ReactNode;
}

export function HouseSelect({ value, onChange, className, style, disabled, title, id, children, searchable, ...rest }: Props) {
  const [open, setOpen] = useState(false);
  const options = readOptions(children);
  const current = value === null || value === undefined ? '' : String(value);
  const chosen = options.find((o) => o.value === current) ?? options[0];
  const heading = rest['aria-label'] || title;

  const pick = (picked: string) => {
    const o = options.find((x) => x.value === picked);
    if (!o || o.disabled) return;
    setOpen(false);
    if (o.value !== current) onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } });
  };

  return (
    <>
      <button
        type="button"
        id={id}
        title={title}
        aria-label={rest['aria-label']}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        className={`${className ?? ''} flex items-center justify-between gap-2 text-left`}
        style={style}
        onClick={() => setOpen(true)}
      >
        <span className="min-w-0 truncate">{chosen?.label ?? ''}</span>
        <ChevronDown size={14} className="shrink-0 opacity-60" aria-hidden />
      </button>
      {open && (
        <PickerSheet
          heading={heading}
          options={options}
          selected={chosen ? [chosen.value] : []}
          searchable={searchable}
          onPick={pick}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
