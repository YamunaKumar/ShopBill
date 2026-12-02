import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View, Alert } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { db, addFee, addProduct, allCategories, createPurchase, findProductByEan, findManufacturer, hsnForType, saveCategory } from '../db';
import { fmtInput, fmtShow, parseInput } from '../dt';
import { money } from '../invoice';
import { CATEGORIES, DEFAULT_SUB, NEW_ITEM_CATEGORIES, OTHER, OTHER_SUBS, RAM_OPTIONS, STORAGE_OPTIONS, SUBCATS, catLabel, isUnit, itemTypeOf, validEan } from '../catalog';
import CategoryPopup from '../CategoryPopup';
import ImportGroup from '../ImportGroup';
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
  const navigation = useNavigation();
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
  const [confirmed, setConfirmed] = useState(false); // imported invoice: seller and shop checked (step 1)
  const [openGroup, setOpenGroup] = useState(null); // the group of items being edited
  const lastRows = useRef(null); // what was read from the PDF, to read it again after products are added
  const hsnFix = useRef({}); // HSNs corrected in "Add product details": { lineKey: hsn }

  const load = useCallback(async () => {
    const d = await db();
    setList(await d.getAllAsync(
      `SELECT p.*, s.name AS sname, s.gstin AS sgstin, sh.name AS shop_name FROM purchases p
       LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN shops sh ON sh.id=p.shop_id ORDER BY p.purchase_date DESC, p.id DESC LIMIT 200`));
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
      priceTyped: true, mrp: ln.mrp || String(rate), disc: Number(ln.disc) || 0 })]);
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
    setH(blankHead); setRows([]); setLn(blankLine); setPdate(fmtInput()); setImportNote([]); setHideEntry(false); setInvBuyer(null); setImportInfo('');
    setImported(false); setKnownSup(null); setNewProds([]); setConfirmed(false); setOpenGroup(null); lastRows.current = null; hsnFix.current = {}; setAdding(false);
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
    // the selling price and the MRP start as the purchase rate (incl. GST); both can be changed
    setRows(r.lines.map(l => { const rate = String(Math.round(l.rate * 100) / 100); return withIds({ ...l, rate, price: l.price ? String(l.price) : rate, mrp: rate }); }));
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
      setConfirmed(false); setOpenGroup(null);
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
  const groups = useMemo(() => {
    const m = new Map();
    for (const r of rows) { if (!m.has(r.group)) m.set(r.group, []); m.get(r.group).push(r); }
    return [...m.entries()];
  }, [rows]);
  // an item saved on the group screen; the fields ticked there are copied to the other items of its group
  const saveGroupItem = (uid, row, fields) => setRows(x => {
    const g = x.find(r => r.uid === uid).group;
    return x.map(r => {
      if (r.uid === uid) return row;
      if (!fields.length || r.group !== g) return r;
      const n = { ...r };
      for (const k of fields) n[k] = row[k];
      if (fields.includes('price')) n.priceTyped = true;
      else if (fields.includes('rate') && !r.priceTyped) n.price = row.rate; // the selling price follows the amount
      return n;
    });
  });
  const removeRow = uid => setRows(x => x.filter(r => r.uid !== uid));
  // Override Information (phones): { uid: { field: value } } for the phones and details ticked in the popup
  const patchRows = patches => setRows(x => x.map(r => (patches[r.uid] ? { ...r, ...patches[r.uid] } : r)));

  // Step 1 of an imported invoice: the seller and the shop are checked before the items are shown
  const confirmSellerShop = () => {
    if (!h.supplierName.trim()) return Alert.alert('Enter the supplier name');
    if (!GSTIN.test(h.gstin)) return Alert.alert('Check the supplier GST number', 'It should be 15 characters, like 33ABCDE1234F1Z5.');
    if (!h.invoiceNo.trim()) return Alert.alert('Enter the supplier invoice number');
    if (!parseInput(pdate)) return Alert.alert('Check the purchase date', 'Use the format YYYY-MM-DD HH:mm, for example 2026-11-30 14:30.');
    if (invBuyer && invBuyer.gstin) {
      const own = shops.find(x => x.gstin === invBuyer.gstin);
      if (!own) return Alert.alert('Shop not found', `None of your shops has GSTIN ${invBuyer.gstin}. Add it with "Add as a new shop", or check the GSTIN under Shop.`);
      if (!shop || shop.id !== own.id) pick(own.id);
    }
    setConfirmed(true);
  };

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
    // Supplier list: each supplier with its invoices (invoice no and total). Tap an invoice to see its items.
    const groups = [];
    for (const p of list) {
      let g = groups.find(x => x.id === p.supplier_id);
      if (!g) { g = { id: p.supplier_id, name: p.sname, gstin: p.sgstin, items: [], sum: 0 }; groups.push(g); }
      g.items.push(p); g.sum += p.total;
    }
    return (
      <ScrollView keyboardShouldPersistTaps="handled">
        <View style={[s.row, { marginBottom: 10 }]}>
          <Btn title="New supplier invoice" onPress={() => setAdding(true)} style={{ flex: 1, marginRight: 8 }} />
          <Btn title={importing ? 'Reading PDF...' : 'Import'} kind="ghost" onPress={importPdf} disabled={importing} style={{ flex: 1 }} />
        </View>
        {importing && <Text style={[s.mute, { marginBottom: 8 }]}>Reading the invoice. This takes a few seconds per page.</Text>}
        {!groups.length && <Text style={s.mute}>No supplier invoices yet.</Text>}
        {groups.map(g => (
          <Card key={g.id}>
            <Text style={{ fontWeight: '700', color: C.ink, fontSize: 16 }}>{g.name}</Text>
            <Text style={s.mute}>GSTIN {g.gstin} · {g.items.length} invoice(s) · Rs. {money(g.sum)}</Text>
            {g.items.map(p => (
              <TouchableOpacity key={p.id} activeOpacity={0.7} onPress={() => navigation.navigate('PurchaseDetail', { id: p.id })}
                style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, marginTop: 6, borderTopWidth: 1, borderColor: C.line }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.ink, fontWeight: '600' }}>Invoice {p.invoice_no}</Text>
                  <Text style={s.mute}>{fmtShow(p.purchase_date)} · {p.shop_name}</Text>
                </View>
                <Text style={{ color: C.ink, fontWeight: '700' }}>Rs. {money(p.total)}</Text>
                <Text style={{ color: C.main, marginLeft: 8, fontSize: 18 }}>{'\u203A'}</Text>
              </TouchableOpacity>))}
          </Card>))}
        <View style={{ height: 30 }} />
      </ScrollView>
    );
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled">
      <ShopPicker shops={shops} activeId={activeId} shop={shop} onPick={pick} label="Our shop (buyer on the supplier invoice)" />
      {!!shop && <Text style={[s.mute, { marginBottom: 8 }]}>Shop GSTIN: {shop.gstin || 'not set'}</Text>}
      {imported && (
        <Card style={importNote.length ? { backgroundColor: '#FFF4D6', borderColor: '#E8C66A' } : { backgroundColor: C.mainSoft }}>
          <Text style={{ fontWeight: '700', color: C.ink, marginBottom: 4 }}>
            {importNote.length ? 'Imported from PDF, not saved yet. Please check:' : 'Imported from PDF, not saved yet.'}
          </Text>
          {importNote.map((p, i) => <Text key={i} style={{ color: C.ink }}>{'•'} {p}</Text>)}
          <Text style={[s.mute, { marginTop: 4 }]}>Check the items and amounts below, then tap Save supplier invoice.</Text>
        </Card>
      )}
      {imported && confirmed ? (
        <Card style={{ backgroundColor: C.mainSoft }}>
          <Text style={{ fontWeight: '700', color: C.ink, marginBottom: 4 }}>{'\u2713'} Seller and shop confirmed</Text>
          <Text style={s.mute}>Seller: {h.supplierName} · GSTIN {h.gstin}</Text>
          <Text style={s.mute}>Shop: {shop ? `${shop.name} · GSTIN ${shop.gstin}` : '-'}</Text>
          <Text style={s.mute}>Invoice {h.invoiceNo} · {pdate}{h.total ? ` · Total Rs. ${h.total}` : ''}</Text>
          <Btn title="Change seller, shop or invoice details" kind="ghost" onPress={() => setConfirmed(false)} style={{ marginTop: 8 }} />
        </Card>
      ) : (<>
      <H>{imported ? 'Step 1: Seller (supplier)' : 'Supplier invoice'}</H>
      {imported && knownSup && h.gstin === knownSup.gstin ? (
        // supplier already saved: shown read-only, like the shop
        <Card>
          <Text style={{ fontWeight: '700', color: C.ink, fontSize: 16 }}>{knownSup.name}</Text>
          <Text style={s.mute}>GSTIN {knownSup.gstin}</Text>
          {!!knownSup.address && <Text style={s.mute}>{knownSup.address}</Text>}
          {!!knownSup.phone && <Text style={s.mute}>{knownSup.phone}</Text>}
          <Text style={{ color: C.main, marginTop: 6 }}>Saved supplier. Details from your supplier list.</Text>
        </Card>
      ) : null}
      <Card>
        <DateTimeField label="Purchase date and time (main date)" value={pdate} onChange={setPdate} />
        {!(imported && knownSup && h.gstin === knownSup.gstin) && (<>
          <Field label="Supplier GSTIN" value={h.gstin} onChangeText={onGstin} autoCapitalize="characters" maxLength={15} />
          <Field label="Supplier name" value={h.supplierName} onChangeText={setHead('supplierName')} />
          <Field label="Supplier address" value={h.address} onChangeText={setHead('address')} multiline />
          <Field label="Supplier phone / email" value={h.phone} onChangeText={setHead('phone')} />
        </>)}
        <Field label="Supplier invoice number" value={h.invoiceNo} onChangeText={setHead('invoiceNo')} autoCapitalize="characters" />
        <Field label="IRN (e-invoice, optional)" value={h.irn} onChangeText={setHead('irn')} />
        <Field label="Invoice total from the supplier invoice (to check)" value={h.total} onChangeText={setHead('total')} keyboardType="decimal-pad" />
        {!!importInfo && <Text style={[s.mute, { marginTop: 4 }]}>{importInfo}</Text>}
      </Card>

      {!!invBuyer && (() => {
        // "Bill to" on the imported invoice: read-only when it is one of our shops, else shown with an option to add it
        const own = shops.find(x => x.gstin && x.gstin === invBuyer.gstin);
        return (
          <View>
            <H>{imported ? 'Step 1: Shop (Bill to on the invoice)' : 'Bill to on the invoice (our shop)'}</H>
            <Card style={own ? null : { backgroundColor: '#FFF4D6', borderColor: '#E8C66A' }}>
              <Text style={{ fontWeight: '700', color: C.ink, fontSize: 16 }}>{own ? own.name : (invBuyer.name || 'Name not read')}</Text>
              <Text style={s.mute}>GSTIN {invBuyer.gstin || 'not read'}</Text>
              {!!(own ? own.address : invBuyer.address) && <Text style={s.mute}>{own ? own.address : invBuyer.address}</Text>}
              {own
                ? <Text style={{ color: C.main, marginTop: 6 }}>This is your shop. The stock is added to it.</Text>
                : (<>
                  <Text style={{ color: C.warn, marginTop: 6 }}>None of your shops has this GSTIN. Check the GSTIN under Shop, or add this as a new shop.</Text>
                  {!!invBuyer.gstin && <Btn title="Add as a new shop" kind="ghost" onPress={addShopFromInvoice} style={{ marginTop: 8 }} />}
                </>)}
            </Card>
          </View>
        );
      })()}

      {imported && <Btn title="Confirm seller and shop" onPress={confirmSellerShop} style={{ marginBottom: 8 }} />}
      </>)}

      {(!imported || confirmed) && (<>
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

      <H>Items on this invoice</H>
      <Card>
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
          <Field style={{ flex: 1, marginRight: 8 }} label="Selling price" value={ln.price} onChangeText={setLPrice} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="MRP" value={ln.mrp} onChangeText={setL('mrp')} keyboardType="decimal-pad" />
        </View>
        <Field label="Discount on this item (Rs, optional)" value={ln.disc} onChangeText={setL('disc')} keyboardType="decimal-pad" />
        <Btn title="Add item to invoice" onPress={addLine} />
        </>)}
        {groups.map(([g, rs]) => {
          const r = rs[0];
          const units = rs.reduce((n, x) => n + (parseInt(x.qty, 10) || 0), 0);
          const each = [...new Set(rs.map(x => money(Number(x.rate) || 0)))];
          const amount = rs.reduce((t2, x) => t2 + (Number(x.qty) || 0) * (Number(x.rate) || 0) - (Number(x.disc) || 0), 0);
          return (
            <TouchableOpacity key={g} activeOpacity={0.7} onPress={() => setOpenGroup(g)}
              style={{ marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.ink, fontWeight: '600' }}>{r.name}</Text>
                <Text style={[s.mute, { color: C.main }]}>{catLabel(r.category, r.subcategory)}{r.brand ? ` · ${r.brand}` : ''}{r.known === false ? ' · not in Products yet' : ''}</Text>
                <Text style={s.mute}>{r.ean ? `EAN ${r.ean}` : 'No EAN'} · {units} unit(s){rs.length > 1 ? ` · ${rs.length} items` : ''}</Text>
                <Text style={s.mute}>Rs. {each.length === 1 ? `${each[0]} each` : each.join(' / ')} · Total Rs. {money(amount)}</Text>
                {/* phones whose IMEI is not on the invoice (Product S/No. is the serial number): typed or scanned here */}
                {r.category === 'phone' && rs.some(x => !(x.imei && x.imei2)) && (
                  <Text style={{ color: C.warn }}>IMEI pending: {rs.filter(x => !(x.imei && x.imei2)).length} of {rs.length} phone(s). Tap to type or scan.</Text>
                )}
                {r.category === 'phone' && (
                  <Text style={{ color: rs.every(x => x.saved) ? C.main : C.mute }}>Saved {rs.filter(x => x.saved).length} of {rs.length} phone(s)</Text>
                )}
              </View>
              <Text style={{ color: C.main, fontSize: 22, marginLeft: 8 }}>{'\u203A'}</Text>
            </TouchableOpacity>
          );
        })}
        {!!rows.length && <Text style={[s.mute, { marginTop: 8 }]}>Tap an item to see and edit each unit.</Text>}
      </Card>

      <Card style={{ backgroundColor: C.mainSoft }}>
        <Text style={s.mute}>Taxable {money(totals.taxable)} · {inter ? `IGST ${money(totals.tax)}` : `CGST ${money(totals.tax / 2)} + SGST ${money(totals.tax / 2)}`}</Text>
        <Text style={s.mute}>Round off {money(totals.round)} · {inter ? 'Other state purchase' : 'Same state purchase'}</Text>
        <Text style={{ fontSize: 24, fontWeight: '700', color: C.ink, marginTop: 4 }}>Rs. {money(totals.total)}</Text>
      </Card>
      <Btn title={saving ? 'Saving...' : 'Save supplier invoice'} onPress={save} disabled={saving} style={{ marginBottom: 8 }} />
      </>)}
      <Btn title="Cancel" kind="ghost" onPress={reset} style={{ marginBottom: 40 }} />
      {!!openGroup && (
        <ImportGroup items={(groups.find(([g]) => g === openGroup) || [null, null])[1]} allRows={rows}
          onSave={saveGroupItem} onPatch={patchRows} onRemove={removeRow} onClose={() => setOpenGroup(null)} />
      )}
      <Scanner visible={!!scan} onClose={() => setScan(null)} hint={scan === 'ean' ? 'Point at the EAN barcode (13 digits)' : 'Point at the IMEI barcode (15 digits)'}
        accept={scan === 'ean' ? (v => /^\d{8,13}$/.test(v)) : (v => /^\d{14,16}$/.test(v))}
        onScan={v => { const k = scan; setScan(null); if (k === 'ean') onEan(v); else setL(k)(v); }} />
    </ScrollView>
  );
}
