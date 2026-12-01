import React, { useCallback, useState } from 'react';
import { ScrollView, Text, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, findManufacturer } from '../db';
import { fmtShow } from '../dt';
import { money } from '../invoice';
import { CATEGORIES, DEFAULT_SUB, SUBCATS, catLabel, validEan } from '../catalog';
import { Btn, Card, Chip, Field, H, Segmented, s, C } from '../ui';

const Row = ({ k, v }) => (
  <View style={{ flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderColor: C.line }}>
    <Text style={[s.mute, { width: 130 }]}>{k}</Text>
    <Text style={{ flex: 1, color: C.ink }}>{v === null || v === undefined || v === '' ? '-' : String(v)}</Text>
  </View>
);

// One product: all its details (read-only) and its stock items. "Edit" makes the details editable; saving
// also updates the product's stock items (name, brand, category, RAM, storage, colour; HSN and GST % of unsold stock).
export default function ProductDetailScreen({ route, navigation }) {
  const id = route.params && route.params.id;
  const [p, setP] = useState(null);
  const [items, setItems] = useState([]);
  const [e, setE] = useState(null); // the details being edited, or null when only viewing
  const [saving, setSaving] = useState(false);
  // extra details of a product of a shop-added category (e.g. Smart Watch: Strap, Display), stored as JSON
  const extraOf = x => { try { return x && x.extra ? JSON.parse(x.extra) : {}; } catch { return {}; } };

  const load = useCallback(async () => {
    if (!id) return;
    const d = await db();
    setP(await d.getFirstAsync('SELECT * FROM products WHERE id=?', [id]));
    setItems(await d.getAllAsync(
      `SELECT i.*, sh.name AS shop_name FROM inventory i LEFT JOIN shops sh ON sh.id=i.shop_id
       WHERE i.product_id=? ORDER BY i.status='sold', i.id DESC`, [id]));
  }, [id]);
  // a different product opened, or coming back to this page: show it read-only and fresh
  useFocusEffect(useCallback(() => { setE(null); load(); }, [load]));

  const set = k => v => setE(x => ({ ...x, [k]: v }));
  // a new brand suggests its manufacturer from the Brand list, unless the manufacturer was typed by hand
  const setBrand = async v => {
    setE(x => ({ ...x, brand: v }));
    const m = await findManufacturer(v.trim());
    setE(x => (x && x.brand === v && !x.mfrTyped ? { ...x, manufacturer: m || '' } : x));
  };
  const setMfr = v => setE(x => ({ ...x, manufacturer: v, mfrTyped: true }));

  const save = async () => {
    if (saving) return;
    const model = (e.model || '').trim(), hsn = (e.hsn || '').trim(), ean = (e.ean || '').trim(), art = (e.article_no || '').trim();
    if (!model) return Alert.alert('Enter the model name');
    if (!/^\d{4,8}$/.test(hsn)) return Alert.alert('Check the HSN', 'The HSN should be 4 to 8 digits.');
    if (ean && !validEan(ean)) return Alert.alert('Check the EAN', 'An EAN has 8 to 13 digits (usually 13).');
    const d = await db();
    // a product is one HSN + one barcode: refuse a second product with the same pair
    const same = ean && await d.getFirstAsync('SELECT model FROM products WHERE hsn=? AND ean=? AND id<>?', [hsn, ean, id]);
    if (same) return Alert.alert('Product already exists', `"${same.model}" already has HSN ${hsn} and EAN ${ean}.`);
    const sameArt = art && await d.getFirstAsync('SELECT model FROM products WHERE hsn=? AND article_no=? AND id<>?', [hsn, art, id]);
    if (sameArt) return Alert.alert('Product already exists', `"${sameArt.model}" already has HSN ${hsn} and Article No. ${art}.`);
    const cat = e.category || 'phone';
    const sub = cat === 'accessory' ? (e.subcategory || DEFAULT_SUB) : null;
    const phone = cat === 'phone';
    const brand = (e.brand || '').trim();
    // the manufacturer as typed; left empty, it comes from the Brand list
    const mfr = (e.manufacturer || '').trim() || (await findManufacturer(brand)) || null;
    const gst = Number(e.gst_rate) || 0;
    const ram = phone ? (e.ram || '').trim() || null : null, storage = phone ? (e.storage || '').trim() || null : null;
    const color = (e.color || '').trim() || null;
    const extraObj = Object.fromEntries(Object.entries(e.extraObj || {}).map(([k, v]) => [k, (v || '').trim()]).filter(([, v]) => v));
    const extra = Object.keys(extraObj).length ? JSON.stringify(extraObj) : null;
    setSaving(true);
    try {
      await d.withTransactionAsync(async () => {
        await d.runAsync(
          'UPDATE products SET model=?,brand=?,manufacturer=?,category=?,subcategory=?,hsn=?,gst_rate=?,ean=?,article_no=?,ram=?,storage=?,color=?,extra=? WHERE id=?',
          [model, brand || null, mfr, cat, sub, hsn, gst, ean || null, art || null, ram, storage, color, extra, id]);
        // the product's stock items follow: description on every item, HSN and GST % on unsold items
        // (invoices already made keep their own copy, so they do not change)
        await d.runAsync('UPDATE inventory SET name=?,brand=?,category=?,subcategory=?,ram=?,storage=?,color=? WHERE product_id=?',
          [model, brand || null, cat, sub, ram, storage, color, id]);
        await d.runAsync("UPDATE inventory SET hsn=?, gst_rate=? WHERE product_id=? AND status='in_stock'", [hsn, gst, id]);
      });
      setE(null);
      await load();
      Alert.alert('Product saved', items.length ? `The ${items.length} stock item(s) of this product were updated too.` : 'Saved.');
    } catch (err) {
      Alert.alert('Could not save', String(err.message));
    } finally { setSaving(false); }
  };

  if (!p) return <View style={s.screen}><Text style={s.mute}>Loading...</Text></View>;
  const inStock = items.filter(i => i.status === 'in_stock').reduce((n, i) => n + (i.qty || 0), 0);
  // a shop-added category (Smart Watch...) stays a choice beside Phone, TV and Accessories
  const own = p.category && !CATEGORIES.some(c => c.id === p.category) ? [{ id: p.category, label: p.category }] : [];

  return (
    <ScrollView style={s.screen} keyboardShouldPersistTaps="handled">
      {!e ? (
        // read-only view
        <View>
          <Card>
            <Text style={{ fontSize: 18, fontWeight: '700', color: C.ink }}>{p.model}</Text>
            <Text style={[s.mute, { color: C.main, marginBottom: 8 }]}>{catLabel(p.category, p.subcategory)}</Text>
            <Row k="Brand" v={p.brand} />
            <Row k="Manufacturer" v={p.manufacturer} />
            <Row k="HSN" v={p.hsn} />
            <Row k="GST %" v={p.gst_rate} />
            <Row k="EAN" v={p.ean} />
            <Row k="Article No." v={p.article_no} />
            {p.category === 'phone' && <Row k="RAM" v={p.ram} />}
            {p.category === 'phone' && <Row k="Storage" v={p.storage} />}
            <Row k="Colour" v={p.color} />
            {Object.entries(extraOf(p)).map(([k, v]) => <Row key={k} k={k} v={v} />)}
            <Row k="In stock" v={`${inStock} unit(s)`} />
            <Row k="Added on" v={p.created_on ? fmtShow(p.created_on) : ''} />
            <Btn title="Edit" onPress={() => setE({ ...p, gst_rate: String(p.gst_rate ?? ''), subcategory: p.subcategory || DEFAULT_SUB, extraObj: extraOf(p) })} style={{ marginTop: 12 }} />
          </Card>
        </View>
      ) : (
        // editable view
        <View>
          <H>Edit product</H>
          <Card style={{ borderColor: C.main, borderWidth: 2 }}>
            <Text style={[s.mute, { marginBottom: 8 }]}>Changes here also update this product's stock items listed below.</Text>
            <Field label="Model" value={e.model || ''} onChangeText={set('model')} />
            <Field label="Brand" value={e.brand || ''} onChangeText={setBrand} />
            <Field label="Manufacturer" value={e.manufacturer || ''} onChangeText={setMfr} placeholder="e.g. Motorola Mobility (Lenovo)" />
            <Text style={s.label}>Category</Text>
            <Segmented value={e.category || 'phone'} options={[...CATEGORIES, ...own]} onSelect={set('category')} />
            {e.category === 'accessory' && (
              <View>
                <Text style={s.label}>Sub category</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
                  {SUBCATS.map(x => <Chip key={x} title={x} on={e.subcategory === x} onPress={() => set('subcategory')(x)} />)}
                </ScrollView>
              </View>
            )}
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="HSN" value={e.hsn || ''} onChangeText={v => set('hsn')(v.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" />
              <Field style={{ flex: 1 }} label="GST %" value={e.gst_rate} onChangeText={set('gst_rate')} keyboardType="decimal-pad" />
            </View>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="EAN" value={e.ean || ''} onChangeText={v => set('ean')(v.replace(/\D/g, '').slice(0, 13))} keyboardType="number-pad" />
              <Field style={{ flex: 1 }} label="Article No." value={e.article_no || ''} onChangeText={set('article_no')} />
            </View>
            <View style={s.row}>
              {e.category === 'phone' && <Field style={{ flex: 1, marginRight: 8 }} label="RAM" value={e.ram || ''} onChangeText={set('ram')} />}
              {e.category === 'phone' && <Field style={{ flex: 1, marginRight: 8 }} label="Storage" value={e.storage || ''} onChangeText={set('storage')} />}
              <Field style={{ flex: 1 }} label="Colour" value={e.color || ''} onChangeText={set('color')} />
            </View>
            {Object.keys(e.extraObj || {}).map(k => (
              <Field key={k} label={k} value={e.extraObj[k] || ''} onChangeText={v => setE(x => ({ ...x, extraObj: { ...x.extraObj, [k]: v } }))} />
            ))}
            <View style={s.row}>
              <Btn title={saving ? 'Saving...' : 'Save'} onPress={save} disabled={saving} style={{ flex: 2, marginRight: 8 }} />
              <Btn title="Cancel" kind="ghost" onPress={() => setE(null)} style={{ flex: 1 }} />
            </View>
          </Card>
        </View>
      )}

      <H>Stock items of this product</H>
      {!items.length && <Text style={s.mute}>No stock items yet.</Text>}
      {items.map(i => (
        <Card key={i.id}>
          <Text style={{ fontWeight: '600', color: C.ink }}>{i.name}</Text>
          <Text style={[s.mute, { color: C.main }]}>{catLabel(i.category, i.subcategory)} · Shop: {i.shop_name || '-'}</Text>
          {!!i.imei && <Text style={s.mute}>IMEI {i.imei}{i.imei2 ? ` / ${i.imei2}` : ''}</Text>}
          {!!i.serial && <Text style={s.mute}>S/N {i.serial}</Text>}
          <Text style={s.mute}>
            {i.status === 'sold' ? 'Sold' : `${i.qty} in stock`} · Cost {money(i.cost || 0)} · Price {money(i.price || 0)} · HSN {i.hsn} · GST {i.gst_rate}%
          </Text>
          <Text style={s.mute}>Purchased {fmtShow(i.purchase_date || i.added_on)}</Text>
        </Card>
      ))}
      <Btn title="Back to Products" kind="ghost" onPress={() => navigation.navigate('Products')} style={{ marginBottom: 40 }} />
    </ScrollView>
  );
}
