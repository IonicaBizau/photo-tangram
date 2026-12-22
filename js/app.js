import { PIECES, squarePoses, place, contains, separation } from './geometry.js';
import { maskInfo, unitSize, measure } from './solver.js';
import { tidy, clip, area, cutOut } from './mask.js';
import { buildMosaic, drawMosaic, mosaicSVG } from './mosaic.js';
import * as vision from './vision.js';
import * as pool from './pool.js';

const PAINT = ['#e4473a', '#2563c9', '#f6b51e', '#16966a', '#f07f2e', '#7a4fc0', '#25a9c9'];
const PHOTO_SIDE = 1024, MASK_SIDE = 320, MAX_AUTO = 4, SEARCH_MS = 2500, LONG_MS = 8000;
const $ = id => document.getElementById(id);
const view = $('view'), g = view.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)');

const opts = { backdrop: 'photo', paint: 'painted', angles: 'classic' };
let photo = null, pixels = null, mw = 0, mh = 0;   // canvas, its ImageData, mask size
let objects = [], current = null, piece = -1, mode = 'set', mosaic = null, visionOK = true;
let editing = false, brush = 1, drag = null, session = 0;

// ---------- photo ----------

async function open(source, name = '') {
  const mine = ++session;
  pool.stop(); queue.length = 0;
  say('Opening the photo…');
  let img;
  try { img = await createImageBitmap(source, { imageOrientation: 'from-image' }); }
  catch { if (mine === session) say('That file could not be opened as an image. Try a JPEG or PNG.', 5000); return; }
  if (mine !== session) return;
  const k = Math.min(1, PHOTO_SIDE / Math.max(img.width, img.height));
  photo = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
  const c = photo.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#fff'; c.fillRect(0, 0, photo.width, photo.height); c.imageSmoothingQuality = 'high';
  c.drawImage(img, 0, 0, photo.width, photo.height); img.close();
  pixels = c.getImageData(0, 0, photo.width, photo.height);
  const s = MASK_SIDE / Math.max(photo.width, photo.height);
  mw = Math.max(1, Math.round(photo.width * s)); mh = Math.max(1, Math.round(photo.height * s));
  objects = []; current = null; piece = -1; mosaic = null; setEditing(false);
  $('empty').hidden = true; view.hidden = false; $('modes').hidden = false; $('save').hidden = false; $('other').hidden = false;
  $('tryTitle').textContent = 'Try another photo';
  setMode(mode); list(); draw();
  await look(mine, name);
}

async function look(mine, name) {
  visionOK = true;
  let found = [];
  say('Loading the vision models. The first time this is a 23 MB download…');
  try {
    await vision.load(); if (mine !== session) return;
    say('Looking for objects…'); await paintNow();
    found = await vision.detect(photo);
    for (const f of found.slice(0, 8)) {
      const mask = await maskIn(f.box); if (mine !== session) return;
      if (mask) add(title(f.name), mask, { box: f.box, sure: f.score });
    }
    if (!objects.length) {
      const mask = await mainShape(); if (mine !== session) return;
      if (mask) add(name || 'Main shape', mask);
    }
  } catch (e) {
    console.error(e); if (mine !== session) return;
    visionOK = false;
    const mask = tidy(cutOut(small()), mw, mh);
    if (area(mask) > 60) add(name || 'Main shape', mask);
  }
  if (!visionOK) $('hint').textContent = 'Object recognition could not load here, so the shape was cut out by colour.';
  else $('hint').textContent = found.length ? 'Tap anything else in the photo to add it.' : 'No familiar object was recognised, so this is the shape in the middle. Tap anything else to add it.';
  objects.sort((a, b) => area(b.mask) - area(a.mask));
  if (!objects.length) { say('Nothing stood out. Tap the thing you want in the photo.', 6000); return; }
  select(objects[0]); list();
  objects.slice(0, MAX_AUTO).forEach(o => request(o));
  if (!objects.slice(0, MAX_AUTO).length) say('');
}

