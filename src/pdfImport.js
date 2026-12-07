// Import a supplier invoice from a PDF: pick the file, read its printed lines (phone: ML Kit on pictures of the
// pages, src/pdfRead.js; browser: the PDF's own text, src/pdfRead.web.js), then parse them.
import { parseInvoice } from './invoiceParse';
import { pickPdf, readPdfRows } from './pdfRead';

export { pickPdf };

const EXTRA_HSN = ['8471', '8473', '8536', '8529', '8528']; // mouse, keyboards, plugs, phone parts, TVs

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
