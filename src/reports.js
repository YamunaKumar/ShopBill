// Reports (Yamuna, 2026-12-11): Sales summary, Profit, Item-wise sales, Stock value, GST summary.
// Each report is built as one plain object, drawn by ReportsScreen and also turned into the print/PDF page (reportHtml)
// and the Excel file (reportCsv):
//   { title, sub, cards: [{ label, value, green }], tables: [{ title, cols: [{ label, num }], rows: [[...]], total: [...] }], notes: [] }
// Amounts in rows are numbers (shown with ₹ on screen / PDF, plain in the CSV).
// Prices on bills are saved GST-included (invoice_lines.price); purchase prices (inventory.cost) too.
// Profit is worked out WITHOUT GST: selling price before GST - purchase price before GST.
import { db } from './db';
import { money } from './invoice';
import { PIE_COLORS } from './PieChart';

export const REPORTS = [
  { id: 'sales', label: 'Sales summary' },
  { id: 'profit', label: 'Profit', hidden: true },
  { id: 'items', label: 'Stocks Availability' },
  { id: 'stock', label: 'Stock value' },
  { id: 'gst', label: 'GST summary', hidden: true },
]; // hidden: not offered for now (Yamuna, 2026-12-11); set hidden to false to bring a report back

export const PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'lastmonth', label: 'Last month' },
  { id: 'fy', label: 'This financial year' },
  { id: 'custom', label: 'Pick dates' },
];

const p2 = n => String(n).padStart(2, '0');
const dayKey = iso => { const d = new Date(iso); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const dayShow = k => `${k.slice(8, 10)}-${k.slice(5, 7)}-${k.slice(0, 4)}`;
const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const catName = c => (!c || c === 'phone' ? 'Phones' : c === 'tv' ? 'TVs' : c === 'accessory' ? 'Accessories' : c);
// pie drill-down rows ("units", Yamuna 2026-12-13: every report pie drills down like Items in stock):
// stock rows as they are (price = selling price, else purchase price); a sold bill line as one row whose price is
// what the buyer paid per unit (with GST, after the bill discount). catLabel: the category's name.
const stockUnit = x => ({ ...x, price: Number(x.price) || Number(x.cost) || 0, catLabel: catName(x.category) });
const soldUnit = l => ({ name: l.name, brand: l.brand, category: l.category, catLabel: catName(l.category), color: l.color, storage: l.storage,
  ram: l.ram, imei: l.imei, imei2: l.imei2, serial: l.serial, qty: l.qty || 0, price: l.qty ? l.net / l.qty : 0 });

// The period as [from, to) ISO times (local days). custom: { from, to } ISO from the date boxes.
export function periodRange(id, custom) {
  const now = new Date();
  const day = (y, m, d) => new Date(y, m, d, 0, 0, 0, 0);
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  let a, b;
  if (id === 'today') { a = day(y, m, d); b = day(y, m, d + 1); }
  else if (id === 'week') { const back = (now.getDay() + 6) % 7; a = day(y, m, d - back); b = day(y, m, d - back + 7); } // Monday to Sunday
  else if (id === 'month') { a = day(y, m, 1); b = day(y, m + 1, 1); }
  else if (id === 'lastmonth') { a = day(y, m - 1, 1); b = day(y, m, 1); }
  else if (id === 'fy') { const fy = m >= 3 ? y : y - 1; a = day(fy, 3, 1); b = day(fy + 1, 3, 1); } // April to March
  else { return custom && custom.from && custom.to ? { from: custom.from, to: custom.to } : null; }
  return { from: a.toISOString(), to: b.toISOString() };
}
export const rangeText = r => {
  if (!r) return '';
  const a = new Date(r.from), b = new Date(new Date(r.to).getTime() - 1);
  const f = x => `${p2(x.getDate())}-${p2(x.getMonth() + 1)}-${x.getFullYear()}`;
  return f(a) === f(b) ? f(a) : `${f(a)} to ${f(b)}`;
};

// sold lines in the period, each with its share of the bill discount, value before GST, GST and purchase cost
async function soldLines(d, r, shop) {
  const sh = shop === 'all' ? '' : ' AND i.shop_id=?';
  const args = shop === 'all' ? [r.from, r.to] : [r.from, r.to, shop];
  const rows = await d.getAllAsync(
    `SELECT l.name, l.qty, l.price, l.gst_rate, l.imei, l.imei2, l.serial, i.id AS bill, i.date, i.gross, i.discount, i.inter_state,
        s.cost, s.gst_rate AS cost_gst, s.category, s.brand, s.subcategory, s.color, s.storage, s.ram
       FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id LEFT JOIN inventory s ON s.id = l.inventory_id
      WHERE i.date >= ? AND i.date < ?${sh}`, args);
  return rows.map(x => {
    const share = x.gross > 0 ? 1 - (x.discount || 0) / x.gross : 1; // the bill discount spread over its lines
    const net = (x.price || 0) * (x.qty || 0) * share; // what the buyer paid for this line (with GST)
    const g = Number(x.gst_rate) || 0;
    const before = net / (1 + g / 100);
    const cg = x.cost_gst != null ? Number(x.cost_gst) : g;
    const cost = x.cost > 0 ? (x.cost / (1 + cg / 100)) * (x.qty || 0) : null; // purchase price before GST
    return { ...x, day: dayKey(x.date), net, before, tax: net - before, g, costBefore: cost };
  });
}

// bars for the sales chart: one per day from the start of the period to its end (or today), days without sales = 0;
// periods longer than 62 days get one bar per month. days: Map 'YYYY-MM-DD' -> { n, t }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function salesBars(r, days) {
  const a = new Date(r.from), end = new Date(Math.min(new Date(r.to).getTime(), Date.now() + 1));
  const span = (end - a) / 864e5;
  const out = [];
  if (span > 62) {
    for (let y = a.getFullYear(), m = a.getMonth(); new Date(y, m, 1) < end; m++) {
      const d0 = new Date(y, m, 1), key = `${d0.getFullYear()}-${p2(d0.getMonth() + 1)}`;
      let n = 0, t = 0;
      for (const [k, v] of days) if (k.startsWith(key)) { n += v.n; t += v.t; }
      out.push({ label: `${MONTHS[d0.getMonth()]} ${String(d0.getFullYear()).slice(2)}`, value: t, note: `${n} bill${n === 1 ? '' : 's'}` });
    }
    return out;
  }
  for (let d = new Date(a); d < end; d.setDate(d.getDate() + 1)) {
    const k = dayKey(d.toISOString()), v = days.get(k) || { n: 0, t: 0 };
    out.push({ label: `${k.slice(8, 10)}-${k.slice(5, 7)}`, full: dayShow(k), value: v.t, note: `${v.n} bill${v.n === 1 ? '' : 's'}` });
  }
  return out;
}

