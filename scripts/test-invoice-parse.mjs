// Tests src/invoiceParse.js on a PC: node scripts/test-invoice-parse.mjs
// Rows imitate what ML Kit reads from a Tally-style e-invoice (the Amar Communications OPPO invoice in CLAUDE.md),
// including two phones on one line and a second accessory line.
import { readFileSync, writeFileSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { pathToFileURL } from 'url';

const dir = mkdtempSync(join(tmpdir(), 'parse-'));
const src = readFileSync(new URL('../src/invoiceParse.js', import.meta.url), 'utf8');
writeFileSync(join(dir, 'p.mjs'), src);
const P = await import(pathToFileURL(join(dir, 'p.mjs')).href);

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};

// check digits
eq('supplier GSTIN check digit', P.gstinValid('33BYFPN4517H1ZI'), true);
eq('shop GSTIN check digit', P.gstinValid('33BZOPB2536E2ZP'), true);
eq('bad GSTIN rejected', P.gstinValid('33BYFPN4517H1ZJ'), false);
eq('IMEI check digit', P.luhnValid('869862081222351'), true);
eq('bad IMEI rejected', P.luhnValid('869862081222352'), false);
eq('dates', [P.parseDate('20-Nov-26'), P.parseDate('05/12/2026'), P.parseDate('3.1.2027')].map(d => d && d.toDateString()),
  ['Fri Nov 20 2026', 'Sat Dec 05 2026', 'Sun Jan 03 2027']);

// a valid second IMEI and an EAN for the test
const imeiWith = body => { for (let c = 0; c < 10; c++) if (P.luhnValid(body + c)) return body + c; };
const eanWith = body => { for (let c = 0; c < 10; c++) if (P.eanValid(body + c)) return body + c; };
const IMEI2 = imeiWith('86986208122237'), EAN = eanWith('694113200123');

