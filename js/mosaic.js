// The whole photo as a grid of tangram squares. Each square may sit in any of its
// eight positions (four turns, two sides); we keep the one whose piece borders
// follow the photo best, and give every piece the average colour under it.
import { PIECES, squarePoses, place, contains } from './geometry.js';

const S = 16, home = squarePoses().map((p, i) => place(i, p));
const turn = (x, y, o) => { // position o applied to a point of the centred square
  if (o & 4) x = -x;
  for (let k = o & 3; k; k--) [x, y] = [-y, x];
  return [x, y];
};
const shapes = [...Array(8)].map((_, o) => home.map(poly => {
  const out = []; for (let i = 0; i < poly.length; i += 2) out.push(...turn(poly[i], poly[i + 1], o)); return out;
}));
const labels = shapes.map(polys => Uint8Array.from({ length: S * S }, (_, i) => {
  const x = ((i % S) + 0.503) / S * 4 - 2, y = ((i / S | 0) + 0.497) / S * 4 - 2;
  return Math.max(0, polys.findIndex(p => contains(p, x, y)));
}));

/** { cols, rows, cells: [{ o, colours: [css × 7] }] } */
export function buildMosaic(photo, cols) {
  const rows = Math.max(1, Math.round(cols * photo.height / photo.width));
  const c = document.createElement('canvas'); c.width = cols * S; c.height = rows * S;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(photo, 0, 0, c.width, c.height);
  const { data } = g.getImageData(0, 0, c.width, c.height), cells = [], n = new Float64Array(7), sum = new Float64Array(21);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    let best = -1, pick = null;
    for (let o = 0; o < 8; o++) {
      n.fill(0); sum.fill(0); const lab = labels[o];
      for (let y = 0, i = 0; y < S; y++) for (let x = 0, p = ((r * S + y) * c.width + q * S) * 4; x < S; x++, i++, p += 4) {
        const k = lab[i]; n[k]++; sum[k * 3] += data[p]; sum[k * 3 + 1] += data[p + 1]; sum[k * 3 + 2] += data[p + 2];
      }
      // Largest between-piece spread = smallest colour error inside the pieces.
      let v = 0; for (let k = 0; k < 7; k++) if (n[k]) v += (sum[k * 3] ** 2 + sum[k * 3 + 1] ** 2 + sum[k * 3 + 2] ** 2) / n[k];
      if (v > best) { best = v; pick = { o, colours: PIECES.map((_, k) => `rgb(${[0, 1, 2].map(ch => Math.round(sum[k * 3 + ch] / (n[k] || 1))).join(' ')})`) }; }
    }
    cells.push(pick);
  }
  return { cols, rows, cells };
}

const outline = (poly, x, y, u) => { let d = ''; for (let i = 0; i < poly.length; i += 2) d += `${i ? 'L' : 'M'}${+(x + (poly[i] + 2) * u).toFixed(2)} ${+(y + (poly[i + 1] + 2) * u).toFixed(2)}`; return d + 'Z'; };

export function drawMosaic(m, longSide = 1600) {
  const size = Math.max(8, Math.floor(longSide / Math.max(m.cols, m.rows))), u = size / 4;
  const c = document.createElement('canvas'); c.width = m.cols * size; c.height = m.rows * size;
  const g = c.getContext('2d'); g.lineJoin = 'round'; g.lineWidth = 0.7;
  m.cells.forEach((cell, i) => {
    const x = i % m.cols * size, y = Math.floor(i / m.cols) * size;
    shapes[cell.o].forEach((poly, k) => { const p = new Path2D(outline(poly, x, y, u)); g.fillStyle = g.strokeStyle = cell.colours[k]; g.fill(p); g.stroke(p); });
  });
  return c;
}

export function mosaicSVG(m) {
  const body = m.cells.map((cell, i) => shapes[cell.o].map((poly, k) =>
    `<path d="${outline(poly, i % m.cols * 40, Math.floor(i / m.cols) * 40, 10)}" fill="${cell.colours[k]}" stroke="${cell.colours[k]}"/>`).join('')).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${m.cols * 40} ${m.rows * 40}" stroke-width=".4" stroke-linejoin="round">\n${body}\n</svg>\n`;
}
