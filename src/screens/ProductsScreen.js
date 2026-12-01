import React, { useCallback, useState } from 'react';
import { FlatList, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db } from '../db';
import { catLabel } from '../catalog';
import { Card, s, C } from '../ui';

// The Products list: one row per HSN + barcode. Tap a product to see all its details and its stock items;
// it can be edited there.
export default function ProductsScreen({ navigation }) {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    const d = await db();
    setRows(await d.getAllAsync(
      `SELECT p.*, (SELECT COALESCE(SUM(qty),0) FROM inventory i WHERE i.product_id=p.id AND i.status='in_stock') AS units
       FROM products p ORDER BY p.id DESC`));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const ql = q.trim().toLowerCase();
  const list = rows.filter(r => !ql || [r.ean, r.article_no, r.model, r.brand, r.manufacturer, r.hsn, r.subcategory].some(v => (v || '').toLowerCase().includes(ql)));
  return (
    <View style={s.screen}>
      <FlatList data={list} keyExtractor={r => String(r.id)} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <Text style={s.label}>Search EAN, Article No., model, brand, manufacturer or HSN</Text>
            <TextInput style={[s.input, { marginBottom: 8 }]} value={q} onChangeText={setQ} />
            <Text style={[s.mute, { marginBottom: 8 }]}>{list.length} product(s). Tap a product to see all its details and edit it.</Text>
          </View>}
        ListEmptyComponent={<Text style={s.mute}>No products yet.</Text>}
        renderItem={({ item: r }) => (
          <TouchableOpacity activeOpacity={0.7} onPress={() => navigation.navigate('ProductDetail', { id: r.id })}>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '600', color: C.ink }}>{r.model}</Text>
                  <Text style={[s.mute, { color: C.main }]}>{catLabel(r.category, r.subcategory)}{r.brand ? ` · ${r.brand}` : ''}</Text>
                  <Text style={s.mute}>HSN {r.hsn || '-'} · EAN {r.ean || '-'}{r.article_no ? ` · Article No. ${r.article_no}` : ''}</Text>
                  <Text style={s.mute}>{r.units} unit(s) in stock</Text>
                </View>
                <Text style={{ color: C.main, fontSize: 22, marginLeft: 8 }}>{'›'}</Text>
              </View>
            </Card>
          </TouchableOpacity>)} />
    </View>
  );
}
