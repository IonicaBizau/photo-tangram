// Runs one search across several workers and keeps the best answer.
const SIZE = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
let workers = [], job = 0, cancel = null;

export function stop() {
  if (!cancel) return;
  workers.forEach(w => w.terminate()); workers = [];
  cancel(); cancel = null;
}

/** Resolves to the best { poses, zoom, score, rank }, or null when stopped. */
export function arrange({ mask, w, h, free, ms, start, onBest }) {
  stop();
  if (!workers.length) workers = Array.from({ length: SIZE }, () => new Worker(new URL('./solver-worker.js', import.meta.url), { type: 'module' }));
  const id = ++job; let best = null, left = workers.length, failure = null;
  return new Promise((resolve, reject) => {
    const finish = () => { if (--left) return; cancel = null; best ? resolve(best) : reject(new Error(failure || 'No arrangement found')); };
    cancel = () => resolve(null);
    workers.forEach((worker, i) => {
      worker.onerror = e => { failure = e.message; finish(); };
      worker.onmessage = ({ data }) => {
        if (data.job !== id) return;
        if (data.type === 'error') failure = data.message;
        else if (!best || data.result.rank > best.rank) { best = data.result; onBest?.(best); }
        if (data.type !== 'best') finish();
      };
      worker.postMessage({ job: id, mask, w, h, free, ms, start, seed: (Math.random() * 1e6 | 0) + i });
    });
  });
}
