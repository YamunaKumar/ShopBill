import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, findPhoneByImei, findProductByEan, hsnForType, phoneAddedText, upsertProduct } from '../db';
import { fmtDate, parseDate } from '../dt';
import { INCH_OPTIONS, catLabel, isUnit, itemTypeOf, validEan } from '../catalog';
import Scanner from '../Scanner';
import OcrScanner from '../OcrScanner';

// the search box scan looks for any of these on the box label
const SEARCH_FIELDS = ['imei', 'imei2', 'serial'];
import ShopPicker from '../ShopPicker';
import { itemText, logAct } from '../activityLog';
import { useShop } from '../useShop';
import { Chevron, G } from '../InvoiceUI';
import ImportGroup, { TrashIcon } from '../ImportGroup';
import SubcatChips, { useSubcats } from '../SubcatChips';
import { useSubPageBack } from '../SubPageBack';
import { Btn, Card, Chip, DateTimeField, Dropdown, Field, ScanIconButton, Segmented, cleanAmount, s, C, ClearX, titleCase } from '../ui';

const blank = { ean: '', name: '', brand: '', color: '', inch: '', ram: '', storage: '', mrp: '', hsn: '8517', gst_rate: '18', imei: '', imei2: '', serial: '', cost: '', price: '', qty: '1' };
const RAM_OPTIONS = ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB', '32 GB', '64 GB'];
const STORAGE_OPTIONS = ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'];
const DEFAULT_SUB = 'Headset';
const CATEGORIES = [{ id: 'phone', label: 'Phone' }, { id: 'tv', label: 'TV' }, { id: 'accessory', label: 'Accessories' }];
const looksLikeImei = v => /^\d{14,16}$/.test(v);

const SORTS = [{ id: 'latest', label: 'Sort: Latest' }, { id: 'oldest', label: 'Sort: Oldest' }, { id: 'price_hi', label: 'Sort: Price high to low' },
  { id: 'price_lo', label: 'Sort: Price low to high' }, { id: 'name', label: 'Sort: Name A to Z' }];
const sorters = {
  latest: (a, b) => b.id - a.id,
  oldest: (a, b) => a.id - b.id,
  price_hi: (a, b) => (b.price || 0) - (a.price || 0),
  price_lo: (a, b) => (a.price || 0) - (b.price || 0),
  name: (a, b) => String(a.name || '').localeCompare(String(b.name || '')),
};

const HINTS = {
  imei: 'Point at the IMEI 1 barcode (15 digits)',
  imei2: 'Point at the IMEI 2 barcode (15 digits)',
  serial: 'Point at the serial number barcode',
  ean: 'Point at the EAN barcode on the box (13 digits)',
  search: 'Scan an IMEI or serial barcode to search',
};

