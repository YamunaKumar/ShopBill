import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { RAM_OPTIONS, STORAGE_OPTIONS, SUBCATS, catLabel, isUnit, validEan } from './catalog';
import { luhnValid } from './invoiceParse';
import { money } from './invoice';
import Scanner from './Scanner';
import { Btn, Card, Chip, Field, H, s, C } from './ui';

// One group of the supplier invoice (same description + EAN on the PDF), opened from the item list.
// Every item of the group can be edited here, with the fields of its category. Fixed: the serial number, and
// IMEI 1 when it was read from the PDF. IMEI 2 can be typed or scanned.
// Saving one item: if a common field changed (brand, model name, amount, selling price, MRP, colour), the
// user is asked whether to copy it to the other items of the group.
// Props: items = rows of the group (each with a uid), allRows (to refuse an IMEI used twice),
// onSave(uid, row, fields to copy to the others), onPatch({ uid: { field: value } }), onRemove(uid), onClose.
// Phones: after the FIRST phone is saved, the Override Information popup asks which other phones get its
// Phone Information and / or Amount Information. Those phones show the details read-only; the pencil in a section
// header makes that section editable for one phone, and saving it asks again which phones get the change.
const PHONE_INFO = ['name', 'brand', 'color', 'storage', 'ram'];
const AMOUNT_INFO = ['mrp', 'sdisc', 'sdiscPct', 'price'];
const r2 = v => Math.round(v * 100) / 100;
// selling price = MRP - discount; without an MRP, purchased price - discount. The discount is in rupees, or a
// percentage of that price when the % switch is on (sdiscPct).
const baseOf = d => Number(d.mrp) || Number(d.rate) || 0;
const discOf = d => (d.sdiscPct ? (baseOf(d) * (Number(d.sdisc) || 0)) / 100 : Number(d.sdisc) || 0);
const sellOf = d => r2(Math.max(0, baseOf(d) - discOf(d)));
const COMMON = [['name', 'Model name'], ['brand', 'Brand'], ['color', 'Colour'], ['rate', 'Amount incl. GST'], ['price', 'Selling price'], ['mrp', 'MRP']];
const str = v => (v === null || v === undefined ? '' : String(v));