async function salesReport(d, r, shop) {
  const sh = shop === 'all' ? '' : ' AND shop_id=?';
  const args = shop === 'all' ? [r.from, r.to] : [r.from, r.to, shop];
  const bills = await d.getAllAsync(`SELECT * FROM invoices WHERE date >= ? AND date < ?${sh} ORDER BY date`, args);
  const sum = k => bills.reduce((n, b) => n + (Number(b[k]) || 0), 0);
  const gstAll = sum('cgst') + sum('sgst') + sum('igst');
  const days = new Map();
  for (const b of bills) {
    const k = dayKey(b.date);
    const y = days.get(k) || { n: 0, before: 0, gst: 0, t: 0 };
    y.n++; y.before += b.taxable || 0; y.gst += (b.cgst || 0) + (b.sgst || 0) + (b.igst || 0); y.t += b.total || 0; days.set(k, y);
  }
  return {
    title: 'Sales summary',
    cards: [
      { label: 'Bills', value: String(bills.length) },
      { label: 'Total sales', value: `₹ ${money(sum('total'))}`, green: true },
    ],
    tables: [
      { title: 'Day by day', cols: [{ label: 'Date' }, { label: 'Bills', num: 1 }, { label: 'Before GST', num: 2 }, { label: 'GST', num: 2 }, { label: 'Total', num: 2 }],
        rows: [...days].map(([k, v]) => [dayShow(k), v.n, v.before, v.gst, v.t]), total: ['Total', bills.length, sum('taxable'), gstAll, sum('total')],
        // bar chart of the total sales, every day of the period (up to today) - or every month for a long period
        bars: salesBars(r, days) },
    ],
    notes: [],
  };
}

