// Reads brand, model, colour, RAM, storage, MRP and IMEI 1 / IMEI 2 from OCR text of a phone box label.
// Everything returned is only a suggestion: the Stock form lets the user edit every field.

// [display name, regex alternatives]. Product-family words help when the box shows only a logo for the brand.
const BRANDS = [
  ['Samsung', 'samsung|galaxy'], ['Apple', 'apple|iphone|ipad|airpods'], ['Xiaomi', 'xiaomi'], ['Redmi', 'redmi'],
  ['POCO', 'poco'], ['Realme', 'realme|narzo'], ['Oppo', 'oppo|reno'], ['OnePlus', 'oneplus|one plus|nord'],
  ['Vivo', 'vivo'], ['iQOO', 'iqoo'], ['Motorola', 'motorola|moto'], ['Nokia', 'nokia'], ['HMD', 'hmd'],
  ['Infinix', 'infinix'], ['Tecno', 'tecno'], ['Itel', 'itel'], ['Lava', 'lava'], ['Micromax', 'micromax'],
  ['Google', 'pixel|google'], ['Nothing', 'nothing phone'], ['Honor', 'honor'], ['Huawei', 'huawei'],
  ['Lenovo', 'lenovo'], ['Asus', 'asus'], ['Sony', 'sony'], ['Jio', 'jiophone|jio'], ['Karbonn', 'karbonn'],
  ['CMF', 'cmf'], ['boAt', 'boat'], ['JBL', 'jbl'], ['Boult', 'boult'], ['Noise', 'noise'], ['Anker', 'anker'],
  ['Mivi', 'mivi'], ['Ambrane', 'ambrane'], ['Portronics', 'portronics'], ['Mi', 'mi'],
].map(([name, alt]) => [name, new RegExp(`\\b(?:${alt})\\b`, 'i')]);

const COLOR_WORDS = 'black|white|blue|green|red|gold|silver|grey|gray|purple|pink|yellow|orange|titanium|graphite|lavender|violet|cyan|mint|beige|cream|bronze|copper|teal|navy|brown|lime|midnight|starlight|rose|coral|lilac|peach|emerald|sapphire|ruby|obsidian|onyx|ivory|charcoal';
const MOD_WORDS = 'wave|frost|glow|dusk|dawn|marble|velvet|silk|moonlight|mystic|cosmos|misty|shadow|starry|frosted|midnight|sky|deep|light|dark|phantom|titanium|ocean|space|rose|forest|mint|starlight|natural|cosmic|glacier|pearl|aurora|sunset|arctic|electric|sierra|alpine|pacific|iceberg|jet|matte|glossy|lunar|stellar|cobalt|desert|burgundy|ice|rainbow';
const COLOR_RE = new RegExp(`\\b(?:${COLOR_WORDS})\\b`, 'i');
const MOD_RE = new RegExp(`^(?:${MOD_WORDS}|${COLOR_WORDS})$`, 'i');
const STOP = /^(?:mrp|imei|model|qty|ram|rom|storage|net|date|mfg|sn|s\/n|serial|price|colour|color|gb|tb)$/i;

const title = s => s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
const lines = text => String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);

function firstBrand(text) {
  let best = null;
  for (const [name, re] of BRANDS) {
    const m = re.exec(text);
    if (m && (best === null || m.index < best.i)) best = { name, i: m.index };
  }
  return best ? best.name : '';
}

// Lines such as "Manufactured by Xiaomi Technology India Pvt Ltd" name the factory, not the brand on the box,
// so they are ignored unless nothing else matches.
export function findBrand(text) {
  const clean = lines(text).filter(l => !NOISE.test(l)).join('\n');
  return firstBrand(clean) || firstBrand(String(text || ''));
}

