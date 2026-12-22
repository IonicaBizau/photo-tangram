// Finds the arrangement of the seven pieces that best covers a silhouette.
//
// Simulated annealing over the poses. The cost combines
//   - silhouette cells left bare, and cells covered outside it (dearer further out),
//   - how deeply pieces overlap (weight rises until overlaps are not worth it),
//   - the total gap in the tree joining the pieces, so the figure holds together.
import { PIECES, SET_AREA, place, separation, gap, spans, squarePoses } from './geometry.js';

const N = PIECES.length;
const MARGIN = 1.6;   // empty border round the silhouette
const EIGHTH = Math.PI / 4;

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Area, centroid and bounds of a binary mask, in mask pixels. */
export function maskInfo(mask, w, h) {
  let n = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (mask[i]) {
    n++; sx += x; sy += y;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { area: n, cx: sx / n + 0.5, cy: sy / n + 0.5, x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/** Mask pixels per tangram unit: equal areas, times an optional zoom. */
export const unitSize = (info, zoom = 1) => Math.sqrt(info.area / SET_AREA) * zoom;

function distance(inside, W, Hh) { // chamfer distance to the nearest set cell, in cells
  const d = new Float32Array(W * Hh);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? 0 : 1e6;
  const D = Math.SQRT2;
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; let v = d[i];
    if (x) v = Math.min(v, d[i - 1] + 1);
    if (y) { v = Math.min(v, d[i - W] + 1); if (x) v = Math.min(v, d[i - W - 1] + D); if (x < W - 1) v = Math.min(v, d[i - W + 1] + D); }
    d[i] = v;
  }
  for (let y = Hh - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; let v = d[i];
    if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < Hh - 1) { v = Math.min(v, d[i + W] + 1); if (x) v = Math.min(v, d[i + W - 1] + D); if (x < W - 1) v = Math.min(v, d[i + W + 1] + D); }
    d[i] = v;
  }
  return d;
}

function rasterTarget(mask, w, h, info, zoom, cell, margin) {
  const u = unitSize(info, zoom);
  const gx = (info.x0 - info.cx) / u - margin, gy = (info.y0 - info.cy) / u - margin;
  const W = Math.ceil(((info.x1 - info.cx) / u + margin - gx) / cell);
  const Hh = Math.ceil(((info.y1 - info.cy) / u + margin - gy) / cell);
  const t = new Uint8Array(W * Hh);
  for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) {
    const x = Math.floor(info.cx + (gx + (c + 0.5) * cell) * u), y = Math.floor(info.cy + (gy + (r + 0.5) * cell) * u);
    if (x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x]) t[r * W + c] = 1;
  }
  return { t, gx, gy, W, Hh };
}

/** Intersection over union of a pose set with the mask, measured on a fine grid. */
export function measure(mask, w, h, poses, zoom = 1, info = maskInfo(mask, w, h)) {
  const cell = 0.05, { t, gx, gy, W, Hh } = rasterTarget(mask, w, h, info, zoom, cell, 0.5);
  const cov = new Uint8Array(W * Hh); let off = 0;
  poses.forEach((p, i) => spans(place(i, p), gx, gy, cell, W, Hh, (r, c0, c1) => {
    for (let c = c0; c <= c1; c++) if (r >= 0 && r < Hh && c >= 0 && c < W) cov[r * W + c] = 1; else off++;
  }));
  let both = 0, any = off;
  for (let i = 0; i < t.length; i++) { both += t[i] & cov[i]; any += t[i] | cov[i]; }
  return both / any;
}

/** Deepest overlap between any two pieces, in tangram units. */
export function deepestOverlap(poses) {
  const polys = poses.map((p, i) => place(i, p)); let worst = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < i; j++) worst = Math.max(worst, -separation(polys[i], polys[j]));
  return worst;
}

