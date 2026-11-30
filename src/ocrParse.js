// Reads brand, model, colour, RAM and MRP from OCR text of a phone box label.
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
const MOD_WORDS = 'midnight|sky|deep|light|dark|phantom|titanium|ocean|space|rose|forest|mint|starlight|natural|cosmic|glacier|pearl|aurora|sunset|arctic|electric|sierra|alpine|pacific|iceberg|jet|matte|glossy|lunar|stellar|cobalt|desert|burgundy|ice|rainbow';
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

export function findColor(text) {
  for (const l of lines(text)) {
    const m = l.match(/\bcolou?r\b\s*[:\-–]?\s*([A-Za-z][A-Za-z ]{2,28})/i);
    if (!m) continue;
    const words = [];
    for (const w of m[1].trim().split(/\s+/)) { if (STOP.test(w) || words.length === 3) break; words.push(w); }
    if (words.length && (words.length <= 2 || words.some(w => COLOR_RE.test(w)))) return title(words.join(' '));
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
const NOISE = /\b(mrp|imei|colou?r|ram|rom|storage|serial|s\/n|mfg|manufactur\w*|marketed|imported|made in|pvt|ltd|limited|plot|road|street|india|customer|care|www|warranty|price|inclusive|taxes|battery|charger|barcode|qty|date|address|contents)\b|@|\.com/i;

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
    if (BRANDS.some(([, re]) => re.test(l))) return l;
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
  return brand && !m.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${m}` : m;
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
const AMOUNT = /(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{3,7}(?:\.\d{1,2})?)/g;
const toNum = a => Number(String(a).replace(/,/g, ''));

export function findMrp(text) {
  const ls = lines(text);
  // 1) amount printed after the MRP label (same line or the next two lines)
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(/M\.?\s?R\.?\s?P\b\.?|Maximum\s+Retail\s+Price/i);
    if (!m) continue;
    const chunk = `${ls[i].slice(m.index + m[0].length)} ${ls[i + 1] || ''} ${ls[i + 2] || ''}`;
    for (const a of chunk.matchAll(AMOUNT)) if (toNum(a[1]) >= 100) return String(toNum(a[1]));
  }
  // 2) fallback: the largest amount with a rupee sign / Rs anywhere on the label
  let best = 0;
  for (const l of ls) {
    for (const a of l.matchAll(/(?:₹|Rs\.?|INR)\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{3,7}(?:\.\d{1,2})?)/gi)) best = Math.max(best, toNum(a[1]));
  }
  return best >= 100 ? String(best) : '';
}

export function parseBoxText(text) {
  const t = String(text || '');
  const brand = findBrand(t);
  return { brand, model: findModel(t, brand), color: findColor(t), ram: findRam(t), mrp: findMrp(t) };
}