const row = (y, ...cells) => ({ page: 1, y, cells: cells.map(([text, x, w = 0.15]) => ({ text, x, w })) });
const rows = [
  row(0.02, ['Tax Invoice', 0.42], ['e-Invoice', 0.8]),
  row(0.04, ['IRN : 3f5a9c0e1b2d4f6a8c0e2b4d6f8a0c2e', 0.05, 0.5], ['Ack No. : 112617654321', 0.6]),
  // second IRN line as ML Kit really read it on the emulator: some 0s came out as the letter O
  row(0.05, ['4b6d8fOa2c4e6b8dOf2a4c6e8bOd2f4a', 0.11, 0.4], ['Ack Date : 20-Nov-26', 0.6]),
  row(0.10, ['Amar Communications Oppo', 0.05, 0.3], ['Invoice No.', 0.5], ['Dated', 0.72]),
  row(0.12, ['No 12, Big Bazaar Street', 0.05, 0.3], ['ACO/2349/26-27', 0.5], ['20-Nov-26', 0.72]),
  row(0.14, ['Tiruppur 641604', 0.05, 0.3], ["Buyer's Order No.", 0.5]),
  row(0.16, ['GSTIN/UIN: 33BYFPN4517H1ZI', 0.05, 0.3]),          // seller GSTIN read correctly
  row(0.18, ['State Name : Tamil Nadu, Code : 33', 0.05, 0.3]),
  row(0.22, ['Buyer (Bill to)', 0.05]),
  row(0.24, ['Sree Velan Mobiles', 0.05, 0.3]),
  row(0.26, ['GSTIN/UIN : 33BZ0PB2536E2ZP', 0.05, 0.3]),          // OCR misread O as 0: must still match the shop
  row(0.30, ['Sl', 0.03], ['Description of Goods', 0.08, 0.3], ['HSN/SAC', 0.45], ['Quantity', 0.55], ['Rate', 0.65], ['per', 0.74], ['Amount', 0.85]),
  row(0.33, ['1', 0.03, 0.02], ['OPPO F35 5G 6/128GB Wave Blue', 0.08, 0.3], ['85171300', 0.45], ['2 Nos', 0.55], ['31,778.81', 0.65], ['Nos', 0.74], ['63,557.62', 0.85]),
  row(0.35, [`Batch : 869862081222351`, 0.1, 0.3], ['1 Nos', 0.55]),
  row(0.37, [`Batch : ${IMEI2}`, 0.1, 0.3], ['1 Nos', 0.55]),
  row(0.39, [`EAN ${EAN}`, 0.1, 0.3]),
  row(0.42, ['2', 0.03, 0.02], ['boAt Airdopes 141 TWS Earbuds', 0.08, 0.3], ['851830', 0.45], ['3 Nos', 0.55], ['847.46', 0.65], ['Nos', 0.74], ['2,542.37', 0.85]),
  row(0.46, ['CGST', 0.6], ['5,949.00', 0.85]),
  row(0.48, ['SGST', 0.6], ['5,949.00', 0.85]),
  row(0.50, ['Round Off', 0.6], ['0.01', 0.85]),
  row(0.53, ['Total', 0.3], ['5 Nos', 0.55], ['₹ 77,998.00', 0.85]),
  row(0.60, ['HSN/SAC', 0.05], ['Taxable Value', 0.3], ['CGST Rate', 0.45], ['Amount', 0.55]),
  row(0.62, ['85171300', 0.05], ['63,557.62', 0.3], ['9%', 0.45], ['5,720.19', 0.55]),
  row(0.64, ['851830', 0.05], ['2,542.37', 0.3], ['9%', 0.45], ['228.81', 0.55]),
];
const ctx = {
  shopGstins: ['33BZOPB2536E2ZP'],
  brands: [{ brand: 'OPPO', names: ['oppo'] }, { brand: 'boAt', names: ['boat'] }],
  hsnPrefixes: ['8517', '8504', '8544', '8518', '8507', '8523', '7007', '3919', '3926', '4202', '8471', '8473'],
  hsnRates: { 8517: 18, 8518: 18 },
  // the Products list: one product per HSN + barcode (or HSN + model name when the invoice prints no barcode)
  products: [
    { hsn: '85171300', ean: EAN, model: 'OPPO F35 5G', category: 'phone', brand: 'OPPO' },
    { hsn: '851830', ean: null, model: 'boAt Airdopes 141 TWS Earbuds', category: 'accessory', subcategory: 'Headset', brand: 'boAt' },
  ],
};

// an invoice whose products are not in the Products list yet: reported, with what was read, for the invoice page
{
  const u = P.parseInvoice(rows, { ...ctx, products: [] });
  eq('unknown products are listed', u.unknown.map(x => [x.hsn, x.ean, x.model, x.category, x.brand, x.subcategory]),
    [['85171300', EAN, 'OPPO F35 5G 6/128GB Wave Blue', 'phone', 'OPPO', null], ['851830', '', 'boAt Airdopes 141 TWS Earbuds', 'accessory', 'boAt', 'Headset']]);
  // an accessory type added by the shop is recognised in the description
  const w = P.parseInvoice(rows, { ...ctx, products: [], subcats: ['Earbuds'] });
  eq('own accessory type recognised', w.unknown[1].subcategory, 'Earbuds');
  eq('unknown products are a problem', u.problems, ['2 product(s) on this invoice are new. Check their details in the item list; they are added to your Products list when you save.']);
}
const r = P.parseInvoice(rows, ctx);