function treeGap(g) { // Prim over the piece-to-piece gaps
  let total = 0, inTree = 1; const best = [];
  for (let i = 0; i < N; i++) best[i] = g[i];
  for (let k = 1; k < N; k++) {
    let m = -1, v = Infinity;
    for (let i = 1; i < N; i++) if (!(inTree >> i & 1) && best[i] < v) { v = best[i]; m = i; }
    inTree |= 1 << m; if (v > 0) total += v;
    for (let i = 1; i < N; i++) { const q = g[m * N + i]; if (q < best[i]) best[i] = q; }
  }
  return total;
}
export function looseGap(poses) {
  const polys = poses.map((p, i) => place(i, p)), g = new Float64Array(N * N);
  for (let i = 0; i < N; i++) for (let j = 0; j < i; j++) g[i * N + j] = g[j * N + i] = gap(polys[i], polys[j]);
  return treeGap(g);
}

/** Push pieces apart until no overlap is left. */
export function untangle(poses) {
  const axis = [0, 0];
  for (let it = 0; it < 400; it++) {
    let worst = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < i; j++) {
      const s = separation(place(j, poses[j]), place(i, poses[i]), axis);
      if (s < -1e-7) {
        worst = Math.max(worst, -s);
        const d = -s / 2 + 1e-7;
        poses[i].x += axis[0] * d; poses[i].y += axis[1] * d; poses[j].x -= axis[0] * d; poses[j].y -= axis[1] * d;
      }
    }
    if (worst < 1e-6) break;
  }
  return poses;
}

/** Close hairline gaps: slide pieces flush with a near neighbour when nothing is in the way. */
export function tighten(poses, near = 0.14) {
  const axis = [0, 0];
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      if (i === j) continue;
      const s = separation(place(i, poses[i]), place(j, poses[j]), axis);
      if (s < 1e-4 || s > near) continue;
      const to = { ...poses[i], x: poses[i].x + axis[0] * s, y: poses[i].y + axis[1] * s }, poly = place(i, to);
      let clear = true, touching = 0, before = 0;
      for (let k = 0; k < N; k++) if (k !== i) {
        const q = place(k, poses[k]), a = gap(poly, q);
        if (a < -1e-4) clear = false;
        if (a < 1e-3) touching++;
        if (gap(place(i, poses[i]), q) < 1e-3) before++;
      }
      if (clear && touching > before) { poses[i] = to; moved = true; }
    }
    if (!moved) break;
  }
  return poses;
}

/**
 * One annealing run.
 * opts: { seed, steps, free (any angle; otherwise 45° turns), zoom, start (poses to improve), cell (grid size) }
 * Returns { poses, zoom, score } where score is the measured overlap (IoU).
 */