async function profitReport(d, r, shop) {
  const ls = await soldLines(d, r, shop);
  const withCost = ls.filter(l => l.costBefore != null), noCost = ls.filter(l => l.costBefore == null);
  const sales = withCost.reduce((n, l) => n + l.before, 0), cost = withCost.reduce((n, l) => n + l.costBefore, 0);
  const days = new Map(), items = new Map();
  for (const l of withCost) {
    const a = days.get(l.day) || { s: 0, c: 0 }; a.s += l.before; a.c += l.costBefore; days.set(l.day, a);
    const b = items.get(l.name) || { q: 0, s: 0, c: 0 }; b.q += l.qty || 0; b.s += l.before; b.c += l.costBefore; items.set(l.name, b);
  }
  return {
    title: 'Profit',
    cards: [
      { label: 'Sales before GST', value: `₹ ${money(sales)}` },
      { label: 'Purchase cost before GST', value: `₹ ${money(cost)}` },
      { label: 'Profit', value: `₹ ${money(sales - cost)}`, green: true },
      { label: 'Margin', value: sales ? `${r2(((sales - cost) / sales) * 100)} %` : '-' },
    ],
    tables: [
      { title: 'By day', cols: [{ label: 'Date' }, { label: 'Sales', num: 2 }, { label: 'Cost', num: 2 }, { label: 'Profit', num: 2 }],
        rows: [...days].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [dayShow(k), v.s, v.c, v.s - v.c]), total: ['Total', sales, cost, sales - cost] },
      { title: 'By item (most profit first)', cols: [{ label: 'Item' }, { label: 'Qty', num: 1 }, { label: 'Sales', num: 2 }, { label: 'Cost', num: 2 }, { label: 'Profit', num: 2 }],
        rows: [...items].sort((a, b) => (b[1].s - b[1].c) - (a[1].s - a[1].c)).map(([k, v]) => [k, v.q, v.s, v.c, v.s - v.c]) },
    ],
    notes: [
      'Profit = selling price before GST minus purchase price before GST (the bill discount is taken off the selling price).',
      ...(noCost.length ? [`${noCost.length} sold line(s) have no purchase price in stock and are not counted: ${[...new Set(noCost.map(l => l.name))].slice(0, 5).join(', ')}${noCost.length > 5 ? ' ...' : ''}.`] : []),
    ],
  };
}

async function itemsReport(d, r, shop) {
  const ls = await soldLines(d, r, shop);
  const items = new Map();
  for (const l of ls) {
    const x = items.get(l.name) || { q: 0, t: 0, units: [], kind: [l.brand, l.category === 'accessory' ? l.subcategory : catName(l.category)].filter(Boolean).join(' · ') };
    x.q += l.qty || 0; x.t += l.net; x.units.push(soldUnit(l)); items.set(l.name, x);
  }
  const sortedItems = [...items].sort((a, b) => b[1].t - a[1].t);
  const rows = sortedItems.map(([k, v]) => [k, v.kind, v.q, v.t]);
  const units = rows.reduce((n, x) => n + x[2], 0), total = rows.reduce((n, x) => n + x[3], 0);
  return {
    title: 'Item-wise sales',
    cards: [
      { label: 'Units sold', value: String(units) },
      { label: 'Different items', value: String(rows.length) },
      { label: 'Sales (with GST)', value: `₹ ${money(total)}`, green: true },
      { label: 'Top seller', value: rows[0] ? rows[0][0] : '-' },
    ],
    tables: [{ title: 'Items sold', cols: [{ label: 'Item' }, { label: 'Brand / type' }, { label: 'Qty', num: 1 }, { label: 'Amount', num: 2 }],
      rows, total: ['Total', '', units, total],
      // pie: amount per item (the 7 biggest + "Other"); the icon switches to the table
      // drill-down: tap an item -> its colours / memory -> tap one -> the IMEI numbers sold
      chart: { center: 'Sales', drill: 'variants', parts: sortedItems.map(([k, v]) => ({ label: k, value: v.t, note: `${v.q} ${v.q === 1 ? 'unit' : 'units'}`, units: v.units })) } }],
    notes: [],
  };
}

async function stockReport(d, shop) {
  const sh = shop === 'all' ? '' : ' AND shop_id=?';
  const rows = await d.getAllAsync(`SELECT name, category, brand, subcategory, color, storage, ram, imei, imei2, serial, qty, cost, price FROM inventory WHERE status='in_stock' AND qty > 0${sh}`, shop === 'all' ? [] : [shop]);
  const cats = new Map(), brands = new Map();
  let units = 0, buy = 0, sell = 0;
  for (const x of rows) {
    const q = x.qty || 0, b = (x.cost || 0) * q, s = (x.price || x.cost || 0) * q;
    units += q; buy += b; sell += s;
    const c = catName(x.category);
    const a = cats.get(c) || { u: 0, b: 0, s: 0, units: [] }; a.u += q; a.b += b; a.s += s; a.units.push(stockUnit(x)); cats.set(c, a);
    const bn = String(x.brand || '').trim() || 'No brand';
    const e = brands.get(bn) || { u: 0, b: 0, s: 0, units: [] }; e.u += q; e.b += b; e.s += s; e.units.push(stockUnit(x)); brands.set(bn, e);
  }
  const brandRows = [...brands].sort((p, q) => q[1].s - p[1].s);
  return {
    title: 'Stock value',
    sub: 'Stock in hand now',
    cards: [
      { label: 'Units in stock', value: String(units) },
      { label: 'Purchase value', value: `₹ ${money(buy)}` },
      { label: 'Selling value', value: `₹ ${money(sell)}`, green: true },
      { label: 'Expected margin (with GST)', value: `₹ ${money(sell - buy)}` },
    ],
    tables: [
      { title: 'By category', cols: [{ label: 'Category' }, { label: 'Units', num: 1 }, { label: 'Purchase value', num: 2 }, { label: 'Selling value', num: 2 }],
        rows: [...cats].map(([k, v]) => [k, v.u, v.b, v.s]), total: ['Total', units, buy, sell],
        // pie chart of the selling value (shown first; the chart icon switches to the table)
        // drill-down (2026-12-13): category -> brand -> model -> colour / memory -> IMEI numbers
        chart: { center: 'Selling value', amount: sell, amountLabel: 'Total selling value', drill: 'category',
          parts: [...cats].map(([k, v]) => ({ label: k, value: v.s, note: `${v.u} ${v.u === 1 ? 'unit' : 'units'}`, units: v.units })) } },
      // By brand (Yamuna, 2026-12-12, moved here from Stocks Availability): stock in hand per brand, pie of the selling value
      { title: 'By brand', cols: [{ label: 'Brand' }, { label: 'Units', num: 1 }, { label: 'Purchase value', num: 2 }, { label: 'Selling value', num: 2 }],
        rows: brandRows.map(([k, v]) => [k, v.u, v.b, v.s]), total: ['Total', units, buy, sell],
        // drill-down (2026-12-12): tap a brand -> its models -> tap a model -> its colours / memory -> tap one -> the IMEI numbers
        chart: { center: 'Selling value', amount: sell, amountLabel: 'Total selling value', drill: 'brand',
          parts: brandRows.map(([k, v]) => ({ label: k, value: v.s, note: `${v.u} ${v.u === 1 ? 'unit' : 'units'}`, units: v.units })) } },
    ],
    notes: ['Purchase and selling values are with GST, as saved in stock. Items without a selling price use the purchase price.'],
  };
}

