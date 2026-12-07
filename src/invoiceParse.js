// Reads a supplier invoice from OCR text rows and returns the details for a supplier invoice.
// Pure JavaScript (no React Native), so it can be tested on a PC: node scripts/test-invoice-parse.mjs
//
// Input rows: [{ page, y, cells: [{ text, x, w }] }] in reading order, with x, w and y as fractions
// of the page (0 to 1). Each row is one printed line of the invoice; cells are the separate text
// pieces on that line from left to right (table columns end up as separate cells).
//
// Two table layouts are handled:
//  - "one line per item" (Tally): description, HSN, qty and amount on one line, IMEIs ("Batch") on lines below;
//  - "wrapped items" (Reliance / JioMart): the description wraps onto two lines and the HSN, IMEI and
//    amounts sit between them, so each item's text is collected from the lines around it.
//
// Checks built in so misread text is not saved: GSTINs must pass the GSTIN check digit, IMEIs the
// IMEI (Luhn) check digit and barcodes (EAN / UPC) their check digit. Anything doubtful goes into
// `problems`; the screen only saves automatically when `problems` is empty.

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];
const RAMS = [1, 2, 3, 4, 6, 8, 12, 16, 24];
const STORAGES = [16, 32, 64, 128, 256, 512, 1024];
const COLOURS = ['black', 'blue', 'green', 'white', 'gold', 'silver', 'purple', 'red', 'grey', 'gray', 'pink', 'violet', 'orange',
  'yellow', 'titanium', 'cyan', 'mint', 'lavender', 'graphite', 'bronze', 'brown', 'beige', 'cream', 'teal', 'aqua', 'navy', 'peach', 'lime'];
const COMPANY_RE = /\b(limited|ltd|pvt|private|llp|inc|corporation|corp|company|co\.|enterprises?|traders?|trading|agenc(y|ies)|distributors?|communications?|mobiles?|phones?|cellular|telecom|electronics|retail|marketing|associates|sales|store|centre|center|world|india)\b/i;
const HEADING_RE = /tax\s*invoice|e-?invoice|\birn\b|ack\.?\s*(no|date)|original|duplicate|triplicate|e-?way|^seller|^from\b|^supplier\b|^bill\s*from|:\s*$/i;

// ---- check digits ----
export function gstinValid(g) {
  if (!GSTIN_RE.test(g)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = B36.indexOf(g[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return B36[(36 - (sum % 36)) % 36] === g[14];
}
export function luhnValid(s) {
  if (!/^\d{15}$/.test(s)) return false;
  let t = 0;
  for (let i = 0; i < s.length; i++) {
    let d = +s[s.length - 1 - i];
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    t += d;
  }
  return t % 10 === 0;
}
// Barcode check digit: EAN-8, UPC-A (12 digits) and EAN-13 all use the same rule.
export function eanValid(s) {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(s)) return false;
  let t = 0;
  const body = s.slice(0, -1);
  for (let i = 0; i < body.length; i++) t += +body[body.length - 1 - i] * (i % 2 ? 1 : 3);
  return (10 - (t % 10)) % 10 === +s[s.length - 1];
}

// OCR mixes up O/0, I/1, S/5, B/8, Z/2. Fix them by the position they sit in a GSTIN, then test the check digit.
const toDigit = c => ({ O: '0', D: '0', Q: '0', I: '1', L: '1', S: '5', B: '8', Z: '2', G: '6' }[c] || c);
const toLetter = c => ({ 0: 'O', 1: 'I', 5: 'S', 8: 'B', 2: 'Z', 6: 'G' }[c] || c);
function fixGstin(raw) {
  const t = raw.toUpperCase();
  if (t.length !== 15) return null;
  const c = t.split('');
  [0, 1, 7, 8, 9, 10].forEach(i => { c[i] = toDigit(c[i]); });
  [2, 3, 4, 5, 6, 11].forEach(i => { c[i] = toLetter(c[i]); });
  if (c[13] === '2') c[13] = 'Z';
  const g = c.join('');
  return gstinValid(g) ? g : null;
}
// Whole 15-character words only, so pieces of an IRN, order number or QR text are never taken for a GSTIN.
const gstinsIn = text => (text.toUpperCase().match(/\b[0-9A-Z]{15}\b/g) || []).map(fixGstin).filter(Boolean);

// ---- small helpers ----
const rowText = r => r.cells.map(c => c.text).join(' | ');
const overlaps = (a, b, pad = 0.01) => a.x - pad < b.x + b.w && a.x + a.w + pad > b.x;
// 1,23,456.78 / 16,319.04 / 10,499 / 845.50, and "6.809" (OCR read the thousands comma as a dot) = 6,809
const AMOUNT_RE = /(?:^|[^\d.,])(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{1,3}\.\d{3}|\d+\.\d{2})(?![\d])/g;
export function amountsIn(text) {
  const out = [];
  let m;
  AMOUNT_RE.lastIndex = 0;
  while ((m = AMOUNT_RE.exec(text))) out.push(Number(/^\d{1,3}\.\d{3}$/.test(m[1]) ? m[1].replace('.', '') : m[1].replace(/,/g, '')));
  return out;
}
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
// A long run of letters and digits with no spaces (IRN / Ack / QR text), not a name.
const isCode = t => { const s = t.trim(); return /^[A-Za-z0-9]{16,}$/.test(s) && (s.match(/\d/g) || []).length >= 4; };

// Date, with the time when one is printed next to it (29/10/2026 10:43:40)
export function parseDate(text) {
  const t = text.replace(/\s+/g, ' ');
  let dt = null, rest = '';
  let m = /\b(\d{1,2})[-/. ]([A-Za-z]{3,4})[A-Za-z]*[-/., ]+(\d{2}|\d{4})\b/.exec(t);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) dt = mkDate(+m[1], MONTHS[m[2].toLowerCase()], +m[3]);
  if (!dt && (m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(t))) dt = mkDate(+m[1], +m[2] - 1, +m[3]);
  if (!dt && (m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t))) dt = mkDate(+m[3], +m[2] - 1, +m[1]);
  if (!dt) return null;
  rest = t.slice(m.index + m[0].length);
  const tm = /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i.exec(rest);
  if (tm) {
    let h = +tm[1];
    if (tm[3] && /pm/i.test(tm[3]) && h < 12) h += 12;
    if (tm[3] && /am/i.test(tm[3]) && h === 12) h = 0;
    if (h < 24 && +tm[2] < 60) { dt.setHours(h, +tm[2]); dt.hasTime = true; }
  }
  return dt;
}
function mkDate(d, mo, y) {
  if (y < 100) y += 2000;
  const dt = new Date(y, mo, d);
  return dt.getFullYear() === y && dt.getMonth() === mo && dt.getDate() === d ? dt : null;
}