eq('no problems', r.problems, []);
eq('supplier GSTIN', r.supplierGstin, '33BYFPN4517H1ZI');
eq('buyer GSTIN (O/0 fixed)', r.buyerGstin, '33BZOPB2536E2ZP');
eq('supplier name', r.supplierName, 'Amar Communications Oppo');
eq('buyer (shop) name', r.buyerName, 'Sree Velan Mobiles');
eq('supplier address', r.supplierAddress, 'No 12, Big Bazaar Street, Tiruppur 641604');
eq('invoice no', r.invoiceNo, 'ACO/2349/26-27');
eq('date', r.date && r.date.toDateString(), 'Fri Nov 20 2026');
eq('IRN is left blank (OCR cannot be trusted for it)', r.irn, '');
eq('total', r.total, 77998);
eq('line count (2 phones + 1 accessory line)', r.lines.length, 3);
const [p1, p2, acc] = r.lines;
eq('phone 1', [p1.category, p1.name, p1.brand, p1.ram, p1.storage, p1.color, p1.imei, p1.ean, p1.hsn, p1.gst_rate, p1.qty],
  ['phone', 'OPPO F35 5G 6/128GB Wave Blue', 'OPPO', '6 GB', '128 GB', 'Wave Blue', '869862081222351', EAN, '85171300', 18, 1]);
eq('phone 1 rate incl. tax', Math.round(p1.rate * 100) / 100, 37499);
eq('phone 2 IMEI', p2.imei, IMEI2);
eq('accessory', [acc.category, acc.subcategory, acc.qty, Math.round(acc.rate * 100) / 100], ['accessory', 'Headset', 3, 1000]);
const sum = r.lines.reduce((t, l) => t + l.rate * l.qty, 0);
eq('lines add up to the printed total', Math.round(sum), 77998);

// a misread IMEI must be reported, not saved
const bad = rows.map(x => (x.y === 0.37 ? row(0.37, ['Batch : 869862081222389', 0.1, 0.3]) : x));
eq('misread IMEI is reported', P.parseInvoice(bad, ctx).problems, ['OPPO F35 5G 6/128GB Wave Blue: qty 2 but 1 IMEI / serial number(s) found.']);

// ---------------------------------------------------------------------------------------------
// Reliance Retail (JioMart) invoice, laid out as in samples/Phone.pdf: each item wraps onto two lines
// ("Moto g37 power 4" / "128", "494794448 /" / "840493619392") and the IMEI, HSN, qty and amounts sit
// between them. Includes a Convenience Fee (SAC 996819) that is not stock.
console.log('\nReliance / JioMart layout');
const IMEIS = ['358750989408693', '358750989398019', '358750989396153', '358750989407190', '358750989399371',
  '358750988160816', '358750988158810', '358750988159255', '358750988159651'];
