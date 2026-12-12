// Merge what the barcode reader and the text reader found on one box label (Yamuna, 2026-12-12).
// No browser or phone code here, so it can be tested with plain node.
//   IMEI 1 / IMEI 2: 15 digits passing the Luhn check. Barcode first, text if no barcode.
//   S.No: barcode first, text if no barcode; noted when that serial is already in stock.
//   Brand: matched to the known brands.  Model: matched to Products and the stock names.  Price: a plain number.
//   Barcode and text disagree -> the field is flagged "check" and must be confirmed (✓) or changed before use.
// Each field: { value, src: 'barcode' | 'text' | 'both' | 'catalogue' | '', check: '' | reason, note: '' }
import { luhnOk, parseBoxText } from './ocrParse.js';

const isImei = c => /^\d{15}$/.test(c) && luhnOk(c);
const isEan = c => /^\d{12,14}$/.test(c);                         // product barcode (EAN-13 / UPC), not a serial
const isSerialLike = c => /^[A-Z0-9-]{6,24}$/i.test(c) && /\d/.test(c) && !/^\d{15,}$/.test(c) && !isEan(c);
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const field = (value = '', src = '', check = '', note = '') => ({ value: value || '', src: value ? src : '', check, note });

// codes: barcode texts top to bottom; text: printed text; cat: { brands: [name], products: [{ model, brand, ean }],
// names: [{ name, brand }] (stock), serials: Set (in stock) } -> { imei, imei2, serial, brand, model, mrp, color, ram, storage }
export function mergeLabel(codes = [], text = '', cat = {}) {
  const t = parseBoxText(text);
  const bars = codes.map(c => String(c).replace(/\s+/g, '').toUpperCase()).filter(Boolean);
  const barImeis = [...new Set(bars.filter(isImei))];
  const out = {};

  // ---- IMEI 1 / IMEI 2 ----
  // the text's "IMEI 1" / "IMEI 2" labels decide which is which when the same numbers are also barcodes
  const textImeis = [t.imei, t.imei2].filter(Boolean);
  const pickImei = (textVal, used) => {
    const freeBars = barImeis.filter(x => !used.includes(x));
    if (textVal && freeBars.includes(textVal)) return field(textVal, 'both');
    const bar = freeBars.find(x => !textImeis.includes(x) || x === textVal);
    if (bar && textVal && bar !== textVal) return field(bar, 'barcode', `The text reads ${textVal}`);
    if (bar) return field(bar, 'barcode');
    if (textVal && !used.includes(textVal)) return field(textVal, 'text');
    return field();
  };
  out.imei = pickImei(t.imei, []);
  out.imei2 = pickImei(t.imei2, [out.imei.value]);

  // ---- serial number ----
  const serialBars = [...new Set(bars.filter(c => isSerialLike(c) && !barImeis.includes(c)))];
  const ts = String(t.serial || '').toUpperCase();
  if (ts && serialBars.includes(ts)) out.serial = field(ts, 'both');
  else if (serialBars.length === 1) out.serial = field(serialBars[0], 'barcode', ts ? `The text reads ${ts}` : '');
  else if (serialBars.length > 1 && ts) out.serial = field(ts, 'text', `Not the same as the barcodes (${serialBars.join(', ')})`);
  else if (serialBars.length > 1) out.serial = field(serialBars[0], 'barcode', `Several barcodes: ${serialBars.join(', ')}`);
  else out.serial = field(ts, 'text');
  if (out.serial.value && cat.serials && cat.serials.has(out.serial.value)) out.serial.note = 'Already in stock';

  // ---- brand and model: from the product barcode (EAN) if it is a known product, else from the text ----
  const byEan = (cat.products || []).find(p => p.ean && bars.includes(String(p.ean).replace(/\s+/g, '')));
  const brands = cat.brands || [];
  const knownBrand = name => brands.find(b => norm(b) === norm(name));
  if (byEan && byEan.brand) out.brand = field(byEan.brand, 'catalogue', '', 'From the product barcode');
  else if (t.brand && knownBrand(t.brand)) out.brand = field(knownBrand(t.brand), 'catalogue');
  else {
    // a known brand written anywhere on the label
    const all = norm(text);
    const hit = brands.filter(b => norm(b).length >= 2 && all.includes(norm(b))).sort((a, b) => b.length - a.length)[0];
    out.brand = hit ? field(hit, 'catalogue') : field(t.brand, 'text');
  }
  if (byEan && byEan.model) out.model = field(byEan.model, 'catalogue', '', 'From the product barcode');
  else {
    // the longest known model (Products, then stock names) of this brand that is written on the label
    const all = norm(text), b = norm(out.brand.value);
    const known = [...(cat.products || []).map(p => ({ m: p.model, b: p.brand })), ...(cat.names || []).map(n => ({ m: n.name, b: n.brand }))]
      .filter(x => x.m && norm(x.m).length >= 3 && (!b || !x.b || norm(x.b) === b));
    const hit = known.filter(x => all.includes(norm(x.m)) || (b && all.includes(norm(x.m).replace(b, '')) && norm(x.m).replace(b, '').length >= 3))
      .sort((x, y) => norm(y.m).length - norm(x.m).length)[0];
    out.model = hit ? field(hit.m, 'catalogue') : field(t.model, 'text');
  }

  // ---- price and the rest (text only) ----
  out.mrp = field(t.mrp ? String(Math.trunc(Number(String(t.mrp).replace(/[^\d.]/g, ''))) || '') : '', 'text'); // whole rupees
  out.color = field(t.color, 'text');
  out.ram = field(t.ram, 'text');
  out.storage = field(t.storage, 'text');
  return out;
}

// only the values, for the forms ({ imei: '8698...', model: 'Vivo Y28', ... })
export const valuesOf = fields => Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, String((f && f.value) || '').trim()]));