const title = s => s[0].toUpperCase() + s.slice(1);
const paintNow = () => new Promise(r => { const t = setTimeout(r, 100); requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); r(); })); });
function small() {
  const c = Object.assign(document.createElement('canvas'), { width: mw, height: mh }), x = c.getContext('2d');
  x.drawImage(photo, 0, 0, mw, mh); return x.getImageData(0, 0, mw, mh);
}

// The mask that best fills a detected box, tried from a few points inside it.
async function maskIn(box) {
  const s = mw / photo.width, grow = 0.06;
  const room = { x: (box.x - box.w * grow) * s, y: (box.y - box.h * grow) * s, w: box.w * (1 + 2 * grow) * s, h: box.h * (1 + 2 * grow) * s };
  let best = null, score = 0;
  for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.7], [0.5, 0.3], [0.3, 0.5], [0.7, 0.5]]) {
    const raw = await vision.segment(photo, box.x + box.w * fx, box.y + box.h * fy, mw, mh);
    const all = area(raw), inside = clip(raw, mw, room), n = area(inside);
    if (n > 60) {
      const i = maskInfo(inside, mw, mh), fill = vision.boxOverlap({ x: i.x0, y: i.y0, w: i.x1 - i.x0, h: i.y1 - i.y0 }, { x: box.x * s, y: box.y * s, w: box.w * s, h: box.h * s });
      const v = fill * n / all;
      if (v > score) { score = v; best = inside; }
    }
    if (score > 0.7) break;
  }
  return best && tidy(best, mw, mh);
}

async function mainShape() {
  for (const [x, y] of [[0.5, 0.5], [0.5, 0.65], [0.5, 0.35], [0.35, 0.5], [0.65, 0.5]]) {
    const m = await vision.segment(photo, x * photo.width, y * photo.height, mw, mh), n = area(m) / m.length;
    if (n > 0.02 && n < 0.8) return tidy(m, mw, mh);
  }
  const m = tidy(cutOut(small()), mw, mh); return area(m) > 60 ? m : null;
}

// ---------- objects ----------

function add(name, mask, extra = {}) {
  const same = objects.filter(o => o.base === name).length;
  const o = { base: name, name: same ? `${name} ${same + 1}` : name, mask, info: maskInfo(mask, mw, mh), zoom: 1, score: null, poses: null, shown: null, packed: false, ...extra };
  if (same === 1) { const first = objects.find(p => p.base === name && p.name === name); if (first) first.name = `${name} 1`; }
  objects.push(o); tint(o); return o;
}
function tint(o) { // the outline as a picture
  o.shape = Object.assign(document.createElement('canvas'), { width: mw, height: mh });
  const c = o.shape.getContext('2d'), d = c.createImageData(mw, mh);
  for (let i = 0; i < o.mask.length; i++) if (o.mask[i]) { d.data[i * 4] = 23; d.data[i * 4 + 1] = 32; d.data[i * 4 + 2] = 44; d.data[i * 4 + 3] = 255; }
  c.putImageData(d, 0, 0);
}
const unit = o => unitSize(o.info, o.zoom) * photo.width / mw;
const centre = o => [o.info.cx * photo.width / mw, o.info.cy * photo.height / mh];
const goal = o => o.packed ? squarePoses() : o.poses;
/** Piece outline in photo pixels. */
function polygon(o, i, pose) {
  const u = unit(o), [cx, cy] = centre(o);
  return place(i, pose).map((v, k) => k % 2 ? cy + v * u : cx + v * u);
}