const rrow = (page, y, ...cells) => ({ page, y, cells: cells.map(([text, x, w = 0.12]) => ({ text, x, w })) });
const relRows = (merge) => {
  const out = [
    rrow(1, 0.030, ['RELIANCE RETAIL LIMITED', 0.06, 0.22], ['Mart', 0.5, 0.04], ['ORIGINAL FOR RECIPIENT', 0.79, 0.15]),
    rrow(1, 0.045, ['Tax Invoice', 0.06, 0.08]),
    rrow(1, 0.070, ['Supply/Dispatch Location Address :', 0.06, 0.24]),
    rrow(1, 0.083, ['RRL DC B-200 , Unnati Logistics Park Private Limited, Kancheepuram, Kancheepuram,', 0.06, 0.6]),
    rrow(1, 0.096, ['situated at IndoSpace Industrial Park, MevalurkuppamSriperumbudur Taluk, Tamil Nadu,', 0.06, 0.6]),
    rrow(1, 0.109, ['602105, Supply State GSTIN: 33AABCR1718E1ZW', 0.06, 0.35]),
    rrow(1, 0.140, ['IRN : 9fe5697afd8c24d5d332f32fe629325e3c3b11d208fa03f884bc390a93cdb1d7', 0.06, 0.6]),
    rrow(1, 0.170, ['Tax Invoice No : SJ9999326575106', 0.06, 0.25], ['Date : 29/10/2026 10:43:40', 0.79, 0.15]),
    rrow(1, 0.190, ['Customer Id : 12984388', 0.06, 0.18], ['Ship To Address', 0.51, 0.12]),
    rrow(1, 0.205, ['Customer Type : R', 0.06], ['Name of the Customer : Velan mobile', 0.51, 0.26]),
    rrow(1, 0.220, ['Customer Order No. : FY6AE1CC050EE6BD4320-01', 0.06, 0.32], ['Flat No. : 19f', 0.51]),
    rrow(1, 0.260, ['Bill To Address', 0.06], ['City : Ariyalur State : Tamil Nadu Pincode : 621802', 0.51, 0.35]),
    rrow(1, 0.275, ['Name of the Customer : SREE MURUGAN MOBILES', 0.06, 0.32], ['State Code : 33', 0.51]),
    rrow(1, 0.290, ['Flat No. : 21x', 0.06], ['GSTIN : 33DMBPN8403C1ZH', 0.51, 0.2]),
    rrow(1, 0.370, ['GSTIN : 33DMBPN8403C1ZH', 0.06, 0.2], ['Consignment Date : 29/10/2026 10:43:40', 0.51, 0.3]),
    rrow(1, 0.385, ['Email : 8838073228@nomail.jiomart.com', 0.06, 0.28], ['EwayBill No. : 592097492560', 0.51, 0.22]),
    rrow(1, 0.400, ['Mobile No. : 8838073228', 0.06, 0.18], ['EwayBill Date : 2026-10-29 10:44:00', 0.51, 0.25]),
    rrow(1, 0.415, ['Delivery Number : 4328687901', 0.51, 0.22]),
    rrow(1, 0.520, ['HSN/SAC', 0.585, 0.055]),
    rrow(1, 0.527, ['Sr.No.', 0.06, 0.04], ['Article No./EAN No.', 0.13, 0.13], ['Article Description', 0.29, 0.12], ['Product S/No.', 0.45, 0.09],
      ['Quantity', 0.66, 0.06], ['Unit Price', 0.73, 0.06], ['Discount', 0.80, 0.06], ['Amount', 0.88, 0.05]),
    rrow(1, 0.534, ['Code', 0.595, 0.03]),
  ];
  IMEIS.forEach((imei, k) => {
    const y = 0.55 + k * 0.03, art = k < 5 ? '494794448' : '494794446', upc = k < 5 ? '840493619392' : '840493619378';
    const top = [[`${art} /`, 0.145, 0.09], ['Moto g37 power 4', 0.29, 0.11]];
    const mid = [[String(k + 1), 0.085, 0.01], [imei, 0.43, 0.12], ['85171300', 0.585, 0.055], ['1', 0.675, 0.01],
      ['16,319.04', 0.73, 0.055], ['0', 0.82, 0.01], ['16,319.04', 0.875, 0.055]];
    if (merge) out.push(rrow(1, y + 0.004, ...[...top, ...mid].sort((a, b) => a[1] - b[1]))); // OCR put the top line and the middle on one row
    else { out.push(rrow(1, y, ...top)); out.push(rrow(1, y + 0.0075, ...mid)); }
    out.push(rrow(1, y + 0.015, [upc, 0.145, 0.1], ['128', 0.335, 0.025]));
  });
  out.push(
    rrow(1, 0.820, ['600649313 /', 0.145, 0.09]),
    rrow(1, 0.8275, ['10', 0.08, 0.02], ['Convenience Fee', 0.29, 0.1], ['-', 0.49, 0.01], ['996819', 0.59, 0.05], ['1', 0.675, 0.01],
      ['19', 0.76, 0.015], ['0', 0.82, 0.01], ['19', 0.9, 0.015]),
    rrow(1, 0.835, ['600649313', 0.145, 0.09]),
    rrow(1, 0.860, ['Total Amount', 0.06, 0.1], ['146,890.36', 0.87, 0.07]),
    rrow(1, 0.875, ['Tax Summary', 0.45, 0.1]),
    rrow(1, 0.890, ['Sr. No.', 0.06, 0.05], ['HSN Code', 0.13, 0.07], ['CGST', 0.27, 0.04], ['SGST/IGST', 0.42, 0.07], ['Cess', 0.6, 0.04], ['Total Tax', 0.86, 0.07]),
    rrow(1, 0.905, ['1', 0.085, 0.01], ['85171300', 0.14, 0.06], ['9.00%', 0.22, 0.04], ['11202.03', 0.3, 0.06], ['9.00%', 0.38, 0.04],
      ['11202.03', 0.46, 0.06], ['0.0', 0.56, 0.02], ['0.00', 0.76, 0.03], ['22404.06', 0.87, 0.06]),
    rrow(2, 0.030, ['2', 0.085, 0.01], ['996819', 0.14, 0.06], ['9.00%', 0.22, 0.04], ['1.45', 0.3, 0.03], ['2.90', 0.88, 0.03]),
    rrow(2, 0.045, ['Total Taxable Amount : 124483.31', 0.06, 0.25], ['Total Tax Amount : 22406.96', 0.74, 0.2]),
    rrow(2, 0.060, ['Gross Sales Value', 0.06, 0.12], ['146,890.36', 0.87, 0.07]),
    rrow(2, 0.075, ['Total Discount', 0.06, 0.1], ['0', 0.93, 0.01]),
    rrow(2, 0.090, ['Net Sales Value (inclusive of GST)', 0.06, 0.25], ['146,890.36', 0.87, 0.07]),
    rrow(2, 0.105, ['Net Banking : 146890.36', 0.06, 0.16]),
    rrow(2, 0.120, ['Date & Time : 29/10/2026 10:43:40', 0.06, 0.22]),
    rrow(2, 0.160, ['Total no. of Deliveries : 1', 0.2, 0.18], ['Total no. of SKUs : 10', 0.65, 0.15]),
  );
  return out;
};
const relCtx = { ...ctx, shopGstins: ['33DMBPN8403C1ZH'], brands: [...ctx.brands, { brand: 'Motorola', names: ['motorola'] }],
  products: [
    { hsn: '85171300', ean: '840493619392', article_no: '494794448', model: 'Moto g37 power 4 128', category: 'phone', brand: 'Motorola' },
    // known by Article No. only (no EAN saved): still the same product
    { hsn: '85171300', ean: null, article_no: '494794446', model: 'Moto g37 power 4 128', category: 'phone', brand: 'Motorola' },
    { hsn: '85287216', ean: '8908022201035', model: 'NVY 40 NVA40SR1', category: 'tv', brand: 'NVY' },
    { hsn: '85287214', ean: '8908022201134', model: 'NVY 32 NVA32SNR1', category: 'tv', brand: 'NVY' },
    { hsn: '85287214', ean: '8908022201288', model: 'NVY 24 NVA24SNR1', category: 'tv', brand: 'NVY' },
  ] };
