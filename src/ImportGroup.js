import React, { useEffect, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { DEFAULT_SUB, INCH_OPTIONS, OTHER, RAM_OPTIONS, STORAGE_OPTIONS, catLabel, guessInch } from './catalog';
import { luhnValid } from './invoiceParse';
import { money } from './invoice';
import Scanner from './Scanner';
import SubcatChips from './SubcatChips';
import { Btn, Card, Chip, Field, cleanAmount, s, C } from './ui';

// One product of the supplier invoice (same description + EAN on the PDF), opened from the item list and shown as ONE
// item card:
//  - header: the model name, then the pencil (edit the product details) and the trash
//    (delete the product from the invoice);
//  - Information (Phone / TV / Accessory / ...): the details common to every unit, once, as a two-column grid;
//  - Price Information: quantity (fixed), purchased price per unit (fixed), selling price per unit (editable, the same
//    for every unit of the product) and the total gross price (quantity x selling price) in a green box;
//  - IMEI Numbers (phones) / Serial Numbers (TVs ...): a numbered list. Tap a phone to type or scan a missing IMEI 1,
//    IMEI 2 (optional) and its serial number. IMEI 1 read from the PDF, or saved, is fixed.
// Phones: "saved" and "IMEI complete" (IMEI 1 entered) are two separate states.
// Props: items = rows of the product (each with a uid), allRows (to refuse an IMEI or serial used twice),
// onPatch({ uid: { field: value } }), onRemove(uid), onClose.
const infoTitle = c => (c === 'phone' ? 'Phone Information' : c === 'tv' ? 'TV Information' : c === 'accessory' ? 'Accessory Information' : c === OTHER ? 'New Item Information'
  : `${c || 'Item'} Information`);
const str = v => (v === null || v === undefined ? '' : String(v));
const num = v => Number(v) || 0;
const rupees = v => `₹ ${money(num(v))}`;
const infoOf = r => ({ name: str(r.name), brand: str(r.brand), manufacturer: str(r.manufacturer), color: str(r.color), storage: str(r.storage),
  inch: str(r.inch) || (r.category === 'tv' ? guessInch(r.name) : ''),
  ram: str(r.ram), subcategory: r.subcategory || (r.category === 'accessory' ? DEFAULT_SUB : '') });
const unitOf = r => ({ imei: str(r.imei), imei2: str(r.imei2), serial: str(r.serial) });
const imeiFixed = r => !!r.imei && (r.imeiLocked || r.saved); // read from the PDF, or saved

// canDelete: false on a saved invoice (its stock is deleted with the whole invoice)
// readOnly: view only (a sold item on a customer invoice): no pencil, trash, typing or Save
// lockQty: the quantity cannot be changed (a saved supplier invoice)
export default function ImportGroup({ items, allRows, onPatch, onRemove, onClose, canDelete = true, title = 'Invoice item', readOnly = false, lockQty = false }) {
  const first = items && items[0];
  const anySaved = !!items && items.some(r => r.saved);
  const [info, setInfo] = useState(() => (first ? infoOf(first) : {}));
  const [units, setUnits] = useState(() => Object.fromEntries((items || []).map(r => [r.uid, unitOf(r)])));
  const [sell, setSell] = useState(() => (first ? str(Number(first.price) || Number(first.rate) || '') : ''));
  const [editInfo, setEditInfo] = useState(!anySaved && !readOnly); // first entry: editable; after saving, the pencil opens it
  const [openUnit, setOpenUnit] = useState(null); // the phone whose IMEI 2 / serial number boxes are open
  const [dirty, setDirty] = useState(false);
  const [qtyIn, setQtyIn] = useState(() => String((first && parseInt(first.qty, 10)) || 1)); // typed quantity (other categories)
  const [scanFor, setScanFor] = useState(null); // { uid, k: 'imei' | 'imei2' }

  // keep one draft per unit (a unit may have been removed)
  useEffect(() => {
    if (!items) return;
    setUnits(u => Object.fromEntries(items.map(r => [r.uid, u[r.uid] || unitOf(r)])));
  }, [items]);

  if (!first) return null;
  const cat = first.category, phone = cat === 'phone', acc = cat === 'accessory', tv = cat === 'tv';
  // a new item from a supplier invoice whose category is not known yet (Smart Watch ...): it becomes an accessory
  // when its accessory type is chosen
  const newCat = cat === OTHER, accLike = acc || newCat;
  // the quantity can be typed for accessories and the shop's own categories: one stock line without a serial number
  const canQty = !readOnly && !lockQty && !phone && !tv && items.length === 1 && !first.serial;
  const qty = canQty ? parseInt(qtyIn, 10) || 0 : items.reduce((t, r) => t + (parseInt(r.qty, 10) || 0), 0);
  const total = qty * num(sell);

  const setI = k => v => { setInfo(x => ({ ...x, [k]: v })); setDirty(true); };
  const setU = (uid, k) => v => {
    const val = k === 'serial' ? v.toUpperCase() : v.replace(/\D/g, '').slice(0, 15);
    setUnits(x => ({ ...x, [uid]: { ...x[uid], [k]: val } }));
    setDirty(true);
  };

  // Save: the product details and the selling price go to every unit; each unit keeps its own IMEIs and serial number
  const save = () => {
    if (editInfo && !info.name.trim()) return Alert.alert('Enter the model name');
    if (!(num(sell) > 0)) return Alert.alert('Enter the selling price', 'The selling price per unit is required.');
    if (accLike && !info.subcategory) return Alert.alert('Choose the accessory type', 'Pick the type, or tap + to add a new one (e.g. Smart Watch).');
    if (canQty && !(qty >= 1)) return Alert.alert('Check the quantity', 'The quantity must be 1 or more.');
    const seen = new Set();
    const others = allRows.filter(x => !items.includes(x));
    if (phone) {
      for (const r of items) {
        const u = units[r.uid];
        for (const [k, name] of [['imei', 'IMEI 1'], ['imei2', 'IMEI 2']]) {
          const v = u[k].trim();
          if (!v) continue;
          if (!luhnValid(v)) return Alert.alert('Check the IMEI', `${name} ${v} is not a valid IMEI (15 digits, check digit).`);
          if (seen.has(v) || others.some(x => x.imei === v || x.imei2 === v)) return Alert.alert('Check the IMEI', `${name} ${v} is on another phone of this invoice.`);
          seen.add(v);
        }
        const sn = u.serial.trim();
        if (sn && (seen.has(`sn:${sn}`) || others.some(x => x.serial === sn))) return Alert.alert('Check the serial number', `Serial No. ${sn} is on another item of this invoice.`);
        if (sn) seen.add(`sn:${sn}`);
      }
    }
    const patches = {};
    for (const r of items) {
      const u = units[r.uid];
      const pt = { saved: true, price: String(num(sell)), priceTyped: true };
      if (phone) Object.assign(pt, { imei: u.imei.trim(), imei2: u.imei2.trim(), serial: u.serial.trim() });
      if (canQty) pt.qty = qty;
      if (accLike) Object.assign(pt, { category: 'accessory', subcategory: info.subcategory });
      if (editInfo) {
        Object.assign(pt, { name: info.name.trim(), brand: info.brand.trim(), manufacturer: info.manufacturer.trim(),
          color: tv ? r.color : info.color.trim(), inch: tv ? info.inch.trim() : r.inch,
          storage: phone ? info.storage.trim() : r.storage, ram: phone ? info.ram.trim() : r.ram });
      }
      patches[r.uid] = pt;
    }
    onPatch(patches);
    setDirty(false);
    setEditInfo(false);
    setOpenUnit(null);
    const missing = phone ? items.filter(r => !units[r.uid].imei.trim()).length : 0;
    Alert.alert(missing ? `Saved successfully, but IMEI details are still missing for ${missing} phone(s).` : 'Saved successfully.');
  };

  const removeAll = () => Alert.alert('Delete item', `Are you sure you want to delete "${first.name}" (${items.length} unit(s)) from this invoice?`, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: () => { items.forEach(r => onRemove(r.uid)); onClose(); } },
  ]);
  const close = () => {
    if (!dirty) return onClose();
    Alert.alert('Unsaved changes', 'Some details were changed but not saved. Leave without saving them?', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: onClose },
    ]);
  };
  const pendingImei = phone ? items.filter(r => !r.imei).length : 0;
  const saved = items.filter(r => r.saved).length;
  // the two-column grid of the product details
  // TVs: Inch instead of Colour
  const cells = [['Brand', info.brand], tv ? ['Inch', info.inch ? `${info.inch} Inch` : ''] : ['Colour', info.color]];
  if (phone) cells.push(['Memory', info.storage], ['RAM', info.ram]);
  // other items: the model (from the invoice description) first and the HSN (from the invoice, fixed) last
  if (!phone && !tv) cells.unshift(['Model', info.name]);
  if (accLike) cells.push(['Accessory type', info.subcategory]);
  if (!phone && !tv) cells.push(['HSN', str(first.hsn)]);
  const unitWord = phone ? 'IMEI Numbers' : 'Serial Numbers';

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: C.bg, borderBottomWidth: 1, borderColor: C.line }}>
          <TouchableOpacity onPress={close} style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
            <Text style={{ color: C.main, fontSize: 16, fontWeight: '600' }}>{'‹ Back'}</Text>
          </TouchableOpacity>
          <Text style={{ flex: 1, color: C.ink, fontSize: 17, fontWeight: '700' }} numberOfLines={1}>{title}</Text>
        </View>
        <ScrollView style={{ padding: 14 }} keyboardShouldPersistTaps="handled">
          <Card style={st.card}>
            {/* header: model name; box-label camera, pencil and trash at the right */}
            <View style={st.header}>
              <View style={{ flex: 1 }}>
                <Text style={st.title}>{info.name || first.name}</Text>
                <Text style={[s.mute, { fontSize: 12 }]}>
                  {catLabel(accLike && info.subcategory ? 'accessory' : cat, info.subcategory)}{readOnly ? '' : ` · Saved ${saved} of ${items.length}${phone ? ` · IMEI pending ${pendingImei}` : ''}`}
                </Text>
              </View>
              {!readOnly && <TouchableOpacity onPress={() => setEditInfo(x => !x)} accessibilityLabel="Edit the product details" hitSlop={8}
                style={[st.icon, editInfo && { backgroundColor: SHADE }]}>
                <Text style={{ fontSize: 22, color: '#0E5A3C' }}>{'✎'}</Text>
              </TouchableOpacity>}
              {canDelete && !readOnly && (
                <TouchableOpacity onPress={removeAll} accessibilityLabel="Delete this item" hitSlop={8} style={st.icon}>
                  <TrashIcon color={C.warn} />
                </TouchableOpacity>
              )}
            </View>

            {/* product details, once for all units */}
            <Section title={infoTitle(cat)} startOpen>
              {editInfo ? (
                <View style={{ padding: 10 }}>
                  <Field label="Model name" value={info.name} onChangeText={setI('name')} />
                  <View style={s.row}>
                    <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={info.brand} onChangeText={setI('brand')} />
                    {tv
                      ? <Field style={{ flex: 1 }} label="Inch" value={info.inch} onChangeText={v => setI('inch')(v.replace(/[^\d.]/g, ''))} keyboardType="number-pad" />
                      : <Field style={{ flex: 1 }} label="Colour" value={info.color} onChangeText={setI('color')} />}
                  </View>
                  {tv && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
                      {INCH_OPTIONS.map(x => <Chip key={x} title={`${x} Inch`} on={info.inch === x} onPress={() => setI('inch')(x)} />)}
                    </ScrollView>
                  )}
                  {accLike && (
                    <View>
                      <Text style={s.label}>Accessory type {!info.subcategory && <Text style={{ color: C.warn }}>* choose one</Text>}</Text>
                      <SubcatChips value={info.subcategory} onSelect={setI('subcategory')} />
                    </View>
                  )}
                  {!phone && !tv && (
                    <View>
                      <Text style={s.label}>HSN (from the invoice)</Text>
                      <Text style={[s.input, st.box, st.fixed, { marginBottom: 6 }]}>{str(first.hsn) || '-'}</Text>
                    </View>
                  )}
                  {phone && (
                    <View>
                      <Field label="Memory" value={info.storage} onChangeText={setI('storage')} style={{ marginBottom: 6 }} />
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
                        {STORAGE_OPTIONS.map(x => <Chip key={x} title={x} on={info.storage === x} onPress={() => setI('storage')(info.storage === x ? '' : x)} />)}
                      </ScrollView>
                      <Field label="RAM" value={info.ram} onChangeText={setI('ram')} style={{ marginBottom: 6 }} />
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                        {RAM_OPTIONS.map(x => <Chip key={x} title={x} on={info.ram === x} onPress={() => setI('ram')(info.ram === x ? '' : x)} />)}
                      </ScrollView>
                    </View>
                  )}
                </View>
              ) : (
                <View style={st.grid}>
                  {cells.map(([k, v], i) => (
                    <View key={k} style={[st.cell, i % 2 === 0 && st.cellLeft, i >= cells.length - (cells.length % 2 || 2) && { borderBottomWidth: 0 }]}>
                      <Text style={st.cellLabel}>{k}</Text>
                      <Text style={st.cellValue}>{v || '-'}</Text>
                    </View>
                  ))}
                </View>
              )}
            </Section>

            {/* price: quantity and purchased price fixed, selling price per unit editable, total in green */}
            <Section title="Price Information" startOpen>
              <View style={{ padding: 10 }}>
                <View style={s.row}>
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <Text style={st.label}>{phone ? 'Quantity (Total IMEIs)' : 'Quantity'} {!readOnly && <Text style={{ color: C.warn }}>*</Text>}</Text>
                    {canQty
                      ? <TextInput style={[s.input, st.box]} value={qtyIn} keyboardType="number-pad" maxLength={5}
                          onChangeText={v => { setQtyIn(v.replace(/\D/g, '')); setDirty(true); }} />
                      : <Text style={[s.input, st.box]}>{qty}</Text>}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.label}>Purchased Price (per unit)</Text>
                    <Text style={[s.input, st.box, st.fixed]}>{rupees(first.rate)}</Text>
                  </View>
                </View>
                <View style={[s.row, { marginTop: 12, alignItems: 'flex-end' }]}>
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <Text style={st.label}>Selling Price (per unit) {!readOnly && <Text style={{ color: C.warn }}>*</Text>}</Text>
                    {readOnly ? <Text style={[s.input, st.box, st.fixed]}>{rupees(sell)}</Text> : <View style={[s.input, st.box, { flexDirection: 'row', alignItems: 'center', paddingVertical: 0 }]}>
                      <Text style={{ color: C.ink, fontSize: 15, marginRight: 6 }}>{'₹'}</Text>
                      <TextInput style={{ flex: 1, fontSize: 15, color: C.ink, paddingVertical: 8 }} value={sell} keyboardType="decimal-pad"
                        onChangeText={v => { setSell(cleanAmount(v)); setDirty(true); }} />
                    </View>}
                  </View>
                  <View style={[{ flex: 1 }, st.totalBox]}>
                    <Text style={{ color: '#1B6B34', fontWeight: '600' }}>Total Gross Price</Text>
                    <Text style={{ color: '#0F5A26', fontSize: 20, fontWeight: '800' }}>{rupees(total)}</Text>
                  </View>
                </View>
              </View>

              {/* IMEI / serial numbers, numbered. A phone opens to type or scan what is missing. */}
              {(phone || items.some(r => r.serial)) && (
                <View style={{ paddingHorizontal: 10, paddingBottom: 10 }}>
                  <Section title={`${unitWord} (${items.length})`} startOpen small>
                    <View style={st.list}>
                      {items.map((r, i) => {
                        const u = units[r.uid] || unitOf(r);
                        const open = openUnit === r.uid;
                        const main = phone ? (u.imei || 'IMEI 1 not entered') : (r.serial || '-');
                        return (
                          <View key={r.uid} style={[st.listRow, i === items.length - 1 && { borderBottomWidth: 0 }]}>
                            <TouchableOpacity disabled={!phone || readOnly} onPress={() => setOpenUnit(open ? null : r.uid)} style={{ flexDirection: 'row', alignItems: 'center' }}>
                              <Text style={st.listNo}>{i + 1}</Text>
                              <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 15, color: phone && !u.imei ? '#B26A00' : C.ink }}>{main}</Text>
                                {phone && (!!u.imei2 || !!u.serial) && (
                                  <Text style={[s.mute, { fontSize: 12 }]}>{[u.imei2 && `IMEI 2 ${u.imei2}`, u.serial && `S/N ${u.serial}`].filter(Boolean).join(' · ')}</Text>
                                )}
                              </View>
                              {phone && !readOnly && <Text style={{ color: C.main }}>{open ? '▾' : '▸'}</Text>}
                            </TouchableOpacity>
                            {phone && open && (
                              <View style={{ marginTop: 8 }}>
                                {!imeiFixed(r) && (
                                  <ImeiInput label="IMEI 1" value={u.imei} onChange={setU(r.uid, 'imei')} onScan={() => setScanFor({ uid: r.uid, k: 'imei' })} />
                                )}
                                <ImeiInput label="IMEI 2 (optional)" value={u.imei2} onChange={setU(r.uid, 'imei2')} onScan={() => setScanFor({ uid: r.uid, k: 'imei2' })} />
                                <Field label="Serial number" value={u.serial} onChangeText={setU(r.uid, 'serial')} autoCapitalize="characters" />
                              </View>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  </Section>
                </View>
              )}
            </Section>

            {!readOnly && <Btn title="Save" onPress={save} style={{ margin: 10 }} />}
          </Card>
          <Btn title={readOnly ? 'Back' : 'Back to the item list'} kind="ghost" onPress={close} style={{ marginBottom: 40, marginTop: readOnly ? 4 : 0 }} />
        </ScrollView>
      </View>

      <Scanner visible={!!scanFor} onClose={() => setScanFor(null)} hint="Point at the IMEI barcode (15 digits)"
        accept={v => /^\d{15}$/.test(v)}
        onScan={v => { const f = scanFor; setScanFor(null); if (f) setU(f.uid, f.k)(v); }} />
    </Modal>
  );
}

// A section that opens and closes with its shaded header; the arrow on the left of the title.
function Section({ title, startOpen, small, children }) {
  const [on, setOn] = useState(!!startOpen);
  return (
    <View style={[st.section, small && { marginHorizontal: 0, marginTop: 0 }]}>
      <TouchableOpacity onPress={() => setOn(x => !x)} style={[st.secHead, small && st.secHeadSmall]}>
        <View style={st.arrowBox}><Chevron up={on} /></View>
        <Text style={[st.secTitle, small && { fontSize: 15 }]}>{title}</Text>
      </TouchableOpacity>
      {on && children}
    </View>
  );
}
// a chevron drawn with two borders of a turned square: pointing up when open, down when closed
const Chevron = ({ up, color = NAVY }) => (
  <View style={{ width: 10, height: 10, borderColor: color, borderTopWidth: 2.5, borderLeftWidth: 2.5,
    transform: [{ translateY: up ? 2 : -2 }, { rotate: up ? '45deg' : '225deg' }] }} />
);
const ImeiInput = ({ label, value, onChange, onScan }) => (
  <View style={s.row}>
    <Field style={{ flex: 1, marginRight: 8 }} label={label} value={value} onChangeText={onChange} keyboardType="number-pad" maxLength={15} />
    <Btn title="Scan" kind="ghost" onPress={onScan} style={{ marginTop: 8 }} />
  </View>
);
// Outline dustbin (handle, lid, body with three lines), drawn with plain views so it can be any colour
export const TrashIcon = ({ color, size = 22 }) => {
  const w = Math.max(1.5, size / 12);
  return (
    <View style={{ width: size, height: size, alignItems: 'center' }}>
      <View style={{ width: size * 0.36, height: size * 0.16, borderWidth: w, borderBottomWidth: 0, borderColor: color,
        borderTopLeftRadius: size * 0.08, borderTopRightRadius: size * 0.08 }} />
      <View style={{ width: size * 0.86, height: size * 0.16, borderWidth: w, borderColor: color, borderRadius: size * 0.06 }} />
      <View style={{ width: size * 0.66, height: size * 0.6, borderWidth: w, borderTopWidth: 0, borderColor: color,
        borderBottomLeftRadius: size * 0.1, borderBottomRightRadius: size * 0.1, flexDirection: 'row',
        justifyContent: 'space-evenly', paddingVertical: size * 0.1 }}>
        {[0, 1, 2].map(i => <View key={i} style={{ width: w, borderRadius: w, backgroundColor: color }} />)}
      </View>
    </View>
  );
};

const LINE = '#DCE3EA', SHADE = '#E2F1EB', NAVY = '#14213D';
const st = StyleSheet.create({
  card: { padding: 0, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, borderBottomWidth: 1, borderColor: LINE },
  title: { fontSize: 20, fontWeight: '800', color: NAVY },
  icon: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
  section: { borderWidth: 1, borderColor: LINE, borderRadius: 10, marginHorizontal: 10, marginTop: 12, overflow: 'hidden', backgroundColor: '#fff' },
  secHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: SHADE, paddingHorizontal: 10, paddingVertical: 10 },
  secHeadSmall: { backgroundColor: SHADE, paddingVertical: 8 },
  arrowBox: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  secTitle: { fontWeight: '800', color: NAVY, fontSize: 17 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '50%', paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderColor: LINE },
  cellLeft: { borderRightWidth: 1 },
  cellLabel: { color: '#5F6B7A', fontSize: 13 },
  cellValue: { color: NAVY, fontSize: 16, marginTop: 2 },
  label: { fontSize: 13, color: '#3D4756', fontWeight: '600', marginBottom: 6 },
  box: { minHeight: 46, textAlignVertical: 'center', borderRadius: 8 },
  fixed: { backgroundColor: '#ECEFF3', color: '#5F6B7A' },
  totalBox: { backgroundColor: '#DDF5DF', borderColor: '#A8E0B0', borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, minHeight: 46 },
  list: { borderWidth: 1, borderColor: LINE, borderRadius: 8, margin: 6 },
  listRow: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderColor: LINE },
  listNo: { width: 34, color: '#5F6B7A', fontSize: 15 },
});