function colourFromPhoto(o) {
  o.colours = o.poses.map((p, i) => {
    const poly = polygon(o, i, p), sum = [0, 0, 0]; let n = 0;
    const xs = poly.filter((_, k) => !(k % 2)), ys = poly.filter((_, k) => k % 2);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(photo.width - 1, Math.max(...xs)), y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(photo.height - 1, Math.max(...ys));
    const step = Math.max(1, Math.floor((x1 - x0) / 60));
    for (let pass = 0; pass < 2 && !n; pass++) // prefer pixels that belong to the object
      for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
        if (!contains(poly, x + 0.5, y + 0.5)) continue;
        if (!pass && !o.mask[Math.min(mh - 1, y * mh / photo.height | 0) * mw + Math.min(mw - 1, x * mw / photo.width | 0)]) continue;
        const k = (y * photo.width + x) * 4; for (let c = 0; c < 3; c++) sum[c] += pixels.data[k + c]; n++;
      }
    return n ? `rgb(${sum.map(v => Math.round(v / n)).join(' ')})` : PAINT[i];
  });
}

function select(o) { if (current !== o) { piece = -1; setEditing(false); } current = o; list(); }

function list() {
  const ul = $('objects'), focused = document.activeElement?.closest?.('#objects button')?.dataset.i;
  ul.replaceChildren(...objects.map((o, i) => {
    const li = document.createElement('li'), b = document.createElement('button'), c = document.createElement('canvas'), n = document.createElement('b'), s = document.createElement('span');
    b.dataset.i = i; b.setAttribute('aria-pressed', o === current); n.textContent = o.name;
    s.textContent = o.score != null ? percent(o.score) : o.busy ? 'Working…' : o.waiting ? 'Waiting' : 'Make';
    c.width = c.height = 96; thumb(o, c); b.append(c, n, s);
    b.onclick = () => { select(o); if (!o.poses && !o.busy && !o.waiting) request(o); draw(); };
    li.append(b); return li;
  }));
  if (focused != null) ul.querySelector(`[data-i="${focused}"]`)?.focus();
  $('current').hidden = !current;
  if (current) {
    $('score').textContent = current.score == null ? '–' : percent(current.score);
    $('scoreNote').textContent = current.score == null ? 'not arranged yet' : clash(current) ? 'match, but pieces overlap' : 'match with the outline';
    $('again').disabled = !!(current.busy || current.waiting); $('again').textContent = current.poses ? 'Search longer' : 'Make tangram';
    $('fold').disabled = !current.poses; $('fold').setAttribute('aria-pressed', current.packed);
    $('fold').textContent = current.packed ? 'Unpack' : 'Pack into square';
  }
  const tool = current?.poses && !current.packed && !editing && piece >= 0 && mode === 'set';
  $('pieceTools').hidden = !tool; view.classList.toggle('holding', !!tool);
  document.querySelector('[data-flip]').hidden = piece !== 6;
  $('png').disabled = $('svg').disabled = mode === 'set' && !objects.some(o => o.poses);
}
const percent = v => `${Math.round(v * 100)}%`;
const clash = o => { const p = o.poses.map((q, i) => place(i, q)); return p.some((a, i) => p.some((b, j) => j < i && separation(a, b) < -0.05)); };

function thumb(o, c) {
  const x = c.getContext('2d'), polys = o.poses && o.poses.map((p, i) => place(i, p));
  if (!polys) {
    const { x0, y0, x1, y1 } = o.info, k = 84 / Math.max(x1 - x0, y1 - y0);
    x.globalAlpha = 0.45; x.drawImage(o.shape, x0, y0, x1 - x0, y1 - y0, 48 - (x1 - x0) * k / 2, 48 - (y1 - y0) * k / 2, (x1 - x0) * k, (y1 - y0) * k); return;
  }
  const all = polys.flat(), xs = all.filter((_, i) => !(i % 2)), ys = all.filter((_, i) => i % 2);
  const ax = Math.min(...xs), bx = Math.max(...xs), ay = Math.min(...ys), by = Math.max(...ys), k = 84 / Math.max(bx - ax, by - ay);
  polys.forEach((p, i) => fillPoly(x, p.map((v, j) => j % 2 ? 48 + (v - (ay + by) / 2) * k : 48 + (v - (ax + bx) / 2) * k), colour(o, i)));
}
const colour = (o, i) => opts.paint === 'photo' && o.colours ? o.colours[i] : PAINT[i];

