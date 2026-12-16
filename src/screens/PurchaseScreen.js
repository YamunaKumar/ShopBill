import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, useWindowDimensions, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, addPurchaseItems, createPurchase, deletePurchase, deletePurchaseItems, findPhoneByImei, findProductByEan, hsnForType, phoneAddedText } from '../db';
import { fmtDate, fmtShowDate, parseDate } from '../dt';
import { money } from '../invoice';
import { CATEGORIES, DEFAULT_SUB, INCH_OPTIONS, RAM_OPTIONS, STORAGE_OPTIONS, catLabel, guessInch, isUnit, itemTypeOf, validEan } from '../catalog';
import { TrashIcon } from '../ImportGroup';
import InvoiceItemPopup from '../InvoiceItemPopup';
import SubcatChips from '../SubcatChips';
import { Badge, Chevron, G, GSection, Tile } from '../InvoiceUI';
import Scanner from '../Scanner';
import OcrScanner from '../OcrScanner';
import ShopPicker from '../ShopPicker';
import { pickPdf, readInvoiceRows, parseInvoiceRows } from '../pdfImport';
import { itemText as logItem, logAct } from '../activityLog';
import { useShop } from '../useShop';
import { isStaff } from '../sync';
import FontIcon from '../FontIcon';
import { D } from '../Menu';
import { useSubPageBack } from '../SubPageBack';
import { FBox, FChips, fm } from '../FormUI';
import { Btn, Chip, DateTimeField, ClearX, Dropdown, Field, ScanIconButton, Segmented, cleanAmount, s, C, titleCase } from '../ui';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const blankLine = { ean: '', category: 'phone', subcategory: DEFAULT_SUB, name: '', brand: '', color: '', storage: '', ram: '', inch: '', imei: '', imei2: '', serial: '',
  hsn: '85171300', gst_rate: '18', rate: '', disc: '', price: '', mrp: '', qty: '1' };
// every invoice row gets its own id (kept when rows are removed or edited) and a group. Rows of the same group are
// listed together and edited on one screen (several units = the IMEI / serial list inside). Phones with an IMEI 1 and
// TVs with a serial number group by all their details except the IMEI / serial (Yamuna, 2026-12-15): type, brand,
// model, colour, memory, RAM, inch, purchase and selling price; so 3 identical phones are one item with 3 IMEIs.
// Other items group by the description and EAN on the invoice.
let uidSeq = 0;
const unitGroup = r => {
  const id = r.category === 'phone' ? String(r.imei || '').trim() : r.category === 'tv' ? String(r.serial || '').trim() : '';
  if (!id) return '';
  const t = v => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
  const n = v => String(Math.round((Number(v) || 0) * 100) / 100);
  return ['unit', r.category, t(r.brand), t(r.name), t(r.color), t(r.storage), t(r.ram), t(r.inch), n(r.rate), n(r.price || r.rate)].join('|');
};
const withIds = r => ({ ...r, uid: ++uidSeq, group: unitGroup(r) || r.group || `${r.name}|${r.ean || ''}` });
const blankHead = { supplierName: '', gstin: '', address: '', phone: '', invoiceNo: '', irn: '', total: '' };
// Invoice typed by hand (Yamuna, 2026-12-12): a random number is filled in, e.g. MAN-261212-4821
// (MAN = manual, the date, 4 random digits). It can be changed to the real supplier invoice number.
const randomInvoiceNo = () => {
  const t = new Date(), p = n => String(n).padStart(2, '0');
  return `MAN-${String(t.getFullYear()).slice(2)}${p(t.getMonth() + 1)}${p(t.getDate())}-${Math.floor(1000 + Math.random() * 9000)}`;
};

// Totals of invoice rows (rates include GST; rate / qty can still be text being typed)
const rowTotals = rs => {
  let gross = 0, taxable = 0;
  for (const r of rs) { const net = (Number(r.rate) || 0) * (Number(r.qty) || 0) - (Number(r.disc) || 0); gross += net; taxable += net / (1 + (Number(r.gst_rate) || 0) / 100); }
  const total = Math.round(gross), tax = gross - taxable;
  return { gross, taxable, tax, total, round: total - gross };
};