export default function ImportGroup({ items, allRows, onSave, onPatch, onRemove, onClose }) {
  const [drafts, setDrafts] = useState({}); // uid -> the item being edited (text values)
  const [dirty, setDirty] = useState({}); // uid -> true when changed and not saved
  const [ask, setAsk] = useState(null); // { uid, draft, changed: [[k, label]], picked: { k: true } }
  const [scanFor, setScanFor] = useState(null); // { uid, k: 'imei' | 'imei2' }
  // phones: which items are open. At first only the first phone not saved yet.
  const [open, setOpen] = useState(() => {
    const f = items && (items.find(r => !r.saved) || items[0]);
    return f ? { [f.uid]: true } : {};
  });
  const onToggle = useCallback(uid => setOpen(o => ({ ...o, [uid]: !o[uid] })), []);
  // Override Information popup: { source: saved row, sections: ['phone', 'amount'], targets: [{ uid, serial, phone, amount }] }
  const [override, setOverride] = useState(null);

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // copies of the items to edit. An item keeps its copy while it has unsaved changes, and when its row did not
  // change (so only the card being typed in is drawn again: fast with many items)
  useEffect(() => {
    if (!items) return;
    setDrafts(d => {
      const n = {};
      for (const r of items) {
        const old = d[r.uid];
        n[r.uid] = old && (dirtyRef.current[r.uid] || old.src === r) ? old
          : { ...r, src: r, qty: str(r.qty), rate: str(r.rate), price: str(r.price), mrp: str(r.mrp), sdisc: str(r.sdisc), gst_rate: str(r.gst_rate), disc: str(r.disc) };
      }
      return n;
    });
  }, [items]);

  const setField = useCallback((uid, k, v) => {
    setDrafts(d => {
      const x = { ...d[uid], [k]: v };
      if (k === 'rate' && !x.priceTyped) x.price = v; // the selling price follows the amount until it is typed
      if (k === 'price') x.priceTyped = true;
      return { ...d, [uid]: x };
    });
    setDirty(x => (x[uid] ? x : { ...x, [uid]: true }));
  }, []);
  // Save / Remove / Scan read the latest state through a ref, so the cards get the same functions every time
  const api = useRef({});
  const onSaveItem = useCallback(uid => api.current.save(uid), []);
  const onSavePhone = useCallback((uid, edits) => api.current.savePhone(uid, edits), []);
  const onDeletePhone = useCallback(uid => api.current.deletePhone(uid), []);
  const onRemoveItem = useCallback(uid => api.current.remove(uid), []);
  const onScanItem = useCallback((uid, k) => setScanFor({ uid, k }), []);

  if (!items) return null;
  const first = items[0];

  const check = (uid, d) => {
    if (!d.name.trim()) return 'Enter the model name.';
    if (!(Number(d.rate) > 0)) return 'Enter the amount (incl. GST).';
    if (!(parseInt(d.qty, 10) >= 1)) return 'The quantity must be 1 or more.';
    if (Number(d.disc) < 0 || Number(d.disc) >= Number(d.rate) * parseInt(d.qty, 10)) return 'The discount must be less than the item amount.';
    if (!/^\d{4,8}$/.test((d.hsn || '').trim())) return 'The HSN should be 4 to 8 digits.';
    if (d.ean && !validEan(d.ean)) return 'An EAN has 8 to 13 digits (usually 13).';
    for (const [k, label] of [['imei', 'IMEI 1'], ['imei2', 'IMEI 2']]) {
      const v = (d[k] || '').trim();
      if (!v) continue;
      if (!luhnValid(v)) return `${label} ${v} is not a valid IMEI (15 digits, check digit).`;
      if (allRows.some(r => r.uid !== uid && (r.imei === v || r.imei2 === v))) return `${label} ${v} is already on another item of this invoice.`;
    }
    if (d.imei && d.imei === d.imei2) return 'IMEI 1 and IMEI 2 are the same.';
    return '';
  };

  const save = uid => {
    const d = drafts[uid];
    const bad = check(uid, d);
    if (bad) return Alert.alert('Check this item', bad);
    const { src, ...rest } = d;
    const clean = { ...rest, name: d.name.trim(), brand: (d.brand || '').trim(), color: (d.color || '').trim(), hsn: d.hsn.trim(),
      imei: (d.imei || '').trim(), imei2: (d.imei2 || '').trim(), qty: isUnit(d.category) ? 1 : parseInt(d.qty, 10) };
    const orig = items.find(r => r.uid === uid);
    const changed = COMMON.filter(([k]) => str(clean[k]).trim() !== str(orig[k]).trim());
    if (changed.length && items.length > 1) {
      return setAsk({ uid, draft: clean, changed, picked: Object.fromEntries(changed.map(([k]) => [k, true])) });
    }
    finish(uid, clean, []);
  };
  const finish = (uid, row, fields) => {
    setAsk(null);
    setDirty(x => ({ ...x, [uid]: false }));
    onSave(uid, row, fields);
  };
  const remove = uid => Alert.alert('Remove this item?', 'It will not be added to stock or to this purchase.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => { setDirty(x => ({ ...x, [uid]: false })); onRemove(uid); } },
  ]);
  // A phone: IMEIs checked; selling price = MRP (or purchased price) - discount.
  // A phone being entered for the first time saves all its fields. A saved phone (or one showing the first phone's
  // details) saves only its IMEIs, unless the pencil in its header opened all its fields (edits.all).
  // Saved and "IMEI entry complete" (both IMEIs) are two states: a phone can be saved with its IMEIs still missing.
  // The first phone's first save offers its details to the others (Override Information, all ticked); saving after
  // the pencil offers only what changed, nothing ticked, so no other phone changes by accident.
  // The saved phone closes and the next phone not saved yet opens.
  const savePhone = (uid, edits = {}) => {
    const d = drafts[uid];
    const r = items.find(x => x.uid === uid);
    const isFirst = items[0].uid === uid;
    const locked = !!r.saved || (!isFirst && !!items[0].saved);
    const allOn = !locked || !!edits.all;
    const imei = (d.imei || '').trim(), imei2 = (d.imei2 || '').trim();
    for (const [v, label] of [[imei, 'IMEI 1'], [imei2, 'IMEI 2']]) {
      if (!v) continue;
      if (!luhnValid(v)) return Alert.alert('Check the IMEI', `${label} ${v} is not a valid IMEI (15 digits, check digit).`);
      if (allRows.some(x => x.uid !== uid && (x.imei === v || x.imei2 === v))) return Alert.alert('Check the IMEI', `${label} ${v} is already on another phone of this invoice.`);
    }
    if (imei && imei === imei2) return Alert.alert('Check the IMEI', 'IMEI 1 and IMEI 2 are the same.');
    if (allOn && !(d.name || '').trim()) return Alert.alert('Enter the model name');
    if (allOn) {
      const base = Number(d.mrp) || Number(d.rate) || 0, sdisc = Number(d.sdisc) || 0;
      if (d.sdiscPct ? sdisc > 100 : sdisc > base) {
        return Alert.alert('Check the discount', d.sdiscPct ? 'The discount must be between 0 and 100 %.' : `The discount must be between 0 and Rs. ${base}.`);
      }
    }
    const row = { ...r, imei, imei2, qty: 1, saved: true };
    if (allOn) {
      Object.assign(row, { name: d.name.trim(), brand: (d.brand || '').trim(), color: (d.color || '').trim(),
        storage: (d.storage || '').trim(), ram: (d.ram || '').trim(),
        mrp: d.mrp, sdisc: d.sdisc, sdiscPct: !!d.sdiscPct, price: String(sellOf(d)), priceTyped: true });
    }
    setDirty(x => ({ ...x, [uid]: false }));
    onSave(uid, row, []);
    const next = items.find(x => x.uid !== uid && !x.saved);
    setOpen(o => ({ ...o, [uid]: false, ...(next ? { [next.uid]: true } : {}) }));
    // details to offer to the other phones
    const firstTime = isFirst && !r.saved;
    const changed = k => str(row[k]) !== str(r[k]);
    const sections = firstTime ? ['phone', 'amount'] : edits.all
      ? [PHONE_INFO.some(changed) && 'phone', AMOUNT_INFO.some(changed) && 'amount'].filter(Boolean) : [];
    const others = items.filter(x => x.uid !== uid);
    const offer = sections.length && others.length ? { source: row, sections,
      targets: others.map(x => ({ uid: x.uid, serial: x.serial, phone: firstTime && sections.includes('phone'), amount: firstTime && sections.includes('amount') })) } : null;
    // the message first; the Override Information popup (if any) after OK, so it does not cover the message
    Alert.alert(imei && imei2 ? 'Saved successfully.' : 'Saved successfully, but IMEI details are still missing.', undefined,
      [{ text: 'OK', onPress: () => offer && setOverride(offer) }], { cancelable: false });
  };
  // OK in the popup: only the ticked details, only for the ticked phones
  const applyOverride = () => {
    const { source, targets } = override;
    const patches = {};
    for (const tg of targets) {
      const pt = {};
      if (tg.phone) for (const k of PHONE_INFO) pt[k] = source[k];
      if (tg.amount) { for (const k of AMOUNT_INFO) pt[k] = source[k]; pt.priceTyped = true; }
      if (Object.keys(pt).length) patches[tg.uid] = pt;
    }
    setOverride(null);
    if (Object.keys(patches).length) onPatch(patches);
  };
  const deletePhone = uid => Alert.alert('Delete phone', 'Are you sure you want to delete this phone item?', [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: () => { setDirty(x => ({ ...x, [uid]: false })); onRemove(uid); } },
  ]);
  api.current = { save, remove, savePhone, deletePhone };
  const close = () => {
    if (!Object.values(dirty).some(Boolean)) return onClose();
    Alert.alert('Unsaved changes', 'Some items were changed but not saved. Leave without saving them?', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => { setDirty({}); onClose(); } },
    ]);
  };

  const units = items.reduce((n, r) => n + (parseInt(r.qty, 10) || 0), 0);
  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: C.bg, borderBottomWidth: 1, borderColor: C.line }}>
          <TouchableOpacity onPress={close} style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
            <Text style={{ color: C.main, fontSize: 16, fontWeight: '600' }}>{'‹ Back'}</Text>
          </TouchableOpacity>
          <Text style={{ flex: 1, color: C.ink, fontSize: 17, fontWeight: '700' }} numberOfLines={1}>Invoice items</Text>
        </View>
        <ScrollView style={{ padding: 14 }} keyboardShouldPersistTaps="handled">
          <Card style={{ backgroundColor: C.mainSoft }}>
            <Text style={{ fontWeight: '700', color: C.ink }}>{first.name}</Text>
            <Text style={s.mute}>{catLabel(first.category, first.subcategory)} · {first.ean ? `EAN ${first.ean}` : 'No EAN'} · {units} unit(s) in {items.length} item(s)</Text>
            <Text style={[s.mute, { marginTop: 4 }]}>
              {first.category === 'phone'
                ? `Saved ${items.filter(r => r.saved).length} of ${items.length} · IMEI pending ${items.filter(r => !(r.imei && r.imei2)).length}. Save the first phone, then choose which phones get its details. The pencil changes a saved phone.`
                : 'Change any item and tap its Save. The serial number cannot be changed.'}
            </Text>
          </Card>
          {items.map((r, n) => drafts[r.uid] && (r.category === 'phone' ? (
            <PhoneCard key={r.uid} r={r} d={drafts[r.uid]} open={!!open[r.uid]} isDirty={!!dirty[r.uid]}
              locked={!!r.saved || (n > 0 && !!items[0].saved)} onToggle={onToggle} onSet={setField} onSave={onSavePhone} onScan={onScanItem}
              onDelete={onDeletePhone} />
          ) : (
            <ItemCard key={r.uid} r={r} d={drafts[r.uid]} n={n} total={items.length} isDirty={!!dirty[r.uid]}
              onSet={setField} onSave={onSaveItem} onRemove={onRemoveItem} onScan={onScanItem} />
          )))}
          <Btn title="Back to the item list" kind="ghost" onPress={close} style={{ marginBottom: 40 }} />
        </ScrollView>
      </View>

      <OverridePopup override={override} onChange={setOverride} onOk={applyOverride} onCancel={() => setOverride(null)} />

      {/* saved one item with a changed common field: copy it to the other items of the group? */}
      <Modal transparent visible={!!ask} animationType="fade" onRequestClose={() => setAsk(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 20 }}>
          {!!ask && (
            <View style={{ backgroundColor: '#fff', borderRadius: 10, padding: 16 }}>
              <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>Update the other {items.length - 1} item(s) too?</Text>
              <Text style={[s.mute, { marginVertical: 8 }]}>Tick the details to copy to the other items of this group:</Text>
              {ask.changed.map(([k, label]) => (
                <TouchableOpacity key={k} onPress={() => setAsk(a => ({ ...a, picked: { ...a.picked, [k]: !a.picked[k] } }))}
                  style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
                  <View style={{ width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: C.main, marginRight: 10,
                    backgroundColor: ask.picked[k] ? C.main : '#fff', alignItems: 'center', justifyContent: 'center' }}>
                    {ask.picked[k] && <Text style={{ color: '#fff', fontWeight: '700' }}>{'✓'}</Text>}
                  </View>
                  <Text style={{ color: C.ink, flex: 1 }}>{label}: <Text style={{ fontWeight: '700' }}>{str(ask.draft[k]) || '(empty)'}</Text></Text>
                </TouchableOpacity>
              ))}
              <Btn title={`Apply to all ${items.length} items`} onPress={() => finish(ask.uid, ask.draft, ask.changed.map(([k]) => k).filter(k => ask.picked[k]))}
                style={{ marginTop: 12, marginBottom: 8 }} />
              <Btn title="This item only" kind="ghost" onPress={() => finish(ask.uid, ask.draft, [])} />
            </View>
          )}
        </View>
      </Modal>

      <Scanner visible={!!scanFor} onClose={() => setScanFor(null)} hint="Point at the IMEI barcode (15 digits)"
        accept={v => /^\d{15}$/.test(v)}
        onScan={v => { const f = scanFor; setScanFor(null); if (f) setField(f.uid, f.k, v); }} />
    </Modal>
  );
}