// ---------- searching ----------

const queue = []; let running = false;
function request(o, ms = SEARCH_MS, keep = false) {
  if (o.busy || o.waiting) return;
  o.waiting = true; queue.push({ o, ms, keep }); list(); pump();
}
async function pump() {
  if (running) return; running = true;
  while (queue.length) {
    const { o, ms, keep } = queue.shift(), mine = session; o.waiting = false;
    if (!objects.includes(o)) continue;
    o.busy = true; o.packed = false; list(); say(`Arranging ${o.name.toLowerCase()}…`);
    const apply = r => { if (mine !== session || !objects.includes(o)) return; o.poses = r.poses; o.zoom = r.zoom; o.score = r.score; if (!o.shown) o.shown = squarePoses(); colourFromPhoto(o); draw(); };
    if (!o.shown) o.shown = squarePoses();
    try {
      const r = await pool.arrange({ mask: o.mask, w: mw, h: mh, free: opts.angles === 'free', ms, start: keep && o.poses ? { poses: o.poses, zoom: o.zoom } : null, onBest: apply });
      if (r) apply(r);
    } catch (e) { console.error(e); if (mine === session) say(`Could not arrange this one: ${e.message}`, 5000); }
    o.busy = false; if (o === current) list(); else list();
  }
  running = false; if (!$('status').dataset.hold) say('');
}
/** The outline changed or the rules did: drop what is under way and start over. */
function redo(which) {
  pool.stop(); queue.length = 0;
  for (const o of objects) { if (o.busy || o.waiting) which.add(o); o.waiting = false; }
  setTimeout(() => { for (const o of which) { o.busy = false; request(o); } });
}

let sayTimer;
function say(text, ms) {
  clearTimeout(sayTimer); const s = $('status'); s.hidden = !text; s.firstElementChild.textContent = text; delete s.dataset.hold;
  if (ms) { s.dataset.hold = 1; sayTimer = setTimeout(() => say(''), ms); }
}

// ---------- drawing ----------

