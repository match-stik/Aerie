// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Command Center's money sign, picked in the app. The pick lives in the
// house's config store and wins over aerie.yaml's command_center.currency_symbol,
// which stays the starting value for a house that never picks.
import { getAerieConfig } from '../config.js';
import { getConfig, setConfig } from './db/config.js';

export const CURRENCY_KEY = 'command_center.currency_symbol';

/** The signs the picker offers. Anything else is refused at the door. */
export const CURRENCIES: ReadonlyArray<{ symbol: string; name: string }> = [
  { symbol: '$', name: 'Dollar' },
  { symbol: '£', name: 'Pound' },
  { symbol: '€', name: 'Euro' },
  { symbol: '¥', name: 'Yen or yuan' },
  { symbol: '₹', name: 'Rupee' },
  { symbol: '₩', name: 'Won' },
  { symbol: '₱', name: 'Peso (Philippines)' },
  { symbol: 'R', name: 'Rand' },
  { symbol: 'R$', name: 'Real' },
  { symbol: 'C$', name: 'Canadian dollar' },
  { symbol: 'A$', name: 'Australian dollar' },
  { symbol: 'NZ$', name: 'New Zealand dollar' },
  { symbol: 'Mex$', name: 'Mexican peso' },
  { symbol: 'kr', name: 'Krona or krone' },
  { symbol: 'CHF', name: 'Swiss franc' },
  { symbol: 'zł', name: 'Złoty' },
  { symbol: '₺', name: 'Lira' },
  { symbol: '₪', name: 'Shekel' },
];

export function currencySymbol(): string {
  const picked = getConfig(CURRENCY_KEY);
  if (picked && CURRENCIES.some((c) => c.symbol === picked)) return picked;
  return getAerieConfig().command_center.currency_symbol || '$';
}

/** Set the sign; false when it is not one the picker offers. */
export function setCurrencySymbol(symbol: unknown): boolean {
  if (typeof symbol !== 'string' || !CURRENCIES.some((c) => c.symbol === symbol)) return false;
  setConfig(CURRENCY_KEY, symbol);
  return true;
}
