import RNPrint from 'react-native-print';
import { generatePDF } from 'react-native-html-to-pdf';
import Share from 'react-native-share';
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

export function invoiceHtml(inv, lines, shop, cust) {
  const t = calc(lines.map(l => ({ ...l })), 'amt', inv.discount, !!inv.inter_state);
  const date = new Date(inv.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const rows = t.lines.map((l, i) => `<tr>
    <td>${i + 1}</td>
    <td>${esc(l.name)}${l.imei ? `<br><small>IMEI 1: ${esc(l.imei)}${l.imei2 ? ` &nbsp;|&nbsp; IMEI 2: ${esc(l.imei2)}` : ''}</small>` : ''}${l.serial ? `<br><small>S/N: ${esc(l.serial)}</small>` : ''}</td>
    <td>${esc(l.hsn)}</td><td class="r">${l.qty}</td><td class="r">${money(l.taxableValue / l.qty)}</td>
    <td class="r">${l.gst_rate}%</td><td class="r">${money(l.net)}</td></tr>`).join('');
  const taxRows = inv.inter_state
    ? `<tr><td>IGST</td><td class="r">${money(t.igst)}</td></tr>`
    : `<tr><td>CGST</td><td class="r">${money(t.cgst)}</td></tr><tr><td>SGST</td><td class="r">${money(t.sgst)}</td></tr>`;
  return `<html><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 14mm; }
    body { font-family: Helvetica, Arial, sans-serif; font-size: 11px; color: #111; }
    h1 { font-size: 20px; margin: 0 0 2px; } h2 { font-size: 14px; letter-spacing: 1px; text-align: center; margin: 10px 0; }
    .box { border: 1px solid #333; padding: 8px; } .row { display: flex; gap: 10px; } .row > div { flex: 1; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #333; padding: 5px 6px; vertical-align: top; text-align: left; } th { background: #eee; }
    .r { text-align: right; } small { color: #444; } .tot td { font-weight: bold; }
    .sum { width: 55%; margin-left: auto; } .foot { margin-top: 28px; display: flex; justify-content: space-between; }
  </style></head><body>
    <div class="box"><h1>${esc(shop.name)}</h1>${esc(shop.address)}<br>Phone: ${esc(shop.phone)}<br><b>GSTIN: ${esc(shop.gstin) || '-'}</b></div>
    <h2>TAX INVOICE</h2>
    <div class="row">
      <div class="box"><b>Billed to</b><br>${esc(cust.name)}<br>${esc(cust.address)}<br>Mobile: ${esc(cust.mobile)}${cust.gstin ? `<br>GSTIN: ${esc(cust.gstin)}` : ''}</div>
      <div class="box">Invoice no: <b>${esc(inv.number)}</b><br>Date: ${date}<br>Payment: ${esc(inv.pay_mode)}<br>Supply: ${inv.inter_state ? 'Inter-state' : 'Intra-state'}</div>
    </div>
    <table><tr><th>#</th><th>Description</th><th>HSN</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">GST</th><th class="r">Amount</th></tr>${rows}</table>
    <table class="sum">
      <tr><td>Gross (incl. GST)</td><td class="r">${money(t.gross)}</td></tr>
      ${t.disc ? `<tr><td>Discount</td><td class="r">- ${money(t.disc)}</td></tr>` : ''}
      <tr><td>Taxable value</td><td class="r">${money(t.taxable)}</td></tr>${taxRows}
      ${t.roundOff ? `<tr><td>Round off</td><td class="r">${money(t.roundOff)}</td></tr>` : ''}
      <tr class="tot"><td>Total</td><td class="r">Rs. ${money(t.total)}</td></tr>
    </table>
    <p><b>Amount in words:</b> ${amountInWords(t.total)}</p>
    <p><small>${esc(shop.terms)}</small></p>
    <div class="foot"><div>Customer signature</div><div>For ${esc(shop.name)}<br><br>Authorised signatory</div></div>
  </body></html>`;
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
export async function shareInvoicePdf(id) {
  const { inv, lines, shop, cust } = await loadInvoice(id);
  const { filePath } = await generatePDF({
    html: invoiceHtml(inv, lines, shop, cust),
    fileName: `Invoice-${inv.number.replace(/[^A-Za-z0-9]+/g, '-')}`,
    width: 595, height: 842,
  });
  const url = filePath.startsWith('file://') ? filePath : `file://${filePath}`;
  await Share.open({ url, type: 'application/pdf', title: `Invoice ${inv.number}`, failOnCancel: false });
}
