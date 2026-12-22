// Silhouettes for the tests, drawn from polygons and discs.
import { contains, place, squarePoses } from '../js/geometry.js';
export function draw(w, h, fn) { const m = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = fn(x + .5, y + .5) ? 1 : 0; return { mask: m, w, h }; }
const disc = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) < r;
export const shapes = {
  square: draw(200, 200, (x, y) => x > 40 && x < 160 && y > 40 && y < 160),
  triangle: draw(240, 160, (x, y) => contains([20, 140, 220, 140, 120, 40], x, y)),
  disc: draw(200, 200, (x, y) => disc(x, y, 100, 100, 70)),
  house: draw(200, 200, (x, y) => contains([30, 100, 100, 30, 170, 100], x, y) || (x > 50 && x < 150 && y >= 100 && y < 170)),
  cat: draw(260, 260, (x, y) => contains([60, 30, 60, 100, 130, 100, 130, 30, 95, 65], x, y) || contains([70, 100, 120, 100, 180, 220, 70, 220], x, y) || contains([170, 220, 170, 200, 245, 180, 245, 195], x, y)),
  swan: draw(260, 220, (x, y) => contains([20, 110, 170, 110, 200, 170, 80, 200], x, y) || contains([170, 40, 195, 40, 200, 170, 165, 150], x, y) || contains([170, 40, 195, 20, 235, 55, 195, 60], x, y)),
};
