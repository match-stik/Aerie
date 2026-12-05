// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useRef } from 'react';
import { MAX_TILT, type TableHit, type TiltView } from '../lib/tilt-table';

interface Props {
  /** One frame, in CSS pixels. `now` is 0 when motion is reduced. Returns what can be tapped. */
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number, view: TiltView, now: number) => TableHit[];
  /** Where the picked memory sits on the table, so a close look is centred on it. */
  focus: { x: number; y: number } | null;
  onPick: (key: string | null) => void;
  label: string;
  /** How the table sits when it opens and after Home. */
  home?: { spin: number; tilt: number; zoom: number };
  /** How far it tips; past a quarter turn (about 1.57) you are looking at it from underneath. */
  maxTilt?: number;
}
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));
const HOME = { spin: -.35, tilt: .92, zoom: 1 };

/** A canvas showing something that lies on a table: a sideways drag spins it, an up or down drag
 *  tips it between flat and nearly edge-on, a pinch or scroll comes closer, and a tap picks. */
export function TiltTable({ paint, focus, onPick, label, home = HOME, maxTilt = MAX_TILT }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hits = useRef<TableHit[]>([]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const travel = useRef(0);
  const cam = useRef({ ...home, targetZoom: home.zoom, focusX: 0, focusY: 0, idleSince: 0 });
  const live = useRef({ paint, focus });
  live.current = { paint, focus };

  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (document.hidden || now - last < 32) return;
      last = now;
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      const c = cam.current, s = live.current;
      // Left alone, the table turns slowly. A picked memory is brought to the middle when close.
      if (!still.matches && !s.focus && !pointers.current.size && now - c.idleSince > 2500) c.spin += .0016;
      c.zoom += (c.targetZoom - c.zoom) * .14;
      c.focusX += ((s.focus?.x ?? 0) - c.focusX) * .12; c.focusY += ((s.focus?.y ?? 0) - c.focusY) * .12;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hits.current = s.paint(ctx, w, h, { spin: c.spin, tilt: c.tilt, zoom: c.zoom, focusX: c.focusX, focusY: c.focusY }, still.matches ? 0 : now);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const canvas = ref.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const c = cam.current;
      c.targetZoom = clamp(c.targetZoom * Math.exp(-event.deltaY * (event.deltaMode === 1 ? 16 : 1) * .0018), 1, 6);
      c.idleSince = performance.now();
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => canvas.removeEventListener('wheel', wheel);
  }, []);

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
    const after = point(e), c = cam.current;
    pointers.current.set(e.pointerId, after);
    travel.current += Math.hypot(after.x - before.x, after.y - before.y);
    c.idleSince = performance.now();
    if (pointers.current.size === 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1];
      const ratio = Math.hypot(after.x - other.x, after.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
      c.targetZoom = clamp(c.targetZoom * ratio, 1, 6); c.zoom = clamp(c.zoom * ratio, 1, 6);
    } else if (pointers.current.size === 1) {
      c.spin -= (after.x - before.x) * .0075;
      c.tilt = clamp(c.tilt - (after.y - before.y) * .006, 0, maxTilt);
    }
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size || travel.current >= 7) return;
    const p = point(e), reach = e.pointerType === 'touch' ? 16 : 7;
    let best: TableHit | null = null, nearest = Infinity;
    for (const hit of hits.current) {
      const d = Math.hypot(p.x - hit.x, p.y - hit.y);
      if (d <= hit.radius + reach && d <= nearest) { best = hit; nearest = d; }
    }
    onPick(best?.key ?? null);
  };
  const keyboard = (e: React.KeyboardEvent) => {
    const c = cam.current;
    if (e.key === 'Escape') { onPick(null); return; }
    if (e.key === 'Home') Object.assign(c, home, { targetZoom: home.zoom });
    else if (e.key === 'ArrowLeft') c.spin += .18;
    else if (e.key === 'ArrowRight') c.spin -= .18;
    else if (e.key === 'ArrowUp') c.tilt = clamp(c.tilt + .14, 0, maxTilt);
    else if (e.key === 'ArrowDown') c.tilt = clamp(c.tilt - .14, 0, maxTilt);
    else if (e.key === '+' || e.key === '=') c.targetZoom = clamp(c.targetZoom * 1.3, 1, 6);
    else if (e.key === '-') c.targetZoom = clamp(c.targetZoom / 1.3, 1, 6);
    else return;
    c.idleSince = performance.now(); e.preventDefault();
  };
  return <canvas ref={ref}
    className="absolute inset-0 w-full h-full touch-none cursor-grab active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
    tabIndex={0} role="img" aria-label={`${label} Left and right arrows spin it. Up and down arrows tip it. Plus and minus zoom. Home resets the view.`}
    onKeyDown={keyboard} onPointerDown={down} onPointerMove={move} onPointerUp={up}
    onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
    onPointerCancel={e => { pointers.current.delete(e.pointerId); travel.current = Infinity; }} />;
}
