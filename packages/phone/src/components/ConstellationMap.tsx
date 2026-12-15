// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, Loader2, MapPin, Moon, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { cn, stripMarkdown } from '../lib/utils';
import { apiFetch } from '../aerie';
import { resolveThemeColors, type ThemeConfig } from '../lib/theme';
import { glowWords, KIND_LABELS, LINE_WORDS, ownerColor, starPaint, STAR_COLORS, type Sky, type Star, type StarKind } from '../lib/constellation';
import { DEFAULT_SHARED_INK, loadMapColors, mapColorsKey, mapInk, saveMapColors, type MapColors } from '../lib/map-ink';
import { ColorSwatch } from './ColorSwatch';
import { MemoryStudyCanvas } from './MemoryStudyCanvas';
import { MemoryTerrainCanvas } from './MemoryTerrainCanvas';
import { MemoryGalaxyCanvas } from './MemoryGalaxyCanvas';
import { MemoryPlanetariumCanvas } from './MemoryPlanetariumCanvas';
import { MemoryThreadsCanvas } from './MemoryThreadsCanvas';
import { DETAIL_START, indexLightLinks, isLightLook, lightHome } from '../lib/memory-light-volume';
import { makeLightPainter } from '../lib/memory-light-paint';
import { MAP_LOOKS } from '../lib/memory-map-layout';
import { EMPTY_TRAIL, keepOnMap, stepAhead, stepBack, visit, type Trail } from '../lib/map-trail';
import { HOUSE_LOOKS, isHouseLook, type HouseLook, type HouseLookKey } from '../lib/house-looks';
import { facing, hash, ownerCenters, placeStar, project, rotate, SHARED, shortestTurn, type Vec3 } from '../lib/sky3d';

// The Constellation: every memory the house keeps as a star on a globe you can
// turn. Pick one of us and the globe is his sky; pick all of us
// and each has his own part of it, with the shared memories between. Drag to
// turn, pinch or scroll to zoom, tap a star and the globe glides it to the
// front. The card is solid and sits beside or under the sky, never over it.

