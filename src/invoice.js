import RNPrint from 'react-native-print';
import { generatePDF } from 'react-native-html-to-pdf';
import Share from 'react-native-share';
import { saveDocuments, errorCodes, isErrorWithCode } from '@react-native-documents/picker';
import { db } from './db';

const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
export const money = n => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Prices are GST-inclusive (retail style). Bill discount is spread across lines in proportion to value.
export function calc(lines, discountType, discountVal, interState) {
  const gross = r2(lines.reduce((s, l) => s + l.price * l.qty, 0));
  let disc = discountType === '%' ? gross * (Number(discountVal) || 0) / 100 : Number(discountVal) || 0;
  disc = r2(Math.min(Math.max(disc, 0), gross));
  let taxable = 0, tax = 0;
  const out = lines.map(l => {
    const lg = l.price * l.qty;
    const net = gross ? lg - disc * (lg / gross) : 0;
    const tv = net / (1 + (l.gst_rate || 0) / 100);
    taxable += tv; tax += net - tv;
    return { ...l, net: r2(net), taxableValue: r2(tv), tax: r2(net - tv) };
  });
  taxable = r2(taxable); tax = r2(tax);
  const exact = r2(gross - disc);
  const total = Math.round(exact);
  return {
    gross, disc, lines: out, taxable,
    cgst: interState ? 0 : r2(tax / 2), sgst: interState ? 0 : r2(tax / 2), igst: interState ? tax : 0,
    roundOff: r2(total - exact), total,
  };
}

const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below100 = n => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : ''));
const below1000 = n => (n >= 100 ? ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + below100(n % 100) : '') : below100(n));
export function amountInWords(n) {
  n = Math.round(n);
  if (n === 0) return 'Zero Rupees Only';
  const parts = [];
  const cr = Math.floor(n / 1e7), lk = Math.floor((n % 1e7) / 1e5), th = Math.floor((n % 1e5) / 1e3), rest = n % 1000;
  if (cr) parts.push(below1000(cr) + ' Crore');
  if (lk) parts.push(below100(lk) + ' Lakh');
  if (th) parts.push(below100(th) + ' Thousand');
  if (rest) parts.push(below1000(rest));
  return parts.join(' ') + ' Rupees Only';
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '18': 'Assam', '19': 'West Bengal', '21': 'Odisha', '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh', '24': 'Gujarat', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '36': 'Telangana', '37': 'Andhra Pradesh',
};
const p2 = n => String(n).padStart(2, '0');
// logo: a phone with a green swoosh, drawn (no picture file needed)
const LOGO = '<svg width="58" height="58" viewBox="0 0 64 64"><ellipse cx="32" cy="38" rx="29" ry="11" fill="none" stroke="#2E9E6A" stroke-width="3" transform="rotate(-18 32 38)"/>' +
  '<rect x="21" y="6" width="22" height="40" rx="4" fill="#fff" stroke="#0E5A3C" stroke-width="3.5"/><rect x="25" y="11" width="14" height="27" rx="1" fill="#DDF3E2"/>' +
  '<circle cx="32" cy="42" r="1.8" fill="#0E5A3C"/></svg>';
