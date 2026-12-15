import React, { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, createPurchase, deletePurchase, deletePurchaseItems, findPhoneByImei, findProductByEan, hsnForType, phoneAddedText } from '../db';
import { fmtDate, fmtShowDate, parseDate } from '../dt';
import { money } from '../invoice';
import { CATEGORIES, DEFAULT_SUB, INCH_OPTIONS, RAM_OPTIONS, STORAGE_OPTIONS, catLabel, guessInch, isUnit, itemTypeOf, validEan } from '../catalog';
import ImportGroup, { TrashIcon } from '../ImportGroup';
import SubcatChips from '../SubcatChips';
import { Badge, Chevron, G, GSection, Tile } from '../InvoiceUI';
import Scanner from '../Scanner';
import OcrScanner from '../OcrScanner';
import ShopPicker from '../ShopPicker';
import { pickPdf, readInvoiceRows, parseInvoiceRows } from '../pdfImport';
import { itemText as logItem, logAct } from '../activityLog';
import { useShop } from '../useShop';
import { isStaff } from '../sync';
import { Btn, Chip, DateTimeField, ClearX, Dropdown, Field, ScanIconButton, Segmented, cleanAmount, s, C, titleCase } from '../ui';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const blankLine = { ean: '', category: 'phone', subcategory: DEFAULT_SUB, name: '', brand: '', color: '', storage: '', ram: '', inch: '', imei: '', imei2: '', serial: '',
  hsn: '85171300', gst_rate: '18', rate: '', disc: '', price: '', mrp: '', qty: '1' };
// every invoice row gets its own id (kept when rows are removed or edited) and a group. Rows of the same group are
// listed together and edited on one screen. A phone is its own item by IMEI 1 and a TV by its IMEI / serial number
// (the model name is not unique: many phones share it); other items group by the description and EAN on the invoice.
let uidSeq = 0;
const unitGroup = r => {
  const id = r.category === 'phone' ? String(r.imei || '').trim() : r.category === 'tv' ? String(r.serial || '').trim() : '';
  return id ? `unit|${id}` : '';
};
const withIds = r => ({ ...r, uid: ++uidSeq, group: unitGroup(r) || r.group || `${r.name}|${r.ean || ''}` });
const blankHead = { supplierName: '', gstin: '', address: '', phone: '', invoiceNo: '', irn: '', total: '' };
// Invoice typed by hand (Yamuna, 2026-12-12): a random number is filled in, e.g. MAN-261212-4821
// (MAN = manual, the date, 4 random digits). It can be changed to the real supplier invoice number.
const randomInvoiceNo = () => {
  const t = new Date(), p = n => String(n).padStart(2, '0');
  return `MAN-${String(t.getFullYear()).slice(2)}${p(t.getMonth() + 1)}${p(t.getDate())}-${Math.floor(1000 + Math.random() * 9000)}`;
};

