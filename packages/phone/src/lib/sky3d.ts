// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The turning sky's geometry, kept apart from the canvas so it can be tested
//. Every star sits on a
// globe the person looks at from outside; each companion has his own part of
// it and the shared memories sit between them. Positions come from a hash of
// the star's key, so the sky is the same every visit.

export interface Vec3 { x: number; y: number; z: number }

/** Where the shared memories gather, the overlap between everyone. */
export const SHARED = '__shared';

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  // A final mix, so keys that differ only at the end (ids, '#x' and '#y')
  // don't land in a tidy line across the sky.
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function normalize(v: Vec3): Vec3 {
  const d = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / d, y: v.y / d, z: v.z / d };
}

/**
 * A centre on the globe for each owner. With one owner his stars gather in
 * front. With several, they sit round a ring facing the viewer and the shared
 * memories sit in the middle of them.
 */
export function ownerCenters(owners: string[]): Map<string, Vec3> {
  const centers = new Map<string, Vec3>();
  centers.set(SHARED, { x: 0, y: 0, z: 1 });
  if (owners.length === 1) {
    centers.set(owners[0], { x: 0, y: 0, z: 1 });
    return centers;
  }
  owners.forEach((owner, i) => {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / owners.length;
    centers.set(owner, normalize({ x: Math.cos(a) * 1.15, y: Math.sin(a) * 1.15, z: 0.55 }));
  });
  return centers;
}

/** A normal-ish number from two hashes (Box-Muller), so a cluster is dense in the middle and thins out. */
function gaussian(key: string, salt: string): number {
  const u = Math.max(1e-6, hash(`${key}#${salt}a`));
  const v = hash(`${key}#${salt}b`);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * A star's place: near its owner's centre, spread by `spread`, a little
 * nearer or further than the globe's skin so turning it shows depth.
 */
export function placeStar(key: string, center: Vec3, spread: number): Vec3 {
  const p = normalize({
    x: center.x + gaussian(key, 'x') * spread,
    y: center.y + gaussian(key, 'y') * spread,
    z: center.z + gaussian(key, 'z') * spread,
  });
  const r = 0.82 + 0.36 * hash(`${key}#r`);
  return { x: p.x * r, y: p.y * r, z: p.z * r };
}

/** Turn a point: yaw about the up axis, then pitch about the sideways one. */
export function rotate(p: Vec3, yaw: number, pitch: number): Vec3 {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return { x: x1, y: p.y * cp - z1 * sp, z: p.y * sp + z1 * cp };
}

/** The yaw and pitch that bring a point to the front, facing the viewer. */
export function facing(p: Vec3): { yaw: number; pitch: number } {
  const yaw = Math.atan2(-p.x, p.z);
  const z1 = Math.hypot(p.x, p.z);
  return { yaw, pitch: Math.atan2(p.y, z1) };
}

/** The camera sits this far from the globe's centre, the globe's radius being 1. */
export const CAMERA = 3.2;

/**
 * Screen position of a turned point. `fit` is the pixel size of the globe's
 * radius at zoom 1; `scale` grows for stars nearer the camera; `front` runs
 * from 0 (the back of the globe) to 1 (the front).
 */
export function project(p: Vec3, cx: number, cy: number, fit: number, zoom: number): { x: number; y: number; scale: number; front: number } {
  const depth = CAMERA - p.z;
  const scale = (CAMERA - 1) / Math.max(0.2, depth);
  return {
    x: cx + p.x * fit * zoom * scale,
    y: cy - p.y * fit * zoom * scale,
    scale,
    front: Math.max(0, Math.min(1, (p.z + 1.2) / 2.4)),
  };
}

/** The smallest turn from one angle to another, so a glide never goes the long way round. */
export function shortestTurn(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
