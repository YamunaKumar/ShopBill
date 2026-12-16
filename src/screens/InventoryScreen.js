import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert, useWindowDimensions } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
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
import FontIcon from '../FontIcon';
import StockItemPopup, { P } from '../StockItemPopup';
import StockEditPopup from '../StockEditPopup';
import Calendar, { CalendarIcon } from '../Calendar';
import { fm } from '../FormUI';
import { Btn, Card, Chip, DateTimeField, Dropdown, Field, ScanIconButton, Segmented, cleanAmount, s, C, ClearX, titleCase } from '../ui';

const blank = { ean: '', name: '', brand: '', color: '', inch: '', ram: '', storage: '', mrp: '', hsn: '8517', gst_rate: '18', imei: '', imei2: '', serial: '', cost: '', price: '', qty: '1' };
const RAM_OPTIONS = ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB', '32 GB', '64 GB'];
const STORAGE_OPTIONS = ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'];
const DEFAULT_SUB = 'Headset';
const CATEGORIES = [{ id: 'phone', label: 'Phone' }, { id: 'tv', label: 'TV' }, { id: 'accessory', label: 'Accessories' }];
const looksLikeImei = v => /^\d{14,16}$/.test(v);

const SORTS = [{ id: 'latest', label: 'Latest' }, { id: 'name', label: 'Name A to Z' }, { id: 'value', label: 'Highest value' }];
const sorters = {
  latest: (a, b) => b.id - a.id,
  oldest: (a, b) => a.id - b.id,
  price_hi: (a, b) => (b.price || 0) - (a.price || 0),
  price_lo: (a, b) => (a.price || 0) - (b.price || 0),
  name: (a, b) => String(a.name || '').localeCompare(String(b.name || '')),
  value: (a, b) => b.id - a.id, // the products are sorted by their value after grouping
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
  const [viewKey, setViewKey] = useState(null);
  const [editKey, setEditKey] = useState(null); // the Stock item EDIT popup (design 2026-12-16), opened by the pencil // the Stock item popup (design 2026-12-16): { key, vkey } or null
  const [expanded, setExpanded] = useState(null); // product cards opened: { key: true }; null = only the first
  const [q, setQ] = useState('');
  const [calOpen, setCalOpen] = useState(false); // the purchase date calendar on the add / edit form
  const [formOpen, setFormOpen] = useState(false); // the add / edit form instead of the list
  const [sort, setSort] = useState('latest');

  const listRef = useRef(null);
  const win = useWindowDimensions();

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
  // top bar title: "Add New Stock." / "Edit Item." while the form is open, "Stock." otherwise (App.js stockOptions)
  const navigation = useNavigation();
  useLayoutEffect(() => { navigation.setParams({ formTitle: formOpen ? (editId ? 'Edit Item' : 'Add New Stock') : undefined }); }, [formOpen, editId, navigation]);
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
        Alert.alert('Added to stock', 'The model details are kept for the next unit. Tap "‹ Back" when you are done.');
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
    // Add / edit form in the Stock page look (Yamuna, 2026-12-16): canvas background, white cards with the design's
    // section labels, rounded boxes, pill tabs and chips, Scan buttons in the soft teal, and a dark footer
    // (Total = qty × selling price + Add to stock). Field order unchanged (Yamuna, 2026-12-12).
    const narrowF = win.width <= 600;
    const money = v => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const qtyN = oneEach ? 1 : Math.max(0, parseInt(f.qty, 10) || 0);
    const costN = Number(f.cost) || 0, sellN = Number(f.price) || 0;
    const box = (label, value, onChange, o = {}) => (
      <View style={[fm.field, o.style]}>
        <Text style={fm.label}>{titleCase(label)}</Text>
        <View style={[fm.control, o.locked && { backgroundColor: P.canvas }]}>
          <TextInput value={value} onChangeText={onChange} editable={!o.locked} accessibilityLabel={label}
            placeholder={o.placeholder} placeholderTextColor="#8A9A98"
            keyboardType={o.kb || 'default'} autoCapitalize={o.caps || 'words'} autoCorrect={false}
            style={[fm.input, o.code && { letterSpacing: 0.6 }, o.locked && { color: P.muted }]} />
          {!!o.scan && (
            <TouchableOpacity onPress={o.scan} style={fm.scan} activeOpacity={0.8} accessibilityLabel={`Scan ${label}`}>
              <FontIcon name="upc-scan" size={15} color={P.dark} center />
              <Text style={fm.scanText}>Scan</Text>
            </TouchableOpacity>
          )}
          {!!o.cal && (
            <TouchableOpacity onPress={() => setCalOpen(true)} style={fm.scan} activeOpacity={0.8} accessibilityLabel="Open the calendar">
              <CalendarIcon color={P.dark} size={18} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
    const chips = (list, value, onPick, lab = x => x) => (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={fm.chips}>
        {list.map(x => {
          const on = value === x;
          return (
            <TouchableOpacity key={x} onPress={() => onPick(on ? '' : x)} style={[fm.chip, on && fm.chipOn]} activeOpacity={0.8}
              accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[fm.chipText, on && { color: '#fff' }]}>{lab(x)}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    );
    const two = (x, y) => <View style={fm.two}>{x}{y}</View>;
    return (
      <View style={sk.screen}>
        <ScrollView keyboardShouldPersistTaps="handled"
          contentContainerStyle={[narrowF ? { padding: 13, paddingBottom: 24 } : { padding: 24, paddingBottom: 28 }, { width: '100%', maxWidth: 760, alignSelf: 'center' }]}>
          <Text style={fm.section}>SHOP</Text>
          <View style={fm.card}>
            <ShopPicker shops={shops} activeId={activeId} shop={formShop} onPick={pickFormShop}
              label={editId ? 'This item is saved under this shop' : 'New stock is saved under this shop'} />
            <View style={fm.tabs}>
              {CATEGORIES.map(c => (
                <TouchableOpacity key={c.id} onPress={() => switchCat(c.id)} style={[sk.tab, { flex: 1 }, cat === c.id && sk.tabOn]} activeOpacity={0.8}
                  accessibilityRole="button" accessibilityState={{ selected: cat === c.id }}>
                  <Text style={[sk.tabText, cat === c.id && { color: '#fff' }]}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <Text style={fm.section}>{isPhone ? 'PHONE DETAILS' : cat === 'tv' ? 'TV DETAILS' : 'ITEM DETAILS'}</Text>
          <View style={fm.card}>
            {isPhone ? (
              <TouchableOpacity onPress={() => setOcr('all')} style={fm.scanLabel} activeOpacity={0.85} accessibilityRole="button">
                <FontIcon name="upc-scan" size={18} color={P.dark} center />
                <Text style={fm.scanLabelText}>Scan box label (auto-fill)</Text>
              </TouchableOpacity>
            ) : cat === 'tv' ? null : (
              <View style={fm.field}>
                <Text style={fm.label}>Accessory Type</Text>
                <SubcatChips value={sub} onSelect={x => { setSub(x); if (!editId) applyType('accessory', x); }} />
              </View>
            )}
            {isPhone ? (
              <>
                {box('IMEI 1', f.imei, set('imei'), { kb: 'number-pad', caps: 'none', code: true, scan: () => setOcr('imei') })}
                {box('IMEI 2 (Dual SIM)', f.imei2, set('imei2'), { kb: 'number-pad', caps: 'none', code: true, scan: () => setOcr('imei2') })}
              </>
            ) : cat === 'tv' ? box('Serial No (optional)', f.serial, set('serial'), { caps: 'characters', code: true, scan: () => setOcr('serial') }) : null}
            {cat === 'tv' ? (
              <>
                {two(box('Brand', f.brand, set('brand'), { style: { flex: 1 } }),
                  box('Inch', f.inch, v => set('inch')(v.replace(/[^\d.]/g, '')), { kb: 'number-pad', style: { flex: 1 } }))}
                {chips(INCH_OPTIONS, f.inch, x => setF({ ...f, inch: x }), x => `${x} Inch`)}
                {box('Model', f.name, set('name'))}
                {box('Purchase Date', pdate, setPdate, { caps: 'none', placeholder: 'YYYY-MM-DD', cal: true })}
              </>
            ) : (
              <>
                {two(box('Brand', f.brand, set('brand'), { style: { flex: 1 } }),
                  box(isUnit(cat) ? 'Model' : 'Item Name', f.name, set('name'), { style: { flex: 1 } }))}
                {two(box('Colour', f.color, set('color'), { style: { flex: 1 } }),
                  box('Purchase Date', pdate, setPdate, { caps: 'none', placeholder: 'YYYY-MM-DD', cal: true, style: { flex: 1 } }))}
              </>
            )}
            {isPhone && (
              <>
                <View style={fm.field}>
                  {box('Memory (Storage)', f.storage, set('storage'), { placeholder: 'e.g. 128 GB', caps: 'characters' })}
                  {chips(STORAGE_OPTIONS, f.storage, x => setF({ ...f, storage: x }))}
                </View>
                <View style={fm.field}>
                  {box('RAM', f.ram, set('ram'), { placeholder: 'e.g. 8 GB', caps: 'characters' })}
                  {chips(RAM_OPTIONS, f.ram, x => setF({ ...f, ram: x }))}
                </View>
                {box('Serial No', f.serial, set('serial'), { caps: 'characters', code: true, scan: () => setOcr('serial') })}
              </>
            )}
          </View>

          <Text style={fm.section}>PRICING</Text>
          <View style={fm.card}>
            {/* HSN and GST % are not shown: both follow the item type and are still saved for the invoice;
                the GST % can be changed per item in New bill */}
            {two(box('Purchase Price', f.cost, v => set('cost')(cleanAmount(v)), { kb: 'decimal-pad', caps: 'none', placeholder: '₹ 0', style: { flex: 1 } }),
              box('Selling Price (With GST)', f.price, v => set('price')(cleanAmount(v)), { kb: 'decimal-pad', caps: 'none', placeholder: '₹ 0', style: { flex: 1 } }))}
            {oneEach ? (
              <View style={fm.qtyRow}>
                <View style={{ flex: 1 }}>
                  <Text style={fm.qtyLabel}>Quantity</Text>
                  <Text style={fm.qtyHint}>{cat === 'tv' ? '1 per serial no' : '1 per IMEI'}</Text>
                </View>
                <View style={fm.locked}><FontIcon name="lock" size={13} color={P.muted} center /><Text style={fm.lockedText}>1</Text></View>
              </View>
            ) : (
              <View style={fm.qtyRow}>
                <View style={{ flex: 1 }}>
                  <Text style={fm.qtyLabel}>Quantity</Text>
                  <Text style={fm.qtyHint}>units to add</Text>
                </View>
                <TouchableOpacity onPress={() => set('qty')(String(Math.max(1, qtyN - 1)))} style={fm.step} accessibilityLabel="One less">
                  <Text style={fm.stepText}>{'−'}</Text>
                </TouchableOpacity>
                <TextInput value={f.qty} onChangeText={v => set('qty')(v.replace(/\D/g, ''))} keyboardType="number-pad" accessibilityLabel="Quantity"
                  style={fm.qtyInput} />
                <TouchableOpacity onPress={() => set('qty')(String(qtyN + 1))} style={fm.step} accessibilityLabel="One more">
                  <Text style={fm.stepText}>+</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </ScrollView>
        {/* fixed dark footer: total of what is being added + the save button */}
        <View style={fm.footer}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={fm.totalLabel}>Total Gross Price</Text>
            <Text style={fm.totalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{money(qtyN * sellN)}</Text>
            <Text style={fm.totalHint}>{qtyN} × {money(sellN)}</Text>
          </View>
          <TouchableOpacity onPress={save} style={fm.save} activeOpacity={0.85} accessibilityRole="button">
            <Text style={fm.saveText}>{editId ? 'Save changes' : 'Add to stock'}</Text>
          </TouchableOpacity>
        </View>
        <Calendar visible={calOpen} dateOnly value={pdate} onPick={v => { setCalOpen(false); setPdate(v); }} onClose={() => setCalOpen(false)} />
        <Scanner visible={!!scan} want={scan} onClose={() => setScan(null)} hint={HINTS[scan]} accept={accept} onScan={onScanned} />
        <OcrScanner visible={!!ocr} only={ocr === 'search' ? SEARCH_FIELDS : ocr && ocr !== 'all' ? [ocr] : null} anyOne={ocr === 'search'} noEdit={ocr === 'search'} onClose={() => setOcr(null)} onResult={onOcr} />
      </View>
    );
  }

  // main types; Accessories shows its types (Headset, Charger ...) in a second row below
  const typeChips = [['all', 'All types'], ['phone', 'Phones'], ['tv', 'TVs'], ['accessory', 'Accessories'],
    // categories the shop added from supplier invoices (Smart Watch...)
    ...[...new Set(items.map(i => i.category).filter(c => c && !['phone', 'tv', 'accessory'].includes(c)))].map(c => [`c:${c}`, c])];
  // Look = Yamuna's design files StockScreen.jsx + stock.css (2026-12-16): page title + Add item, three cards,
  // one filter card, product cards, the Total Stock Value bar, and on a computer (> 850 px) the Inventory Snapshot.
  // Values at the PURCHASE price ("At purchase price"; the selling price when no purchase price is saved).
  const wide = win.width > 850, narrow = win.width <= 600;
  const rupee = v => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const costOf = r => Number(r.cost) || Number(r.price) || 0;
  const unitsOf = g => g.rows.reduce((u, r) => u + (Number(r.qty) || 0), 0);
  const valueOf = g => g.rows.reduce((u, r) => u + (Number(r.qty) || 0) * costOf(r), 0);
  if (sort === 'value') products.sort((a, b) => valueOf(b) - valueOf(a));
  const grand = products.reduce((n, g) => n + valueOf(g), 0);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const iconOf = c => ((c || 'phone') === 'phone' ? 'phone' : c === 'tv' ? 'tv' : 'headphones');
  const labelOf = c => { c = c || 'phone'; return c === 'phone' ? 'Phones' : c === 'tv' ? 'TVs' : c === 'accessory' ? 'Accessories' : c; };
  const snap = [];
  for (const g of products) {
    const l = labelOf(g.rows[0].category);
    let x = snap.find(y => y.label === l);
    if (!x) { x = { label: l, icon: iconOf(g.rows[0].category), products: 0, units: 0 }; snap.push(x); }
    x.products += 1; x.units += unitsOf(g);
  }
  snap.sort((a, b) => (['Phones', 'TVs', 'Accessories'].indexOf(a.label) + 1 || 9) - (['Phones', 'TVs', 'Accessories'].indexOf(b.label) + 1 || 9));

  // computer: the eyebrow and line; phones: nothing (the + sits after the search box)
  const heading = narrow ? null : (
    <View style={sk.headRow}>
      <Text style={sk.eyebrow}>EVERY ITEM. EVERY DETAIL.</Text>
      <Text style={sk.headCopy}>A clear view of what's on your shelf.</Text>
    </View>
  );
  // "+ Add New Stock" across the whole width at the top of the page (Yamuna, 2026-12-16; was a + after the search box)
  const addBtn = (
    <TouchableOpacity onPress={openNew} style={sk.addNew} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Add new stock">
      <FontIcon name="plus" size={20} color="#fff" center />
      <Text style={sk.addNewText}>Add New Stock</Text>
    </TouchableOpacity>
  );
  const tab = (title, id) => (
    <TouchableOpacity key={id} onPress={() => setShow(id)} style={[sk.tab, show === id && sk.tabOn, narrow && { paddingHorizontal: 12, minHeight: 34 }]}
      activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ selected: show === id }}>
      <Text style={[sk.tabText, show === id && { color: '#fff' }]}>{title}</Text>
    </TouchableOpacity>
  );
  const controls = (
    <View style={[sk.controls, narrow && { paddingHorizontal: 12, paddingTop: 13, borderRadius: 13 }]}>
      <View style={!narrow && { flexDirection: 'row', alignItems: 'flex-end' }}>
        <View style={[!narrow && { width: win.width > 1050 ? 245 : 210, marginRight: 14 }, narrow && { flexDirection: 'row', alignItems: 'center' }]}>
          {/* the shop box has 10 px below it, so the label gets the same on phones and both sit centred */}
          <View style={[{ flexDirection: 'row', alignItems: 'center' }, !narrow && { marginBottom: 7 }, narrow && { marginRight: 10, marginBottom: 10 }]}>
            <FontIcon name="shop" size={13} color={P.ink} center />
            <Text style={[sk.fLabel, { marginBottom: 0, marginLeft: 5 }]}>Shop</Text>
          </View>
          <View style={narrow && { flex: 1 }}>
            <Dropdown value={shopSel} onSelect={setFilterShop}
              options={[...shops.map(x => ({ id: x.id, label: x.id === activeId ? `${x.name} (Default)` : x.name })), { id: 'all', label: 'All shops' }]} />
          </View>
        </View>
        <View style={[{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }, !narrow && { flex: 1 }]}>
          <View style={[sk.search, { flex: 1, marginBottom: 0 }]}>
            <FontIcon name="search" size={17} color={P.muted} center />
            <TextInput style={sk.searchInput} value={q} onChangeText={setQ} accessibilityLabel="Search stock"
              placeholder="Search product, brand, IMEI or model" placeholderTextColor="#8A9A98" autoCorrect={false} />
            <ClearX value={q} onClear={setQ} />
            <ScanIconButton onPress={() => setOcr('search')} />
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
        <View style={{ flexDirection: 'row', gap: narrow ? 5 : 7 }}>{tab('In stock', 'in_stock')}{tab('Sold', 'sold')}{tab('All', 'all')}</View>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Dropdown inline value={filterCat} options={typeChips.map(([id, label]) => ({ id, label }))}
            onSelect={id => { setFilterCat(id); setFilterSub(null); setSubOpen(false); }} />
        </View>
      </View>
      {filterCat === 'accessory' && (
        // folded: the header shows the chosen type; open: header "Accessory type", the chips, scrolled to the chosen one
        <View style={[sk.subRow, { marginTop: 10 }]}>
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
      <View style={[sk.meta, narrow && { marginHorizontal: -12, paddingHorizontal: 12 }]}>
        <Text style={{ flex: 1, color: P.muted, fontSize: 13 }}>
          <Text style={{ color: P.ink, fontWeight: '800', fontSize: 14 }}>{plural(products.length, 'item')}</Text>{'  •  '}{allUnits} units
        </Text>
        <Text style={{ color: P.muted, fontSize: 13, marginRight: 4 }}>Sort:</Text>
        <Dropdown inline value={sort} onSelect={setSort} options={SORTS} />
      </View>
    </View>
  );
  const renderProduct = (g, n) => {
    const i = g.rows[0];
    const phone = (i.category || 'phone') === 'phone', tv = i.category === 'tv';
    const units = unitsOf(g);
    const open = isExpanded(g, n);
    const onePrice = g.rows.every(r => costOf(r) === costOf(i));
    const desc = (phone ? [i.color, i.ram, i.storage] : tv ? [i.inch ? `${i.inch} Inch` : '', i.color]
      : [i.color, i.category === 'accessory' && i.subcategory]).filter(Boolean);
    const type = catLabel(i.category, null).replace('Accessory · Other', 'Accessory');
    const view = r => setViewKey({ key: g.key, vkey: r.vkey || `i${r.id}` });
    return (
      <View key={g.key} style={[sk.product, open && sk.productOpen]}>
        {open && <View style={sk.productBar} />}
        <TouchableOpacity activeOpacity={0.85} onPress={() => toggle(g, n)} accessibilityState={{ expanded: open }}
          style={[sk.toggle, open && { backgroundColor: P.soft }, narrow && { paddingVertical: 14, paddingLeft: 13, paddingRight: 11 }]}>
          {!narrow && (
            <View style={[sk.productIcon, open && { backgroundColor: '#fff' }]}>
              <FontIcon name={iconOf(i.category)} size={21} color={P.dark} center />
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
              <Text style={[sk.productName, narrow && { fontSize: 15 }]}>{i.name}</Text>
              <View style={[sk.nameBadge, open && { backgroundColor: '#fff' }]}><Text style={sk.nameBadgeText}>{units}</Text></View>
            </View>
            <Text style={sk.productDesc} numberOfLines={1}>{[i.brand, ...desc].filter(Boolean).join(' · ')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
              <View style={[sk.category, open && { backgroundColor: '#fff' }]}><Text style={sk.categoryText}>{type}</Text></View>
              {i.shop_name && shopSel === 'all' ? <Text style={{ color: P.muted, fontSize: 11, marginLeft: 8 }}>{i.shop_name}</Text> : null}
            </View>
          </View>
          <View style={{ alignItems: 'flex-end', marginRight: 10, maxWidth: narrow ? 125 : 210 }}>
            <Text style={[sk.priceStrong, narrow && { fontSize: 16 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{rupee(valueOf(g))}</Text>
            {!narrow && <Text style={sk.priceSmall} numberOfLines={1}>{onePrice ? `${units} × ${rupee(costOf(i))}` : plural(units, 'unit')}</Text>}
          </View>
          <View style={[sk.expand, open && { backgroundColor: '#fff' }, narrow && { width: 26, height: 26 }]}>
            <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
              <FontIcon name="chevron-down" size={narrow ? 14 : 16} color={open ? P.dark : P.muted} center />
            </View>
          </View>
        </TouchableOpacity>
        {open && (
          <View style={[sk.details, narrow && { paddingHorizontal: 11, paddingBottom: 11 }]}>
            <Text style={sk.detailHead}>Stock Items <Text style={{ color: P.muted, fontWeight: '500' }}>({g.rows.length})</Text></Text>
            {g.rows.map((r, k) => {
              const sold = r.status === 'sold';
              return (
                // one stock item: number, IMEI or quantity, unit (purchase) price, In stock / Sold, trash; tap = the item popup
                <TouchableOpacity key={r.vkey || r.id} activeOpacity={0.75} onPress={() => view(r)} style={[sk.detailRow, narrow && { padding: 9, gap: 6 }]}>
                  <View style={[sk.detailNo, narrow && { width: 27, height: 30 }]}><Text style={{ color: P.dark, fontWeight: '700', fontSize: 12 }}>{k + 1}</Text></View>
                  <View style={{ flex: phone ? 1.6 : 0.6, minWidth: 0 }}>
                    <Text style={sk.detailSmall}>{phone ? 'IMEI No' : 'Quantity'}</Text>
                    <Text style={[sk.detailStrong, phone && !r.imei && { color: '#B26A00' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      {phone ? (r.imei || 'Not entered') : String(Number(r.qty) || 0)}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={sk.detailSmall}>Unit Price</Text>
                    <Text style={sk.detailStrong} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{rupee(costOf(r))}</Text>
                  </View>
                  <View style={[sk.inStock, sold && { backgroundColor: P.dangerSoft }]}>
                    <View style={[sk.inDot, sold && { backgroundColor: P.danger }]} />
                    <Text style={[sk.inText, sold && { color: P.danger }]}>{sold ? 'Sold' : 'In stock'}</Text>
                  </View>
                  <TouchableOpacity onPress={() => removeUnit(r)} accessibilityLabel={`Remove ${i.name} stock item`} hitSlop={6} style={sk.delete}>
                    <TrashIcon color={P.danger} size={narrow ? 16 : 18} />
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    );
  };
  const showAll = () => { setShow('all'); setFilterCat('all'); setFilterSub(null); setQ(''); };
  const soldEmpty = show === 'sold' && !q;
  const empty = (
    <View style={sk.empty}>
      <View style={sk.emptyIcon}><FontIcon name="box-seam" size={27} color={P.dark} center /></View>
      <Text style={sk.emptyTitle}>{soldEmpty ? 'No Sold Items Here' : 'No Matching Stock'}</Text>
      <Text style={sk.emptyText}>{soldEmpty ? 'Sold items will appear here.' : 'Try another search, shop or product type.'}</Text>
      <TouchableOpacity onPress={showAll} style={sk.emptyButton} accessibilityRole="button"><Text style={sk.emptyButtonText}>Show all stock</Text></TouchableOpacity>
    </View>
  );
  const totalBar = products.length ? (
    <View style={[sk.totalBar, narrow && { padding: 16, paddingHorizontal: 20 }]}>
      <View style={{ flex: 1 }}>
        <Text style={sk.totalLabel}>Total Stock Value</Text>
        <Text style={sk.totalSmall}>{plural(products.length, 'product')} · {allUnits} units</Text>
      </View>
      <Text style={[sk.totalValue, narrow && { fontSize: 18 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{rupee(grand)}</Text>
    </View>
  ) : null;
  const insights = (
    <View style={sk.insights}>
      <View style={sk.insightsHead}>
        <Text style={sk.insightsKicker}>INVENTORY SNAPSHOT</Text>
        <FontIcon name="box" size={22} color="#fff" center />
      </View>
      <View style={{ padding: 20 }}>
        <Text style={sk.insightsTitle}>Your Stock At A Glance</Text>
        <View style={sk.snapTotal}>
          <Text style={{ color: P.muted, fontSize: 12 }}>Current Value</Text>
          <Text style={sk.snapAmt} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{rupee(grand)}</Text>
        </View>
        <View style={sk.catList}>
          {snap.map(x => (
            <View key={x.label} style={sk.catRow}>
              <View style={sk.catIcon}><FontIcon name={x.icon} size={17} color={P.dark} center /></View>
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={{ color: P.ink, fontSize: 13, fontWeight: '800' }}>{x.label}</Text>
                <Text style={{ color: P.muted, fontSize: 11, marginTop: 2 }}>{plural(x.products, 'product')}</Text>
              </View>
              <Text style={{ color: P.muted, fontSize: 12 }}>{plural(x.units, 'unit')}</Text>
            </View>
          ))}
        </View>
        <View style={sk.tip}>
          <FontIcon name="box-seam" size={18} color={P.primary} center />
          <View style={{ flex: 1, marginLeft: 9 }}>
            <Text style={{ color: P.ink, fontSize: 13, fontWeight: '800' }}>Simple stock, smart decisions.</Text>
            <Text style={{ color: P.muted, fontSize: 11, marginTop: 4 }}>Open any product to see its items, then tap one for its details.</Text>
          </View>
        </View>
      </View>
    </View>
  );

  // the Stock item popup: one stock item; pencil = the full edit page (ImportGroup), trash = delete (Yes/No)
  const viewGroup = viewKey && products.find(g => g.key === viewKey.key);
  const viewRow = viewGroup && viewGroup.rows.find(r => (r.vkey || `i${r.id}`) === viewKey.vkey);
  const editGroup = editKey && products.find(g => g.key === editKey.key);
  const editRow = editGroup && editGroup.rows.find(r => (r.vkey || `i${r.id}`) === editKey.vkey);
  const popups = (
    <>
      {!!viewRow && (
        <StockItemPopup key={viewRow.vkey} row={viewRow} onClose={() => setViewKey(null)}
          onEdit={() => { setViewKey(null); setEditKey(viewKey); }}
          onRemove={() => { setViewKey(null); removeUnit(viewRow); }}
          onSave={async ({ qty, price }) => { setViewKey(null); await saveFromItem({ [`i${viewRow.id}`]: { qty, price: String(price) } }); }} />
      )}
      {!!editRow && (
        <StockEditPopup key={`e${editRow.vkey}`} row={editRow} onClose={() => setEditKey(null)}
          onRemove={() => { setEditKey(null); removeUnit(editRow); }}
          onSave={async patch => { setEditKey(null); await saveFromItem({ [`i${editRow.id}`]: patch }); }} />
      )}
      {!!openGroup && (
        <ImportGroup items={openRows.map(asRow)} allRows={items.map(asRow)}
          onPatch={saveFromItem} onRemove={removeOne} onClose={() => setOpenKey(null)} title="Stock item" withDate />
      )}
      <Scanner visible={!!scan} want={scan} onClose={() => setScan(null)} hint={HINTS[scan]} accept={accept} onScan={onScanned} />
      <OcrScanner visible={!!ocr} only={ocr === 'search' ? SEARCH_FIELDS : ocr && ocr !== 'all' ? [ocr] : null} anyOne={ocr === 'search'} noEdit={ocr === 'search'} onClose={() => setOcr(null)} onResult={onOcr} />
    </>
  );

  const pad = narrow ? { paddingTop: 18, paddingHorizontal: 13, paddingBottom: 24 } : { paddingTop: 34, paddingHorizontal: win.width > 1050 ? 32 : 24, paddingBottom: 28 };
  if (wide) {
    // computer: one scroll; the list at the left, the snapshot panel (300 px) at the right
    return (
      <View style={sk.screen}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[pad, { width: '100%', maxWidth: 1280, alignSelf: 'center' }]}>
          {heading}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              {addBtn}
              {controls}
              <View style={{ marginTop: 16 }}>{products.length ? products.map(renderProduct) : empty}</View>
            </View>
            <View style={{ width: win.width > 1050 ? 300 : 270, marginLeft: win.width > 1050 ? 22 : 17 }}>{insights}</View>
          </View>
        </ScrollView>
        {totalBar}
        {popups}
      </View>
    );
  }
  return (
    <View style={sk.screen}>
      <FlatList ref={listRef} data={products} keyExtractor={g => g.key} keyboardShouldPersistTaps="handled" contentContainerStyle={pad}
        extraData={[expanded, show, shopSel]}
        ListHeaderComponent={<View style={{ marginBottom: narrow ? 12 : 16 }}>{heading}{addBtn}{controls}</View>}
        ListEmptyComponent={empty}
        renderItem={({ item: g, index: n }) => renderProduct(g, n)} />
      {totalBar}
      {popups}
    </View>
  );
}

const sk = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.canvas },
  headRow: { marginBottom: 22 },
  eyebrow: { color: P.dark, fontSize: 10, fontWeight: '800', letterSpacing: 1.8, marginBottom: 8 },
  headCopy: { color: P.muted, marginTop: 9, fontSize: 14 },
  controls: { paddingTop: 19, paddingHorizontal: 20, borderWidth: 1, borderColor: P.line, borderRadius: 15, backgroundColor: P.surface, overflow: 'hidden',
    shadowColor: P.ink, shadowOpacity: 0.04, shadowRadius: 11, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  fLabel: { color: P.ink, fontSize: 12, fontWeight: '700', marginBottom: 7 },
  search: { flexDirection: 'row', alignItems: 'center', minHeight: 43, borderWidth: 1, borderColor: P.line, borderRadius: 9, paddingLeft: 13, marginBottom: 10 },
  addNew: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 12, backgroundColor: P.primary, marginBottom: 14,
    shadowColor: P.ink, shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  addNewText: { color: '#fff', fontSize: 16, fontWeight: '800', marginLeft: 8 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: P.ink, paddingVertical: 9, marginLeft: 10 },
  tab: { minHeight: 35, paddingHorizontal: 14, borderWidth: 1, borderColor: P.line, borderRadius: 999, backgroundColor: P.surface, alignItems: 'center', justifyContent: 'center' },
  tabOn: { borderColor: P.primary, backgroundColor: P.primary },
  tabText: { color: P.muted, fontSize: 13, fontWeight: '700' },
  meta: { flexDirection: 'row', alignItems: 'center', marginTop: 17, marginHorizontal: -20, paddingHorizontal: 20, paddingVertical: 8, borderTopWidth: 1, borderTopColor: P.line, backgroundColor: P.canvas },
  product: { borderWidth: 1, borderColor: P.line, borderRadius: 14, backgroundColor: P.surface, overflow: 'hidden', marginBottom: 13,
    shadowColor: P.ink, shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  productOpen: { borderColor: '#B9DDD3' },
  productBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: P.primary, zIndex: 2 },
  toggle: { flexDirection: 'row', alignItems: 'center', paddingVertical: 19, paddingRight: 19, paddingLeft: 21 },
  productIcon: { width: 43, height: 43, borderRadius: 11, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  productName: { fontSize: 16, fontWeight: '800', color: P.ink, letterSpacing: -0.2, marginRight: 7 },
  nameBadge: { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 6, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center' },
  nameBadgeText: { color: P.dark, fontSize: 11, fontWeight: '800' },
  productDesc: { color: P.muted, fontSize: 12, marginTop: 4 },
  category: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5, backgroundColor: P.soft },
  categoryText: { color: P.dark, fontSize: 10, fontWeight: '800' },
  priceStrong: { color: P.dark, fontSize: 18, fontWeight: '800', letterSpacing: -0.45 },
  priceSmall: { color: P.muted, fontSize: 10, marginTop: 5 },
  expand: { width: 29, height: 29, borderRadius: 8, backgroundColor: P.canvas, alignItems: 'center', justifyContent: 'center' },
  details: { paddingHorizontal: 18, paddingBottom: 17, backgroundColor: P.surface },
  detailHead: { fontSize: 13, fontWeight: '800', color: P.ink, paddingTop: 14, paddingBottom: 11, paddingHorizontal: 2 },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 15, padding: 13, borderWidth: 1, borderColor: P.line, borderRadius: 10, backgroundColor: P.canvas, marginBottom: 8 },
  detailNo: { width: 32, height: 32, borderRadius: 8, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center' },
  detailSmall: { color: P.muted, fontSize: 10 },
  detailStrong: { color: P.ink, fontSize: 13, fontWeight: '800', marginTop: 3 },
  inStock: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8, borderRadius: 7, backgroundColor: P.soft },
  inDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: P.primary, marginRight: 5 },
  inText: { color: P.dark, fontSize: 11, fontWeight: '800' },
  delete: { width: 30, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  totalBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 22, backgroundColor: P.navy },
  totalLabel: { color: '#fff', fontSize: 14, fontWeight: '800' },
  totalSmall: { color: 'rgba(255,255,255,0.68)', fontSize: 11, marginTop: 4 },
  totalValue: { color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: -0.6, marginLeft: 12, maxWidth: 230 },
  empty: { alignItems: 'center', paddingVertical: 42, paddingHorizontal: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: '#A9D3C7', borderRadius: 14, backgroundColor: P.surface, marginBottom: 13 },
  emptyIcon: { width: 56, height: 56, borderRadius: 14, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: 15, fontSize: 17, fontWeight: '800', color: P.ink },
  emptyText: { marginTop: 7, color: P.muted, fontSize: 13, textAlign: 'center' },
  emptyButton: { marginTop: 17, paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8, backgroundColor: P.primary },
  emptyButtonText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  insights: { borderWidth: 1, borderColor: P.line, borderRadius: 15, backgroundColor: P.surface, overflow: 'hidden',
    shadowColor: P.ink, shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 10 }, elevation: 2 },
  insightsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 21, backgroundColor: P.navy },
  insightsKicker: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  insightsTitle: { fontSize: 17, fontWeight: '800', color: P.ink, letterSpacing: -0.3 },
  snapTotal: { marginTop: 18, padding: 15, borderRadius: 10, backgroundColor: P.soft },
  snapAmt: { marginTop: 5, color: P.dark, fontSize: 22, fontWeight: '800', letterSpacing: -0.7 },
  catList: { paddingVertical: 19, gap: 13, borderBottomWidth: 1, borderBottomColor: P.line },
  catRow: { flexDirection: 'row', alignItems: 'center' },
  catIcon: { width: 35, height: 35, borderRadius: 9, backgroundColor: P.canvas, alignItems: 'center', justifyContent: 'center' },
  tip: { flexDirection: 'row', alignItems: 'flex-start', paddingTop: 18 },
  // accessory type row and the add / edit form
  subRow: { backgroundColor: '#E6F4EA', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10 },
  accHead: { flexDirection: 'row', alignItems: 'center', minHeight: 28 },
  subLabel: { fontSize: 15, fontWeight: '700', color: '#14213D' },
  subChev: { fontSize: 16, color: '#0E5A3C', paddingHorizontal: 6 },
  formTop: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 10, paddingVertical: 8, paddingLeft: 14, paddingRight: 8, marginBottom: 10 },
  formTitle: { flex: 1, fontSize: 18, fontWeight: '800', color: G.ink },
  cancelBtn: { paddingHorizontal: 10, paddingVertical: 4 },
  cancelX: { color: C.btn, fontSize: 24, fontWeight: '800' },
});