// Supplier (purchase) invoices. The purchase date is the main date of the invoice and becomes the purchase date of every stock item.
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
  const [view, setView] = useState(null); // a saved invoice opened from the list: { p, shop }
  const [savedRows, setSavedRows] = useState({}); // purchase id -> its saved items, as invoice rows
  const [openGst, setOpenGst] = useState(null); // supplier GSTIN groups opened in the list: { gstin: true }; null = only the first
  const [findQ, setFindQ] = useState('');       // list search: invoice no, supplier name or GSTIN (2026-12-13)
  const [findShop, setFindShop] = useState('all'); // list shop combo
  const [listItem, setListItem] = useState(null); // a product tapped in the list: { pid: purchase id, key: product group }
  const [openGroup, setOpenGroup] = useState(null); // the group of items being edited
  const lastRows = useRef(null); // what was read from the PDF, to read it again after products are added
  const hsnFix = useRef({}); // HSNs corrected in "Add product details": { lineKey: hsn }

  const load = useCallback(async () => {
    const d = await db();
    setList(await d.getAllAsync(
      `SELECT p.*, s.name AS sname, s.gstin AS sgstin, sh.name AS shop_name FROM purchases p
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

  const shopGst = shop && shop.gstin;
  const inter = !!(shopGst && h.gstin.length >= 2 && h.gstin.slice(0, 2) !== shopGst.slice(0, 2));
  const totals = useMemo(() => {
    let gross = 0, taxable = 0;
    // rate and selling price can be being typed (text): count them as numbers
    for (const r of rows) { const net = (Number(r.rate) || 0) * (Number(r.qty) || 0) - (Number(r.disc) || 0); gross += net; taxable += net / (1 + r.gst_rate / 100); }
    const total = Math.round(gross), tax = gross - taxable;
    return { gross, taxable, tax, total, round: total - gross };
  }, [rows]);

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
  // the phone's back button closes the page (instead of leaving Supplier invoices)
  React.useEffect(() => {
    if (!entryPage) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { closeEntry(); return true; });
    return () => sub.remove();
  });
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
    setImported(false); setKnownSup(null); setOpenGroup(null); lastRows.current = null; hsnFix.current = {}; setAdding(false);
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

  const save = async () => {
    if (saving) return;
    if (!shop) return Alert.alert('Choose a shop');
    if (!shop.gstin) return Alert.alert('Shop GST number missing', 'Add a GST number for this shop under Shop before entering supplier invoices.');
    const iso = parseDate(pdate);
    if (!iso) return Alert.alert('Check the purchase date', 'Use the format YYYY-MM-DD, for example 2026-11-30, or pick it in the calendar.');
    if (!h.supplierName.trim()) return Alert.alert('Enter the supplier name');
    // supplier GSTIN: optional on an invoice typed by hand (left empty = same-state supplier); a typed one must be valid
    if ((imported || h.gstin.trim()) && !GSTIN.test(h.gstin.trim())) {
      return Alert.alert('Check the supplier GST number', `It should be 15 characters, like 33ABCDE1234F1Z5.${imported ? '' : ' Or leave it empty.'}`);
    }
    if (!rows.length) return Alert.alert('Add at least one item');
    const noName = rows.find(r => !(r.name || '').trim());
    if (noName) return Alert.alert('Enter the model name', 'An item on this invoice has no name.');
    const noQty = rows.find(r => !(parseInt(r.qty, 10) >= 1));
    if (noQty) return Alert.alert('Check the quantity', `${noQty.name}: the quantity must be 1 or more.`);
    const bad = rows.find(r => !(Number(r.rate) > 0));
    if (bad) return Alert.alert('Check the amount', `${bad.name}: enter the amount (rate incl. GST).`);
    if (imported && invBuyer && invBuyer.gstin && !shops.some(x => x.gstin === invBuyer.gstin)) {
      return Alert.alert('Shop not found', `None of your shops has GSTIN ${invBuyer.gstin}. Tap "Add as a new shop" under Shop, or check the GSTIN under Shop.`);
    }
    if (imported && invBuyer && invBuyer.gstin && shop.gstin !== invBuyer.gstin) {
      return Alert.alert('Check the shop', `The invoice is addressed to GSTIN ${invBuyer.gstin}, but the shop chosen above has ${shop.gstin}.`);
    }
    // selling price left empty: the purchase rate
    const lines = rows.map(r => ({ ...r, qty: parseInt(r.qty, 10), rate: Number(r.rate) || 0, price: Number(r.price) || Number(r.rate) || 0,
      mrp: Number(r.mrp) || 0, disc: Number(r.disc) || 0 }));
    setSaving(true);
    try {
      const invNo = h.invoiceNo.trim() || randomInvoiceNo();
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
      <ScrollView keyboardShouldPersistTaps="handled">
        {/* search (invoice no, supplier name, supplier GSTIN) and, under it, the shop combo (Yamuna, 2026-12-13) */}
        <View style={pg.search}>
          <TextInput style={{ flex: 1, fontSize: 15, color: C.ink, paddingVertical: 10 }} value={findQ} onChangeText={setFindQ}
            placeholder="Search invoice, supplier, IMEI, model, colour..." placeholderTextColor="#8A9692" autoCapitalize="none" />
          <ClearX value={findQ} onClear={setFindQ} />
          <ScanIconButton onPress={() => setOcr('search')} />
        </View>
        <OcrScanner visible={ocr === 'search'} only={['imei', 'imei2', 'serial']} anyOne noEdit onClose={() => setOcr(null)} onResult={onOcr} />
        {/* the shop combo as wide as its text, at the right; then the two buttons (Yamuna, 2026-12-13) */}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 10 }}>
          <Dropdown inline value={findShop} options={[{ id: 'all', label: 'All shops' }, ...shops.map(x => ({ id: String(x.id), label: x.name }))]} onSelect={setFindShop} />
        </View>
        <View style={[s.row, { marginBottom: 10 }]}>
          <Btn title="New supplier invoice" onPress={startHand} style={{ flex: 1, marginRight: 8 }} />
          <Btn title={importing ? 'Reading PDF...' : 'Import'} kind="ghost" onPress={importPdf} disabled={importing} style={{ flex: 1 }} />
        </View>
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
              <TouchableOpacity activeOpacity={0.8} onPress={() => toggle(g, n)} style={pg.supHead}>
                <Text style={{ flex: 1, fontWeight: '800', color: G.ink, fontSize: 17 }} numberOfLines={1}>{g.gstin ? `GSTIN: ${g.gstin}` : `${g.name || 'Supplier'} (no GSTIN)`}</Text>
                <View style={pg.pill}>
                  <Text style={{ color: G.green, fontWeight: '700' }}>{g.items.length} {g.items.length === 1 ? 'Invoice' : 'Invoices'}</Text>
                </View>
                <View style={{ width: 30, alignItems: 'center' }}><Chevron up={isOpen(g, n)} color={G.ink} /></View>
              </TouchableOpacity>
              {isOpen(g, n) && (
                <View style={{ padding: 10 }}>
                  {g.items.map(pu => (
                    <View key={pu.id} style={pg.invCard}>
                      <TouchableOpacity activeOpacity={0.8} onPress={() => openSaved(pu)} style={pg.invHead}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: G.ink, fontWeight: '800', fontSize: 16 }}>{pu.sname}</Text>
                          <Text style={{ color: G.mute, fontSize: 13 }}>Invoice {pu.invoice_no || '(no number)'} {'\u00B7'} {fmtShowDate(pu.purchase_date)}</Text>
                        </View>
                        <TouchableOpacity onPress={() => askDeletePurchase(pu)} accessibilityLabel="Delete this supplier invoice" hitSlop={10}
                          style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
                          <TrashIcon color={C.warn} size={20} />
                        </TouchableOpacity>
                        <Text style={{ color: G.ink, fontSize: 22, marginLeft: 4 }}>{'\u203A'}</Text>
                      </TouchableOpacity>
                      {/* the header opens the whole invoice; each product opens its own item popup */}
                      {groupRows(shownRows[pu.id] || []).map(([k, rs]) => <ItemRow key={k} rs={rs} onPress={() => setListItem({ pid: pu.id, key: k })}
                        onDelete={() => askDeleteSavedItem(pu, rs)} />)}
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
        {!!found.length && (
          // the total of all the listed supplier invoices
          <View style={pg.allTotal}>
            <View style={{ flex: 1, paddingRight: 12, borderRightWidth: 1, borderColor: G.green }}>
              <Text style={{ fontWeight: '800', color: G.ink, fontSize: 16 }}>Total Invoice Amount</Text>
              <Text style={{ color: G.ink }}>{findQ.trim() || findShop !== 'all' ? '(Invoices listed)' : '(All Suppliers)'}</Text>
            </View>
            <View style={pg.allPill}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 20 }}>{'\u20B9'} {money(found.reduce((t2, pu) => t2 + (pu.total || 0), 0))}</Text>
            </View>
          </View>
        )}
        <View style={{ height: 30 }} />
        {!!listItem && (() => {
          const base = savedRows[listItem.pid] || [];
          const g = groupRows(base).find(([k]) => k === listItem.key);
          return g ? (
            <ImportGroup items={g[1]} allRows={Object.values(savedRows).flat()} canDelete={false}
              onPatch={patches => saveToStock(base, patches)} onRemove={() => {}} onClose={() => setListItem(null)} lockQty />
          ) : null;
        })()}
      </ScrollView>
    );
  }

  // the shop the stock goes to, and whether it is the invoice's "Bill to"
  const own = invBuyer && invBuyer.gstin ? shops.find(x => x.gstin === invBuyer.gstin) : null;
  const viewing = !!view; // a saved invoice: details read-only, items open to fill in IMEIs and prices
  const supEditing = !viewing && (editSup || !h.supplierName || (!!(imported || h.gstin) && !GSTIN.test(h.gstin)));
  const pageShop = viewing ? view.shop : shop;
  // the summary: as saved for a saved invoice, else worked out from the items
  const sum = viewing
    ? { taxable: view.p.taxable, tax: (view.p.cgst || 0) + (view.p.sgst || 0) + (view.p.igst || 0), total: view.p.total, round: view.p.round_off || 0, inter: !!view.p.inter_state }
    : { ...totals, inter };
  const totalUnits = rows.reduce((n, r) => n + (parseInt(r.qty, 10) || 0), 0);
  // Total Selling Cost: all the items' Total Item Cost added up (selling price x quantity; purchase price when no selling price)
  const totalSell = rows.reduce((n, r) => n + (Number(r.qty) || 0) * (Number(r.price) || Number(r.rate) || 0), 0);
  const scanners = (<>
      <OcrScanner visible={!!ocr} only={ocr && ocr !== 'all' ? [ocr] : null} onClose={() => setOcr(null)} onResult={onOcr} />
      <Scanner visible={!!scan} want={scan} onClose={() => setScan(null)} hint={scan === 'ean' ? 'Point at the EAN barcode (13 digits)' : scan === 'serial' ? 'Point at the IMEI / serial number barcode' : 'Point at the IMEI barcode (15 digits)'}
        accept={scan === 'ean' ? (v => /^\d{8,13}$/.test(v)) : scan === 'serial' ? (v => v.length >= 4) : (v => /^\d{14,16}$/.test(v))}
        onScan={v => { const k = scan; setScan(null); if (k === 'ean') onEan(v); else setL(k)(v); }} />
  </>);
  // New item, same look and order as Stock -> Add stock (Yamuna, 2026-12-13): phones: Scan box label, IMEI 1, IMEI 2,
  // Brand | Model, Color, Memory, RAM, Serial No, prices, Qty. TVs: Serial No, Brand | Inch, Model. Accessories: type
  // chips, Brand | Item name, Color. The purchase date is the invoice's. Scan = photo of the label, that value only.
  const entryFields = (<>
        <Segmented value={ln.category} options={CATEGORIES} onSelect={switchCat} gap={10} />
        {isPhone && <Btn title="Scan box label (auto-fill)" kind="ghost" onPress={() => setOcr('all')} style={{ marginBottom: 10 }} />}
        {ln.category === 'accessory' && (
          <View>
            <Text style={s.label}>Accessory Type</Text>
            <SubcatChips value={ln.subcategory} onSelect={x => { setL('subcategory')(x); applyType('accessory', x); }} />
          </View>
        )}
        {isPhone ? (
          <>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 1 (Batch on invoice)" value={ln.imei} onChangeText={setL('imei')} keyboardType="number-pad" />
              <Btn title="Scan" kind="ghost" onPress={() => setOcr('imei')} style={{ marginTop: 8 }} />
            </View>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 2 (dual SIM)" value={ln.imei2} onChangeText={setL('imei2')} keyboardType="number-pad" />
              <Btn title="Scan" kind="ghost" onPress={() => setOcr('imei2')} style={{ marginTop: 8 }} />
            </View>
          </>
        ) : isTv ? (
          <View style={s.row}>
            <Field style={{ flex: 1, marginRight: 8 }} label="Serial No (optional)" value={ln.serial} onChangeText={setL('serial')} autoCapitalize="characters" />
            <Btn title="Scan" kind="ghost" onPress={() => setOcr('serial')} style={{ marginTop: 8 }} />
          </View>
        ) : null}
        {isTv ? (
          <>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={ln.brand} onChangeText={setL('brand')} />
              <Field style={{ flex: 1 }} label="Inch" value={ln.inch} onChangeText={v => setL('inch')(v.replace(/[^\d.]/g, ''))} keyboardType="number-pad" />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {INCH_OPTIONS.map(x => <Chip key={x} title={`${x} Inch`} on={ln.inch === x} onPress={() => setL('inch')(x)} />)}
            </ScrollView>
            <Field label="Model" value={ln.name} onChangeText={setL('name')} />
          </>
        ) : (
          <>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={ln.brand} onChangeText={setL('brand')} />
              <Field style={{ flex: 1 }} label={isUnit(ln.category) ? 'Model' : 'Item name'} value={ln.name} onChangeText={setL('name')} />
            </View>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="Color" value={ln.color} onChangeText={setL('color')} />
              <View style={{ flex: 1 }} />
            </View>
          </>
        )}
        {isPhone && (
          <View>
            <Field label="Memory (storage)" value={ln.storage} onChangeText={setL('storage')} placeholder="e.g. 128 GB" style={{ marginBottom: 6 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {STORAGE_OPTIONS.map(r => <Chip key={r} title={r} on={ln.storage === r} onPress={() => setL('storage')(ln.storage === r ? '' : r)} />)}
            </ScrollView>
            <Field label="RAM" value={ln.ram} onChangeText={setL('ram')} placeholder="e.g. 8 GB" style={{ marginBottom: 6 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {RAM_OPTIONS.map(r => <Chip key={r} title={r} on={ln.ram === r} onPress={() => setL('ram')(ln.ram === r ? '' : r)} />)}
            </ScrollView>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="Serial No" value={ln.serial} onChangeText={setL('serial')} autoCapitalize="characters" />
              <Btn title="Scan" kind="ghost" onPress={() => setOcr('serial')} style={{ marginTop: 8 }} />
            </View>
          </View>
        )}
        {/* no HSN / GST % box: both come from the item type and are still saved */}
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="Purchase Price" value={ln.rate} onChangeText={setLRate} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="Selling Price (with GST)" value={ln.price} onChangeText={setLPrice} keyboardType="decimal-pad" />
        </View>
        {oneEach
          ? <Field label={isTv ? 'Qty (1 per serial no)' : 'Qty'} value="1" editable={false} />
          : <Field label="Qty" value={ln.qty} onChangeText={v => setL('qty')(v.replace(/\D/g, ''))} keyboardType="number-pad" />}
  </>);

  // ---- "Add items by hand": its own page. The items added are listed at the top; Back returns to the invoice,
  // where they are already under "Items on this Invoice". ----
  if (entryPage && !viewing) {
    const added = groupRows(rows.filter(r => addedHere.includes(r.uid)));
    return (
      <ScrollView keyboardShouldPersistTaps="handled">
        <View style={pg.entryTop}>
          <TouchableOpacity onPress={() => closeEntry()} hitSlop={10} style={{ paddingRight: 12, paddingVertical: 4 }} accessibilityLabel="Back to the invoice">
            <Text style={pg.entryX}>{'←'}</Text>
          </TouchableOpacity>
          <Text style={pg.entryTitle}>Add Items By Hand</Text>
        </View>
        <GSection title={`Items added (${added.length})`}>
          {added.length ? added.map(([g, rs]) => (
            <ItemRow key={g} rs={rs} onPress={() => setOpenGroup(g)} onDelete={() => askDeleteGroup(g, rs)} />
          )) : <Text style={[s.mute, { padding: 12 }]}>No items added yet. Fill in the item below and tap Add item to invoice.</Text>}
        </GSection>
        <GSection title="New item">
          <View style={{ padding: 12 }}>
            {entryFields}
            <Btn title="Add item to invoice" onPress={addLine} />
          </View>
        </GSection>
        <Btn title={added.length ? `Done: back to the invoice (${added.length} added)` : 'Back to the invoice'} kind="ghost" onPress={() => closeEntry()} style={{ marginBottom: 40 }} />
      {!!openGroup && (
        <ImportGroup items={(groups.find(([g]) => g === openGroup) || [null, null])[1]} allRows={rows}
          onPatch={viewing ? persistPatch : patchRows} onRemove={removeRow} canDelete={!viewing} lockQty={!!viewing} onClose={() => setOpenGroup(null)} />
      )}
        {scanners}
      </ScrollView>
    );
  }
  return (
    <ScrollView keyboardShouldPersistTaps="handled">
      {viewing && (
        <View style={pg.banner}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: G.ink, fontSize: 16 }}>Saved supplier invoice.</Text>
            <Text style={{ color: G.ink }}>Open an item to fill in missing IMEIs or serial numbers, or to change its selling price. Changes are saved to stock.</Text>
          </View>
        </View>
      )}
      {imported && (
        <View style={[pg.banner, importNote.length && { backgroundColor: '#FFF4D6', borderColor: '#E8C66A' }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: G.ink, fontSize: 16 }}>Imported from PDF, not saved yet.</Text>
            <Text style={{ color: G.ink }}>Verify the details below and confirm the seller and shop.</Text>
            {importNote.map((n, i) => <Text key={i} style={{ color: G.ink, marginTop: 2 }}>{'\u2022'} {n}</Text>)}
          </View>
        </View>
      )}

      <GSection title="Supplier Information" onEdit={viewing ? null : () => setEditSup(x => !x)} editing={supEditing}>
        {supEditing ? (
          <View style={{ padding: 12 }}>
            <Field label={imported ? 'Supplier GSTIN' : 'Supplier GSTIN (optional)'} value={h.gstin} onChangeText={onGstin} autoCapitalize="characters" maxLength={15} />
            <Field label="Supplier name" value={h.supplierName} onChangeText={setHead('supplierName')} />
            <Field label="Supplier address" value={h.address} onChangeText={setHead('address')} multiline />
            <Field label="Supplier phone / email" value={h.phone} onChangeText={setHead('phone')} />
          </View>
        ) : (
          <View style={{ paddingHorizontal: 12 }}>
            <View style={pg.infoRow}>
              <View style={{ flex: 1 }}>
                <Text style={pg.infoLabel}>Supplier Name</Text>
                <Text style={pg.infoValue}>{h.supplierName}</Text>
              </View>
            </View>
            <View style={[pg.infoRow, { borderBottomWidth: 0 }]}>
              <View style={{ flex: 1 }}>
                <Text style={pg.infoLabel}>Supplier Address</Text>
                <Text style={{ color: G.ink, fontSize: 15 }}>{h.address || '-'}</Text>
                {!!h.phone && <Text style={{ color: G.mute }}>{h.phone}</Text>}
                {!!knownSup && knownSup.gstin === h.gstin && <Text style={{ color: G.green, marginTop: 4 }}>Saved supplier: details from your supplier list.</Text>}
              </View>
            </View>
          </View>
        )}
      </GSection>

      <GSection title="Invoice Information" onEdit={viewing ? null : () => setEditInv(x => !x)} editing={editInv}>
        {editInv ? (
          <View style={{ padding: 12 }}>
            <DateTimeField dateOnly label="Purchase date (main date)" value={pdate} onChange={setPdate} />
            <Field label="Supplier invoice number (random number filled in; type the real one if you have it)" value={h.invoiceNo} onChangeText={setHead('invoiceNo')} autoCapitalize="characters" />
            <Field label="Invoice total from the supplier invoice (to check)" value={h.total} onChangeText={v => setHead('total')(cleanAmount(v))} keyboardType="decimal-pad" />
          </View>
        ) : (
          <View style={pg.tiles}>
            <Tile label="GSTIN" value={h.gstin} style={pg.tileWide} />
            <Tile label="Invoice Number" value={h.invoiceNo} style={pg.tileWide} />
            <Tile label="Purchase Date" value={pdate} style={pg.tile} />
            <Tile label="Invoice Total" value={h.total ? `\u20B9 ${money(Number(h.total) || 0)}` : ''} green style={pg.tile} />
          </View>
        )}
        {!!importInfo && <Text style={{ color: G.mute, paddingHorizontal: 12, paddingBottom: 10 }}>{importInfo}</Text>}
      </GSection>

      <GSection title={imported || viewing ? 'Shop (Bill To on the Invoice)' : 'Shop (buyer)'} onEdit={viewing ? null : () => setEditShop(x => !x)} editing={editShop}>
        <View style={{ padding: 12 }}>
          {!viewing && (editShop || !shop) && <ShopPicker shops={shops} activeId={activeId} shop={shop} onPick={pick} label="Our shop (buyer on the supplier invoice)" />}
          {imported && invBuyer && invBuyer.gstin && !own ? (
            <View>
              <Text style={{ fontWeight: '700', color: G.ink, fontSize: 16 }}>{invBuyer.name || 'Name not read'}</Text>
              <Text style={{ color: G.ink }}>GSTIN: {invBuyer.gstin}</Text>
              {!!invBuyer.address && <Text style={{ color: G.mute }}>{invBuyer.address}</Text>}
              <View style={[pg.strip, { backgroundColor: '#FDECEA' }]}>
                <Text style={{ color: C.warn }}>None of your shops has this GSTIN. Check the GSTIN under Shop, or add this as a new shop.</Text>
              </View>
              <Btn title="Add as a new shop" kind="ghost" onPress={addShopFromInvoice} style={{ marginTop: 8 }} />
            </View>
          ) : pageShop ? (
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontWeight: '800', color: G.ink, fontSize: 17 }}>{pageShop.name}</Text>
              </View>
              <Text style={{ color: G.ink }}>GSTIN: {pageShop.gstin || 'not set'}</Text>
              {!!pageShop.address && <Text style={{ color: G.mute, marginTop: 2 }}>{pageShop.address}</Text>}
              <View style={pg.strip}>
                <Text style={{ color: G.green }}>{viewing ? 'This is your shop. The stock was added to it.' : 'This is your shop. The stock is added to it.'}</Text>
              </View>
            </View>
          ) : null}
        </View>
      </GSection>



      <GSection title={`Items on this Invoice (${groups.length})`}>
        {groups.map(([g, rs]) => (
          <ItemRow key={g} rs={rs} onPress={() => setOpenGroup(g)} onDelete={viewing ? null : () => askDeleteGroup(g, rs)} />
        ))}
        {!viewing && <View style={{ padding: 12 }}>
          <Btn title="Add an item by hand" kind="ghost" onPress={openEntry} />
        </View>}
      </GSection>

      <GSection title="Purchase Summary">
        <View style={pg.sumRow}>
          {[['Total Products', String(groups.length)], ['Total Units', String(totalUnits)],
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
      </>) : (<>
        <Btn title={saving ? 'Saving...' : 'Save Supplier Invoice'} onPress={save} disabled={saving} style={{ marginBottom: 8 }} />
        <Btn title="Cancel" kind="ghost" onPress={reset} style={{ marginBottom: 40 }} />
      </>)}
      {!!openGroup && (
        <ImportGroup items={(groups.find(([g]) => g === openGroup) || [null, null])[1]} allRows={rows}
          onPatch={viewing ? persistPatch : patchRows} onRemove={removeRow} canDelete={!viewing} lockQty={!!viewing} onClose={() => setOpenGroup(null)} />
      )}
      {scanners}
    </ScrollView>
  );
}

// Rows by group (see withIds), in invoice order: [[group, [rows]]]
function groupRows(rows) {
  const m = new Map();
  for (const r of rows) { if (!m.has(r.group)) m.set(r.group, []); m.get(r.group).push(r); }
  return [...m.entries()];
}

// One product of an invoice (the imported page and the saved invoice list): name and category, brand and details,
// quantity, purchase price per unit and the total item cost. No picture.
function ItemRow({ rs, onPress, onDelete }) {
  const r = rs[0];
  const units = rs.reduce((n, x) => n + (parseInt(x.qty, 10) || 0), 0);
  // Total Item Cost: the selling price x quantity (the purchase price only when no selling price is set)
  const amount = rs.reduce((t2, x) => t2 + (Number(x.qty) || 0) * (Number(x.price) || Number(x.rate) || 0), 0);
  const sub = r.category === 'accessory' ? r.subcategory
    : r.category === 'phone' ? [r.storage, r.ram && `${r.ram} RAM`].filter(Boolean).join(' \u00B7 ')
      : r.category === 'tv' ? (r.inch ? `${r.inch} Inch` : '') : '';
  const pending = r.category === 'phone' ? rs.filter(x => !x.imei).length : 0;
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} style={pg.item}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
          <Text style={{ fontWeight: '800', color: G.ink, fontSize: 16 }}>{r.name}</Text>
          <Badge text={catLabel(r.category, null).replace('Accessory \u00B7 Other', 'Accessory')} />
        </View>
        {!!onDelete && (
          <TouchableOpacity onPress={onDelete} accessibilityLabel="Delete this item" hitSlop={10} style={{ paddingLeft: 10 }}>
            <TrashIcon color={C.warn} size={20} />
          </TouchableOpacity>
        )}
      </View>
      <Text style={{ color: G.mute }}>{[r.brand, sub].filter(Boolean).join(' \u2022 ') || ' '}</Text>
      <View style={pg.itemBoxes}>
        <View style={pg.itemBox}>
          <Text style={pg.boxLabel}>Quantity</Text>
          <Text style={pg.boxValue}>{units} {units === 1 ? 'Unit' : 'Units'}</Text>
        </View>
        <View style={[pg.itemBox, { borderLeftWidth: 1, borderColor: G.line }]}>
          <Text style={pg.boxLabel}>Purchase Price / Unit</Text>
          <Text style={pg.boxValue}>{'\u20B9'} {money(Number(r.rate) || 0)}</Text>
        </View>
        <View style={[pg.itemBox, pg.itemTotal]}>
          <Text style={pg.boxLabel}>Total Item Cost</Text>
          <Text style={[pg.boxValue, { color: G.green }]}>{'\u20B9'} {money(amount)}</Text>
        </View>
      </View>
      <Text style={{ fontSize: 12, color: pending ? '#B26A00' : rs.every(x => x.saved) ? G.green : G.mute, marginTop: 4 }}>
        {`Saved ${rs.filter(x => x.saved).length} of ${rs.length}${pending ? ` \u00B7 IMEI pending ${pending}` : ''} \u00B7 Tap to open`}
      </Text>
    </TouchableOpacity>
  );
}

const pg = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: C.btn, borderRadius: 8, paddingLeft: 12, marginBottom: 10 },
  entryTop: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 10, paddingVertical: 6, paddingLeft: 12, paddingRight: 6, marginBottom: 10 },
  entryTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: G.ink },
  entryX: { color: C.btn, fontSize: 22, fontWeight: '800' },
  invCard: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, marginBottom: 10, overflow: 'hidden' },
  supCard: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: G.line, marginBottom: 12, overflow: 'hidden', elevation: 2 },
  supHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, paddingHorizontal: 14, paddingVertical: 14 },
  pill: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#C6E6CF', paddingHorizontal: 12, paddingVertical: 4, marginLeft: 8 },
  allTotal: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 12, padding: 14, marginTop: 4 },
  allPill: { backgroundColor: G.dark, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginLeft: 12 },
  invHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, paddingHorizontal: 14, paddingVertical: 10 },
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
  itemBoxes: { flexDirection: 'row', borderWidth: 1, borderColor: G.line, borderRadius: 8, marginTop: 8, overflow: 'hidden', backgroundColor: '#F7F9F8' },
  itemBox: { flex: 1, paddingHorizontal: 10, paddingVertical: 8 },
  itemTotal: { backgroundColor: G.greenBg },
  boxLabel: { color: G.mute, fontSize: 12 },
  boxValue: { color: G.ink, fontSize: 16, fontWeight: '800', marginTop: 2 },
  sumRow: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 4 },
  sumCell: { width: '50%', paddingHorizontal: 14, paddingVertical: 8 },
  grand: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.soft, borderRadius: 8, margin: 12, marginTop: 0, padding: 12 },
});
