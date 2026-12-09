// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { facing, ownerCenters, placeStar, rotate, shortestTurn, SHARED } from './sky3d';

test('a picked star turns to face the viewer, wherever it sat on the globe', () => {
  for (const key of ['cortex:a', 'journal:b', 'self_knowledge:c', 'cortex:dd', 'journal:back']) {
    const p = placeStar(key, { x: -0.6, y: 0.5, z: -0.6 }, 0.4);
    const { yaw, pitch } = facing(p);
    const q = rotate(p, yaw, pitch);
    assert.ok(Math.abs(q.x) < 1e-9 && Math.abs(q.y) < 1e-9, `${key} lands at ${q.x},${q.y}`);
    assert.ok(q.z > 0, 'and in front, not behind');
  }
});

test('the same star lands in the same place every visit, near the skin of the globe', () => {
  const c = { x: 0, y: 0, z: 1 };
  assert.deepEqual(placeStar('cortex:x', c, 0.3), placeStar('cortex:x', c, 0.3));
  for (let i = 0; i < 200; i++) {
    const p = placeStar(`k${i}`, c, 0.3);
    const r = Math.hypot(p.x, p.y, p.z);
    assert.ok(r >= 0.8 && r <= 1.2, `radius ${r}`);
  }
});

test('three of us sit apart from each other with the shared stars between', () => {
  const centers = ownerCenters(['juniper', 'rowan', 'ivy']);
  const shared = centers.get(SHARED)!;
  const pts = ['juniper', 'rowan', 'ivy'].map(o => centers.get(o)!);
  for (const p of pts) assert.ok(Math.hypot(p.x - shared.x, p.y - shared.y, p.z - shared.z) > 0.6);
  assert.ok(Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y, pts[0].z - pts[1].z) > 0.8);
  assert.deepEqual(ownerCenters(['juniper']).get('juniper'), { x: 0, y: 0, z: 1 });
});

test('a glide takes the short way round', () => {
  assert.ok(Math.abs(shortestTurn(0.1, Math.PI * 2 - 0.1) - -0.2) < 1e-9);
  assert.ok(Math.abs(shortestTurn(3, -3) - (Math.PI * 2 - 6)) < 1e-9);
});