export function solve(mask, w, h, opts = {}) {
  const { seed = 1, steps = 120000, free = true, zoom = 1, start = null, cell: H = 0.1 } = opts;
  const rand = rng(seed), gauss = () => (rand() + rand() + rand() + rand() - 2) * 1.7;
  const info = maskInfo(mask, w, h);
  if (!info.area) throw new Error('The outline is empty');
  const { t, gx, gy, W, Hh } = rasterTarget(mask, w, h, info, zoom, H, MARGIN);

  // Cell weights. Thin parts (what a morphological opening removes: ears, necks,
  // tails) count for more, since they carry most of the likeness.
  const out = distance(t, W, Hh), inv = t.map(v => 1 - v), depth = distance(inv, W, Hh);
  const core = depth.map(v => v > 0.45 / H ? 1 : 0), reach = distance(core, W, Hh);
  const gain = new Float32Array(W * Hh), cells = [];
  for (let i = 0; i < gain.length; i++) {
    if (t[i]) { gain[i] = -(reach[i] > 0.6 / H ? 1.5 : 1); cells.push(i); }
    else gain[i] = 0.7 + Math.min(1.5, out[i] * H * 0.9);
  }
  const FAR = 2.5, cov = new Uint8Array(W * Hh), A = H * H;

  let poses = start ? start.map(p => ({ ...p })) : squarePoses();
  if (!start) for (const p of poses) {
    const c = cells[rand() * cells.length | 0];
    p.x = gx + (c % W + 0.5) * H; p.y = gy + ((c / W | 0) + 0.5) * H; p.a = (rand() * 8 | 0) * EIGHTH;
  }
  const polys = poses.map((p, i) => place(i, p)), g = new Float64Array(N * N);
  let acc = 0;
  const add = (r, c0, c1) => {
    for (let c = c0; c <= c1; c++) if (r < 0 || r >= Hh || c < 0 || c >= W) acc += FAR; else { const i = r * W + c; if (!cov[i]++) acc += gain[i]; }
  };
  const sub = (r, c0, c1) => {
    for (let c = c0; c <= c1; c++) if (r < 0 || r >= Hh || c < 0 || c >= W) acc -= FAR; else { const i = r * W + c; if (!--cov[i]) acc -= gain[i]; }
  };
  const paint = (poly, f) => spans(poly, gx, gy, H, W, Hh, f);
  polys.forEach(p => paint(p, add));
  for (let i = 0; i < N; i++) for (let j = 0; j < i; j++) g[i * N + j] = g[j * N + i] = gap(polys[i], polys[j]);
  const clash = () => { let s = 0; for (let i = 1; i < N; i++) for (let j = 0; j < i; j++) { const v = g[i * N + j]; if (v < 0) s -= v; } return s; };

  let fit = acc * A, over = clash(), loose = treeGap(g);
  const T0 = start ? 0.12 : 1.1, T1 = 0.004;
  let best = null, bestE = Infinity;
  const oldRow = new Float64Array(N);

  // Pieces well apart need only a rough distance: the exact one is costly.
  const apart = (i, a, poly, j) => {
    const dx = a.x - poses[j].x, dy = a.y - poses[j].y, r = PIECES[i].radius + PIECES[j].radius + 0.6, d2 = dx * dx + dy * dy;
    return d2 > r * r ? Math.sqrt(d2) - r + 0.6 : gap(poly, polys[j]);
  };
  const change = (i, pose) => {
    const poly = place(i, pose); acc = 0;
    paint(polys[i], sub); paint(poly, add);
    for (let j = 0; j < N; j++) if (j !== i) g[i * N + j] = g[j * N + i] = apart(i, pose, poly, j);
    polys[i] = poly; poses[i] = pose;
    return acc * A;
  };

  // Lay an edge of piece i flat against an edge of piece j, corners matched.
  const snap = i => {
    let j = rand() * (N - 1) | 0; if (j >= i) j++;
    const p = polys[i], q = polys[j], e = (rand() * p.length / 2 | 0) * 2, k = (rand() * q.length / 2 | 0) * 2;
    const e2 = (e + 2) % p.length, k2 = (k + 2) % q.length, old = poses[i];
    const turn = Math.atan2(q[k + 1] - q[k2 + 1], q[k] - q[k2]) - Math.atan2(p[e2 + 1] - p[e + 1], p[e2] - p[e]);
    let a = old.a + turn;
    // Mirrored pieces wind the other way, so their edge has to face back.
    if (!!poses[i].f !== !!poses[j].f) a += Math.PI;
    const m = { x: old.x, y: old.y, a, f: old.f }, r = place(i, m);
    const same = !!poses[i].f !== !!poses[j].f, first = rand() < 0.5;
    const pv = first ? e : e2, qv = same ? (first ? k : k2) : (first ? k2 : k);
    m.x += q[qv] - r[pv]; m.y += q[qv + 1] - r[pv + 1];
    return m;
  };

  for (let s = 0; s < steps; s++) {
    const f = s / steps, T = T0 * Math.pow(T1 / T0, f);
    const wOver = 1.5 + 22 * f * f, wLoose = 0.4 + 5 * f * f, reachXY = 0.03 + 1.2 * (1 - f) * (1 - f);
    const i = rand() * N | 0, o = poses[i], roll = rand();
    let j = -1, m;
    if (roll < 0.42) m = { ...o, x: o.x + gauss() * reachXY, y: o.y + gauss() * reachXY };
    else if (roll < 0.62) {
      const a = free && rand() < 0.75 ? gauss() * (0.03 + 0.7 * (1 - f)) : (1 + (rand() * 7 | 0)) * EIGHTH;
      m = { ...o, a: o.a + a, x: o.x + gauss() * reachXY * 0.4, y: o.y + gauss() * reachXY * 0.4 };
    } else if (roll < 0.86) m = snap(i);
    else if (roll < 0.91) m = { ...o, f: i === 6 ? 1 - o.f : o.f, a: o.a + (rand() * 8 | 0) * EIGHTH };
    else if (roll < 0.95) {
      const c = cells[rand() * cells.length | 0];
      m = { ...o, x: gx + (c % W + 0.5) * H, y: gy + ((c / W | 0) + 0.5) * H };
    } else { j = (i + 1 + (rand() * (N - 1) | 0)) % N; m = { ...o, x: poses[j].x, y: poses[j].y }; }

    const oj = j >= 0 ? poses[j] : null;
    let d = change(i, m);
    if (oj) d += change(j, { ...oj, x: o.x, y: o.y });
    const nOver = clash(), nLoose = treeGap(g);
    const dE = d + wOver * (nOver - over) + wLoose * (nLoose - loose);
    if (dE <= 0 || rand() < Math.exp(-dE / T)) {
      fit += d; over = nOver; loose = nLoose;
      if (f > 0.5 || start) {
        const E = fit + 24 * over + 5 * loose;
        if (E < bestE - 1e-6) { bestE = E; best = poses.map(p => ({ ...p })); }
      }
    } else { if (oj) change(j, oj); change(i, o); }
  }
  best = tighten(untangle(best || poses));
  return { poses: best, zoom, score: measure(mask, w, h, best, zoom, info) };
}