async function gstReport(d, r, shop) {
  // sales: GST collected, by rate
  const ls = await soldLines(d, r, shop);
  const out = new Map();
  for (const l of ls) {
    const x = out.get(l.g) || { tv: 0, c: 0, s: 0, i: 0 };
    x.tv += l.before;
    if (l.inter_state) x.i += l.tax; else { x.c += l.tax / 2; x.s += l.tax / 2; }
    out.set(l.g, x);
  }
  // purchases (supplier invoices): GST paid, by rate
  const sh = shop === 'all' ? '' : ' AND p.shop_id=?';
  const pl = await d.getAllAsync(
    `SELECT pl.qty, pl.rate, pl.disc, pl.gst_rate, p.inter_state FROM purchase_lines pl JOIN purchases p ON p.id = pl.purchase_id
      WHERE p.purchase_date >= ? AND p.purchase_date < ?${sh}`, shop === 'all' ? [r.from, r.to] : [r.from, r.to, shop]);
  const inp = new Map();
  for (const l of pl) {
    const g = Number(l.gst_rate) || 0, gross = (l.rate || 0) * (l.qty || 0) - (l.disc || 0), tv = gross / (1 + g / 100), tax = gross - tv;
    const x = inp.get(g) || { tv: 0, c: 0, s: 0, i: 0 };
    x.tv += tv;
    if (l.inter_state) x.i += tax; else { x.c += tax / 2; x.s += tax / 2; }
    inp.set(g, x);
  }
  const table = (title, m) => {
    const rows = [...m].sort((a, b) => a[0] - b[0]).map(([g, v]) => [`${g} %`, v.tv, v.c, v.s, v.i, v.c + v.s + v.i]);
    const t = k => rows.reduce((n, x) => n + x[k], 0);
    return { title, cols: [{ label: 'GST rate' }, { label: 'Value before GST', num: 2 }, { label: 'CGST', num: 2 }, { label: 'SGST', num: 2 }, { label: 'IGST', num: 2 }, { label: 'Total GST', num: 2 }],
      rows, total: ['Total', t(1), t(2), t(3), t(4), t(5)] };
  };
  const a = table('GST collected on sales (output)', out), b = table('GST paid on purchases (input)', inp);
  const outT = a.total[5], inT = b.total[5];
  return {
    title: 'GST summary',
    cards: [
      { label: 'GST collected (sales)', value: `₹ ${money(outT)}` },
      { label: 'GST paid (purchases)', value: `₹ ${money(inT)}` },
      { label: outT >= inT ? 'Difference to pay' : 'Extra credit', value: `₹ ${money(Math.abs(outT - inT))}`, green: true },
    ],
    tables: [
      a, b,
      { title: 'Difference (collected - paid)', cols: [{ label: 'Tax' }, { label: 'Collected', num: 2 }, { label: 'Paid', num: 2 }, { label: 'Difference', num: 2 }],
        rows: [['CGST', a.total[2], b.total[2], a.total[2] - b.total[2]], ['SGST', a.total[3], b.total[3], a.total[3] - b.total[3]], ['IGST', a.total[4], b.total[4], a.total[4] - b.total[4]]],
        total: ['Total', outT, inT, outT - inT] },
    ],
    notes: ['A simple difference for checking. The exact set-off (IGST credit used first, etc.) is done by your auditor on the GST portal.',
      'Purchases are counted by their purchase date; only supplier invoices entered in ShopBill are included.'],
  };
}

