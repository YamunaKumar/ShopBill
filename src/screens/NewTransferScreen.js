import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { createTransfer, db } from '../db';
import { fmtInput, fmtShow, parseInput } from '../dt';
import { catLabel, isUnitItem } from '../catalog';
import { G } from '../InvoiceUI';
import { useShop } from '../useShop';
import { Btn, Chip, DateTimeField, Dropdown, s, C, SearchBox, titleCase } from '../ui';
import { logAct } from '../activityLog';

// New stock transfer in three steps, then the result:
//  1 Shops: From shop and To shop (never the same) and the transfer date;
//  2 Products: only the From shop's stock. Phones / TVs: tick each IMEI / serial number (or use - / +);
//    accessories: - / + up to the quantity available;
//  3 Review: shops, items, quantities, total units and remarks; Create Transfer (createTransfer in db.js, one transaction);
//  4 Done: the transfer number and a summary.
const STEPS = ['Shops', 'Products', 'Review'];
const TYPES = [['all', 'All'], ['phone', 'Phones'], ['tv', 'TVs'], ['accessory', 'Accessories'], ['other', 'Others']];
const typeOf = c => (c === 'phone' || c === 'tv' || c === 'accessory' ? c : 'other');

const Stepper = ({ step }) => (
  <View style={st.stepper}>
    {STEPS.map((t, i) => (
      <React.Fragment key={t}>
        {i > 0 && <View style={[st.stepLine, step > i && { backgroundColor: C.btn }]} />}
        <View style={[st.stepDot, step >= i + 1 && { backgroundColor: C.btn, borderColor: C.btn }]}>
          <Text style={{ color: step >= i + 1 ? '#fff' : C.mute, fontWeight: '800', fontSize: 12 }}>{i + 1}</Text>
        </View>
        <Text style={[st.stepT, step === i + 1 && { color: C.ink, fontWeight: '800' }]}>{t}</Text>
      </React.Fragment>
    ))}
  </View>
);

const Check = ({ on }) => (
  <View style={[st.check, on && { backgroundColor: C.btn, borderColor: C.btn }]}>
    {on && <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13, lineHeight: 15 }}>{'✓'}</Text>}
  </View>
);

const Stepper2 = ({ value, max, onMinus, onPlus }) => (
  <View style={st.qtyBox}>
    <TouchableOpacity onPress={onMinus} disabled={value <= 0} hitSlop={6} style={st.qtyBtn}>
      <Text style={[st.qtyPm, value <= 0 && { color: '#B8C2BE' }]}>{'−'}</Text>
    </TouchableOpacity>
    <Text style={st.qtyV}>{value}</Text>
    <TouchableOpacity onPress={onPlus} disabled={value >= max} hitSlop={6} style={st.qtyBtn}>
      <Text style={[st.qtyPm, value >= max && { color: '#B8C2BE' }]}>+</Text>
    </TouchableOpacity>
  </View>
);