let frame = 0, last = 0;
const draw = () => { if (!frame) frame = requestAnimationFrame(render); };
function fit() {
  const w = view.clientWidth, h = view.clientHeight, src = mode === 'mosaic' && mosaic ? mosaic.picture : photo, pad = 12;
  const k = Math.min((w - pad * 2) / src.width, (h - pad * 2) / src.height);
  return { k, x: (w - src.width * k) / 2, y: (h - src.height * k) / 2 };
}
function fillPoly(c, p, fill, edge = 'rgb(255 255 255 / .85)', width = 0) {
  c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath();
  c.fillStyle = fill; c.fill();
  if (width) { c.strokeStyle = edge; c.lineWidth = width; c.lineJoin = 'round'; c.stroke(); }
}
// Turning by a quarter leaves the square as it was, a half turn the parallelogram.
const SAME = [2, 2, 2, 2, 2, 0.5, 1].map(v => v * Math.PI);
function step(o, dt) {
  const to = goal(o); if (!to || !o.shown) return false;
  const e = calm.matches ? 1 : 1 - Math.exp(-dt / 110); let moving = false;
  o.shown.forEach((p, i) => {
    const t = to[i]; let da = (t.a - p.a) % SAME[i];
    if (da > SAME[i] / 2) da -= SAME[i]; if (da < -SAME[i] / 2) da += SAME[i];
    const dx = t.x - p.x, dy = t.y - p.y, df = t.f - p.f;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(da) + Math.abs(df) > 0.003) { p.x += dx * e; p.y += dy * e; p.a += da * e; p.f += df * e; moving = true; }
    else o.shown[i] = { ...t };
  });
  return moving;
}
function scene(c, { ui = false, width = 1.5 } = {}) { // everything in photo pixels
  if (opts.backdrop === 'photo') { c.drawImage(photo, 0, 0); if (objects.some(o => o.poses)) { c.fillStyle = 'rgb(12 18 26 / .28)'; c.fillRect(0, 0, photo.width, photo.height); } }
  else { c.fillStyle = '#fff'; c.fillRect(0, 0, photo.width, photo.height); }
  if (opts.backdrop === 'outline') for (const o of objects) { c.globalAlpha = o === current || !ui ? 0.9 : 0.35; c.drawImage(o.shape, 0, 0, photo.width, photo.height); c.globalAlpha = 1; }
  for (const o of objects) if (o.poses) (ui ? o.shown : goal(o)).forEach((p, i) => fillPoly(c, polygon(o, i, p), colour(o, i), undefined, width));
}
function render(now) {
  frame = 0; if (!photo || view.hidden) return;
  const dt = Math.min(50, now - last || 16); last = now;
  const r = devicePixelRatio || 1, w = view.clientWidth, h = view.clientHeight;
  if (view.width !== Math.round(w * r) || view.height !== Math.round(h * r)) { view.width = Math.round(w * r); view.height = Math.round(h * r); }
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  const f = fit(); g.translate(f.x, f.y); g.scale(f.k, f.k);
  if (mode === 'mosaic') { if (mosaic) { g.imageSmoothingQuality = 'high'; g.drawImage(mosaic.picture, 0, 0); } return; }
  let moving = false;
  if (editing) {
    g.drawImage(photo, 0, 0); g.globalAlpha = 0.62; g.drawImage(current.shape, 0, 0, photo.width, photo.height); g.globalAlpha = 1;
    if (drag?.at) { g.beginPath(); g.arc(...drag.at, brushRadius(), 0, 7); g.lineWidth = 2 / f.k; g.strokeStyle = '#fff'; g.stroke(); }
    return;
  }
  for (const o of objects) moving = step(o, dt) || moving;
  scene(g, { ui: true, width: 1.5 / f.k });
  if (opts.backdrop === 'photo') for (const o of objects) tag(o, f.k);
  if (piece >= 0 && current?.poses && !current.packed) fillPoly(g, polygon(current, piece, current.shown[piece]), colour(current, piece), '#fff', 4 / f.k);
  if (moving) draw();
}
function tag(o, k) {
  const s = photo.width / mw, i = o.info, b = o.box || { x: i.x0 * s, y: i.y0 * s, w: (i.x1 - i.x0) * s, h: (i.y1 - i.y0) * s };
  const x = Math.max(0, b.x), y = Math.max(0, b.y), w = Math.min(photo.width, b.x + b.w) - x, h = Math.min(photo.height, b.y + b.h) - y, L = Math.min(w, h, 90) * 0.22;
  g.strokeStyle = '#fff'; g.lineWidth = (o === current ? 3 : 1.5) / k; g.lineJoin = 'miter'; g.beginPath();
  for (const [px, py, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x + w, y + h, -1, -1], [x, y + h, 1, -1]]) { g.moveTo(px + sx * L, py); g.lineTo(px, py); g.lineTo(px, py + sy * L); }
  g.stroke();
  const text = o.sure ? `${o.name}, ${percent(o.sure)} sure` : o.name;
  g.font = `500 ${15 / k}px Jost, sans-serif`; g.textBaseline = 'middle';
  const tw = g.measureText(text).width + 14 / k, th = 24 / k, tx = Math.max(0, Math.min(x, photo.width - tw)), ty = y - th - 5 / k < 0 ? y + 5 / k : y - th - 5 / k;
  g.fillStyle = o === current ? '#fff' : 'rgb(23 32 44 / .85)'; g.fillRect(tx, ty, tw, th);
  g.fillStyle = o === current ? '#17202c' : '#fff'; g.fillText(text, tx + 7 / k, ty + th / 2 + 1 / k);
}