for (const merge of [false, true]) {
  const tag = merge ? ' [top line joined to middle]' : '';
  const q = P.parseInvoice(relRows(merge), relCtx);
  eq(`no problems${tag}`, q.problems, []);
  eq(`supplier / buyer GSTIN${tag}`, [q.supplierGstin, q.buyerGstin], ['33AABCR1718E1ZW', '33DMBPN8403C1ZH']);
  eq(`supplier name${tag}`, q.supplierName, 'RELIANCE RETAIL LIMITED');
  eq(`supplier address starts with the dispatch address${tag}`, q.supplierAddress.slice(0, 12), 'RRL DC B-200');
  eq(`invoice no${tag}`, q.invoiceNo, 'SJ9999326575106');
  eq(`date and time${tag}`, q.date && [q.date.toDateString(), q.date.getHours(), q.date.getMinutes()], ['Thu Oct 29 2026', 10, 43]);
  eq(`total / goods total / fee${tag}`, [q.total, q.goodsTotal, q.charges], [146890.36, 146871.36, [{ name: 'Convenience Fee', amount: 19 }]]);
  eq(`9 phones, IMEI 1 from the Product S/No. column${tag}`, q.lines.map(l => l.imei), IMEIS);
  eq(`serial no. left empty to type on the item screen${tag}`, q.lines.map(l => l.serial), IMEIS.map(() => ''));
  eq(`buyer (shop) name from "Name of the Customer"${tag}`, ['Velan mobile', 'SREE MURUGAN MOBILES'].includes(q.buyerName), true);
  const a = q.lines[0], f = q.lines[5];
  eq(`phone 1 details${tag}`, [a.category, a.name, a.brand, a.ram, a.storage, a.ean, a.hsn, a.gst_rate, a.qty, a.rate],
    ['phone', 'Moto g37 power 4 128', 'Motorola', '4 GB', '128 GB', '840493619392', '85171300', 18, 1, 16319.04]);
  eq(`phone 6 barcode${tag}`, f.ean, '840493619378');
  eq(`goods add up to the goods total${tag}`, r2sum(q.lines), 146871.36);
}
function r2sum(ls) { return Math.round(ls.reduce((t, l) => t + l.rate * l.qty, 0) * 100) / 100; }