// Items in stock: units in stock now and units sold in the period, as a pie and by category
async function inStockReport(d, r, shop) {
  const sh = shop === 'all' ? '' : ' AND shop_id=?';
  // row level (2026-12-13), so each slice can drill down to brand -> model -> colour / memory -> IMEI numbers
  const stock = await d.getAllAsync(`SELECT name, category, brand, subcategory, color, storage, ram, imei, imei2, serial, qty, cost, price FROM inventory WHERE status='in_stock' AND qty > 0${sh}`, shop === 'all' ? [] : [shop]);
  const sold = await soldLines(d, r, shop);
  const cats = new Map();
  const cat = c => cats.get(c) || { st: 0, so: 0, stv: 0, sov: 0, stU: [], soU: [] };
  for (const x of stock) { const c = catName(x.category); const v = cat(c); v.st += x.qty || 0; v.stv += (x.price || 0) * (x.qty || 0); v.stU.push(stockUnit(x)); cats.set(c, v); }
  for (const l of sold) { const c = catName(l.category); const v = cat(c); v.so += l.qty || 0; v.sov += (l.price || 0) * (l.qty || 0); v.soU.push(soldUnit(l)); cats.set(c, v); }
  const st = [...cats.values()].reduce((n, v) => n + v.st, 0), so = [...cats.values()].reduce((n, v) => n + v.so, 0);
  const sum = k => r2([...cats.values()].reduce((n, v) => n + v[k], 0));
  const stv = sum('stv'), sov = sum('sov');
  const order = ['Phones', 'TVs', 'Accessories'];
  const catRows = [...cats].sort((a, b) => (order.indexOf(a[0]) + 1 || 9) - (order.indexOf(b[0]) + 1 || 9));
  return {
    title: 'Items in stock',
    cards: [
      { label: 'Items in stock (now)', value: String(st), green: true },
      { label: 'Items sold (this period)', value: String(so) },
    ],
    tables: [
      // one section (Yamuna, 2026-12-11): the combo picks In stock vs Sold, or the categories of In stock / Sold / All
      { title: 'Items sold and in stock',
        cols: [{ label: 'Category' }, { label: 'In stock', num: 1 }, { label: 'Sold', num: 1 }],
        rows: catRows.map(([k, v]) => [k, v.st, v.so]), total: ['Total', st, so],
        // pie of the categories; the combo above it chooses In stock, Sold or All. Each category keeps its colour in all three.
        // amount = the total amount under the pie (stock at selling price, sold at bill price incl. GST); 
        // drill-down (2026-12-13): In stock vs Sold: In stock / Sold -> category -> brand -> model -> colour / memory -> IMEIs;
        // the by-category pies start at category. Deeper levels count units too.
        chart: { units: true, modes: [
          { id: 'both', label: 'In stock vs Sold', center: 'Items', amount: r2(stv + sov), amountLabel: 'Total amount', drill: 'status', parts: [
            { label: 'In stock', value: st, color: '#257de0', note: 'now', units: catRows.flatMap(([, v]) => v.stU) },
            { label: 'Sold', value: so, color: '#f47230', note: 'in this period', units: catRows.flatMap(([, v]) => v.soU) },
          ] },
          { id: 'stock', label: 'In stock by category', center: 'In stock', amount: stv, amountLabel: 'Total stock value', drill: 'category',
            parts: catRows.map(([k, v], i) => ({ label: k, value: v.st, color: PIE_COLORS[i % 8], units: v.stU })) },
          { id: 'sold', label: 'Sold by category', center: 'Sold', amount: sov, amountLabel: 'Total sold amount', drill: 'category',
            parts: catRows.map(([k, v], i) => ({ label: k, value: v.so, color: PIE_COLORS[i % 8], units: v.soU })) },
          { id: 'all', label: 'All by category', center: 'All items', amount: r2(stv + sov), amountLabel: 'Total amount', drill: 'category',
            parts: catRows.map(([k, v], i) => ({ label: k, value: v.st + v.so, color: PIE_COLORS[i % 8], units: [...v.stU, ...v.soU] })) },
        ] } },
    ],
    notes: ['In stock = units in hand now (amount at selling price). Sold = units on bills in the chosen period (amount at bill price incl. GST).'],
  };
}