// ---------- pointing ----------

const toPhoto = e => { const r = view.getBoundingClientRect(), f = fit(); return [(e.clientX - r.left - f.x) / f.k, (e.clientY - r.top - f.y) / f.k]; };
const brushRadius = () => +$('brushSize').value / 1000 * Math.max(photo.width, photo.height);
function dab(x, y) {
  const s = mw / photo.width, r = brushRadius() * s, cx = x * s, cy = y * s;
  for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(mh - 1, cy + r); j++) for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(mw - 1, cx + r); i++)
    if ((i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2 <= r * r) current.mask[j * mw + i] = brush;
}
function hit(x, y) {
  for (const o of [current, ...objects.filter(o => o !== current)]) if (o?.poses)
    for (let i = 6; i >= 0; i--) if (contains(polygon(o, i, goal(o)[i]), x, y)) return { o, i };
}
function rescore(o) { o.score = measure(o.mask, mw, mh, o.poses, o.zoom, o.info); colourFromPhoto(o); }

view.addEventListener('pointerdown', e => {
  if (!photo || mode !== 'set' || e.button) return;
  const [x, y] = toPhoto(e);
  if (editing) { view.setPointerCapture(e.pointerId); drag = { paint: true, at: [x, y] }; dab(x, y); tint(current); draw(); return; }
  const h = hit(x, y);
  drag = { x, y, hit: h, moved: false };
  if (h && h.o === current && !h.o.packed && !h.o.busy && (e.pointerType === 'mouse' || piece === h.i)) {
    view.setPointerCapture(e.pointerId); drag.from = { ...h.o.poses[h.i] };
  }
});
view.addEventListener('pointermove', e => {
  if (!photo || mode !== 'set') return;
  const [x, y] = toPhoto(e);
  if (editing) {
    if (drag?.paint) { const [px, py] = drag.at, n = Math.ceil(Math.hypot(x - px, y - py) / (brushRadius() / 2)) || 1; for (let i = 1; i <= n; i++) dab(px + (x - px) * i / n, py + (y - py) * i / n); drag.at = [x, y]; tint(current); }
    draw(); return;
  }
  if (!drag) { const h = hit(x, y); view.style.cursor = h && h.o === current && !h.o.packed ? 'grab' : 'pointer'; return; }
  if (Math.hypot(x - drag.x, y - drag.y) * fit().k > 5) drag.moved = true;
  if (drag.from && drag.moved) {
    const { o, i } = drag.hit, u = unit(o); piece = i;
    o.poses[i] = { ...drag.from, x: drag.from.x + (x - drag.x) / u, y: drag.from.y + (y - drag.y) / u }; o.shown[i] = { ...o.poses[i] }; draw();
  }
});
view.addEventListener('pointerup', async e => {
  const d = drag; drag = null; if (!d || !photo) return;
  if (d.paint) { outlineChanged(); return; }
  if (d.from && d.moved) { settle(d.hit.o, d.hit.i); return; }
  if (d.moved) return;
  if (d.hit) { select(d.hit.o); piece = d.hit.o.packed ? -1 : d.hit.i; list(); draw(); return; }
  if (piece >= 0) { piece = -1; list(); draw(); return; }
  await pick(d.x, d.y);
});
view.addEventListener('pointercancel', () => { if (drag?.paint) outlineChanged(); if (drag?.from) drag.hit.o.poses[drag.hit.i] = drag.from; drag = null; draw(); });

