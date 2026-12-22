import test from 'node:test';
import assert from 'node:assert/strict';
import { PIECES, SET_AREA, squarePoses, place, separation, gap, contains } from '../js/geometry.js';
import { deepestOverlap, looseGap } from '../js/solver.js';

const areaOf = p => { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } return Math.abs(s / 2); };

test('the pieces have tangram proportions and fill the square', () => {
  const areas = PIECES.map((_, i) => areaOf(place(i, { x: 0, y: 0, a: 1, f: 0 })));
  assert.deepEqual(areas.map(a => Math.round(a * 1e6) / 1e6), [4, 4, 2, 1, 1, 2, 2]);
  assert.ok(Math.abs(areas.reduce((a, b) => a + b) - SET_AREA) < 1e-9);
  assert.ok(deepestOverlap(squarePoses()) < 1e-9); assert.ok(looseGap(squarePoses()) < 1e-9);
  for (const v of squarePoses().flatMap((p, i) => place(i, p))) assert.ok(Math.abs(v) <= 2 + 1e-9);
});
test('distance between polygons is signed and exact at corners', () => {
  const box = (x, y) => [x, y, x + 1, y, x + 1, y + 1, x, y + 1];
  assert.ok(Math.abs(separation(box(0, 0), box(0.75, 0)) + 0.25) < 1e-9);
  assert.ok(Math.abs(gap(box(0, 0), box(4, 5)) - 5) < 1e-9);
  assert.ok(contains(box(0, 0), 0.5, 0.5)); assert.ok(!contains(box(0, 0), 1.5, 0.5));
});