// Value for a label: in the same cell after the label, else the next cell on the right, else the cell just below.
function valueNear(rows, labelRe, accept) {
  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i].cells;
    for (let j = 0; j < cells.length; j++) {
      const c = cells[j];
      const m = labelRe.exec(c.text);
      if (!m) continue;
      const after = c.text.slice(m.index + m[0].length).replace(/^[\s:.#-]+/, '').trim();
      if (after && accept(after)) return accept(after);
      if (cells[j + 1] && accept(cells[j + 1].text)) return accept(cells[j + 1].text);
      for (let k = i + 1; k < Math.min(i + 3, rows.length); k++) {
        if (rows[k].page !== rows[i].page) break;
        const below = rows[k].cells.find(b => overlaps(b, c, 0));
        if (below && accept(below.text)) return accept(below.text);
      }
    }
  }
  return null;
}
const invoiceNoOf = t => {
  // OCR sometimes puts a space inside the number ("SJ99993265751 06"): join short number pieces that follow it
  let v = '';
  for (const k of t.trim().split(/\s+/)) {
    const x = k.replace(/[|,;]+$/, '');
    if (!v) v = x;
    else if (/^\d{1,4}$/.test(x) && /\d$/.test(v)) v += x;
    else break;
  }
  return /\d/.test(v) && /^[A-Z0-9][A-Z0-9/\-_.]{1,29}$/i.test(v) && !parseDate(v) ? v.toUpperCase() : null;
};

// ---- phones: brand, RAM / storage, colour from the item description ----
function phoneDetails(desc, brands) {
  const out = { brand: '', ram: '', storage: '', color: '' };
  const low = desc.toLowerCase();
  const first = (low.split(/\s+/)[0] || '').replace(/[^a-z0-9+]/g, '');
  const esc = n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // a brand named in the text ("OPPO F35"), or the first word being the start of a brand ("Moto" = Motorola)
  const b = brands.find(x => x.names.some(n => new RegExp(`\\b${esc(n)}\\b`, 'i').test(low)))
    || (first.length >= 3 && brands.find(x => x.names.some(n => n.startsWith(first))));
  out.brand = b ? b.brand : (desc.split(/\s+/)[0] || '');
  let m = /(\d{1,2})\s*(?:gb)?\s*[/+]\s*(\d{2,4}|1)\s*(gb|tb)?\b/i.exec(desc);
  if (!m) { // "power 4 128" at the end: RAM then storage
    const e = /\b(\d{1,2})\s+(\d{2,4})\s*(gb)?\s*$/i.exec(desc);
    if (e && RAMS.includes(+e[1]) && STORAGES.includes(+e[2])) m = e;
  }
  if (m) {
    out.ram = `${+m[1]} GB`;
    out.storage = (m[3] || '').toLowerCase() === 'tb' || m[2] === '1' || m[2] === '1024' ? '1 TB' : `${+m[2]} GB`;
  }
  const words = desc.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = words.length - 1; i >= 0; i--) {
    if (COLOURS.includes(words[i].toLowerCase())) {
      const prev = words[i - 1];
      out.color = prev && /^[A-Za-z]{3,}$/.test(prev) && !/gb$/i.test(prev) && !/^[45]g$/i.test(prev) ? `${prev} ${words[i]}` : words[i];
      break;
    }
  }
  return out;
}
function accessoryType(desc, hsn = '', own = []) {
  const d = desc.toLowerCase();
  // a type the shop added (Smart Watch): its last word in the description ("Noise ColorFit Smartwatch")
  const mine = own.find(x => { const w = x.toLowerCase().split(/\s+/).pop(); return w.length >= 4 && d.includes(w); });
  if (mine) return mine;
  if (/power\s*bank/.test(d)) return 'Power bank';
  if (/mouse\s*pad/.test(d)) return 'Mouse pad';
  if (/\bmouse\b/.test(d)) return 'Mouse';
  if (/charg|adapt|adopt/.test(d)) return 'Charger';
  if (/head|ear|bud|tws|neckband|airdopes/.test(d)) return 'Headset';
  // no type word in the name ("Reconnect PB1013"): the HSN tells it (as in the HSN list)
  if (/^8507/.test(hsn)) return 'Power bank';
  if (/^8504/.test(hsn)) return 'Charger';
  if (/^8518/.test(hsn)) return 'Headset';
  return null;
}

