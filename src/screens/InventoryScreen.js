import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, findProductByEan, findManufacturer, hsnForType, upsertProduct } from '../db';
import { fmtInput, parseInput } from '../dt';
import { INCH_OPTIONS, catLabel, isUnit, itemTypeOf, validEan } from '../catalog';
import Scanner from '../Scanner';
import OcrScanner from '../OcrScanner';
import ShopPicker from '../ShopPicker';
import { useShop } from '../useShop';
import { Chevron, G } from '../InvoiceUI';
import ImportGroup, { TrashIcon } from '../ImportGroup';
import SubcatChips, { useSubcats } from '../SubcatChips';
import { Btn, Card, Chip, DateTimeField, Dropdown, Field, ScanIconButton, Segmented, s, C } from '../ui';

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
  const [mfr, setMfr] = useState('');            // manufacturer, from the Brand list
  const [eanMsg, setEanMsg] = useState('');
  const [pdate, setPdate] = useState(fmtInput()); // purchase date and time, today by default
  const [cat, setCat] = useState('phone');           // 'phone' | 'tv' | 'accessory'
  const [sub, setSub] = useState(DEFAULT_SUB);      // accessory sub category
  const [filterCat, setFilterCat] = useState('all'); // 'all' | 'phone' | a sub category name
  const [editId, setEditId] = useState(null);       // id of the item being edited, or null when adding
  const [editShopId, setEditShopId] = useState(null);
  const [scan, setScan] = useState(null);           // 'imei' | 'imei2' | 'serial' | 'search' | null
  const [ocr, setOcr] = useState(false);
  const [raw, setRaw] = useState('');
  const [rawOpen, setRawOpen] = useState(false);
  const [show, setShow] = useState('in_stock');
  const [filterShop, setFilterShop] = useState(null); // 'all', a shop id, or null = the billing (default) shop
  const [openKey, setOpenKey] = useState(null); // the item popup: { key: product, id: one stock item } or null
  const [expanded, setExpanded] = useState(null); // product cards opened: { key: true }; null = only the first
  const [q, setQ] = useState('');
  const [formOpen, setFormOpen] = useState(false); // the add / edit form instead of the list
  const [sort, setSort] = useState('latest');
  const listRef = useRef(null);

  const load = async () => {
    const d = await db();
    setItems(await d.getAllAsync('SELECT i.*, sh.name AS shop_name, p.ean AS ean, p.manufacturer AS manufacturer FROM inventory i LEFT JOIN shops sh ON sh.id=i.shop_id LEFT JOIN products p ON p.id=i.product_id ORDER BY i.id DESC'));
  };
  useFocusEffect(useCallback(() => { load(); }, []));
  const set = k => v => setF({ ...f, [k]: v });
  React.useEffect(() => { let on = true; findManufacturer(f.brand).then(m => on && setMfr(m || '')); return () => { on = false; }; }, [f.brand]);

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
  const oneEach = isUnit(cat); // phones and TVs: one per IMEI / serial number, qty 1

  const clearForm = () => {
    setF(blank); setEanMsg(''); setPdate(fmtInput()); setSub(DEFAULT_SUB); setRaw(''); setRawOpen(false); setEditId(null); setEditShopId(null);
  };
  // + : a blank form to add stock
  const openNew = useCallback(() => {
    setF(blank); setEanMsg(''); setPdate(fmtInput()); setSub(DEFAULT_SUB); setRaw(''); setRawOpen(false); setEditId(null); setEditShopId(null);
    setFormOpen(true);
  }, []);
  const closeForm = () => { clearForm(); setFormOpen(false); };
  // the + at the top right (App.js) sets the "add" parameter: open a blank form
  const addAt = route && route.params && route.params.add;
  useLayoutEffect(() => { if (addAt) openNew(); }, [addAt, openNew]);

  // the item screen (the same one as on supplier invoices) works on rows like an invoice's
  const asRow = i => ({
    uid: `i${i.id}`, inv_id: i.id, saved: true, name: i.name, category: i.category || 'phone', subcategory: i.subcategory,
    brand: i.brand, color: i.color, storage: i.storage, ram: i.ram, inch: i.inch, manufacturer: i.manufacturer,
    imei: i.imei || '', imei2: i.imei2 || '', serial: i.serial || '', ean: i.ean, hsn: i.hsn, gst_rate: i.gst_rate,
    qty: i.qty > 0 ? i.qty : 1, rate: String(i.cost || 0), price: String(i.price || 0),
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
          await d.runAsync('UPDATE inventory SET name=?,brand=?,color=?,storage=?,ram=?,inch=?,imei=?,imei2=?,serial=?,price=?,qty=?,category=?,subcategory=? WHERE id=?',
            [n.name, n.brand || null, n.color || null, n.storage || null, n.ram || null, n.inch || null, n.imei || null, n.imei2 || null,
             n.serial || null, Number(n.price) || 0, pt.qty != null ? Number(pt.qty) : cur.qty, n.category || cur.category,
             n.category === 'accessory' ? n.subcategory || null : cur.subcategory, cur.id]);
        }
      });
      load();
    } catch (e) {
      Alert.alert('Could not save', /UNIQUE/i.test(String(e.message)) ? 'This IMEI is already in stock on another item.' : String(e.message));
    }
  };
  const removeOne = async uid => {
    const d = await db();
    await d.runAsync('DELETE FROM inventory WHERE id=?', [Number(String(uid).slice(1))]);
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

  // Label scan: only brand, model (item name), colour, RAM and MRP are filled. All stay editable.
  const onOcr = (p, text) => {
    setOcr(false);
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
    if (p.mrp) { n.mrp = p.mrp; got.push('MRP'); }
    if (isPhone && p.imei) { n.imei = p.imei; got.push('IMEI 1'); }
    if (isPhone && p.imei2) { n.imei2 = p.imei2; got.push('IMEI 2'); }
    setF(n);
    if (got.length) Alert.alert('Label read', `Filled: ${got.join(', ')}. Please check and correct anything that looks wrong.`);
    else if (!text) Alert.alert('No text found', 'The camera did not pick up any text. Use the torch, tap the text to focus, and try again.');
    else Alert.alert('Nothing recognised', 'Text was read but no brand, model, colour, RAM or MRP was found. The text read is shown under the scan button.');
  };

  const save = async () => {
    if (!formShop) return Alert.alert('Choose a shop first');
    const pIso = parseInput(pdate);
    if (!pIso) return Alert.alert('Check the purchase date', 'Use the format YYYY-MM-DD HH:mm, for example 2026-11-30 14:30. Tap Now for the current time.');
    if (!f.name.trim() || !f.price) return Alert.alert(oneEach ? 'Enter the model name and selling price' : 'Enter the item name and selling price');
    if (cat === 'tv' && !f.serial.trim()) return Alert.alert('Enter the serial number', 'Each TV is tracked by its serial number.');
    const i1 = isPhone ? f.imei.trim() : '', i2 = isPhone ? f.imei2.trim() : '';
    if (i1 && i1 === i2) return Alert.alert('IMEI 1 and IMEI 2 are the same', 'Scan or type the second IMEI.');
    const d = await db();
    const ids = [i1, i2].filter(Boolean);
    if (ids.length) {
      const ph = ids.map(() => '?').join(',');
      const dup = await d.getFirstAsync(
        `SELECT name FROM inventory WHERE (imei IN (${ph}) OR imei2 IN (${ph})) AND id <> ?`, [...ids, ...ids, editId || 0]);
      if (dup) return Alert.alert('Already in stock records', `An IMEI you entered already belongs to "${dup.name}".`);
    }
    const ean = f.ean.trim();
    if (ean && !validEan(ean)) return Alert.alert('Check the EAN', 'An EAN has 8 to 13 digits (usually 13).');
    const base = [f.name.trim(), f.hsn, Number(f.gst_rate) || 0, i1 || null, i2 || null, f.serial.trim() || null, Number(f.cost) || 0, Number(f.price)];
    const tvInch = cat === 'tv' ? (f.inch.trim() || null) : null;
    const extra = [f.brand.trim() || null, cat === 'tv' ? null : (f.color.trim() || null), isPhone ? (f.ram.trim() || null) : null, Number(f.mrp) || null, formShop.id,
      isPhone ? (f.storage.trim() || null) : null, cat, cat === 'accessory' ? sub : null];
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
        closeForm(); load();
        Alert.alert('Item updated');
      } else {
        const qty = oneEach ? 1 : Math.max(1, parseInt(f.qty, 10) || 1);
        await d.runAsync(
          'INSERT INTO inventory(name,hsn,gst_rate,imei,imei2,serial,cost,price,brand,color,ram,mrp,shop_id,storage,category,subcategory,qty,added_on,purchase_date,product_id,inch) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [...base, ...extra, qty, pIso, pIso, pid, tvInch]);
        // keep the model details for the next unit; IMEIs, serial and prices are entered fresh
        setEanMsg('');
        setF({ ...blank, name: f.name, brand: f.brand, color: f.color, inch: f.inch, ram: f.ram, storage: f.storage, mrp: f.mrp, hsn: f.hsn, gst_rate: f.gst_rate });
        setRaw(''); setPdate(fmtInput());
        load();
        Alert.alert('Added to stock', 'The model details are kept for the next unit. Tap "Back to stock" when you are done.');
      }
    } catch (e) {
      Alert.alert('Could not save item', String(e.message));
    }
  };

  const ql = q.toLowerCase();
  const shopSel = filterShop === null ? (activeId || 'all') : filterShop; // the billing shop first
  const list = items.filter(i =>
    (show === 'all' || i.status === show) &&
    (shopSel === 'all' || i.shop_id === shopSel) &&
    (filterCat === 'all' || (filterCat === 'phone' ? (i.category || 'phone') === 'phone' : filterCat === 'tv' ? i.category === 'tv'
      : filterCat.startsWith('c:') ? i.category === filterCat.slice(2) : i.subcategory === filterCat)) &&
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
  // the item popup: one stock item of a product
  const openGroup = openKey && products.find(g => g.key === openKey.key);
  const openRows = openGroup ? openGroup.rows.filter(r => r.id === openKey.id) : [];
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
          <Text style={sk.formTitle}>{editId ? 'Edit item' : 'Add stock'}</Text>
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
                  <Btn title="Scan box label (auto-fill)" kind="ghost" onPress={() => setOcr(true)} style={{ marginBottom: 6 }} />
                  <Text style={[s.mute, { marginBottom: 8 }]}>Fills IMEI 1, IMEI 2, brand, model, colour, RAM, storage and MRP. You can edit all of them.</Text>
                  {!!raw && (
                    <Text style={[s.mute, { marginBottom: 10 }]} numberOfLines={rawOpen ? undefined : 2} onPress={() => setRawOpen(!rawOpen)}>
                      Text read from label (tap to {rawOpen ? 'hide' : 'see all'}): {raw}
                    </Text>
                  )}
                </View>
              ) : cat === 'tv' ? null : (
                <View>
                  <Text style={s.label}>Accessory type</Text>
                  <SubcatChips value={sub} onSelect={x => { setSub(x); if (!editId) applyType('accessory', x); }} />
                </View>
              )}
              <View style={s.row}>
                <Field style={{ flex: 1, marginRight: 8 }} label="EAN (barcode on the box)" value={f.ean} onChangeText={onEan} keyboardType="number-pad" />
                <Btn title="Scan" kind="ghost" onPress={() => setScan('ean')} style={{ marginTop: 8 }} />
              </View>
              {!!eanMsg && <Text style={{ color: C.main, marginBottom: 8 }}>{eanMsg}</Text>}
              <DateTimeField label="Purchase date and time" value={pdate} onChange={setPdate} />
              <Field label={oneEach ? 'Model name' : 'Item name'} value={f.name} onChangeText={set('name')} />
              <View style={s.row}>
                <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={f.brand} onChangeText={set('brand')} />
                {cat === 'tv'
                  ? <Field style={{ flex: 1 }} label="Inch" value={f.inch} onChangeText={v => set('inch')(v.replace(/[^\d.]/g, ''))} keyboardType="number-pad" />
                  : <Field style={{ flex: 1 }} label="Colour" value={f.color} onChangeText={set('color')} />}
              </View>
              {cat === 'tv' && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
                  {INCH_OPTIONS.map(x => <Chip key={x} title={`${x} Inch`} on={f.inch === x} onPress={() => setF({ ...f, inch: x })} />)}
                </ScrollView>
              )}
              {!!f.brand.trim() && <Text style={[s.mute, { marginBottom: 8 }]}>Manufacturer: {mfr || 'not in the Brand list'}</Text>}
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
                </View>
              )}
              <Field label="MRP" value={f.mrp} onChangeText={set('mrp')} keyboardType="decimal-pad" />
              {isPhone && (
                <View>
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 1" value={f.imei} onChangeText={set('imei')} keyboardType="number-pad" />
                    <Btn title="Scan" kind="ghost" onPress={() => setScan('imei')} style={{ marginTop: 8 }} />
                  </View>
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 2 (dual SIM)" value={f.imei2} onChangeText={set('imei2')} keyboardType="number-pad" />
                    <Btn title="Scan" kind="ghost" onPress={() => setScan('imei2')} style={{ marginTop: 8 }} />
                  </View>
                </View>
              )}
              {/* serial number: phones, and accessories that have one (TVs) */}
              <View style={s.row}>
                <Field style={{ flex: 1, marginRight: 8 }} label={cat === 'tv' ? 'Serial number (required for TVs)' : isPhone ? 'Serial number' : 'Serial number (optional)'} value={f.serial} onChangeText={set('serial')} autoCapitalize="characters" />
                <Btn title="Scan" kind="ghost" onPress={() => setScan('serial')} style={{ marginTop: 8 }} />
              </View>
              <View style={s.row}>
                <Field style={{ flex: 1, marginRight: 8 }} label="Purchase price" value={f.cost} onChangeText={set('cost')} keyboardType="decimal-pad" />
                <Field style={{ flex: 1 }} label="Selling price (with GST)" value={f.price} onChangeText={set('price')} keyboardType="decimal-pad" />
              </View>
              <View style={s.row}>
                <Field style={{ flex: 1, marginRight: 8 }} label="HSN" value={f.hsn} onChangeText={set('hsn')} />
                <Field style={{ flex: 1, marginRight: 8 }} label="GST %" value={f.gst_rate} onChangeText={set('gst_rate')} keyboardType="decimal-pad" />
                {oneEach
                  ? <Field style={{ flex: 1 }} label="Qty" value="1" editable={false} />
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
        <OcrScanner visible={ocr} onClose={() => setOcr(false)} onResult={onOcr} />
      </View>
    );
  }

  const typeChips = [['all', 'All types'], ['phone', 'Phones'], ['tv', 'TVs'], ...subcats.map(x => [x, x]),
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
              <ScanIconButton onPress={() => setScan('search')} />
            </View>
            <View style={[s.row, { alignItems: 'center', marginBottom: 4 }]}>
              <Text style={{ color: C.ink, fontSize: 15, marginRight: 12 }}>Shop</Text>
              <View style={{ flex: 1 }}>
                <Dropdown value={shopSel} onSelect={setFilterShop}
                  options={[...shops.map(x => ({ id: x.id, label: x.id === activeId ? `${x.name} (Default)` : x.name })), { id: 'all', label: 'All shops' }]} />
              </View>
            </View>
            <View style={[s.row, { marginBottom: 6 }]}>
              <Chip title="In stock" on={show === 'in_stock'} onPress={() => setShow('in_stock')} />
              <Chip title="Sold" on={show === 'sold'} onPress={() => setShow('sold')} />
              <Chip title="All" on={show === 'all'} onPress={() => setShow('all')} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 8 }}>
              {typeChips.map(([id, label]) => <Chip key={id} title={label} on={filterCat === id} onPress={() => setFilterCat(id)} />)}
            </ScrollView>
            <View style={sk.countBar}>
              <Text style={{ fontWeight: '800', color: G.ink, fontSize: 17, flex: 1 }}>{products.length} {products.length === 1 ? 'item' : 'items'}</Text>
              <View style={{ width: 210 }}><Dropdown value={sort} onSelect={setSort} options={SORTS} /></View>
            </View>
          </View>}
        ListEmptyComponent={<Text style={s.mute}>No items match. Change the shop or filter, or tap + to add stock.</Text>}
        renderItem={({ item: g, index: n }) => {
          const i = g.rows[0];
          const phone = (i.category || 'phone') === 'phone', tv = i.category === 'tv';
          const units = g.rows.reduce((u, r) => u + (r.qty > 0 ? r.qty : 1), 0);
          const total = g.rows.reduce((u, r) => u + (r.qty > 0 ? r.qty : 1) * (Number(r.cost) || 0), 0);
          const rupee = v => `\u20B9 ${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          const open = isExpanded(g, n);
          const word = phone ? 'phones' : tv ? 'TVs' : 'items';
          return (
            <View style={sk.group}>
              {/* the product: tap to open or close its stock items */}
              <TouchableOpacity activeOpacity={0.8} onPress={() => toggle(g, n)} style={sk.groupHead}>
                <View style={{ flex: 1 }}>
                  <Text style={sk.title}>{i.name}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                    <Text style={{ color: G.mute, fontSize: 15 }}>
                      {[i.brand, tv ? (i.inch ? `${i.inch} Inch` : '') : i.color, i.category === 'accessory' && i.subcategory].filter(Boolean).join(' \u2022 ')}
                    </Text>
                    <View style={sk.badge}><Text style={{ color: G.green, fontWeight: '700', fontSize: 13 }}>{catLabel(i.category, null).replace('Accessory \u00B7 Other', 'Accessory')}</Text></View>
                  </View>
                  {i.shop_name && shopSel === 'all' ? <Text style={{ color: G.mute, fontSize: 13, marginTop: 2 }}>Shop: {i.shop_name}</Text> : null}
                </View>
                <View style={sk.unitsPill}><Text style={{ color: G.ink, fontWeight: '800' }}>{units} {units === 1 ? 'Unit' : 'Units'}</Text></View>
                <View style={{ width: 30, alignItems: 'center' }}><Chevron up={open} color={G.ink} /></View>
              </TouchableOpacity>
              {open && (
                <View style={{ padding: 10 }}>
                  <View style={sk.groupCost}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={{ fontWeight: '800', color: G.ink, fontSize: 16 }}>Group Purchase Cost</Text>
                      <Text style={{ color: G.mute }}>{units} individual {word} {'\u2022'} {rupee(i.cost)} each</Text>
                    </View>
                    <Text style={{ fontSize: 20, fontWeight: '800', color: G.green }}>{rupee(total)}</Text>
                  </View>
                  <View style={sk.subHead}><Text style={{ fontWeight: '800', color: G.ink, fontSize: 16 }}>Individual Stock Items</Text></View>
                  {g.rows.map((r, k) => {
                    const sold = r.status === 'sold';
                    const idLabel = phone ? 'IMEI No' : 'Serial No';
                    const idValue = phone ? (r.imei || 'Not entered') : (r.serial || (r.qty > 1 ? `Qty ${r.qty}` : '-'));
                    return (
                      // tap the row: the item popup for this stock item; the trash deletes it
                      <TouchableOpacity key={r.id} activeOpacity={0.75} onPress={() => setOpenKey({ key: g.key, id: r.id })} style={sk.unit}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                          <View style={sk.unitNo}><Text style={{ color: G.green, fontWeight: '800' }}>#{k + 1}</Text></View>
                          <View style={{ flex: 1.6 }}>
                            <Text style={sk.cellLabel}>{idLabel}</Text>
                            <Text style={[sk.cellValue, phone && !r.imei && { color: '#B26A00' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{idValue}</Text>
                          </View>
                          <View style={[{ flex: 1.2, paddingLeft: 10 }, sk.cellLine]}>
                            <Text style={sk.cellLabel}>Purchase Price</Text>
                            <Text style={sk.cellValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{rupee(r.cost)}</Text>
                          </View>
                          <TouchableOpacity onPress={() => removeUnit(r)} accessibilityLabel="Delete this item" hitSlop={8} style={sk.icon}>
                            <TrashIcon color={C.warn} size={20} />
                          </TouchableOpacity>
                        </View>
                        <View style={[sk.chip, { marginLeft: 52 }, sold && { backgroundColor: '#FDECEA' }]}>
                          <Text style={{ color: sold ? C.warn : G.green, fontWeight: '700', fontSize: 13 }}>{sold ? 'Sold' : 'In stock'}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
          );
        }} />

      {!!openGroup && (
        <ImportGroup items={openRows.map(asRow)} allRows={items.map(asRow)}
          onPatch={saveFromItem} onRemove={removeOne} onClose={() => setOpenKey(null)} title="Stock item" />
      )}
      <Scanner visible={!!scan} want={scan} onClose={() => setScan(null)} hint={HINTS[scan]} accept={accept} onScan={onScanned} />
      <OcrScanner visible={ocr} onClose={() => setOcr(false)} onResult={onOcr} />
    </View>
  );
}

const sk = StyleSheet.create({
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
  subHead: { backgroundColor: G.head, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8 },
  unit: { borderWidth: 1, borderColor: G.line, borderRadius: 10, padding: 10, marginBottom: 8 },
  unitNo: { width: 42, alignItems: 'center', backgroundColor: G.greenBg, borderRadius: 8, paddingVertical: 4, marginRight: 10 },
  chip: { alignSelf: 'flex-start', backgroundColor: G.greenBg, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2, marginTop: 6 },
  status: { alignSelf: 'flex-start', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4, marginTop: 10 },
  strip: { flexDirection: 'row', backgroundColor: '#F2F5F3', borderRadius: 8, marginTop: 10, paddingVertical: 8 },
  cell: { paddingHorizontal: 7 },
  cellLine: { borderLeftWidth: 1, borderColor: G.line },
  cellLabel: { color: G.mute, fontSize: 11 },
  cellValue: { color: G.ink, fontSize: 13, fontWeight: '800', marginTop: 2 },
  delete: { flex: 1, borderWidth: 1, borderColor: C.warn, backgroundColor: '#FDECEA', borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 9 },
});
