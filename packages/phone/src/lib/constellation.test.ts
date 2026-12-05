// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Constellation's colours, layout and choices, apart from the canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  defaultFocus, fitView, glowWords, seedBodies, starAt, starPaint, stepLayout, STAR_COLORS, visibleBy,
  type Line, type Sky, type Star,
} from './constellation';

const star = (key: string, kind: Star['kind'], owner: string | null, date = '2026-11-01T00:00:00Z', glow = 0.5): Star =>
  ({ key, kind, id: key, owner, title: key, text: key, date, glow, anchored: false, tag: null });
const companions = [{ slug: 'juniper', name: 'Juniper', color: '#b3261e' }, { slug: 'rowan', name: 'Rowan', color: null }];

test('each kind wears its colour, and a writer shows as the fill or the ring', () => {
  assert.deepEqual(starPaint(star('m', 'memory', null), companions), { fill: STAR_COLORS.memory, ring: null });
  assert.deepEqual(starPaint(star('d', 'dream', 'juniper'), companions), { fill: STAR_COLORS.dream, ring: '#b3261e' });
  assert.deepEqual(starPaint(star('s', 'self_knowledge', 'juniper'), companions), { fill: STAR_COLORS.self_knowledge, ring: '#b3261e' });
  assert.equal(starPaint(star('j', 'journal', 'juniper'), companions).fill, '#b3261e');
  assert.ok(starPaint(star('j', 'journal', 'rowan'), companions).fill.startsWith('#'), 'no colour on file still gets one');
  assert.equal(glowWords({ ...star('d', 'dream', 'juniper'), glow: 0.88 }), '88% vivid');
  assert.equal(glowWords({ ...star('d', 'dream', 'juniper'), anchored: true }), 'Anchored');
});

test('the layout starts in the same place every time and pulls linked stars together', () => {
  const stars = ['a', 'b', 'c', 'd'].map(k => star(k, 'memory', null));
  const one = seedBodies(stars), two = seedBodies(stars);
  assert.deepEqual([...one.values()], [...two.values()]);
  const lines: Line[] = [{ a: 'a', b: 'b', kind: 'became', weight: 1 }];
  for (let i = 0, alpha = 1; i < 300; i++, alpha *= 0.985) stepLayout(one, lines, alpha);
  const d = (x: string, y: string) => Math.hypot(one.get(x)!.x - one.get(y)!.x, one.get(x)!.y - one.get(y)!.y);
  assert.ok(d('a', 'b') < d('a', 'c') && d('a', 'b') < d('a', 'd'), 'the linked pair sits closest');
  assert.ok([...one.values()].every(b => Number.isFinite(b.x) && Number.isFinite(b.y)));
  // A star kept from an earlier sky stays where it was.
  const kept = seedBodies([star('a', 'memory', null), star('e', 'dream', 'juniper')], one);
  assert.equal(kept.get('a')!.x, one.get('a')!.x);
});

test('the view fits every star and a tap finds the nearest', () => {
  const stars = [star('a', 'memory', null), star('b', 'memory', null)];
  const bodies = new Map([['a', { x: -100, y: 0, vx: 0, vy: 0 }], ['b', { x: 100, y: 0, vx: 0, vy: 0 }]]);
  const v = fitView(bodies.values(), 400, 300);
  for (const b of bodies.values()) {
    const sx = b.x * v.scale + v.x;
    assert.ok(sx >= 0 && sx <= 400);
  }
  assert.equal(starAt(stars, bodies, 95, 2, 10)?.key, 'b');
  assert.equal(starAt(stars, bodies, 0, 0, 10), null);
});

test('the phone opens on the newest linked dream, and the timeline hides what came later', () => {
  const sky: Sky = {
    nodes: [star('m', 'memory', null, '2026-09-01T00:00:00Z'), star('old', 'dream', 'juniper', '2026-10-01T00:00:00Z'), star('new', 'dream', 'rowan', '2026-11-20T00:00:00Z'), star('lone', 'dream', 'juniper', '2026-11-27T00:00:00Z')],
    links: [{ a: 'm', b: 'old', kind: 'similar', weight: 0.7 }, { a: 'm', b: 'new', kind: 'similar', weight: 0.7 }],
    companions, trimmed: 0,
  };
  assert.equal(defaultFocus(sky), 'new', 'a dream with no links is not a place to start');
  assert.equal(defaultFocus({ ...sky, nodes: [sky.nodes[0]], links: [] }), null);
  const then = visibleBy(sky.nodes, sky.links, new Date('2026-10-15T00:00:00Z').getTime());
  assert.deepEqual(then.stars.map(s => s.key), ['m', 'old']);
  assert.deepEqual(then.lines.map(l => l.b), ['old']);
});

test('the Map sits in Memory, and on the phone it opens as sheets', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const memory = read('../components/MemoryApp.tsx');
  assert.match(memory, /\{ id: 'map', label: 'Map' \}/);
  assert.match(memory, /tab === 'map' && <ConstellationMap/);
  const map = read('../components/ConstellationMap.tsx');
  assert.match(map, /const WIDE_AT = 760/);
  assert.match(map, /new ResizeObserver/, 'the room\'s width, not the window\'s, picks the layout');
  assert.match(map, /role="dialog" aria-label="Map filters"/);
  assert.match(map, /apiFetch\(`\/api\/memory\/graph\?\$\{params\}`\)/);
});
