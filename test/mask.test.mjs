import test from 'node:test';
import assert from 'node:assert/strict';
import { tidy, area, cutOut } from '../js/mask.js';
import { draw } from './shapes.mjs';

test('tidy drops specks and pinholes but keeps real openings', () => {
  const hole = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) < r;
  const s = draw(100, 100, (x, y) => (x > 10 && x < 80 && y > 10 && y < 80 && !hole(x, y, 30, 30, 2) && !hole(x, y, 55, 55, 12)) || hole(x, y, 92, 92, 3));
  const t = tidy(s.mask, 100, 100);
  assert.equal(t[30 * 100 + 30], 1); assert.equal(t[55 * 100 + 55], 0); assert.equal(t[92 * 100 + 92], 0);
});
test('cutOut finds a shape on a plain background', () => {
  const s = draw(60, 60, (x, y) => x > 20 && x < 40 && y > 15 && y < 45), data = new Uint8ClampedArray(60 * 60 * 4);
  s.mask.forEach((v, i) => data.set(v ? [200, 40, 40, 255] : [230, 235, 240, 255], i * 4));
  assert.equal(area(cutOut({ data, width: 60, height: 60 })), area(s.mask));
  assert.equal(area(cutOut({ data: new Uint8ClampedArray(60 * 60 * 4).fill(90), width: 60, height: 60 })), 0);
});