export default function NewTransferScreen({ navigation, route }) {
  const { shops, shop } = useShop();
  const [step, setStep] = useState(1);
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [date, setDate] = useState(fmtInput());
  const [remarks, setRemarks] = useState('');
  const [stock, setStock] = useState([]);
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [picked, setPicked] = useState({}); // phones / TVs: { inventory id: true }
  const [qtys, setQtys] = useState({});     // accessories and others: { group key: qty }
  const [openKey, setOpenKey] = useState(null); // the phone / TV model whose IMEI list is open
  const [done, setDone] = useState(null);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);

  // a fresh form each time "New stock transfer" is tapped
  const at = route.params && route.params.at;
  useEffect(() => {
    setStep(1); setTo(null); setDate(fmtInput()); setRemarks(''); setQ(''); setType('all');
    setPicked({}); setQtys({}); setOpenKey(null); setDone(null); setFrom(null);
  }, [at]);
  useEffect(() => { if (from == null && shop) setFrom(shop.id); }, [from, shop]);

  // the From shop's stock (a new From shop clears what was chosen)
  useEffect(() => {
    if (!from) return;
    let live = true;
    setPicked({}); setQtys({}); setOpenKey(null);
    db().then(d => d.getAllAsync(
      "SELECT i.*, p.ean AS ean FROM inventory i LEFT JOIN products p ON p.id=i.product_id WHERE i.shop_id=? AND i.status='in_stock' AND i.qty>0 ORDER BY i.name, i.id",
      [from])).then(r => live && setStock(r));
    return () => { live = false; };
  }, [from]);

  // one entry per model: phones / TVs list their units, the others add up their quantity
  const groups = useMemo(() => {
    const m = new Map();
    for (const r of stock) {
      // by model name (some units of a model may be linked to a product record and some not)
      const k = `${r.category || 'phone'}|${String(r.name || '').trim().toLowerCase()}|${r.subcategory || ''}|${isUnitItem(r) ? 'u' : 'q'}`;
      if (!m.has(k)) m.set(k, { key: k, name: r.name, category: r.category || 'phone', subcategory: r.subcategory, brand: r.brand, unit: isUnitItem(r), rows: [] });
      m.get(k).rows.push(r);
    }
    return [...m.values()].map(g => ({ ...g, avail: g.rows.reduce((t, r) => t + (r.qty || 0), 0) }));
  }, [stock]);
  const chosenOf = g => (g.unit ? g.rows.filter(r => picked[r.id]).length : qtys[g.key] || 0);
  const chosen = groups.filter(g => chosenOf(g) > 0);
  const units = chosen.reduce((t, g) => t + chosenOf(g), 0);

  const ql = q.trim().toLowerCase();
  const shown = groups.filter(g => (type === 'all' || typeOf(g.category) === type)
    && (!ql || g.rows.some(r => [r.name, r.brand, r.color, r.ean, r.imei, r.imei2, r.serial, r.subcategory, r.storage, r.ram].some(v => String(v || '').toLowerCase().includes(ql)))));
  const counts = Object.fromEntries(TYPES.map(([id]) => [id, groups.filter(g => id === 'all' || typeOf(g.category) === id).length]));

  const plus = g => {
    if (!g.unit) return setQtys(x => ({ ...x, [g.key]: Math.min(g.avail, (x[g.key] || 0) + 1) }));
    const next = g.rows.find(r => !picked[r.id]);
    if (next) setPicked(x => ({ ...x, [next.id]: true }));
  };
  const minus = g => {
    if (!g.unit) return setQtys(x => ({ ...x, [g.key]: Math.max(0, (x[g.key] || 0) - 1) }));
    const last = [...g.rows].reverse().find(r => picked[r.id]);
    if (last) setPicked(x => { const y = { ...x }; delete y[last.id]; return y; });
  };
  const toggleUnit = id => setPicked(x => { const y = { ...x }; if (y[id]) delete y[id]; else y[id] = true; return y; });

  const shopName = id => (shops.find(x => x.id === id) || {}).name || '-';
  const next1 = () => {
    if (!from) return Alert.alert('Choose the From shop');
    if (!to) return Alert.alert('Choose the To shop');
    if (from === to) return Alert.alert('Choose two different shops', 'The From shop and the To shop cannot be the same.');
    if (!parseInput(date)) return Alert.alert('Check the transfer date', 'Use the format YYYY-MM-DD HH:mm, for example 2026-12-07 14:30.');
    setStep(2);
  };
  const next2 = () => (chosen.length ? setStep(3) : Alert.alert('Choose items', 'Pick at least one item to transfer.'));

  const create = async () => {
    if (busy.current) return; // one tap = one transfer
    busy.current = true; setSaving(true);
    try {
      const items = [];
      for (const g of chosen) {
        if (g.unit) g.rows.filter(r => picked[r.id]).forEach(r => items.push({ id: r.id, qty: 1 }));
        else {
          let left = qtys[g.key]; // oldest stock first
          for (const r of g.rows) { if (left <= 0) break; const n = Math.min(left, r.qty); items.push({ id: r.id, qty: n }); left -= n; }
        }
      }
      const iso = parseInput(date);
      const res = await createTransfer({ fromShop: from, toShop: to, date: iso, remarks, items });
      await logAct('Stock transfer', `Created transfer ${res && res.number ? res.number : ''}, ${shopName(from)} to ${shopName(to)}, ${units} unit(s)`);
      setDone({ ...res, from: shopName(from), to: shopName(to), products: chosen.length, units, date: iso });
      setStep(4);
    } catch (e) {
      Alert.alert('Transfer not saved', `${String((e && e.message) || e)}\n\nNothing was moved.`);
    } finally {
      busy.current = false; setSaving(false);
    }
  };

  // the phone's back button: one step back, or to the history
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 2 || step === 3) setStep(step - 1); else navigation.navigate('Transfers');
      return true;
    });
    return () => sub.remove();
  }, [step, navigation]));

  if (step === 4 && done) {
    return (
      <ScrollView style={s.screen} contentContainerStyle={{ alignItems: 'stretch', paddingBottom: 30 }}>
        <View style={{ alignItems: 'center', marginTop: 20 }}>
          <View style={st.tick}><Text style={{ color: '#fff', fontSize: 44, fontWeight: '900' }}>{'✓'}</Text></View>
          <Text style={st.doneT}>Stock Transfer Created</Text>
          <Text style={s.mute}>Transfer No.</Text>
          <View style={st.noBox}><Text style={st.noT}>{done.number}</Text></View>
        </View>
        <View style={st.box}>
          {[['From shop', done.from], ['To shop', done.to], ['Total products', String(done.products)], ['Total quantity', `${done.units} unit(s)`],
            ['Transfer date', fmtShow(done.date)], ['Status', 'Completed']].map(([k, v]) => (
            <View key={k} style={[st.kv, k === 'Status' && { borderBottomWidth: 0 }]}><Text style={st.k}>{titleCase(k)}</Text><Text style={[st.v, k === 'Status' && { color: G.green }]}>{v}</Text></View>
          ))}
        </View>
        <Btn title="View Transfer Details" onPress={() => navigation.navigate('TransferDetail', { id: done.id, number: done.number })} style={{ marginBottom: 10 }} />
        <Btn title="Create Another Transfer" kind="ghost" onPress={() => navigation.navigate('NewTransfer', { at: Date.now() })} style={{ marginBottom: 10 }} />
        <Btn title="Go to Transfer History" kind="ghost" onPress={() => navigation.navigate('Transfers')} />
      </ScrollView>
    );
  }

  return (
    <View style={s.screen}>
      <Stepper step={step} />
      {step === 1 && (
        <ScrollView keyboardShouldPersistTaps="handled">
          <Dropdown label="From shop *" value={from} options={shops.map(x => ({ id: x.id, label: x.name }))} onSelect={v => { setFrom(v); if (v === to) setTo(null); }} />
          <Dropdown label="To shop *" value={to} options={shops.filter(x => x.id !== from).map(x => ({ id: x.id, label: x.name }))} onSelect={setTo} />
          {shops.length < 2 && <Text style={[st.info, { color: C.warn, backgroundColor: '#FDECEA' }]}>Add a second shop under Shop to transfer stock.</Text>}
          <DateTimeField label="Transfer date and time" value={date} onChange={setDate} />
          <Text style={st.info}>{'ⓘ'}  Only the stock that is in the From shop is shown in the next step.</Text>
          <Btn title="Next" onPress={next1} style={{ marginTop: 12 }} />
        </ScrollView>
      )}
      {step === 2 && (
        <View style={{ flex: 1 }}>
          <SearchBox style={{ marginBottom: 8 }} value={q} onChangeText={setQ} placeholder="Search product, brand, EAN or IMEI" />
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 8, flexGrow: 0 }}>
              {TYPES.filter(([id]) => id === 'all' || counts[id]).map(([id, label]) => <Chip key={id} title={`${label} (${counts[id]})`} on={type === id} onPress={() => setType(id)} />)}
            </ScrollView>
          </View>
          <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
            {!shown.length && <Text style={[s.mute, { padding: 12 }]}>{groups.length ? 'Nothing matches.' : `No stock in ${shopName(from)}.`}</Text>}
            {shown.map(g => {
              const n = chosenOf(g), open = openKey === g.key;
              const sub = [g.brand, g.category === 'accessory' ? g.subcategory : catLabel(g.category)].filter(Boolean).join(' • ');
              return (
                <View key={g.key} style={[st.card, n > 0 && { borderColor: C.btn }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }} activeOpacity={0.7}
                      onPress={() => (g.unit ? setOpenKey(open ? null : g.key) : n ? setQtys(x => ({ ...x, [g.key]: 0 })) : plus(g))}>
                      <Check on={n > 0} />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={st.name}>{g.name}</Text>
                        {!!sub && <Text style={s.mute}>{sub}</Text>}
                        <Text style={s.mute}>Available: <Text style={{ color: C.ink, fontWeight: '700' }}>{g.avail}</Text>{g.unit ? `  ${open ? '▾' : '▸'} ${g.category === 'phone' ? 'IMEIs' : 'serial numbers'}` : ''}</Text>
                      </View>
                    </TouchableOpacity>
                    <Stepper2 value={n} max={g.avail} onMinus={() => minus(g)} onPlus={() => plus(g)} />
                  </View>
                  {g.unit && open && (
                    <View style={st.units}>
                      {g.rows.map(r => (
                        <TouchableOpacity key={r.id} style={st.unit} onPress={() => toggleUnit(r.id)}>
                          <Check on={!!picked[r.id]} />
                          <Text style={{ marginLeft: 10, color: C.ink, flex: 1 }}>
                            {r.imei ? `IMEI ${r.imei}${r.imei2 ? ` / ${r.imei2}` : ''}` : r.serial ? `S/N ${r.serial}` : `Item #${r.id}`}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>
          <Text style={st.sel}>Selected: {chosen.length} product(s) {'•'} {units} unit(s)</Text>
          <View style={s.row}>
            <Btn title="Back" kind="ghost" onPress={() => setStep(1)} style={{ flex: 1, marginRight: 8 }} />
            <Btn title="Next" onPress={next2} style={{ flex: 2 }} />
          </View>
        </View>
      )}
      {step === 3 && (
        <ScrollView keyboardShouldPersistTaps="handled">
          <View style={st.box}>
            <View style={st.kv}><Text style={st.k}>From Shop</Text><Text style={st.v}>{shopName(from)}</Text></View>
            <View style={st.kv}><Text style={st.k}>To Shop</Text><Text style={st.v}>{shopName(to)}</Text></View>
            <View style={[st.kv, { borderBottomWidth: 0 }]}><Text style={st.k}>Transfer Date</Text><Text style={st.v}>{fmtShow(parseInput(date))}</Text></View>
          </View>
          <View style={st.table}>
            <View style={st.thead}><Text style={[st.th, { flex: 1 }]}>Transfer Items ({chosen.length})</Text><Text style={st.th}>Qty</Text></View>
            {chosen.map(g => (
              <View key={g.key} style={st.tr}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={st.name}>{g.name}</Text>
                  {g.unit && g.rows.filter(r => picked[r.id]).map(r => (
                    <Text key={r.id} style={[s.mute, { fontSize: 12 }]}>{r.imei ? `IMEI ${r.imei}` : r.serial ? `S/N ${r.serial}` : ''}</Text>
                  ))}
                </View>
                <Text style={st.qtyR}>{chosenOf(g)}</Text>
              </View>
            ))}
            <View style={st.total}><Text style={[st.totalT, { flex: 1 }]}>Total Quantity</Text><Text style={st.totalT}>{units}</Text></View>
          </View>
          <Text style={s.label}>Remarks (Optional)</Text>
          <TextInput style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]} multiline value={remarks} onChangeText={setRemarks}
            placeholder="e.g. Balancing stock between shops" placeholderTextColor="#8A9692" />
          <View style={[s.row, { marginTop: 14 }]}>
            <Btn title="Back" kind="ghost" onPress={() => setStep(2)} style={{ flex: 1, marginRight: 8 }} />
            <Btn title={saving ? 'Saving...' : 'Create Transfer'} onPress={create} disabled={saving} style={{ flex: 2 }} />
          </View>
          <View style={{ height: 30 }} />
        </ScrollView>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 10, padding: 10, marginBottom: 12 },
  stepDot: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: '#B8C2BE', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  stepT: { color: C.mute, fontSize: 13, marginLeft: 5 },
  stepLine: { flex: 1, height: 2, backgroundColor: '#C9D3CF', marginHorizontal: 6 },
  info: { backgroundColor: G.soft, color: G.dark, borderRadius: 8, padding: 10, marginTop: 4 },
  card: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, padding: 10, marginBottom: 8 },
  name: { fontSize: 15, fontWeight: '700', color: G.ink },
  check: { width: 22, height: 22, borderRadius: 4, borderWidth: 1.5, borderColor: '#9AA6A1', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  qtyBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: G.line, borderRadius: 8 },
  qtyBtn: { paddingHorizontal: 10, paddingVertical: 4 },
  qtyPm: { color: C.btn, fontSize: 20, fontWeight: '800' },
  qtyV: { minWidth: 26, textAlign: 'center', fontSize: 16, fontWeight: '800', color: C.ink },
  units: { marginTop: 8, borderTopWidth: 1, borderColor: G.line, paddingTop: 4 },
  unit: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingLeft: 4 },
  sel: { fontWeight: '700', color: C.ink, marginVertical: 8 },
  box: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, marginBottom: 12, paddingHorizontal: 12 },
  kv: { flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderColor: G.line },
  k: { width: 120, color: G.mute },
  v: { flex: 1, color: G.ink, fontWeight: '700' },
  table: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, overflow: 'hidden', marginBottom: 12 },
  thead: { flexDirection: 'row', backgroundColor: G.head, paddingHorizontal: 12, paddingVertical: 10 },
  th: { color: G.ink, fontWeight: '800' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderColor: G.line },
  qtyR: { fontSize: 16, fontWeight: '800', color: G.ink },
  total: { flexDirection: 'row', backgroundColor: G.greenBg, paddingHorizontal: 12, paddingVertical: 12 },
  totalT: { color: G.green, fontWeight: '800', fontSize: 16 },
  tick: { width: 84, height: 84, borderRadius: 42, backgroundColor: G.green, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  doneT: { fontSize: 22, fontWeight: '800', color: G.ink, marginBottom: 10 },
  noBox: { backgroundColor: G.greenBg, borderRadius: 8, paddingHorizontal: 24, paddingVertical: 10, marginTop: 4, marginBottom: 16 },
  noT: { color: G.green, fontSize: 20, fontWeight: '800' },
});
