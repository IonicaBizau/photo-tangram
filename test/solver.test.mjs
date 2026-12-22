import test from 'node:test';
import assert from 'node:assert/strict';
import { search, solve, deepestOverlap, looseGap } from '../js/solver.js';
import { shapes } from './shapes.mjs';

for (const [name, least] of [['square', 0.95], ['triangle', 0.8], ['house', 0.75], ['cat', 0.7], ['swan', 0.7]]) for (const free of [false, true])
  test(`${name}, ${free ? 'any angle' : '45° turns'}: legal, connected and close`, () => {
    const s = shapes[name], r = search(s.mask, s.w, s.h, { free, ms: 1500, seed: 3 });
    assert.ok(r.score >= least, `match ${r.score}`);
    assert.ok(deepestOverlap(r.poses) < 1e-3, `overlap ${deepestOverlap(r.poses)}`);
    assert.ok(looseGap(r.poses) < 0.1, `gap ${looseGap(r.poses)}`);
    if (!free) for (const p of r.poses) { const t = p.a / (Math.PI / 4); assert.ok(Math.abs(t - Math.round(t)) < 1e-6, `angle ${p.a}`); }
  });
test('the same seed gives the same answer', () => {
  const s = shapes.house, o = { seed: 5, steps: 4000 };
  assert.deepEqual(solve(s.mask, s.w, s.h, o), solve(s.mask, s.w, s.h, o));
});
test('an empty outline is refused', () => { assert.throws(() => solve(new Uint8Array(100), 10, 10), /empty/); });
