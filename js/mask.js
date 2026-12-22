// Small helpers for binary masks (Uint8Array of 0/1).

function components(mask, w, h, value) {
  const label = new Int32Array(w * h), sizes = [0], edge = [false], stack = [];
  for (let s = 0; s < mask.length; s++) {
    if (mask[s] !== value || label[s]) continue;
    const id = sizes.length; let n = 0, touches = false;
    stack.push(s); label[s] = id;
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = i / w | 0; n++;
      if (!x || !y || x === w - 1 || y === h - 1) touches = true;
      if (x && mask[i - 1] === value && !label[i - 1]) { label[i - 1] = id; stack.push(i - 1); }
      if (x < w - 1 && mask[i + 1] === value && !label[i + 1]) { label[i + 1] = id; stack.push(i + 1); }
      if (y && mask[i - w] === value && !label[i - w]) { label[i - w] = id; stack.push(i - w); }
      if (y < h - 1 && mask[i + w] === value && !label[i + w]) { label[i + w] = id; stack.push(i + w); }
    }
    sizes.push(n); edge.push(touches);
  }
  return { label, sizes, edge };
}

export const area = mask => mask.reduce((s, v) => s + v, 0);

/** Drop specks, fill pinholes. Real openings, such as a teapot handle, stay. */
export function tidy(mask, w, h) {
  const out = mask.slice(), on = components(out, w, h, 1), biggest = Math.max(...on.sizes);
  for (let i = 0; i < out.length; i++) if (out[i] && on.sizes[on.label[i]] < biggest * 0.12) out[i] = 0;
  const off = components(out, w, h, 0), total = area(out);
  for (let i = 0; i < out.length; i++) if (!out[i] && !off.edge[off.label[i]] && off.sizes[off.label[i]] < total * 0.015) out[i] = 1;
  return out;
}

export function clip(mask, w, box) {
  return mask.map((v, i) => { const x = i % w, y = i / w | 0; return v && x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h ? 1 : 0; });
}

/** Without a model: whatever differs in colour from the rim of the picture. */
export function cutOut({ data, width: w, height: h }) {
  const rim = [], step = Math.max(1, (w + h) >> 7);
  for (let x = 0; x < w; x += step) rim.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += step) rim.push(y * w, y * w + w - 1);
  const dist = new Float32Array(w * h); let max = 0;
  for (let i = 0; i < dist.length; i++) {
    let d = Infinity;
    for (const r of rim) d = Math.min(d, (data[i * 4] - data[r * 4]) ** 2 + (data[i * 4 + 1] - data[r * 4 + 1]) ** 2 + (data[i * 4 + 2] - data[r * 4 + 2]) ** 2);
    dist[i] = Math.sqrt(d); max = Math.max(max, dist[i]);
  }
  if (max < 12) return new Uint8Array(w * h);
  const hist = new Float64Array(64);  // Otsu's threshold
  for (const d of dist) hist[Math.min(63, d / max * 64 | 0)]++;
  let sum = 0, sb = 0, nb = 0, best = 0, cut = 32;
  hist.forEach((n, i) => { sum += n * i; });
  for (let i = 0; i < 63; i++) {
    nb += hist[i]; sb += hist[i] * i; const nf = dist.length - nb; if (!nb || !nf) continue;
    const v = nb * nf * (sb / nb - (sum - sb) / nf) ** 2; if (v > best) { best = v; cut = i + 1; }
  }
  return Uint8Array.from(dist, d => d / max * 64 >= cut ? 1 : 0);
}