const BUYER = '<svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4.2" fill="#0E5A3C"/><path d="M3.5 21c0-4.6 3.8-7.6 8.5-7.6s8.5 3 8.5 7.6z" fill="#0E5A3C"/></svg>';
const CSS = `
  @page { size: A4; margin: 9mm; }
  * { box-sizing: border-box; }
  body { font-family: Helvetica, Arial, sans-serif; font-size: 11.5px; color: #14213D; margin: 0; }
  .page { border: 1.5px solid #0E5A3C; border-radius: 8px; overflow: hidden; }
  .head { display: flex; align-items: center; background: linear-gradient(90deg, #DDF3E2 0%, #F4FBF7 55%, #fff 100%); padding: 10px 14px; }
  .logo { padding-right: 12px; margin-right: 12px; border-right: 1.5px solid #9CC9B2; }
  .shop h1 { font-size: 26px; margin: 0; color: #0E3B2C; }
  .shop div { font-size: 12.5px; margin-top: 2px; }
  .ribbon { margin-left: auto; background: #0E5A3C; color: #fff; font-weight: bold; font-size: 20px; letter-spacing: 1px; padding: 9px 20px 9px 28px;
    clip-path: polygon(12% 0, 100% 0, 100% 100%, 0 100%); white-space: nowrap; }
  .meta { display: flex; border-top: 1px solid #9CC9B2; border-bottom: 1px solid #9CC9B2; }
  .meta > div { padding: 7px 14px; }
  .meta .g { flex: 1.4; border-right: 1px solid #9CC9B2; }
  .meta .n { flex: 1; border-right: 1px solid #9CC9B2; display: flex; align-items: center; }
  .meta .d { flex: 0.9; display: flex; align-items: center; }
  .meta .k { display: inline-block; min-width: 92px; font-weight: bold; }
  .buyer { display: flex; margin: 10px 12px; border: 1px solid #0E5A3C; border-radius: 6px; overflow: hidden; }
  .buyer .tab { background: #DDF3E2; display: flex; align-items: center; gap: 8px; padding: 8px 18px 8px 14px; font-size: 17px; font-weight: bold;
    color: #0E3B2C; clip-path: polygon(0 0, 88% 0, 100% 50%, 88% 100%, 0 100%); min-width: 135px; }
  .buyer .who { flex: 1; padding: 6px 14px; }
  .buyer .who div { padding: 3px 0; border-bottom: 1px solid #DCE5DF; } .buyer .who div:last-child { border-bottom: 0; }
  .buyer .who span { display: inline-block; width: 70px; color: #3D4756; }
  table { width: 100%; border-collapse: collapse; }
  .items { margin: 0 12px; width: calc(100% - 24px); border: 1px solid #0E5A3C; }
  .items th { background: #0E5A3C; color: #fff; padding: 7px 6px; font-size: 12.5px; }
  .items td { padding: 7px 8px; border-right: 1px solid #9CC9B2; border-bottom: 1px solid #DCE5DF; vertical-align: top; }
  .items td:last-child { border-right: 0; }
  .lower { display: flex; gap: 10px; margin: 12px 12px 0; align-items: flex-start; }
  .gst { flex: 1.9; border: 1px solid #9CC9B2; }
  .gst th { background: #DDF3E2; color: #0E3B2C; padding: 6px 4px; font-size: 11.5px; border-right: 1px solid #9CC9B2; }
  .gst td { padding: 6px; border-right: 1px solid #9CC9B2; border-top: 1px solid #DCE5DF; }
  .sum { flex: 1; border: 1px solid #9CC9B2; }
  .sum td { padding: 5px 10px; border-top: 1px solid #DCE5DF; font-weight: bold; }
  .sum td:first-child { background: #E2F1EB; }
  .sum .net td { background: #0E5A3C; color: #fff; font-size: 15px; }
  .words { margin: 8px 12px 0; } .words b { color: #0E3B2C; }
  .terms { margin: 6px 12px 0; border-top: 1px solid #DCE5DF; }
  .terms div { padding: 4px 0; border-bottom: 1px solid #DCE5DF; }
  .sign { display: flex; margin: 12px; background: linear-gradient(90deg, #E2F1EB, #F4FBF7); border-radius: 8px; padding: 12px 0 10px; }
  .sign > div { flex: 1; text-align: center; padding: 0 20px; } .sign > div:first-child { border-right: 1.5px solid #9CC9B2; }
  .sign .line { border-top: 1px solid #14213D; margin: 34px 30px 4px; }
  .sign .for { font-weight: bold; color: #0E3B2C; font-size: 13px; }
  .c { text-align: center; } .r { text-align: right; } small { color: #3D4756; } .tot td { font-weight: bold; }
`;