// Stock: the list first (search, shop, status and type filters, sort, one card per item with View / Edit and Delete).
// The + at the top right opens the form to add stock; View / Edit opens the same form for that item.
export default function InventoryScreen({ route }) {
  const { shops, activeId, shop, pick } = useShop();
  const [items, setItems] = useState([]);
  const subcats = useSubcats(); // built-in and added accessory types
  const [f, setF] = useState(blank);
  const [eanMsg, setEanMsg] = useState('');
  const [pdate, setPdate] = useState(fmtDate()); // purchase date (no time, 2026-12-13), today by default
  const [cat, setCat] = useState('phone');           // 'phone' | 'tv' | 'accessory'
  const [sub, setSub] = useState(DEFAULT_SUB);      // accessory sub category
  const [filterCat, setFilterCat] = useState('all'); // 'all' | 'phone' | 'tv' | 'accessory' | 'c:<own category>'
  const [filterSub, setFilterSub] = useState(null);   // with 'accessory': null = all accessories, or one accessory type
  const [subOpen, setSubOpen] = useState(false);      // the accessory type row: folded = shows the chosen type only
  const subScroll = useRef(null);
  const [editId, setEditId] = useState(null);       // id of the item being edited, or null when adding
  const [editShopId, setEditShopId] = useState(null);
  const [scan, setScan] = useState(null);           // 'imei' | 'imei2' | 'serial' | 'search' | null
  const [ocr, setOcr] = useState(null);             // label photo scan: 'all' (whole box label) | 'imei' | 'imei2' | 'serial' (that field only) | null
  const [raw, setRaw] = useState('');
  const [rawOpen, setRawOpen] = useState(false);
  const [show, setShow] = useState('in_stock');
  const [filterShop, setFilterShop] = useState(null); // 'all', a shop id, or null = the billing (default) shop
  const [openKey, setOpenKey] = useState(null); // the item popup: { key: product, id: one stock item } or null
  const [expanded, setExpanded] = useState(null); // product cards opened: { key: true }; null = only the first
  const [q, setQ] = useState('');
  const [formOpen, setFormOpen] = useState(false); // the add / edit form instead of the list
  const [sort, setSort] = useState('latest');
  const [totOpen, setTotOpen] = useState(true); // the Total section at the bottom: open / folded
  const listRef = useRef(null);

  const load = async () => {
    const d = await db();
    // sold_qty: how many of this stock line were sold on bills (an accessory line can be partly sold and still in stock)
    setItems(await d.getAllAsync(`SELECT i.*, sh.name AS shop_name, p.ean AS ean, p.manufacturer AS manufacturer,
        (SELECT COALESCE(SUM(l.qty), 0) FROM invoice_lines l WHERE l.inventory_id = i.id) AS sold_qty
      FROM inventory i LEFT JOIN shops sh ON sh.id=i.shop_id LEFT JOIN products p ON p.id=i.product_id ORDER BY i.id DESC`));
  };
  useFocusEffect(useCallback(() => { load(); }, []));
  const set = k => v => setF({ ...f, [k]: v });

  // EAN: a known EAN fills the form from the Product table
  const onEan = async v => {
    const e = v.replace(/\D/g, '').slice(0, 13);
    setF(p => ({ ...p, ean: e }));
    setEanMsg('');
    if (e.length < 8) return;
    const pr = await findProductByEan(e);
    if (!pr) return setEanMsg('New product: it will be added to the Product table when you save.');
    setCat(pr.category || 'phone');
    setSub(pr.subcategory || DEFAULT_SUB);
    setF(p => ({ ...p, ean: e, name: pr.model || p.name, brand: pr.brand || '', color: pr.color || '', ram: pr.ram || '', storage: pr.storage || '',
      hsn: pr.hsn || p.hsn, gst_rate: String(pr.gst_rate ?? p.gst_rate) }));
    setEanMsg(`Product found: ${pr.model}. Details filled in.`);
  };
  // HSN and GST % follow the item type (phone, headset, charger ...) when adding
  const applyType = async (c, sb) => {
    const h = await hsnForType(itemTypeOf(c, sb));
    setF(p => (h ? { ...p, hsn: h.hsn, gst_rate: String(h.gst_rate) } : p));
  };

  // The shop used by the form: the shared shop combo when adding, the item's own shop when editing.
  const formShop = editId ? (shops.find(x => x.id === editShopId) || shop) : shop;
  const pickFormShop = editId ? setEditShopId : pick;

  // Switching category keeps the shared fields and drops the ones that do not apply.
  const switchCat = c => {
    if (c === cat) return;
    setCat(c);
    if (c === 'accessory') setF({ ...f, imei: '', imei2: '', ram: '', storage: '', qty: editId ? f.qty : '1' });
    else if (c === 'tv') setF({ ...f, imei: '', imei2: '', ram: '', storage: '', qty: '1' });
    else setF({ ...f, qty: '1' });
    if (!editId) applyType(c, DEFAULT_SUB);
  };
  const isPhone = cat === 'phone';
  // phones: one per IMEI, qty 1. TVs: one per serial number when a serial is typed, otherwise qty is editable
  const oneEach = isPhone || (cat === 'tv' && !!f.serial.trim());

  const clearForm = () => {
    setF(blank); setEanMsg(''); setPdate(fmtDate()); setSub(DEFAULT_SUB); setRaw(''); setRawOpen(false); setEditId(null); setEditShopId(null);
  };
  // + : a blank form to add stock
  const openNew = useCallback(() => {
    setF(blank); setEanMsg(''); setPdate(fmtDate()); setSub(DEFAULT_SUB); setRaw(''); setRawOpen(false); setEditId(null); setEditShopId(null);
    setFormOpen(true);
  }, []);
  const closeForm = () => { clearForm(); setFormOpen(false); };
  useSubPageBack(formOpen, closeForm); // "‹ Back" at the top left while the add / edit form is open
  // the + at the top right (App.js) sets the "add" parameter: open a blank form
  const addAt = route && route.params && route.params.add;
  useLayoutEffect(() => { if (addAt) openNew(); }, [addAt, openNew]);

  // the item screen (the same one as on supplier invoices) works on rows like an invoice's
  const asRow = i => ({
    uid: `i${i.id}`, inv_id: i.id, saved: true, name: i.name, category: i.category || 'phone', subcategory: i.subcategory,
    brand: i.brand, color: i.color, storage: i.storage, ram: i.ram, inch: i.inch, manufacturer: i.manufacturer,
    imei: i.imei || '', imei2: i.imei2 || '', serial: i.serial || '', ean: i.ean, hsn: i.hsn, gst_rate: i.gst_rate,
    qty: i.qty > 0 ? i.qty : 1, rate: String(i.cost || 0), price: String(i.price || 0), purchase_date: i.purchase_date || i.added_on,
  });
  // Save on the item screen: straight to stock
  const saveFromItem = async patches => {
    const d = await db();
    try {
      await d.withTransactionAsync(async () => {
        for (const [uid, pt] of Object.entries(patches)) {
          const cur = items.find(x => `i${x.id}` === uid);
          if (!cur) continue;
          const n = { ...asRow(cur), ...pt };
          await d.runAsync('UPDATE inventory SET name=?,brand=?,color=?,storage=?,ram=?,inch=?,imei=?,imei2=?,serial=?,price=?,qty=?,category=?,subcategory=?,purchase_date=? WHERE id=?',
            [n.name, n.brand || null, n.color || null, n.storage || null, n.ram || null, n.inch || null, n.imei || null, n.imei2 || null,
             n.serial || null, Number(n.price) || 0, pt.qty != null ? Number(pt.qty) : cur.qty, n.category || cur.category,
             n.category === 'accessory' ? n.subcategory || null : cur.subcategory, pt.purchase_date || cur.purchase_date || null, cur.id]);
        }
      });
      for (const [uid, pt] of Object.entries(patches)) {
        const cur = items.find(x => `i${x.id}` === uid);
        if (cur) await logAct('Stock', `Edited ${itemText({ ...asRow(cur), ...pt, qty: pt.qty != null ? pt.qty : cur.qty })}`);
      }
      load();
    } catch (e) {
      if (/UNIQUE/i.test(String(e.message))) Alert.alert('Phone already added', 'This IMEI is already added on another phone. IMEI 1 is unique: one phone, one IMEI.');
      else Alert.alert('Could not save', String(e.message));
    }
  };
  const removeOne = async uid => {
    const d = await db();
    const id = Number(String(uid).slice(1));
    const cur = items.find(x => x.id === id);
    await d.runAsync('DELETE FROM inventory WHERE id=?', [id]);
    await logAct('Stock', `Deleted ${itemText(cur || { name: `item #${id}` })}`);
    load();
  };

  // What each scan button accepts automatically. Any other barcode seen is offered in a tap-to-use list.
  const accept = {
    imei: v => looksLikeImei(v) && v !== f.imei2,
    imei2: v => looksLikeImei(v) && v !== f.imei,
    serial: v => !looksLikeImei(v) && v !== f.imei && v !== f.imei2 && v.length >= 4,
    ean: v => /^\d{8,13}$/.test(v),
    search: undefined,
  }[scan];

  const onScanned = v => {
    if (scan === 'search') setQ(v);
    else if (scan === 'ean') onEan(v);
    else setF({ ...f, [scan]: v });
    setScan(null);
  };

  // Label scan. 'all': IMEI 1, IMEI 2, serial, brand, model, colour, RAM, storage and the price are filled.
  // The Scan button next to IMEI 1 / IMEI 2 / Serial No fills only that field. All stay editable.
  const onOcr = (p, text) => {
    const mode = ocr;
    setOcr(null);
    // search box scan (2026-12-11): the phone label scan reads the IMEI / serial and searches for it
    if (mode === 'search') {
      const v = p && (p.imei || p.imei2 || p.serial);
      if (!v) return Alert.alert('No IMEI or serial found', `${text ? 'Text was read, but' : 'No text was read, so'} no IMEI or serial number was found. Take the photo again closer, or type it.`);
      setQ(v);
      return undefined;
    }
    if (mode && mode !== 'all') {
      const v = p && p[mode];
      const label = { imei: 'IMEI 1', imei2: 'IMEI 2', serial: 'Serial No' }[mode];
      if (!v) return Alert.alert(`No ${label} found`, `${text ? 'Text was read, but' : 'No text was read, so'} no ${label} was found. Take the photo again closer, or type it.`);
      setF(x => ({ ...x, [mode]: v }));
      return undefined;
    }
    setRaw(text || '');
    setRawOpen(false);
    if (!p) return Alert.alert('Could not read the label', `${text || 'Unknown error'}\n\nTry again in better light, or type the details.`);
    const n = { ...f };
    const got = [];
    if (p.brand) { n.brand = p.brand; got.push('brand'); }
    if (p.model) { n.name = p.model; got.push('model'); }
    if (p.color) { n.color = p.color; got.push('colour'); }
    if (p.ram) { n.ram = p.ram; got.push('RAM'); }
    if (p.storage) { n.storage = p.storage; got.push('storage'); }
    // the price on the box fills the PURCHASE price only, never the selling price (Yamuna, 2026-12-12)
    if (p.mrp) { const m = cleanAmount(p.mrp); n.mrp = m; n.cost = m; got.push('purchase price'); }
    if (isPhone && p.imei) { n.imei = p.imei; got.push('IMEI 1'); }
    if (isPhone && p.imei2) { n.imei2 = p.imei2; got.push('IMEI 2'); }
    if (p.serial) { n.serial = p.serial; got.push('serial no'); }
    setF(n);
    if (got.length) Alert.alert('Label read', `Filled: ${got.join(', ')}. Please check and correct anything that looks wrong.`);
    else if (!text) Alert.alert('No text found', 'The camera did not pick up any text. Use the torch, tap the text to focus, and try again.');
    else Alert.alert('Nothing recognised', 'Text was read but no brand, model, colour, RAM or price was found. The text read is shown under the scan button.');
    return undefined;
  };

  const save = async () => {
    if (!formShop) return Alert.alert('Choose a shop first');
    const pIso = parseDate(pdate);
    if (!pIso) return Alert.alert('Check the purchase date', 'Use the format YYYY-MM-DD, for example 2026-11-30, or pick it in the calendar.');
    if (!f.name.trim() || !f.price) return Alert.alert(isUnit(cat) ? 'Enter the model name and selling price' : 'Enter the item name and selling price');
    const i1 = isPhone ? f.imei.trim() : '', i2 = isPhone ? f.imei2.trim() : '';
    if (i1 && i1 === i2) return Alert.alert('IMEI 1 and IMEI 2 are the same', 'Scan or type the second IMEI.');
    const d = await db();
    // IMEI 1 is unique: a phone already saved with this IMEI (in stock or sold) is refused
    const dup = await findPhoneByImei([i1, i2], editId);
    if (dup) return Alert.alert('Phone already added', phoneAddedText(dup));
    const ean = f.ean.trim();
    if (ean && !validEan(ean)) return Alert.alert('Check the EAN', 'An EAN has 8 to 13 digits (usually 13).');
    const base = [f.name.trim(), f.hsn, Number(f.gst_rate) || 0, i1 || null, i2 || null, f.serial.trim() || null, Number(f.cost) || 0, Number(f.price)];
    const tvInch = cat === 'tv' ? (f.inch.trim() || null) : null;
    const extra = [f.brand.trim() || null, cat === 'tv' ? null : (f.color.trim() || null), isPhone ? (f.ram.trim() || null) : null, Number(f.mrp) || null, formShop.id,
      isPhone ? (f.storage.trim() || null) : null, cat, cat === 'accessory' ? sub : null];
    // what the log line says about this item
    const logRow = qty => ({ category: cat, name: f.name.trim(), imei: i1, brand: f.brand.trim(), inch: tvInch, serial: f.serial.trim(),
      subcategory: cat === 'accessory' ? sub : null, color: f.color.trim(), qty });
    try {
      const pid = ean ? await upsertProduct(d, { ean, model: f.name.trim(), category: cat, subcategory: cat === 'accessory' ? sub : null, brand: f.brand.trim(),
        hsn: f.hsn, gst_rate: f.gst_rate, ram: isPhone ? f.ram.trim() : '', storage: isPhone ? f.storage.trim() : '', color: f.color.trim() }) : null;
      if (editId) {
        const cur = items.find(x => x.id === editId);
        let qty, status;
        if (oneEach) { status = cur?.status === 'sold' ? 'sold' : 'in_stock'; qty = status === 'sold' ? 0 : 1; }
        else { const n = parseInt(f.qty, 10); qty = Number.isNaN(n) ? 1 : Math.max(0, n); status = qty > 0 ? 'in_stock' : 'sold'; }
        await d.runAsync(
          'UPDATE inventory SET name=?,hsn=?,gst_rate=?,imei=?,imei2=?,serial=?,cost=?,price=?,brand=?,color=?,ram=?,mrp=?,shop_id=?,storage=?,category=?,subcategory=?,qty=?,status=?,purchase_date=?,product_id=?,inch=? WHERE id=?',
          [...base, ...extra, qty, status, pIso, pid, tvInch, editId]);
        await logAct('Stock', `Edited ${itemText(logRow(qty))}`);
        closeForm(); load();
        Alert.alert('Item updated');
      } else {
        const qty = oneEach ? 1 : Math.max(1, parseInt(f.qty, 10) || 1);
        await d.runAsync(
          'INSERT INTO inventory(name,hsn,gst_rate,imei,imei2,serial,cost,price,brand,color,ram,mrp,shop_id,storage,category,subcategory,qty,added_on,purchase_date,product_id,inch) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [...base, ...extra, qty, pIso, pIso, pid, tvInch]);
        await logAct('Stock', `Added ${itemText(logRow(qty))}`);
        // keep the model details for the next unit; IMEIs, serial and prices are entered fresh
        setEanMsg('');
        setF({ ...blank, name: f.name, brand: f.brand, color: f.color, inch: f.inch, ram: f.ram, storage: f.storage, mrp: f.mrp, hsn: f.hsn, gst_rate: f.gst_rate });
        setRaw(''); setPdate(fmtDate());
        load();
        Alert.alert('Added to stock', 'The model details are kept for the next unit. Tap "Back to stock" when you are done.');
      }
    } catch (e) {
      Alert.alert('Could not save item', String(e.message));
    }
  };

  const ql = q.toLowerCase();
  const shopSel = filterShop === null ? (activeId || 'all') : filterShop; // the billing shop first
  // In stock: what is left of each line (its qty). Sold: every line with a sale on a bill (or marked sold), with the
  // quantity sold. All = both, so a partly sold accessory line shows its in-stock part AND its sold part, and
  // In stock + Sold = All (units and amounts). vkey: a unique key per shown part.
  const stockPart = items.filter(i => i.status === 'in_stock').map(i => ({ ...i, vkey: `i${i.id}`, qty: Number(i.qty) || 0 }));
  const soldPart = items.filter(i => i.status === 'sold' || i.sold_qty > 0)
    .map(i => ({ ...i, vkey: `s${i.id}`, status: 'sold', qty: i.sold_qty > 0 ? i.sold_qty : (Number(i.qty) || 1) }));
  const view = show === 'sold' ? soldPart : show === 'in_stock' ? stockPart : [...stockPart, ...soldPart];
  const list = view.filter(i =>
    (shopSel === 'all' || i.shop_id === shopSel) &&
    (filterCat === 'all' || (filterCat === 'phone' ? (i.category || 'phone') === 'phone' : filterCat === 'tv' ? i.category === 'tv'
      : filterCat === 'accessory' ? i.category === 'accessory' && (!filterSub || i.subcategory === filterSub)
      : i.category === filterCat.slice(2))) &&
    (!q || [i.name, i.ean, i.manufacturer, i.imei, i.imei2, i.serial, i.brand, i.color, i.inch, i.ram, i.storage, i.subcategory, i.shop_name].some(v => (v || '').toLowerCase().includes(ql))))
    .sort(sorters[sort]);
  // one card per product: the same model (and EAN) in the same shop
  const products = [];
  for (const i of list) {
    const key = `${i.shop_id}|${i.product_id || i.name}|${i.ean || ''}`;
    let g = products.find(x => x.key === key);
    if (!g) { g = { key, rows: [] }; products.push(g); }
    g.rows.push(i);
  }
  // totals at the bottom of the list: each category's units and amount (selling price x qty) of what is listed
  const catTotals = [];
  for (const i of list) {
    const c = i.category || 'phone';
    const label = c === 'phone' ? 'Phones' : c === 'tv' ? 'TVs' : c === 'accessory' ? 'Accessories' : c;
    let x = catTotals.find(y => y.label === label);
    if (!x) { x = { label, units: 0, amount: 0 }; catTotals.push(x); }
    const n = Number(i.qty) || 0;
    x.units += n; x.amount += n * (Number(i.price) || Number(i.cost) || 0);
  }
  const allUnits = catTotals.reduce((n, x) => n + x.units, 0);
  const order = ['Phones', 'TVs', 'Accessories'];
  catTotals.sort((a, b) => (order.indexOf(a.label) + 1 || 9) - (order.indexOf(b.label) + 1 || 9));
  const inr = v => `₹ ${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // the item popup: one stock item of a product
  const openGroup = openKey && products.find(g => g.key === openKey.key);
  const openRows = openGroup ? openGroup.rows.filter(r => (openKey.vkey ? r.vkey === openKey.vkey : r.id === openKey.id)) : [];
  const isExpanded = (g, n) => (expanded ? !!expanded[g.key] : n === 0);
  const toggle = (g, n) => setExpanded(e => ({ ...(e || (products[0] ? { [products[0].key]: true } : {})), [g.key]: !isExpanded(g, n) }));
  // trash on one stock item
  const removeUnit = r => Alert.alert('Delete item', `Are you sure you want to delete this item?\n\n${r.name}${r.imei ? `\nIMEI ${r.imei}` : r.serial ? `\nSerial No. ${r.serial}` : ''}`, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: () => removeOne(`i${r.id}`) },
  ]);

  if (formOpen) {
    return (
      <View style={s.screen}>
        {/* top bar: the form title and Cancel (close without saving) */}
        <View style={sk.formTop}>
          <Text style={sk.formTitle}>{editId ? 'Edit Item' : 'Add Stock'}</Text>
          <TouchableOpacity onPress={closeForm} style={sk.cancelBtn} activeOpacity={0.7} hitSlop={10} accessibilityLabel="Close without saving">
            <Text style={sk.cancelX}>{'✕'}</Text>
          </TouchableOpacity>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled">
            <ShopPicker shops={shops} activeId={activeId} shop={formShop} onPick={pickFormShop}
              label={editId ? 'Shop (this item is saved under this shop)' : 'Shop (new stock is saved under this shop)'} />
            <Card style={editId ? { borderColor: C.main, borderWidth: 2 } : null}>
              {!!editId && <Text style={{ color: C.main, marginBottom: 8 }}>Editing an existing item. Tap Cancel to go back without saving.</Text>}
              <Segmented value={cat} options={CATEGORIES} onSelect={switchCat} />
              {isPhone ? (
                <View>
                  <Btn title="Scan box label (auto-fill)" kind="ghost" onPress={() => setOcr('all')} style={{ marginBottom: 10 }} />
                </View>
              ) : cat === 'tv' ? null : (
                <View>
                  <Text style={s.label}>Accessory Type</Text>
                  <SubcatChips value={sub} onSelect={x => { setSub(x); if (!editId) applyType('accessory', x); }} />
                </View>
              )}
              {/* Field order (Yamuna, 2026-12-12): IMEI 1, IMEI 2, Brand | Model, Colour | Purchase date, Memory, RAM, Serial no,
                  Purchase date, prices, Qty. TVs: serial no first; accessories: no IMEI / serial. Scan = photo, that value only */}
              {isPhone ? (
                <>
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 1" value={f.imei} onChangeText={set('imei')} keyboardType="number-pad" />
                    <Btn title="Scan" kind="ghost" onPress={() => setOcr('imei')} style={{ marginTop: 8 }} />
                  </View>
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 2 (dual SIM)" value={f.imei2} onChangeText={set('imei2')} keyboardType="number-pad" />
                    <Btn title="Scan" kind="ghost" onPress={() => setOcr('imei2')} style={{ marginTop: 8 }} />
                  </View>
                </>
              ) : cat === 'tv' ? (
                <View style={s.row}>
                  <Field style={{ flex: 1, marginRight: 8 }} label="Serial No (optional)" value={f.serial} onChangeText={set('serial')} autoCapitalize="characters" />
                  <Btn title="Scan" kind="ghost" onPress={() => setOcr('serial')} style={{ marginTop: 8 }} />
                </View>
              ) : null /* accessories: no EAN and no serial number box */}
              {cat === 'tv' ? (
                <>
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={f.brand} onChangeText={set('brand')} />
                    <Field style={{ flex: 1 }} label="Inch" value={f.inch} onChangeText={v => set('inch')(v.replace(/[^\d.]/g, ''))} keyboardType="number-pad" />
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
                    {INCH_OPTIONS.map(x => <Chip key={x} title={`${x} Inch`} on={f.inch === x} onPress={() => setF({ ...f, inch: x })} />)}
                  </ScrollView>
                </>
              ) : (
                // Brand and Model in one row, Colour and Purchase date in the next (Yamuna, 2026-12-12)
                <View style={s.row}>
                  <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={f.brand} onChangeText={set('brand')} />
                  <Field style={{ flex: 1 }} label={isUnit(cat) ? 'Model' : 'Item name'} value={f.name} onChangeText={set('name')} />
                </View>
              )}
              {cat === 'tv' ? (
                <>
                  <Field label="Model" value={f.name} onChangeText={set('name')} />
                  <DateTimeField dateOnly label="Purchase Date" value={pdate} onChange={setPdate} />
                </>
              ) : (
                <View style={[s.row, { alignItems: 'flex-start' }]}>
                  <Field style={{ flex: 1, marginRight: 8 }} label="Color" value={f.color} onChangeText={set('color')} />
                  <DateTimeField dateOnly style={{ flex: 1, minWidth: 0 }} label="Purchase Date" value={pdate} onChange={setPdate} />
                </View>
              )}
              {isPhone && (
                <View>
                  <Field label="Memory (storage)" value={f.storage} onChangeText={set('storage')} placeholder="e.g. 128 GB" style={{ marginBottom: 6 }} />
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
                    {STORAGE_OPTIONS.map(r => (
                      <Chip key={r} title={r} on={f.storage === r} onPress={() => setF({ ...f, storage: f.storage === r ? '' : r })} />
                    ))}
                  </ScrollView>
                  <Field label="RAM" value={f.ram} onChangeText={set('ram')} placeholder="e.g. 8 GB" style={{ marginBottom: 6 }} />
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
                    {RAM_OPTIONS.map(r => (
                      <Chip key={r} title={r} on={f.ram === r} onPress={() => setF({ ...f, ram: f.ram === r ? '' : r })} />
                    ))}
                  </ScrollView>
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="Serial No" value={f.serial} onChangeText={set('serial')} autoCapitalize="characters" />
                    <Btn title="Scan" kind="ghost" onPress={() => setOcr('serial')} style={{ marginTop: 8 }} />
                  </View>
                </View>
              )}
              <View style={s.row}>
                <Field style={{ flex: 1, marginRight: 8 }} label="Purchase Price" value={f.cost} onChangeText={v => set('cost')(cleanAmount(v))} keyboardType="decimal-pad" />
                <Field style={{ flex: 1 }} label="Selling Price (with GST)" value={f.price} onChangeText={v => set('price')(cleanAmount(v))} keyboardType="decimal-pad" />
              </View>
              <View style={s.row}>
                {/* HSN and GST % are not shown: both are set by the item type (phone, headset ...) and still saved for the invoice;
                    the GST % can be changed per item in New bill (✎) */}
                {oneEach
                  ? <Field style={{ flex: 1 }} label={cat === 'tv' ? 'Qty (1 per serial no)' : 'Qty'} value="1" editable={false} />
                  : <Field style={{ flex: 1 }} label="Qty" value={f.qty} onChangeText={v => set('qty')(v.replace(/\D/g, ''))} keyboardType="number-pad" />}
              </View>
              <View style={s.row}>
                <Btn title={editId ? 'Save changes' : 'Add to stock'} onPress={save} style={{ flex: 2, marginRight: 8 }} />
                <Btn title={editId ? 'Cancel' : 'Back to stock'} kind="ghost" onPress={closeForm} style={{ flex: 1 }} />
              </View>
            </Card>

          <View style={{ height: 30 }} />
        </ScrollView>
        <Scanner visible={!!scan} want={scan} onClose={() => setScan(null)} hint={HINTS[scan]} accept={accept} onScan={onScanned} />
        <OcrScanner visible={!!ocr} only={ocr === 'search' ? SEARCH_FIELDS : ocr && ocr !== 'all' ? [ocr] : null} anyOne={ocr === 'search'} noEdit={ocr === 'search'} onClose={() => setOcr(null)} onResult={onOcr} />
      </View>
    );
  }

  // main types; Accessories shows its types (Headset, Charger ...) in a second row below
  const typeChips = [['all', 'All types'], ['phone', 'Phones'], ['tv', 'TVs'], ['accessory', 'Accessories'],
    // categories the shop added from supplier invoices (Smart Watch...)
    ...[...new Set(items.map(i => i.category).filter(c => c && !['phone', 'tv', 'accessory'].includes(c)))].map(c => [`c:${c}`, c])];
  return (
    <View style={s.screen}>
      <FlatList ref={listRef} data={products} keyExtractor={g => g.key} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <View style={sk.search}>
              <TextInput style={{ flex: 1, fontSize: 15, color: C.ink, paddingVertical: 10 }} value={q} onChangeText={setQ}
                placeholder="Search products, EAN, IMEI or model" placeholderTextColor="#8A9692" />
              <ClearX value={q} onClear={setQ} />
              <ScanIconButton onPress={() => setOcr('search')} />
            </View>
            <View style={[s.row, { alignItems: 'center', marginBottom: 10 }]}>
              <Text style={{ color: C.ink, fontSize: 15, marginRight: 12 }}>Shop</Text>
              <View style={{ flex: 1 }}>
                <Dropdown value={shopSel} onSelect={setFilterShop}
                  options={[...shops.map(x => ({ id: x.id, label: x.id === activeId ? `${x.name} (Default)` : x.name })), { id: 'all', label: 'All shops' }]} />
              </View>
            </View>
            {/* In stock / Sold / All chips, and the type combo (All types, Phones, TVs, Accessories ...) on the same row */}
            <View style={[s.row, { alignItems: 'center', marginBottom: 10 }]}>
              <Chip title="In stock" on={show === 'in_stock'} onPress={() => setShow('in_stock')} />
              <Chip title="Sold" on={show === 'sold'} onPress={() => setShow('sold')} />
              <Chip title="All" on={show === 'all'} onPress={() => setShow('all')} />
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Dropdown inline value={filterCat} options={typeChips.map(([id, label]) => ({ id, label }))}
                  onSelect={id => { setFilterCat(id); setFilterSub(null); setSubOpen(false); }} />
              </View>
            </View>
            {filterCat === 'accessory' && (
              // folded: the header shows the chosen type; open: header "Accessory type", the chips, scrolled to the chosen one
              <View style={sk.subRow}>
                <TouchableOpacity style={sk.accHead} onPress={() => setSubOpen(o => !o)} accessibilityLabel="Accessory type">
                  <Text style={[sk.subLabel, { flex: 1 }]}>{subOpen ? 'Accessory Type' : (filterSub || 'All Accessories')}</Text>
                  <Text style={sk.subChev}>{subOpen ? '▴' : '▾'}</Text>
                </TouchableOpacity>
                {subOpen && (
                  <ScrollView ref={subScroll} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginTop: 6 }}>
                    {[[null, 'All accessories'], ...subcats.map(x => [x, x])].map(([id, label]) => (
                      <View key={label} onLayout={e => {
                        const x = e.nativeEvent.layout.x;
                        // scroll the chosen type into view when the row opens
                        if (id === filterSub && subScroll.current) subScroll.current.scrollTo({ x: Math.max(0, x - 40), animated: false });
                      }}>
                        <Chip title={label} on={filterSub === id} onPress={() => { setFilterSub(id); setSubOpen(false); }} />
                      </View>
                    ))}
                  </ScrollView>
                )}
              </View>
            )}
            <View style={sk.countBar}>
              <Text style={{ fontWeight: '800', color: G.ink, fontSize: 17, flex: 1 }}>{products.length} {products.length === 1 ? 'item' : 'items'}<Text style={{ color: G.mute, fontWeight: '600', fontSize: 14 }}>{`  ·  ${allUnits} ${allUnits === 1 ? 'unit' : 'units'}`}</Text></Text>
              <View style={{ width: 210 }}><Dropdown value={sort} onSelect={setSort} options={SORTS} /></View>
            </View>
          </View>}
        ListEmptyComponent={<Text style={s.mute}>No items match. Change the shop or filter, or tap + to add stock.</Text>}
        ListFooterComponent={catTotals.length ? (
          // collapsible: the header "Total" with the grand total at the right; open = one line per category
          <View style={sk.totBox}>
            <TouchableOpacity style={sk.totHead} activeOpacity={0.8} onPress={() => setTotOpen(o => !o)} accessibilityLabel="Total">
              <Text style={sk.totTitle}>Total</Text>
              <Text style={sk.totAmt} numberOfLines={1}>{inr(catTotals.reduce((n, x) => n + x.amount, 0))}</Text>
              <View style={{ width: 28, alignItems: 'center' }}><Chevron up={totOpen} color={G.dark} /></View>
            </TouchableOpacity>
            {totOpen && (
              <View style={{ paddingHorizontal: 14, paddingVertical: 6 }}>
                {catTotals.map(x => (
                  <View key={x.label} style={sk.totRow}>
                    <Text style={sk.totK}>{x.label} <Text style={{ color: G.mute }}>({x.units} {x.units === 1 ? 'unit' : 'units'})</Text></Text>
                    <Text style={sk.totV}>{inr(x.amount)}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : null}
        renderItem={({ item: g, index: n }) => {
          const i = g.rows[0];
          const phone = (i.category || 'phone') === 'phone', tv = i.category === 'tv';
          const units = g.rows.reduce((u, r) => u + (Number(r.qty) || 0), 0);
          // the selling price is the main price: the group total is at the selling price (purchase price only when none is set)
          const sellOf = r => Number(r.price) || Number(r.cost) || 0;
          const total = g.rows.reduce((u, r) => u + (Number(r.qty) || 0) * sellOf(r), 0);
          const rupee = v => `\u20B9 ${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          const open = isExpanded(g, n);
          return (
            <View style={sk.group}>
              {/* the product: name (units), brand / colour / category, and the total at the selling price; tap to open or close */}
              <TouchableOpacity activeOpacity={0.8} onPress={() => toggle(g, n)} style={sk.groupHead}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={sk.title}>{i.name} <Text style={{ color: G.green }}>({units})</Text></Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                    <Text style={{ color: G.mute, fontSize: 15 }}>
                      {[i.brand, tv ? (i.inch ? `${i.inch} Inch` : '') : i.color, i.category === 'accessory' && i.subcategory].filter(Boolean).join(' \u2022 ')}
                    </Text>
                    <View style={sk.badge}><Text style={{ color: G.green, fontWeight: '700', fontSize: 13 }}>{catLabel(i.category, null).replace('Accessory \u00B7 Other', 'Accessory')}</Text></View>
                  </View>
                  {i.shop_name && shopSel === 'all' ? <Text style={{ color: G.mute, fontSize: 13, marginTop: 2 }}>Shop: {i.shop_name}</Text> : null}
                </View>
                <Text style={sk.groupTotal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{rupee(total)}</Text>
                <View style={{ width: 30, alignItems: 'center' }}><Chevron up={open} color={G.ink} /></View>
              </TouchableOpacity>
              {open && (
                <View style={{ padding: 10 }}>
                  <View style={sk.itemsBox}>
                    <View style={sk.subHead}><Text style={{ fontWeight: '800', color: G.ink, fontSize: 17 }}>Stock Items ({g.rows.length})</Text></View>
                    {g.rows.map((r, k) => {
                      const sold = r.status === 'sold';
                      // phones: the IMEI; TVs: the quantity (Yamuna, 2026-12-11); others: Qty
                      const idLabel = phone ? 'IMEI No' : tv ? 'Quantity' : 'Qty';
                      const idValue = phone ? (r.imei || 'Not entered') : String(Number(r.qty) || 0);
                      return (
                        // one stock item: number, IMEI, price, In Stock / Sold, and its delete icon; tap the row to open it
                        <TouchableOpacity key={r.vkey || r.id} activeOpacity={0.75} onPress={() => setOpenKey({ key: g.key, id: r.id, vkey: r.vkey })}
                          style={[sk.unit, k === g.rows.length - 1 && { borderBottomWidth: 0 }]}>
                          <View style={sk.unitNo}><Text style={{ color: G.ink, fontWeight: '800', fontSize: 17 }}>{k + 1}</Text></View>
                          <View style={[{ flex: 1.7, paddingLeft: 12 }, sk.cellLine]}>
                            <Text style={sk.cellLabel}>{titleCase(idLabel)}</Text>
                            <Text style={[sk.cellValue, phone && !r.imei && { color: '#B26A00' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{idValue}</Text>
                          </View>
                          <View style={{ flex: 1.1, paddingLeft: 8 }}>
                            <Text style={sk.cellLabel}>Price</Text>
                            <Text style={sk.cellValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{rupee(sellOf(r))}</Text>
                          </View>
                          <View style={[sk.status, sold && { backgroundColor: '#FDECEA' }]}>
                            <Text style={{ color: sold ? C.warn : G.green, fontWeight: '800', fontSize: 14 }}>{sold ? 'Sold' : 'In Stock'}</Text>
                          </View>
                          <TouchableOpacity onPress={() => removeUnit(r)} accessibilityLabel="Delete this item" hitSlop={8} style={sk.icon}>
                            <TrashIcon color={C.warn} size={20} />
                          </TouchableOpacity>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>
          );
        }} />

      {!!openGroup && (
        <ImportGroup items={openRows.map(asRow)} allRows={items.map(asRow)}
          onPatch={saveFromItem} onRemove={removeOne} onClose={() => setOpenKey(null)} title="Stock item" withDate />
      )}
      <Scanner visible={!!scan} want={scan} onClose={() => setScan(null)} hint={HINTS[scan]} accept={accept} onScan={onScanned} />
      <OcrScanner visible={!!ocr} only={ocr === 'search' ? SEARCH_FIELDS : ocr && ocr !== 'all' ? [ocr] : null} anyOne={ocr === 'search'} noEdit={ocr === 'search'} onClose={() => setOcr(null)} onResult={onOcr} />
    </View>
  );
}

const sk = StyleSheet.create({
  totBox: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: G.line, overflow: 'hidden', marginTop: 20, marginBottom: 40 },
  totHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, paddingVertical: 12, paddingLeft: 14, paddingRight: 8 },
  totTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: G.ink },
  totAmt: { fontSize: 19, fontWeight: '800', color: G.green, marginRight: 8 },
  totRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  totK: { fontSize: 15, color: G.ink },
  totV: { fontSize: 16, fontWeight: '800', color: G.green, backgroundColor: G.greenBg, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  subRow: { backgroundColor: '#E6F4EA', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 8 },
  accHead: { flexDirection: 'row', alignItems: 'center', minHeight: 28 },
  subLabel: { fontSize: 15, fontWeight: '700', color: '#14213D' },
  subChev: { fontSize: 16, color: '#0E5A3C', paddingHorizontal: 6 },
  formTop: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 10, paddingVertical: 8, paddingLeft: 14, paddingRight: 8, marginBottom: 10 },
  formTitle: { flex: 1, fontSize: 18, fontWeight: '800', color: G.ink },
  cancelBtn: { paddingHorizontal: 10, paddingVertical: 4 },
  cancelX: { color: C.btn, fontSize: 24, fontWeight: '800' },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: C.btn, borderRadius: 8, paddingLeft: 12, marginBottom: 12 },
  countBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 8, paddingLeft: 14, paddingRight: 6, paddingTop: 8, marginBottom: 10 },
  card: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, padding: 14, marginBottom: 12, elevation: 1 },
  title: { flex: 1, fontSize: 18, fontWeight: '800', color: G.ink, marginRight: 8 },
  badge: { backgroundColor: G.greenBg, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2, marginLeft: 8 },
  icon: { paddingHorizontal: 8, paddingVertical: 2, alignItems: 'center', justifyContent: 'center' },
  totalCell: { flex: 1.6, backgroundColor: G.greenBg, borderTopRightRadius: 8, borderBottomRightRadius: 8, marginVertical: -8, paddingVertical: 8 },
  group: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: G.line, marginBottom: 12, overflow: 'hidden', elevation: 1 },
  groupHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, padding: 14, borderLeftWidth: 5, borderLeftColor: G.green },
  unitsPill: { backgroundColor: G.greenBg, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 5, marginLeft: 8 },
  groupCost: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.soft, borderRadius: 10, padding: 12, marginBottom: 10 },
  subHead: { backgroundColor: G.head, paddingHorizontal: 14, paddingVertical: 10 },
  groupTotal: { fontSize: 20, fontWeight: '800', color: '#1B7A3E', maxWidth: 150, marginRight: 4 },
  itemsBox: { borderWidth: 1, borderColor: G.line, borderRadius: 10, overflow: 'hidden' },
  unit: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: G.line, paddingVertical: 12, paddingHorizontal: 10, backgroundColor: '#fff' },
  unitNo: { width: 40, alignItems: 'center', backgroundColor: G.greenBg, borderRadius: 8, paddingVertical: 6, marginRight: 10 },
  chip: { alignSelf: 'flex-start', backgroundColor: G.greenBg, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2, marginTop: 6 },
  status: { backgroundColor: '#DDF3E2', borderRadius: 10, paddingVertical: 6, marginLeft: 6, width: 84, alignItems: 'center' },
  strip: { flexDirection: 'row', backgroundColor: '#F2F5F3', borderRadius: 8, marginTop: 10, paddingVertical: 8 },
  cell: { paddingHorizontal: 7 },
  cellLine: { borderLeftWidth: 1, borderColor: G.line },
  cellLabel: { color: G.mute, fontSize: 13 },
  cellValue: { color: G.ink, fontSize: 15, fontWeight: '800', marginTop: 2 },
  delete: { flex: 1, borderWidth: 1, borderColor: C.warn, backgroundColor: '#FDECEA', borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 9 },
});
