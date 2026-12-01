import React, { useEffect, useState } from 'react';
import { Alert, Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Btn, Dropdown, Field, s, C } from './ui';

// The popup for an invoice item marked "Other > Product": choose its category.
// Mobile, Accessories, TV: the item gets that category and its usual fields on the invoice page.
// A category added earlier (e.g. Smart Watch) or New: brand, colour, HSN, GST % and the category's own extra
// fields are asked here; more fields can be added ("Add a field") and are remembered for the category.
// onDone({ category: 'phone' | 'accessory' | 'tv' }) or onDone({ custom: { name, brand, color, hsn, gst_rate, extra: [{ k, v }] } })
const BUILT_IN = [{ id: 'phone', label: 'Mobile' }, { id: 'accessory', label: 'Accessories' }, { id: 'tv', label: 'TV' }];
const NEW = '__new';

export default function CategoryPopup({ item, customCats, onDone, onClose }) {
  const [choice, setChoice] = useState('');
  const [f, setF] = useState({ name: '', brand: '', color: '', hsn: '', gst_rate: '18', extra: [] });

  // opened for an item: start from what it already has
  useEffect(() => {
    if (!item) return;
    const c = item.custom;
    setChoice(c ? c.name : '');
    setF({ name: c ? c.name : '', brand: (c && c.brand) || item.brand || '', color: (c && c.color) || '', hsn: (c && c.hsn) || item.hsn || '',
      gst_rate: String((c && c.gst_rate) || item.gst_rate || 18), extra: c ? c.extra : [] });
  }, [item]);

  const pick = id => {
    if (BUILT_IN.some(b => b.id === id)) return onDone({ category: id });
    setChoice(id);
    // a saved category: its extra fields, empty (values kept if this item already had them)
    const cat = customCats.find(c => c.name === id);
    setF(x => ({ ...x, name: id === NEW ? '' : id,
      extra: cat ? cat.fields.map(k => ({ k, v: (x.extra.find(e => e.k === k) || {}).v || '', saved: true })) : x.extra.filter(e => !e.saved) }));
  };
  const set = k => v => setF(x => ({ ...x, [k]: v }));
  const setExtra = (i, k) => v => setF(x => ({ ...x, extra: x.extra.map((e, j) => (j === i ? { ...e, [k]: v } : e)) }));

  const ok = () => {
    const name = f.name.trim();
    if (!name) return Alert.alert('Enter the category name', 'For example Smart Watch.');
    if (['phone', 'mobile', 'tv', 'accessory', 'accessories', 'other'].includes(name.toLowerCase())) {
      return Alert.alert('Choose that category from the list', `"${name}" is already a category. Pick it in the list instead of New.`);
    }
    if (!f.brand.trim()) return Alert.alert('Enter the brand name');
    if (!/^\d{4,8}$/.test(f.hsn.trim())) return Alert.alert('Check the HSN', 'The HSN should be 4 to 8 digits.');
    const extra = f.extra.map(e => ({ k: (e.k || '').trim(), v: (e.v || '').trim() })).filter(e => e.k);
    onDone({ custom: { name, brand: f.brand.trim(), color: f.color.trim(), hsn: f.hsn.trim(), gst_rate: Number(f.gst_rate) || 0, extra } });
  };

  const options = [...BUILT_IN, ...customCats.map(c => ({ id: c.name, label: c.name })), { id: NEW, label: 'New category...' }];
  const details = choice && !BUILT_IN.some(b => b.id === choice);
  return (
    <Modal transparent visible={!!item} animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 18 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 10, maxHeight: '90%' }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>Product category</Text>
            <Text style={[s.mute, { marginBottom: 10 }]}>{item && item.model}</Text>
            <Dropdown label="Category" value={choice} options={options} onSelect={pick} />
            {details && (
              <View>
                {choice === NEW
                  ? <Field label="New category name" value={f.name} onChangeText={set('name')} placeholder="e.g. Smart Watch" />
                  : <Text style={[s.mute, { marginBottom: 8 }]}>Category: {f.name}</Text>}
                <Field label="Brand name" value={f.brand} onChangeText={set('brand')} />
                <Field label="Colour" value={f.color} onChangeText={set('color')} />
                <View style={s.row}>
                  <Field style={{ flex: 1, marginRight: 8 }} label="HSN" value={f.hsn} onChangeText={v => set('hsn')(v.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" />
                  <Field style={{ flex: 1 }} label="GST %" value={f.gst_rate} onChangeText={set('gst_rate')} keyboardType="decimal-pad" />
                </View>
                {f.extra.map((e, i) => (
                  e.saved
                    ? <Field key={i} label={e.k} value={e.v} onChangeText={setExtra(i, 'v')} />
                    : (
                      <View key={i} style={s.row}>
                        <Field style={{ flex: 1, marginRight: 8 }} label="Field name" value={e.k} onChangeText={setExtra(i, 'k')} placeholder="e.g. Strap" />
                        <Field style={{ flex: 1, marginRight: 8 }} label="Value" value={e.v} onChangeText={setExtra(i, 'v')} />
                        <TouchableOpacity onPress={() => setF(x => ({ ...x, extra: x.extra.filter((_, j) => j !== i) }))} style={{ paddingTop: 30 }}>
                          <Text style={{ color: C.warn, fontSize: 18 }}>{'✕'}</Text>
                        </TouchableOpacity>
                      </View>)
                ))}
                <Btn title="+ Add a field" kind="ghost" onPress={() => setF(x => ({ ...x, extra: [...x.extra, { k: '', v: '' }] }))} style={{ marginBottom: 10 }} />
              </View>
            )}
            <View style={s.row}>
              {details && <Btn title="OK" onPress={ok} style={{ flex: 2, marginRight: 8 }} />}
              <Btn title="Cancel" kind="ghost" onPress={onClose} style={{ flex: 1 }} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
