import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, Alert, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, deleteShop } from '../db';
import { currentMember } from '../sync';
import { TrashIcon } from '../ImportGroup';
import FontIcon from '../FontIcon';
import { FBox, fm } from '../FormUI';
import { P } from '../StockItemPopup';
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
  const box = (label, k, o) => <FBox label={label} value={f[k] || ''} onChange={set(k)} o={o} />;
  // Stock page look (Yamuna, 2026-12-16): Add Another Shop on top, the shops as cards (tap = edit it), the details in
  // white cards with captions, and a fixed dark footer with the shop + Save (does not scroll)
  return (
    <View style={{ flex: 1, backgroundColor: P.canvas }}>
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 13, paddingBottom: 20, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        <TouchableOpacity onPress={add} style={sh.addNew} activeOpacity={0.85} accessibilityRole="button">
          <FontIcon name="plus" size={18} color="#fff" center />
          <Text style={sh.addNewText}>Add Another Shop</Text>
        </TouchableOpacity>

        <Text style={fm.section}>{`YOUR SHOPS (${shops.length})`}</Text>
        <View style={{ gap: 8, marginBottom: 20 }}>
          {shops.map(x => {
            const on = f.id === x.id;
            return (
              <TouchableOpacity key={x.id} onPress={() => setF(x)} activeOpacity={0.85} style={[sh.shop, on && sh.shopOn]}
                accessibilityRole="button" accessibilityState={{ selected: on }}>
                <View style={[sh.shopIcon, on && { backgroundColor: P.primary }]}>
                  <FontIcon name="shop" size={19} color={on ? '#fff' : P.dark} center />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={sh.shopName} numberOfLines={1}>{x.name || 'Shop'}</Text>
                  <Text style={[sh.shopSub, !x.gstin && { color: P.danger }]} numberOfLines={1}>{x.gstin ? `GSTIN ${x.gstin}` : 'GSTIN not set'}</Text>
                </View>
                {!!x.active && <View style={sh.pill}><View style={sh.dot} /><Text style={sh.pillText}>Billing</Text></View>}
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={[fm.section, { flex: 1 }]}>SHOP DETAILS</Text>
          {canDelete && (
            <TouchableOpacity onPress={askDelete} hitSlop={10} accessibilityLabel="Delete shop" style={{ marginBottom: 9, marginRight: 4 }}>
              <TrashIcon color={P.danger} size={20} />
            </TouchableOpacity>
          )}
        </View>
        <View style={fm.card}>
          {box('Shop Name', 'name')}
          {box('Address', 'address', { multiline: true, caps: 'sentences' })}
          {box('Phone / Email', 'phone', { caps: 'none' })}
          <View style={fm.two}>
            {box('GSTIN (Required, Unique)', 'gstin', { caps: 'characters', code: true, maxLength: 15, style: { flex: 2 } })}
            {box('State Code', 'state_code', { kb: 'number-pad', maxLength: 2, style: { flex: 1 } })}
          </View>
        </View>

        <Text style={fm.section}>INVOICE</Text>
        <View style={fm.card}>
          {box('Invoice Prefix', 'prefix', { caps: 'characters' })}
          {box('Terms Printed On Invoice', 'terms', { multiline: true, caps: 'sentences' })}
        </View>

        {f.active
          ? <View style={sh.note}><FontIcon name="check" size={16} color={P.dark} center /><Text style={sh.noteText}>This shop is used for billing.</Text></View>
          : <TouchableOpacity onPress={() => activate(f.id)} style={sh.ghost} activeOpacity={0.85} accessibilityRole="button">
              <Text style={sh.ghostText}>Use this shop for billing</Text>
            </TouchableOpacity>}
      </ScrollView>

      <View style={fm.footer}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={fm.totalLabel}>{f.active ? 'Billing Shop' : 'Shop'}</Text>
          <Text style={[fm.totalValue, { fontSize: 19 }]} numberOfLines={1}>{f.name || 'Shop'}</Text>
          <Text style={fm.totalHint} numberOfLines={1}>{f.gstin ? `GSTIN ${f.gstin}` : 'GSTIN not set'}</Text>
        </View>
        <TouchableOpacity onPress={save} style={fm.save} activeOpacity={0.85} accessibilityRole="button">
          <Text style={fm.saveText}>Save</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const sh = StyleSheet.create({
  addNew: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 12, backgroundColor: P.primary, marginBottom: 20 },
  addNewText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  shop: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: P.line, backgroundColor: P.surface },
  shopOn: { borderColor: P.primary, backgroundColor: '#F2FAF7' },
  shopIcon: { width: 40, height: 40, borderRadius: 11, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center' },
  shopName: { fontSize: 15, fontWeight: '800', color: P.ink },
  shopSub: { fontSize: 12, color: P.muted, marginTop: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: P.soft },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: P.primary, marginRight: 6 },
  pillText: { fontSize: 12, fontWeight: '700', color: P.dark },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, backgroundColor: P.soft },
  noteText: { color: P.dark, fontWeight: '700', fontSize: 13 },
  ghost: { minHeight: 48, borderRadius: 12, borderWidth: 1.5, borderColor: P.primary, alignItems: 'center', justifyContent: 'center', backgroundColor: P.surface },
  ghostText: { color: P.primary, fontSize: 15, fontWeight: '800' },
});