/** Rank results: likeness first, less a little for pieces that float apart. */
export const rank = r => r.score - Math.min(0.2, 0.08 * looseGap(r.poses));

/**
 * Keep searching for `ms`: rounds of quick coarse runs, then the best few refined
 * on a finer grid. Calls onBest whenever the leading arrangement improves.
 */
export function search(mask, w, h, { free = true, ms = 4000, seed = 1, start = null, onBest = () => {} } = {}) {
  const now = () => performance.now(), t0 = now(), ZOOMS = [1, 1, 0.96, 1.04];
  let best = null, n = seed * 7919;
  const offer = r => { r.rank = rank(r); if (!best || r.rank > best.rank) { best = r; onBest(r); } return r; };
  if (start) offer(solve(mask, w, h, { seed: ++n, steps: 30000, free, zoom: start.zoom, start: start.poses, cell: 0.08 }));
  else {
    const packed = squarePoses();
    if (measure(mask, w, h, packed) > 0.85) offer({ poses: packed, zoom: 1, score: measure(mask, w, h, packed) });
  }
  do {
    const round = [];
    for (let i = 0; i < 6 && (!round.length || now() - t0 < ms * 0.7); i++) {
      round.push(offer(solve(mask, w, h, { seed: ++n, steps: 45000, free: free && n % 3 === 0, zoom: ZOOMS[n % 4], cell: 0.16 })));
    }
    round.sort((a, b) => b.rank - a.rank);
    for (const r of round.slice(0, 2)) {
      if (now() - t0 > ms * 1.1) break;
      offer(solve(mask, w, h, { seed: ++n, steps: 30000, free, zoom: r.zoom, start: r.poses, cell: 0.08 }));
    }
  } while (now() - t0 < ms);
  return best;
}
