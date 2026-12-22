import { search } from './solver.js';

self.onmessage = ({ data }) => {
  const { job, mask, w, h, free, ms, seed, start } = data;
  const send = (type, r) => self.postMessage({ type, job, result: r && { poses: r.poses, zoom: r.zoom, score: r.score, rank: r.rank } });
  try { send('done', search(mask, w, h, { free, ms, seed, start, onBest: r => send('best', r) })); }
  catch (e) { self.postMessage({ type: 'error', job, message: e.message }); }
};
