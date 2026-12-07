// Writes samples/test-invoice.pdf: a Tally-style supplier e-invoice (A4, 9 pt text) for testing Import.
// Same layout and figures as scripts/test-invoice-parse.mjs. Run: node scripts/make-test-invoice.mjs
import { writeFileSync, mkdirSync } from 'fs';

const luhn = body => { for (let c = 0; c < 10; c++) { const s = body + c; let t = 0;
  for (let i = 0; i < 15; i++) { let d = +s[14 - i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } t += d; } if (t % 10 === 0) return s; } };
const ean = body => { let t = 0; for (let i = 0; i < 12; i++) t += +body[i] * (i % 2 ? 3 : 1); return body + ((10 - (t % 10)) % 10); };

// [x mm, y mm from top, size pt, text]
const T = [
  [88, 12, 12, 'Tax Invoice'], [160, 12, 9, 'e-Invoice'],
  [12, 20, 8, 'IRN : 3f5a9c0e1b2d4f6a8c0e2b4d6f8a0c2e'], [120, 20, 8, 'Ack No. : 112617654321'],
  [22, 24, 8, '4b6d8f0a2c4e6b8d0f2a4c6e8b0d2f4a'], [120, 24, 8, 'Ack Date : 20-Nov-26'],
  [12, 36, 10, 'Amar Communications Oppo'], [110, 36, 9, 'Invoice No.'], [160, 36, 9, 'Dated'],
  [12, 41, 9, 'No 12, Big Bazaar Street'], [110, 41, 9, 'ACO/2349/26-27'], [160, 41, 9, '20-Nov-26'],
  [12, 46, 9, 'Tiruppur 641604'], [110, 46, 9, "Buyer's Order No."],
  [12, 51, 9, 'GSTIN/UIN: 33BYFPN4517H1ZI'],
  [12, 56, 9, 'State Name : Tamil Nadu, Code : 33'],
  [12, 66, 9, 'Buyer (Bill to)'],
  [12, 71, 10, 'Sree Velan Mobiles'],
  [12, 76, 9, 'GSTIN/UIN : 33BZOPB2536E2ZP'],
  [8, 88, 9, 'Sl'], [16, 88, 9, 'Description of Goods'], [100, 88, 9, 'HSN/SAC'], [122, 88, 9, 'Quantity'],
  [145, 88, 9, 'Rate'], [165, 88, 9, 'per'], [182, 88, 9, 'Amount'],
  [8, 96, 9, '1'], [16, 96, 9, 'OPPO F35 5G 6/128GB Wave Blue'], [100, 96, 9, '85171300'], [122, 96, 9, '2 Nos'],
  [145, 96, 9, '31,778.81'], [165, 96, 9, 'Nos'], [182, 96, 9, '63,557.62'],
  [20, 101, 8, 'Batch : 869862081222351'], [124, 101, 8, '1 Nos'],
  [20, 106, 8, `Batch : ${luhn('86986208122237')}`], [124, 106, 8, '1 Nos'],
  [20, 111, 8, `EAN ${ean('694113200123')}`],
  [8, 120, 9, '2'], [16, 120, 9, 'boAt Airdopes 141 TWS Earbuds'], [100, 120, 9, '851830'], [122, 120, 9, '3 Nos'],
  [145, 120, 9, '847.46'], [165, 120, 9, 'Nos'], [182, 120, 9, '2,542.37'],
  [140, 132, 9, 'CGST'], [182, 132, 9, '5,949.00'],
  [140, 137, 9, 'SGST'], [182, 137, 9, '5,949.00'],
  [140, 142, 9, 'Round Off'], [182, 142, 9, '0.01'],
  [70, 152, 10, 'Total'], [122, 152, 9, '5 Nos'], [180, 152, 10, 'Rs. 77,998.00'],
  [12, 166, 8, 'HSN/SAC'], [50, 166, 8, 'Taxable Value'], [90, 166, 8, 'CGST Rate'], [115, 166, 8, 'Amount'],
  [12, 171, 8, '85171300'], [50, 171, 8, '63,557.62'], [90, 171, 8, '9%'], [115, 171, 8, '5,720.19'],
  [12, 176, 8, '851830'], [50, 176, 8, '2,542.37'], [90, 176, 8, '9%'], [115, 176, 8, '228.81'],
];
const mm = v => v * 72 / 25.4;
const esc = s => s.replace(/[\\()]/g, m => `\\${m}`);
const content = T.map(([x, y, sz, s]) => `BT /F1 ${sz} Tf ${mm(x).toFixed(1)} ${(842 - mm(y)).toFixed(1)} Td (${esc(s)}) Tj ET`).join('\n');
const objs = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
];
let pdf = '%PDF-1.4\n';
const offs = objs.map((o, i) => { const at = Buffer.byteLength(pdf); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
const xref = Buffer.byteLength(pdf);
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
mkdirSync(new URL('../samples/', import.meta.url), { recursive: true });
writeFileSync(new URL('../samples/test-invoice.pdf', import.meta.url), pdf);
console.log('Wrote samples/test-invoice.pdf');
