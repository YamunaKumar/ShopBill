// Phone: pick a supplier-invoice PDF and read its text. Each page is drawn as a picture (our PdfPages Android
// module) and read with ML Kit (offline). The browser version is pdfRead.web.js (the text straight from the PDF).
import { NativeModules } from 'react-native';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import { pick, types, errorCodes, isErrorWithCode } from '@react-native-documents/picker';

const SCALE = 3;      // 3x the PDF size: small invoice text becomes large enough for ML Kit
const MAX_PAGES = 10;

// Opens the file picker. Returns the picked PDF's uri, or null if the user cancelled.
export async function pickPdf() {
  try {
    const [f] = await pick({ type: [types.pdf], mode: 'import' });
    return f ? f.uri : null;
  } catch (e) {
    if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) return null;
    throw e;
  }
}

// One row per printed line: ML Kit lines whose vertical centres are close are put together, left to right.
function toRows(lines, page, W, H) {
  const items = lines.filter(l => l.frame && l.text.trim())
    .map(l => ({ text: l.text.trim(), x: l.frame.left / W, w: l.frame.width / W, cy: (l.frame.top + l.frame.height / 2) / H, h: l.frame.height / H }))
    .sort((a, b) => a.cy - b.cy);
  const rows = [];
  for (const it of items) {
    const last = rows[rows.length - 1];
    // same printed line only: text half a line lower (wrapped table cells) starts a new row
    if (last && Math.abs(it.cy - last.cy) < 0.35 * Math.min(it.h, last.h)) last.cells.push(it);
    else rows.push({ page, cy: it.cy, h: it.h, cells: [it] });
  }
  return rows.map(r => ({ page, y: r.cy, cells: r.cells.sort((a, b) => a.x - b.x).map(({ text, x, w }) => ({ text, x, w })) }));
}

export async function readPdfRows(uri) {
  if (!NativeModules.PdfPages) throw new Error('PDF reading is not in this build of the app. Rebuild and reinstall the app.');
  const pages = await NativeModules.PdfPages.render(uri, SCALE, MAX_PAGES);
  const rows = [];
  for (let i = 0; i < pages.length; i++) {
    const res = await TextRecognition.recognize(pages[i].uri);
    const lines = res.blocks.flatMap(b => b.lines);
    rows.push(...toRows(lines, i + 1, pages[i].width, pages[i].height));
  }
  return rows;
}
