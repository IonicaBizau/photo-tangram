// Object detection and tap-to-select segmentation, both on this device.
// The library and models are only fetched once a photo is opened.
const at = p => new URL(p, import.meta.url).href;
const files = {
  wasmLoaderPath: at('../vendor/mediapipe/wasm/vision_wasm_internal.js'),
  wasmBinaryPath: at('../vendor/mediapipe/wasm/vision_wasm_internal.wasm'),
};
let ready;

export function load() {
  ready ??= (async () => {
    const { ObjectDetector, InteractiveSegmenter } = await import('../vendor/mediapipe/vision_bundle.mjs');
    const detector = await ObjectDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: at('../models/efficientdet_lite0.tflite'), delegate: 'CPU' },
      runningMode: 'IMAGE', scoreThreshold: 0.35, maxResults: 12,
    });
    const segmenter = await InteractiveSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: at('../models/magic_touch.tflite'), delegate: 'CPU' },
      outputConfidenceMasks: true, outputCategoryMask: false,
    });
    return { detector, segmenter };
  })();
  ready.catch(() => { ready = null; });   // allow another try
  return ready;
}

/** Objects in the canvas: [{ name, score, box: { x, y, w, h } }], boxes in canvas pixels. */
export async function detect(canvas) {
  const { detector } = await load(), kept = [];
  for (const d of detector.detect(canvas).detections) {
    const b = d.boundingBox, c = d.categories[0], box = { x: b.originX, y: b.originY, w: b.width, h: b.height };
    // The same thing is sometimes reported twice under two names: keep the surer one.
    if (!kept.some(k => boxOverlap(k.box, box) > 0.6)) kept.push({ name: c.categoryName, score: c.score, box });
  }
  return kept;
}

export function boxOverlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return w * h / (a.w * a.h + b.w * b.h - w * h);
}

/** Mask (w x h) of whatever lies at the point (canvas pixels). */
export async function segment(canvas, x, y, w, h) {
  const { segmenter } = await load(), mask = new Uint8Array(w * h);
  segmenter.segment(canvas, { keypoint: { x: x / canvas.width, y: y / canvas.height } }, result => {
    const m = result.confidenceMasks.at(-1), src = m.getAsFloat32Array();
    for (let r = 0, i = 0; r < h; r++) {
      const row = Math.floor((r + 0.5) * m.height / h) * m.width;
      for (let c = 0; c < w; c++, i++) mask[i] = src[row + Math.floor((c + 0.5) * m.width / w)] > 0.5 ? 1 : 0;
    }
  });
  return mask;
}
