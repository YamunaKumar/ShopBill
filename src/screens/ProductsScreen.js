import React, { useCallback, useState } from 'react';
import { FlatList, Text, TextInput, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, findManufacturer } from '../db';
import { catLabel } from '../catalog';
import { Btn, Card, Field, H, s, C } from '../ui';

// The Product table: one row per EAN. HSN and GST % here are what new stock of that product uses.
export default function ProductsScreen() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [e, setE] = useState(null); // product being edited

  const load = useCallback(async () => {
    const d = await db();
    setRows(await d.getAllAsync(
      `SELECT p.*, (SELECT COUNT(*) FROM inventory i WHERE i.product_id=p.id AND i.status='in_stock') AS units
       FROM products p ORDER BY p.id DESC`));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const save = async () => {
    if (!e.model.trim()) return Alert.alert('Enter the model name');
    if (!e.hsn.trim()) return Alert.alert('Enter the HSN');
    const d = await db();
    // a product is one HSN + one barcode: refuse a second product with the same pair
    if (e.ean) {
      const same = await d.getFirstAsync('SELECT model FROM products WHERE hsn=? AND ean=? AND id<>?', [e.hsn.trim(), e.ean, e.id]);
      if (same) return Alert.alert('Product already exists', `"${same.model}" already has HSN ${e.hsn.trim()} and EAN ${e.ean}.`);
    }
    const m = (await findManufacturer(e.brand)) || e.manufacturer || null;
    await d.runAsync('UPDATE products SET model=?,brand=?,manufacturer=?,hsn=?,gst_rate=?,ram=?,storage=?,color=? WHERE id=?',
      [e.model.trim(), e.brand, m, e.hsn.trim(), Number(e.gst_rate) || 0, e.ram, e.storage, e.color, e.id]);
    // stock not yet sold follows the product's HSN and GST %
    await d.runAsync("UPDATE inventory SET hsn=?, gst_rate=? WHERE product_id=? AND status='in_stock'", [e.hsn.trim(), Number(e.gst_rate) || 0, e.id]);
    setE(null); load();
  };

  const ql = q.trim().toLowerCase();
  const list = rows.filter(r => !ql || [r.ean, r.model, r.brand, r.manufacturer, r.hsn, r.subcategory].some(v => (v || '').toLowerCase().includes(ql)));
  const set = k => v => setE(x => ({ ...x, [k]: v }));
  return (
    <View style={s.screen}>
      <FlatList data={list} keyExtractor={r => String(r.id)} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            {e && (
              <View>
                <H>Edit product</H>
                <Card style={{ borderColor: C.main, borderWidth: 2 }}>
                  <Text style={[s.mute, { marginBottom: 8 }]}>EAN {e.ean}. Changing HSN or GST % also updates the unsold stock of this product.</Text>
                  <Field label="Model" value={e.model} onChangeText={set('model')} />
                  <Field label="Brand" value={e.brand || ''} onChangeText={set('brand')} />
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="HSN" value={e.hsn} onChangeText={set('hsn')} />
                    <Field style={{ flex: 1 }} label="GST %" value={String(e.gst_rate)} onChangeText={set('gst_rate')} keyboardType="decimal-pad" />
                  </View>
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="RAM" value={e.ram || ''} onChangeText={set('ram')} />
                    <Field style={{ flex: 1, marginRight: 8 }} label="Storage" value={e.storage || ''} onChangeText={set('storage')} />
                    <Field style={{ flex: 1 }} label="Colour" value={e.color || ''} onChangeText={set('color')} />
                  </View>
                  <View style={s.row}>
                    <Btn title="Save" onPress={save} style={{ flex: 2, marginRight: 8 }} />
                    <Btn title="Cancel" kind="ghost" onPress={() => setE(null)} style={{ flex: 1 }} />
                  </View>
                </Card>
              </View>
            )}
            <Text style={s.label}>Search EAN, model, brand, manufacturer or HSN</Text>
            <TextInput style={[s.input, { marginBottom: 8 }]} value={q} onChangeText={setQ} />
            <Text style={[s.mute, { marginBottom: 8 }]}>{list.length} product(s). Products are added automatically when you save stock or a supplier invoice with an EAN.</Text>
          </View>}
        ListEmptyComponent={<Text style={s.mute}>No products yet.</Text>}
        renderItem={({ item: r }) => (
          <Card>
            <Text style={{ fontWeight: '600', color: C.ink }}>{r.model}</Text>
            <Text style={s.mute}>EAN {r.ean || '-'}{r.article_no ? ` · Article No. ${r.article_no}` : ''} · {catLabel(r.category, r.subcategory)}</Text>
            <Text style={s.mute}>Brand {r.brand || '-'} · Manufacturer {r.manufacturer || '-'}</Text>
            <Text style={s.mute}>HSN {r.hsn} · GST {r.gst_rate}% · {[r.storage, r.ram && `RAM ${r.ram}`, r.color].filter(Boolean).join(' · ')}</Text>
            <Text style={s.mute}>{r.units} unit(s) in stock</Text>
            <Btn title="Edit" kind="ghost" onPress={() => setE({ ...r })} style={{ marginTop: 8, paddingVertical: 7 }} />
          </Card>)} />
    </View>
  );
}
