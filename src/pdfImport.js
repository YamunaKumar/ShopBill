// Import a supplier invoice from a PDF: pick the file, draw each page as a picture (our PdfPages
// Android module), read the text with ML Kit (offline), rebuild the printed lines, then parse them.
import { NativeModules } from 'react-native';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import { pick, types, errorCodes, isErrorWithCode } from '@react-native-documents/picker';
import { parseInvoice } from './invoiceParse';

const SCALE = 3;      // 3x the PDF size: small invoice text becomes large enough for ML Kit
const MAX_PAGES = 10;
const EXTRA_HSN = ['8471', '8473', '8536', '8529', '8528']; // mouse, keyboards, plugs, phone parts, TVs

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

// What the parser needs to know from the database: our shops' GSTINs, brand names, HSN codes and GST rates.
export async function importContext(d) {
  const shops = await d.getAllAsync("SELECT gstin FROM shops WHERE gstin IS NOT NULL AND gstin<>''");
  const brands = (await d.getAllAsync('SELECT brand FROM brands')).map(b => ({
    brand: b.brand.split('/')[0].trim(), names: b.brand.split('/').map(x => x.trim().toLowerCase()).filter(Boolean),
  }));
  const hsn = await d.getAllAsync("SELECT hsn4, gst_rate FROM hsn_master WHERE hsn4 IS NOT NULL AND hsn4<>''");
  const hsnRates = {};
  for (const h of hsn) hsnRates[h.hsn4] = h.gst_rate;
  const products = await d.getAllAsync('SELECT id, hsn, ean, article_no, model, invoice_name, manufacturer, category, subcategory, brand, ram, storage, color, extra FROM products');
  // HSN codes of saved products count as known too (any code the shop has bought before)
  const prodHsn = products.map(p => (p.hsn || '').slice(0, 4)).filter(x => /^\d{4}$/.test(x));
  // fees remembered from earlier invoices (delivery fee...): shown as service charges, never stock
  const fees = await d.getAllAsync('SELECT name, hsn, match FROM fees');
  // accessory types the shop added (Smart Watch...): recognised in item descriptions
  const subcats = (await d.getAllAsync('SELECT name FROM subcats ORDER BY id')).map(r => r.name);
  return { shopGstins: shops.map(s => s.gstin), brands, products, fees, subcats,
    hsnPrefixes: [...new Set([...hsn.map(h => h.hsn4), ...EXTRA_HSN, ...prodHsn])], hsnRates };
}

// Reads the PDF's pages (the slow part: a few seconds per page). The rows are kept by the screen so the
// invoice can be read again after products are added, without picking the file again.
export async function readInvoiceRows(uri) {
  const rows = await readPdfRows(uri);
  // Debug builds only: print what ML Kit read, row by row (adb logcat -s ReactNativeJS), to tune the parser.
  if (__DEV__) rows.forEach(r => console.warn('PDFROW', JSON.stringify({ p: r.page, y: +r.y.toFixed(4), c: r.cells.map(c => [c.text, +c.x.toFixed(3), +c.w.toFixed(3)]) })));
  if (!rows.length) throw new Error('No text was found in this PDF. Is it a blank or a photo-quality scan?');
  return rows;
}

// Finds the invoice details in the rows, using the current Products list (fast: no PDF reading).
// hsnOverrides: { lineKey: hsn } for HSNs corrected on the invoice page.
export async function parseInvoiceRows(rows, d, hsnOverrides = {}) {
  return parseInvoice(rows, { ...(await importContext(d)), hsnOverrides });
}