// After a drag, close small gaps by pulling a corner onto a neighbour's corner.
function settle(o, i) {
  const mine = place(i, o.poses[i]); let best = 0.22, move = null;
  o.poses.forEach((p, j) => { if (j === i) return; const q = place(j, p);
    for (let a = 0; a < mine.length; a += 2) for (let b = 0; b < q.length; b += 2) { const dx = q[b] - mine[a], dy = q[b + 1] - mine[a + 1], d = Math.hypot(dx, dy); if (d < best) { best = d; move = [dx, dy]; } } });
  if (move) { o.poses[i].x += move[0]; o.poses[i].y += move[1]; }
  rescore(o); list(); draw();
}
function nudge(change) {
  const o = current; if (!o?.poses || o.packed || o.busy || piece < 0) return false;
  o.poses[piece] = { ...o.poses[piece], ...change(o.poses[piece]) }; rescore(o); list(); draw(); return true;
}
const turnBy = () => opts.angles === 'free' ? Math.PI / 12 : Math.PI / 4;

async function pick(x, y) {
  if (x < 0 || y < 0 || x >= photo.width || y >= photo.height) return;
  const at = Math.floor(y * mh / photo.height) * mw + Math.floor(x * mw / photo.width);
  const known = objects.filter(o => o.mask[at]).sort((a, b) => a.info.area - b.info.area)[0];
  if (known) { select(known); if (!known.poses) request(known); draw(); return; }
  if (!visionOK) { say('Tapping to select needs the vision models, which could not load.', 4000); return; }
  const mine = session; say('Finding what you tapped…'); await paintNow();
  try {
    const mask = tidy(await vision.segment(photo, x, y, mw, mh), mw, mh); if (mine !== session) return;
    if (area(mask) < 60) { say('Nothing clear there. Try tapping nearer its middle.', 4000); return; }
    const o = add('Your pick', mask); select(o); request(o);
  } catch (e) { console.error(e); say('That could not be selected. Try another spot.', 4000); }
}

view.addEventListener('keydown', e => {
  const s = e.shiftKey ? 0.5 : 0.1, k = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
  if (mode !== 'set' || editing || e.metaKey || e.ctrlKey || e.altKey) return;
  let done = false;
  if (k) done = nudge(p => ({ x: p.x + k[0], y: p.y + k[1] }));
  else if (e.key === '[' || e.key === ']') done = nudge(p => ({ a: p.a + (e.key === ']' ? 1 : -1) * turnBy() }));
  else if (e.key.toLowerCase() === 'f' && piece === 6) done = nudge(p => ({ f: 1 - p.f }));
  else if (e.key === 'Enter' && current?.poses && !current.packed) { piece = (piece + 1) % 7; list(); draw(); done = true; }
  else if (e.key === 'Escape') { piece = -1; list(); draw(); }
  if (done) e.preventDefault();
});

// ---------- outline ----------

function setEditing(on) {
  editing = on && !!current; $('fix').setAttribute('aria-pressed', editing); $('fix').textContent = editing ? 'Done' : 'Fix the outline';
  $('brush').hidden = !editing; view.classList.toggle('editing', editing); view.style.cursor = editing ? 'crosshair' : ''; if (editing) piece = -1; draw();
}
let dirty = false;
function outlineChanged() { dirty = true; draw(); }
function finishEditing() {
  const o = current; setEditing(false); if (!dirty) { list(); return; } dirty = false;
  if (area(o.mask) < 60) { removeObject(o); say('That outline was empty, so it was removed.', 4000); return; }
  o.info = maskInfo(o.mask, mw, mh); o.box = null; o.poses = null; o.shown = null; o.score = null; o.zoom = 1; redo(new Set([o])); list();
}
function removeObject(o) {
  const busy = o.busy; dirty = false; setEditing(false); objects = objects.filter(p => p !== o); current = objects[0] || null; piece = -1;
  if (busy) redo(new Set()); list(); draw();
}

// ---------- mosaic, saving, controls ----------