// ---- Items in stock, grouped: Brand -> Model -> stock records ----
// One section per category (Yamuna, 2026-12-13), each with its own columns. Qty and Stock value right after
// Brand / Model, so the totals show on a phone without scrolling sideways.
// columns of a section: Brand / Model, its detail columns, then Qty and Stock value LAST (Yamuna, 2026-12-13: print / Excel)
const withSums = detail => [{ label: 'Brand / Model' }, ...detail, { label: 'Qty', num: 1 }, { label: 'Stock value', num: 2 }];
export const STOCK_SECTIONS = [
  { id: 'phone', label: 'Phones', detail: [{ label: 'Colour' }, { label: 'Memory' }, { label: 'RAM' }, { label: 'IMEI 1' }, { label: 'IMEI 2 / Serial No' }],
    cells: x => [x.color, x.storage, x.ram, x.imei, x.imei2 || x.serial] },
  { id: 'tv', label: 'TVs', detail: [{ label: 'Inch' }, { label: 'Serial No' }],
    cells: x => [x.inch ? `${x.inch} Inch` : '', x.serial] },
  { id: 'accessory', label: 'Accessories', detail: [{ label: 'Type' }, { label: 'Colour' }],
    cells: x => [x.subcategory, x.color] },
].map(sec => ({ ...sec, cols: withSums(sec.detail) }));
const sectionOf = x => (x.category === 'tv' ? 'tv' : x.category === 'accessory' ? 'accessory' : 'phone');
// the detail cells of one stock record, for its section
export const stockCells = x => STOCK_SECTIONS.find(s => s.id === sectionOf(x)).cells(x).map(v => String(v || ''));
const itemVal = x => (Number(x.price) || 0) * (Number(x.qty) || 0);
// stock rows -> [{ brand, q, v, models: [{ model, q, v, items }] }], biggest value first
export function stockGroups(list) {
  const bm = new Map();
  for (const x of list) {
    const b = String(x.brand || '').trim() || 'No brand', m = String(x.name || '').trim() || '-';
    if (!bm.has(b)) bm.set(b, new Map());
    const mm = bm.get(b);
    mm.set(m, [...(mm.get(m) || []), x]);
  }
  const sum = (xs, f) => xs.reduce((n, x) => n + f(x), 0);
  return [...bm].map(([brand, mm]) => {
    const models = [...mm].map(([model, items]) => ({ model, items: [...items].sort((a, b) => stockCells(a).join('|').localeCompare(stockCells(b).join('|'))),
      q: sum(items, x => Number(x.qty) || 0), v: r2(sum(items, itemVal)) })).sort((a, b) => b.v - a.v);
    return { brand, models, q: sum(models, x => x.q), v: r2(sum(models, x => x.v)) };
  }).sort((a, b) => b.v - a.v);
}
// the groups as table rows for print / Excel; levels[i] = 'brand' | 'model' | 'item' for rows[i]
// stock rows -> one section per category present: { id, label, cols, groups, rows, levels, total }
export function stockSections(list) {
  return STOCK_SECTIONS.map(sec => {
    const groups = stockGroups(list.filter(x => sectionOf(x) === sec.id));
    const q = groups.reduce((n, g) => n + g.q, 0), v = r2(groups.reduce((n, g) => n + g.v, 0));
    return { id: sec.id, label: sec.label, cols: sec.cols, detail: sec.detail, groups, q, v, ...groupRowsOf(groups, sec.detail.length),
      total: [`${sec.label} total`, ...Array(sec.detail.length).fill(''), q, v] };
  }).filter(s => s.groups.length);
}
export function groupRowsOf(groups, extra = 5) {
  const rows = [], levels = [];
  for (const g of groups) {
    rows.push([g.brand, ...Array(extra).fill(''), g.q, g.v]); levels.push('brand');
    for (const m of g.models) {
      rows.push([m.model, ...Array(extra).fill(''), m.q, m.v]); levels.push('model');
      for (const x of m.items) { rows.push(['', ...stockCells(x), Number(x.qty) || 0, r2(itemVal(x))]); levels.push('item'); }
    }
  }
  return { rows, levels };
}

