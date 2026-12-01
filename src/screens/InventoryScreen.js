import React, { useCallback, useRef, useState } from 'react';
import { FlatList, ScrollView, Text, TextInput, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, findProductByEan, findManufacturer, hsnForType, upsertProduct } from '../db';
import { fmtInput, fmtShow, parseInput } from '../dt';
import { catLabel, isUnit, itemTypeOf, validEan } from '../catalog';
import Scanner from '../Scanner';
import OcrScanner from '../OcrScanner';
import ShopPicker from '../ShopPicker';
import { useShop } from '../useShop';
import { Btn, Card, Chip, DateTimeField, Dropdown, Field, H, ScanIconButton, Segmented, s, C } from '../ui';

const blank = { ean: '', name: '', brand: '', color: '', ram: '', storage: '', mrp: '', hsn: '8517', gst_rate: '18', imei: '', imei2: '', serial: '', cost: '', price: '', qty: '1' };
const RAM_OPTIONS = ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB', '32 GB', '64 GB'];
const STORAGE_OPTIONS = ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'];
const SUBCATS = ['Headset', 'Charger', 'Power bank', 'Mouse pad', 'Mouse'];
const DEFAULT_SUB = 'Headset';
const CATEGORIES = [{ id: 'phone', label: 'Phone' }, { id: 'tv', label: 'TV' }, { id: 'accessory', label: 'Accessories' }];
const looksLikeImei = v => /^\d{14,16}$/.test(v);

const HINTS = {
  imei: 'Point at the IMEI 1 barcode (15 digits)',
  imei2: 'Point at the IMEI 2 barcode (15 digits)',
  serial: 'Point at the serial number barcode',
  ean: 'Point at the EAN barcode on the box (13 digits)',
  search: 'Scan an IMEI or serial barcode to search',
};