// The colour name printed after the "Colour" / "Color" label is used as it is (Wave Blue, Glacier Mint...),
// also when the name is on the next line; only without a label is it guessed from known colour words.
export function findColor(text) {
  const ls = lines(text);
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(/\b(?:colou?r|colour\s*name|color\s*name|shade)\b\s*(?:name)?\s*[:\-–=.]?\s*(.*)$/i);
    if (!m) continue;
    const words = [];
    // the value: letters only (OCR dots and bars dropped), up to the next label, at most 3 words
    const take = s => { for (const w of s.replace(/[^A-Za-z\s]/g, ' ').trim().split(/\s+/).filter(Boolean)) { if (STOP.test(w) || words.length === 3) return; words.push(w); } };
    take(m[1]);
    if (!words.length && ls[i + 1] && !/\d{3}/.test(ls[i + 1])) take(ls[i + 1]);
    const name = words.filter(w => w.length > 1 || words.length === 1);
    if (name.length) return title(name.join(' '));
  }
  const words = lines(text).join('\n').split(/[\s,;:]+/);
  for (let i = 0; i < words.length; i++) {
    if (!COLOR_RE.test(words[i]) || !/^[A-Za-z]+$/.test(words[i])) continue;
    const prev = words[i - 1], next = words[i + 1];
    if (prev && MOD_RE.test(prev) && !STOP.test(prev)) return title(`${prev} ${words[i]}`);
    if (next && COLOR_RE.test(next) && /^[A-Za-z]+$/.test(next)) return title(`${words[i]} ${next}`);
    return title(words[i]);
  }
  return '';
}

// ---- model ----
// lines that are never the model: labels, addresses, and the safety / registration marks printed on boxes
// ("IS 13252 / IEC 60950-1", "R-41012345", "BIS", "CM/L-...")
const NOISE = /\b(mrp|imei|colou?r|ram|rom|storage|serial|s\/n|mfg|manufactur\w*|marketed|imported|made in|pvt|ltd|limited|plot|road|street|india|customer|care|www|warranty|price|inclusive|taxes|battery|charger|barcode|qty|date|address|contents|iec|bis|standard|conforms?|certified)\b|\bIS\s*:?\s*\d{4,5}\b|\bR-\d{6,}|\bCM\/L\b|@|\.com/i;