// ---------------------------------------------------------------------------------------------
// What ML Kit really read from samples/Phone.pdf on the emulator (samples/Phone.ocr.json, not in git).
// Real OCR quirks: serial and HSN joined in one piece ("358750989396153 85171300"), a serial broken by a
// stray bar ("35875098939801 9|"), a space inside the invoice number ("SJ99993265751 06"), missing qty "1"s.
const fixture = new URL('../samples/Phone.ocr.json', import.meta.url);
let real = null;
try { real = JSON.parse(readFileSync(fixture, 'utf8')); } catch { console.log('\n(samples/Phone.ocr.json not found: real OCR test skipped)'); }
if (real) {
  console.log('\nReal ML Kit reading of Phone.pdf');
  const q = P.parseInvoice(real, relCtx);
  eq('no problems (real OCR)', q.problems, []);
  eq('supplier (real OCR)', [q.supplierName, q.supplierGstin], ['RELIANCE RETAIL LIMITED', '33AABCR1718E1ZW']);
  eq('Bill To shop preferred (real OCR)', [q.buyerName, q.buyerGstin], ['SREE MURUGAN MOBILES', '33DMBPN8403C1ZH']);
  eq('invoice no with the OCR space joined (real OCR)', q.invoiceNo, 'SJ9999326575106');
  eq('date and time (real OCR)', q.date && [q.date.toDateString(), q.date.getHours(), q.date.getMinutes()], ['Thu Oct 29 2026', 10, 43]);
  eq('9 phones: IMEI 1 from Product S/No., serial left empty to type (real OCR)', q.lines.map(l => [l.serial, l.imei]), IMEIS.map(i => ['', i]));
  eq('names (real OCR)', [...new Set(q.lines.map(l => `${l.name} | ${l.brand} | ${l.ram} | ${l.storage}`))], ['Moto g37 power 4 128 | Motorola | 4 GB | 128 GB']);
  eq('barcodes (real OCR)', q.lines.map(l => l.ean), [...Array(5).fill('840493619392'), ...Array(4).fill('840493619378')]);
  eq('totals and fee (real OCR)', [q.total, q.goodsTotal, q.charges], [146890.36, 146871.36, [{ name: 'Convenience Fee', amount: 19 }]]);

  // An item printed WITHOUT an HSN: take the HSN "85171300" out of the first phone's line (its own piece).
  const noHsn = real.map(r => ({ ...r, cells: r.cells.filter(c => !(c.text === '85171300' && r.cells.some(x => x.text === '358750989408693'))) }));
  const n1 = P.parseInvoice(noHsn, relCtx);
  eq('no HSN: still 9 phones (real OCR)', n1.lines.length, 9);
  eq('no HSN: HSN taken from the product with that barcode (real OCR)', [n1.lines[0].imei, n1.lines[0].hsn, n1.lines[0].known], ['358750989408693', '85171300', true]);
  eq('no HSN: no problems (real OCR)', n1.problems, []);
  const n2 = P.parseInvoice(noHsn, { ...relCtx, products: [] });
  eq('no HSN and not a known product: listed with an empty HSN to fill in (real OCR)',
    n2.unknown.filter(u => !u.hsn).map(u => [u.hsn, u.ean, u.model, u.category]), [['', '840493619392', 'Moto g37 power 4 128', 'phone']]);

  // A product saved by hand, without EAN / Article No.: found by HSN + model name, and its codes come from the invoice.
  const handMade = { ...relCtx, products: [{ id: 7, hsn: '85171300', ean: null, article_no: null, model: 'Moto G37 Power 4 128', category: 'phone', brand: 'Motorola' }] };
  const h1 = P.parseInvoice(real, handMade);
  eq('product without codes found by HSN + model (real OCR)', [h1.unknown.length, h1.lines.every(l => l.known && l.brand === 'Motorola')], [0, true]);
  eq('its EAN and Article No. are filled in from the invoice (real OCR)', h1.productUpdates,
    [{ id: 7, model: 'Moto G37 Power 4 128', ean: '840493619392', article_no: '494794448' }]);
}