// The tax invoice (A4, green format). Prices are GST-inclusive: Rate is the price per unit, Amount the taxable value.
// The customer's name is printed under "Customer Signature".
export function invoiceHtml(inv, lines, shop, cust) {
  const t = calc(lines.map(l => ({ ...l })), 'amt', inv.discount, !!inv.inter_state);
  const inter = !!inv.inter_state;
  const dt = new Date(inv.date);
  const date = Number.isNaN(dt.getTime()) ? '' : `${p2(dt.getDate())}-${p2(dt.getMonth() + 1)}-${dt.getFullYear()}`;
  const code = String(shop.state_code || (shop.gstin || '').slice(0, 2) || '').padStart(2, '0');
  const state = STATES[code] ? ` &ndash; ${esc(STATES[code].toUpperCase())}` : '';

  const rows = t.lines.map((l, i) => {
    const ids = [l.imei && `IMEI 1: ${esc(l.imei)}`, l.imei2 && `IMEI 2: ${esc(l.imei2)}`, l.serial && `S/N: ${esc(l.serial)}`].filter(Boolean).join(' &nbsp;|&nbsp; ');
    return `<tr><td class="c">${i + 1}</td><td><b>${esc(l.name)}</b>${ids ? `<br><small>${ids}</small>` : ''}</td>` +
      `<td class="c">${l.qty}</td><td class="r">${money(l.price)}</td><td class="r">${money(l.taxableValue)}</td></tr>`;
  }).join('');

  // GST details: one row per GST rate
  const byRate = {};
  for (const l of t.lines) {
    const k = Number(l.gst_rate) || 0;
    byRate[k] = byRate[k] || { taxable: 0, tax: 0 };
    byRate[k].taxable += l.taxableValue;
    byRate[k].tax += l.tax;
  }
  const rates = Object.keys(byRate).map(Number).sort((a, b) => a - b);
  const gstHead = inter
    ? '<tr><th>Sl.No.</th><th>GST Details</th><th>Sales (&#8377;)</th><th>IGST %</th><th>IGST (&#8377;)</th></tr>'
    : '<tr><th>Sl.No.</th><th>GST Details</th><th>Sales (&#8377;)</th><th>CGST %</th><th>CGST (&#8377;)</th><th>SGST %</th><th>SGST (&#8377;)</th></tr>';
  const gstRows = rates.map((rt, i) => {
    const g = byRate[rt];
    const first = `<tr><td class="c">${i + 1}</td><td class="c"><b>GST ${rt}%</b></td><td class="r">${money(g.taxable)}</td>`;
    return inter
      ? `${first}<td class="c">${rt}</td><td class="r">${money(g.tax)}</td></tr>`
      : `${first}<td class="c">${rt / 2}</td><td class="r">${money(g.tax / 2)}</td><td class="c">${rt / 2}</td><td class="r">${money(g.tax / 2)}</td></tr>`;
  }).join('');
  const gstTotal = inter
    ? `<tr class="tot"><td></td><td class="c">Total</td><td class="r">${money(t.taxable)}</td><td></td><td class="r">${money(t.igst)}</td></tr>`
    : `<tr class="tot"><td></td><td class="c">Total</td><td class="r">${money(t.taxable)}</td><td></td><td class="r">${money(t.cgst)}</td><td></td><td class="r">${money(t.sgst)}</td></tr>`;
  const addRows = inter
    ? `<tr><td>ADD : IGST</td><td class="r">${money(t.igst)}</td></tr>`
    : `<tr><td>ADD : CGST</td><td class="r">${money(t.cgst)}</td></tr><tr><td>ADD : SGST</td><td class="r">${money(t.sgst)}</td></tr>`;
  const terms = String(shop.terms || '').split(/\r?\n|(?<=\.)\s+(?=[A-Z])/).map(x => x.trim()).filter(Boolean);

  return `<html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div class="page">
    <div class="head">
      <div class="logo">${LOGO}</div>
      <div class="shop"><h1>${esc(shop.name)}</h1><div>${esc(shop.address)}</div>${shop.phone ? `<div>Phone: ${esc(shop.phone)}</div>` : ''}</div>
      <div class="ribbon">TAX INVOICE</div>
    </div>
    <div class="meta">
      <div class="g"><div><span class="k">GSTIN</span>: &nbsp;${esc(shop.gstin) || '-'}</div><div><span class="k">STATE CODE</span>: &nbsp;${esc(code)}${state}</div></div>
      <div class="n"><span><b>Invoice No</b> : &nbsp;${esc(inv.number)}</span></div>
      <div class="d"><span><b>Date</b> : &nbsp;${date}</span></div>
    </div>
    <div class="buyer">
      <div class="tab">${BUYER} Buyer</div>
      <div class="who">
        <div><span>Name</span>: &nbsp;${esc(cust.name)}</div>
        ${cust.address ? `<div><span>Address</span>: &nbsp;${esc(cust.address)}</div>` : ''}
        <div><span>Mobile</span>: &nbsp;${esc(cust.mobile)}</div>
      </div>
    </div>
    <table class="items">
      <tr><th style="width:8%">Sl.No.</th><th>Description</th><th style="width:9%">Qty</th><th style="width:16%">Rate (&#8377;)</th><th style="width:16%">Amount (&#8377;)</th></tr>
      ${rows}
    </table>
    <div class="lower">
      <table class="gst">${gstHead}${gstRows}${gstTotal}</table>
      <table class="sum">
        ${addRows}
        <tr><td>LESS : Round off</td><td class="r">${t.roundOff ? money(t.roundOff) : '&ndash;'}</td></tr>
        <tr class="net"><td>Net Value (&#8377;)</td><td class="r">${money(t.total)}</td></tr>
      </table>
    </div>
    <div class="words"><b>Amount in words:</b> ${amountInWords(t.total)}${inv.pay_mode ? ` &nbsp;|&nbsp; <b>Payment:</b> ${esc(inv.pay_mode)}` : ''}</div>
    <div class="terms">${terms.map((x, i) => `<div>${i + 1}. ${esc(x)}</div>`).join('')}</div>
    <div class="sign">
      <div><div>Goods received in good working condition</div><div class="line"></div><div><b>Customer Signature</b></div><div>${esc(cust.name)}</div></div>
      <div><div class="for">FOR ${esc(String(shop.name || '').toUpperCase())}</div><div class="line"></div><div><b>Authorised Signature</b></div></div>
    </div>
  </div></body></html>`;
}

