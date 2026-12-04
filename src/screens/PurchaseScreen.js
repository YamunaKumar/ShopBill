import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, addFee, addProduct, allCategories, createPurchase, deletePurchase, findProductByEan, findManufacturer, hsnForType, saveCategory } from '../db';
import { fmtInput, fmtShow, parseInput } from '../dt';
import { money } from '../invoice';
import { CATEGORIES, DEFAULT_SUB, NEW_ITEM_CATEGORIES, OTHER, OTHER_SUBS, RAM_OPTIONS, STORAGE_OPTIONS, SUBCATS, catLabel, guessInch, isUnit, itemTypeOf, validEan } from '../catalog';
import CategoryPopup from '../CategoryPopup';
import ImportGroup, { TrashIcon } from '../ImportGroup';
import { Badge, G, GSection, Tile } from '../InvoiceUI';
import Scanner from '../Scanner';
import ShopPicker from '../ShopPicker';
import { pickPdf, readInvoiceRows, parseInvoiceRows } from '../pdfImport';
import { useShop } from '../useShop';
import { Btn, Card, Chip, DateTimeField, Field, H, Segmented, s, C } from '../ui';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const blankLine = { ean: '', category: 'phone', subcategory: DEFAULT_SUB, name: '', brand: '', color: '', storage: '', ram: '', imei: '', imei2: '', serial: '',
  hsn: '85171300', gst_rate: '18', rate: '', disc: '', price: '', mrp: '', qty: '1' };
// every invoice row gets its own id (kept when rows are removed or edited) and a group: the description and EAN
// as printed on the invoice. Rows of the same group are listed together and edited on one screen.
let uidSeq = 0;
const withIds = r => ({ ...r, uid: ++uidSeq, group: r.group || `${r.name}|${r.ean || ''}` });
const blankHead = { supplierName: '', gstin: '', address: '', phone: '', invoiceNo: '', irn: '', total: '' };

