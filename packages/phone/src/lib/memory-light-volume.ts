// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import type { Line } from './constellation';
import { hash, type Vec3 } from './sky3d';

export type LightLook = 'lightGlobe' | 'lightBrain';
export const isLightLook = (look: string): look is LightLook => look === 'lightGlobe' || look === 'lightBrain';
export const DETAIL_START = 1.85;
const TAU = Math.PI * 2;
const unit = (n: number) => Math.max(0, Math.min(1, n));

/** A continuous, reversible blend. Zooming back out recovers the exact same point cloud. */
export function detailBlend(zoom: number) {
  const t = unit((zoom - DETAIL_START) / 1.55);
  return t * t * (3 - 2 * t);
}

// x runs front to back, y up, z left to right. Both hemispheres use the same
// folded surface with a narrow midline gap. There is no filled brain mesh.
function cortex(u: number, track: number, side: number): Vec3 {
  const x = -Math.cos(Math.PI * u);
  const section = Math.sin(Math.PI * u);
  const wave = Math.sin(u * 12 + track * 9) * .13 + Math.sin(u * 22 - track * 5) * .045;
  const a = (track + wave * Math.sin(Math.PI * track)) * Math.PI;
  const fold = 1 + .04 * Math.cos(track * TAU * 7 + u * 8);
  const height = Math.cos(a);
  const base = .11 + .038 * x + .095 * x * x;
  const lateral = .055 + .085 * (1 - section) + .71 * section * Math.sin(a) * fold * (1 - .08 * x);
  const notch = .14 * Math.exp(-6 * lateral);
  return {
    x: 1.2 * x * (1 - notch) + .025 * Math.sin(2 * a) * section,
    y: base + section * height * (height < 0 ? .52 - .17 * x : .72) * fold,
    z: side * lateral,
  };
}

function hindbrain(u: number, v: number, stem: boolean): Vec3 {
  const a = TAU * v;
  if (stem) {
    const radius = .095 - .052 * u;
    return { x: .32 + .16 * u + radius * Math.cos(a), y: -.39 - .49 * u, z: radius * Math.sin(a) };
  }
  const ring = Math.sqrt(1 - (2 * u - 1) ** 2);
  return { x: .62 + .39 * ring * Math.cos(a), y: -.29 + .21 * (2 * u - 1), z: .48 * ring * Math.sin(a) };
}

function sphere(u: number, v: number): Vec3 {
  const y = 1 - 2 * u;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  return { x: r * Math.cos(TAU * v), y, z: r * Math.sin(TAU * v) };
}

export function lightHome(look: LightLook, key: string, ownerIndex: number): Vec3 {
  const u = hash(key + '/u'), v = hash(key + '/v'), part = hash(key + '/part');
  const territory = ownerIndex % 3;
  if (look === 'lightGlobe') {
    const base = sphere(u, v);
    if (ownerIndex < 0) return base;
    // Bias each colour towards its district without leaving the far side bare.
    const angle = [-2.65, -.6, 1.5][territory];
    const x = base.x + .56 * Math.cos(angle), y = base.y - .56 * Math.sin(angle);
    const length = Math.hypot(x, y, base.z);
    return { x: x / length, y: y / length, z: base.z / length };
  }
  if (part < .11) return hindbrain(u, v, part < .025);
  const districtU = [.18, .71, .55][territory] ?? .5;
  const districtTrack = [.48, .27, .74][territory] ?? .5;
  const longitudinal = ownerIndex < 0 ? u : .76 * u + .24 * districtU;
  const track = ownerIndex < 0 ? v : .65 * v + .35 * districtTrack;
  return cortex(longitudinal, track, hash(key + '/half') < .5 ? -1 : 1);
}

export interface GuideLight { home: Vec3; ink: number; strength: number; trail: boolean; major?: boolean }

/** Sub-pixel stipple describes the shape even for a tiny archive. Only the
 * separate memory nodes can be selected or participate in a relationship. */