// ---------------------------------------------------------------------------------------------
// What ML Kit really read from TV.pdf (samples/TV.ocr.json, not in git): 7 TVs, HSN 8528, serial numbers
// wrapped over two lines ("NREHR1254" / "410204"), the "Product" / "S/No." heading on two lines, accents in
// the supplier GSTIN ("1ŽW"), a thousands comma read as a dot ("6.809"), a barcode with a space ("8908022201 035").
let tv = null;
try { tv = JSON.parse(readFileSync(new URL('../samples/TV.ocr.json', import.meta.url), 'utf8')); } catch { console.log('\n(samples/TV.ocr.json not found: TV test skipped)'); }
if (tv) {
  console.log('\nReal ML Kit reading of TV.pdf');
  const tctx = { ...relCtx, hsnPrefixes: [...relCtx.hsnPrefixes, '8528'] };
  const q = P.parseInvoice(tv, tctx);
  eq('no problems (TV)', q.problems, []);
  eq('supplier GSTIN with accent removed (TV)', q.supplierGstin, '33AABCR1718E1ZW');
  eq('invoice no / date (TV)', [q.invoiceNo, q.date && q.date.toDateString(), q.date && q.date.getHours()], ['SJ9999325609055', 'Thu Dec 18 2025', 15]);
  eq('Bill To shop (TV)', q.buyerName, 'SREE MURUGAN MOBILES');
  eq('7 TVs, each with its two-line serial (TV)', q.lines.map(l => l.serial),
    ['NREHR1254410204', 'NREIR1254831160', 'NREIR1254830580', 'NREIR1254830483', 'NREIR1254830486', 'NREIR1254830411', 'NRGDR1253902483']);
  eq('category TV, qty 1 each (TV)', [...new Set(q.lines.map(l => `${l.category}/${l.subcategory}/${l.qty}`))], ['tv/null/1']);
  eq('brand from the Products list (TV)', [...new Set(q.lines.map(l => l.brand))], ['NVY']);
  eq('names and prices (TV)', q.lines.map(l => `${l.name} ${l.rate}`),
    ['NVY 40 NVA40SR1 10499', ...Array(5).fill('NVY 32 NVA32SNR1 6809'), 'NVY 24 NVA24SNR1 5499']);
  eq('barcodes, one printed with a space (TV)', q.lines.map(l => l.ean), ['8908022201035', ...Array(5).fill('8908022201134'), '8908022201288']);
  eq('total (TV)', [q.total, q.goodsTotal, q.charges.length], [50043, 50043, 0]);

  // the first TV invoice ever: no 8528 code known, no TV products. Found from the HSN column, listed to be added.
  const fresh = P.parseInvoice(tv, { ...relCtx, products: [] });
  eq('new HSN found from the HSN column (TV)', fresh.lines.length, 7);
  eq('3 new products to add (TV)', fresh.unknown.map(u => [u.hsn, u.ean, u.model, u.category]), [
    ['85287216', '8908022201035', 'NVY 40 NVA40SR1', 'tv'], ['85287214', '8908022201134', 'NVY 32 NVA32SNR1', 'tv'], ['85287214', '8908022201288', 'NVY 24 NVA24SNR1', 'tv']]);
  // a corrected HSN typed on the invoice page is used for that line
  const fixed = P.parseInvoice(tv, { ...relCtx, products: [], hsnOverrides: { '85287216|8908022201035': '85287299' } });
  eq('corrected HSN used (TV)', fixed.lines[0].hsn, '85287299');
}