// Stocks Availability (Yamuna, 2026-12-11): Items in stock (pie In stock vs Sold, by category) and, below it,
// the items sold in the period (item-wise sales), in one report
async function availabilityReport(d, r, shop) {
  const a = await inStockReport(d, r, shop), b = await itemsReport(d, r, shop);
  const top = b.cards.find(c => c.label === 'Top seller');
  // Items in stock (Yamuna, 2026-12-11): each item in hand now, with its units and value at selling price
  const inv = await d.getAllAsync(`SELECT name, brand, category, subcategory, color, storage, ram, inch, imei, imei2, serial, qty, price FROM inventory WHERE status='in_stock' AND qty > 0${shop === 'all' ? '' : ' AND shop_id=?'}`,
    shop === 'all' ? [] : [shop]);
  const items = new Map();
  for (const x of inv) {
    const kind = [x.brand, x.category === 'accessory' ? x.subcategory : catName(x.category)].filter(Boolean).join(' · ');
    const k = `${x.name}|${kind}`;
    const v = items.get(k) || { name: x.name || '-', kind, q: 0, t: 0, units: [] };
    v.q += Number(x.qty) || 0; v.t += (Number(x.price) || 0) * (Number(x.qty) || 0); v.units.push(x); items.set(k, v);
  }
  const itemList = [...items.values()].sort((p, q) => q.t - p.t || q.q - p.q);
  const rows = itemList.map(v => [v.name, v.kind, v.q, r2(v.t)]);
  const unitNote = q => `${q} ${q === 1 ? 'unit' : 'units'}`;
  // the same stock grouped by one field (Yamuna, 2026-12-12: colour, memory): pie parts by value, with units
  const groupBy = (list, key) => {
    const m = new Map();
    for (const x of list) {
      const k = String(key(x) || '').trim() || 'Not set';
      const v = m.get(k) || { q: 0, t: 0, units: [] };
      v.q += Number(x.qty) || 0; v.t += (Number(x.price) || 0) * (Number(x.qty) || 0); v.units.push(x); m.set(k, v);
    }
    return [...m].map(([label, v]) => ({ label, value: r2(v.t), note: unitNote(v.q), units: v.units }));
  };
  const phones = inv.filter(x => !x.category || x.category === 'phone'); // memory (storage) is a phone field
  const stockValue = r2(rows.reduce((n, x) => n + x[3], 0));
  // Items in stock as one grouped table (Yamuna, 2026-12-13): Brand (light green) -> Model (light grey) -> each stock
  // record (white: colour, memory, RAM, IMEI 1, IMEI 2 or serial), all shown, no expand / collapse. Value = selling
  // price x qty everywhere. `groups` is drawn by the app (sort + search); rows + levels go to print and Excel.
  const sections = stockSections(inv);
  const stockTable = { title: 'Items in stock', sections, cols: [], rows: [],
    grand: { q: sections.reduce((n, x) => n + x.q, 0), v: r2(sections.reduce((n, x) => n + x.v, 0)) },
    // the combo above the pie: by item, or the same stock by colour / by memory (2026-12-12)
    chart: { modes: [
      // drill-down (2026-12-12): By item: tap a model -> its colours / memory -> tap one -> the IMEI numbers;
      // By colour / By memory: tap one -> the IMEI numbers
      { id: 'brand', label: 'By brand', center: 'Stock value', drill: 'brand', amount: stockValue, amountLabel: 'Total stock value',
        parts: groupBy(inv, x => x.brand).sort((p, q) => q.value - p.value) },
      { id: 'item', label: 'By item', center: 'Stock value', drill: 'variants',
        parts: itemList.map(v => ({ label: v.name, value: r2(v.t), note: unitNote(v.q), units: v.units })) },
      { id: 'color', label: 'By colour', center: 'Stock value', drill: 'list', amount: stockValue, amountLabel: 'Total stock value', parts: groupBy(inv, x => x.color) },
      { id: 'memory', label: 'By memory (phones)', center: 'Phones', drill: 'list', amount: r2(phones.reduce((n, x) => n + (Number(x.price) || 0) * (Number(x.qty) || 0), 0)),
        amountLabel: 'Total phone stock value', parts: groupBy(phones, x => x.storage) },
    ] } };
  return {
    title: 'Stocks Availability',
    cards: [...a.cards, ...(top ? [top] : [])],
    tables: [...a.tables, stockTable, ...b.tables],
    notes: [...a.notes, ...b.notes],
  };
}

// build one report. shop: 'all' or a shop id; range: { from, to } (not used by Stock value)
export async function buildReport(id, shop, range) {
  const d = await db();
  if (id === 'stock') return stockReport(d, shop);
  if (!range) return null;
  const rep = id === 'profit' ? await profitReport(d, range, shop)
    : id === 'items' ? await availabilityReport(d, range, shop)
    : id === 'gst' ? await gstReport(d, range, shop)
    : await salesReport(d, range, shop);
  return { ...rep, sub: rangeText(range) };
}

