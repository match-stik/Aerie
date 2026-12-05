// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Extra looks for the memory map that a house adds for itself. The map offers every look here
// beside its own; this copy ships with none. To add one, give it a name, a hint for the line
// under the map, and a render that draws the stars it is handed.
import React from 'react';
import type { Companion, Star } from './constellation';

export interface HouseLookStar { star: Star; color: string }
export interface HouseLookNeighbour { other: string; weight: number }
export interface HouseLookProps {
  stars: HouseLookStar[];
  companions: Companion[];
  selected: string | null;
  neighbours: HouseLookNeighbour[];
  onPick: (key: string | null) => void;
}
export interface HouseLook { name: string; hint: string; render: (props: HouseLookProps) => React.ReactNode }

export const HOUSE_LOOKS: Record<string, HouseLook> = {};
export type HouseLookKey = string;
export const isHouseLook = (look: string): look is HouseLookKey => Object.prototype.hasOwnProperty.call(HOUSE_LOOKS, look);