// One item of the group. Drawn again only when its own values change.
const ItemCard = memo(function ItemCard({ r, d, n, total, isDirty, onSet, onSave, onRemove, onScan }) {
  const set = k => v => onSet(r.uid, k, v);
  const num = (k, digitsOnly) => v => onSet(r.uid, k, digitsOnly ? v.replace(/\D/g, '') : v.replace(/[^\d.]/g, ''));
  const phone = d.category === 'phone';
  return (
    <View key={r.uid}>
      <H>Item {n + 1} of {total}{isDirty ? '  (not saved)' : ''}</H>
      <Card style={isDirty ? { borderColor: C.main, borderWidth: 2 } : null}>
        <Text style={s.label}>Serial number (from the invoice)</Text>
        <Text style={[s.input, { color: C.mute, backgroundColor: '#ECEFEE', marginBottom: 10 }]}>{r.serial || 'None'}</Text>
        <Field label="Model name" value={d.name} onChangeText={set('name')} />
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={d.brand || ''} onChangeText={set('brand')} />
          <Field style={{ flex: 1 }} label="Colour" value={d.color || ''} onChangeText={set('color')} />
        </View>
        {phone && (
          <View>
            <Field label="Memory (storage)" value={d.storage || ''} onChangeText={set('storage')} style={{ marginBottom: 6 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {STORAGE_OPTIONS.map(x => <Chip key={x} title={x} on={d.storage === x} onPress={() => set('storage')(d.storage === x ? '' : x)} />)}
            </ScrollView>
            <Field label="RAM" value={d.ram || ''} onChangeText={set('ram')} style={{ marginBottom: 6 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {RAM_OPTIONS.map(x => <Chip key={x} title={x} on={d.ram === x} onPress={() => set('ram')(d.ram === x ? '' : x)} />)}
            </ScrollView>
            {r.imei ? (
              <View>
                <Text style={s.label}>IMEI 1 (from the invoice)</Text>
                <Text style={[s.input, { color: C.mute, backgroundColor: '#ECEFEE', marginBottom: 10 }]}>{r.imei}</Text>
              </View>
            ) : (
              <View style={s.row}>
                <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 1 (not on the invoice)" value={d.imei || ''}
                  onChangeText={num('imei', true)} keyboardType="number-pad" maxLength={15} />
                <Btn title="Scan" kind="ghost" onPress={() => onScan(r.uid, 'imei')} style={{ marginTop: 8 }} />
              </View>
            )}
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 2 (dual SIM)" value={d.imei2 || ''}
                onChangeText={num('imei2', true)} keyboardType="number-pad" maxLength={15} />
              <Btn title="Scan" kind="ghost" onPress={() => onScan(r.uid, 'imei2')} style={{ marginTop: 8 }} />
            </View>
          </View>
        )}
        {d.category === 'accessory' && (
          <View>
            <Text style={s.label}>Accessory type</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {SUBCATS.map(x => <Chip key={x} title={x} on={d.subcategory === x} onPress={() => set('subcategory')(x)} />)}
            </ScrollView>
          </View>
        )}
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="EAN" value={d.ean || ''} onChangeText={v => set('ean')(v.replace(/\D/g, '').slice(0, 13))} keyboardType="number-pad" />
          <Field style={{ flex: 1 }} label="Article No." value={d.article_no || ''} onChangeText={set('article_no')} />
        </View>
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="HSN" value={d.hsn || ''} onChangeText={v => set('hsn')(v.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" />
          <Field style={{ flex: 1, marginRight: 8 }} label="GST %" value={d.gst_rate} onChangeText={num('gst_rate')} keyboardType="decimal-pad" />
          {isUnit(d.category) || r.serial
            ? <Field style={{ flex: 1 }} label="Qty" value={d.qty} editable={false} />
            : <Field style={{ flex: 1 }} label="Qty" value={d.qty} onChangeText={num('qty', true)} keyboardType="number-pad" />}
        </View>
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="Amount incl. GST" value={d.rate} onChangeText={num('rate')} keyboardType="decimal-pad" />
          <Field style={{ flex: 1, marginRight: 8 }} label="Selling price" value={d.price} onChangeText={num('price')} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="MRP" value={d.mrp} onChangeText={num('mrp')} keyboardType="decimal-pad" />
        </View>
        <Field label="Discount on this item (Rs, optional)" value={d.disc} onChangeText={num('disc')} keyboardType="decimal-pad" />
        <View style={s.row}>
          <Btn title="Save" onPress={() => onSave(r.uid)} style={{ flex: 2, marginRight: 8 }} />
          <Btn title="Remove" kind="ghost" onPress={() => onRemove(r.uid)} style={{ flex: 1 }} />
        </View>
      </Card>
    </View>
  );
});

// A section that opens and closes with its header (Price, Phone Information): arrow on the left of the title.
function Section({ title, children }) {
  const [on, setOn] = useState(true);
  return (
    <View style={{ borderTopWidth: 1, borderColor: C.line, marginTop: 6 }}>
      <TouchableOpacity onPress={() => setOn(x => !x)} style={st.secHead}>
        <View style={st.arrowBox}><Text style={st.arrow}>{on ? '\u25BE' : '\u25B8'}</Text></View>
        <Text style={st.secTitle}>{title}</Text>
      </TouchableOpacity>
      {on && children}
    </View>
  );
}
const ReadRow = ({ k, v }) => (
  <View style={{ flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderColor: '#ECEFEE' }}>
    <Text style={[s.mute, { width: 170 }]}>{k}</Text>
    <Text style={{ flex: 1, color: C.ink }}>{v === null || v === undefined || v === '' ? '-' : String(v)}</Text>
  </View>
);
// a small icon button (pencil, trash) drawn with a font character
const IconBtn = ({ glyph, on, color, label, onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityLabel={label} hitSlop={10} style={[st.icon, on && { backgroundColor: C.mainSoft }]}>
    <Text style={{ fontSize: 20, color: color || C.main }}>{glyph}</Text>
  </TouchableOpacity>
);
// Outline dustbin (handle, lid, body with three lines), drawn with plain views so it can be any colour
const TrashIcon = ({ color, size = 22 }) => {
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

// One phone: header "Serial No. ...", then the pencil (only once the phone is saved) and the trash. The item opens and
// closes. A phone entered for the first time: all its fields editable. A saved phone, or one showing the first phone's
// details (locked): only IMEI 1 and IMEI 2, until the pencil makes all of this phone's fields editable.
const PhoneCard = memo(function PhoneCard({ r, d, open, locked, isDirty, onToggle, onSet, onSave, onScan, onDelete }) {
  const [editAll, setEditAll] = useState(false);
  // saved or overridden (the row changed): back to read-only
  useEffect(() => { setEditAll(false); }, [r]);
  const set = k => v => onSet(r.uid, k, v);
  const digits = k => v => onSet(r.uid, k, v.replace(/\D/g, ''));
  const money2 = k => v => onSet(r.uid, k, v.replace(/[^\d.]/g, ''));
  const phoneFields = (
    <View>
      <Field label="Model name" value={d.name || ''} onChangeText={set('name')} />
      <View style={s.row}>
        <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={d.brand || ''} onChangeText={set('brand')} />
        <Field style={{ flex: 1 }} label="Colour" value={d.color || ''} onChangeText={set('color')} />
      </View>
      <Field label="Memory" value={d.storage || ''} onChangeText={set('storage')} style={{ marginBottom: 6 }} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
        {STORAGE_OPTIONS.map(x => <Chip key={x} title={x} on={d.storage === x} onPress={() => set('storage')(d.storage === x ? '' : x)} />)}
      </ScrollView>
      <Field label="RAM" value={d.ram || ''} onChangeText={set('ram')} style={{ marginBottom: 6 }} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
        {RAM_OPTIONS.map(x => <Chip key={x} title={x} on={d.ram === x} onPress={() => set('ram')(d.ram === x ? '' : x)} />)}
      </ScrollView>
    </View>
  );
  const editable = !locked || editAll;
  const pending = !(r.imei && r.imei2);
  return (
    <Card style={isDirty ? { borderColor: C.main, borderWidth: 2 } : null}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TouchableOpacity onPress={() => onToggle(r.uid)} style={[st.secHead, { flex: 1 }]}>
          <View style={st.arrowBox}><Text style={st.arrow}>{open ? '\u25BE' : '\u25B8'}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={st.secTitle}>Serial No. {r.serial || 'none'}</Text>
            {isDirty ? <Text style={{ color: C.warn, fontSize: 12 }}>not saved</Text>
              : r.saved ? <Text style={{ color: pending ? '#B26A00' : C.main, fontSize: 12 }}>{pending ? 'Saved · IMEI pending' : '\u2713 Saved · IMEI complete'}</Text> : null}
          </View>
        </TouchableOpacity>
        {!!r.saved && (
          <IconBtn glyph={'\u270E'} on={editAll} label="Edit this phone" onPress={() => { setEditAll(x => !x); if (!open) onToggle(r.uid); }} />
        )}
        <TouchableOpacity onPress={() => onDelete(r.uid)} accessibilityLabel="Delete this phone" hitSlop={10} style={st.icon}>
          <TrashIcon color={C.warn} />
        </TouchableOpacity>
      </View>
      {open && (
        <View style={{ marginTop: 10 }}>
          <View style={s.row}>
            <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 1" value={d.imei || ''} onChangeText={digits('imei')} keyboardType="number-pad" maxLength={15} />
            <Btn title="Scan" kind="ghost" onPress={() => onScan(r.uid, 'imei')} style={{ marginTop: 8 }} />
          </View>
          <View style={s.row}>
            <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 2" value={d.imei2 || ''} onChangeText={digits('imei2')} keyboardType="number-pad" maxLength={15} />
            <Btn title="Scan" kind="ghost" onPress={() => onScan(r.uid, 'imei2')} style={{ marginTop: 8 }} />
          </View>
          {editable && phoneFields}
          <Section title="Price">
            <ReadRow k="Quantity" v={d.qty || 1} />
            <ReadRow k="Purchased price (with GST)" v={`Rs. ${money(d.rate)}`} />
            {!editable ? (
              <View>
                <ReadRow k="MRP" v={d.mrp ? `Rs. ${money(d.mrp)}` : ''} />
                <ReadRow k="Discount" v={d.sdiscPct ? `${Number(d.sdisc) || 0} % (Rs. ${money(discOf(d))})` : `Rs. ${money(d.sdisc)}`} />
              </View>
            ) : (
              // MRP and Discount side by side: both headers have the same height (the % switch fits in it), so the
              // two boxes line up
              <View style={[s.row, { marginTop: 8, marginBottom: 10 }]}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <View style={st.head}><Text style={st.headText}>MRP</Text></View>
                  <TextInput style={s.input} value={d.mrp || ''} onChangeText={money2('mrp')} keyboardType="decimal-pad" />
                </View>
                <View style={{ flex: 1 }}>
                  {/* % switch: on = the discount is a percentage of the MRP (or purchased price), off = rupees */}
                  <View style={st.head}>
                    <Text style={[st.headText, { flex: 1 }]}>{d.sdiscPct ? 'Discount (%)' : 'Discount (Rs)'}</Text>
                    <Text style={st.headText}>%</Text>
                    <Switch value={!!d.sdiscPct} onValueChange={v => onSet(r.uid, 'sdiscPct', v)}
                      trackColor={{ true: C.main }} style={st.switch} />
                  </View>
                  <TextInput style={s.input} value={d.sdisc || ''} onChangeText={money2('sdisc')} keyboardType="decimal-pad" />
                </View>
              </View>
            )}
            <ReadRow k="Selling price" v={`Rs. ${money(sellOf(d))}`} />
            <Text style={[s.mute, { marginTop: 4 }]}>
              Selling price = {Number(d.mrp) ? 'MRP' : 'purchased price'} - {d.sdiscPct ? `${Number(d.sdisc) || 0} % (Rs. ${money(discOf(d))})` : 'discount'}.
            </Text>
          </Section>
          <Section title="Phone Information">
            {!editable && (
              <View>
                <ReadRow k="Model name" v={d.name} />
                <ReadRow k="Brand" v={d.brand} />
                <ReadRow k="Colour" v={d.color} />
                <ReadRow k="Memory" v={d.storage} />
                <ReadRow k="RAM" v={d.ram} />
              </View>
            )}
            <ReadRow k="EAN Number" v={d.ean} />
            <ReadRow k="Article Number" v={d.article_no} />
            <ReadRow k="GST / HSN Code" v={`${d.gst_rate || 0}% / ${d.hsn || '-'}`} />
          </Section>
          <Btn title="Save" onPress={() => onSave(r.uid, { all: editAll })} style={{ marginTop: 12 }} />
        </View>
      )}
    </Card>
  );
});

// A tick box: on, off or partly ticked (some of the details below it)
const Tick = ({ state }) => (
  <View style={[st.tick, state !== 'off' && { backgroundColor: C.main }]}>
    {state === 'on' && <Text style={st.tickMark}>{'\u2713'}</Text>}
    {state === 'part' && <Text style={st.tickMark}>{'\u2013'}</Text>}
  </View>
);

// Override Information: for each other phone (by serial number), tick which saved details it gets.
function OverridePopup({ override, onChange, onOk, onCancel }) {
  if (!override) return null;
  const { sections, targets } = override;
  const keys = sections.map(x => (x === 'phone' ? ['phone', 'Phone Information'] : ['amount', 'Amount Information']));
  const setT = (uid, patch) => onChange({ ...override, targets: targets.map(x => (x.uid === uid ? { ...x, ...patch } : x)) });
  const stateOf = tg => {
    const n = keys.filter(([k]) => tg[k]).length;
    return n === keys.length ? 'on' : n ? 'part' : 'off';
  };
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 18 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 10, maxHeight: '88%' }}>
          <View style={{ padding: 16, paddingBottom: 6 }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>Override Information</Text>
            <Text style={[s.mute, { marginTop: 4 }]}>
              Copy the details of Serial No. {override.source.serial || '-'} to the phones ticked below.
            </Text>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16 }}>
            {targets.map(tg => {
              const st8 = stateOf(tg);
              return (
                <View key={tg.uid} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: C.line }}>
                  <TouchableOpacity onPress={() => setT(tg.uid, Object.fromEntries(keys.map(([k]) => [k, st8 !== 'on'])))}
                    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
                    <Tick state={st8} />
                    <Text style={{ fontWeight: '700', color: C.ink }}>Serial No. {tg.serial || '-'}</Text>
                  </TouchableOpacity>
                  {keys.map(([k, label]) => (
                    <TouchableOpacity key={k} onPress={() => setT(tg.uid, { [k]: !tg[k] })}
                      style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4, paddingLeft: 32 }}>
                      <Tick state={tg[k] ? 'on' : 'off'} />
                      <Text style={{ color: C.ink }}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              );
            })}
          </ScrollView>
          <View style={[s.row, { padding: 16 }]}>
            <Btn title="OK" onPress={onOk} style={{ flex: 1, marginRight: 8 }} />
            <Btn title="Cancel" kind="ghost" onPress={onCancel} style={{ flex: 1 }} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  // a header row of fixed height above a box, with room for a small switch
  head: { height: 30, flexDirection: 'row', alignItems: 'center', marginBottom: 3 },
  headText: { fontSize: 12, color: C.mute },
  switch: { height: 30, marginLeft: 2, transform: [{ scale: 0.8 }] },
  icon: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  // collapsible headers: about 5 of padding, the arrow in a fixed box with a clear gap before the title, both centred
  secHead: { flexDirection: 'row', alignItems: 'center', padding: 5, minHeight: 44 },
  arrowBox: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  arrow: { color: C.main, fontSize: 16, lineHeight: 20 },
  secTitle: { fontWeight: '700', color: C.ink, fontSize: 15, lineHeight: 20 },
  tick: { width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: C.main, marginRight: 10, alignItems: 'center', justifyContent: 'center' },
  tickMark: { color: '#fff', fontWeight: '700', lineHeight: 18 },
});
