// Tangram geometry. Units: the packed square is 4 x 4, so the set covers 16.
export const SET_AREA = 16;
export const SQUARE_SIDE = 4;

const RAW = [
  ['large-a', [[0, 0], [4, 0], [2, 2]]],
  ['large-b', [[0, 0], [2, 2], [0, 4]]],
  ['medium', [[4, 2], [4, 4], [2, 4]]],
  ['small-a', [[4, 0], [4, 2], [3, 1]]],
  ['small-b', [[2, 2], [3, 3], [1, 3]]],
  ['square', [[3, 1], [4, 2], [3, 3], [2, 2]]],
  ['parallelogram', [[0, 4], [1, 3], [3, 3], [2, 4]]],
];

export const PIECES = RAW.map(([name, pts]) => {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const local = pts.map(([x, y]) => [x - cx, y - cy]);
  const radius = Math.max(...local.map(([x, y]) => Math.hypot(x, y)));
  return { name, local, radius, home: { x: cx - 2, y: cy - 2, a: 0, f: 0 } };
});

/** Poses ({x, y, a: radians, f: flipped}) of the seven pieces packed in the square. */
export const squarePoses = () => PIECES.map(p => ({ ...p.home }));

/** Flat [x0, y0, x1, y1, ...] vertices of piece i at a pose. */
export function place(i, pose) {
  const c = Math.cos(pose.a), s = Math.sin(pose.a), m = 1 - 2 * pose.f; // f between 0 and 1 is a flip in progress
  const out = [];
  for (const [lx, ly] of PIECES[i].local) {
    const x = lx * m;
    out.push(pose.x + x * c - ly * s, pose.y + x * s + ly * c);
  }
  return out;
}

/**
 * Separating-axis test for two convex polygons.
 * Returns the largest separation over all edge normals: negative means they
 * overlap by that depth. `axis` receives the normal, pointing from a to b.
 */
export function separation(a, b, axis) {
  let best = -Infinity;
  for (let pass = 0; pass < 2; pass++) {
    const p = pass ? b : a;
    for (let i = 0, n = p.length; i < n; i += 2) {
      const j = (i + 2) % n;
      let nx = p[j + 1] - p[i + 1], ny = p[i] - p[j];
      const l = Math.sqrt(nx * nx + ny * ny); nx /= l; ny /= l;
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
      for (let k = 0; k < a.length; k += 2) {
        const d = a[k] * nx + a[k + 1] * ny;
        if (d < amin) amin = d; if (d > amax) amax = d;
      }
      for (let k = 0; k < b.length; k += 2) {
        const d = b[k] * nx + b[k + 1] * ny;
        if (d < bmin) bmin = d; if (d > bmax) bmax = d;
      }
      const ab = bmin - amax, ba = amin - bmax;
      if (ab > best) { best = ab; if (axis) { axis[0] = nx; axis[1] = ny; } }
      if (ba > best) { best = ba; if (axis) { axis[0] = -nx; axis[1] = -ny; } }
    }
  }
  return best;
}

// Squared distance from a point to a segment.
function pointSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  let t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - ax - t * dx, ey = py - ay - t * dy;
  return ex * ex + ey * ey;
}

/** Signed distance: true gap when apart, minus penetration depth when overlapping. */
export function gap(a, b) {
  const s = separation(a, b);
  if (s <= 1e-9) return s;
  let best = Infinity;
  for (let pass = 0; pass < 2; pass++) {
    const p = pass ? b : a, q = pass ? a : b;
    for (let i = 0; i < p.length; i += 2)
      for (let k = 0, n = q.length; k < n; k += 2) {
        const m = (k + 2) % n;
        const d = pointSegment(p[i], p[i + 1], q[k], q[k + 1], q[m], q[m + 1]);
        if (d < best) best = d;
      }
  }
  return Math.sqrt(best);
}

export function contains(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    if ((poly[i + 1] > y) !== (poly[j + 1] > y) &&
      x < (poly[j] - poly[i]) * (y - poly[i + 1]) / (poly[j + 1] - poly[i + 1]) + poly[i]) inside = !inside;
  }
  return inside;
}

/** Visit the grid spans whose cell centres lie inside a convex polygon. */
export function spans(poly, gx, gy, h, W, H, visit) {
  let ymin = Infinity, ymax = -Infinity;
  for (let i = 1; i < poly.length; i += 2) { if (poly[i] < ymin) ymin = poly[i]; if (poly[i] > ymax) ymax = poly[i]; }
  const r0 = Math.ceil((ymin - gy) / h - 0.5), r1 = Math.floor((ymax - gy) / h - 0.5);
  for (let r = r0; r <= r1; r++) {
    const y = gy + (r + 0.5) * h;
    let xa = Infinity, xb = -Infinity;
    for (let i = 0, n = poly.length; i < n; i += 2) {
      const j = (i + 2) % n, y0 = poly[i + 1], y1 = poly[j + 1];
      if ((y0 <= y) === (y1 <= y)) continue;
      const x = poly[i] + (poly[j] - poly[i]) * (y - y0) / (y1 - y0);
      if (x < xa) xa = x; if (x > xb) xb = x;
    }
    const c0 = Math.ceil((xa - gx) / h - 0.5), c1 = Math.ceil((xb - gx) / h - 0.5) - 1;
    if (c1 >= c0) visit(r, c0, c1);
  }
}