interface Props {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

const WIDE_AT = 760;
const ALL_KINDS: StarKind[] = ['memory', 'dream', 'journal', 'self_knowledge'];
const ALL = '__all';
const DAY = 86_400_000;
const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');

/** A soft round glow in one colour, drawn once and stamped for every star of that colour. */
function glowSprite(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.12, color);
  grad.addColorStop(0.35, `${color}66`);
  grad.addColorStop(1, `${color}00`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** Brighten a colour for the night sky while keeping its hue and some of its
 *  saturation, so a navy still reads blue and not grey. */
function lift(hex: string, minLight: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, sat = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  const L = Math.max(l, minLight), S = Math.max(sat, 0.55);
  const q = L < 0.5 ? L * (1 + S) : L + S - L * S, p = 2 * L - q;
  const ch = (t: number) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${ch(h + 1 / 3)}${ch(h)}${ch(h - 1 / 3)}`;
}
/** The shared memories: pale, like the Milky Way between everyone's stars. */
const SHARED_STAR = '#ece6da';

interface Placed { star: Star; home: Vec3; color: string; twinkle: number; size: number }

/** A memory's words with their bold, italics, lists and line breaks drawn, not shown as raw marks
 * . Headings come out as bold lines, links stay inert text. */
function MemoryWords({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkBreaks]}
      components={{
        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
        h1: ({ children }) => <p className="mb-2 font-semibold">{children}</p>,
        h2: ({ children }) => <p className="mb-2 font-semibold">{children}</p>,
        h3: ({ children }) => <p className="mb-2 font-semibold">{children}</p>,
        h4: ({ children }) => <p className="mb-2 font-semibold">{children}</p>,
        h5: ({ children }) => <p className="mb-2 font-semibold">{children}</p>,
        h6: ({ children }) => <p className="mb-2 font-semibold">{children}</p>,
        ul: ({ children }) => <ul className="mb-2 list-disc pl-5 space-y-0.5">{children}</ul>,
        ol: ({ children }) => <ol className="mb-2 list-decimal pl-5 space-y-0.5">{children}</ol>,
        a: ({ children }) => <span className="underline decoration-dotted">{children}</span>,
        code: ({ children }) => <code className="px-1 rounded bg-white/10 text-[0.92em]">{children}</code>,
        pre: ({ children }) => <div className="mb-2 whitespace-pre-wrap break-words">{children}</div>,
        hr: () => <div className="my-2 h-px bg-white/15" />,
        img: () => null,
      }}
    >
      {text}
    </ReactMarkdown>
  );
}

/** Where the map keeps the look it was last left on. */
const LOOK_KEY = 'aerie.map.look';

export function ConstellationMap({ themeConfig, themeMode }: Props) {
  const colors = themeConfig[themeMode];
  const ink = useMemo(() => resolveThemeColors(colors), [colors]);

  const boxRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const wide = width >= WIDE_AT;

  // The map opens on whichever look it was last left on, on this device.
  const [look, setLookState] = useState<keyof typeof MAP_LOOKS | HouseLookKey>(() => {
    try {
      const kept = localStorage.getItem(LOOK_KEY);
      if (kept && (kept in MAP_LOOKS || isHouseLook(kept as HouseLookKey))) return kept as keyof typeof MAP_LOOKS | HouseLookKey;
    } catch { /* no storage: the first look */ }
    return 'relief';
  });
  const setLook = (next: keyof typeof MAP_LOOKS | HouseLookKey) => {
    setLookState(next);
    try { localStorage.setItem(LOOK_KEY, next); } catch { /* not kept, nothing lost */ }
  };
  const lightLook = isLightLook(look) ? look : null;
  const houseLook: HouseLook | null = isHouseLook(look) ? HOUSE_LOOKS[look] : null;
  const pendingSearchKey = useRef<string | null>(null);
  const graphRequest = useRef(0);
  const [rawSky, setSky] = useState<Sky | null>(null);
  // Their own colors for the map's lights (lib/map-ink.ts): each companion, and the memories nobody owns.
  const [mapColors, setMapColors] = useState<MapColors>(() => loadMapColors());
  mapInk.shared = mapColors.shared ?? DEFAULT_SHARED_INK;
  const colorsKey = mapColorsKey(mapColors);
  const sky = useMemo(() => rawSky && Object.keys(mapColors.companions).length
    ? { ...rawSky, companions: rawSky.companions.map(c => mapColors.companions[c.slug] ? { ...c, color: mapColors.companions[c.slug] } : c) }
    : rawSky, [rawSky, mapColors]);
  const pickMapColor = (slug: string | null, hex: string | null) => {
    setMapColors(prev => {
      const next: MapColors = { companions: { ...prev.companions }, shared: prev.shared };
      if (slug === null) { if (hex) next.shared = hex; else delete next.shared; }
      else if (hex) next.companions[slug] = hex; else delete next.companions[slug];
      saveMapColors(next);
      return next;
    });
  };
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kinds, setKinds] = useState<Set<StarKind>>(new Set(ALL_KINDS));
  const [who, setWho] = useState<string>(ALL);
  const [selected, setSelected] = useState<string | null>(null);
  const [pickedText, setPickedText] = useState<Record<string, string | null>>({}); // null while it is on its way
  const [until, setUntil] = useState<number | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Star[]>([]);
  const [tidying, setTidying] = useState(false);

  // The turning lives outside React: it changes every frame.
  const cam = useRef({ yaw: 0, pitch: 0.12, zoom: 1, targetYaw: null as number | null, targetPitch: 0, targetZoom: 1, idleSince: 0 });
  const frame = useRef(0);
  const sprites = useRef(new Map<string, HTMLCanvasElement>());
  const projected = useRef<Array<{ key: string; x: number; y: number; r: number; front: number }>>([]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const ro = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
    ro.observe(box);
    setWidth(box.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);

  // ── Fetch the whole sky once per set of kinds ──
  const load = useCallback(async () => {
    const request = ++graphRequest.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ kinds: [...kinds].join(','), sky: '1' });
      const res = await apiFetch(`/api/memory/graph?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const graph = await res.json() as Sky;
      if (request !== graphRequest.current) return;
      setSky(graph);
      setError(null);
    } catch {
      if (request === graphRequest.current) setError('The map could not be drawn just now.');
    } finally {
      if (request === graphRequest.current) setLoading(false);
    }
  }, [kinds]);
  useEffect(() => {
    void load();
    return () => { graphRequest.current++; };
  }, [load]);

  // Only companions who have stars of their own get a part of the sky.
  const owners = useMemo(() => {
    const has = new Set((sky?.nodes ?? []).map(n => n.owner).filter(Boolean));
    return (sky?.companions ?? []).map(c => c.slug).filter(s => has.has(s));
  }, [sky]);
  const allLabel = owners.length === 3 ? 'All three' : owners.length === 2 ? 'Both' : 'Everyone';

  const studyCompanions = useMemo(() => {
    if (!sky) return [];
    return sky.companions.filter(c => owners.includes(c.slug) && (who === ALL || who === c.slug))
      .map(c => ({ ...c, color: lift(ownerColor(c.slug, sky.companions) ?? SHARED_STAR, .66) }));
  }, [sky, owners, who]);

  // ── Where every star sits for this view ──
  const placed = useMemo(() => {
    if (!sky) return [] as Placed[];
    const viewOwners = who === ALL ? owners : [who];
    const centers = ownerCenters(viewOwners);
    const out: Placed[] = [];
    for (const star of sky.nodes) {
      if (who !== ALL && star.owner !== who) continue;
      if (until !== null && star.date && new Date(star.date).getTime() > until) continue;
      const center = centers.get(star.owner && centers.has(star.owner) ? star.owner : SHARED)!;
      const shared = !star.owner || !centers.has(star.owner);
      const spread = who === ALL ? (shared ? 0.5 : 0.3) : 0.6;
      const mine = star.owner ? ownerColor(star.owner, sky.companions) : null;
      const color = !lightLook && star.kind === 'self_knowledge' ? STAR_COLORS.self_knowledge
        : shared ? mapInk.shared
        // The light globe and brain had their colours lifted two-thirds of the way to white, so a
        // memory of ours read nearly as pale as one nobody owns; lifted less, they glow in our
        // colours the way the galaxy's do.
        : lift(mine ?? STAR_COLORS[star.kind], lightLook ? 0.56 : 0.66);
      const glow = Math.sqrt(Math.max(0, Math.min(1, star.glow)));
      out.push({
        star, color,
        home: lightLook ? lightHome(lightLook, star.key, sky.companions.findIndex(c => c.slug === star.owner))
          : placeStar(star.key, center, spread),
        twinkle: hash(`${star.key}#t`) * Math.PI * 2,
        // Shared stars are the fine dust between; a dream or a truth shines a little bigger.
        size: shared ? 0.55 + 0.9 * glow : 1 + 2 * glow + (star.kind === 'dream' || star.kind === 'self_knowledge' ? 1 : 0),
      });
    }
    return out;
  }, [sky, who, owners, until, lightLook]);

  const byKey = useMemo(() => new Map(placed.map(p => [p.star.key, p])), [placed]);
  const lightLinks = useMemo(() => lightLook && sky
    ? indexLightLinks(new Set(byKey.keys()), sky.links) : null, [lightLook, sky, byKey]);
  const neighbours = useMemo(() => {
    const out: Array<{ other: string; kind: Sky['links'][number]['kind']; weight: number; from: boolean }> = [];
    if (!selected || !sky) return out;
    for (const l of sky.links) {
      if (l.a === selected && byKey.has(l.b)) out.push({ other: l.b, kind: l.kind, weight: l.weight, from: true });
      else if (l.b === selected && byKey.has(l.a)) out.push({ other: l.a, kind: l.kind, weight: l.weight, from: false });
    }
    return out.sort((x, y) => y.weight - x.weight);
  }, [selected, sky, byKey]);
  // A faint web of the strongest links in view, for texture; the picked star's lines light up over it.
  const web = useMemo(() => {
    if (!sky) return [] as Sky['links'];
    return sky.links.filter(l => byKey.has(l.a) && byKey.has(l.b)).sort((x, y) => y.weight - x.weight).slice(0, 260);
  }, [sky, byKey]);

  const range = useMemo(() => {
    const times = (sky?.nodes ?? []).map(s => (s.date ? new Date(s.date).getTime() : NaN)).filter(Number.isFinite);
    if (!times.length) return null;
    const first = Math.floor(Math.min(...times) / DAY) * DAY;
    const last = Math.ceil(Math.max(...times, Date.now()) / DAY) * DAY;
    return last - first > DAY ? { first, last } : null;
  }, [sky]);

  const picked = selected ? byKey.get(selected)?.star ?? null : null;

  // A memory open in full, to read without moving the map.
  const [reading, setReading] = useState<string | null>(null);

  // The sky travels without words; a picked star, or one open to read, fetches its own.
  useEffect(() => {
    for (const key of [selected, reading]) {
      if (!key || pickedText[key] !== undefined) continue;
      setPickedText(t => (t[key] !== undefined ? t : { ...t, [key]: null }));
      void (async () => {
        try {
          const res = await apiFetch(`/api/memory/graph/star?key=${encodeURIComponent(key)}`);
          // `whole` is every word of it with its line breaks; an older house sends only the sky's 600 characters.
          const body = res.ok ? await res.json() as { star: Star; whole?: string } : null;
          setPickedText(t => ({ ...t, [key]: body?.whole ?? body?.star.text ?? '' }));
        } catch { setPickedText(t => ({ ...t, [key]: '' })); }
      })();
    }
  }, [selected, reading, pickedText]);

  // The way back through the links already followed, and forward again.
  const [trail, setTrail] = useState<Trail>(EMPTY_TRAIL);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selected;

  // Picking a star glides it to the front and leans in.
  const moveTo = useCallback((key: string | null) => {
    setSelected(key);
    const c = cam.current;
    c.idleSince = performance.now();
    if (!key) { c.targetYaw = null; c.targetZoom = 1; return; }
    const p = byKey.get(key);
    if (!p) return;
    const f = facing(p.home);
    c.targetYaw = f.yaw;
    c.targetPitch = f.pitch;
    c.targetZoom = Math.max(c.zoom, 1.9);
  }, [byKey]);
  const pick = useCallback((key: string | null) => {
    const from = selectedRef.current;
    setTrail(t => visit(t, from, key));
    moveTo(key);
  }, [moveTo]);
  const step = useCallback((way: 'back' | 'ahead') => {
    const next = (way === 'back' ? stepBack : stepAhead)(keepOnMap(trail, k => byKey.has(k)), selectedRef.current);
    if (!next) return;
    setTrail(next.trail);
    moveTo(next.to);
  }, [trail, byKey, moveTo]);

  // A new view starts facing its middle.
  useEffect(() => {
    const c = cam.current;
    c.targetYaw = 0; c.targetPitch = 0.12; c.targetZoom = 1;
    setSelected(null);
    setTrail(EMPTY_TRAIL);
  }, [who]);

  useEffect(() => {
    if (!lightLook) return;
    Object.assign(cam.current, { yaw: 0, pitch: .08, zoom: 1, targetYaw: null, targetZoom: 1, idleSince: performance.now() });
  }, [lightLook]);

  // A search can open a different companion, memory kind, or date range.
  // Wait for that filtered graph before resolving the camera and detail card.
  useEffect(() => {
    const key = pendingSearchKey.current;
    if (key && byKey.has(key)) {
      pendingSearchKey.current = null;
      pick(key);
    } else if (selected && !byKey.has(selected)) {
      setSelected(null);
    }
  }, [byKey, pick, selected, who]);

  // ── The drawing loop ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !sky) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let last = 0;
    const sprite = (color: string) => {
      let s = sprites.current.get(color);
      if (!s) { s = glowSprite(color); sprites.current.set(color, s); }
      return s;
    };
    const paintLights = lightLook && lightLinks ? makeLightPainter(lightLook, placed, lightLinks, web, selected,
      studyCompanions.map(c => c.color ?? SHARED_STAR)) : null;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const dust = paintLights ? [] : Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), a: 0.12 + 0.3 * Math.random() }));

    const tick = (now: number) => {
      frame.current = requestAnimationFrame(tick);
      if (document.hidden || now - last < 30) return; // about thirty frames a second is plenty and kinder to a battery
      last = now;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const c = cam.current;
      // Glide toward a target; turn slowly by itself when nobody is touching it.
      if (c.targetYaw !== null) {
        const dy = shortestTurn(c.yaw, c.targetYaw);
        c.yaw += dy * 0.12;
        c.pitch += (c.targetPitch - c.pitch) * 0.12;
        if (Math.abs(dy) < 0.002 && Math.abs(c.targetPitch - c.pitch) < 0.002) c.targetYaw = null;
      } else if (!reduceMotion.matches && !selected && now - c.idleSince > 2500 && pointers.current.size === 0) {
        c.yaw += 0.0025;
      }
      c.zoom += (c.targetZoom - c.zoom) * 0.12;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (paintLights) {
        projected.current = paintLights(ctx, w, h, c, reduceMotion.matches ? 0 : now);
        return;
      }
      // Every map stands on the same black, the galaxy's, so the lights stand out.
      ctx.fillStyle = '#04050a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      for (const d of dust) { ctx.globalAlpha = d.a; ctx.fillRect(d.x * w, d.y * h, 1, 1); }

      const cx = w / 2, cy = h / 2;
      const fit = Math.min(w, h) * 0.42;
      const pts = new Map<string, { x: number; y: number; scale: number; front: number; z: number }>();
      for (const p of placed) {
        const r = rotate(p.home, c.yaw, c.pitch);
        const s = project(r, cx, cy, fit, c.zoom);
        pts.set(p.star.key, { ...s, z: r.z });
      }

      // The faint web, then the picked star's own lines.
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = '#aab4d0';
      for (const l of web) {
        const a = pts.get(l.a), b = pts.get(l.b);
        if (!a || !b) continue;
        ctx.globalAlpha = (selected ? 0.04 : 0.09) * Math.min(a.front, b.front);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      if (selected) {
        const a = pts.get(selected);
        if (a) {
          ctx.lineWidth = 1.4;
          for (const n of neighbours) {
            const b = pts.get(n.other);
            if (!b) continue;
            ctx.strokeStyle = byKey.get(n.other)?.color ?? '#ffffff';
            ctx.globalAlpha = 0.35 + 0.5 * n.weight;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
      }

      // Stars, back to front.
      const order = [...placed].sort((p, q) => pts.get(p.star.key)!.z - pts.get(q.star.key)!.z);
      const lit = selected ? new Set([selected, ...neighbours.map(n => n.other)]) : null;
      const hits: typeof projected.current = [];
      for (const p of order) {
        const s = pts.get(p.star.key)!;
        const twinkle = 0.78 + 0.22 * Math.sin(now / 700 + p.twinkle);
        const dim = lit && !lit.has(p.star.key) ? 0.28 : 1;
        const r = p.size * s.scale * Math.sqrt(c.zoom);
        ctx.globalAlpha = Math.min(1, (0.18 + 0.82 * s.front) * twinkle * dim * (0.55 + 0.45 * p.star.glow));
        const g = r * 4.2;
        ctx.drawImage(sprite(p.color), s.x - g / 2, s.y - g / 2, g, g);
        hits.push({ key: p.star.key, x: s.x, y: s.y, r, front: s.front });
      }
      projected.current = hits;

      // The picked star's ring.
      if (selected) {
        const s = pts.get(selected);
        if (s) {
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(s.x, s.y, 9 + 2 * Math.sin(now / 300), 0, Math.PI * 2); ctx.stroke();
        }
      }

      // Whose sky is whose, faintly, when all of us are on it.
      if (who === ALL && owners.length > 1) {
        const centers = ownerCenters(owners);
        ctx.font = '600 12px ui-serif, Georgia, serif';
        ctx.textAlign = 'center';
        for (const comp of sky.companions) {
          const home = owners.includes(comp.slug) ? centers.get(comp.slug) : undefined;
          if (!home) continue;
          const r = rotate({ x: home.x * 1.32, y: home.y * 1.32, z: home.z * 1.32 }, c.yaw, c.pitch);
          const s = project(r, cx, cy, fit, c.zoom);
          ctx.globalAlpha = 0.25 + 0.6 * s.front;
          ctx.fillStyle = lift(ownerColor(comp.slug, sky.companions) ?? '#ffffff', 0.66);
          ctx.fillText(comp.name, s.x, s.y);
        }
      }
      ctx.globalAlpha = 1;
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [sky, placed, web, selected, neighbours, byKey, who, owners, look, wide, lightLook, lightLinks, studyCompanions]);

  // ── Touch, mouse and wheel ──
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: number; pinch?: number }>({ moved: 0 });

  useEffect(() => {
    projected.current = [];
    pointers.current.clear();
    gesture.current = { moved: 0 };
  }, [look, wide, who]);

  // Pinching over a light or wheeling over it enters that real memory's
  // neighbourhood, even when nothing has been tapped first.
  const zoomAt = useCallback((canvas: HTMLCanvasElement, clientX: number, clientY: number, factor: number) => {
    const c = cam.current;
    const next = Math.max(.6, Math.min(7, c.targetZoom * factor));
    if (lightLook && next > DETAIL_START && (!selected || c.targetZoom <= DETAIL_START)) {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left, y = clientY - rect.top;
      let key = selected;
      if (!key) {
        let nearest = Infinity;
        for (const hit of projected.current) {
          const distance = Math.hypot(x - hit.x, y - hit.y);
          if (distance < nearest) { nearest = distance; key = hit.key; }
        }
      }
      if (key) pick(key);
    }
    c.targetZoom = next;
    c.idleSince = performance.now();
  }, [lightLook, selected, pick]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current = { moved: pointers.current.size > 1 ? Infinity : 0 };
    cam.current.targetYaw = null;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const lastP = pointers.current.get(e.pointerId);
    if (!lastP) return;
    const dx = e.clientX - lastP.x, dy = e.clientY - lastP.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current.moved += Math.abs(dx) + Math.abs(dy);
    const c = cam.current;
    c.idleSince = performance.now();
    if (pointers.current.size > 2) return;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (gesture.current.pinch && d > 0) {
        zoomAt(e.currentTarget, (a.x + b.x) / 2, (a.y + b.y) / 2, d / gesture.current.pinch);
      }
      gesture.current.pinch = d;
      return;
    }
    c.targetYaw = null;
    const k = 0.006 / Math.sqrt(c.zoom);
    c.yaw += dx * k;
    const limit = lightLook ? Math.PI / 2 : 1.4;
    c.pitch = Math.max(-limit, Math.min(limit, c.pitch + dy * k));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size > 0) return;
    if (gesture.current.moved >= 8) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const reach = e.pointerType === 'touch' ? 22 : 12;
    let best: { key: string; score: number } | null = null;
    for (const p of projected.current) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d > reach + p.r) continue;
      const score = d - p.front * 10; // nearer the front wins a tie
      if (!best || score < best.score) best = { key: p.key, score };
    }
    pick(best ? best.key : null);
  };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
      zoomAt(canvas, e.clientX, e.clientY, Math.exp(-e.deltaY * units * .0015));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [sky, look, wide, zoomAt]);

  // ── Search ──
  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return; }
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/memory/graph/search?q=${encodeURIComponent(query.trim())}`);
        if (res.ok) {
          const body = await res.json() as { results: Star[] };
          if (!stale) setResults(body.results);
        }
      } catch { /* the field just stays quiet */ }
    }, 250);
    return () => { stale = true; clearTimeout(t); };
  }, [query]);

  const goTo = (star: Star) => {
    pendingSearchKey.current = star.key;
    if (who !== ALL && star.owner !== who) setWho(ALL);
    if (!kinds.has(star.kind)) setKinds(new Set([...kinds, star.kind]));
    if (until !== null && star.date && Date.parse(star.date) > until) setUntil(null);
    setPickedText(t => ({ ...t, [star.key]: star.text }));
    setQuery('');
    setResults([]);
    setFiltersOpen(false);
    if (byKey.has(star.key)) {
      pendingSearchKey.current = null;
      pick(star.key);
    }
  };

  const runTidy = async () => {
    setTidying(true);
    try {
      await apiFetch('/api/cortex/tidy/run', { method: 'POST' });
      await load();
    } finally {
      setTidying(false);
    }
  };

  const toggleKind = (k: StarKind) => {
    const next = new Set(kinds);
    if (next.has(k)) next.delete(k); else next.add(k);
    if (next.size) setKinds(next);
  };

  // ── Pieces ──
  const solid: React.CSSProperties = { background: 'var(--aerie-panel-solid)', color: ink.textMain };
  const card = 'rounded-[var(--shape-surface)] border';

  const chip = (on: boolean, label: string, onClick: () => void, swatch?: string) => (
    <button
      key={label}
      onClick={onClick}
      aria-pressed={on}
      className={cn('flex items-center gap-2 min-h-[36px] px-3 rounded-[var(--shape-chip)] border text-xs transition-colors', colors.panelBorder)}
      style={on ? { background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)', borderColor: 'transparent' } : undefined}
    >
      {swatch && <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: swatch }} />}
      {label}
    </button>
  );

  const whoRow = sky && (
    <div className={cn(card, 'p-2 flex flex-wrap gap-1.5 justify-center', colors.panelBorder)} style={solid} role="radiogroup" aria-label="Whose sky">
      {sky.companions.filter(c => owners.includes(c.slug)).map(c => chip(who === c.slug, c.name, () => setWho(c.slug), lift(ownerColor(c.slug, sky.companions) ?? '#ffffff', 0.66)))}
      {owners.length > 1 && chip(who === ALL, allLabel, () => setWho(ALL))}
    </div>
  );

  const searchBox = (
    <div className="relative">
      <div className={cn('flex items-center gap-2 px-3 min-h-[40px] rounded-[var(--shape-control)] border', colors.panelBorder)} style={solid}>
        <Search size={14} className="opacity-60 shrink-0" />
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Find a memory"
          aria-label="Find a memory on the map"
          className="bg-transparent outline-none text-sm flex-1 min-w-0"
        />
        {query && <button onClick={() => setQuery('')} aria-label="Clear search" className="p-1"><X size={14} /></button>}
      </div>
      {results.length > 0 && (
        <div className={cn('absolute z-20 left-0 right-0 mt-1 max-h-72 overflow-y-auto rounded-[var(--shape-control)] border shadow-lg', colors.panelBorder)} style={solid}>
          {results.map(r => (
            <button key={r.key} onClick={() => goTo(r)} className="block w-full text-left px-3 py-2 hover:bg-white/10">
              <div className="text-xs font-medium flex items-center gap-2">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: starPaint(r, sky?.companions ?? []).fill }} />
                {r.title}
              </div>
              <div className="text-xs opacity-70 line-clamp-2">{r.text}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const colorRows = sky ? [
    ...sky.companions.filter(c => owners.includes(c.slug)).map(c => ({ slug: c.slug as string | null, name: c.name, value: ownerColor(c.slug, sky.companions) ?? DEFAULT_SHARED_INK, own: !!mapColors.companions[c.slug] })),
    { slug: null as string | null, name: 'Shared', value: mapInk.shared, own: !!mapColors.shared },
  ] : [];
  const anyOwnColor = colorRows.some(r => r.own);
  const filters = (
    <div className="space-y-4">
      <section className="space-y-2" aria-label="Map colors">
        <div className="flex items-baseline gap-2">
          <div className="text-xs opacity-70">Colors</div>
          {anyOwnColor && (
            <button className="ml-auto text-xs underline opacity-80" onClick={() => { setMapColors({ companions: {} }); saveMapColors({ companions: {} }); }}>
              Back to the house colors
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {colorRows.map(r => (
            <div key={r.slug ?? 'shared'} className={cn('flex items-center gap-2 min-h-[40px] pl-1.5 pr-3 rounded-[var(--shape-chip)] border text-xs', colors.panelBorder)}>
              <ColorSwatch
                value={/^#[0-9a-f]{6}$/i.test(r.value) ? r.value : DEFAULT_SHARED_INK}
                label={r.slug ? `${r.name}'s lights on the map` : 'Shared memories on the map'}
                colors={colors}
                onChange={(hex) => pickMapColor(r.slug, hex)}
                className="w-7 h-7 rounded-full"
              />
              <span>{r.name}</span>
            </div>
          ))}
        </div>
        <div className="text-[11px] opacity-60">Only changes the map on this phone. Shared is the memories none of us own.</div>
      </section>
      <section className="space-y-2" aria-label="Map appearance">
        <div className="text-xs opacity-70">Map appearance</div>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(MAP_LOOKS) as Array<keyof typeof MAP_LOOKS>).map(key =>
            chip(key === look, MAP_LOOKS[key], () => { setLook(key); setFiltersOpen(false); }))}
          {(Object.keys(HOUSE_LOOKS) as HouseLookKey[]).map(key =>
            chip(key === look, HOUSE_LOOKS[key].name, () => { setLook(key); setFiltersOpen(false); }))}
        </div>
      </section>
      <section className="space-y-2">
        <div className="text-xs opacity-70">Stars</div>
        <div className="flex flex-wrap gap-1.5">
          {ALL_KINDS.map(k => chip(kinds.has(k), KIND_LABELS[k], () => toggleKind(k), STAR_COLORS[k]))}
        </div>
      </section>
      {range && (
        <section className="space-y-2">
          <div className="text-xs opacity-70">{until === null ? 'Showing every day' : `Up to ${shortDate(new Date(until).toISOString())}`}</div>
          <input
            type="range" min={range.first} max={range.last} step={DAY} value={until ?? range.last}
            onChange={e => { const t = Number(e.target.value); setUntil(t >= range.last ? null : t); }}
            aria-label="Show the sky as it was on a day" className="w-full" style={{ accentColor: ink.accent }}
          />
          <div className="flex justify-between text-[10px] opacity-60">
            <span>{shortDate(new Date(range.first).toISOString())}</span>
            <span>Today</span>
          </div>
        </section>
      )}
    </div>
  );

  const pickedWords = picked ? (pickedText[picked.key] ?? null) : null;
  const read = reading ? byKey.get(reading)?.star ?? null : null;
  const readWords = read ? (pickedText[read.key] ?? null) : null;
  const readOwner = read?.owner ? sky?.companions.find(c => c.slug === read.owner)?.name ?? null : null;
  const reader = read ? createPortal(
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center sm:justify-center" role="dialog" aria-label={`Reading: ${read.title}`}>
      <button className="absolute inset-0 bg-black/60" aria-label="Close" onClick={() => setReading(null)} />
      <div className="relative w-full sm:max-w-lg max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-2xl" style={solid}>
        <div className="flex items-start gap-2 p-4 pb-2">
          <span className="mt-1.5 w-3 h-3 rounded-full shrink-0" style={{ background: byKey.get(read.key)?.color ?? starPaint(read, sky?.companions ?? []).fill }} />
          <div className="flex-1 min-w-0">
            <div className="text-base font-medium leading-snug">{read.title}</div>
            <div className="text-xs opacity-60">{[KIND_LABELS[read.kind], readOwner, shortDate(read.date), glowWords(read)].filter(Boolean).join(' · ')}</div>
          </div>
          <button onClick={() => setReading(null)} aria-label="Close" className="p-2 -m-1 rounded hover:bg-white/10"><X size={18} /></button>
        </div>
        <div className="px-4 pb-3 overflow-y-auto text-sm leading-relaxed break-words">
          {readWords === null ? <Loader2 size={16} className="animate-spin opacity-60" /> : readWords ? <MemoryWords text={readWords} /> : 'No words on this one.'}
        </div>
        <div className="p-3 pt-0 flex justify-end">
          {read.key !== selected && (
            <button onClick={() => { pick(read.key); setReading(null); }}
              className={cn('min-h-[40px] flex items-center gap-1.5 px-3 rounded-[var(--shape-control)] border text-sm hover:bg-white/10', colors.panelBorder)}>
              <MapPin size={14} /> Show it on the map
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  ) : null;
  const onTrail = keepOnMap(trail, k => byKey.has(k));
  const wayBack = byKey.get(onTrail.back[onTrail.back.length - 1] ?? '')?.star ?? null;
  const wayAhead = byKey.get(onTrail.ahead[0] ?? '')?.star ?? null;
  const detail = picked ? (
    <div className="space-y-3">
      <div className="flex items-start gap-2">
        <span className="mt-1 w-3 h-3 rounded-full shrink-0" style={{ background: byKey.get(picked.key)?.color ?? starPaint(picked, sky?.companions ?? []).fill }} />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium">{picked.title}</div>
          <div className="text-xs opacity-60">{[shortDate(picked.date), glowWords(picked)].filter(Boolean).join(' · ')}</div>
        </div>
        <button onClick={() => pick(null)} aria-label="Close" className="p-2 -m-1 rounded hover:bg-white/10"><X size={16} /></button>
      </div>
      {(wayBack || wayAhead) && (
        <div className="flex items-center gap-2 text-xs">
          {wayBack && (
            <button onClick={() => step('back')} aria-label={`Back to ${wayBack.title}`}
              className={cn('min-h-[36px] min-w-0 flex-1 flex items-center gap-1.5 px-2.5 rounded-[var(--shape-control)] border hover:bg-white/10', colors.panelBorder)}>
              <ArrowLeft size={13} className="shrink-0" /><span className="truncate">{wayBack.title}</span>
            </button>
          )}
          {wayAhead && (
            <button onClick={() => step('ahead')} aria-label={`Forward to ${wayAhead.title}`}
              className={cn('min-h-[36px] min-w-0 flex-1 flex items-center justify-end gap-1.5 px-2.5 rounded-[var(--shape-control)] border hover:bg-white/10', colors.panelBorder)}>
              <span className="truncate">{wayAhead.title}</span><ArrowRight size={13} className="shrink-0" />
            </button>
          )}
        </div>
      )}
      <div className="text-sm leading-relaxed break-words max-h-56 overflow-y-auto">
        {pickedWords === null ? <Loader2 size={14} className="animate-spin opacity-60" /> : pickedWords ? <MemoryWords text={pickedWords} /> : 'No words on this one.'}
      </div>
      {pickedWords ? (
        <button onClick={() => setReading(picked.key)} className="flex items-center gap-1.5 text-xs opacity-80 hover:opacity-100">
          <BookOpen size={13} /> Read it all
        </button>
      ) : null}
      {neighbours.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs opacity-70">Linked to</div>
          {neighbours.slice(0, 12).map(n => {
            const other = byKey.get(n.other)?.star;
            if (!other) return null;
            return (
              <div key={`${n.kind}${n.other}`} className="flex items-stretch gap-1">
                <button onClick={() => setReading(n.other)} aria-label={`Read ${other.title}`} className="flex-1 min-w-0 text-left px-2 py-1.5 rounded hover:bg-white/10">
                  <div className="text-xs flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: byKey.get(n.other)?.color }} />
                    <span className="opacity-60">{n.from ? LINE_WORDS[n.kind] : 'linked from'}</span>
                    <span className="font-medium truncate">{other.title}</span>
                  </div>
                  {other.text && <div className="text-xs opacity-70 line-clamp-1 pl-4">{stripMarkdown(other.text)}</div>}
                </button>
                <button onClick={() => pick(n.other)} aria-label={`Show ${other.title} on the map`} title="Show it on the map"
                  className="shrink-0 px-2 rounded opacity-60 hover:opacity-100 hover:bg-white/10"><MapPin size={14} /></button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  ) : (
    <div className="text-xs opacity-75 leading-relaxed">
      {lightLook ? (
        <>{MAP_LOOKS[lightLook]} · {placed.length} {placed.length === 1 ? 'memory' : 'memories'}. Drag to rotate. Tap a light, then pinch or scroll closer to explore its branches.</>
      ) : houseLook ? (
        <>{houseLook.name} · {placed.length} {placed.length === 1 ? 'memory' : 'memories'}. {houseLook.hint}</>
      ) : look === 'globe' ? (
        <>{placed.length} stars{who === ALL ? '' : ` in ${sky?.companions.find(c => c.slug === who)?.name ?? ''}'s sky`}. Drag to look around the sky, pinch to look closer, and tap a star to see the figure its links make. Point phone lets you aim it at the sky instead.</>
      ) : look === 'relief' || look === 'spiral' || look === 'threads' ? (
        <>{MAP_LOOKS[look]} · {placed.length} {placed.length === 1 ? 'memory' : 'memories'}. Drag sideways to spin it and up or down to tip it. Tap a light to see its links. Pinch or scroll to come closer.</>
      ) : isHouseLook(look) ? null : (
        <>{MAP_LOOKS[look]} · {placed.length} {placed.length === 1 ? 'memory' : 'memories'}. Tap a memory to see its links. Pinch or scroll to zoom, then drag to explore.</>
      )}
    </div>
  );

  const empty = sky && sky.nodes.length === 0 && !loading;
  const skyHeight = wide ? 'min(74vh, 720px)' : 'min(64vh, 560px)';

  const skyPane = (
    <div className={cn('relative overflow-hidden', card, colors.panelBorder)} style={{ height: skyHeight, background: '#05060d' }}>
      {houseLook ? (
        <React.Fragment key={who + ':' + look + ':' + colorsKey}>
          {houseLook.render({ stars: placed, companions: studyCompanions, selected, neighbours, onPick: pick })}
        </React.Fragment>
      ) : isHouseLook(look) ? null : look === 'relief' ? (
        <MemoryTerrainCanvas key={who + ':' + look + ':' + colorsKey} stars={placed} companions={studyCompanions}
          selected={selected} neighbours={neighbours} onPick={pick} />
      ) : look === 'spiral' ? (
        <MemoryGalaxyCanvas key={who + ':' + look + ':' + colorsKey} stars={placed} companions={studyCompanions}
          selected={selected} neighbours={neighbours} onPick={pick} />
      ) : look === 'threads' ? (
        <MemoryThreadsCanvas key={who + ':' + look + ':' + colorsKey} stars={placed} companions={studyCompanions}
          selected={selected} neighbours={neighbours} onPick={pick} />
      ) : look === 'globe' ? (
        <MemoryPlanetariumCanvas key={who + ':' + look + ':' + colorsKey} stars={placed} companions={studyCompanions}
          selected={selected} neighbours={neighbours} onPick={pick} />
      ) : !isLightLook(look) ? (
        <MemoryStudyCanvas key={who + ':' + look + ':' + colorsKey} look={look} stars={placed} companions={studyCompanions}
          selected={selected} neighbours={neighbours} onPick={pick} />
      ) : (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full touch-none cursor-grab active:cursor-grabbing"
          role="img"
          aria-label={lightLook ? `${MAP_LOOKS[lightLook]}, ${placed.length} memories. Arrow keys rotate. Plus and minus zoom. Home returns to the overview.` : `A turning sky of ${placed.length} memories`}
          tabIndex={lightLook ? 0 : undefined}
          onKeyDown={e => {
            if (!lightLook) return;
            const c = cam.current;
            if (['+', '=', '-'].includes(e.key)) {
              const rect = e.currentTarget.getBoundingClientRect();
              zoomAt(e.currentTarget, rect.left + rect.width / 2, rect.top + rect.height / 2, e.key === '-' ? .75 : 1.35);
            } else if (e.key === 'Home' || e.key === 'Escape') {
              pick(null); c.targetYaw = 0; c.targetPitch = .08;
            } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
              c.targetYaw = null;
              if (e.key === 'ArrowLeft') c.yaw -= .18;
              if (e.key === 'ArrowRight') c.yaw += .18;
              if (e.key === 'ArrowUp') c.pitch = Math.min(Math.PI / 2, c.pitch + .18);
              if (e.key === 'ArrowDown') c.pitch = Math.max(-Math.PI / 2, c.pitch - .18);
            } else return;
            c.idleSince = performance.now(); e.preventDefault();
          }}
          onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={e => pointers.current.delete(e.pointerId)}
        />
      )}
      {loading && <div className="absolute top-3 right-3 text-white/80"><Loader2 size={16} className="animate-spin" /></div>}
      {empty && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white/80">
          <Sparkles size={22} />
          <div className="text-sm max-w-xs">No stars yet. The nightly tidy-up draws the links while the house sleeps.</div>
          <button onClick={runTidy} disabled={tidying} className="flex items-center gap-2 min-h-[36px] px-3 rounded-full text-xs border border-white/30 disabled:opacity-50">
            {tidying ? <Loader2 size={14} className="animate-spin" /> : <Moon size={14} />} Run it now
          </button>
        </div>
      )}
      {error && <div className="absolute inset-x-0 bottom-3 text-center text-xs text-white/80">{error}</div>}
      {/* The page under the map is reached by Read it below. */}
      {!wide && picked && (
        <button
          onClick={() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 min-h-[36px] px-3 rounded-full text-xs border border-white/30 bg-black/60 text-white/90"
        >
          <ChevronDown size={14} /> Read it below
        </button>
      )}
    </div>
  );

  return (
    <div ref={boxRef} className="w-full space-y-2">
      {reader}
      {wide ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'minmax(0, 1fr) 320px' }}>
          <div className="space-y-2 min-w-0">
            {whoRow}
            {skyPane}
          </div>
          <aside className="space-y-2 min-w-0">
            {searchBox}
            <div className={cn(card, 'p-3 overflow-y-auto', colors.panelBorder)} style={{ ...solid, maxHeight: `calc(${skyHeight} - 60px)` }}>
              {detail}
            </div>
            <div className={cn(card, 'p-3', colors.panelBorder)} style={solid}>{filters}</div>
          </aside>
        </div>
      ) : (
        <>
          {/* The map comes first, right under the tabs, with search, filters and who below it, so the page scrolls on the controls instead of fighting the map. */}
          {skyPane}
          <div className="flex gap-2 items-start">
            <div className="flex-1 min-w-0">{searchBox}</div>
            <button
              onClick={() => setFiltersOpen(true)}
              aria-label="Filters"
              className={cn('min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[var(--shape-control)] border', colors.panelBorder)}
              style={solid}
            >
              <SlidersHorizontal size={16} />
            </button>
          </div>
          {whoRow}
          <div ref={detailRef} className={cn(card, 'p-4 scroll-mt-3', colors.panelBorder)} style={solid}>{detail}</div>
          {filtersOpen && (
            <div className="fixed inset-0 z-50 flex items-end" role="dialog" aria-label="Map filters">
              <button className="absolute inset-0 bg-black/50" aria-label="Close filters" onClick={() => setFiltersOpen(false)} />
              <div className="relative w-full p-4 pb-8 rounded-t-2xl max-h-[80vh] overflow-y-auto" style={solid}>
                <div className="flex items-center mb-3">
                  <div className="text-sm font-medium">Filters</div>
                  <button onClick={() => setFiltersOpen(false)} aria-label="Close" className="ml-auto p-2 -m-1"><X size={16} /></button>
                </div>
                {filters}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

