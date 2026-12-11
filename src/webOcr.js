// Text reading (OCR) from the camera in the browser, with tesseract.js. Used by the web scanners only.
// The reading files (about 5 MB) are downloaded the first time, so the first read needs internet.
let workerReady = null;
export const ocrWorker = () => (workerReady = workerReady || (async () => {
  const { createWorker } = await import('tesseract.js');
  return createWorker('eng');
})().catch(e => { workerReady = null; throw e; }));

// A picture (video, photo bitmap or canvas) -> a canvas of the part inside `crop` ({ x, y, w, h } as fractions
// of the picture), scaled to between `minW` and 2400 px wide (small text gets bigger, big phone photos faster).
// mode: 'gray' (grey, more contrast), 'color' (as taken), 'bw' (pure black and white, for faint or shiny labels).
export function prepare(src, crop = { x: 0, y: 0, w: 1, h: 1 }, minW = 1600, mode = 'gray') {
  const W = src.videoWidth || src.width, H = src.videoHeight || src.height;
  if (!W || !H) return null;
  const sx = Math.round(W * crop.x), sy = Math.round(H * crop.y), sw = Math.round(W * crop.w), sh = Math.round(H * crop.h);
  const k = Math.min(Math.max(1, minW / sw), 2400 / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: mode === 'bw' });
  g.filter = mode === 'color' ? 'none' : 'grayscale(1) contrast(1.4)';
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (mode === 'bw') toBlackWhite(g, c.width, c.height);
  return c;
}

// Otsu threshold: every pixel becomes black or white, at the level that best splits text from background.
function toBlackWhite(g, w, h) {
  const img = g.getImageData(0, 0, w, h), d = img.data, hist = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) hist[d[i]] += 1;
  const total = w * h;
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, level = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * ((sumB / wB) - ((sum - sumB) / wF)) ** 2;
    if (between > best) { best = between; level = t; }
  }
  for (let i = 0; i < d.length; i += 4) { const v = d[i] > level ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; }
  g.putImageData(img, 0, 0);
}

// psm: tesseract page layout. '3' = normal blocks of text, '11' = scattered text (labels with barcodes and boxes).
export async function readCanvas(c, psm = '3') {
  if (!c) return '';
  const w = await ocrWorker();
  await w.setParameters({ tessedit_pageseg_mode: psm });
  const { data } = await w.recognize(c);
  return (data && data.text) || '';
}

// Reads a label photo in several ways (grey / colour / black-and-white, block and scattered layout), adding up
// what each finds, and stops early once IMEI 1, model, RAM and storage are all there.
// parse(text) -> { field: value }. done(p): enough found, stop early. Returns { p, raw }.
export async function readLabel(src, crop, parse, done = p => p.imei && p.model && p.ram && p.storage) {
  const tries = [['gray', '3'], ['gray', '11'], ['bw', '11'], ['color', '3'], ['bw', '3']];
  let p = {}, raw = '';
  for (const [mode, psm] of tries) {
    const text = await readCanvas(prepare(src, crop, 2000, mode), psm);
    raw += `\n${text}`;
    p = mergeFound(p, parse(text));
    if (done(p)) break;
  }
  // and once more on all the text together (a label word read in one try, its value in another)
  p = mergeFound(p, parse(raw));
  return { p, raw: raw.trim() };
}

// keeps what was found first; a later read fills only what is missing (an IMEI already in the other box is skipped)
export function mergeFound(a, b) {
  const n = { ...a };
  for (const [k, v] of Object.entries(b || {})) {
    if (!v || n[k]) continue;
    if (k === 'imei' && v === n.imei2) continue;
    if (k === 'imei2' && v === n.imei) continue;
    n[k] = v;
  }
  return n;
}

// Reads the text in the current video frame; '' when nothing could be read.
export const readFrame = video => readCanvas(prepare(video));

// The sharpest still picture the camera gives: a real photo (ImageCapture, phones: full camera resolution),
// else the current video frame.
export async function takePhoto(video, track) {
  if (track && typeof window.ImageCapture === 'function') {
    try {
      const blob = await new window.ImageCapture(track).takePhoto();
      return await window.createImageBitmap(blob);
    } catch (e) { /* fall back to the video frame */ }
  }
  const c = document.createElement('canvas');
  c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  return c;
}