// Tidy a model string: drop memory sizes and brackets, fix ALL CAPS.
function tidy(s) {
  let t = String(s || '').replace(/\(.*?\)/g, ' ').replace(/\b\d{1,3}\s*(?:GB|TB)\b.*$/i, '').replace(/[|,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (t && t === t.toUpperCase() && /[A-Z]/.test(t)) {
    t = t.split(' ').map(w => (/\d/.test(w) || w.length <= 2 ? w : w[0] + w.slice(1).toLowerCase())).join(' ');
  }
  return t.replace(/\biphone\b/i, 'iPhone').slice(0, 40).trim();
}

// A product-name line carries a brand or family word and a number (A15, 13, C55), and is not an address / label line.
function findModelLine(text) {
  for (const l of lines(text)) {
    if (l.length > 42 || NOISE.test(l) || !/\d/.test(l)) continue;
    // start at the brand word: "Model: CPH2697 OPPO F35 5G" -> "OPPO F35 5G"
    const at = BRANDS.map(([, re]) => l.search(re)).filter(i => i >= 0);
    if (at.length) return l.slice(Math.min(...at));
  }
  return '';
}

export function findModel(text, brand) {
  const ls = lines(text);
  let m = '';
  for (const l of ls) {
    const x = l.match(/\bmodel\s*name\b\s*[:\-–]?\s*(.+)$/i);
    if (x && (m = tidy(x[1]))) break;
  }
  if (!m) m = tidy(findModelLine(text));
  if (!m) {
    for (const l of ls) {
      const x = l.match(/\bmodel(?:\s*(?:no\.?|number|code))?\s*[:\-–]\s*([A-Za-z0-9][A-Za-z0-9\-\/ ]{2,20})/i);
      if (x && (m = tidy(x[1]))) break;
    }
  }
  if (!m) return '';
  if (!brand) return m;
  // the brand written the usual way ("vivo Y39 5G" -> "Vivo Y39 5G"), or put in front when missing
  const at = m.toLowerCase().indexOf(brand.toLowerCase());
  return at < 0 ? `${brand} ${m}` : m.slice(0, at) + brand + m.slice(at + brand.length);
}

// ---- RAM ----
// Explicit "8GB RAM" / "RAM: 8GB", or a memory pair "8GB+128GB" where the smaller number is the RAM.
// A single "128GB" is storage, so it gives no RAM.
export function findRam(text) {
  const t = String(text || '');
  let m = t.match(/\bRAM\b\s*[:\-–]?\s*(\d{1,2})\s*GB/i) || t.match(/(\d{1,2})\s*GB\s*(?:LPDDR\w*\s*)?RAM\b/i);
  let n = m ? Number(m[1]) : 0;
  if (!n) {
    const p = t.match(/(\d{1,3})\s*GB\s*(?:\+|\/|\||,|-|&)?\s*(\d{1,4})\s*(GB|TB)\b/i);
    if (p) {
      const a = Number(p[1]), b = p[3].toUpperCase() === 'TB' ? Number(p[2]) * 1024 : Number(p[2]);
      n = Math.min(a, b);
    }
  }
  return n >= 1 && n <= 64 ? `${n} GB` : '';
}

// ---- MRP ----
// an amount that is not a piece of a longer number (an IMEI on the next line is not a price)
// an amount: 14,999 / 14, 999 / 1,49,999.00 / 14 999 / 14999 (2026-12-12: a comma or space between the digit groups
// is part of the number, so "14, 999" is 14999, not 999)
const GROUPED = '\\d{1,3}(?:\\s?,\\s?\\d{2,3}|\\s\\d{3}(?![A-Za-z]))+'; // a space joins only when no letters follow (999 128GB stays 999)
const AMOUNT = new RegExp(`(?<![\\d,])(${GROUPED}(?:\\.\\d{1,2})?|\\d{3,7}(?:\\.\\d{1,2})?)(?![\\d,])`, 'g');
// a whole number of rupees: commas and spaces removed, paise dropped (14,999.00 -> 14999)
const toNum = a => Math.trunc(Number(String(a).replace(/[,\s]/g, '')) || 0);

export function findMrp(text) {
  const ls = lines(text);
  // 1) amount printed after the MRP / Price label (same line or the next two lines)
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(/M\.?\s?R\.?\s?P\b\.?|Maximum\s+Retail\s+Price|\b(?:Retail\s+|Selling\s+|Sale\s+)?Price\b\s*(?:Rs\.?|INR|₹)?/i);
    if (!m) continue;
    const chunk = `${ls[i].slice(m.index + m[0].length)} ${ls[i + 1] || ''} ${ls[i + 2] || ''}`;
    for (const a of chunk.matchAll(AMOUNT)) if (toNum(a[1]) >= 100) return String(toNum(a[1]));
  }
  // 2) fallback: the largest amount with a rupee sign / Rs anywhere on the label
  let best = 0;
  for (const l of ls) {
    for (const a of l.matchAll(new RegExp(`(?:₹|Rs\\.?|INR)\\s*(${GROUPED}(?:\\.\\d{1,2})?|\\d{3,7}(?:\\.\\d{1,2})?)`, 'gi'))) best = Math.max(best, toNum(a[1]));
  }
  return best >= 100 ? String(best) : '';
}

// ---- Storage (ROM) ----
// "ROM 128GB" / "128GB ROM" / "Storage: 256 GB", a memory pair "8GB+128GB" (the larger number), or a single 32 GB..2 TB size.
const sizeText = gb => (gb >= 1024 && gb % 1024 === 0 ? `${gb / 1024} TB` : `${gb} GB`);
export function findStorage(text) {
  const t = String(text || '');
  const m = t.match(/\b(?:ROM|Storage|Internal(?:\s+Storage)?)\b\s*[:\-–]?\s*(\d{2,4})\s*(GB|TB)/i) || t.match(/(\d{2,4})\s*(GB|TB)\s*(?:ROM|Storage)\b/i);
  if (m) return sizeText(m[2].toUpperCase() === 'TB' ? Number(m[1]) * 1024 : Number(m[1]));
  const p = t.match(/(\d{1,3})\s*GB\s*(?:\+|\/|\||,|-|&)?\s*(\d{1,4})\s*(GB|TB)\b/i);
  if (p) {
    const a = Number(p[1]), b = p[3].toUpperCase() === 'TB' ? Number(p[2]) * 1024 : Number(p[2]);
    const big = Math.max(a, b);
    if (big >= 16) return sizeText(big);
  }
  const one = t.match(/\b(32|64|128|256|512)\s*GB\b|\b([12])\s*TB\b/i);
  return one ? (one[2] ? `${one[2]} TB` : `${one[1]} GB`) : '';
}

// ---- IMEI ----
// 15-digit numbers whose last digit is the Luhn check digit (every real IMEI has one), so a number misread
// by the OCR is dropped instead of being filled in wrong. Spaces / dashes inside the number are allowed.
export const luhnOk = d => {
  if (!/^\d{15}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let n = Number(d[14 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
};
const OCR_DIGIT = { O: '0', o: '0', D: '0', I: '1', l: '1', '|': '1', S: '5', B: '8', Z: '2' };
// The labels printed on the box ("IMEI 1:", "IMEI2", "IMEI (2)", "IMEI/MEID 1") decide which number is which:
// { imei, imei2 } from the labels, '' where the label was not read.
const IMEI_LABEL = /\bIMEI\s*(?:\/\s*MEID\s*)?(?:No\.?\s*)?[-(#]?\s*([12])\s*\)?\s*[:.\-]?/gi;
export function findLabelledImeis(text) {
  const out = { imei: '', imei2: '' };
  for (const l of lines(text)) {
    const marks = [...l.matchAll(IMEI_LABEL)];
    marks.forEach((m, i) => {
      // the number after this label, up to the next label on the same line (two IMEIs can share a line)
      const end = i + 1 < marks.length ? marks[i + 1].index : l.length;
      const [n] = findImeis(l.slice(m.index + m[0].length, end));
      const k = m[1] === '2' ? 'imei2' : 'imei';
      if (n && !out[k]) out[k] = n;
    });
  }
  return out;
}

export function findImeis(text) {
  // letters the OCR often reads instead of digits, when they sit between digits; the "1" / "2" of an IMEI label is
  // not part of the number
  const t = String(text || '').replace(IMEI_LABEL, ' \n ').replace(/(\d[\s-]?)([OoDIl|SBZ])(?=[\s-]?\d)/g, (_, a, ch) => a + OCR_DIGIT[ch]);
  const out = [];
  for (const m of t.matchAll(/\d(?:[\s-]?\d){14,}/g)) {
    const digits = m[0].replace(/\D/g, '');
    // one run can hold two IMEIs (printed on one line): try every 15-digit window
    for (let i = 0; i + 15 <= digits.length; i++) {
      const d = digits.slice(i, i + 15);
      if (luhnOk(d)) { if (!out.includes(d)) out.push(d); i += 14; }
    }
  }
  return out;
}

// Serial number: the value after a "S/N", "SN", "Serial No" or "Serial Number" label (same line, or the next line).
// It must have a digit and be 6 to 24 letters/digits; an IMEI (15 digits) is not taken as the serial.
const SERIAL_LABEL = /\b(?:S\s*\/\s*N|SN|SR\.?\s*NO|Serial\s*(?:No\.?|Number|#)?)(?![A-Za-z])\s*[:.#\-]?\s*/i;
const serialOk = v => /^[A-Z0-9]{6,24}$/.test(v) && /\d/.test(v) && !/^\d{15}$/.test(v);
export function findSerial(text) {
  const ls = lines(text);
  for (let i = 0; i < ls.length; i++) {
    const m = SERIAL_LABEL.exec(ls[i]);
    if (!m) continue;
    const after = ls[i].slice(m.index + m[0].length).replace(/[^A-Za-z0-9 ]/g, ' ').trim().toUpperCase();
    const cand = [after.split(/\s+/)[0], after.replace(/\s+/g, ''), (ls[i + 1] || '').toUpperCase().replace(/[^A-Z0-9]/g, '')];
    const hit = cand.find(v => v && serialOk(v));
    if (hit) return hit;
  }
  return '';
}

export function parseBoxText(text) {
  const t = String(text || '');
  const brand = findBrand(t);
  // numbers with an "IMEI 1" / "IMEI 2" label first; unlabelled numbers fill what is left, in order
  const lab = findLabelledImeis(t);
  const rest = findImeis(t).filter(x => x !== lab.imei && x !== lab.imei2);
  const imei = lab.imei || rest.shift() || '';
  const imei2 = lab.imei2 || rest.shift() || '';
  return { brand, model: findModel(t, brand), color: findColor(t), ram: findRam(t), storage: findStorage(t), mrp: findMrp(t), imei, imei2, serial: findSerial(t) };
}
