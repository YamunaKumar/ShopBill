// Box-label reading in the browser (Yamuna, 2026-12-12; replaces tesseract.js). Used by the web scanners only.
// Two engines on the same picture, at the same time:
//   - ZXing (@zxing/library): the barcodes / QR codes -> IMEI numbers, serial number, EAN
//   - PaddleOCR.js (PP-OCRv5 mobile, in its own worker): the printed text -> brand, model, price, IMEI, serial ...
// The picture is only held in memory while it is read; it is never saved (no file, no database, no IndexedDB).
// First use downloads the reading models (about 25-30 MB, then kept by the browser), so it needs internet once.
import { BarcodeFormat, BinaryBitmap, DecodeHintType, HTMLCanvasElementLuminanceSource, HybridBinarizer, MultiFormatReader } from '@zxing/library';

// ---------- PaddleOCR ----------
// the picture is looked at no bigger than 960 px for finding the text (faster; the label text is still found)
const READ = { textDetLimitSideLen: 960, textDetLimitType: 'max' };
let paddle = null;
export const paddleReady = () => (paddle = paddle || (async () => {
  const { PaddleOCR } = await import('@paddleocr/paddleocr-js');
  const ocr = await PaddleOCR.create({
    textDetectionModelName: 'PP-OCRv5_mobile_det',
    textRecognitionModelName: 'PP-OCRv5_mobile_rec', // reads English letters and digits (and Chinese)
    ortOptions: { backend: 'auto' },
    worker: true, // the reading runs beside the page, so the page (and the barcode reading) does not freeze
  });
  // warm-up: the first reading is slow (the engine prepares itself), so do it now on a tiny picture,
  // while the label is still being lined up (measured: first read 9 s, later reads 1.6-3 s)
  const c = document.createElement('canvas'); c.width = 320; c.height = 80;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 320, 80); g.fillStyle = '#000'; g.font = '28px Arial'; g.fillText('IMEI 1234', 10, 50);
  await ocr.predict(c, READ).catch(() => {});
  return ocr;
})().catch(e => { paddle = null; throw e; }));

// the text boxes found -> lines of text, top to bottom, left to right (boxes at about the same height = one line)
export function itemsToText(items) {
  const boxes = (items || []).filter(x => x && x.text && String(x.text).trim()).map(x => {
    const ys = x.poly.map(p => p[1]), xs = x.poly.map(p => p[0]);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    return { text: String(x.text).trim(), x: Math.min(...xs), mid: (top + bottom) / 2, h: Math.max(1, bottom - top) };
  }).sort((a, b) => a.mid - b.mid);
  const lines = [];
  for (const b of boxes) {
    const line = lines.find(l => Math.abs(l.mid - b.mid) < Math.min(l.h, b.h) * 0.6);
    if (line) { line.items.push(b); line.mid = (line.mid + b.mid) / 2; } else lines.push({ mid: b.mid, h: b.h, items: [b] });
  }
  return lines.sort((a, b) => a.mid - b.mid).map(l => l.items.sort((a, b) => a.x - b.x).map(b => b.text).join(' ')).join('\n');
}

export async function readText(canvas) {
  const ocr = await paddleReady();
  const [res] = await ocr.predict(canvas, READ);
  return itemsToText(res && res.items);
}

// ---------- ZXing ----------
const hints = new Map([
  [DecodeHintType.TRY_HARDER, true],
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.CODE_93, BarcodeFormat.EAN_13,
    BarcodeFormat.UPC_A, BarcodeFormat.ITF, BarcodeFormat.QR_CODE, BarcodeFormat.DATA_MATRIX]],
]);
const decodeOne = canvas => {
  const r = new MultiFormatReader(); r.setHints(hints);
  try { return r.decode(new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)))).getText(); } catch (e) { return null; }
};
const part = (src, y, h) => {
  const c = document.createElement('canvas'); c.width = src.width; c.height = h;
  c.getContext('2d').drawImage(src, 0, y, src.width, h, 0, 0, src.width, h);
  return c;
};
const pause = () => new Promise(r => setTimeout(r, 0)); // lets the page draw between pieces
// A label has several barcodes stacked (IMEI 1, IMEI 2, serial ...) and ZXing finds one per picture, so the picture
// is cut into overlapping horizontal strips and each strip is read. Returns the codes found, top to bottom.
export async function readBarcodes(canvas) {
  const found = [];
  const add = v => { const t = String(v || '').trim(); if (t && !found.includes(t)) found.push(t); };
  add(decodeOne(canvas));
  for (const n of [6, 10]) {             // strips of 1/6 and 1/10 of the height, each overlapping the next by half
    // the finer strips only when the first pass found fewer than 2 IMEI barcodes (saves about a second)
    if (n === 10 && found.filter(x => /^\d{15}$/.test(x)).length >= 2) break;
    const h = Math.max(24, Math.round(canvas.height / n)), step = Math.max(12, Math.round(h / 2));
    for (let y = 0; y + h <= canvas.height + step; y += step) {
      add(decodeOne(part(canvas, Math.min(y, canvas.height - h), h)));
      await pause();
    }
  }
  return found;
}

// ---------- the picture ----------
// photo (ImageBitmap / video / canvas) -> a canvas of the part `crop` ({x,y,w,h} as fractions), at most `maxW` px wide
export function toCanvas(src, crop = { x: 0, y: 0, w: 1, h: 1 }, maxW = 1600) {
  const W = src.videoWidth || src.width, H = src.videoHeight || src.height;
  if (!W || !H) return null;
  const sx = Math.round(W * crop.x), sy = Math.round(H * crop.y), sw = Math.round(W * crop.w), sh = Math.round(H * crop.h);
  const k = Math.min(1, maxW / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

// both engines at once on one picture -> { codes: [barcode texts], text: 'lines of printed text' }
export async function readLabelImage(canvas) {
  const [codes, text] = await Promise.all([readBarcodes(canvas).catch(() => []), readText(canvas)]);
  return { codes, text };
}

// the sharpest still picture the camera gives: a real photo (ImageCapture), else the current video frame.
// Waits at most 1.5 s for the photo.
export async function takePhoto(video, track) {
  if (track && typeof window.ImageCapture === 'function') {
    try {
      const blob = await Promise.race([new window.ImageCapture(track).takePhoto(), new Promise(res => setTimeout(() => res(null), 1500))]);
      if (blob) return await window.createImageBitmap(blob);
    } catch (e) { /* fall back to the video frame */ }
  }
  const c = document.createElement('canvas');
  c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  return c;
}

// the text in the current video frame (the live barcode scanner's fallback for printed IMEI numbers)
export const readFrame = video => readText(toCanvas(video));