export async function loadInvoice(id) {
  const d = await db();
  const inv = await d.getFirstAsync('SELECT * FROM invoices WHERE id=?', [id]);
  const lines = await d.getAllAsync('SELECT * FROM invoice_lines WHERE invoice_id=?', [id]);
  return { inv, lines, shop: JSON.parse(inv.shop_json), cust: JSON.parse(inv.customer_json) };
}
export async function printInvoice(id) {
  const { inv, lines, shop, cust } = await loadInvoice(id);
  await RNPrint.print({ html: invoiceHtml(inv, lines, shop, cust), jobName: `Invoice ${inv.number}` });
}
// The invoice as an A4 PDF file in the app's cache: { url, name, number }
export async function invoicePdf(id) {
  const { inv, lines, shop, cust } = await loadInvoice(id);
  const name = `Invoice-${inv.number.replace(/[^A-Za-z0-9]+/g, '-')}`;
  const { filePath } = await generatePDF({ html: invoiceHtml(inv, lines, shop, cust), fileName: name, width: 595, height: 842 });
  return { url: filePath.startsWith('file://') ? filePath : `file://${filePath}`, name, number: inv.number };
}
export async function shareInvoicePdf(id) {
  const { url, number } = await invoicePdf(id);
  await Share.open({ url, type: 'application/pdf', title: `Invoice ${number}`, failOnCancel: false });
}
// Download: Android's "Save as" screen (Downloads by default). Returns false if the user cancelled.
export async function downloadInvoicePdf(id) {
  const { url, name } = await invoicePdf(id);
  try {
    const [res] = await saveDocuments({ sourceUris: [url], fileName: `${name}.pdf`, mimeType: 'application/pdf' });
    if (res && res.error) throw new Error(res.error);
    return true;
  } catch (e) {
    if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) return false;
    throw e;
  }
}