function setMode(m) {
  if (editing) finishEditing();
  mode = m; document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
  $('setPanel').hidden = m !== 'set'; $('mosaicPanel').hidden = m !== 'mosaic';
  if (m === 'mosaic' && !mosaic) makeMosaic(); list(); draw();
}
function makeMosaic() {
  const cols = +$('cols').value; mosaic = buildMosaic(photo, cols); mosaic.picture = drawMosaic(mosaic);
  const n = mosaic.cells.length; $('mosaicNote').textContent = `${n.toLocaleString('en')} squares, ${(n * 7).toLocaleString('en')} pieces. Each square is turned or flipped to follow the photo.`; draw();
}
function save(blob, ext) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `tangram${mode === 'mosaic' ? '-mosaic' : ''}.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function setSVG() {
  const body = objects.filter(o => o.poses).map(o => `<g><title>${o.name}</title>\n` + goal(o).map((p, i) => {
    const q = polygon(o, i, p).map(v => +v.toFixed(2)); return `<polygon points="${q.join(' ')}" fill="${colour(o, i)}"><title>${PIECES[i].name}</title></polygon>`;
  }).join('\n') + '\n</g>').join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${photo.width} ${photo.height}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round">\n${body}\n</svg>\n`;
}
$('png').onclick = () => {
  let c = mosaic?.picture;
  if (mode === 'set') { c = Object.assign(document.createElement('canvas'), { width: photo.width * 2, height: photo.height * 2 }); const x = c.getContext('2d'); x.scale(2, 2); scene(x); }
  c.toBlob(b => save(b, 'png'), 'image/png');
};
$('svg').onclick = () => save(new Blob([mode === 'set' ? setSVG() : mosaicSVG(mosaic)], { type: 'image/svg+xml' }), 'svg');
document.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => setMode(b.dataset.mode); });
document.querySelectorAll('[data-set] button').forEach(b => {
  b.onclick = () => {
    const key = b.parentElement.dataset.set; if (opts[key] === b.dataset.v) return; opts[key] = b.dataset.v;
    b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    if (key === 'angles') redo(new Set(objects.filter(o => o.poses)));
    list(); draw();
  };
});
document.querySelectorAll('[data-brush]').forEach(b => { b.onclick = () => { brush = +b.dataset.brush; document.querySelectorAll('[data-brush]').forEach(x => x.setAttribute('aria-pressed', x === b)); }; });
document.querySelectorAll('[data-turn]').forEach(b => { b.onclick = () => nudge(p => ({ a: p.a + b.dataset.turn * turnBy() })); });
document.querySelector('[data-flip]').onclick = () => nudge(p => ({ f: 1 - p.f }));
$('again').onclick = () => { if (editing) finishEditing(); else request(current, current.poses ? LONG_MS : SEARCH_MS, true); };
$('fold').onclick = () => { current.packed = !current.packed; piece = -1; list(); draw(); };
$('fix').onclick = () => { if (editing) finishEditing(); else { setEditing(true); list(); } };
$('remove').onclick = () => removeObject(current);
let colsTimer; $('cols').oninput = () => { $('colsOut').textContent = $('cols').value; clearTimeout(colsTimer); colsTimer = setTimeout(makeMosaic, 60); };
document.querySelectorAll('[data-pick]').forEach(b => { b.onclick = () => $('file').click(); });
$('file').onchange = e => { if (e.target.files[0]) open(e.target.files[0]); e.target.value = ''; };
document.querySelectorAll('[data-sample]').forEach(b => {
  b.onclick = async () => {
    try { const r = await fetch(`samples/${b.dataset.sample}.jpg`); if (!r.ok) throw 0; open(await r.blob(), title(b.dataset.sample)); }
    catch { say('That sample could not be loaded. Check your connection.', 4000); }
  };
});
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (f) open(f); });
addEventListener('dragover', e => { e.preventDefault(); $('stage').classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('stage').classList.remove('drop'); });
addEventListener('drop', e => { e.preventDefault(); $('stage').classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) open(f); });
new ResizeObserver(draw).observe(view);