// Supplier (purchase) invoices. The purchase date is the main date of the invoice and becomes the purchase date of every stock item.
export default function PurchaseScreen() {
  const { shops, activeId, shop, pick, reload } = useShop();
  const [list, setList] = useState([]);
  const [adding, setAdding] = useState(false);
  const [h, setH] = useState(blankHead);
  const [pdate, setPdate] = useState(fmtInput());
  const [rows, setRows] = useState([]);
  const [ln, setLn] = useState(blankLine);
  const [scan, setScan] = useState(null);
  const [saving, setSaving] = useState(false);
  const [mfr, setMfr] = useState('');
  const [eanMsg, setEanMsg] = useState('');
  const [found, setFound] = useState(null); // product matched by EAN
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(false); // the form was filled from a PDF
  const [importNote, setImportNote] = useState([]); // things to check on the imported invoice
  const [hideEntry, setHideEntry] = useState(false); // form opened from Import: show only the imported items
  const [invBuyer, setInvBuyer] = useState(null); // "Bill to" on the imported invoice: { name, gstin, address }
  const [importInfo, setImportInfo] = useState(''); // notes that are not problems (service charges left out)
  const [knownSup, setKnownSup] = useState(null); // the invoice's supplier is already saved: shown read-only
  const [newProds, setNewProds] = useState([]); // invoice items not in the Products list: details to add here
  const [savingProds, setSavingProds] = useState(false);
  const [customCats, setCustomCats] = useState([]); // categories the shop added (Smart Watch...)
  const [catFor, setCatFor] = useState(null); // index of the new item whose category popup is open
  const [editSup, setEditSup] = useState(false); // Supplier Information open for editing
  const [editInv, setEditInv] = useState(false); // Invoice Information open for editing
  const [editShop, setEditShop] = useState(false); // shop picker shown
  const [view, setView] = useState(null); // a saved invoice opened from the list: { p, shop }
  const [savedRows, setSavedRows] = useState({}); // purchase id -> its saved items, as invoice rows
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
        uid: `s${l.pl_id}`, group: `${l.pl_name}|${l.ean || ''}`, inv_id: l.inv_id, saved: true,
        name, category: l.category, subcategory: l.subcategory, brand: l.brand, color: l.color, storage: l.storage, ram: l.ram,
        inch: l.inch, imei: l.imei || '', imei2: l.imei2 || '', serial: l.serial || '', manufacturer: l.manufacturer,
        ean: l.ean, article_no: l.article_no, hsn: l.hsn, gst_rate: l.gst_rate,
        qty: l.qty, rate: String(l.rate), disc: l.disc || 0, price: String(l.price || l.rate),
      });
    }
    setSavedRows(byInv);
    setCustomCats(await allCategories());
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
  const setL = k => v => setLn(x => ({ ...x, [k]: v }));
  // the selling price starts as the purchase rate (incl. GST) and follows it until it is typed
  const setLRate = v => setLn(x => ({ ...x, rate: v, price: x.priceTyped ? x.price : v }));
  const setLPrice = v => setLn(x => ({ ...x, price: v, priceTyped: true }));
  const isPhone = ln.category === 'phone';
  const isTv = ln.category === 'tv';
  const oneEach = isUnit(ln.category); // phones and TVs: qty 1, one per IMEI / serial number
  React.useEffect(() => { let on = true; findManufacturer(ln.brand).then(m => on && setMfr(m || '')); return () => { on = false; }; }, [ln.brand]);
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
    setRows(r => [...r, withIds({ ...ln, name: ln.name.trim(), rate, qty, imei: i1, imei2: i2, serial: ln.serial.trim(),
      subcategory: ln.category === 'accessory' ? ln.subcategory : null, gst_rate: Number(ln.gst_rate) || 0, price: String(Number(ln.price) || rate),
      priceTyped: true, disc: Number(ln.disc) || 0 })]);
    setLn({ ...blankLine, category: ln.category, subcategory: ln.subcategory, hsn: ln.hsn, gst_rate: ln.gst_rate });
    setEanMsg(''); setFound(null);
  };
  const addLine = () => {
    const rate = Number(ln.rate), qty = oneEach ? 1 : parseInt(ln.qty, 10);
    if (!ln.name.trim()) return Alert.alert(oneEach ? 'Enter the model name' : 'Enter the item name');
    if (isTv && !ln.serial.trim()) return Alert.alert('Enter the serial number', 'Each TV is tracked by its serial number.');
    if (ln.serial.trim() && rows.some(r => r.serial === ln.serial.trim())) return Alert.alert('Serial number already on this invoice');
    if (!(rate > 0)) return Alert.alert('Enter the rate (including tax) from the invoice');
    if (!(qty >= 1)) return Alert.alert('Quantity must be 1 or more');
    if (Number(ln.disc) < 0 || Number(ln.disc) >= rate * qty) return Alert.alert('Check the discount', 'The discount must be less than the item amount.');
    const i1 = ln.imei.trim(), i2 = ln.imei2.trim();
    if (isPhone && !validEan(ln.ean)) return Alert.alert('Enter the EAN', 'Phones need the EAN (8 to 13 digits) printed on the supplier invoice or the box.');
    if (ln.ean && !validEan(ln.ean)) return Alert.alert('Check the EAN', 'An EAN has 8 to 13 digits (usually 13).');
    if (isPhone && !i1) return Alert.alert('Enter IMEI 1', 'Phones are tracked by IMEI. On the supplier invoice it is usually printed as "Batch".');
    if (i1 && i1 === i2) return Alert.alert('IMEI 1 and IMEI 2 are the same');
    const taken = rows.find(r => r.category === 'phone' && [i1, i2].filter(Boolean).some(x => x === r.imei || x === r.imei2));
    if (taken) return Alert.alert('IMEI already on this invoice', taken.name);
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
    setH(blankHead); setRows([]); setLn(blankLine); setPdate(fmtInput()); setImportNote([]); setHideEntry(false); setInvBuyer(null); setImportInfo('');
    setImported(false); setKnownSup(null); setNewProds([]); setOpenGroup(null); lastRows.current = null; hsnFix.current = {}; setAdding(false);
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
      ? `${r.charges.map(c => `${c.name} Rs. ${money(c.amount)}`).join(', ')} is a service charge: not added to stock or to this purchase total.` : '';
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
    setNewProds(r.unknown.map(u => ({ ...u, hsnIn: u.hsn, brand: u.brand || '', subcategory: u.subcategory || DEFAULT_SUB,
      otherSub: '', feeName: u.model || '', custom: null, invoiceModel: u.model })));
    setPdate(fmtInput(when));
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

  // "Add product details": save the new products, then read the same PDF again so the items pick them up.
  const setNP = (i, k) => v => setNewProds(x => x.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const saveNewProducts = async () => {
    if (savingProds) return;
    for (const p of newProds) {
      const what = p.invoiceModel || 'Item';
      if (!(p.category === OTHER && p.otherSub === 'Fee') && !(p.model || '').trim()) return Alert.alert('Enter the model name', what);
      if (p.category === OTHER) {
        if (!p.otherSub) return Alert.alert('Fee or Product?', `${what}: choose Fee or Product under Other.`);
        if (p.otherSub === 'Fee') { if (!p.feeName.trim()) return Alert.alert('Enter the fee name', what); continue; }
        if (!p.custom) return Alert.alert('Choose the category', `${what}: tap "Choose category" and pick Mobile, Accessories, TV or New.`);
        continue; // the popup checked brand and HSN
      }
      if (!/^\d{4,8}$/.test((p.hsn || '').trim())) return Alert.alert('Check the HSN', `${what}: the HSN should be 4 to 8 digits.`);
      if (!p.brand.trim()) return Alert.alert('Enter the brand', `${what}: enter the brand name.`);
    }
    setSavingProds(true);
    try {
      for (const p of newProds) {
        if (p.category === OTHER && p.otherSub === 'Fee') {
          // remembered by the HSN and text printed on the invoice: from now on a service charge, never stock
          await addFee({ name: p.feeName, hsn: p.hsnIn || '', match: p.match });
          continue;
        }
        const c = p.category === OTHER ? p.custom : null;
        const hsn = c ? c.hsn : p.hsn.trim();
        if (hsn !== p.hsnIn) hsnFix.current[p.key] = hsn; // the invoice line uses the corrected HSN too
        const category = c ? await saveCategory(c.name, c.extra.map(e => e.k)) : p.category;
        await addProduct({ hsn, ean: p.ean, article_no: p.article_no, model: p.model.trim(), invoice_name: p.invoiceModel, brand: c ? c.brand : p.brand.trim(), category,
          subcategory: category === 'accessory' ? p.subcategory : null, gst_rate: c ? c.gst_rate : p.gst_rate,
          color: c ? c.color : null, extra: c ? Object.fromEntries(c.extra.filter(e => e.v).map(e => [e.k, e.v])) : null });
      }
      setCustomCats(await allCategories());
      if (lastRows.current) await applyImport(lastRows.current);
      Alert.alert('Saved', 'The invoice was read again with these details. Check the items, then tap Save supplier invoice.');
    } catch (e) {
      Alert.alert('Could not add the product', String(e.message));
    } finally { setSavingProds(false); }
  };
  // the category popup (Other > Product): Mobile / Accessories / TV become that category; a saved or new category stays
  // under Other with its details
  const onCategory = res => {
    const i = catFor;
    setCatFor(null);
    setNewProds(x => x.map((p, j) => (j !== i ? p : res.category ? { ...p, category: res.category, custom: null } : { ...p, custom: res.custom })));
  };
  // edit an imported item's amount (rate incl. GST) or selling price before saving
  // Rows by group (description + EAN printed on the invoice), in invoice order: [[group, [rows]]]
  const groups = useMemo(() => groupRows(rows), [rows]);
  const removeRow = uid => setRows(x => x.filter(r => r.uid !== uid));
  // A saved invoice opened from the list: the same page as an imported one, filled from what was saved
  const openSaved = async pu => {
    const d = await db();
    const sup = await d.getFirstAsync('SELECT * FROM suppliers WHERE id=?', [pu.supplier_id]);
    const sh = await d.getFirstAsync('SELECT * FROM shops WHERE id=?', [pu.shop_id]);
    setView({ p: pu, shop: sh });
    setH({ supplierName: (sup && sup.name) || '', gstin: (sup && sup.gstin) || '', address: (sup && sup.address) || '', phone: (sup && sup.phone) || '',
      invoiceNo: pu.invoice_no, irn: pu.irn || '', total: String(pu.total) });
    setPdate(fmtInput(new Date(pu.purchase_date)));
    setRows((savedRows[pu.id] || []).map(r => ({ ...r })));
    setImported(false); setImportNote([]); setImportInfo(''); setInvBuyer(null); setNewProds([]); setKnownSup(sup);
    setEditSup(false); setEditInv(false); setEditShop(false); setHideEntry(true); setAdding(true);
  };
  // on a saved invoice the item screen's Save writes to stock: names, details, IMEIs, serial numbers, selling price
  const persistPatch = async patches => {
    const d = await db();
    try {
      await d.withTransactionAsync(async () => {
        for (const [uid, pt] of Object.entries(patches)) {
          const r = rows.find(x => String(x.uid) === uid);
          if (!r || !r.inv_id) continue;
          const n = { ...r, ...pt };
          await d.runAsync('UPDATE inventory SET name=?,brand=?,color=?,storage=?,ram=?,inch=?,imei=?,imei2=?,serial=?,price=? WHERE id=?',
            [n.name, n.brand || null, n.color || null, n.storage || null, n.ram || null, n.inch || null, n.imei || null, n.imei2 || null,
             n.serial || null, Number(n.price) || 0, r.inv_id]);
          await d.runAsync('UPDATE purchase_lines SET imei=?, imei2=? WHERE inventory_id=?', [n.imei || null, n.imei2 || null, r.inv_id]);
        }
      });
      patchRows(patches);
      load();
    } catch (e) {
      Alert.alert('Could not save', /UNIQUE/i.test(String(e.message)) ? 'This IMEI is already in stock on another item.' : String(e.message));
    }
  };
  // trash on an item of the invoice being entered: all the units of that item (its group) leave this invoice
  const askDeleteGroup = (g, rs) => Alert.alert('Delete item', `Are you sure you want to delete "${rs[0].name}" (${rs.length} item(s)) from this invoice?`, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: () => setRows(x => x.filter(r => r.group !== g)) },
  ]);
  // trash on a saved supplier invoice: the invoice and the stock it added are deleted (refused if any of it was sold)
  const askDeletePurchase = pu => Alert.alert('Delete supplier invoice',
    `Are you sure you want to delete invoice ${pu.invoice_no}? Its items are taken out of stock too.`, [
      { text: 'No', style: 'cancel' },
      { text: 'Yes', style: 'destructive', onPress: async () => {
        try { await deletePurchase(pu.id); reset(); await load(); } catch (e) { Alert.alert('Cannot delete', String(e.message)); }
      } },
    ]);
  // Override Information (phones): { uid: { field: value } } for the phones and details ticked in the popup
  const patchRows = patches => setRows(x => x.map(r => (patches[r.uid] ? { ...r, ...patches[r.uid] } : r)));

  const save = async () => {
    if (saving) return;
    if (!shop) return Alert.alert('Choose a shop');
    if (!shop.gstin) return Alert.alert('Shop GST number missing', 'Add a GST number for this shop under Shop before entering supplier invoices.');
    const iso = parseInput(pdate);
    if (!iso) return Alert.alert('Check the purchase date', 'Use the format YYYY-MM-DD HH:mm, for example 2026-11-30 14:30.');
    if (!h.supplierName.trim()) return Alert.alert('Enter the supplier name');
    if (!GSTIN.test(h.gstin)) return Alert.alert('Check the supplier GST number', 'It should be 15 characters, like 33ABCDE1234F1Z5.');
    if (!h.invoiceNo.trim()) return Alert.alert('Enter the supplier invoice number');
    if (!rows.length) return Alert.alert('Add at least one item');
    if (newProds.length) return Alert.alert('Add the product details first', `${newProds.length} item(s) on this invoice are not in your Products list. Fill in "Add product details" and tap Save.`);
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
      await createPurchase({
        shop, supplier: { name: h.supplierName.trim(), gstin: h.gstin, address: h.address, phone: h.phone },
        invoiceNo: h.invoiceNo.trim(), irn: h.irn.trim(), purchaseDate: iso, invoiceTotal: Number(h.total) || 0, lines,
      });
      reset(); await load();
      Alert.alert('Supplier invoice saved', 'The items were added to stock. Their selling prices can be changed in the Stock menu.');
    } catch (e) { Alert.alert('Could not save', String(e.message)); }
    finally { setSaving(false); }
  };

  if (!adding) {
    // Saved supplier invoices, newest first: each with its items (the same rows as "Items on this Invoice") and its total.
    // Tap an invoice or one of its items to open it in the same page as an imported invoice.
    return (
      <ScrollView keyboardShouldPersistTaps="handled">
        <View style={[s.row, { marginBottom: 10 }]}>
          <Btn title="New supplier invoice" onPress={() => setAdding(true)} style={{ flex: 1, marginRight: 8 }} />
          <Btn title={importing ? 'Reading PDF...' : 'Import'} kind="ghost" onPress={importPdf} disabled={importing} style={{ flex: 1 }} />
        </View>
        {importing && <Text style={[s.mute, { marginBottom: 8 }]}>Reading the invoice. This takes a few seconds per page.</Text>}
        {!list.length && <Text style={s.mute}>No supplier invoices yet.</Text>}
        {list.map(pu => (
          <View key={pu.id} style={pg.invCard}>
            <TouchableOpacity activeOpacity={0.8} onPress={() => openSaved(pu)} style={pg.invHead}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: G.ink, fontWeight: '800', fontSize: 16 }}>{pu.sname}</Text>
                <Text style={{ color: G.mute, fontSize: 13 }}>Invoice {pu.invoice_no} {'\u00B7'} {fmtShow(pu.purchase_date)} {'\u00B7'} {pu.shop_name}</Text>
              </View>
              <TouchableOpacity onPress={() => askDeletePurchase(pu)} accessibilityLabel="Delete this supplier invoice" hitSlop={10}
                style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
                <TrashIcon color={C.warn} size={20} />
              </TouchableOpacity>
              <Text style={{ color: G.dark, fontSize: 22, marginLeft: 4 }}>{'\u203A'}</Text>
            </TouchableOpacity>
            {groupRows(savedRows[pu.id] || []).map(([g, rs]) => <ItemRow key={g} rs={rs} onPress={() => openSaved(pu)} />)}
            <View style={[pg.grand, { marginTop: 12 }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', color: G.ink, fontSize: 16 }}>Total Purchase Cost</Text>
                <Text style={{ color: G.mute }}>(Including GST)</Text>
              </View>
              <Text style={{ fontSize: 22, fontWeight: '800', color: G.green }}>{'\u20B9'} {money(pu.total)}</Text>
            </View>
          </View>
        ))}
        <View style={{ height: 30 }} />
      </ScrollView>
    );
  }

  // the shop the stock goes to, and whether it is the invoice's "Bill to"
  const own = invBuyer && invBuyer.gstin ? shops.find(x => x.gstin === invBuyer.gstin) : null;
  const viewing = !!view; // a saved invoice: details read-only, items open to fill in IMEIs and prices
  const supEditing = !viewing && (editSup || !h.supplierName || !GSTIN.test(h.gstin));
  const pageShop = viewing ? view.shop : shop;
  // the summary: as saved for a saved invoice, else worked out from the items
  const sum = viewing
    ? { taxable: view.p.taxable, tax: (view.p.cgst || 0) + (view.p.sgst || 0) + (view.p.igst || 0), total: view.p.total, round: view.p.round_off || 0, inter: !!view.p.inter_state }
    : { ...totals, inter };
  const totalUnits = rows.reduce((n, r) => n + (parseInt(r.qty, 10) || 0), 0);
  return (
    <ScrollView keyboardShouldPersistTaps="handled">
      {viewing && (
        <View style={pg.banner}>
          <Text style={pg.bannerIcon}>{'\u2714'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: G.ink, fontSize: 16 }}>Saved supplier invoice.</Text>
            <Text style={{ color: G.ink }}>Open an item to fill in missing IMEIs or serial numbers, or to change its selling price. Changes are saved to stock.</Text>
          </View>
        </View>
      )}
      {imported && (
        <View style={[pg.banner, importNote.length && { backgroundColor: '#FFF4D6', borderColor: '#E8C66A' }]}>
          <Text style={pg.bannerIcon}>{'\u24D8'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: G.ink, fontSize: 16 }}>Imported from PDF, not saved yet.</Text>
            <Text style={{ color: G.ink }}>Verify the details below and confirm the seller and shop.</Text>
            {importNote.map((n, i) => <Text key={i} style={{ color: G.ink, marginTop: 2 }}>{'\u2022'} {n}</Text>)}
          </View>
        </View>
      )}

      <GSection icon={'\u{1F3EC}'} title="Supplier Information" onEdit={viewing ? null : () => setEditSup(x => !x)} editing={supEditing}>
        {supEditing ? (
          <View style={{ padding: 12 }}>
            <Field label="Supplier GSTIN" value={h.gstin} onChangeText={onGstin} autoCapitalize="characters" maxLength={15} />
            <Field label="Supplier name" value={h.supplierName} onChangeText={setHead('supplierName')} />
            <Field label="Supplier address" value={h.address} onChangeText={setHead('address')} multiline />
            <Field label="Supplier phone / email" value={h.phone} onChangeText={setHead('phone')} />
          </View>
        ) : (
          <View style={{ paddingHorizontal: 12 }}>
            <View style={pg.infoRow}>
              <Text style={pg.infoIcon}>{'\u{1F3E2}'}</Text>
              <View style={{ flex: 1 }}>
                <Text style={pg.infoLabel}>Supplier Name</Text>
                <Text style={pg.infoValue}>{h.supplierName}</Text>
              </View>
            </View>
            <View style={[pg.infoRow, { borderBottomWidth: 0 }]}>
              <Text style={pg.infoIcon}>{'\u{1F4CD}'}</Text>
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

      <GSection icon={'\u{1F9FE}'} title="Invoice Information" onEdit={viewing ? null : () => setEditInv(x => !x)} editing={editInv}>
        {editInv ? (
          <View style={{ padding: 12 }}>
            <DateTimeField label="Purchase date and time (main date)" value={pdate} onChange={setPdate} />
            <Field label="Supplier invoice number" value={h.invoiceNo} onChangeText={setHead('invoiceNo')} autoCapitalize="characters" />
            <Field label="IRN (e-invoice, optional)" value={h.irn} onChangeText={setHead('irn')} />
            <Field label="Invoice total from the supplier invoice (to check)" value={h.total} onChangeText={setHead('total')} keyboardType="decimal-pad" />
          </View>
        ) : (
          <View style={pg.tiles}>
            <Tile icon={'\u2161'} label="GSTIN" value={h.gstin} style={pg.tileWide} />
            <Tile icon={'\u{1F4C4}'} label="Invoice Number" value={h.invoiceNo} style={pg.tileWide} />
            <Tile icon={'\u{1F4C5}'} label="Purchase Date" value={pdate} style={pg.tile} />
            <Tile icon={'\u20B9'} label="Invoice Total" value={h.total ? `\u20B9 ${money(Number(h.total) || 0)}` : ''} green style={pg.tile} />
          </View>
        )}
        {!!importInfo && <Text style={{ color: G.mute, paddingHorizontal: 12, paddingBottom: 10 }}>{importInfo}</Text>}
      </GSection>

      <GSection icon={'\u{1F3EA}'} title={imported || viewing ? 'Shop (Bill To on the Invoice)' : 'Shop (buyer)'} onEdit={viewing ? null : () => setEditShop(x => !x)} editing={editShop}>
        <View style={{ padding: 12 }}>
          {!viewing && (editShop || !shop) && <ShopPicker shops={shops} activeId={activeId} shop={shop} onPick={pick} label="Our shop (buyer on the supplier invoice)" />}
          {imported && invBuyer && invBuyer.gstin && !own ? (
            <View>
              <Text style={{ fontWeight: '700', color: G.ink, fontSize: 16 }}>{invBuyer.name || 'Name not read'}</Text>
              <Text style={{ color: G.ink }}>GSTIN: {invBuyer.gstin}</Text>
              {!!invBuyer.address && <Text style={{ color: G.mute }}>{'\u{1F4CD}'} {invBuyer.address}</Text>}
              <View style={[pg.strip, { backgroundColor: '#FDECEA' }]}>
                <Text style={{ color: C.warn }}>None of your shops has this GSTIN. Check the GSTIN under Shop, or add this as a new shop.</Text>
              </View>
              <Btn title="Add as a new shop" kind="ghost" onPress={addShopFromInvoice} style={{ marginTop: 8 }} />
            </View>
          ) : pageShop ? (
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontWeight: '800', color: G.ink, fontSize: 17 }}>{pageShop.name}</Text>
                <Text style={{ color: G.green, fontSize: 18, marginLeft: 8 }}>{'\u2705'}</Text>
              </View>
              <Text style={{ color: G.ink }}>GSTIN: {pageShop.gstin || 'not set'}</Text>
              {!!pageShop.address && <Text style={{ color: G.mute, marginTop: 2 }}>{'\u{1F4CD}'} {pageShop.address}</Text>}
              <View style={pg.strip}>
                <Text style={{ color: G.green }}>{'\u2714'}  {viewing ? 'This is your shop. The stock was added to it.' : 'This is your shop. The stock is added to it.'}</Text>
              </View>
            </View>
          ) : null}
        </View>
      </GSection>

      {!!newProds.length && (
        // invoice items that are not in the Products list yet: their details are added here, then the PDF is read again
        <View>
          <H>Add product details</H>
          <Card style={{ backgroundColor: '#FFF4D6', borderColor: '#E8C66A' }}>
            <Text style={[s.mute, { marginBottom: 8 }]}>
              These items are not in your Products list. Give each one its HSN, brand and category (Other: a Fee, or a Product
              of another category), then tap Save.
              The invoice is then read again with these details.
            </Text>
            {newProds.map((p, i) => (
              <View key={p.key} style={{ paddingTop: i ? 10 : 0, marginTop: i ? 10 : 0, borderTopWidth: i ? 1 : 0, borderColor: C.line }}>
                <Text style={{ fontWeight: '700', color: C.ink }}>{p.invoiceModel || 'Item'}</Text>
                <Text style={[s.mute, { marginBottom: 6 }]}>
                  {[p.ean && `EAN ${p.ean}`, p.article_no && `Article No. ${p.article_no}`].filter(Boolean).join(' · ') || 'No barcode on the invoice'}
                </Text>
                {!(p.category === OTHER && p.otherSub === 'Fee') && (
                  <Field label="Model name (as saved in Products)" value={p.model} onChangeText={setNP(i, 'model')} />
                )}
                <Text style={s.label}>Category</Text>
                <Segmented value={p.category} options={NEW_ITEM_CATEGORIES} onSelect={setNP(i, 'category')} />
                {p.category === OTHER ? (
                  <View>
                    <Text style={s.label}>Sub category</Text>
                    <View style={[s.row, { marginBottom: 6 }]}>
                      {OTHER_SUBS.map(x => <Chip key={x} title={x} on={p.otherSub === x} onPress={() => setNP(i, 'otherSub')(x)} />)}
                    </View>
                    {p.otherSub === 'Fee' && (
                      <View>
                        <Field label="Fee name" value={p.feeName} onChangeText={setNP(i, 'feeName')} placeholder="e.g. Delivery fee" />
                        <Text style={s.mute}>
                          HSN / SAC {p.hsnIn || '(none on the invoice)'} · Rs. {money(p.amount || 0)}. Not added to stock. Invoices with this line
                          show it as a service charge from now on.
                        </Text>
                      </View>
                    )}
                    {p.otherSub === 'Product' && (
                      <View>
                        {!!p.custom && (
                          <Text style={[s.mute, { marginBottom: 6 }]}>
                            {[p.custom.name, p.custom.brand, p.custom.color, `HSN ${p.custom.hsn}`, `GST ${p.custom.gst_rate}%`,
                              ...p.custom.extra.filter(e => e.v).map(e => `${e.k}: ${e.v}`)].filter(Boolean).join(' · ')}
                          </Text>
                        )}
                        <Btn title={p.custom ? 'Change category \u25BE' : 'Choose category \u25BE'} kind="ghost" onPress={() => setCatFor(i)} />
                      </View>
                    )}
                  </View>
                ) : (
                  <View>
                    <View style={s.row}>
                      <Field style={{ flex: 1, marginRight: 8 }} label={p.hsnIn ? 'HSN' : 'HSN (not on the invoice: type it)'} value={p.hsn}
                        onChangeText={v => setNP(i, 'hsn')(v.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" />
                      <Field style={{ flex: 1 }} label="Brand name" value={p.brand} onChangeText={setNP(i, 'brand')} />
                    </View>
                    {p.category === 'accessory' && (
                      <View>
                        <Text style={s.label}>Sub category</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 6 }}>
                          {SUBCATS.map(x => <Chip key={x} title={x} on={p.subcategory === x} onPress={() => setNP(i, 'subcategory')(x)} />)}
                        </ScrollView>
                      </View>
                    )}
                  </View>
                )}
              </View>
            ))}
            <Btn title={savingProds ? 'Saving...' : 'Save and read the invoice again'}
              onPress={saveNewProducts} disabled={savingProds} style={{ marginTop: 10 }} />
          </Card>
          <CategoryPopup item={catFor === null ? null : newProds[catFor]} customCats={customCats} onDone={onCategory} onClose={() => setCatFor(null)} />
        </View>
      )}


      <GSection icon={'\u{1F4E6}'} title={`Items on this Invoice (${groups.length})`}>
        {groups.map(([g, rs]) => (
          <ItemRow key={g} rs={rs} onPress={() => setOpenGroup(g)} onDelete={viewing ? null : () => askDeleteGroup(g, rs)} />
        ))}
        {!viewing && <View style={{ padding: 12 }}>
          {hideEntry ? (
            <Btn title="Add an item by hand" kind="ghost" onPress={() => setHideEntry(false)} />
          ) : (<>
        <Segmented value={ln.category} options={CATEGORIES} onSelect={switchCat} />
        {ln.category === 'accessory' && (
          <View>
            <Text style={s.label}>Accessory type</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {SUBCATS.map(x => <Chip key={x} title={x} on={ln.subcategory === x} onPress={() => { setL('subcategory')(x); applyType('accessory', x); }} />)}
            </ScrollView>
          </View>
        )}
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label={isPhone ? 'EAN (required for phones)' : 'EAN'} value={ln.ean} onChangeText={onEan} keyboardType="number-pad" />
          <Btn title="Scan" kind="ghost" onPress={() => setScan('ean')} style={{ marginTop: 8 }} />
        </View>
        {!!eanMsg && <Text style={{ color: C.main, marginBottom: 8 }}>{eanMsg}</Text>}
        <Field label={oneEach ? 'Model name' : 'Item name'} value={ln.name} onChangeText={setL('name')} />
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={ln.brand} onChangeText={setL('brand')} />
          <Field style={{ flex: 1 }} label="Colour" value={ln.color} onChangeText={setL('color')} />
        </View>
        {!!ln.brand.trim() && <Text style={[s.mute, { marginBottom: 8 }]}>Manufacturer: {mfr || 'not in the Brand list'}</Text>}
        {isPhone && (
          <View>
            <Field label="Memory (storage)" value={ln.storage} onChangeText={setL('storage')} placeholder="e.g. 128 GB" style={{ marginBottom: 6 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {STORAGE_OPTIONS.map(r => <Chip key={r} title={r} on={ln.storage === r} onPress={() => setL('storage')(ln.storage === r ? '' : r)} />)}
            </ScrollView>
            <Field label="RAM" value={ln.ram} onChangeText={setL('ram')} placeholder="e.g. 6 GB" style={{ marginBottom: 6 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {RAM_OPTIONS.map(r => <Chip key={r} title={r} on={ln.ram === r} onPress={() => setL('ram')(ln.ram === r ? '' : r)} />)}
            </ScrollView>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 1 (Batch on invoice)" value={ln.imei} onChangeText={setL('imei')} keyboardType="number-pad" />
              <Btn title="Scan" kind="ghost" onPress={() => setScan('imei')} style={{ marginTop: 8 }} />
            </View>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 2 (dual SIM)" value={ln.imei2} onChangeText={setL('imei2')} keyboardType="number-pad" />
              <Btn title="Scan" kind="ghost" onPress={() => setScan('imei2')} style={{ marginTop: 8 }} />
            </View>
          </View>
        )}
        <Field label={isTv ? 'Serial number (required for TVs)' : 'Serial number'} value={ln.serial} onChangeText={setL('serial')} autoCapitalize="characters" />
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="HSN" value={ln.hsn} onChangeText={setL('hsn')} />
          <Field style={{ flex: 1, marginRight: 8 }} label="GST %" value={ln.gst_rate} onChangeText={setL('gst_rate')} keyboardType="decimal-pad" />
          {oneEach
            ? <Field style={{ flex: 1 }} label="Qty" value="1" editable={false} />
            : <Field style={{ flex: 1 }} label="Qty" value={ln.qty} onChangeText={v => setL('qty')(v.replace(/\D/g, ''))} keyboardType="number-pad" />}
        </View>
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="Rate incl. tax (per item)" value={ln.rate} onChangeText={setLRate} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="Selling price" value={ln.price} onChangeText={setLPrice} keyboardType="decimal-pad" />
        </View>
        <Field label="Discount on this item (Rs, optional)" value={ln.disc} onChangeText={setL('disc')} keyboardType="decimal-pad" />
        <Btn title="Add item to invoice" onPress={addLine} />
          </>)}
        </View>}
      </GSection>

      <GSection icon={'\u{1F4B0}'} title="Purchase Summary">
        <View style={pg.sumRow}>
          {[['Total Products', String(groups.length)], ['Total Units', String(totalUnits)],
            ['Taxable Value', `\u20B9 ${money(sum.taxable)}`], [sum.inter ? 'Total IGST' : 'Total GST', `\u20B9 ${money(sum.tax)}`]].map(([k, v], i) => (
            <View key={k} style={[pg.sumCell, i % 2 === 1 && { borderLeftWidth: 1, borderColor: G.line }]}>
              <Text style={pg.boxLabel}>{k}</Text>
              <Text style={[pg.boxValue, { fontSize: 16 }]}>{v}</Text>
            </View>
          ))}
        </View>
        <View style={pg.grand}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: G.ink, fontSize: 17 }}>Total Purchase Cost</Text>
            <Text style={{ color: G.mute }}>(Including GST{sum.round ? `, round off ${money(sum.round)}` : ''})</Text>
          </View>
          <Text style={{ fontSize: 24, fontWeight: '800', color: G.green }}>{'\u20B9'} {money(sum.total)}</Text>
        </View>
        <Text style={{ color: G.mute, paddingHorizontal: 12, paddingBottom: 10, fontSize: 12 }}>
          {sum.inter ? 'Other state purchase (IGST)' : `Same state purchase: CGST \u20B9 ${money(sum.tax / 2)} + SGST \u20B9 ${money(sum.tax / 2)}`}
        </Text>
      </GSection>

      {viewing ? (<>
        <Btn title="Back to the supplier invoices" onPress={reset} style={{ marginBottom: 8 }} />
        <Btn title="Delete Supplier Invoice" kind="ghost" onPress={() => askDeletePurchase(view.p)} style={{ marginBottom: 40 }} />
      </>) : (<>
        <Btn title={saving ? 'Saving...' : '\u{1F4BE}  Save Supplier Invoice'} onPress={save} disabled={saving} style={{ marginBottom: 8 }} />
        <Btn title="Cancel" kind="ghost" onPress={reset} style={{ marginBottom: 40 }} />
      </>)}
      {!!openGroup && (
        <ImportGroup items={(groups.find(([g]) => g === openGroup) || [null, null])[1]} allRows={rows}
          onPatch={viewing ? persistPatch : patchRows} onRemove={removeRow} canDelete={!viewing} onClose={() => setOpenGroup(null)} />
      )}
      <Scanner visible={!!scan} onClose={() => setScan(null)} hint={scan === 'ean' ? 'Point at the EAN barcode (13 digits)' : 'Point at the IMEI barcode (15 digits)'}
        accept={scan === 'ean' ? (v => /^\d{8,13}$/.test(v)) : (v => /^\d{14,16}$/.test(v))}
        onScan={v => { const k = scan; setScan(null); if (k === 'ean') onEan(v); else setL(k)(v); }} />
    </ScrollView>
  );
}

// Rows by product (description + EAN printed on the invoice), in invoice order: [[group, [rows]]]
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
  const amount = rs.reduce((t2, x) => t2 + (Number(x.qty) || 0) * (Number(x.rate) || 0) - (Number(x.disc) || 0), 0);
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
  invCard: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, marginBottom: 14, overflow: 'hidden', paddingBottom: 0, elevation: 1 },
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
