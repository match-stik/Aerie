// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useCallback, useMemo } from 'react';
import type { Companion } from '../lib/constellation';
import { TERRAIN_HOME, makeTerrain, paintTerrain, terraceInks, terracePaths, terraceSlopes, type TerrainNeighbour, type TerrainStar } from '../lib/memory-terrain';
import type { TiltView } from '../lib/tilt-table';
import { TiltTable } from './TiltTable';

interface Props {
  stars: TerrainStar[];
  companions: Companion[];
  selected: string | null;
  neighbours: TerrainNeighbour[];
  onPick: (key: string | null) => void;
}

/** The Relief atlas as terrain on the spinning table. */
export function MemoryTerrainCanvas({ stars, companions, selected, neighbours, onPick }: Props) {
  const terrain = useMemo(() => makeTerrain(stars, companions), [stars, companions]);
  const paths = useMemo(() => terracePaths(terrain), [terrain]);
  const inks = useMemo(() => terraceInks(terrain), [terrain]);
  const slopes = useMemo(() => terraceSlopes(terrain), [terrain]);
  const paint = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number, view: TiltView, now: number) =>
    paintTerrain(ctx, w, h, terrain, paths, inks, view, selected, neighbours, now, slopes), [terrain, paths, inks, slopes, selected, neighbours]);
  const pin = selected ? terrain.byKey.get(selected) : undefined;
  return <TiltTable paint={paint} focus={pin ? { x: pin.x, y: pin.y } : null} onPick={onPick} home={TERRAIN_HOME}
    label={`Relief Atlas, ${stars.length} memories on ${terrain.hills.length || 'no'} rise${terrain.hills.length === 1 ? '' : 's'}.`} />;
}
