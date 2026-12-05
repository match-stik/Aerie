// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Companion } from '../lib/constellation';
import { ALT_MAX, ALT_MIN, FOV_MAX, FOV_MIN, SKY_HOME, makeHeavens, paintHeavens, type Gaze, type SkyStar } from '../lib/memory-planetarium';
import type { TerrainNeighbour } from '../lib/memory-terrain';
import type { TableHit } from '../lib/tilt-table';

interface Props {
  stars: SkyStar[];
  companions: Companion[];
  selected: string | null;
  neighbours: TerrainNeighbour[];
  onPick: (key: string | null) => void;
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** The way the phone is pointing, as a gaze: alpha round the compass, beta up from flat. */
type Orientation = { alpha: number | null; beta: number | null; gamma: number | null };
type Permission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Where the back of the phone points, as an azimuth and altitude in degrees. Worked out from the
 *  whole turn of the phone (alpha, beta and gamma together) and not alpha alone: held upright,
 *  alpha on its own flips half way round as the phone passes vertical, and the sky jumped to the
 *  other side of the horizon with it. */
export function phoneLook(alpha: number, beta: number, gamma: number): { az: number; alt: number } {
  const a = alpha * Math.PI / 180, b = beta * Math.PI / 180, g = gamma * Math.PI / 180;
  // The phone's back, (0, 0, -1) on the phone, turned by gamma, then beta, then alpha into east, north, up.
  const east = -Math.sin(g) * Math.cos(a) - Math.cos(g) * Math.sin(b) * Math.sin(a);
  const north = -Math.sin(g) * Math.sin(a) + Math.cos(g) * Math.sin(b) * Math.cos(a);
  const up = -Math.cos(g) * Math.cos(b);
  return { az: (Math.atan2(east, north) * 180 / Math.PI + 360) % 360, alt: Math.asin(Math.max(-1, Math.min(1, up))) * 180 / Math.PI };
}

/** The Constellation: the sky seen from the ground, swept with a finger, or by pointing the phone. */
export function MemoryPlanetariumCanvas({ stars, companions, selected, neighbours, onPick }: Props) {
  const heavens = useMemo(() => makeHeavens(stars, companions), [stars, companions]);
  const ref = useRef<HTMLCanvasElement>(null);
  const hits = useRef<TableHit[]>([]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const travel = useRef(0);
  const gaze = useRef({ ...SKY_HOME, targetFov: SKY_HOME.fov, idleSince: 0 });
  const aim = useRef<{ az: number; alt: number } | null>(null);
  /** Where the phone pointed when pointing was turned on, against where the sky was, so turning it
   *  on never jumps the view: the phone moves the sky from wherever it already was. */
  const offset = useRef<{ az: number; alt: number } | null>(null);
  const live = useRef({ heavens, selected, neighbours });
  live.current = { heavens, selected, neighbours };
  const [pointing, setPointing] = useState(false);
  const [pointNote, setPointNote] = useState('');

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
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      const g = gaze.current;
      if (aim.current) {
        // Eased toward where the phone points, the short way round, so a shaky hand does not jitter the sky.
        const turn = ((aim.current.az - g.az + 540) % 360) - 180;
        g.az = (g.az + turn * .12 + 360) % 360; g.alt += (aim.current.alt - g.alt) * .12;
      } else if (!still.matches && !pointers.current.size && now - g.idleSince > 4000) g.az = (g.az + .02) % 360;
      g.fov += (g.targetFov - g.fov) * .15;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const s = live.current;
      hits.current = paintHeavens(ctx, w, h, s.heavens, { az: g.az, alt: g.alt, fov: g.fov }, s.selected, s.neighbours, still.matches ? 0 : now);
    };
    frame = requestAnimationFrame(tick);
    const wheel = (e: WheelEvent) => { e.preventDefault(); const g = gaze.current; g.targetFov = clamp(g.targetFov * Math.exp(e.deltaY * .0015), FOV_MIN, FOV_MAX); g.idleSince = performance.now(); };
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => { cancelAnimationFrame(frame); canvas.removeEventListener('wheel', wheel); };
  }, []);

  useEffect(() => {
    if (!pointing) { aim.current = null; offset.current = null; return; }
    const listen = (e: DeviceOrientationEvent) => {
      const o = e as unknown as Orientation;
      if (o.alpha === null || o.beta === null) return;
      const look = phoneLook(o.alpha, o.beta, o.gamma ?? 0);
      const g = gaze.current;
      if (!offset.current) offset.current = { az: g.az - look.az, alt: g.alt - look.alt };
      const want = { az: (look.az + offset.current.az + 360) % 360, alt: clamp(look.alt + offset.current.alt, ALT_MIN, ALT_MAX) };
      // A little more smoothing on the raw reading, the short way round, so sensor noise does not shake the sky.
      const was = aim.current;
      aim.current = was ? { az: (was.az + (((want.az - was.az + 540) % 360) - 180) * .35 + 360) % 360, alt: was.alt + (want.alt - was.alt) * .35 } : want;
    };
    window.addEventListener('deviceorientation', listen);
    return () => window.removeEventListener('deviceorientation', listen);
  }, [pointing]);

  const togglePointing = async () => {
    if (pointing) { setPointing(false); setPointNote(''); return; }
    const Asker = (window as unknown as { DeviceOrientationEvent?: Permission }).DeviceOrientationEvent;
    if (!Asker) { setPointNote('This device cannot tell which way it is pointing.'); return; }
    try {
      if (typeof Asker.requestPermission === 'function' && (await Asker.requestPermission()) !== 'granted') {
        setPointNote('Pointing needs motion access. Dragging still works.'); return;
      }
    } catch { setPointNote('Pointing needs motion access. Dragging still works.'); return; }
    setPointing(true); setPointNote('Move the phone to look around.');
    // If nothing has arrived after a moment, the phone has no sensor to give.
    window.setTimeout(() => { if (!aim.current) setPointNote('No motion sensor answered. Dragging still works.'); }, 1500);
  };

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => { const b = e.currentTarget.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, point(e));
    travel.current = pointers.current.size === 1 ? 0 : Infinity;
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const after = point(e), g = gaze.current, h = e.currentTarget.clientHeight || 1;
    pointers.current.set(e.pointerId, after);
    travel.current += Math.hypot(after.x - before.x, after.y - before.y);
    g.idleSince = performance.now();
    if (pointers.current.size === 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1];
      const ratio = Math.hypot(after.x - other.x, after.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
      g.targetFov = clamp(g.targetFov / ratio, FOV_MIN, FOV_MAX); g.fov = clamp(g.fov / ratio, FOV_MIN, FOV_MAX);
    } else if (pointers.current.size === 1 && !aim.current) {
      // The sky follows the finger: drag right and the sky moves right, so you turn left.
      const degPerPx = g.fov / h;
      g.az = (g.az - (after.x - before.x) * degPerPx + 360) % 360;
      g.alt = clamp(g.alt + (after.y - before.y) * degPerPx, ALT_MIN, ALT_MAX);
    }
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size || travel.current >= 7) return;
    const p = point(e), reach = e.pointerType === 'touch' ? 16 : 7;
    let best: TableHit | null = null, nearest = Infinity;
    for (const hit of hits.current) { const d = Math.hypot(p.x - hit.x, p.y - hit.y); if (d <= hit.radius + reach && d <= nearest) { best = hit; nearest = d; } }
    onPick(best?.key ?? null);
  };
  const keyboard = (e: React.KeyboardEvent) => {
    const g = gaze.current;
    if (e.key === 'Escape') { onPick(null); return; }
    if (e.key === 'Home') Object.assign(g, SKY_HOME, { targetFov: SKY_HOME.fov });
    else if (e.key === 'ArrowLeft') g.az = (g.az - 10 + 360) % 360;
    else if (e.key === 'ArrowRight') g.az = (g.az + 10) % 360;
    else if (e.key === 'ArrowUp') g.alt = clamp(g.alt + 8, ALT_MIN, ALT_MAX);
    else if (e.key === 'ArrowDown') g.alt = clamp(g.alt - 8, ALT_MIN, ALT_MAX);
    else if (e.key === '+' || e.key === '=') g.targetFov = clamp(g.targetFov / 1.25, FOV_MIN, FOV_MAX);
    else if (e.key === '-') g.targetFov = clamp(g.targetFov * 1.25, FOV_MIN, FOV_MAX);
    else return;
    g.idleSince = performance.now(); e.preventDefault();
  };
  return (
    <>
      <canvas ref={ref}
        className="absolute inset-0 w-full h-full touch-none cursor-grab active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
        tabIndex={0} role="img"
        aria-label={`Constellation, ${stars.length} memories as a sky seen from the ground. Arrow keys look around. Plus and minus zoom. Home looks back to the start.`}
        onKeyDown={keyboard} onPointerDown={down} onPointerMove={move} onPointerUp={up}
        onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
        onPointerCancel={e => { pointers.current.delete(e.pointerId); travel.current = Infinity; }} />
      {/* Down on the ground in the corner, where there are no stars to cover. */}
      <div className="absolute bottom-2 right-2 flex flex-col-reverse items-end gap-1 pointer-events-none">
        <button type="button" onClick={togglePointing} aria-pressed={pointing}
          className="pointer-events-auto rounded-full px-3 py-1 text-xs border backdrop-blur"
          style={{ background: pointing ? 'rgba(233,228,255,.22)' : 'rgba(10,12,22,.6)', borderColor: 'rgba(233,228,255,.35)', color: '#efeaff' }}>
          {pointing ? 'Stop pointing' : 'Point phone'}
        </button>
        {pointNote ? <span className="text-[11px] px-2 py-0.5 rounded" style={{ background: 'rgba(10,12,22,.6)', color: '#d9d4ee' }}>{pointNote}</span> : null}
      </div>
    </>
  );
}