export function guideLights(look: LightLook): GuideLight[] {
  const dots: GuideLight[] = [];
  const add = (home: Vec3, i: number, trail = false, major = false) => {
    dots.push({ home, trail, major, ink: home.y < -.19 ? 2 : home.x < -.17 ? 0 : 1, strength: .22 + .68 * hash('light/' + i) });
  };
  if (look === 'lightGlobe') {
    for (let i = 0; i < 210; i++) add(sphere((i + .5) / 210, (i * .618034) % 1), i);
    return dots;
  }
  for (const side of [-1, 1]) {
    for (let lane = 0; lane < 14; lane++) {
      for (let step = 0; step < 43; step++) {
        const id = dots.length, jitter = hash('guide/' + id);
        const phase = (step + .22 + .57 * jitter) / 43;
        const u = phase + .042 * Math.sin(phase * 14 + lane * .8) * Math.sin(Math.PI * phase);
        const t = (lane + .46 + .2 * jitter) / 14;
        add(cortex(u, t, side), id, step > 0, step > 0 && lane % 3 === 0);
      }
    }
  }
  for (let i = 0; i < 140; i++) add(hindbrain(hash('h/' + i), (i * .618034) % 1, i < 26), dots.length);
  return dots;
}

interface Peer { key: string; weight: number }
export type Adjacent = Map<string, Peer[]>;
export function indexLightLinks(keys: ReadonlySet<string>, links: readonly Line[]): Adjacent {
  const lists: Adjacent = new Map();
  const add = (key: string, peer: Peer) => {
    const list = lists.get(key);
    if (list) list.push(peer);
    else lists.set(key, [peer]);
  };
  for (const { a, b, weight } of links) {
    if (a === b || !keys.has(a) || !keys.has(b)) continue;
    add(a, { key: b, weight });
    add(b, { key: a, weight });
  }
  for (const [key, peers] of lists) {
    peers.sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key));
    const seen = new Set<string>();
    lists.set(key, peers.filter(p => {
      if (seen.has(p.key)) return false;
      seen.add(p.key);
      return true;
    }));
  }
  return lists;
}

export interface LightNeighbourhood {
  positions: Map<string, Vec3>;
  edges: { a: string; b: string; weight: number; cross: boolean }[];
  closest?: string;
}

/** First and second hops fork on screen. Every tip is a visible memory and
 * every branch is backed by an existing link, including cycles and leaves. */
export function lightNeighbourhood(root: string, adjacent: Adjacent): LightNeighbourhood {
  const positions = new Map<string, Vec3>([[root, { x: 0, y: 0, z: 0 }]]);
  const edges: LightNeighbourhood['edges'] = [];
  const first = (adjacent.get(root) ?? []).slice(0, 8);
  const angle0 = TAU * hash(root + '/orientation');
  const radial = (angle: number, radius: number, key: string) => ({
    x: radius * Math.cos(angle), y: radius * Math.sin(angle), z: .38 * (hash(key + '/depth') - .5),
  });
  const angles = first.map((_, i) => angle0 + TAU * i / first.length);
  first.forEach((peer, i) => {
    positions.set(peer.key, radial(angles[i], .45 + .12 * hash(peer.key), peer.key));
    edges.push({ a: root, b: peer.key, weight: peer.weight, cross: false });
  });
  first.forEach((peer, i) => {
    const tips = (adjacent.get(peer.key) ?? []).filter(p => !positions.has(p.key)).slice(0, 3);
    const spread = Math.min(1.5, TAU / first.length * .86);
    tips.forEach((tip, j) => {
      const angle = angles[i] + ((j + .5) / tips.length - .5) * spread;
      positions.set(tip.key, radial(angle, .84 + .1 * hash(tip.key), tip.key));
      edges.push({ a: peer.key, b: tip.key, weight: tip.weight, cross: false });
    });
  });
  const treeEdges = new Set(edges.map(e => JSON.stringify([e.a, e.b].sort())));
  for (const a of positions.keys()) {
    for (const { key: b, weight } of adjacent.get(a) ?? []) {
      if (a >= b || !positions.has(b) || treeEdges.has(JSON.stringify([a, b]))) continue;
      edges.push({ a, b, weight, cross: true });
    }
  }
  return { positions, edges, closest: first[0]?.key };
}