export default function InventoryScreen() {
  const { shops, activeId, shop, pick } = useShop();
  const [items, setItems] = useState([]);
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
  const [filterShop, setFilterShop] = useState('all'); // 'all' or a shop id
  const [q, setQ] = useState('');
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

  const startEdit = i => {
    setEditId(i.id);
    setEditShopId(i.shop_id);
    setRaw('');
    setCat(i.category || 'phone');
    setSub(i.subcategory || DEFAULT_SUB);
    setPdate(fmtInput(new Date(i.purchase_date || i.added_on || Date.now())));
    setEanMsg('');
    setF({
      ean: i.ean || '', name: i.name || '', brand: i.brand || '', color: i.color || '', ram: i.ram || '', storage: i.storage || '',
      mrp: i.mrp ? String(i.mrp) : '', hsn: i.hsn || '8517', gst_rate: String(i.gst_rate ?? 18),
      imei: i.imei || '', imei2: i.imei2 || '', serial: i.serial || '',
      cost: i.cost ? String(i.cost) : '', price: String(i.price ?? ''), qty: String(i.qty ?? 1),
    });
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const remove = i => {
    const note = i.status === 'sold' ? 'This item was already sold. The invoice it is on is not changed.' : 'It will be removed from stock.';
    Alert.alert('Delete this item?', `${i.name}${i.imei ? `\nIMEI ${i.imei}` : ''}\n\n${note}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const d = await db();
          await d.runAsync('DELETE FROM inventory WHERE id=?', [i.id]);
          if (editId === i.id) clearForm();
          load();
        },
      },
    ]);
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
    if (p.mrp) { n.mrp = p.mrp; got.push('MRP'); }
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
    const extra = [f.brand.trim() || null, f.color.trim() || null, isPhone ? (f.ram.trim() || null) : null, Number(f.mrp) || null, formShop.id,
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
          'UPDATE inventory SET name=?,hsn=?,gst_rate=?,imei=?,imei2=?,serial=?,cost=?,price=?,brand=?,color=?,ram=?,mrp=?,shop_id=?,storage=?,category=?,subcategory=?,qty=?,status=?,purchase_date=?,product_id=? WHERE id=?',
          [...base, ...extra, qty, status, pIso, pid, editId]);
        clearForm(); load();
        Alert.alert('Item updated');
      } else {
        const qty = oneEach ? 1 : Math.max(1, parseInt(f.qty, 10) || 1);
        await d.runAsync(
          'INSERT INTO inventory(name,hsn,gst_rate,imei,imei2,serial,cost,price,brand,color,ram,mrp,shop_id,storage,category,subcategory,qty,added_on,purchase_date,product_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [...base, ...extra, qty, pIso, pIso, pid]);
        // keep the model details for the next unit; IMEIs, serial and prices are entered fresh
        setEanMsg('');
        setF({ ...blank, name: f.name, brand: f.brand, color: f.color, ram: f.ram, storage: f.storage, mrp: f.mrp, hsn: f.hsn, gst_rate: f.gst_rate });
        setRaw(''); setPdate(fmtInput());
        load();
      }
    } catch (e) {
      Alert.alert('Could not save item', String(e.message));
    }
  };

  const ql = q.toLowerCase();
  const list = items.filter(i =>
    (show === 'all' || i.status === show) &&
    (filterShop === 'all' || i.shop_id === filterShop) &&
    (filterCat === 'all' || (filterCat === 'phone' ? (i.category || 'phone') === 'phone' : filterCat === 'tv' ? i.category === 'tv'
      : filterCat.startsWith('c:') ? i.category === filterCat.slice(2) : i.subcategory === filterCat)) &&
    (!q || [i.name, i.ean, i.manufacturer, i.imei, i.imei2, i.serial, i.brand, i.color, i.ram, i.storage, i.subcategory, i.shop_name].some(v => (v || '').toLowerCase().includes(ql))));

  return (
    <View style={s.screen}>
      <FlatList ref={listRef} data={list} keyExtractor={i => String(i.id)} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <ShopPicker shops={shops} activeId={activeId} shop={formShop} onPick={pickFormShop}
              label={editId ? 'Shop (this item is saved under this shop)' : 'Shop (new stock is saved under this shop)'} />
            <H>{editId ? 'Edit item' : 'Add stock'}</H>
            <Card style={editId ? { borderColor: C.main, borderWidth: 2 } : null}>
              {!!editId && <Text style={{ color: C.main, marginBottom: 8 }}>Editing an existing item. Tap Clear to cancel.</Text>}
              <Segmented value={cat} options={CATEGORIES} onSelect={switchCat} />
              {isPhone ? (
                <View>
                  <Btn title="Scan box label (auto-fill)" kind="ghost" onPress={() => setOcr(true)} style={{ marginBottom: 6 }} />
                  <Text style={[s.mute, { marginBottom: 8 }]}>Fills brand, model, colour, RAM and MRP. You can edit all of them.</Text>
                  {!!raw && (
                    <Text style={[s.mute, { marginBottom: 10 }]} numberOfLines={rawOpen ? undefined : 2} onPress={() => setRawOpen(!rawOpen)}>
                      Text read from label (tap to {rawOpen ? 'hide' : 'see all'}): {raw}
                    </Text>
                  )}
                </View>
              ) : cat === 'tv' ? null : (
                <View>
                  <Text style={s.label}>Accessory type</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
                    {SUBCATS.map(x => <Chip key={x} title={x} on={sub === x} onPress={() => { setSub(x); if (!editId) applyType('accessory', x); }} />)}
                  </ScrollView>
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
                <Field style={{ flex: 1 }} label="Colour" value={f.color} onChangeText={set('color')} />
              </View>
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
                <Btn title="Clear" kind="ghost" onPress={clearForm} style={{ flex: 1 }} />
              </View>
            </Card>

            <H>All stock</H>
            <Text style={s.label}>Search name, brand, colour, RAM, shop, IMEI or serial</Text>
            <View style={[s.row, { marginBottom: 10 }]}>
              <TextInput style={[s.input, { flex: 1 }]} value={q} onChangeText={setQ} />
              <ScanIconButton onPress={() => setScan('search')} />
            </View>
            <Dropdown label="Show items of" value={filterShop} onSelect={setFilterShop}
              options={[{ id: 'all', label: 'All shops' }, ...shops.map(x => ({ id: x.id, label: x.name }))]} />
            <View style={[s.row, { marginBottom: 6 }]}>
              <Chip title="In stock" on={show === 'in_stock'} onPress={() => setShow('in_stock')} />
              <Chip title="Sold" on={show === 'sold'} onPress={() => setShow('sold')} />
              <Chip title="All" on={show === 'all'} onPress={() => setShow('all')} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 6 }}>
              {[['all', 'All types'], ['phone', 'Phones'], ['tv', 'TVs'], ...SUBCATS.map(x => [x, x]),
                // categories the shop added from supplier invoices (Smart Watch...)
                ...[...new Set(items.map(i => i.category).filter(c => c && !['phone', 'tv', 'accessory'].includes(c)))].map(c => [`c:${c}`, c])].map(([id, label]) => (
                <Chip key={id} title={label} on={filterCat === id} onPress={() => setFilterCat(id)} />
              ))}
            </ScrollView>
            <Text style={[s.mute, { marginBottom: 8 }]}>{list.length} item(s) shown</Text>
          </View>}
        ListEmptyComponent={<Text style={s.mute}>No items match. Change the shop or filter, or add stock above.</Text>}
        renderItem={({ item: i }) => (
          <Card style={i.id === editId ? { borderColor: C.main, borderWidth: 2 } : null}>
            <Text style={{ fontWeight: '600', color: C.ink }}>{i.name}</Text>
            <Text style={[s.mute, { color: C.main }]}>Shop: {i.shop_name || '-'}</Text>
            <Text style={[s.mute, { color: C.main }]}>{catLabel(i.category, i.subcategory)}</Text>
            {!!(i.brand || i.color || i.storage || i.ram) && <Text style={s.mute}>{[i.brand, i.color, i.storage ? `Memory ${i.storage}` : '', i.ram ? `RAM ${i.ram}` : ''].filter(Boolean).join(' · ')}</Text>}
            {!!i.ean && <Text style={s.mute}>EAN {i.ean}{i.manufacturer ? ` · ${i.manufacturer}` : ''}</Text>}
            {!!i.imei && <Text style={s.mute}>IMEI 1 {i.imei}</Text>}
            {!!i.imei2 && <Text style={s.mute}>IMEI 2 {i.imei2}</Text>}
            {!!i.serial && <Text style={s.mute}>S/N {i.serial}</Text>}
            <Text style={s.mute}>
              Purchased {fmtShow(i.purchase_date || i.added_on)}{'\n'}Price {i.price}{i.mrp ? ` · MRP ${i.mrp}` : ''} · GST {i.gst_rate}% · {i.status === 'sold' ? 'Sold' : `${i.qty} in stock`}
            </Text>
            <View style={[s.row, { marginTop: 8 }]}>
              <Btn title="Edit" kind="ghost" onPress={() => startEdit(i)} style={{ flex: 1, marginRight: 8, paddingVertical: 7 }} />
              <Btn title="Delete" kind="danger" onPress={() => remove(i)} style={{ flex: 1, paddingVertical: 7 }} />
            </View>
          </Card>)} />

      <Scanner visible={!!scan} onClose={() => setScan(null)} hint={HINTS[scan]} accept={accept} onScan={onScanned} />
      <OcrScanner visible={ocr} onClose={() => setOcr(false)} onResult={onOcr} />
    </View>
  );
}