/**
 * ctx: { shopGstins: [string], brands: [{ brand, names: [lowercase] }], hsnPrefixes: [string], hsnRates: { hsn4: gst% } }
 * Returns { supplierGstin, buyerGstin, supplierName, supplierAddress, invoiceNo, date, irn, total, goodsTotal,
 *           charges: [{ name, amount }], lines, problems }
 */
export function parseInvoice(rawRows, ctx) {
  const problems = [];
  // OCR sometimes adds accents to capitals (Š, Ž in "Supply Štate GSTIN: ...1ŽW"): remove them
  const plain = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const rows = rawRows.map(r => ({ ...r, cells: r.cells.map(c => ({ ...c, text: plain(c.text) })) }));
  const all = rows.map(rowText).join('\n');

  // 1. GSTINs: the buyer is the one that is one of our shops (else the second found); the seller is the other.
  const gst = [];
  for (const g of gstinsIn(all)) if (!gst.includes(g)) gst.push(g);
  const buyerGstin = gst.find(g => ctx.shopGstins.includes(g)) || gst[1] || '';
  const supplierGstin = gst.find(g => g !== buyerGstin) || '';
  if (!supplierGstin) problems.push('Could not read the supplier GSTIN.');

  // 2. Supplier name and address.
  let supplierName = '', supplierAddress = '';
  const gRowIdx = rows.findIndex(r => r.cells.some(c => gstinsIn(c.text).includes(supplierGstin)));
  if (gRowIdx >= 0) {
    const gCell = rows[gRowIdx].cells.find(c => gstinsIn(c.text).includes(supplierGstin));
    // name: a company-looking line above the supplier GSTIN ("... Limited", "... Communications")
    const top = rows.slice(0, gRowIdx + 1).filter(r => r.page === rows[gRowIdx].page);
    for (const r of top) {
      const c = r.cells.find(x => COMPANY_RE.test(x.text) && !/[:@]/.test(x.text) && x.text.length <= 60 && !HEADING_RE.test(x.text) && !gstinsIn(x.text).length);
      if (c) { supplierName = c.text.trim(); break; }
    }
    // address: the text block above the GSTIN in the same column, plus the start of the GSTIN line
    const block = [];
    for (let i = gRowIdx - 1; i >= 0 && rows[i].page === rows[gRowIdx].page && block.length < 8; i--) {
      const c = rows[i].cells.find(x => Math.abs(x.x - gCell.x) < 0.08);
      if (!c) { if (block.length) break; continue; }
      if (HEADING_RE.test(c.text.trim()) || isCode(c.text)) { if (block.length) break; continue; }
      block.unshift(c.text.trim());
    }
    const lead = gCell.text.replace(/[,\s]*(supply\s*state\s*)?gstin.*$/i, '').trim();
    if (lead && !/^gstin/i.test(gCell.text.trim())) block.push(lead);
    if (!supplierName) supplierName = block.shift() || '';
    else if (block[0] === supplierName) block.shift();
    supplierAddress = block.join(', ');
  }

  // 2b. Buyer (our shop) name and address, shown on the form. Taken from the text above the buyer GSTIN in the
  //     same column: a "Name of the Customer : ..." / "Buyer Name : ..." line, else the first line under "Buyer" / "Bill to".
  //     The shop's GSTIN may be printed twice (Bill To and Ship To): the Bill To / Buyer block is preferred.
  const buyerBlock = (ri, cell) => {
    const above = [];
    let heading = '';
    for (let i = ri - 1; i >= 0 && i >= ri - 14 && rows[i].page === rows[ri].page; i--) {
      const c = rows[i].cells.find(x => Math.abs(x.x - cell.x) < 0.08);
      if (!c) continue;
      if (/buyer|bill\s*to|consignee|ship\s*to|billed\s*to/i.test(c.text) && !/:\s*\S/.test(c.text)) { heading = c.text; break; }
      above.unshift(c.text.trim());
    }
    let name;
    const nameIdx = above.findIndex(t => /name\s*(of\s*the\s*)?(customer|buyer|party)?\s*:/i.test(t));
    if (nameIdx >= 0) { name = above[nameIdx].replace(/^.*?:\s*/, '').trim(); above.splice(0, nameIdx + 1); } else name = above.shift() || '';
    const skip = /^(relationship|email|e-mail|mobile|phone|pan|state\s*code|place\s*of\s*supply|customer\s*(id|type|order)|gstin)/i;
    return { heading, name, address: above.filter(t => !skip.test(t) && !/:\s*(na|xxx?)?\s*$/i.test(t)).join(', ') };
  };
  const blocks = [];
  if (buyerGstin) {
    rows.forEach((r, i) => r.cells.forEach(c => { if (gstinsIn(c.text).includes(buyerGstin)) blocks.push(buyerBlock(i, c)); }));
  }
  const bb = blocks.find(b => /bill|buyer/i.test(b.heading)) || blocks[0] || { name: '', address: '' };
  const buyerName = bb.name, buyerAddress = bb.address;

  // 3. Invoice number and date.
  const invoiceNo = valueNear(rows, /invoice\s*(?:no\b\.?|number|#)|\binv\.?\s*no\b\.?|\bbill\s*no\b\.?/i, invoiceNoOf) || '';
  if (!invoiceNo) problems.push('Could not read the invoice number.');
  const date = valueNear(rows, /\bdated\b|invoice\s*date|\bdate\b/i, parseDate) || parseDate(all);
  if (!date) problems.push('Could not read the invoice date.');
  // The IRN is not imported: OCR misreads its letters (f as 1, 0 as O) and an IRN has no check digit to catch that.
  const irn = '';

  // 4. Printed total: the largest amount on any "total" row.
  let total = 0, totalIdx = -1;
  rows.forEach((r, i) => {
    const t = rowText(r);
    if (/total/i.test(t) && !/sub\s*total|taxable|total\s*tax\b|discount|no\.\s*of/i.test(t)) {
      const a = amountsIn(t);
      if (a.length && Math.max(...a) > total) { total = Math.max(...a); totalIdx = i; }
    }
  });
  if (!total) problems.push('Could not read the invoice total.');
  const end = totalIdx >= 0 ? totalIdx : rows.length;

  // Overall tax rate (CGST 9% + SGST 9%, or IGST 18%) for item rows that do not print their own rate.
  let docRate = null;
  const cg = /cgst[^%\n]*?(\d{1,2}(?:\.\d+)?)\s*%/i.exec(all), ig = /igst[^%\n]*?(\d{1,2}(?:\.\d+)?)\s*%/i.exec(all);
  if (cg) docRate = 2 * Number(cg[1]); else if (ig) docRate = Number(ig[1]);
  const hasTaxRows = /\b(cgst|sgst|igst)\b/i.test(all);

  // 5. Table rows: goods have an HSN from our list, services (fees, freight) a SAC code starting 99. Both have an amount after the code.
  // The code is a word of its own, but OCR often joins it with the next column to its left or right in one cell
  // ("358750989396153 85171300"): text before it in that cell counts as the column before, text after it as the next.
  const hsnRe = new RegExp(`(?:^|[\\s|:])((?:${ctx.hsnPrefixes.join('|')})\\d{0,4})(?=$|[\\s|])`);
  const sacRe = /(?:^|[\s|:])(99\d{4})(?=$|[\s|])/;
  // A code the app does not know yet is still found when it sits under the table's "HSN" heading, so a new
  // product shows up on the invoice page instead of being skipped.
  const hsnHeadIdx = rows.findIndex((r, i) => i < end && r.cells.some(c => /\bhsn/i.test(c.text)));
  const hsnHead = hsnHeadIdx >= 0 ? rows[hsnHeadIdx].cells.find(c => /\bhsn/i.test(c.text)) : null;
  const anyCodeRe = /(?:^|[\s|:])(\d{4}(?:\d{2}){0,2})(?=$|[\s|])/;
  const inHsnCol = (c, i) => hsnHead && i > hsnHeadIdx && overlaps(c, { x: hsnHead.x, w: Math.max(hsnHead.w, 0.05) }, 0.01) && anyCodeRe.test(c.text);
  const items = [], charges = [];
  for (let i = 0; i < end; i++) {
    const r = rows[i];
    const hCell = r.cells.findIndex(c => hsnRe.test(c.text) || sacRe.test(c.text) || inHsnCol(c, i));
    if (hCell < 0) continue;
    const cellText = r.cells[hCell].text;
    const codeRe = hsnRe.test(cellText) ? hsnRe : sacRe.test(cellText) ? sacRe : anyCodeRe;
    const m = codeRe.exec(cellText);
    const code = m[1];
    const at = m.index + m[0].length - code.length;
    const pre = cellText.slice(0, at).replace(/[\s|]+$/, '').trim();
    const rest = cellText.slice(at + code.length).replace(/^[\s|]+/, '').trim();
    const after = [...(rest ? [rest] : []), ...r.cells.slice(hCell + 1).map(c => c.text)];
    const amts = amountsIn(after.join(' | '));
    const lastNum = Number(((after.join(' ').match(/\d[\d,]*(?:\.\d+)?/g) || []).pop() || '').replace(/,/g, ''));
    const before = [...r.cells.slice(0, hCell), ...(pre ? [{ ...r.cells[hCell], text: pre }] : [])];
    const entry = { row: i, page: r.page, y: r.y, cell: r.cells[hCell], code, before, after };
    if (codeRe === sacRe) { if (lastNum > 0) charges.push({ ...entry, amount: lastNum }); continue; }
    // Amounts are usually printed "419.00" or "4,199"; some invoices print plain whole rupees ("419"). A whole
    // number counts as the line amount when it is the last of two or more numbers after the HSN (qty ... amount),
    // or when it is 10 or more (not a lone qty).
    const nums = after.join(' ').match(/\d[\d,]*(?:\.\d+)?/g) || [];
    const amount = amts.length ? amts[amts.length - 1] : (lastNum > 0 && (nums.length >= 2 || lastNum >= 10) ? lastNum : null);
    if (amount === null) continue;
    const hsn = code;
    const q = /^\s*(\d+)(?:\.0+)?\s*(?:nos?\b\.?|pcs?\b\.?|pieces?|units?|qty)?\s*$/i;
    const qc = after.find(t => q.test(t) && !/^\s*0\s*$/.test(t));
    const qty = qc ? Number(q.exec(qc)[1]) : 1;
    const pr = /(\d{1,2}(?:\.\d+)?)\s*%/.exec(after.join(' '));
    let gstRate = pr && GST_RATES.includes(Number(pr[1])) ? Number(pr[1]) : null;
    if (gstRate === null) gstRate = docRate ?? ctx.hsnRates[hsn.slice(0, 4)] ?? 18;
    items.push({ ...entry, hsn, qty, gstRate, amount });
  }
  // Items printed WITHOUT an HSN: a priced line inside the item table (after the heading, before the total) that is
  // not an item, a charge, or a tax / round-off / total line. Its HSN is taken from the Products list (by barcode)
  // or typed in "Add product details".
  {
    const tableStart = hsnHeadIdx >= 0 ? hsnHeadIdx + 1 : (items.length ? Math.min(...items.map(e => e.row)) : end);
    const taken = new Set([...items, ...charges].map(e => e.row));
    const notItem = /\b[csi]gst\b|\bvat\b|round|\btax|total|discount|\bless\b|freight|batch|\bean\b|imei|s\/no|serial|amount\s*(in|chargeable)|rupees/i;
    for (let i = tableStart; i < end; i++) {
      const r = rows[i];
      if (taken.has(i) || notItem.test(rowText(r))) continue;
      const priced = r.cells.filter(c => c.x > 0.5 && amountsIn(` ${c.text}`).length);
      if (!priced.length) continue;
      const first = priced[0];
      const after = r.cells.filter(c => c.x >= first.x - 0.005).map(c => c.text);
      const amts = amountsIn(after.join(' | '));
      const q = /^\s*(\d+)(?:\.0+)?\s*(?:nos?\b\.?|pcs?\b\.?|pieces?|units?|qty)?\s*$/i;
      const qc = r.cells.filter(c => c.x > 0.5 && c.x < first.x).map(c => c.text).find(t => q.test(t) && !/^\s*0\s*$/.test(t));
      items.push({ row: i, page: r.page, y: r.y, cell: first, code: '', before: r.cells.filter(c => c.x + c.w <= first.x + 0.005), after,
        hsn: '', qty: qc ? Number(q.exec(qc)[1]) : 1, gstRate: docRate ?? 18, amount: amts[amts.length - 1] });
    }
    items.sort((a, b) => a.row - b.row);
  }
  if (!items.length) problems.push('Could not find any items on the invoice.');

  // 6. Which printed lines belong to which item.
  //    One line per item (Tally): the first item comes straight after the table heading, and the lines below an
  //    item (IMEIs / "Batch") belong to it.
  //    Wrapped items (Reliance): some columns wrap above and below the item's price line, so text is printed
  //    between the heading and the first price line; each line then goes to the nearest item.
  const table = [...items, ...charges].sort((a, b) => a.row - b.row);
  const header = rows.slice(0, items.length ? items[0].row : 0).reverse().find(r => /hsn|description|particulars/i.test(rowText(r)));
  const hIdx = header ? rows.indexOf(header) : -1;
  // heading lines: the heading row and any line right under it ("Product" / "S/No.", "HSN/SAC" / "Code")
  const HEAD_GAP = 0.015;
  const headRows = hIdx >= 0 ? rows.slice(hIdx, items.length ? items[0].row : hIdx + 1).filter(r => r.page === header.page && r.y - header.y < HEAD_GAP) : [];
  const headCells = headRows.flatMap(r => r.cells);
  const wrapped = hIdx >= 0 && items.length
    ? rows.slice(hIdx + 1, items[0].row).some(r => !headRows.includes(r) && r.page === items[0].page)
    : items.filter(it => (it.before.map(c => c.text).join(' ').match(/[A-Za-z]/g) || []).length >= 3).length <= items.length / 2;
  const oneLine = !wrapped;
  const descCol = headCells.find(c => /description|particulars|item\s*name|product\s*name|goods/i.test(c.text));
  // "Product S/No." / "Serial No." column: each product's own serial number (not the "Sr.No." / "Sl" row number)
  const serialCol = headCells.find(c => /s\s*\/\s*no|serial/i.test(c.text) && !/^\s*s[rl]\.?\s*no/i.test(c.text));
  const startRow = header ? rows.indexOf(header) + 1 : (items.length ? items[0].row : 0);
  const owner = new Map(); // row index -> table entry
  for (let i = startRow; i < end; i++) {
    let best = null;
    for (const e of table) {
      if (e.page !== rows[i].page) continue;
      if (oneLine) { if (e.row <= i && (!best || e.row > best.row)) best = e; }
      else if (!best || Math.abs(e.y - rows[i].y) < Math.abs(best.y - rows[i].y)) best = e;
    }
    if (best) owner.set(i, best);
  }
  for (const it of items) {
    it.imeis = []; it.ean = ''; it.article = ''; it.serials = []; const serialParts = [], spaced = [];
    const own = [...owner.entries()].filter(([, e]) => e === it).map(([i]) => rows[i]);
    for (const r of own) {
      for (const c of r.cells) {
        // the item's own HSN cell: leave the HSN out (OCR may have joined the serial / IMEI to it)
        let text = c === it.cell ? c.text.replace(it.code, ' ') : c.text;
        const inSerialCol = serialCol && overlaps(c, serialCol, 0.02);
        // in the serial column, OCR may break one number with a space or bar ("35875098939801 9|"): join it again
        if (inSerialCol) text = text.replace(/(\d)[\s|]+(?=\d)/g, '$1');
        if (inSerialCol) {
          for (const sn of text.split(/[\s,;|]+/)) {
            const v = sn.toUpperCase();
            if (/^[A-Z0-9-]{2,}$/.test(v) && /\d/.test(v)) serialParts.push(v);
          }
        }
        for (const n of text.match(/\d{8,17}/g) || []) {
          // the "Product S/No." column is the serial number only: never taken as the IMEI (the IMEI is typed
          // or scanned on the invoice page). It still tells that the item is a phone.
          if (inSerialCol) { if (n.length >= 15 && luhnValid(n.slice(0, 15))) it.imeiLike = true; continue; }
          if (n.length >= 15) {
            // an IMEI, possibly with a stray digit from the next column stuck to it
            for (let k = 0; k + 15 <= n.length; k++) {
              const w = n.slice(k, k + 15);
              if (luhnValid(w)) { if (!it.imeis.includes(w)) it.imeis.push(w); break; }
            }
          } else if (eanValid(n) && !it.ean && n.length !== 8) it.ean = n;
        }
        if (/\d \d/.test(text)) spaced.push(text);
        // Article No. printed before the EAN ("494794448 /" then "840493619392")
        const art = /(?:^|\s)(\d{6,12})\s*\/(?!\d)/.exec(text);
        if (art && !it.article && !inSerialCol) it.article = art[1];
      }
    }
    // barcode printed with a space inside ("8908022201 035"): only when no barcode was found, and only a whole number
    if (!it.ean) {
      for (const t of spaced) {
        const n = (t.replace(/(\d) (?=\d)/g, '$1').match(/(?<!\d)\d{12,13}(?!\d)/) || [])[0];
        if (n && eanValid(n)) { it.ean = n; break; }
      }
    }
    // One unit: its serial may wrap onto two lines, so the pieces are joined. Several units: one serial per piece.
    if (it.qty === 1) { const sn = serialParts.join(''); if (sn.length >= 5) it.serials = [sn]; }
    else it.serials = [...new Set(serialParts.filter(v => v.length >= 5))];
    // Description: the cells under the table's "Description" heading (both lines when it wraps), leaving out
    // IMEI / barcode / batch lines. Without a heading: the words left of the HSN on the item's own line.
    const notDesc = c => /\d{8,}/.test(c.text) || /^\s*(batch|ean|imei|s\.?\s*no|serial|sr\.?\s*no)\b/i.test(c.text);
    const left = own.flatMap(r => r.cells.filter(c => c.x + c.w <= it.cell.x + 0.005 && !notDesc(c)));
    let parts = descCol ? left.filter(c => overlaps(c, descCol, 0.02)) : [];
    if (!parts.length) parts = oneLine ? it.before.filter(c => !notDesc(c)) : left.filter(c => /[A-Za-z]{3}/.test(c.text));
    it.desc = parts.map(c => c.text).join(' ');
    it.desc = it.desc.replace(/^\s*\d{1,3}\s*[.)|-]?\s+/, '').replace(/\s+/g, ' ').trim();
  }
  for (const ch of charges) {
    // only its own line and the lines right next to it (never the page heading above the table)
    const left = [...owner.entries()].filter(([i, e]) => e === ch && rows[i].page === ch.page && Math.abs(rows[i].y - ch.y) < 0.02)
      .flatMap(([i]) => rows[i].cells.filter(c => c.x + c.w <= ch.cell.x + 0.005));
    ch.name = (left.filter(c => /[A-Za-z]{3}/.test(c.text)).map(c => c.text).join(' ') || 'Service charge').trim();
  }

  // 7. Are the amounts before tax (Tally) or including tax (Reliance)? Pick the one that matches the printed total.
  const withTax = (a, rate) => a * (1 + rate / 100);
  const chRate = docRate ?? 18;
  const sumTaxable = items.reduce((t, it) => t + withTax(it.amount, it.gstRate), 0) + charges.reduce((t, c) => t + withTax(c.amount, chRate), 0);
  const sumIncl = [...items, ...charges].reduce((t, it) => t + it.amount, 0);
  let inclTax;
  if (Math.abs(sumTaxable - total) <= 1) inclTax = false;
  else if (Math.abs(sumIncl - total) <= 1) inclTax = true;
  else {
    inclTax = !hasTaxRows;
    if (items.length && total) problems.push(`The items add up to Rs. ${r2(inclTax ? sumIncl : sumTaxable)}, but the invoice total is Rs. ${total}.`);
  }
  const chargeList = charges.map(c => ({ name: c.name, amount: r2(inclTax ? c.amount : withTax(c.amount, chRate)) }));

  // 8. Match each item to the Products list: the same HSN and the same barcode (EAN, or Article No.) is the same
  //    product. Its category, sub category and brand come from there. Items not in the list are returned in
  //    `unknown`, so their details can be added on the invoice page and the PDF read again.
  const products = ctx.products || [];
  const norm = s => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const sameCode = (p, it) => (it.ean && p.ean === it.ean) || (it.article && p.article_no === it.article);
  const noCodes = p => !p.ean && !p.article_no;
  // the product's model name, or the name printed on the invoice when the model was renamed
  const sameName = (p, it) => norm(p.model) === norm(it.desc) || (!!p.invoice_name && norm(p.invoice_name) === norm(it.desc));
  // 1) same HSN and same barcode; 2) a product saved without EAN / Article No. with the same HSN and model name
  //    (its EAN / Article No. are then filled in from the invoice); 3) a line printed without an HSN: by barcode
  //    alone, taking the HSN from the product.
  const findProduct = it => (it.hsn
    ? products.find(p => p.hsn === it.hsn && sameCode(p, it))
      || products.find(p => p.hsn === it.hsn && sameName(p, it) && (noCodes(p) || (!it.ean && !it.article)))
    : products.find(p => sameCode(p, it)));
  const productUpdates = []; // products that get their EAN / Article No. from this invoice
  // first guess of the category for "Add product details" (it can be changed there); with no HSN, by IMEI and name
  const guessCategory = it => (/^8528/.test(it.hsn) || (!it.hsn && /\b(tv|television|led tv|smart tv)\b/i.test(it.desc)) ? 'tv'
    : (/^8517/.test(it.hsn) || !it.hsn) && !/watch|band\b/i.test(it.desc) && (it.imeis.length > 0 || it.imeiLike || /\d+\s*gb|\b[45]g\b|phone|mobile/i.test(it.desc)) ? 'phone'
      : accessoryType(it.desc, it.hsn, ctx.subcats) ? 'accessory' : 'other'); // 'other': Fee or Product, chosen on the invoice page
  const unknown = [];
  // fees remembered from earlier invoices: the same HSN (or none) and the same text
  const fees = ctx.fees || [];
  const feeOf = it => fees.find(f => (f.hsn || '') === (it.hsn || '') && f.match === norm(it.desc));

  // 9. Build the supplier-invoice lines. Phones and TVs: one line (qty 1) per IMEI / serial number.
  const lines = [];
  for (const it of items) {
    const lineIncl = inclTax ? it.amount : withTax(it.amount, it.gstRate);
    const unit = Math.round((lineIncl / it.qty) * 10000) / 10000;
    if (!it.desc) problems.push(`Could not read the description of the item ${it.hsn ? `with HSN ${it.hsn}` : 'with no HSN'}.`);
    // the line's key uses the HSN as printed; a corrected HSN (typed on the invoice page) replaces it
    const lineKey = `${it.hsn}|${it.ean || it.article || it.desc}`;
    const fee = feeOf(it);
    if (fee) {
      // the same fee on several lines: one charge, amounts added up
      const had = chargeList.find(c => c.fee && c.name === fee.name);
      if (had) had.amount = r2(had.amount + lineIncl); else chargeList.push({ name: fee.name, amount: r2(lineIncl), fee: true });
      continue;
    }
    if (ctx.hsnOverrides && ctx.hsnOverrides[lineKey]) it.hsn = ctx.hsnOverrides[lineKey];
    const prod = findProduct(it);
    if (prod && !it.hsn) it.hsn = prod.hsn; // no HSN on the invoice: the product's HSN
    if (prod && noCodes(prod) && (it.ean || it.article) && !productUpdates.some(u => u.id === prod.id)) {
      productUpdates.push({ id: prod.id, model: prod.model, ean: it.ean || '', article_no: it.article || '' });
    }
    const category = prod ? (prod.category || 'phone') : guessCategory(it);
    // phones: brand, RAM, storage and colour from the description; other items: the brand from it
    const d = category === 'phone' ? phoneDetails(it.desc, ctx.brands)
      : { brand: phoneDetails(it.desc, ctx.brands || []).brand, ram: '', storage: '', color: '' };
    if (prod) {
      if (prod.brand) d.brand = prod.brand;
      if (category === 'phone') { d.ram = d.ram || prod.ram || ''; d.storage = d.storage || prod.storage || ''; }
      d.color = d.color || prod.color || '';
    } else {
      const key = lineKey;
      const seen = unknown.find(u => u.key === key);
      if (seen) seen.amount = r2(seen.amount + lineIncl); // the same new item on several lines: its total amount
      else {
        unknown.push({ key, hsn: it.hsn, ean: it.ean, article_no: it.article, model: it.desc, match: norm(it.desc), amount: r2(lineIncl), gst_rate: it.gstRate,
          category, brand: d.brand, subcategory: category === 'accessory' ? accessoryType(it.desc, it.hsn, ctx.subcats) : null });
      }
    }
    const base = { ean: it.ean, article_no: it.article, name: (prod && prod.invoice_name && prod.model) || it.desc /* renamed in Products: the new name */, ...d, hsn: it.hsn, gst_rate: it.gstRate, rate: unit, disc: 0, price: 0, known: !!prod, product_id: prod ? prod.id : null, manufacturer: (prod && prod.manufacturer) || '' };
    if (category === 'phone') {
      const pairs = it.imeis.length === 2 * it.qty;
      // every phone needs its own IMEI, or at least its own serial number
      if (it.imeis.length !== it.qty && !pairs && it.serials.length !== it.qty) {
        problems.push(`${it.desc}: qty ${it.qty} but ${Math.max(it.imeis.length, it.serials.length)} IMEI / serial number(s) found.`);
      }
      for (let n = 0; n < it.qty; n++) {
        let imei = (pairs ? it.imeis[2 * n] : it.imeis[n]) || '', serial = it.serials[n] || '';
        // a phone's "Product S/No." is its IMEI: it goes to IMEI 1 (the serial number is typed on the item screen)
        if (!imei && /^\d{15}$/.test(serial) && luhnValid(serial)) { imei = serial; serial = ''; }
        lines.push({ ...base, category, subcategory: null, imei, imei2: pairs ? it.imeis[2 * n + 1] : '', serial, qty: 1 });
      }
    } else if (category === 'tv') {
      if (it.serials.length !== it.qty) problems.push(`${it.desc}: qty ${it.qty} but ${it.serials.length} serial number(s) found.`);
      for (let n = 0; n < it.qty; n++) lines.push({ ...base, category, subcategory: null, imei: '', imei2: '', serial: it.serials[n] || '', qty: 1 });
    } else {
      // accessories: one stock line per serial number when every unit has one, else one line with the qty
      // accessories and the shop's own categories (Smart Watch...): counted by qty
      const sub = category === 'accessory' ? (prod && prod.subcategory) || accessoryType(it.desc, it.hsn, ctx.subcats) : null;
      const acc = { ...base, category, subcategory: sub, imei: '', imei2: '' };
      if (it.serials.length === it.qty) it.serials.forEach(sn => lines.push({ ...acc, serial: sn, qty: 1 }));
      else lines.push({ ...acc, serial: '', qty: it.qty });
    }
  }
  // Accessories without a serial number: the same product at the same price on several invoice lines becomes ONE
  // stock item with the quantities added up (10 lines of 1 power bank = 1 item, qty 10).
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    if (a.category === 'phone' || a.category === 'tv' || a.serial) continue;
    const same = b => b.category === a.category && !b.serial && b.hsn === a.hsn && b.name === a.name
      && (b.ean || '') === (a.ean || '') && (b.article_no || '') === (a.article_no || '')
      && Math.abs(b.rate - a.rate) < 0.005 && b.gst_rate === a.gst_rate && b.subcategory === a.subcategory;
    for (let j = lines.length - 1; j > i; j--) {
      if (same(lines[j])) { a.qty += lines[j].qty; lines.splice(j, 1); }
    }
  }
  if (unknown.length) problems.push(`${unknown.length} product(s) on this invoice are new. Check their details in the item list; they are added to your Products list when you save.`);
  const imeisSeen = lines.flatMap(l => [l.imei, l.imei2]).filter(Boolean);
  if (new Set(imeisSeen).size !== imeisSeen.length) problems.push('The same IMEI appears twice on the invoice.');
  const serialsSeen = lines.map(l => l.serial).filter(Boolean);
  if (new Set(serialsSeen).size !== serialsSeen.length) problems.push('The same serial number appears twice on the invoice.');
  if (!buyerGstin) problems.push('Could not read the buyer (shop) GSTIN on the invoice.');
  else if (!ctx.shopGstins.includes(buyerGstin)) problems.push(`The invoice is addressed to GSTIN ${buyerGstin}, which is not one of your shops.`);

  return { supplierGstin, buyerGstin, buyerName, buyerAddress, supplierName, supplierAddress, invoiceNo, date, irn, total: r2(total),
    goodsTotal: r2(total - chargeList.reduce((t, c) => t + c.amount, 0)), charges: chargeList.map(({ name, amount }) => ({ name, amount })), lines, unknown, productUpdates, problems };
}
