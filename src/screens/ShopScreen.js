import React, { useCallback, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, Alert, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, deleteShop } from '../db';
import { currentMember } from '../sync';
import { TrashIcon } from '../ImportGroup';
import { Btn, Card, Field, H, s, C } from '../ui';
import { gstinValid } from '../invoiceParse';
import { logAct } from '../activityLog';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

export default function ShopScreen({ onChanged }) {
  const [shops, setShops] = useState([]);
  const [f, setF] = useState(null);

  const load = async () => {
    const d = await db();
    const all = await d.getAllAsync('SELECT * FROM shops ORDER BY id');
    setShops(all);
    setF(prev => (prev && all.find(x => x.id === prev.id)) || all.find(x => x.active) || all[0]);
  };
  useFocusEffect(useCallback(() => { load(); }, []));
  const set = k => v => setF({ ...f, [k]: v });

  const save = async () => {
    const g = (f.gstin || '').toUpperCase().trim();
    if (!f.name.trim()) return Alert.alert('Shop name is required');
    if (!g) return Alert.alert('GST number is required', 'Every shop must have its own GST number (GSTIN).');
    if (!GSTIN.test(g)) return Alert.alert('Check the GST number', 'It should be 15 characters, like 33ABCDE1234F1Z7.');
    // the last character of a GSTIN is a check digit: a typing mistake almost always breaks it
    if (!gstinValid(g)) return Alert.alert('Check the GST number', `${g} is not a valid GSTIN: one of the characters is wrong (the last one is a check digit). Copy it again from your GST certificate.`);
    const d = await db();
    const same = await d.getFirstAsync('SELECT name FROM shops WHERE gstin=? AND id<>?', [g, f.id]);
    if (same) return Alert.alert('GST number already used', `"${same.name}" already has this GST number. Each shop needs a different one.`);
    await d.runAsync('UPDATE shops SET name=?,address=?,phone=?,gstin=?,state_code=?,prefix=?,terms=? WHERE id=?',
      [f.name.trim(), f.address, f.phone, g, g.slice(0, 2), f.prefix, f.terms, f.id]);
    await logAct('Shop', `Edited shop ${f.name.trim()}, GSTIN ${g}`);
    await load(); onChanged?.(); Alert.alert('Shop details saved');
  };
  const activate = async id => {
    const d = await db();
    const t = await d.getFirstAsync('SELECT gstin FROM shops WHERE id=?', [id]);
    if (!t || !t.gstin) return Alert.alert('Save the GST number first', 'A shop needs a GST number before it can be used for billing.');
    await d.runAsync('UPDATE shops SET active=CASE WHEN id=? THEN 1 ELSE 0 END', [id]);
    await logAct('Shop', `Set billing shop ${(shops.find(x => x.id === id) || {}).name || `#${id}`}`);
    await load(); onChanged?.();
  };
  const add = async () => {
    const d = await db();
    const r = await d.runAsync("INSERT INTO shops(name,address,phone,gstin,state_code,prefix,terms,active) VALUES('New shop','','','','33','INV','',0)");
    await logAct('Shop', 'Added a new shop');
    await load(); setF((await d.getFirstAsync('SELECT * FROM shops WHERE id=?', [r.lastInsertRowId])));
  };

  // red trash on the shop's card: asks Yes/No; db.js refuses a shop that still has stock, bills, supplier invoices or transfers
  const askDelete = () => Alert.alert('Delete shop?', `"${f.name}" will be deleted, on every device. This cannot be undone.`, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: async () => {
      try { await deleteShop(f.id); await logAct('Shop', `Deleted shop ${f.name}, GSTIN ${f.gstin || '-'}`); setF(null); await load(); onChanged?.(); Alert.alert('Shop deleted'); }
      catch (e) { Alert.alert('Cannot delete this shop', String((e && e.message) || e)); }
    } },
  ]);
  const canDelete = currentMember()?.role !== 'staff' && shops.length > 1;

  if (!f) return null;
  return (
    <ScrollView style={s.screen} keyboardShouldPersistTaps="handled">
      <H>Shop profiles</H>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
        {shops.map(x => (
          <TouchableOpacity key={x.id} onPress={() => setF(x)}
            style={[s.chip, f.id === x.id && { borderColor: C.btn, borderWidth: 2 }, { marginBottom: 8 }]}>
            <Text style={{ color: C.ink }}>{x.name}{x.active ? '  (billing now)' : ''}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
          <Text style={{ flex: 1, fontSize: 17, fontWeight: '800', color: C.ink }} numberOfLines={1}>{f.name || 'Shop'}</Text>
          {canDelete && (
            <TouchableOpacity onPress={askDelete} hitSlop={10} accessibilityLabel="Delete shop">
              <TrashIcon color={C.warn} size={22} />
            </TouchableOpacity>
          )}
        </View>
        <Field label="Shop name" value={f.name} onChangeText={set('name')} />
        <Field label="Address" value={f.address} onChangeText={set('address')} multiline />
        <Field label="Phone / email" value={f.phone} onChangeText={set('phone')} />
        <Field label="GST number (GSTIN) - required, unique" value={f.gstin} onChangeText={set('gstin')} autoCapitalize="characters" maxLength={15} />
        <Field label="State code (first 2 digits of GSTIN)" value={f.state_code} onChangeText={set('state_code')} keyboardType="number-pad" maxLength={2} />
        <Field label="Invoice prefix" value={f.prefix} onChangeText={set('prefix')} autoCapitalize="characters" />
        <Field label="Terms printed on invoice" value={f.terms} onChangeText={set('terms')} multiline />
        <Btn title="Save shop details" onPress={save} />
        {!f.active && <Btn title="Use this shop for billing" kind="ghost" onPress={() => activate(f.id)} style={{ marginTop: 8 }} />}
      </Card>
      <Btn title="Add another shop profile" kind="ghost" onPress={add} style={{ marginBottom: 30 }} />
    </ScrollView>
  );
}