// ---------------------------------------------------------------------------------------------
// What ML Kit really read from a Reliance power bank invoice (samples/PowerBank.ocr.json, not in git):
// 10 x Reconnect PB1013 at Rs. 419 printed as plain whole rupees ("419", no paise), a Rs. 9 Convenience Fee.
let pb = null;
try { pb = JSON.parse(readFileSync(new URL('../samples/PowerBank.ocr.json', import.meta.url), 'utf8')); } catch { console.log('\n(samples/PowerBank.ocr.json not found: power bank test skipped)'); }
if (pb) {
  console.log('\nReal ML Kit reading of the power bank invoice');
  const q = P.parseInvoice(pb, { ...relCtx, products: [] });
  eq('10 power banks on 10 lines = ONE item, qty 10 (PB)', q.lines.map(l => `${l.name} qty ${l.qty} x ${l.rate}`), ['Reconnect PB1013 qty 10 x 419']);
  eq('total, goods, fee with its own name only (PB)', [q.total, q.goodsTotal, q.charges], [4199, 4190, [{ name: 'Convenience Fee', amount: 9 }]]);
  eq('new product to add: accessory, power bank from HSN 8507 (PB)', q.unknown.map(u => [u.hsn, u.ean, u.article_no, u.model, u.category, u.subcategory]),
    [['85076000', '8902901196795', '494749141', 'Reconnect PB1013', 'accessory', 'Power bank']]);
  eq('only the new-product note (PB)', q.problems, ['1 product(s) on this invoice are new. Check their details in the item list; they are added to your Products list when you save.']);
  eq('unknown line keeps its text and amount, for a Fee (PB)', [q.unknown[0].match, q.unknown[0].amount], ['reconnect pb1013', 4190]);

  // marked as a Fee on the invoice page: it is a service charge from then on, never stock
  const asFee = P.parseInvoice(pb, { ...relCtx, products: [], fees: [{ name: 'Delivery', hsn: '85076000', match: 'reconnect pb1013' }] });
  eq('remembered fee: no stock lines, nothing to add (PB)', [asFee.lines.length, asFee.unknown.length], [0, 0]);
  eq('remembered fee shown as a charge (PB)', [asFee.goodsTotal, asFee.charges.map(c => [c.name, c.amount])], [0, [['Convenience Fee', 9], ['Delivery', 4190]]]);

  // saved as a product of a new category (Smart Watch): counted by qty like accessories, merged, linked to the product
  const sw = P.parseInvoice(pb, { ...relCtx, products: [{ id: 7, hsn: '85076000', ean: '8902901196795', article_no: '494749141', model: 'Reconnect PB1013',
    category: 'Smart Watch', subcategory: null, brand: 'Reconnect', color: 'Black' }] });
  // renamed on the invoice page: the product keeps the printed name too, so the next invoice still matches it
  const ren = P.parseInvoice(pb, { ...relCtx, products: [{ id: 8, hsn: '85076000', ean: '', article_no: '', model: 'Reconnect Power Bank 10000',
    invoice_name: 'Reconnect PB1013', category: 'accessory', subcategory: 'Power bank', brand: 'Reconnect' }] });
  eq('renamed product found by its invoice name, stock gets the new name (PB)', [ren.unknown.length, ren.lines.map(l => [l.name, l.qty, l.product_id])],
    [0, [['Reconnect Power Bank 10000', 10, 8]]]);
  eq('new category: one item, qty 10, no sub category (PB)', sw.lines.map(l => [l.category, l.subcategory, l.qty, l.color, l.product_id]), [['Smart Watch', null, 10, 'Black', 7]]);
}

console.log(fails ? `\n${fails} test(s) FAILED` : '\nAll tests passed');
process.exit(fails ? 1 : 0);