// Supplier (purchase) invoices. The purchase date is the main date of the invoice and becomes the purchase date of every stock item.
// the dark total bar fixed at the bottom of the page (the Stock page "Total Stock Value" bar, 2026-12-16);
// the screen has 13 px padding (s.screen), so the bar pulls itself out to the edges
const TotalBar = ({ label, sub, value }) => (
  <View style={pg.totalBar}>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={pg.totalLabel}>{label}</Text>
      {!!sub && <Text style={pg.totalSmall} numberOfLines={1}>{sub}</Text>}
    </View>
    <Text style={pg.totalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{'\u20B9'}{money(value)}</Text>
  </View>
);

export default function PurchaseScreen() {
  const { shops, activeId, shop, pick, reload } = useShop();
  const [list, setList] = useState([]);
  const [adding, setAdding] = useState(false);
  const [h, setH] = useState(blankHead);
  const [pdate, setPdate] = useState(fmtDate());
  const [rows, setRows] = useState([]);
  const [ln, setLn] = useState(blankLine);
  const [scan, setScan] = useState(null);
  const [ocr, setOcr] = useState(null); // label photo scan: 'all' (whole box label) | 'imei' | 'imei2' | 'serial' (that field only) | null
  const [saving, setSaving] = useState(false);
  const [eanMsg, setEanMsg] = useState('');
  const [found, setFound] = useState(null); // product matched by EAN
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(false); // the form was filled from a PDF
  const [importNote, setImportNote] = useState([]); // things to check on the imported invoice
  const [hideEntry, setHideEntry] = useState(false); // form opened from Import: show only the imported items
  const [entryPage, setEntryPage] = useState(false); // the "Add items by hand" page is open
  const [addedHere, setAddedHere] = useState([]);    // uids of the items added on that page (listed at its top)
  const [invBuyer, setInvBuyer] = useState(null); // "Bill to" on the imported invoice: { name, gstin, address }
  const [importInfo, setImportInfo] = useState(''); // notes that are not problems (service charges left out)
  const [knownSup, setKnownSup] = useState(null); // the invoice's supplier is already saved: shown read-only
  const [editSup, setEditSup] = useState(false); // Supplier Information open for editing
  const [editInv, setEditInv] = useState(false); // Invoice Information open for editing
  const [editShop, setEditShop] = useState(false); // shop picker shown
  // phones (< 600 px): ✎ on the supplier / invoice / shop line opens a popup instead of a section (Yamuna, 2026-12-15)
  const phone = useWindowDimensions().width < 600;
  const [view, setView] = useState(null); // a saved invoice opened from the list: { p, shop }
  const [savedRows, setSavedRows] = useState({}); // purchase id -> its saved items, as invoice rows
  const [openGst, setOpenGst] = useState(null); // supplier GSTIN groups opened in the list: { gstin: true }; null = only the first
  const [findQ, setFindQ] = useState('');       // list search: invoice no, supplier name or GSTIN (2026-12-13)
  const [findShop, setFindShop] = useState('all'); // list shop combo
  const [listItem, setListItem] = useState(null); // a product tapped in the list: { pid: purchase id, key: product group }
  const [openGroup, setOpenGroup] = useState(null); // the group of items being edited
  // + on a saved invoice (Yamuna, 2026-12-15): more items for the same supplier and shop.
  // { supId, shop, invoices: that supplier's saved invoices for that shop, target: an invoice id or 'new' }
  const [addTo, setAddTo] = useState(null);
  // the supplier's name tapped in the list (Yamuna, 2026-12-15): one page with all that supplier's invoices and items.
  // supPage = { supId, name, gstin }; supGroup = 'invoice' | 'category' | 'items'; supOpen = sections opened (null = the first)
  const [supPage, setSupPage] = useState(null);
  const [supGroup, setSupGroup] = useState('invoice');
  const [supQ, setSupQ] = useState('');
  const [supShop, setSupShop] = useState('all');
  const [supOpen, setSupOpen] = useState(null);
  const [invShut, setInvShut] = useState({}); // saved list: invoice cards folded { purchase id: true }
  const lastRows = useRef(null); // what was read from the PDF, to read it again after products are added
  const hsnFix = useRef({}); // HSNs corrected in "Add product details": { lineKey: hsn }

  const load = useCallback(async () => {
    const d = await db();
    setList(await d.getAllAsync(
      `SELECT p.*, s.name AS sname, s.gstin AS sgstin, s.address AS saddress, s.phone AS sphone, sh.name AS shop_name FROM purchases p
       LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN shops sh ON sh.id=p.shop_id ORDER BY p.purchase_date DESC, p.id DESC LIMIT 200`));
    // the items of those invoices, as they are in stock now (names, IMEIs and selling prices may have been filled in later)
    const lines = await d.getAllAsync(
      `SELECT pl.id AS pl_id, pl.purchase_id, pl.qty, pl.rate, pl.disc, pl.name AS pl_name, pl.category, pl.subcategory,
         i.id AS inv_id, i.name, i.brand, i.color, i.storage, i.ram, i.inch, i.imei, i.imei2, i.serial, i.price, i.hsn, i.gst_rate,
         pr.ean, pr.article_no, pr.manufacturer
       FROM purchase_lines pl LEFT JOIN inventory i ON i.id=pl.inventory_id LEFT JOIN products pr ON pr.id=i.product_id
       WHERE pl.purchase_id IN (SELECT id FROM purchases ORDER BY purchase_date DESC, id DESC LIMIT 200) ORDER BY pl.id`);
    const byInv = {};
    for (const l of lines) {
      const name = l.name || l.pl_name;
      (byInv[l.purchase_id] = byInv[l.purchase_id] || []).push({
        uid: `s${l.pl_id}`, group: unitGroup(l) || `${l.pl_name}|${l.ean || ''}`, inv_id: l.inv_id, saved: true,
        name, category: l.category, subcategory: l.subcategory, brand: l.brand, color: l.color, storage: l.storage, ram: l.ram,
        inch: l.inch, imei: l.imei || '', imei2: l.imei2 || '', serial: l.serial || '', manufacturer: l.manufacturer,
        ean: l.ean, article_no: l.article_no, hsn: l.hsn, gst_rate: l.gst_rate,
        qty: l.qty, rate: String(l.rate), disc: l.disc || 0, price: String(l.price || l.rate),
      });
    }
    setSavedRows(byInv);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // the supplier GSTIN identifies the supplier: fill the rest in for a known one
  const onGstin = async v => {
    const g = v.toUpperCase().replace(/\s/g, '').slice(0, 15);
    setH(x => ({ ...x, gstin: g }));
    if (g.length === 15) {
      const d = await db();
      const sup = await d.getFirstAsync('SELECT * FROM suppliers WHERE gstin=?', [g]);
      if (sup) setH(x => ({ ...x, gstin: g, supplierName: sup.name || '', address: sup.address || '', phone: sup.phone || '' }));
    }
  };

  const setHead = k => v => setH(x => ({ ...x, [k]: v }));
  const startHand = () => { setH(x => ({ ...x, invoiceNo: x.invoiceNo || randomInvoiceNo() })); setAdding(true); };
  const setL = k => v => setLn(x => ({ ...x, [k]: v }));
  // the selling price starts as the purchase rate (incl. GST) and follows it until it is typed
  // a new purchase price is also the selling price (change it after), unless the selling price came from the box MRP
  const setLRate = raw => { const v = cleanAmount(raw); setLn(x => ({ ...x, rate: v, price: x.priceFixed ? x.price : v })); };
  const setLPrice = v => setLn(x => ({ ...x, price: cleanAmount(v), priceTyped: true }));
  const isPhone = ln.category === 'phone';
  const isTv = ln.category === 'tv';
  // phones: qty 1, one per IMEI. TVs: qty 1 per serial number when one is typed, otherwise qty is editable
  const oneEach = isPhone || (isTv && !!ln.serial.trim());
  const applyType = async (c, sb) => {
    const h = await hsnForType(itemTypeOf(c, sb));
    setLn(x => (h ? { ...x, hsn: h.hsn, gst_rate: String(h.gst_rate) } : x));
  };
  const onEan = async v => {
    const e = v.replace(/\D/g, '').slice(0, 13);
    setLn(x => ({ ...x, ean: e })); setEanMsg(''); setFound(null);
    if (e.length < 8) return;
    const pr = await findProductByEan(e);
    if (!pr) return setEanMsg('New product: it will be added to the Product table when you save the invoice.');
    setFound(pr);
    setLn(x => ({ ...x, ean: e, category: pr.category || 'phone', subcategory: pr.subcategory || DEFAULT_SUB,
      name: pr.model || x.name, brand: pr.brand || '', color: pr.color || '', ram: pr.ram || '', storage: pr.storage || '',
      hsn: pr.hsn || x.hsn, gst_rate: String(pr.gst_rate ?? x.gst_rate) }));
    setEanMsg(`Product found: ${pr.model}. Details filled in.`);
  };
  const switchCat = c => {
    setLn(x => (c === 'accessory' ? { ...x, category: c, imei: '', imei2: '', ram: '', storage: '' }
      : c === 'tv' ? { ...x, category: c, imei: '', imei2: '', ram: '', storage: '', qty: '1' }
        : { ...x, category: c, qty: '1' }));
    applyType(c, DEFAULT_SUB);
  };

  const formShop = (addTo && addTo.shop) || shop; // the shop the items go to
  const shopGst = formShop && formShop.gstin;
  const inter = !!(shopGst && h.gstin.length >= 2 && h.gstin.slice(0, 2) !== shopGst.slice(0, 2));
  const totals = useMemo(() => rowTotals(rows), [rows]);

  const pushLine = () => {
    const rate = Number(ln.rate), qty = oneEach ? 1 : parseInt(ln.qty, 10), i1 = ln.imei.trim(), i2 = ln.imei2.trim();
    const row = withIds({ ...ln, name: ln.name.trim(), rate, qty, imei: i1, imei2: i2, serial: ln.serial.trim(),
      subcategory: ln.category === 'accessory' ? ln.subcategory : null, gst_rate: Number(ln.gst_rate) || 0, price: String(Number(ln.price) || rate),
      // typed by hand = already checked and complete: shown as "Saved 1 of 1" (only imported PDF lines wait for a check)
      priceTyped: true, disc: Number(ln.disc) || 0, saved: true });
    setRows(r => [...r, row]); setAddedHere(a => [...a, row.uid]);
    setLn({ ...blankLine, category: ln.category, subcategory: ln.subcategory, hsn: ln.hsn, gst_rate: ln.gst_rate });
    setEanMsg(''); setFound(null);
  };
  // box label read: fill what was found (IMEI 1 / 2, model, brand, colour, RAM, storage, MRP); everything stays editable
  const onOcr = (p, text) => {
    const mode = ocr;
    setOcr(null);
    // the scan icon in the list search box: the IMEI / serial read from the label goes into the search
    if (mode === 'search') {
      const v = p && (p.imei || p.imei2 || p.serial);
      if (!v) return Alert.alert('No IMEI or serial found', `${text ? 'Text was read, but' : 'No text was read, so'} no IMEI or serial number was found. Take the photo again closer, or type it.`);
      setFindQ(v);
      return undefined;
    }
    // the Scan button next to IMEI 1 / IMEI 2 / Serial no: only that field
    if (mode && mode !== 'all') {
      const v = p && p[mode];
      const label = { imei: 'IMEI 1', imei2: 'IMEI 2', serial: 'Serial no' }[mode];
      if (!v) return Alert.alert(`No ${label} found`, `${text ? 'Text was read, but' : 'No text was read, so'} no ${label} was found. Take the photo again closer, or type it.`);
      setL(mode)(v);
      return undefined;
    }
    if (!p) return Alert.alert('Could not read the label', `${text || 'Unknown error'}\n\nTry again in better light, or type the details.`);
    const map = [['imei', 'imei', 'IMEI 1'], ['imei2', 'imei2', 'IMEI 2'], ['name', 'model', 'model'], ['brand', 'brand', 'brand'],
      ['color', 'color', 'colour'], ['ram', 'ram', 'RAM'], ['storage', 'storage', 'storage'], ['mrp', 'mrp', 'purchase price']].filter(([, k]) => p[k]);
    const got = map.map(([, , label]) => label);
    // the price on the box fills the PURCHASE rate only, never the selling price (Yamuna, 2026-12-12)
    setLn(x => ({ ...x, ...Object.fromEntries(map.map(([field, k]) => [field, p[k]])),
      ...(p.mrp ? { mrp: cleanAmount(p.mrp), rate: cleanAmount(p.mrp) } : {}) }));
    if (got.length) Alert.alert('Label read', `Filled: ${got.join(', ')}. Please check them.`);
    else Alert.alert('Nothing recognised', 'No IMEI, model, RAM or storage was found. Try again closer and in better light, or type the details.');
    return undefined;
  };
  // ✕ / Cancel on the by-hand entry: clear what was typed and fold it back to the "Add an item by hand" button
  const openEntry = () => { setLn(x => ({ ...blankLine, category: x.category, subcategory: x.subcategory, hsn: x.hsn, gst_rate: x.gst_rate })); setEanMsg(''); setAddedHere([]); setEntryPage(true); };
  // back to the invoice: the items added are already in "Items on this Invoice"; a half-typed item asks first
  const closeEntry = (force = false) => {
    const typed = !!(ln.name.trim() || ln.imei.trim() || ln.serial.trim() || String(ln.rate).trim());
    if (typed && !force) {
      return Alert.alert('Leave without adding?', 'The item being typed is not added to the invoice yet.', [
        { text: 'No', style: 'cancel' }, { text: 'Yes, leave', style: 'destructive', onPress: () => closeEntry(true) }]);
    }
    setEntryPage(false); setLn(blankLine); setEanMsg(''); setScan(null); setAddedHere([]);
  };
  const openSupPage = g => { setSupPage({ supId: g.items[0].supplier_id, name: g.name, gstin: g.gstin }); setSupGroup('invoice'); setSupQ(''); setSupShop('all'); setSupOpen(null); };
  // "‹ Back" at the top left (and the phone's back button) on the pages inside Supplier invoices (2026-12-15):
  // Add items by hand -> the invoice; the invoice -> the list or the Supplier page (typed items: Yes/No first);
  // the Supplier page -> the list
  const leaveForm = () => {
    if (view || !rows.length) return reset();
    return Alert.alert('Leave without saving?', 'The items on this invoice are not saved yet.', [
      { text: 'No', style: 'cancel' }, { text: 'Yes, leave', style: 'destructive', onPress: reset }]);
  };
  useSubPageBack(adding || !!supPage, () => (entryPage ? closeEntry() : adding ? leaveForm() : setSupPage(null)));
  const addLine = async () => {
    const rate = Number(ln.rate), qty = oneEach ? 1 : parseInt(ln.qty, 10);
    if (!ln.name.trim()) return Alert.alert(isUnit(ln.category) ? 'Enter the model name' : 'Enter the item name');
    if (ln.serial.trim() && rows.some(r => r.serial === ln.serial.trim())) return Alert.alert('This IMEI / serial number is already on this invoice');
    if (!(rate > 0)) return Alert.alert('Enter the purchase price (including tax)');
    if (!(qty >= 1)) return Alert.alert('Quantity must be 1 or more');
    if (Number(ln.disc) < 0 || Number(ln.disc) >= rate * qty) return Alert.alert('Check the discount', 'The discount must be less than the item amount.');
    const i1 = ln.imei.trim(), i2 = ln.imei2.trim();
    // EAN and HSN are optional when typing an item by hand; a typed EAN must still look right
    if (ln.hsn.trim() && !/^\d{4,8}$/.test(ln.hsn.trim())) return Alert.alert('Check the HSN', 'The HSN should be 4 to 8 digits, or leave it empty.');
    if (ln.ean && !validEan(ln.ean)) return Alert.alert('Check the EAN', 'An EAN has 8 to 13 digits (usually 13).');
    if (isPhone && !i1) return Alert.alert('Enter IMEI 1', 'Phones are tracked by IMEI. On the supplier invoice it is usually printed as "Batch".');
    if (i1 && i1 === i2) return Alert.alert('IMEI 1 and IMEI 2 are the same');
    // IMEI 1 is unique: the same phone on this invoice, or already in stock / sold, is refused at once
    const taken = rows.find(r => r.category === 'phone' && [i1, i2].filter(Boolean).some(x => x === r.imei || x === r.imei2));
    if (taken) return Alert.alert('Phone already added', `This phone is already on this invoice.\n\nModel: ${taken.name}\nIMEI 1: ${taken.imei || '-'}${taken.imei2 ? `\nIMEI 2: ${taken.imei2}` : ''}`);
    if (isPhone) {
      const inStock = await findPhoneByImei([i1, i2]);
      if (inStock) return Alert.alert('Phone already added', phoneAddedText(inStock));
    }
    // the invoice HSN differs from the saved product: the user picks
    if (found && found.hsn && ln.hsn && found.hsn !== ln.hsn) {
      return Alert.alert('HSN differs', `This invoice line has HSN ${ln.hsn}, but the saved product has HSN ${found.hsn}.`, [
        { text: `Use ${found.hsn} (saved)`, onPress: () => { ln.hsn = found.hsn; pushLine(); } },
        { text: `Use ${ln.hsn} (invoice)`, onPress: pushLine },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
    pushLine();
  };

  const reset = () => {
    setView(null);
    setEditSup(false); setEditInv(false); setEditShop(false);
    setH(blankHead); setRows([]); setLn(blankLine); setPdate(fmtDate()); setImportNote([]); setHideEntry(false); setEntryPage(false); setAddedHere([]); setInvBuyer(null); setImportInfo('');
    setImported(false); setKnownSup(null); setOpenGroup(null); lastRows.current = null; hsnFix.current = {}; setAdding(false); setAddTo(null);
  };
  // + on a saved invoice: the supplier and shop copied from it, the "Add items by hand" page open. The items go to
  // that invoice (or another saved one of this supplier and shop, or a new invoice), picked under Invoice Information.
  // asNew: + next to the supplier name on the Supplier page = a new invoice for that supplier (Yamuna, 2026-12-15)
  const startAddTo = async (pu, asNew = false) => {
    const d = await db();
    const sup = await d.getFirstAsync('SELECT * FROM suppliers WHERE id=?', [pu.supplier_id]);
    const sh = await d.getFirstAsync('SELECT * FROM shops WHERE id=?', [pu.shop_id]);
    if (!sh) return Alert.alert('Shop not found', 'The shop of this supplier invoice was not found.');
    reset();
    setH({ supplierName: (sup && sup.name) || pu.sname || '', gstin: (sup && sup.gstin) || '', address: (sup && sup.address) || '', phone: (sup && sup.phone) || '',
      invoiceNo: randomInvoiceNo(), irn: '', total: '' });
    setKnownSup(sup); setPdate(fmtDate());
    setAddTo({ supId: pu.supplier_id, shop: sh, target: asNew ? 'new' : pu.id,
      invoices: list.filter(x => x.supplier_id === pu.supplier_id && x.shop_id === pu.shop_id) });
    setAdding(true);
    // + next to the supplier name = the New Supplier Invoice page (Yamuna, 2026-12-15); + on a saved invoice = add items at once
    if (!asNew) openEntry();
  };

  // The invoice's "Bill to" is not one of our shops: add it as a shop (name, GSTIN, address from the invoice) and use it.
  const addShopFromInvoice = async () => {
    if (!invBuyer || !invBuyer.gstin) return;
    const d = await db();
    if (await d.getFirstAsync('SELECT id FROM shops WHERE gstin=?', [invBuyer.gstin])) return;
    const id = (await d.runAsync(
      "INSERT INTO shops(name,address,phone,gstin,state_code,prefix,terms,active) VALUES(?,?,'',?,?,'INV','',0)",
      [invBuyer.name || 'New shop', invBuyer.address || '', invBuyer.gstin, invBuyer.gstin.slice(0, 2)])).lastInsertRowId;
    await reload();
    pick(id);
    setImportNote(n => n.filter(p => !p.includes(invBuyer.gstin)));
    Alert.alert('Shop added', `${invBuyer.name || 'The shop'} (GSTIN ${invBuyer.gstin}) was added. Check its details under Shop. Now tap Save supplier invoice.`);
  };

  // Fill the form from what was read from the PDF. Nothing is saved: the items are checked (amounts can be
  // edited) and saved with "Save supplier invoice". Run again after products are added on this page.
  const applyImport = async readRows => {
    const d = await db();
    const r = await parseInvoiceRows(readRows, d, hsnFix.current);
    // products saved without EAN / Article No. that this invoice matched by HSN + model: fill their codes in now
    // (only empty ones), so the next invoice finds them by barcode
    const filled = [];
    for (const u of r.productUpdates) {
      await d.runAsync("UPDATE products SET ean=COALESCE(NULLIF(ean,''),?), article_no=COALESCE(NULLIF(article_no,''),?) WHERE id=?",
        [u.ean || null, u.article_no || null, u.id]);
      filled.push(`${u.model}: ${[u.ean && `EAN ${u.ean}`, u.article_no && `Article No. ${u.article_no}`].filter(Boolean).join(', ')}`);
    }
    const allShops = await d.getAllAsync('SELECT * FROM shops');
    const target = allShops.find(x => x.gstin && x.gstin === r.buyerGstin) || shop;
    const known = r.supplierGstin ? await d.getFirstAsync('SELECT * FROM suppliers WHERE gstin=?', [r.supplierGstin]) : null;
    const supplier = {
      name: (known && known.name) || r.supplierName, gstin: r.supplierGstin,
      address: (known && known.address) || r.supplierAddress, phone: (known && known.phone) || '',
    };
    const when = r.date ? new Date(r.date) : new Date();
    // invoice date and its printed time; if no time is printed, the time of import
    if (r.date && !r.date.hasTime) { const now = new Date(); when.setHours(now.getHours(), now.getMinutes(), 0, 0); }
    // service charges (convenience fee, freight) are not stock: the items are checked against the total without them
    const chargeNote = r.charges.length
      ? `${r.charges.map(c => `${c.name} ₹ ${money(c.amount)}`).join(', ')} is a service charge: not added to stock or to this purchase total.` : '';
    const problems = [...r.problems];
    if (!supplier.name) problems.push('Could not read the supplier name.');
    if (target && target.id !== (shop && shop.id)) pick(target.id);
    setKnownSup(known);
    setH({ supplierName: supplier.name, gstin: supplier.gstin, address: supplier.address, phone: supplier.phone,
      invoiceNo: r.invoiceNo, irn: r.irn, total: r.goodsTotal ? String(r.goodsTotal) : '' });
    setInvBuyer({ name: r.buyerName, gstin: r.buyerGstin, address: r.buyerAddress });
    setImportInfo([chargeNote, filled.length ? `Barcode added to your Products list from this invoice: ${filled.join('; ')}.` : ''].filter(Boolean).join('\n'));
    // amounts rounded to paise for editing; the total check allows Rs. 1
    // the selling price starts as the purchase rate (incl. GST) and can be changed. A phone's IMEI 1 read from the
    // PDF is locked (imeiLocked); IMEI 2 and the serial number are typed on the item screen.
    setRows(r.lines.map(l => { const rate = String(Math.round(l.rate * 100) / 100); return withIds({ ...l, rate, price: l.price ? String(l.price) : rate, imeiLocked: l.category === 'phone' && !!l.imei,
      inch: l.category === 'tv' ? guessInch(l.name) : '' }); }));
    setPdate(fmtDate(when));
    setImportNote(problems);
    setImported(true);
    setHideEntry(true);
    setAdding(true);
  };

  const importPdf = async () => {
    if (importing) return;
    let uri;
    try { uri = await pickPdf(); } catch (e) { return Alert.alert('Could not open the file', String(e.message)); }
    if (!uri) return;
    setImporting(true);
    try {
      hsnFix.current = {};
      setOpenGroup(null);
      lastRows.current = await readInvoiceRows(uri);
      await applyImport(lastRows.current);
    } catch (e) {
      Alert.alert('Could not read the PDF', String(e.message));
    } finally { setImporting(false); }
  };

  // edit an imported item's amount (rate incl. GST) or selling price before saving
  // Rows by group (one phone per IMEI 1, one TV per serial; others by description + EAN), in invoice order: [[group, [rows]]]
  const groups = useMemo(() => groupRows(rows), [rows]);
  const removeRow = uid => setRows(x => x.filter(r => r.uid !== uid));
  // A saved invoice opened from the list: the same page as an imported one, filled from what was saved
  const openSaved = async pu => {
    const d = await db();
    const sup = await d.getFirstAsync('SELECT * FROM suppliers WHERE id=?', [pu.supplier_id]);
    const sh = await d.getFirstAsync('SELECT * FROM shops WHERE id=?', [pu.shop_id]);
    setView({ p: pu, shop: sh });
    setH({ supplierName: (sup && sup.name) || '', gstin: (sup && sup.gstin) || '', address: (sup && sup.address) || '', phone: (sup && sup.phone) || '',
      invoiceNo: pu.invoice_no || '', irn: pu.irn || '', total: String(pu.total) });
    setPdate(fmtDate(new Date(pu.purchase_date)));
    setRows((savedRows[pu.id] || []).map(r => ({ ...r })));
    setImported(false); setImportNote([]); setImportInfo(''); setInvBuyer(null); setKnownSup(sup);
    setEditSup(false); setEditInv(false); setEditShop(false); setHideEntry(true); setAdding(true);
  };
  // on a saved invoice the item screen's Save writes to stock: names, details, IMEIs, serial numbers, selling price
  const persistPatch = patches => saveToStock(rows, patches, () => patchRows(patches));
  // writes the item screen's changes of saved rows (base) to stock, then reloads the list
  const saveToStock = async (base, patches, after) => {
    const d = await db();
    try {
      await d.withTransactionAsync(async () => {
        for (const [uid, pt] of Object.entries(patches)) {
          const r = base.find(x => String(x.uid) === uid);
          if (!r || !r.inv_id) continue;
          const n = { ...r, ...pt };
          await d.runAsync('UPDATE inventory SET name=?,brand=?,color=?,storage=?,ram=?,inch=?,imei=?,imei2=?,serial=?,price=? WHERE id=?',
            [n.name, n.brand || null, n.color || null, n.storage || null, n.ram || null, n.inch || null, n.imei || null, n.imei2 || null,
             n.serial || null, Number(n.price) || 0, r.inv_id]);
          await d.runAsync('UPDATE purchase_lines SET imei=?, imei2=? WHERE inventory_id=?', [n.imei || null, n.imei2 || null, r.inv_id]);
          if (n.category === 'accessory') { // an item given its accessory type (e.g. Smart Watch) after saving
            await d.runAsync("UPDATE inventory SET category='accessory', subcategory=? WHERE id=?", [n.subcategory || null, r.inv_id]);
            await d.runAsync("UPDATE purchase_lines SET category='accessory', subcategory=? WHERE inventory_id=?", [n.subcategory || null, r.inv_id]);
          }
        }
      });
      for (const [uid, pt] of Object.entries(patches)) {
        const r = base.find(x => String(x.uid) === uid);
        if (!r || !r.inv_id) continue;
        const pu = await d.getFirstAsync('SELECT p.invoice_no FROM purchase_lines pl JOIN purchases p ON p.id=pl.purchase_id WHERE pl.inventory_id=?', [r.inv_id]).catch(() => null);
        await logAct('Supplier invoices', `Edited ${logItem({ ...r, ...pt })}${pu ? ` (supplier invoice ${pu.invoice_no})` : ''}`);
      }
      if (after) after();
      load();
    } catch (e) {
      if (/UNIQUE/i.test(String(e.message))) Alert.alert('Phone already added', 'This IMEI is already added on another phone. IMEI 1 is unique: one phone, one IMEI.');
      else Alert.alert('Could not save', String(e.message));
    }
  };
  // trash on an item of the invoice being entered: all the units of that item (its group) leave this invoice
  const askDeleteGroup = (g, rs) => Alert.alert('Delete item', `Are you sure you want to delete "${rs[0].name}" (${rs.length} item(s)) from this invoice?`, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: () => setRows(x => x.filter(r => r.group !== g)) },
  ]);
  // trash on a saved supplier invoice: the invoice and the stock it added are deleted (refused if any of it was sold)
  const askDeletePurchase = pu => Alert.alert('Delete supplier invoice',
    `Are you sure you want to delete invoice ${pu.invoice_no || '(no number)'}? Its items are taken out of stock too.`, [
      { text: 'No', style: 'cancel' },
      { text: 'Yes', style: 'destructive', onPress: async () => {
        try {
          await deletePurchase(pu.id);
          await logAct('Supplier invoices', `Deleted supplier invoice ${pu.invoice_no || '(no number)'}, ${pu.sname || ''}, Rs. ${pu.total || 0}`);
          reset(); await load();
        } catch (e) { Alert.alert('Cannot delete', String(e.message)); }
      } },
    ]);
  // trash on one product of a saved supplier invoice (Yamuna, 2026-12-15): only those units leave the invoice and
  // stock; the invoice total is worked out again. The only product of the invoice -> delete the whole invoice.
  const askDeleteSavedItem = (pu, rs) => {
    const all = savedRows[pu.id] || [];
    if (rs.length >= all.length) return askDeletePurchase(pu);
    const units = rs.reduce((n, r) => n + (parseInt(r.qty, 10) || 0), 0);
    return Alert.alert('Delete item', `Are you sure you want to delete "${rs[0].name}" (${units} ${units === 1 ? 'unit' : 'units'}) from invoice ${pu.invoice_no || '(no number)'}? It is taken out of stock too.`, [
      { text: 'No', style: 'cancel' },
      { text: 'Yes', style: 'destructive', onPress: async () => {
        try {
          await deletePurchaseItems(pu.id, rs.map(r => Number(String(r.uid).slice(1))));
          for (const r of rs) await logAct('Supplier invoices', `Deleted item from supplier invoice ${pu.invoice_no || '(no number)'}: ${logItem(r)}`);
          await load();
        } catch (e) { Alert.alert('Cannot delete', String(e.message)); }
      } },
    ]);
  };
  // Override Information (phones): { uid: { field: value } } for the phones and details ticked in the popup
  const patchRows = patches => setRows(x => x.map(r => (patches[r.uid] ? { ...r, ...patches[r.uid] } : r)));

  // the items being entered: a problem is shown and true returned
  const rowsProblem = () => {
    if (!rows.length) { Alert.alert('Add at least one item'); return true; }
    const noName = rows.find(r => !(r.name || '').trim());
    if (noName) { Alert.alert('Enter the model name', 'An item on this invoice has no name.'); return true; }
    const noQty = rows.find(r => !(parseInt(r.qty, 10) >= 1));
    if (noQty) { Alert.alert('Check the quantity', `${noQty.name}: the quantity must be 1 or more.`); return true; }
    const bad = rows.find(r => !(Number(r.rate) > 0));
    if (bad) { Alert.alert('Check the amount', `${bad.name}: enter the amount (rate incl. GST).`); return true; }
    return false;
  };
  // selling price left empty: the purchase rate
  const rowLines = () => rows.map(r => ({ ...r, qty: parseInt(r.qty, 10), rate: Number(r.rate) || 0, price: Number(r.price) || Number(r.rate) || 0,
    mrp: Number(r.mrp) || 0, disc: Number(r.disc) || 0 }));
  // + on a saved invoice, an invoice already saved picked: the items are added to it (stock + its totals)
  // + on a saved invoice: name / address / phone changed in the supplier popup go to the saved supplier
  const saveAddToSup = async () => {
    if (!addTo || !addTo.supId || !h.supplierName.trim()) return;
    const d = await db();
    const old = await d.getFirstAsync('SELECT name,address,phone FROM suppliers WHERE id=?', [addTo.supId]);
    const nw = [h.supplierName.trim(), h.address.trim(), h.phone.trim()];
    if (old && (old.name !== nw[0] || (old.address || '') !== nw[1] || (old.phone || '') !== nw[2])) {
      await d.runAsync('UPDATE suppliers SET name=?,address=?,phone=? WHERE id=?', [...nw, addTo.supId]);
      await logAct('Supplier invoices', `Edited supplier ${nw[0]}`);
    }
  };
  const saveAddTo = async target => {
    if (saving || rowsProblem()) return;
    if (!h.supplierName.trim()) return Alert.alert('Enter the supplier name');
    const lines = rowLines(), no = target.invoice_no || '(no number)';
    setSaving(true);
    try {
      await saveAddToSup();
      await addPurchaseItems(target.id, lines);
      await logAct('Supplier invoices', `Added ${lines.length} item(s) to supplier invoice ${no}, ${h.supplierName.trim()}`);
      for (const l of lines) await logAct('Supplier invoices', `Added ${logItem(l)} (supplier invoice ${no})`);
      reset(); await load();
      Alert.alert('Items added', `${lines.length} item(s) were added to invoice ${no} and to stock.`);
    } catch (e) {
      const m = String(e.message);
      Alert.alert(m.startsWith('This phone is already added') ? 'Phone already added' : 'Could not save', m);
    } finally { setSaving(false); }
  };

  const save = async () => {
    if (saving) return;
    const shop = formShop;
    if (!shop) return Alert.alert('Choose a shop');
    if (!shop.gstin) return Alert.alert('Shop GST number missing', 'Add a GST number for this shop under Shop before entering supplier invoices.');
    const iso = parseDate(pdate);
    if (!iso) return Alert.alert('Check the purchase date', 'Use the format YYYY-MM-DD, for example 2026-11-30, or pick it in the calendar.');
    if (!h.supplierName.trim()) return Alert.alert('Enter the supplier name');
    // supplier GSTIN: optional on an invoice typed by hand (left empty = same-state supplier); a typed one must be valid
    if ((imported || h.gstin.trim()) && !GSTIN.test(h.gstin.trim())) {
      return Alert.alert('Check the supplier GST number', `It should be 15 characters, like 33ABCDE1234F1Z5.${imported ? '' : ' Or leave it empty.'}`);
    }
    if (rowsProblem()) return;
    if (imported && invBuyer && invBuyer.gstin && !shops.some(x => x.gstin === invBuyer.gstin)) {
      return Alert.alert('Shop not found', `None of your shops has GSTIN ${invBuyer.gstin}. Tap "Add as a new shop" under Shop, or check the GSTIN under Shop.`);
    }
    if (imported && invBuyer && invBuyer.gstin && shop.gstin !== invBuyer.gstin) {
      return Alert.alert('Check the shop', `The invoice is addressed to GSTIN ${invBuyer.gstin}, but the shop chosen above has ${shop.gstin}.`);
    }
    const lines = rowLines();
    setSaving(true);
    try {
      const invNo = h.invoiceNo.trim() || randomInvoiceNo();
      await saveAddToSup(); // + then "+ New Invoice": the supplier renamed first, so it is still the same supplier
      await createPurchase({
        shop, supplier: { name: h.supplierName.trim(), gstin: h.gstin, address: h.address, phone: h.phone },
        invoiceNo: invNo, irn: h.irn.trim(), purchaseDate: iso, invoiceTotal: Number(h.total) || 0, lines,
      });
      // one line for the invoice, then one per item it added to stock
      await logAct('Supplier invoices', `Created supplier invoice ${invNo}, ${h.supplierName.trim()}, ${lines.length} item(s)${imported ? ' (imported PDF)' : ''}`);
      for (const l of lines) await logAct('Supplier invoices', `Added ${logItem(l)} (supplier invoice ${invNo})`);
      reset(); await load();
      Alert.alert('Supplier invoice saved', 'The items were added to stock. Their selling prices can be changed in the Stock menu.');
    } catch (e) {
      const m = String(e.message);
      Alert.alert(m.startsWith('This phone is already added') ? 'Phone already added' : 'Could not save', m);
    }
    finally { setSaving(false); }
  };

  // staff (Yamuna, 2026-12-11): may type a supplier invoice by hand, but do not see the saved invoices or import PDFs
  if (!adding && isStaff()) {
    return (
      <ScrollView keyboardShouldPersistTaps="handled">
        <Btn title="New supplier invoice" onPress={startHand} style={{ marginBottom: 10 }} />
        <Text style={s.mute}>Type the supplier invoice by hand. The items go into your shop's stock. Saved supplier invoices are seen by the owner only.</Text>
      </ScrollView>
    );
  }
  if (!adding && supPage) {
    // ---- Supplier page: the supplier's details and totals, then its invoices / items grouped by the combo ----
    const invs = list.filter(pu => pu.supplier_id === supPage.supId && (supShop === 'all' || String(pu.shop_id) === supShop));
    const words = supQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rowText = (pu, r) => [pu.invoice_no, pu.shop_name, catLabel(r.category, r.subcategory), r.subcategory, r.name, r.brand, r.color,
      r.storage, r.ram, r.inch && `${r.inch} inch`, r.imei, r.imei2, r.serial, r.ean].filter(Boolean).join(' ').toLowerCase();
    // every item of those invoices that matches the search, with its invoice
    const items = invs.flatMap(pu => (savedRows[pu.id] || []).filter(r => words.every(w => rowText(pu, r).includes(w))).map(r => ({ ...r, _pu: pu })));
    // one product = one group within its own invoice
    const groupsOf = rs => { const m = new Map(); for (const r of rs) { const k = `${r._pu.id}|${r.group}`; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return [...m.entries()]; };
    const units = rs => rs.reduce((n2, r) => n2 + (parseInt(r.qty, 10) || 0), 0);
    const sell = rs => rs.reduce((n2, r) => n2 + (Number(r.qty) || 0) * (Number(r.price) || Number(r.rate) || 0), 0);
    const cost = rs => rs.reduce((n2, r) => n2 + (Number(r.qty) || 0) * (Number(r.rate) || 0) - (Number(r.disc) || 0), 0);
    const rowOf = ([k, rs]) => (
      <ItemRow key={k} rs={rs} note={supGroup === 'invoice' ? '' : `Invoice ${rs[0]._pu.invoice_no || '(no number)'} \u00B7 ${fmtShowDate(rs[0]._pu.purchase_date)}`}
        onPress={() => setListItem({ pid: rs[0]._pu.id, key: rs[0].group })} onDelete={() => askDeleteSavedItem(rs[0]._pu, rs)} />
    );
    // the sections of the combo: one per invoice (newest first) or one per category (Phone, TV, Accessories)
    const sections = supGroup === 'invoice'
      ? invs.map(pu => ({ key: `i${pu.id}`, pu, title: `Invoice ${pu.invoice_no || '(no number)'}`, sub: `${fmtShowDate(pu.purchase_date)} \u00B7 ${pu.shop_name || ''}`,
        rows: items.filter(r => r._pu.id === pu.id) })).filter(x => !words.length || x.rows.length)
      : supGroup === 'category'
        ? CATEGORIES.map(c => ({ key: `c${c.id}`, title: c.id === 'phone' ? 'Phones' : c.id === 'tv' ? 'TVs' : c.label,
          rows: items.filter(r => (r.category === 'phone' || r.category === 'tv' ? r.category : 'accessory') === c.id) })).filter(x => x.rows.length)
        : [];
    const isOpenSec = (x, i) => (supOpen ? !!supOpen[x.key] : i === 0);
    const toggleSec = (x, i) => setSupOpen(o => ({ ...(o || (sections[0] ? { [sections[0].key]: true } : {})), [x.key]: !isOpenSec(x, i) }));
    const latest = list.find(pu => pu.supplier_id === supPage.supId);
    const sup0 = latest || {};
    return (
      <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
        {/* the supplier's name with + at its right = a new invoice for this supplier (the header has ‹ Back) */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={[pg.pageTitle, { flex: 1 }]}>{supPage.name || 'Supplier'}</Text>
          {!!latest && (
            <TouchableOpacity onPress={() => startAddTo(latest, true)} accessibilityLabel="New invoice for this supplier" hitSlop={10} style={{ paddingHorizontal: 8, paddingTop: 4 }}>
              <FontIcon name="plus" size={30} color={C.btn} center />
            </TouchableOpacity>
          )}
        </View>
        <SupplierLine noName gstin={supPage.gstin} address={sup0.saddress} phone={sup0.sphone} />
        <View style={pg.tiles}>
          <Tile label="Invoices" value={String(invs.length)} style={pg.tile} />
          <Tile label="Units" value={String(units(items))} style={pg.tile} />
          <Tile label="Purchase Cost" value={`\u20B9 ${money(words.length ? cost(items) : invs.reduce((n2, pu) => n2 + (pu.total || 0), 0))}`} style={pg.tile} />
          <Tile label="Selling Value" value={`\u20B9 ${money(sell(items))}`} green style={pg.tile} />
        </View>
        <View style={pg.search}>
          <FontIcon name="search" size={17} color={C.mute} center />
          <TextInput style={{ flex: 1, minWidth: 0, fontSize: 14, color: C.ink, paddingVertical: 9, marginLeft: 10 }} value={supQ} onChangeText={setSupQ}
            placeholder="Search item, IMEI, model, invoice no..." placeholderTextColor="#8A9A98" autoCapitalize="none" />
          <ClearX value={supQ} onClear={setSupQ} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginBottom: 10 }}>
          <Dropdown inline value={supGroup} onSelect={v => { setSupGroup(v); setSupOpen(null); }}
            options={[{ id: 'invoice', label: 'By Invoice' }, { id: 'category', label: 'By Category' }, { id: 'items', label: 'All Items' }]} />
          <View style={{ width: 8 }} />
          <Dropdown inline value={supShop} onSelect={setSupShop} options={[{ id: 'all', label: 'All shops' }, ...shops.map(x => ({ id: String(x.id), label: x.name }))]} />
        </View>
        {!items.length && <Text style={s.mute}>{words.length ? 'No items match.' : 'No items for this supplier.'}</Text>}
        {supGroup === 'items'
          ? <View style={pg.invCard}><CatBrandList groups={groupsOf(items)} render={rowOf} /></View>
          : sections.map((x, i) => (
            <View key={x.key} style={pg.invCard}>
              <TouchableOpacity activeOpacity={0.8} onPress={() => toggleSec(x, i)} style={pg.invHead}>
                <View style={{ width: 22 }}><Chevron up={isOpenSec(x, i)} color={G.ink} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: G.ink, fontWeight: '800', fontSize: 16 }}>{x.title}</Text>
                  <Text style={{ color: G.mute, fontSize: 13 }}>{[x.sub, `${units(x.rows)} ${units(x.rows) === 1 ? 'unit' : 'units'}`].filter(Boolean).join(' \u00B7 ')}</Text>
                </View>
                <Text style={{ color: G.green, fontWeight: '800', fontSize: 15, marginLeft: 6 }}>{'\u20B9'} {money(x.pu ? x.pu.total || 0 : cost(x.rows))}</Text>
                {!!x.pu && (
                  <TouchableOpacity onPress={() => openSaved(x.pu)} accessibilityLabel="Open this supplier invoice" hitSlop={10} style={{ paddingLeft: 10 }}>
                    <Text style={{ color: G.ink, fontSize: 22 }}>{'\u203A'}</Text>
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
              {isOpenSec(x, i) && <CatBrandList groups={groupsOf(x.rows)} render={rowOf} noCat={supGroup === 'category'} />}
            </View>
          ))}
        <View style={{ height: 20 }} />
        {!!listItem && (() => {
          const base = savedRows[listItem.pid] || [];
          const g = groupRows(base).find(([k]) => k === listItem.key);
          return g ? (
            <InvoiceItemPopup items={g[1]} allRows={Object.values(savedRows).flat()} canDelete={false}
              onPatch={patches => saveToStock(base, patches)} onRemove={() => {}} onClose={() => setListItem(null)} lockQty />
          ) : null;
        })()}
      </ScrollView>
      {/* fixed at the bottom, does not scroll (Stock page Total bar, Yamuna 2026-12-16) */}
      {!!items.length && <TotalBar label="Total Selling Value" sub={`Purchase cost \u20B9 ${money(cost(items))} (incl. GST)`} value={sell(items)} />}
      </View>
    );
  }
  if (!adding) {
    // the invoices that match the search and the shop combo
    // one box searches everything (Yamuna, 2026-12-13): invoice no, supplier name / GSTIN, shop, and each item's
    // category, type, brand, model, colour, memory, RAM, inch, IMEI 1/2, serial, EAN. Several words: all must match.
    // An invoice whose own details match shows all its items; otherwise only the matching items show.
    const words = findQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hasAll = txt => words.every(w => txt.includes(w));
    const invText = pu => [pu.invoice_no, pu.sname, pu.sgstin, pu.shop_name].join(' ').toLowerCase();
    const itemText = r => [catLabel(r.category, r.subcategory), r.category === 'tv' ? 'television' : r.category, r.subcategory, r.name, r.brand, r.color,
      r.storage, r.ram, r.inch && `${r.inch} inch`, r.imei, r.imei2, r.serial, r.ean].filter(Boolean).join(' ').toLowerCase();
    const shownRows = {};
    const found = list.filter(pu => {
      if (findShop !== 'all' && String(pu.shop_id) !== findShop) return false;
      const rows = savedRows[pu.id] || [];
      if (!words.length) { shownRows[pu.id] = rows; return true; }
      const it = invText(pu);
      if (hasAll(it)) { shownRows[pu.id] = rows; return true; }
      const hit = rows.filter(r => hasAll(`${it} ${itemText(r)}`));
      shownRows[pu.id] = hit;
      return hit.length > 0;
    });
    // Saved supplier invoices, newest first: each with its items (the same rows as "Items on this Invoice") and its total.
    // Tap an invoice or one of its items to open it in the same page as an imported invoice.
    return (
      <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
        {/* Stock page look (2026-12-16): "+ New Supplier Invoice" | Import at the top, then one white filter card:
            search (invoice no, supplier, items; scan), the shop combo, and a grey foot with the count and total */}
        <View style={[s.row, { marginBottom: 14 }]}>
          <TouchableOpacity onPress={startHand} style={pg.addNew} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="New supplier invoice">
            <FontIcon name="plus" size={20} color="#fff" center />
            <Text style={pg.addNewText} numberOfLines={1}>New Supplier Invoice</Text>
          </TouchableOpacity>
          <Btn title={importing ? 'Reading PDF...' : 'Import'} kind="ghost" onPress={importPdf} disabled={importing} style={{ marginLeft: 8, minHeight: 50, paddingHorizontal: 18 }} />
        </View>
        <View style={pg.controls}>
          <View style={pg.search}>
            <FontIcon name="search" size={17} color={C.mute} center />
            <TextInput style={{ flex: 1, minWidth: 0, fontSize: 14, color: C.ink, paddingVertical: 9, marginLeft: 10 }} value={findQ} onChangeText={setFindQ}
              placeholder="Search invoice, supplier, IMEI, model, colour..." placeholderTextColor="#8A9A98" autoCapitalize="none" />
            <ClearX value={findQ} onClear={setFindQ} />
            <ScanIconButton onPress={() => setOcr('search')} />
          </View>
          <View style={[pg.metaRow]}>
            <Text style={{ flex: 1, color: C.mute, fontSize: 13 }}>
              <Text style={{ color: C.ink, fontWeight: '800', fontSize: 14 }}>{found.length} invoice{found.length === 1 ? '' : 's'}</Text>
            </Text>
            <FontIcon name="shop" size={13} color={C.ink} center />
            <Text style={{ color: C.ink, fontSize: 12, fontWeight: '700', marginLeft: 5, marginRight: 8 }}>Shop</Text>
            <Dropdown inline value={findShop} options={[{ id: 'all', label: 'All shops' }, ...shops.map(x => ({ id: String(x.id), label: x.name }))]} onSelect={setFindShop} />
          </View>
        </View>
        <OcrScanner visible={ocr === 'search'} only={['imei', 'imei2', 'serial']} anyOne noEdit onClose={() => setOcr(null)} onResult={onOcr} />
        {importing && <Text style={[s.mute, { marginBottom: 8 }]}>Reading the invoice. This takes a few seconds per page.</Text>}
        {!list.length ? <Text style={s.mute}>No supplier invoices yet.</Text>
          : !found.length && <Text style={s.mute}>No supplier invoices match.</Text>}
        {(() => {
          // invoices by supplier GSTIN, in the order of their newest invoice; the first group starts open
          const bySup = [];
          for (const pu of found) {
            const key = pu.sgstin || `#${pu.supplier_id}`;
            let g = bySup.find(x => x.key === key);
            if (!g) { g = { key, gstin: pu.sgstin, name: pu.sname, items: [], sum: 0 }; bySup.push(g); }
            // main amount: the selling value of the invoice's items (selling price x qty); the purchase cost is shown smaller
            const sellSum = (savedRows[pu.id] || []).reduce((n2, r) => n2 + (Number(r.qty) || 0) * (Number(r.price) || Number(r.rate) || 0), 0);
            g.items.push(pu); g.sum += sellSum; g.cost = (g.cost || 0) + (pu.total || 0);
          }
          const isOpen = (g, n) => (openGst ? !!openGst[g.key] : n === 0);
          const toggle = (g, n) => setOpenGst(o => {
            const cur = o || (bySup[0] ? { [bySup[0].key]: true } : {});
            return { ...cur, [g.key]: !isOpen(g, n) };
          });
          return bySup.map((g, n) => (
            <View key={g.key} style={pg.supCard}>
              {/* supplier main header: only the NAME opens the Supplier page; the rest of the header (empty space,
                  GSTIN, the pill, the chevron) folds / unfolds the supplier's invoices (Yamuna, 2026-12-15) */}
              <TouchableOpacity activeOpacity={0.8} onPress={() => toggle(g, n)} style={pg.supHead} accessibilityLabel={isOpen(g, n) ? 'Fold' : 'Open'}>
                <View style={{ flex: 1, alignItems: 'flex-start' }}>
                  <TouchableOpacity activeOpacity={0.7} onPress={() => openSupPage(g)} style={{ maxWidth: '100%' }} accessibilityRole="link" accessibilityLabel={`Open supplier ${g.name || ''}`}>
                    <Text style={pg.supName} numberOfLines={1}>{g.name || 'Supplier'}</Text>
                  </TouchableOpacity>
                  <Text style={{ color: G.mute, fontSize: 13 }} numberOfLines={1}>{g.gstin ? `GSTIN: ${g.gstin}` : 'No GSTIN'}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={pg.pill}>
                  <Text style={{ color: G.green, fontWeight: '700' }}>{g.items.length} {g.items.length === 1 ? 'Invoice' : 'Invoices'}</Text>
                </View>
                <View style={[pg.expand, isOpen(g, n) && { backgroundColor: '#fff' }]}>
                  <View style={{ transform: [{ rotate: isOpen(g, n) ? '180deg' : '0deg' }] }}>
                    <FontIcon name="chevron-down" size={15} color={isOpen(g, n) ? G.dark : C.mute} center />
                  </View>
                </View>
                </View>
              </TouchableOpacity>
              {isOpen(g, n) && (
                <View style={{ padding: 10 }}>
                  {g.items.map(pu => (
                    <View key={pu.id} style={pg.invCard}>
                      {/* invoice card: the header folds / unfolds its items, › opens the invoice (Yamuna, 2026-12-15) */}
                      <TouchableOpacity activeOpacity={0.8} onPress={() => setInvShut(x => ({ ...x, [pu.id]: !x[pu.id] }))} style={pg.invHead}
                        accessibilityLabel={invShut[pu.id] ? 'Show the items of this invoice' : 'Fold the items of this invoice'}>
                        <Text style={pg.fold}>{invShut[pu.id] ? '\u25B8' : '\u25BE'}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: G.ink, fontWeight: '800', fontSize: 16 }}>{pu.sname}</Text>
                          <Text style={{ color: G.mute, fontSize: 13 }}>Invoice {pu.invoice_no || '(no number)'} {'\u00B7'} {fmtShowDate(pu.purchase_date)}</Text>
                        </View>
                        <TouchableOpacity onPress={() => startAddTo(pu)} accessibilityLabel="Add items for this supplier" hitSlop={10}
                          style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
                          <FontIcon name="plus" size={26} color={C.btn} center />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => askDeletePurchase(pu)} accessibilityLabel="Delete this supplier invoice" hitSlop={10}
                          style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
                          <TrashIcon color={C.warn} size={20} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => openSaved(pu)} accessibilityLabel="Open this supplier invoice" hitSlop={10} style={[pg.expand, { marginLeft: 4 }]}>
                          <FontIcon name="chevron-right" size={14} color={C.mute} center />
                        </TouchableOpacity>
                      </TouchableOpacity>
                      {/* the header opens the whole invoice; each product opens its own item popup */}
                      {!invShut[pu.id] && <CatBrandList groups={groupRows(shownRows[pu.id] || [])} render={([k, rs]) => <ItemRow key={k} rs={rs} onPress={() => setListItem({ pid: pu.id, key: k })}
                        onDelete={() => askDeleteSavedItem(pu, rs)} />} />}
                    </View>
                  ))}
                  <View style={[pg.grand, { margin: 0, marginTop: 2 }]}>
                    <View style={{ flex: 1, marginRight: 10 }}>
                      <Text style={{ fontWeight: '800', fontSize: 16, color: G.ink }}>Total Selling Cost</Text>
                      <Text style={{ color: G.mute }}>Purchase cost {'\u20B9'} {money(g.cost || 0)} (incl. GST)</Text>
                    </View>
                    <Text style={{ fontSize: 20, fontWeight: '800', color: G.green }}>{'\u20B9'} {money(g.sum)}</Text>
                  </View>
                </View>
              )}
            </View>
          ));
        })()}
        <View style={{ height: 20 }} />
        {!!listItem && (() => {
          const base = savedRows[listItem.pid] || [];
          const g = groupRows(base).find(([k]) => k === listItem.key);
          return g ? (
            <InvoiceItemPopup items={g[1]} allRows={Object.values(savedRows).flat()} canDelete={false}
              onPatch={patches => saveToStock(base, patches)} onRemove={() => {}} onClose={() => setListItem(null)} lockQty />
          ) : null;
        })()}
      </ScrollView>
      {/* the total of the listed supplier invoices: fixed at the bottom, does not scroll (Yamuna 2026-12-16) */}
      {!!found.length && <TotalBar label="Total Invoice Amount" value={found.reduce((t2, pu) => t2 + (pu.total || 0), 0)}
        sub={`${found.length} invoice${found.length === 1 ? '' : 's'} \u00B7 ${findQ.trim() || findShop !== 'all' ? 'Invoices listed' : 'All suppliers'}`} />}
      </View>
    );
  }

  // the shop the stock goes to, and whether it is the invoice's "Bill to"
  const own = invBuyer && invBuyer.gstin ? shops.find(x => x.gstin === invBuyer.gstin) : null;
  const viewing = !!view; // a saved invoice: details read-only, items open to fill in IMEIs and prices
  const supEditing = !viewing && !addTo && (editSup || !h.supplierName || (!!(imported || h.gstin) && !GSTIN.test(h.gstin)));
  // phones: ✎ opens the boxes in a popup; the page keeps the boxes only while the supplier / shop is still to be typed
  // + on a saved invoice / + next to the supplier name: popups on every screen size (no sections for these on the page)
  const supPop = (phone || !!addTo) && editSup && !viewing;
  const invPop = (phone || !!addTo) && editInv && !viewing;
  const shopPop = (phone || !!addTo) && editShop && !viewing;
  // a different shop while adding to a saved supplier's invoice: that shop's invoices of this supplier
  const pickAddToShop = id => {
    const sh = shops.find(x => x.id === id);
    if (!sh) return;
    setAddTo(a => {
      const invoices = list.filter(x => x.supplier_id === a.supId && x.shop_id === sh.id);
      return { ...a, shop: sh, invoices, target: invoices.some(x => x.id === a.target) ? a.target : invoices.length ? invoices[0].id : 'new' };
    });
  };
  const invoicePicker = addTo && (
    <View>
      {addTo.invoices.map(pu => (
        <InvoiceOption key={pu.id} on={addTo.target === pu.id} onPress={() => setAddTo(a => ({ ...a, target: pu.id }))}
          title={`Invoice ${pu.invoice_no || '(no number)'}`}
          sub={`${fmtShowDate(pu.purchase_date)} · ₹ ${money(pu.total || 0)} · ${(savedRows[pu.id] || []).length} item(s)`} />
      ))}
      <InvoiceOption on={addTo.target === 'new'} onPress={() => setAddTo(a => ({ ...a, target: 'new' }))}
        title="+ New Invoice" sub="A new supplier invoice for this supplier and shop" />
      {addTo.target === 'new' && (
        <View style={{ marginTop: 6 }}>
          <DateTimeField dateOnly label="Purchase date (main date)" value={pdate} onChange={setPdate} />
          <Field label="Supplier invoice number (random number filled in; type the real one if you have it)" value={h.invoiceNo} onChangeText={setHead('invoiceNo')} autoCapitalize="characters" />
        </View>
      )}
    </View>
  );
  const invoiceBoxes = (
    <View>
      <DateTimeField dateOnly label="Purchase date (main date)" value={pdate} onChange={setPdate} />
      <Field label="Supplier invoice number (random number filled in; type the real one if you have it)" value={h.invoiceNo} onChangeText={setHead('invoiceNo')} autoCapitalize="characters" />
      <Field label="Invoice total from the supplier invoice (to check)" value={h.total} onChangeText={v => setHead('total')(cleanAmount(v))} keyboardType="decimal-pad" />
    </View>
  );
  const supplierBoxes = (
    <View>
      {addTo
        // + on a saved invoice: the GSTIN picks this supplier's invoices, so it stays; name, address, phone can change
        ? <Field label="Supplier GSTIN" value={h.gstin || 'No GSTIN'} editable={false} />
        : <Field label={imported ? 'Supplier GSTIN' : 'Supplier GSTIN (optional)'} value={h.gstin} onChangeText={onGstin} autoCapitalize="characters" maxLength={15} />}
      <Field label="Supplier name" value={h.supplierName} onChangeText={setHead('supplierName')} />
      <Field label="Supplier address" value={h.address} onChangeText={setHead('address')} multiline />
      <Field label="Supplier phone / email" value={h.phone} onChangeText={setHead('phone')} />
    </View>
  );
  const pageShop = viewing ? view.shop : formShop;
  // + on a saved invoice: the saved invoice picked (null = a new invoice) and the items already on it (read-only)
  const tgt = addTo && addTo.target !== 'new' ? addTo.invoices.find(x => x.id === addTo.target) || null : null;
  const oldRows = tgt ? savedRows[tgt.id] || [] : [];
  const oldGroups = groupRows(oldRows);
  const allRows = [...oldRows, ...rows];
  // the summary: as saved for a saved invoice, else worked out from the items
  const sum = viewing
    ? { taxable: view.p.taxable, tax: (view.p.cgst || 0) + (view.p.sgst || 0) + (view.p.igst || 0), total: view.p.total, round: view.p.round_off || 0, inter: !!view.p.inter_state }
    : tgt ? { ...rowTotals(allRows), inter: !!tgt.inter_state } : { ...totals, inter };
  const invoiceLine = (
    <InvoiceLine no={tgt ? tgt.invoice_no : h.invoiceNo} date={tgt ? fmtShowDate(tgt.purchase_date) : fmtShowDate(parseDate(pdate) || pdate)}
      total={sum.total} onEdit={viewing ? null : () => setEditInv(true)} />
  );
  const totalUnits = allRows.reduce((n, r) => n + (parseInt(r.qty, 10) || 0), 0);
  // Total Selling Cost: all the items' Total Item Cost added up (selling price x quantity; purchase price when no selling price)
  const totalSell = allRows.reduce((n, r) => n + (Number(r.qty) || 0) * (Number(r.price) || Number(r.rate) || 0), 0);
  const scanners = (<>
      <OcrScanner visible={!!ocr} only={ocr && ocr !== 'all' ? [ocr] : null} onClose={() => setOcr(null)} onResult={onOcr} />
      <Scanner visible={!!scan} want={scan} onClose={() => setScan(null)} hint={scan === 'ean' ? 'Point at the EAN barcode (13 digits)' : scan === 'serial' ? 'Point at the IMEI / serial number barcode' : 'Point at the IMEI barcode (15 digits)'}
        accept={scan === 'ean' ? (v => /^\d{8,13}$/.test(v)) : scan === 'serial' ? (v => v.length >= 4) : (v => /^\d{14,16}$/.test(v))}
        onScan={v => { const k = scan; setScan(null); if (k === 'ean') onEan(v); else setL(k)(v); }} />
  </>);
  // ---- "Add items by hand": its own page. The items added are listed at the top; Back returns to the invoice,
  // where they are already under "Items on this Invoice". Look = Stock -> Add New Stock (Yamuna, 2026-12-16):
  // section captions, white cards, boxes with Scan inside, pill chips, and a fixed dark footer with the total of the
  // item being typed + "Add to invoice". Field order unchanged (2026-12-13). ----
  if (entryPage && !viewing) {
    const added = groupRows(rows.filter(r => addedHere.includes(r.uid)));
    const qtyN = oneEach ? 1 : Math.max(0, parseInt(ln.qty, 10) || 0);
    const costN = Number(ln.rate) || 0, sellN = Number(ln.price) || 0;
    const box = (label, value, onChange, o) => <FBox label={label} value={value} onChange={onChange} o={o} />;
    const two = (x, y) => <View style={fm.two}>{x}{y}</View>;
    return (
      <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ width: '100%', maxWidth: 760, alignSelf: 'center', paddingBottom: 16 }}>
        <Text style={pg.pageTitle}>Add Items By Hand</Text>
        {!!addTo && <Text style={{ color: G.mute, marginTop: 2 }}>{h.supplierName} {'\u00B7'} {tgt ? `Invoice ${tgt.invoice_no || '(no number)'}` : 'New invoice'}</Text>}
        <View style={{ height: 16 }} />

        <Text style={fm.section}>{`ITEMS ADDED (${added.length})`}</Text>
        <View style={[fm.card, { padding: added.length ? 6 : 14, gap: 0 }]}>
          {added.length ? added.map(([g, rs]) => (
            <ItemRow key={g} rs={rs} onPress={() => setOpenGroup(g)} onDelete={() => askDeleteGroup(g, rs)} />
          )) : <Text style={{ color: C.mute, fontSize: 13 }}>No items added yet. Fill in the item below and tap Add to invoice.</Text>}
        </View>

        <Text style={fm.section}>ITEM TYPE</Text>
        <View style={fm.card}>
          <View style={fm.tabs}>
            {CATEGORIES.map(c => (
              <TouchableOpacity key={c.id} onPress={() => switchCat(c.id)} style={[pg.tab, ln.category === c.id && pg.tabOn]} activeOpacity={0.8}
                accessibilityRole="button" accessibilityState={{ selected: ln.category === c.id }}>
                <Text style={[pg.tabText, ln.category === c.id && { color: '#fff' }]}>{c.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <Text style={fm.section}>{isPhone ? 'PHONE DETAILS' : isTv ? 'TV DETAILS' : 'ITEM DETAILS'}</Text>
        <View style={fm.card}>
          {isPhone ? (
            <TouchableOpacity onPress={() => setOcr('all')} style={fm.scanLabel} activeOpacity={0.85} accessibilityRole="button">
              <FontIcon name="upc-scan" size={18} color={G.dark} center />
              <Text style={fm.scanLabelText}>Scan box label (auto-fill)</Text>
            </TouchableOpacity>
          ) : ln.category === 'accessory' ? (
            <View style={fm.field}>
              <Text style={fm.label}>Accessory Type</Text>
              <SubcatChips value={ln.subcategory} onSelect={x => { setL('subcategory')(x); applyType('accessory', x); }} />
            </View>
          ) : null}
          {isPhone ? (
            <>
              {box('IMEI 1 (Batch on invoice)', ln.imei, setL('imei'), { kb: 'number-pad', caps: 'none', code: true, onScan: () => setOcr('imei') })}
              {box('IMEI 2 (Dual SIM)', ln.imei2, setL('imei2'), { kb: 'number-pad', caps: 'none', code: true, onScan: () => setOcr('imei2') })}
            </>
          ) : isTv ? box('Serial No (optional)', ln.serial, setL('serial'), { caps: 'characters', code: true, onScan: () => setOcr('serial') }) : null}
          {isTv ? (
            <>
              {two(box('Brand', ln.brand, setL('brand'), { style: { flex: 1 } }),
                box('Inch', ln.inch, v => setL('inch')(v.replace(/[^\d.]/g, '')), { kb: 'number-pad', style: { flex: 1 } }))}
              <FChips list={INCH_OPTIONS} value={ln.inch} onPick={setL('inch')} lab={x => `${x} Inch`} />
              {box('Model', ln.name, setL('name'))}
            </>
          ) : (
            <>
              {two(box('Brand', ln.brand, setL('brand'), { style: { flex: 1 } }),
                box(isUnit(ln.category) ? 'Model' : 'Item Name', ln.name, setL('name'), { style: { flex: 1 } }))}
              {two(box('Colour', ln.color, setL('color'), { style: { flex: 1 } }), <View style={{ flex: 1 }} />)}
            </>
          )}
          {isPhone && (
            <>
              <View style={fm.field}>
                {box('Memory (Storage)', ln.storage, setL('storage'), { placeholder: 'e.g. 128 GB', caps: 'characters' })}
                <FChips list={STORAGE_OPTIONS} value={ln.storage} onPick={setL('storage')} />
              </View>
              <View style={fm.field}>
                {box('RAM', ln.ram, setL('ram'), { placeholder: 'e.g. 8 GB', caps: 'characters' })}
                <FChips list={RAM_OPTIONS} value={ln.ram} onPick={setL('ram')} />
              </View>
              {box('Serial No', ln.serial, setL('serial'), { caps: 'characters', code: true, onScan: () => setOcr('serial') })}
            </>
          )}
        </View>

        <Text style={fm.section}>PRICING</Text>
        <View style={fm.card}>
          {/* no HSN / GST % box: both come from the item type and are still saved */}
          {two(box('Purchase Price', ln.rate, setLRate, { kb: 'decimal-pad', caps: 'none', placeholder: '\u20B9 0', style: { flex: 1 } }),
            box('Selling Price (With GST)', ln.price, setLPrice, { kb: 'decimal-pad', caps: 'none', placeholder: '\u20B9 0', style: { flex: 1 } }))}
          <View style={fm.qtyRow}>
            <View style={{ flex: 1 }}>
              <Text style={fm.qtyLabel}>Quantity</Text>
              <Text style={fm.qtyHint}>{oneEach ? (isTv ? '1 per serial no' : '1 per IMEI') : 'units on this invoice'}</Text>
            </View>
            {oneEach ? (
              <View style={fm.locked}><FontIcon name="lock" size={13} color={C.mute} center /><Text style={fm.lockedText}>1</Text></View>
            ) : (
              <>
                <TouchableOpacity onPress={() => setL('qty')(String(Math.max(1, qtyN - 1)))} style={fm.step} accessibilityLabel="One less">
                  <Text style={fm.stepText}>{'\u2212'}</Text>
                </TouchableOpacity>
                <TextInput value={ln.qty} onChangeText={v => setL('qty')(v.replace(/\D/g, ''))} keyboardType="number-pad" accessibilityLabel="Quantity" style={fm.qtyInput} />
                <TouchableOpacity onPress={() => setL('qty')(String(qtyN + 1))} style={fm.step} accessibilityLabel="One more">
                  <Text style={fm.stepText}>+</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
        <Btn title={added.length ? `Done: back to the invoice (${added.length} added)` : 'Back to the invoice'} kind="ghost" onPress={() => closeEntry()} />
      {!!openGroup && (
        <InvoiceItemPopup items={(groups.find(([g]) => g === openGroup) || [null, null])[1]} allRows={rows}
          onPatch={viewing ? persistPatch : patchRows} onRemove={removeRow} canDelete={!viewing} lockQty={!!viewing} onClose={() => setOpenGroup(null)} />
      )}
        {scanners}
      </ScrollView>
      {/* fixed dark footer: the item being typed (qty x selling price, the purchase price when no selling price) + Add */}
      <View style={[fm.footer, { marginHorizontal: -13, marginBottom: -13 }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={fm.totalLabel}>Total Item Cost</Text>
          <Text style={fm.totalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{'\u20B9'}{money(qtyN * (sellN || costN))}</Text>
          <Text style={fm.totalHint}>{qtyN} {'\u00D7'} {'\u20B9'}{money(sellN || costN)}</Text>
        </View>
        <TouchableOpacity onPress={addLine} style={fm.save} activeOpacity={0.85} accessibilityRole="button">
          <Text style={fm.saveText}>Add to invoice</Text>
        </TouchableOpacity>
      </View>
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
      {/* the page title and the supplier in one line, like the shop line on Overview (Yamuna, 2026-12-15) */}
      <Text style={pg.pageTitle}>{viewing ? 'Supplier Invoice' : tgt ? 'Add Items' : imported ? 'Imported Invoice' : 'New Supplier Invoice'}</Text>
      {/* supplier at the left, our shop (the buyer) at the right, both like the shop line on Overview */}
      <View style={pg.partyRow}>
        <View style={{ flex: 1, marginRight: 6 }}>
          {!supEditing && <SupplierLine name={h.supplierName} gstin={h.gstin} address={h.address} phone={h.phone}
            onEdit={viewing ? null : () => setEditSup(true)} />}
        </View>
        {/* the invoice in the middle (Yamuna, 2026-12-15): number, purchase date, total. Phones: its own second row */}
        {!phone && <View style={{ flex: 1, marginRight: 6 }}>{invoiceLine}</View>}
        <View style={{ flex: 1 }}>
          {!!pageShop && <SupplierLine right icon="shop" name={pageShop.name} gstin={pageShop.gstin} gstinMissing="GSTIN not set" address={pageShop.address}
            onEdit={viewing ? null : () => setEditShop(true)} />}
        </View>
      </View>
      {phone && invoiceLine}
      {imported && (
        <View style={[pg.banner, importNote.length && { backgroundColor: '#FFF4D6', borderColor: '#E8C66A' }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: G.ink, fontSize: 16 }}>Imported from PDF, not saved yet.</Text>
            <Text style={{ color: G.ink }}>Verify the details below and confirm the seller and shop.</Text>
            {importNote.map((n, i) => <Text key={i} style={{ color: G.ink, marginTop: 2 }}>{'\u2022'} {n}</Text>)}
          </View>
        </View>
      )}

      {/* supplier still to be typed (or ✎ on the supplier line): the boxes */}
      {supEditing && !supPop && (
        <GSection title="Supplier Information" onEdit={h.supplierName.trim() ? () => setEditSup(false) : null} editing>
          <View style={{ padding: 12 }}>{supplierBoxes}</View>
        </GSection>
      )}

      {/* the invoice boxes only when needed: + on a saved invoice (pick one), the invoice line's pencil, import notes.
          Phones: the pick-list and the boxes are in a popup (the pencil on the invoice line) */}
      {((!phone && !addTo && editInv) || !!importInfo) && (
      <GSection title="Invoice Information" onEdit={editInv && !phone ? () => setEditInv(false) : null} editing={editInv && !phone}>
        {phone || addTo ? null : editInv ? (
          <View style={{ padding: 12 }}>{invoiceBoxes}</View>
        ) : null}
        {!!importInfo && <Text style={{ color: G.mute, padding: 12 }}>{importInfo}</Text>}
      </GSection>
      )}

      {/* the shop boxes only when needed: no shop yet / the shop line's pencil (not phones: popup), or an imported invoice addressed to another GSTIN */}
      {((!viewing && !addTo && ((editShop && !phone) || !shop)) || (imported && invBuyer && invBuyer.gstin && !own)) && (
        <GSection title={imported ? 'Shop (Bill To on the Invoice)' : 'Shop (buyer)'} onEdit={shop ? () => setEditShop(x => !x) : null} editing={editShop}>
          <View style={{ padding: 12 }}>
            {!viewing && !addTo && ((editShop && !phone) || !shop) && <ShopPicker shops={shops} activeId={activeId} shop={shop} onPick={p => { pick(p); setEditShop(false); }} label="Our shop (buyer on the supplier invoice)" />}
            {imported && invBuyer && invBuyer.gstin && !own && (
              <View>
                <Text style={{ fontWeight: '700', color: G.ink, fontSize: 16 }}>{invBuyer.name || 'Name not read'}</Text>
                <Text style={{ color: G.ink }}>GSTIN: {invBuyer.gstin}</Text>
                {!!invBuyer.address && <Text style={{ color: G.mute }}>{invBuyer.address}</Text>}
                <View style={[pg.strip, { backgroundColor: '#FDECEA' }]}>
                  <Text style={{ color: C.warn }}>None of your shops has this GSTIN. Check the GSTIN under Shop, or add this as a new shop.</Text>
                </View>
                <Btn title="Add as a new shop" kind="ghost" onPress={addShopFromInvoice} style={{ marginTop: 8 }} />
              </View>
            )}
          </View>
        </GSection>
      )}



      <GSection title={`Items on this Invoice (${oldGroups.length + groups.length})`}>
        {/* + on a saved invoice: what is already on the picked invoice, read-only (deleted from the saved list), then the new items */}
        {!!oldGroups.length && <Text style={pg.itemsCap}>Already On This Invoice</Text>}
        <CatBrandList groups={oldGroups} render={([g, rs]) => <ItemRow key={`old${g}`} rs={rs} dim />} />
        {!!oldGroups.length && <Text style={pg.itemsCap}>Adding Now ({groups.length})</Text>}
        <CatBrandList groups={groups} render={([g, rs]) => (
          <ItemRow key={g} rs={rs} onPress={() => setOpenGroup(g)} onDelete={viewing ? null : () => askDeleteGroup(g, rs)}
            onQty={!viewing && rs.length === 1 && !rs[0].imei && !rs[0].serial && rs[0].category !== 'phone'
              ? d => setRows(x => x.map(r => r.uid === rs[0].uid ? { ...r, qty: String(Math.max(1, (parseInt(r.qty, 10) || 1) + d)) } : r)) : null} />
        )} />
        {!viewing && <View style={{ padding: 12 }}>
          <Btn title="Add an item by hand" kind="ghost" onPress={openEntry} />
        </View>}
      </GSection>

      <GSection title="Purchase Summary">
        <View style={pg.sumRow}>
          {[['Total Products', String(oldGroups.length + groups.length)], ['Total Units', String(totalUnits)],
            ['Taxable Value', `\u20B9 ${money(sum.taxable)}`], [sum.inter ? 'Total IGST' : 'Total GST', `\u20B9 ${money(sum.tax)}`]].map(([k, v], i) => (
            <View key={k} style={[pg.sumCell, i % 2 === 1 && { borderLeftWidth: 1, borderColor: G.line }]}>
              <Text style={pg.boxLabel}>{titleCase(k)}</Text>
              <Text style={[pg.boxValue, { fontSize: 16 }]}>{v}</Text>
            </View>
          ))}
        </View>
        {/* the selling price is the main price: Total Selling Cost first and largest, the purchase cost under it */}
        <View style={pg.grand}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: G.ink, fontSize: 17 }}>Total Selling Cost</Text>
            <Text style={{ color: G.mute }}>(All items' Total Item Cost, at the selling price)</Text>
          </View>
          <Text style={{ fontSize: 24, fontWeight: '800', color: G.green }}>{'\u20B9'} {money(totalSell)}</Text>
        </View>
        <View style={pg.grand}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: G.ink, fontSize: 15 }}>Total Purchase Cost</Text>
            <Text style={{ color: G.mute }}>(Including GST{sum.round ? `, round off ${money(sum.round)}` : ''})</Text>
          </View>
          <Text style={{ fontSize: 18, fontWeight: '700', color: G.ink }}>{'\u20B9'} {money(sum.total)}</Text>
        </View>
        <Text style={{ color: G.mute, paddingHorizontal: 12, paddingBottom: 10, fontSize: 12 }}>
          {sum.inter ? 'Other state purchase (IGST)' : `Same state purchase: CGST \u20B9 ${money(sum.tax / 2)} + SGST \u20B9 ${money(sum.tax / 2)}`}
        </Text>
      </GSection>

      {viewing ? (<>
        <Btn title="Back to the supplier invoices" onPress={reset} style={{ marginBottom: 8 }} />
        <Btn title="Delete Supplier Invoice" kind="ghost" onPress={() => askDeletePurchase(view.p)} style={{ marginBottom: 40 }} />
      </>) : (
        <Btn title="Cancel" kind="ghost" onPress={reset} style={{ marginBottom: 24 }} />
      )}
      {!!openGroup && (
        <InvoiceItemPopup items={(groups.find(([g]) => g === openGroup) || [null, null])[1]} allRows={rows}
          onPatch={viewing ? persistPatch : patchRows} onRemove={removeRow} canDelete={!viewing} lockQty={!!viewing} onClose={() => setOpenGroup(null)} />
      )}
      {scanners}
      {/* phones: the pencil on the supplier / invoice / shop line opens its boxes here (Yamuna, 2026-12-15) */}
      <EditPopup visible={supPop} title="Supplier Information" onClose={() => setEditSup(false)}>{supplierBoxes}</EditPopup>
      <EditPopup visible={invPop} title="Invoice Information" onClose={() => setEditInv(false)}>{addTo ? invoicePicker : invoiceBoxes}</EditPopup>
      <EditPopup visible={shopPop} title="Shop" onClose={() => setEditShop(false)}>
        {!!pageShop && <ShopPicker shops={shops} activeId={activeId} shop={pageShop} label="Our shop (buyer on the supplier invoice)"
          onPick={p => { if (addTo) pickAddToShop(p); else pick(p); setEditShop(false); }} />}
        {!!addTo && <Text style={{ color: G.mute, marginTop: 4 }}>The invoice list shows this supplier's invoices of the shop picked here.</Text>}
      </EditPopup>
    </ScrollView>
    {/* new invoice / adding to one: Total Selling Cost at the left and Save at the right, fixed under the page
        (does not scroll; Yamuna, 2026-12-16) */}
    {!viewing && (
      <View style={[fm.footer, { marginHorizontal: -13, marginBottom: -13 }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={fm.totalLabel}>Total Selling Cost</Text>
          <Text style={fm.totalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{'\u20B9'}{money(totalSell)}</Text>
          <Text style={fm.totalHint} numberOfLines={1}>{totalUnits} unit(s) {'\u00B7'} Purchase {'\u20B9'}{money(sum.total)}</Text>
        </View>
        <TouchableOpacity onPress={tgt ? () => saveAddTo(tgt) : save} disabled={saving} style={[fm.save, saving && { opacity: 0.6 }]} activeOpacity={0.85} accessibilityRole="button">
          <Text style={fm.saveText}>{saving ? 'Saving...' : tgt ? `Add ${rows.length} item(s)` : 'Save'}</Text>
        </TouchableOpacity>
      </View>
    )}
    </View>
  );
}

// A popup with a header (title + close), the boxes, and Done (phones: the pencil on the supplier / invoice / shop line)
function EditPopup({ visible, title, onClose, children }) {
  if (!visible) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={pg.popBack}>
        <View style={pg.popCard}>
          <View style={pg.popHead}>
            <Text style={pg.popTitle}>{titleCase(title)}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <FontIcon name="x" size={24} color={G.dark} center />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14 }}>
            {children}
            <Btn title="Done" onPress={onClose} style={{ marginTop: 6 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// The supplier in one line, like the shop line on Overview: truck icon, name (teal), · GSTIN; address and phone under it
// The invoice in the middle of the supplier | invoice | shop row: number (teal), purchase date, total (green)
function InvoiceLine({ no, date, total, onEdit }) {
  const narrow = useWindowDimensions().width < 600;
  const edit = !!onEdit && (
    <TouchableOpacity onPress={onEdit} hitSlop={10} accessibilityLabel="Edit invoice details" style={narrow ? pg.editCol : [pg.editCol, { width: 'auto', paddingLeft: 14 }]}>
      <FontIcon name="pencil" size={15} color={G.dark} />
    </TouchableOpacity>
  );
  if (narrow) {
    // phones: its own row under supplier | shop (Yamuna, 2026-12-15): icon, number and date at the left, total, pencil
    return (
      <TouchableOpacity activeOpacity={0.7} disabled={!onEdit} onPress={onEdit} style={pg.invRow}>
        <FontIcon name="file-earmark-text" size={16} color={D.subtle} />
        <View style={{ flex: 1, marginLeft: 6 }}>
          <Text style={[pg.supLineName, { marginLeft: 0 }]} numberOfLines={1}>{no || '(no number)'}</Text>
          {!!date && <Text style={[pg.supLineSub, { marginTop: 1 }]}>{date}</Text>}
        </View>
        <Text style={{ color: G.green, fontWeight: '800', fontSize: 15 }}>{'\u20B9'} {money(total || 0)}</Text>
        {edit}
      </TouchableOpacity>
    );
  }
  // wider screens: the details in the middle, the pencil in its own column at their right (like the phone)
  return (
    <TouchableOpacity activeOpacity={0.7} disabled={!onEdit} onPress={onEdit}
      style={[pg.supLine, { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', maxWidth: '100%' }]}>
      <View style={{ alignItems: 'center', flexShrink: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', maxWidth: '100%' }}>
          <FontIcon name="file-earmark-text" size={14} color={D.subtle} />
          <Text style={[pg.supLineName, { flexShrink: 1 }]} numberOfLines={2}>{no || '(no number)'}</Text>
        </View>
        {!!date && <Text style={[pg.supLineSub, { marginTop: 2, textAlign: 'center' }]}>{date}</Text>}
        <Text style={{ color: G.green, fontWeight: '800', fontSize: 13, marginTop: 2, textAlign: 'center' }}>{'\u20B9'} {money(total || 0)}</Text>
      </View>
      {edit}
    </TouchableOpacity>
  );
}

// right: the same line at the right edge (our shop next to the supplier, Yamuna 2026-12-15)
function SupplierLine({ name, gstin, address, phone, onEdit, right, icon = 'truck', gstinMissing, noName }) {
  const narrow = useWindowDimensions().width < 600; // phone: three columns, so the GSTIN number alone, a bit smaller
  const edit = !!onEdit && (
    <TouchableOpacity onPress={onEdit} hitSlop={10} accessibilityLabel={icon === 'shop' ? 'Change shop' : 'Edit supplier'}
      style={[pg.editCol, !right && { width: 'auto', paddingLeft: 14 }]}>
      <FontIcon name="pencil" size={15} color={G.dark} />
    </TouchableOpacity>
  );
  // name on the first line, GSTIN under it, then address / phone (two of these share one row: supplier | shop)
  const under = [pg.supLineSub, { marginTop: 2 }, right ? { textAlign: 'right' } : { marginLeft: narrow ? 0 : 21 }];
  // phones: two columns, the details then the pencil in a column of its own (Yamuna, 2026-12-15)
  const details = (
    <View style={[right ? { flex: 1 } : { flexShrink: 1 }, right && { alignItems: 'flex-end' }]}>
      {!noName && <View style={{ flexDirection: 'row', alignItems: 'center', maxWidth: '100%' }}>
        <FontIcon name={icon} size={14} color={D.subtle} />
        <Text style={[pg.supLineName, { flexShrink: 1 }]} numberOfLines={2}>{name || (icon === 'shop' ? 'Shop' : 'Supplier')}</Text>
      </View>}
      <Text style={[...under, noName && { marginLeft: 0 }, !gstin && gstinMissing && { color: C.warn, fontWeight: '700' }]}>
        {gstin ? (narrow ? <Text style={{ color: D.ink, fontWeight: '600', fontSize: 11 }}>{gstin}</Text>
          : <>GSTIN <Text style={{ color: D.ink, fontWeight: '600' }}>{gstin}</Text></>) : gstinMissing || 'No GSTIN'}</Text>
      {!!(address || phone) && <Text style={[...under, noName && { marginLeft: 0 }]}>{[address, phone].filter(Boolean).join(' \u00B7 ')}</Text>}
    </View>
  );
  // every screen size (2026-12-15): two columns, the details then the pencil in a column of its own.
  // supplier (left): only as wide as its text, so its pencil sits right next to it; shop (right): pencil at the edge
  return (
    <TouchableOpacity activeOpacity={0.7} disabled={!onEdit} onPress={onEdit}
      style={[pg.supLine, { flexDirection: 'row', alignItems: 'center' }, !right && { alignSelf: 'flex-start', maxWidth: '100%' }]}>
      {details}
      {edit}
    </TouchableOpacity>
  );
}

// One invoice to pick (+ on a saved invoice): a round mark, the invoice number and its date / total
function InvoiceOption({ on, title, sub, onPress }) {
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: !!on }}
      style={[pg.invOpt, on && { borderColor: C.btn, backgroundColor: '#E6F4EA' }]}>
      <View style={[pg.radio, on && { borderColor: C.btn }]}>{on && <View style={pg.radioDot} />}</View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: G.ink, fontWeight: '800', fontSize: 15 }}>{title}</Text>
        {!!sub && <Text style={{ color: G.mute, fontSize: 13 }}>{sub}</Text>}
      </View>
    </TouchableOpacity>
  );
}

// The items of one invoice by Category -> Model -> each item (Yamuna, 2026-12-15): Phones, TVs, Accessories, each with
// its models (A-Z; brand + model name) and their items. Every category and model folds (▾ open / ▸ closed): categories
// start open, models start closed with their units and total. groups = [[key, rows]] (groupRows); render draws one
// item; noCat = models only (the page already groups by category).
const catOf = r => (r.category === 'phone' || r.category === 'tv' ? r.category : 'accessory');
const unitsOfRows = rs => rs.reduce((n, r) => n + (parseInt(r.qty, 10) || 0), 0);
const sellOfRows = rs => rs.reduce((n, r) => n + (Number(r.qty) || 0) * (Number(r.price) || Number(r.rate) || 0), 0);
const unitWord = n => `${n} ${n === 1 ? 'Unit' : 'Units'}`;
function CatBrandList({ groups, render, noCat }) {
  const [shut, setShut] = useState({});   // categories closed: { phone: true }
  const [opened, setOpened] = useState({}); // models open: { 'phone|oppo|k14x': true }
  if (!groups.length) return null;
  return ['phone', 'tv', 'accessory'].map(c => {
    const gs = groups.filter(([, rs]) => catOf(rs[0]) === c);
    if (!gs.length) return null;
    const models = new Map();
    for (const g of gs) {
      const r = g[1][0], brand = String(r.brand || '').trim(), name = String(r.name || '').trim() || 'No Name';
      const title = brand && !name.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${name}` : name;
      const k = `${c}|${title.toLowerCase()}`;
      if (!models.has(k)) models.set(k, { k, title, gs: [] });
      models.get(k).gs.push(g);
    }
    const all = gs.flatMap(([, rs]) => rs), catOpen = noCat || !shut[c];
    return (
      <View key={c}>
        {!noCat && (
          <TouchableOpacity activeOpacity={0.7} onPress={() => setShut(x => ({ ...x, [c]: !x[c] }))} style={pg.catHead}
            accessibilityLabel={`${catOpen ? 'Close' : 'Open'} ${c}`}>
            <Text style={pg.fold}>{catOpen ? '\u25BE' : '\u25B8'}</Text>
            <Text style={pg.catHeadText}>{c === 'phone' ? 'Phones' : c === 'tv' ? 'TVs' : 'Accessories'}</Text>
            <Text style={pg.catHeadUnits}>{unitWord(unitsOfRows(all))}</Text>
          </TouchableOpacity>
        )}
        {catOpen && [...models.values()].sort((a, b) => a.title.localeCompare(b.title)).map(m => {
          const rows = m.gs.flatMap(([, rs]) => rs), open = !!opened[m.k];
          return (
            <View key={m.k}>
              <TouchableOpacity activeOpacity={0.7} onPress={() => setOpened(x => ({ ...x, [m.k]: !x[m.k] }))} style={pg.modelHead}
                accessibilityLabel={`${open ? 'Close' : 'Open'} ${m.title}`}>
                <Text style={[pg.fold, { color: D.teal }]}>{open ? '\u25BE' : '\u25B8'}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={pg.modelHeadText}>{m.title}</Text>
                  <Text style={pg.modelHeadSub}>{unitWord(unitsOfRows(rows))}{m.gs.length > 1 ? ` \u00B7 ${m.gs.length} variants` : ''}</Text>
                </View>
                <Text style={pg.modelHeadAmt}>{'\u20B9'} {money(sellOfRows(rows))}</Text>
              </TouchableOpacity>
              {open && m.gs.map(render)}
            </View>
          );
        })}
      </View>
    );
  });
}

// Rows by group (see withIds), in invoice order: [[group, [rows]]]
function groupRows(rows) {
  const m = new Map();
  for (const r of rows) { if (!m.has(r.group)) m.set(r.group, []); m.get(r.group).push(r); }
  return [...m.entries()];
}

// One product of an invoice (the imported page and the saved invoice list): name and category, brand and details,
// quantity, purchase price per unit and the total item cost. No picture.
// colour name -> a dot colour (unknown colours: grey)
const DOT = { black: '#1F2937', white: '#F3F4F6', blue: '#3B82F6', green: '#22C55E', red: '#EF4444', violet: '#8B5CF6', purple: '#8B5CF6',
  pink: '#EC4899', gold: '#D4A017', silver: '#C0C4CC', grey: '#9CA3AF', gray: '#9CA3AF', orange: '#F97316', yellow: '#EAB308',
  brown: '#92400E', titanium: '#878681', cream: '#F5E9D3', lavender: '#B57EDC', mint: '#98E2C6', navy: '#1E3A8A', teal: '#14B8A6' };
const dotOf = c => { const w = String(c || '').toLowerCase().split(/[^a-z]+/).find(x => DOT[x]); return w ? DOT[w] : '#9CA3AF'; };
const CAT_PILL = { phone: ['#E8EEFF', '#1D4ED8'], tv: ['#F1E8FF', '#6D28D9'], accessory: ['#FFF3E0', '#B45309'] };

// One item card (Yamuna's design, 2026-12-15): name + type pill, trash; brand · colour dot · memory · RAM; a dashed line;
// units (with - / + only where the quantity can change: onQty) x rate; the green Total Item Cost box.
function ItemRow({ rs, onPress, onDelete, dim, note, onQty }) {
  const r = rs[0];
  const units = rs.reduce((n, x) => n + (parseInt(x.qty, 10) || 0), 0);
  // Total Item Cost: the selling price x quantity (the purchase price only when no selling price is set)
  const amount = rs.reduce((t2, x) => t2 + (Number(x.qty) || 0) * (Number(x.price) || Number(x.rate) || 0), 0);
  const cat = catOf(r);
  const pill = CAT_PILL[cat];
  const bits = cat === 'accessory' ? [r.subcategory, r.color] : cat === 'phone' ? [r.color, r.storage, r.ram && `${r.ram} RAM`] : [r.inch && `${r.inch} Inch`, r.color];
  const pending = r.category === 'phone' ? rs.filter(x => !x.imei).length : 0;
  const dotSep = <Text style={pg.icSep}> {'\u2022'} </Text>;
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} disabled={!onPress} style={[pg.ic, dim && { opacity: 0.55 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
          <Text style={pg.icName}>{r.name}</Text>
          <View style={[pg.icPill, { backgroundColor: pill[0] }]}>
            <Text style={[pg.icPillText, { color: pill[1] }]}>{cat === 'phone' ? 'Phone' : cat === 'tv' ? 'TV' : 'Accessory'}</Text>
          </View>
        </View>
        {!!onDelete && (
          <TouchableOpacity onPress={onDelete} accessibilityLabel="Delete this item" hitSlop={10} style={{ paddingLeft: 10, paddingTop: 2 }}>
            <TrashIcon color={C.warn} size={20} />
          </TouchableOpacity>
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
        {!!r.brand && <Text style={pg.icBrand}>{r.brand}</Text>}
        {bits.filter(Boolean).map((b, i) => (
          <React.Fragment key={i}>
            {(i > 0 || !!r.brand) && dotSep}
            {b === r.color && <View style={[pg.icDot, { backgroundColor: dotOf(b) }]} />}
            <Text style={pg.icSub}>{b}</Text>
          </React.Fragment>
        ))}
      </View>
      {!!note && <Text style={{ color: G.green, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{note}</Text>}
      {!!pending && <Text style={{ color: '#B26A00', fontSize: 12, marginTop: 2 }}>IMEI pending {pending}</Text>}
      <View style={pg.icDash} />
      {/* "Purchase Price" at the left, "qty × price" right-aligned (Yamuna, 2026-12-15) */}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[pg.icHead, { flex: 1, marginBottom: 0 }]}>Purchase Price</Text>
        <View style={[{ flexDirection: 'row', alignItems: 'center' }, !!onQty && pg.icQty]}>
          {!!onQty && (
            <TouchableOpacity onPress={() => onQty(-1)} disabled={units <= 1} accessibilityLabel="One less" hitSlop={6} style={[pg.icStep, units <= 1 && { opacity: 0.4 }]}>
              <Text style={pg.icStepText}>{'\u2212'}</Text>
            </TouchableOpacity>
          )}
          <Text style={[pg.icRateText, !!onQty && { marginHorizontal: 10 }]}>{units}</Text>
          {!!onQty && (
            <TouchableOpacity onPress={() => onQty(1)} accessibilityLabel="One more" hitSlop={6} style={[pg.icStep, { backgroundColor: '#1D4ED8' }]}>
              <Text style={[pg.icStepText, { color: '#fff' }]}>+</Text>
            </TouchableOpacity>
          )}
        </View>
        <Text style={pg.icRateText}> {'\u00D7'} {'\u20B9'} {money(Number(r.rate) || 0)}</Text>
      </View>
      <View style={pg.icTotal}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: G.ink, fontWeight: '800', fontSize: 14 }}>Total Item Cost</Text>
          <Text style={{ color: '#2F855A', fontSize: 12 }}>incl. of GST</Text>
        </View>
        <Text style={pg.icTotalAmt}>{'\u20B9'} {money(amount)}</Text>
      </View>
    </TouchableOpacity>
  );
}

const pg = StyleSheet.create({
  // + on a saved invoice: the invoices to pick, and the captions over the items already on it / added now
  invOpt: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: '#D5DAD8', borderRadius: 10, padding: 10, marginBottom: 8, backgroundColor: '#fff' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#8A9692', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#0A8F78' },
  itemsCap: { color: '#5F6B66', fontWeight: '700', fontSize: 12, letterSpacing: 0.4, paddingHorizontal: 12, paddingTop: 10 },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderWidth: 1.5, borderColor: C.line, borderRadius: 11, paddingLeft: 13, paddingRight: 3, minHeight: 46, marginBottom: 10 },
  // Stock page look (2026-12-16)
  tab: { flex: 1, minHeight: 38, borderWidth: 1.5, borderColor: C.line, borderRadius: 999, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tabOn: { borderColor: C.btn, backgroundColor: C.btn },
  tabText: { color: C.mute, fontSize: 13, fontWeight: '700' },
  addNew: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 12, backgroundColor: C.btn,
    shadowColor: C.ink, shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  addNewText: { color: '#fff', fontSize: 16, fontWeight: '800', marginLeft: 8, flexShrink: 1 },
  controls: { paddingTop: 15, paddingHorizontal: 15, borderWidth: 1, borderColor: C.line, borderRadius: 15, backgroundColor: '#fff', overflow: 'hidden', marginBottom: 14,
    shadowColor: C.ink, shadowOpacity: 0.04, shadowRadius: 11, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4, marginHorizontal: -15, paddingHorizontal: 15, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg },
  entryTop: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 10, paddingVertical: 6, paddingLeft: 12, paddingRight: 6, marginBottom: 10 },
  entryTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: G.ink },
  entryX: { color: C.btn, fontSize: 22, fontWeight: '800' },
  invCard: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: G.line, marginBottom: 10, overflow: 'hidden' },
  supCard: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: G.line, marginBottom: 13, overflow: 'hidden',
    shadowColor: C.ink, shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  // page title and the supplier line (Overview style: D colours from Menu.js)
  pageTitle: { fontWeight: '800', color: D.ink, fontSize: 22, letterSpacing: -0.5, marginTop: 4 },
  supLine: { marginTop: 6, marginBottom: 12 },
  partyRow: { flexDirection: 'row', alignItems: 'flex-start' },
  editCol: { width: 30, alignItems: 'flex-end', justifyContent: 'center', alignSelf: 'stretch' },
  invRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DCE8E2' },
  catHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#E2F1EB', paddingHorizontal: 12, paddingVertical: 7, marginTop: 6 },
  catHeadText: { flex: 1, color: '#14213D', fontWeight: '800', fontSize: 15 },
  catHeadUnits: { color: '#0E5A3C', fontWeight: '700', fontSize: 13 },
  fold: { width: 18, color: '#0E5A3C', fontSize: 15, fontWeight: '800' },
  modelHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 9, backgroundColor: '#F1F3F2', borderBottomWidth: 1, borderBottomColor: '#E2E7E4' },
  modelHeadText: { color: D.teal, fontWeight: '800', fontSize: 14 },
  modelHeadSub: { color: G.mute, fontSize: 12, marginTop: 1 },
  modelHeadAmt: { color: G.green, fontWeight: '800', fontSize: 13, marginLeft: 8 },
  popBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
  popCard: { backgroundColor: '#fff', borderRadius: 16, maxHeight: '88%', overflow: 'hidden', width: '100%', maxWidth: 560, alignSelf: 'center' },
  popHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#E2F1EB', paddingHorizontal: 14, paddingVertical: 12 },
  popTitle: { flex: 1, color: '#14213D', fontWeight: '800', fontSize: 17 },
  supLineName: { color: D.teal, fontWeight: '700', fontSize: 13, marginLeft: 7 },
  supLineSub: { color: D.subtle, fontSize: 12 },
  supDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: D.subtle, marginHorizontal: 9 },
  supName: { fontWeight: '800', color: G.ink, fontSize: 17, textDecorationLine: 'underline' },
  supHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, paddingHorizontal: 14, paddingVertical: 14 },
  pill: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#C6E6CF', paddingHorizontal: 12, paddingVertical: 4, marginLeft: 8 },
  totalBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 22, backgroundColor: '#0E2A3A', marginHorizontal: -13, marginBottom: -13 },
  totalLabel: { color: '#fff', fontSize: 14, fontWeight: '800' },
  totalSmall: { color: 'rgba(255,255,255,0.68)', fontSize: 11, marginTop: 4 },
  totalValue: { color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: -0.6, marginLeft: 12, maxWidth: 230 },
  allTotal: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 14, padding: 15, marginTop: 4, borderWidth: 1, borderColor: '#C6E6CF' },
  allPill: { backgroundColor: '#0E2A3A', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginLeft: 12 },
  invHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  expand: { width: 29, height: 29, borderRadius: 8, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  banner: { flexDirection: 'row', backgroundColor: G.soft, borderColor: '#C6E6CF', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12 },
  bannerIcon: { fontSize: 26, color: G.dark, marginRight: 12 },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 10, borderBottomWidth: 1, borderColor: G.line },
  infoIcon: { fontSize: 18, width: 30, marginTop: 2 },
  infoLabel: { color: G.mute, fontSize: 13 },
  infoValue: { color: G.ink, fontSize: 16, fontWeight: '800' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', padding: 6 },
  tile: { width: '48%', margin: '1%' },
  tileWide: { width: '98%', margin: '1%' },
  strip: { backgroundColor: G.soft, borderRadius: 8, padding: 10, marginTop: 10 },
  item: { paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: G.line },
  ic: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#DAE5E2', padding: 14, marginHorizontal: 8, marginVertical: 6,
    shadowColor: '#13282F', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  icName: { fontWeight: '800', color: '#13282F', fontSize: 18, marginRight: 8 },
  icPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  icPillText: { fontWeight: '700', fontSize: 12 },
  icBrand: { color: '#13282F', fontWeight: '700', fontSize: 14 },
  icSub: { color: '#5E7070', fontSize: 14 },
  icSep: { color: '#A9BAB6', fontSize: 14 },
  icDot: { width: 9, height: 9, borderRadius: 5, marginRight: 5, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' },
  icDash: { borderBottomWidth: 1, borderStyle: 'dashed', borderColor: '#DAE5E2', marginVertical: 12 },
  icQty: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F8F6', borderRadius: 999, paddingHorizontal: 5, paddingVertical: 4, borderWidth: 1, borderColor: '#DAE5E2' },
  icStep: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  icStepText: { fontSize: 16, fontWeight: '800', color: '#13282F', lineHeight: 18 },
  icQtyText: { color: '#5E7070', fontSize: 14, marginHorizontal: 8 },
  icTimes: { flex: 1, textAlign: 'center', color: '#A9BAB6', fontSize: 16, fontWeight: '700' },
  icRate: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F8F6', borderRadius: 999, borderWidth: 1, borderColor: '#DAE5E2', paddingHorizontal: 12, paddingVertical: 7 },
  icRateLabel: { color: '#5E7070', fontSize: 11, fontWeight: '800', letterSpacing: 0.5, marginRight: 6 },
  icHead: { color: '#5E7070', fontSize: 12, fontWeight: '700', marginBottom: 4 },
  icRateText: { color: '#13282F', fontWeight: '800', fontSize: 16 },
  icTotal: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#ECFDF3', borderWidth: 1, borderColor: '#BBF7D0', borderRadius: 12, padding: 12, marginTop: 12 },
  icEq: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#D1FAE5', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  icTotalAmt: { color: '#0E7A4F', fontWeight: '800', fontSize: 18, marginLeft: 8 },
  itemBoxes: { flexDirection: 'row', borderWidth: 1, borderColor: G.line, borderRadius: 8, marginTop: 8, overflow: 'hidden', backgroundColor: '#F7F9F8' },
  itemBox: { flex: 1, paddingHorizontal: 10, paddingVertical: 8 },
  itemTotal: { backgroundColor: G.greenBg },
  boxLabel: { color: G.mute, fontSize: 12 },
  boxValue: { color: G.ink, fontSize: 16, fontWeight: '800', marginTop: 2 },
  sumRow: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 4 },
  sumCell: { width: '50%', paddingHorizontal: 14, paddingVertical: 8 },
  grand: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.soft, borderRadius: 8, margin: 12, marginTop: 0, padding: 12 },
});
