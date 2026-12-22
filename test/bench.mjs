// node test/bench.mjs <shape>: how close does a single worker get in 3 s?
import { search, deepestOverlap, looseGap } from '../js/solver.js';
import { shapes } from './shapes.mjs';
const name = process.argv[2], s = shapes[name];
for (const free of [true, false]) {
  const all = [1, 2, 3].map(seed => { let runs = 0; const r = search(s.mask, s.w, s.h, { free, seed, ms: 3000, onBest: () => runs++ }); return r; });
  console.log(name.padEnd(9), free ? 'any angle' : '45° turns', all.map(r => r.score.toFixed(3)).join(' '),
    'overlap', Math.max(...all.map(r => deepestOverlap(r.poses))).toExponential(1), 'gap', Math.max(...all.map(r => looseGap(r.poses))).toFixed(3));
}
