// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useCallback, useMemo } from 'react';
import type { Companion } from '../lib/constellation';
import { GALAXY_HOME, GALAXY_MAX_TILT, makeGalaxy, paintGalaxy, type GalaxyStar } from '../lib/memory-galaxy';
import type { TerrainNeighbour } from '../lib/memory-terrain';
import type { TiltView } from '../lib/tilt-table';
import { TiltTable } from './TiltTable';

interface Props {
  stars: GalaxyStar[];
  companions: Companion[];
  selected: string | null;
  neighbours: TerrainNeighbour[];
  onPick: (key: string | null) => void;
}

/** The Time spiral as a galaxy on the spinning table. */
export function MemoryGalaxyCanvas({ stars, companions, selected, neighbours, onPick }: Props) {
  const galaxy = useMemo(() => makeGalaxy(stars, companions), [stars, companions]);
  const paint = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number, view: TiltView, now: number) =>
    paintGalaxy(ctx, w, h, galaxy, view, selected, neighbours, now), [galaxy, selected, neighbours]);
  const pin = selected ? galaxy.byKey.get(selected) : undefined;
  return <TiltTable paint={paint} focus={pin ? { x: pin.x, y: pin.y } : null} onPick={onPick} home={GALAXY_HOME} maxTilt={GALAXY_MAX_TILT}
    label={`Spiral Galaxy, ${stars.length} memories, the oldest at the core.`} />;
}
