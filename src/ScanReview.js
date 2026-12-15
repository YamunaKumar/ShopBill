import React, { useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { TrashIcon } from './ImportGroup';
import { db } from './db';
import { Btn, cleanAmount, s, C, titleCase } from './ui';

// "Scanned product details": the review list after a box-label scan. Shared by the phone (src/OcrScanner.js) and
// the browser (src/OcrScanner.web.js) so both look and work the same (Yamuna, 2026-12-13).
// IMEI 1, IMEI 2, Brand, Model, Colour, RAM, Memory, Price, S.No in one list, each with ✎ edit and a red trash
// (Yes/No). A flagged IMEI must be ticked ✓ or changed before "Use this". "Use this" fills the form; the form's own
// Save stores it.

// all values in one list, in this order (Yamuna, 2026-12-12: no "More"); S.No last
export const ALL = [['imei', 'IMEI 1'], ['imei2', 'IMEI 2'], ['brand', 'Brand'], ['model', 'Model'], ['color', 'Colour'], ['ram', 'RAM'],
  ['storage', 'Memory'], ['mrp', 'Price'], ['serial', 'S.No']];

// the lists the values are matched against (brands, Products, stock names, serials in stock)
export async function loadCatalogue() {
  const d = await db();
  const [brands, products, names, serials] = await Promise.all([
    d.getAllAsync('SELECT brand FROM brands').catch(() => []),
    d.getAllAsync('SELECT model, brand, ean FROM products').catch(() => []),
    d.getAllAsync('SELECT DISTINCT name, brand FROM inventory').catch(() => []),
    d.getAllAsync("SELECT serial FROM inventory WHERE status='in_stock' AND qty > 0 AND COALESCE(serial, '') <> ''").catch(() => []),
  ]);
  return { brands: brands.map(x => x.brand).filter(Boolean), products, names, serials: new Set(serials.map(x => String(x.serial).toUpperCase())) };
}

// res: { f: fields from mergeLabel, raw, err }; setRes changes it; main: the [key, label] rows shown
export default function ScanReview({ res, setRes, main, limited, anyOne, noEdit, names, onRetake, onUse }) {
  const [editKey, setEditKey] = useState(null);
  const f = (res && res.f) || {};
  const setField = (k, patch) => setRes(x => ({ ...x, f: { ...x.f, [k]: { ...(x.f[k] || {}), ...patch } } }));
  const setVal = k => v => setField(k, { value: k === 'mrp' ? cleanAmount(v) : v, check: '', src: 'edited' }); // typed by hand = checked
  const remove = (k, label) => Alert.alert(`Remove ${label}?`, `"${(f[k] && f[k].value) || ''}" will not be filled in.`, [
    { text: 'No', style: 'cancel' }, { text: 'Yes', style: 'destructive', onPress: () => { setField(k, { value: '', check: '', src: '', note: '' }); setEditKey(null); } }]);
  const shownKeys = main.map(([k]) => k);
  const vals = Object.fromEntries(shownKeys.map(k => [k, String((f[k] && f[k].value) || '').trim()]));
  const haveAny = shownKeys.some(k => vals[k]);
  const haveNeeded = limited && !anyOne ? shownKeys.every(k => vals[k]) : haveAny;
  // never use an uncertain IMEI: a flagged IMEI 1 / IMEI 2 must be ticked or changed first
  const imeiUnsure = ['imei', 'imei2'].some(k => shownKeys.includes(k) && f[k] && f[k].value && f[k].check);

  const row = ([k, label]) => {
    const x = f[k] || {}, v = x.value || '';
    const shown = k === 'mrp' && v && editKey !== k ? `₹ ${Math.trunc(Number(v)).toLocaleString('en-IN')}` : v; // whole rupees
    return (
      <View key={k} style={st.row}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 38 }}>
          <Text style={st.label}>{titleCase(label)}</Text>
          {editKey === k ? (
            <TextInput value={v} autoFocus onChangeText={setVal(k)} onSubmitEditing={() => setEditKey(null)} onBlur={() => setEditKey(null)}
              keyboardType={k === 'imei' || k === 'imei2' || k === 'mrp' ? 'numeric' : 'default'} style={[s.input, { flex: 1, paddingVertical: 4, marginVertical: 3 }]} />
          ) : (
            <Text style={[st.value, !v && st.empty]} selectable>{v ? shown : 'Not found'}</Text>
          )}
          {!noEdit && (
            <TouchableOpacity onPress={() => setEditKey(editKey === k ? null : k)} hitSlop={8} accessibilityLabel={`Edit ${label}`} style={{ paddingHorizontal: 8 }}>
              <Text style={{ fontSize: 20, color: '#0E5A3C' }}>{'✎'}</Text>
            </TouchableOpacity>
          )}
          {!!v && (
            <TouchableOpacity hitSlop={8} accessibilityLabel={`Delete ${label}`} style={{ paddingHorizontal: 6 }} onPress={() => remove(k, label)}>
              <TrashIcon color={C.warn} size={20} />
            </TouchableOpacity>
          )}
        </View>
        {/* no source text under the values (Yamuna, 2026-12-12); only a warning when barcode and text disagree,
            or the serial is already in stock */}
        {!!v && (!!x.check || x.note === 'Already in stock') && (
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginLeft: 100, marginBottom: 4 }}>
            {!!x.check && (
              <>
                <Text style={st.warnT}>⚠ Check: {x.check}</Text>
                <TouchableOpacity onPress={() => setField(k, { check: '' })} accessibilityLabel={`${label} is right`} style={st.okBtn}>
                  <Text style={st.okBtnT}>✓ It is right</Text>
                </TouchableOpacity>
              </>
            )}
            {x.note === 'Already in stock' && <Text style={st.warnT}>Already in stock</Text>}
          </View>
        )}
      </View>
    );
  };

  return (
    <View>
      {res.err ? <Text style={{ color: C.warn, marginBottom: 10 }}>{res.err}</Text> : (
        <>
          <View style={st.box}>
            {main.map(row)}
          </View>
          {!haveAny && (
            <Text style={{ color: C.warn, marginBottom: 10 }}>
              {limited ? `No ${names} was found.` : 'Nothing was found.'} Take it again closer (the label filling the red frame), flat, in good light and not blurred, or choose a sharper photo.
            </Text>
          )}
          {imeiUnsure && <Text style={{ color: C.warn, marginBottom: 8 }}>The barcode and the printed IMEI are not the same. Tick ✓ if it is right, or change it with ✎.</Text>}
        </>
      )}
      <View style={s.row}>
        <Btn title="Take again" kind="ghost" onPress={onRetake} style={{ flex: 1, marginRight: 8 }} />
        <Btn title="Use this" disabled={!haveNeeded || imeiUnsure || !!res.err}
          onPress={() => onUse(Object.fromEntries(shownKeys.map(k => [k, vals[k]])), res.raw)} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

const st = {
  box: { backgroundColor: '#E6F4EA', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 10 },
  row: { borderBottomWidth: 1, borderColor: '#CFE8D6' },
  label: { color: '#1B7A3E', fontSize: 15, fontWeight: '700', width: 100 },
  value: { color: '#14213D', fontSize: 15, flex: 1, fontWeight: '600' },
  empty: { color: C.mute, fontWeight: '400', fontStyle: 'italic' },
  warnT: { color: C.warn, fontSize: 12, fontWeight: '700', marginRight: 8 },
  okBtn: { borderWidth: 1, borderColor: C.btn, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  okBtnT: { color: C.btn, fontWeight: '700', fontSize: 12 },
};
