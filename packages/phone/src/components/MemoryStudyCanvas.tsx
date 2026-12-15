// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Companion } from '../lib/constellation';
import { makeScene, MAP_LOOKS, type Point, type Study, type StudyStar } from '../lib/memory-map-layout';
import { paintBackdrop, paintMemories, type Hit, type MapCamera, type Neighbour } from '../lib/memory-map-paint';

interface Props {
  look: Study;
  stars: StudyStar[];
  companions: Companion[];
  selected: string | null;
  neighbours: Neighbour[];
  onPick: (key: string | null) => void;
}
const home = { x: 0, y: 0, zoom: 1 };
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));
function constrain(v: MapCamera, w: number, h: number): MapCamera {
  return { zoom: v.zoom, x: clamp(v.x, w * (1 - v.zoom), 0), y: clamp(v.y, h * (1 - v.zoom), 0) };
}
function zoomAround(v: MapCamera, from: Point, to: Point, factor: number, w: number, h: number) {
  const zoom = clamp(v.zoom * factor, 1, 8);
  return constrain({ zoom, x: to.x - (from.x - v.x) * zoom / v.zoom, y: to.y - (from.y - v.y) * zoom / v.zoom }, w, h);
}
const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function MemoryStudyCanvas({ look, stars, companions, selected, neighbours, onPick }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hits = useRef<Hit[]>([]);
  const pointers = useRef(new Map<number, Point>());
  const travel = useRef(0);
  const [size, setSize] = useState({ w: 0, h: 0, dpr: 1 });
  const [view, setView] = useState<MapCamera>(home);
  const { w, h, dpr } = size;
  const scene = useMemo(() => makeScene(look, stars, companions), [look, stars, companions]);

  useLayoutEffect(() => {
    const canvas = ref.current!;
    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      setSize(prev => prev.w === w && prev.h === h && prev.dpr === dpr ? prev : { w, h, dpr });
    };
    resize();
    const observer = new ResizeObserver(resize); observer.observe(canvas);
    window.addEventListener('resize', resize);
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); };
  }, []);

  // Terrain and silk are static. Pan, selection and zoom only composite this layer.
  const backing = useMemo(() => {
    if (!w || !h) return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(dpr, dpr); paintBackdrop(ctx, w, h, scene);
    return canvas;
  }, [scene, w, h, dpr]);

  useLayoutEffect(() => {
    if (!w || !h) return;
    const pin = selected ? scene.byKey.get(selected) : null;
    setView(old => {
      const v = constrain(old, w, h);
      if (!pin) return v;
      const x = pin.x * w * v.zoom + v.x, y = pin.y * h * v.zoom + v.y;
      if (x >= 8 && y >= 8 && x <= w - 8 && y <= h - 8) return v;
      return constrain({ ...v, x: w / 2 - pin.x * w * v.zoom, y: h / 2 - pin.y * h * v.zoom }, w, h);
    });
  }, [scene, selected, w, h]);

  useLayoutEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !backing) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(backing, view.x, view.y, w * view.zoom, h * view.zoom);
    hits.current = paintMemories(ctx, w, h, scene, view, selected, neighbours);
  }, [backing, w, h, dpr, view, scene, selected, neighbours]);

  useEffect(() => {
    const canvas = ref.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = canvas.getBoundingClientRect();
      const p = { x: event.clientX - box.left, y: event.clientY - box.top };
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? h : 1;
      setView(v => zoomAround(v, p, p, Math.exp(-event.deltaY * units * .0018), w, h));
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => canvas.removeEventListener('wheel', wheel);
  }, [w, h]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, point(e));
    travel.current = pointers.current.size === 1 ? 0 : Infinity;
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const after = point(e);
    pointers.current.set(e.pointerId, after);
    travel.current += distance(before, after);
    if (pointers.current.size > 2) return;
    if (pointers.current.size === 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1];
      const ratio = distance(after, other) / Math.max(1, distance(before, other));
      setView(v => zoomAround(v, middle(before, other), middle(after, other), ratio, w, h));
    } else {
      setView(v => constrain({ ...v, x: v.x + after.x - before.x, y: v.y + after.y - before.y }, w, h));
    }
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size || travel.current >= 7) return;
    const p = point(e);
    let best: Hit | null = null, nearest = Infinity;
    const reach = e.pointerType === 'touch' ? 16 : 7;
    for (const hit of hits.current) {
      const d = distance(p, hit);
      if (d <= hit.radius + reach && d <= nearest) { best = hit; nearest = d; }
    }
    onPick(best?.key ?? null);
  };
  const keyboard = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { onPick(null); return; }
    if (e.key === 'Home') { e.preventDefault(); setView(home); return; }
    if (['+', '=', '-'].includes(e.key)) {
      e.preventDefault();
      const center = { x: w / 2, y: h / 2 };
      setView(v => zoomAround(v, center, center, e.key === '-' ? .8 : 1.25, w, h)); return;
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && scene.pins.length) {
      e.preventDefault();
      const index = scene.pins.findIndex(p => p.star.key === selected);
      const next = e.key === 'ArrowRight' ? index + 1 : (index < 0 ? 0 : index) - 1;
      onPick(scene.pins[(next + scene.pins.length) % scene.pins.length].star.key);
    }
  };
  return <canvas ref={ref} width={Math.round(w * dpr)} height={Math.round(h * dpr)}
    className="absolute inset-0 w-full h-full touch-none cursor-grab active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
    tabIndex={0} role="group" aria-label={`${MAP_LOOKS[look]}, ${stars.length} memories. Left or right arrow to select a memory. Plus and minus to zoom. Home to reset the view.`}
    onKeyDown={keyboard} onPointerDown={down} onPointerMove={move} onPointerUp={up}
    onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
    onPointerCancel={e => { pointers.current.delete(e.pointerId); travel.current = Infinity; }} />;
}