// cell text: amounts with ₹ (num 2), counts plain (num 1)
export const cellText = (v, col) => (col && col.num === 2 ? `₹ ${money(v)}` : String(v ?? ''));

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// the report as an A4 page (print, or "Save as PDF")
export function reportHtml(rep, shopName) {
  const table = t => `<h3>${esc(t.title)}</h3><table><thead><tr>${t.cols.map(c => `<th class="${c.num ? 'n' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${
    t.rows.map((r, k) => `<tr class="${t.levels ? `lv-${t.levels[k]}` : ''}">${r.map((v, i) => `<td class="${t.cols[i].num ? 'n' : ''}">${esc(cellText(v, t.cols[i]))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${t.cols.length}">Nothing in this period.</td></tr>`
  }${t.total ? `<tr class="tot">${t.total.map((v, i) => `<td class="${t.cols[i].num ? 'n' : ''}">${esc(cellText(v, t.cols[i]))}</td>`).join('')}</tr>` : ''}</tbody></table>`;
  // a table split into category sections (Items in stock): one small table per section, then the grand total
  const sectioned = t => `<h3>${esc(t.title)}</h3>${t.sections.map(sec => table({ ...sec, title: '' }).replace('<h3></h3>', `<h4>${esc(sec.label)}</h4>`)).join('')
    }<table><tbody><tr class="tot"><td>Grand total</td>${'<td></td>'.repeat(Math.max(...t.sections.map(x => x.detail.length)))}<td class="n">${t.grand.q}</td><td class="n">${esc(`₹ ${money(t.grand.v)}`)}</td></tr></tbody></table>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(rep.title)}</title><style>
  @page { size: A4; margin: 14mm; } body { font-family: Arial, sans-serif; color: #14213D; font-size: 12px; }
  h1 { font-size: 20px; margin: 0; } .sub { color: #5F6B66; margin: 2px 0 12px; }
  .cards { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; } .card { border: 1px solid #DCE5DF; border-radius: 6px; padding: 6px 10px; min-width: 120px; }
  .card.g { background: #DDF3E2; } .card b { display: block; font-size: 14px; }
  h3 { font-size: 14px; margin: 14px 0 6px; background: #E2F1EB; padding: 6px 8px; } h4 { font-size: 13px; margin: 10px 0 4px; }
  table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #DCE5DF; padding: 4px 6px; text-align: left; }
  th { background: #F3F7F5; } .n { text-align: right; } tr.tot td { font-weight: bold; background: #DDF3E2; }
  tr.lv-brand td { background: #DDF3E2; font-weight: bold; } tr.lv-model td { background: #F1F3F2; font-weight: bold; } tr.lv-item td { background: #fff; }
  .note { color: #5F6B66; font-size: 11px; margin-top: 8px; }
  </style></head><body><h1>${esc(rep.title)}</h1><div class="sub">${esc([shopName, rep.sub].filter(Boolean).join(' · '))} · printed ${esc(new Date().toLocaleString('en-IN'))}</div>
  <div class="cards">${rep.cards.map(c => `<div class="card${c.green ? ' g' : ''}">${esc(c.label)}<b>${esc(c.value)}</b></div>`).join('')}</div>
  ${rep.tables.map(t => (t.sections ? sectioned(t) : table(t))).join('')}${rep.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}</body></html>`;
}

// the report as a CSV file for Excel: plain numbers (no ₹, no commas), one block per table
export function reportCsv(rep, shopName) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const val = (v, c) => (c && c.num ? String(c.num === 2 ? r2(v) : v) : v);
  const out = [[rep.title], [[shopName, rep.sub].filter(Boolean).join(' - ')], []];
  for (const c of rep.cards) out.push([c.label, c.value.replace(/₹\s?/g, '').replace(/,/g, '')]);
  for (const t of rep.tables) {
    if (t.sections) { // Items in stock: one block per category section, then the grand total
      out.push([], [t.title]);
      for (const sec of t.sections) {
        out.push([], [sec.label], ['Level', ...sec.cols.map(c => c.label)]);
        sec.rows.forEach((r, k) => out.push([{ brand: 'Brand', model: 'Model', item: 'Item' }[sec.levels[k]], ...r.map((v, i) => (v === '' ? '' : val(v, sec.cols[i])))]));
        out.push(['Total', ...sec.total.map((v, i) => (v === '' ? '' : val(v, sec.cols[i])))]);
      }
      // under the Qty / Stock value columns of the widest section (they are the last two)
      const wide = Math.max(...t.sections.map(x => x.cols.length));
      out.push([], ['Grand total', ...Array(wide - 2).fill(''), t.grand.q, t.grand.v]);
      continue;
    }
    // grouped tables (Items in stock) keep their grouping: a first "Level" column (Brand / Model / Item)
    const lv = t.levels ? k => [{ brand: 'Brand', model: 'Model', item: 'Item' }[t.levels[k]] || ''] : () => [];
    out.push([], [t.title], [...(t.levels ? ['Level'] : []), ...t.cols.map(c => c.label)]);
    t.rows.forEach((r, k) => out.push([...lv(k), ...r.map((v, i) => (v === '' ? '' : val(v, t.cols[i])))]));
    if (t.total) out.push([...(t.levels ? ['Total'] : []), ...t.total.map((v, i) => (v === '' ? '' : val(v, t.cols[i])))]);
  }
  for (const n of rep.notes) out.push([], [n]);
  return out.map(r => r.map(q).join(',')).join('\r\n');
}
