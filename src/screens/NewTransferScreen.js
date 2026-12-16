import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, BackHandler, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { createTransfer, db } from '../db';
import { fmtInput, parseInput } from '../dt';
import { catLabel, isUnitItem } from '../catalog';
import { useShop } from '../useShop';
import Calendar, { CalendarIcon } from '../Calendar';
import { logAct } from '../activityLog';
import { BottomBar, Btn, C, Chips, Empty, Heading, Icon, InfoNote, ItemsCard, SearchField, ShopSelect, SummaryAside, TransferSlip, WIDE, fmtWhen, plural, t as ui } from '../TransferUI';

// New stock transfer (Yamuna's design "Stock Transfer", 2026-12-16), three steps on one page with a delivery track
// (a truck moves along the rail): 1 Shops: From / To (never the same, ⇅ swaps) and the date and time;
// 2 Products: only the From shop's stock; phones / TVs: tick each IMEI / serial (or − / +), the others − / + up to
// what is there; 3 Review: transfer slip, items, remarks; Create transfer (createTransfer in db.js, one transaction).
// Then the result. Phone: Back / Next in a bar fixed at the bottom; computer: a summary at the right.
const STEPS = [{ label: 'Shops', icon: 'shop' }, { label: 'Products', icon: 'box-seam' }, { label: 'Review', icon: 'journal-text' }];
const TYPES = [['all', 'All'], ['phone', 'Phones'], ['tv', 'TVs'], ['accessory', 'Accessories'], ['other', 'Others']];
const typeOf = c => (c === 'phone' || c === 'tv' || c === 'accessory' ? c : 'other');
const unitText = r => (r.imei ? `IMEI ${r.imei}` : r.serial ? `S/N ${r.serial}` : `Item #${r.id}`);

function DeliveryTrack({ step, notes, onStep }) {
  const [railWidth, setRailWidth] = useState(0);
  const at = useRef(new Animated.Value(step)).current;
  const still = useRef(false);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(v => { still.current = !!v; }).catch(() => {}); }, []);
  useEffect(() => { Animated.timing(at, { toValue: step, duration: still.current ? 0 : 400, useNativeDriver: false }).start(); }, [at, step]);
  const travel = at.interpolate({ inputRange: [0, 2], outputRange: [0, railWidth] });
  return (
    <View style={st.track} accessibilityLabel="Transfer steps">
      <View style={st.railWrap}>
        <View style={st.rail} onLayout={e => setRailWidth(e.nativeEvent.layout.width)}>
          <Animated.View style={[st.railFill, { width: travel }]} />
          {[0, 1, 2].map(i => <View key={i} style={[st.railDot, { left: `${i * 50}%` }, i < step && st.railDotDone]} />)}
          <Animated.View style={[st.truck, { left: travel }]}><Icon name="truck" size={17} color={C.onDark} /></Animated.View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {STEPS.map((x, i) => {
          const done = i < step, cur = i === step;
          return (
            <Pressable key={x.label} accessibilityRole="button" accessibilityLabel={`Step ${i + 1}: ${x.label}, ${notes[i]}`}
              accessibilityState={{ selected: cur, disabled: i > step }} disabled={i > step} onPress={() => onStep(i)}
              style={[st.stop, cur && { backgroundColor: C.primarySoft }, i > step && { opacity: 0.6 }]}>
              <View style={[st.stopIcon, done && { backgroundColor: C.primarySoft }, cur && { backgroundColor: C.primaryDark }]}>
                <Icon name={done ? 'check' : x.icon} size={15} color={cur ? C.onDark : done ? C.primaryDark : C.muted} />
              </View>
              <Text style={[st.stopLabel, (done || cur) && { color: C.ink }]}>{x.label}</Text>
              <Text numberOfLines={1} style={[st.stopNote, cur && { color: C.primaryDark }]}>{notes[i]}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const Stepper = ({ title, value, max, onMinus, onPlus }) => (
  <View style={st.stepper} accessibilityLabel={`Quantity for ${title}: ${value}`}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${title}`} disabled={value <= 0} onPress={onMinus} style={[st.stepBtn, value <= 0 && { opacity: 0.35 }]}>
      <Icon name="minus" size={15} color={C.ink} />
    </Pressable>
    <Text style={st.stepValue}>{value}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${title}`} disabled={value >= max} onPress={onPlus} style={[st.stepBtn, value >= max && { opacity: 0.35 }]}>
      <Icon name="plus" size={15} color={C.ink} />
    </Pressable>
  </View>
);

export default function NewTransferScreen({ navigation, route }) {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const { shops, shop } = useShop();
  const [step, setStep] = useState(0); // 0 Shops, 1 Products, 2 Review, 3 done
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [date, setDate] = useState(fmtInput());
  const [cal, setCal] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [stock, setStock] = useState([]);
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [picked, setPicked] = useState({}); // phones / TVs: { inventory id: true }
  const [qtys, setQtys] = useState({});     // accessories and others: { group key: qty }
  const [done, setDone] = useState(null);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const list = useRef(null);

  // a fresh form each time "New stock transfer" is tapped
  const at = route.params && route.params.at;
  useEffect(() => {
    setStep(0); setTo(null); setDate(fmtInput()); setRemarks(''); setQ(''); setType('all');
    setPicked({}); setQtys({}); setDone(null); setFrom(null);
  }, [at]);
  useEffect(() => { if (from == null && shop) setFrom(shop.id); }, [from, shop]);
  // the To shop: the first other shop
  useEffect(() => { if (to == null && from != null) { const o = shops.find(x => x.id !== from); if (o) setTo(o.id); } }, [to, from, shops]);

  // the From shop's stock (a new From shop clears what was chosen)
  useEffect(() => {
    if (!from) return undefined;
    let live = true;
    setPicked({}); setQtys({});
    db().then(d => d.getAllAsync(
      "SELECT i.*, p.ean AS ean FROM inventory i LEFT JOIN products p ON p.id=i.product_id WHERE i.shop_id=? AND i.status='in_stock' AND i.qty>0 ORDER BY i.name, i.id",
      [from])).then(r => live && setStock(r));
    return () => { live = false; };
  }, [from]);

  // one entry per model: phones / TVs list their units, the others add up their quantity
  const groups = useMemo(() => {
    const m = new Map();
    for (const r of stock) {
      const k = `${r.category || 'phone'}|${String(r.name || '').trim().toLowerCase()}|${r.subcategory || ''}|${isUnitItem(r) ? 'u' : 'q'}`;
      if (!m.has(k)) m.set(k, { key: k, name: r.name, category: r.category || 'phone', subcategory: r.subcategory, brand: r.brand, unit: isUnitItem(r), rows: [] });
      m.get(k).rows.push(r);
    }
    return [...m.values()].map(g => ({ ...g, avail: g.rows.reduce((n, r) => n + (r.qty || 0), 0) }));
  }, [stock]);
  const chosenOf = g => (g.unit ? g.rows.filter(r => picked[r.id]).length : qtys[g.key] || 0);
  const chosen = groups.filter(g => chosenOf(g) > 0);
  const units = chosen.reduce((n, g) => n + chosenOf(g), 0);
  const labelOf = g => (g.category === 'accessory' ? g.subcategory || 'Accessory' : catLabel(g.category));

  const ql = q.trim().toLowerCase();
  const shown = groups.filter(g => (type === 'all' || typeOf(g.category) === type)
    && (!ql || g.rows.some(r => [r.name, r.brand, r.color, r.ean, r.imei, r.imei2, r.serial, r.subcategory, r.storage, r.ram].some(v => String(v || '').toLowerCase().includes(ql)))));
  const counts = Object.fromEntries(TYPES.map(([id]) => [id, groups.filter(g => id === 'all' || typeOf(g.category) === id).length]));

  const plus = g => {
    if (!g.unit) return setQtys(x => ({ ...x, [g.key]: Math.min(g.avail, (x[g.key] || 0) + 1) }));
    const next = g.rows.find(r => !picked[r.id]);
    if (next) setPicked(x => ({ ...x, [next.id]: true }));
    return undefined;
  };
  const minus = g => {
    if (!g.unit) return setQtys(x => ({ ...x, [g.key]: Math.max(0, (x[g.key] || 0) - 1) }));
    const last = [...g.rows].reverse().find(r => picked[r.id]);
    if (last) setPicked(x => { const y = { ...x }; delete y[last.id]; return y; });
    return undefined;
  };
  const clearGroup = g => (g.unit ? setPicked(x => { const y = { ...x }; g.rows.forEach(r => delete y[r.id]); return y; }) : setQtys(x => ({ ...x, [g.key]: 0 })));
  const toggleUnit = id => setPicked(x => { const y = { ...x }; if (y[id]) delete y[id]; else y[id] = true; return y; });

  const shopName = id => (shops.find(x => x.id === id) || {}).name || '-';
  const shopOpts = shops.map(x => ({ value: x.id, label: x.name }));
  const iso = parseInput(date);
  const shopsOk = from != null && to != null && from !== to;
  const canNext = step === 0 ? shopsOk && !!iso : units > 0;
  const summaryLine = `${plural(chosen.length, 'product')} · ${plural(units, 'unit')}`;
  const notes = [step > 0 ? 'Chosen' : 'Where from & to', units > 0 ? plural(units, 'unit') : 'What to move', step === 2 ? 'Check & confirm' : 'Last look'];

  const goTo = n => { setStep(n); if (list.current) list.current.scrollToOffset({ offset: 0, animated: false }); };
  const changeFrom = v => { if (v === to) setTo(from); setFrom(v); setQ(''); setType('all'); };
  const swap = () => { setFrom(to); setTo(from); setQ(''); setType('all'); };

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
      const res = await createTransfer({ fromShop: from, toShop: to, date: iso, remarks: remarks.trim(), items });
      await logAct('Stock transfer', `Created transfer ${res && res.number ? res.number : ''}, ${shopName(from)} to ${shopName(to)}, ${units} unit(s)`);
      setDone({ ...res, from: shopName(from), to: shopName(to), products: chosen.length, units, date: iso });
      setStep(3);
    } catch (e) {
      Alert.alert('Transfer not saved', `${String((e && e.message) || e)}\n\nNothing was moved.`);
    } finally {
      busy.current = false; setSaving(false);
    }
  };

  // the phone's back button: one step back, or to the history
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 1 || step === 2) setStep(step - 1); else navigation.navigate('Transfers');
      return true;
    });
    return () => sub.remove();
  }, [step, navigation]));

  if (step === 3 && done) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: C.canvas }} contentContainerStyle={[st.content, wide && st.contentWide, { gap: 14, paddingBottom: 30 }]}>
        <View style={{ alignItems: 'center', marginTop: 10 }}>
          <View style={st.tick}><Icon name="check" size={40} color={C.onDark} /></View>
          <Text style={st.doneT}>Stock Transfer Created</Text>
          <View style={st.noBox}><Text style={st.noT}>{done.number}</Text></View>
        </View>
        <TransferSlip when={done.date} from={done.from} to={done.to} status="Completed"
          fromNote={`${plural(done.units, 'unit')} sent`} moveNote={`${plural(done.products, 'product')} · ${plural(done.units, 'unit')} moved`} toNote={`${plural(done.units, 'unit')} received`} />
        <Btn label="View transfer details" onPress={() => navigation.navigate('TransferDetail', { id: done.id, number: done.number })} />
        <Btn label="Create another transfer" kind="ghost" onPress={() => navigation.navigate('NewTransfer', { at: Date.now() })} />
        <Btn label="Go to transfer history" kind="ghost" onPress={() => navigation.navigate('Transfers')} />
      </ScrollView>
    );
  }

  const buttons = (
    <>
      {step > 0 ? <Btn label="Back" kind="ghost" onPress={() => goTo(step - 1)} /> : null}
      {step < 2
        ? <Btn label="Next" iconRight="arrow-right" disabled={!canNext} onPress={() => goTo(step + 1)} style={wide ? { minWidth: 150 } : { flex: 1 }} />
        : <Btn label={saving ? 'Saving...' : 'Create transfer'} disabled={saving} onPress={create} style={wide ? { minWidth: 180 } : { flex: 1 }} />}
    </>
  );

  const header = (
    <View style={{ gap: 14, marginBottom: 12 }}>
      <View>
        <Heading wide={wide} eyebrow="MOVE STOCK BETWEEN SHOPS" title="New Transfer" copy="Pick the shops, choose the items, then confirm." />
        <DeliveryTrack step={step} notes={notes} onStep={goTo} />
      </View>

      {step === 0 && (
        <View style={st.panel}>
          <ShopSelect label="From Shop" value={from} options={shopOpts} onChange={changeFrom}
            hint={`${plural(groups.length, 'product')} in stock here`} />
          <Pressable accessibilityRole="button" accessibilityLabel="Swap shops" onPress={swap} style={st.swap}>
            <Icon name="swap" size={18} color={C.primaryDark} />
          </Pressable>
          <ShopSelect label="To Shop" value={to} options={shopOpts} onChange={setTo} hint="Receives the stock" />
          {shops.length < 2 ? <Text style={st.error}>Add a second shop under Shop to transfer stock.</Text>
            : !shopsOk ? <Text accessibilityRole="alert" style={st.error}>Choose two different shops.</Text> : null}
          <View>
            <Text style={ui.label}>Transfer Date And Time</Text>
            <View style={ui.field}>
              <TextInput accessibilityLabel="Transfer date and time" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD HH:mm"
                placeholderTextColor={C.muted} autoCorrect={false} style={ui.fieldInput} />
              <Pressable accessibilityRole="button" accessibilityLabel="Open the calendar" onPress={() => setCal(true)} style={st.calBtn}>
                <CalendarIcon color={C.primaryDark} size={20} />
              </Pressable>
            </View>
            {iso ? <Text style={ui.hint}>{fmtWhen(iso)}</Text>
              : <Text accessibilityRole="alert" style={st.error}>Type the date as YYYY-MM-DD HH:mm, for example 2026-12-16 17:00.</Text>}
          </View>
          <InfoNote>Only stock in the From shop is shown in the next step.</InfoNote>
        </View>
      )}

      {step === 1 && (
        <View style={{ gap: 12 }}>
          <SearchField label="Search stock to transfer" value={q} onChangeText={setQ} placeholder="Search product, brand, IMEI or serial" />
          <Chips label="Product type" value={type} onChange={setType}
            options={TYPES.filter(([id]) => id === 'all' || counts[id]).map(([id, l]) => ({ key: id, label: `${l} (${counts[id]})` }))} />
        </View>
      )}

      {step === 2 && (
        <View style={{ gap: 14 }}>
          <TransferSlip when={iso} from={shopName(from)} to={shopName(to)}
            fromNote={`${plural(units, 'unit')} going out`} moveNote={`${summaryLine} on the move`} toNote={`${plural(units, 'unit')} coming in`} />
          <ItemsCard title="Transfer Items" totalUnits={units}
            rows={chosen.map(g => ({
              key: g.key, name: g.name, quantity: chosenOf(g),
              detail: g.unit ? g.rows.filter(r => picked[r.id]).map(unitText).join(', ') : [g.brand, labelOf(g)].filter(Boolean).join(' · '),
            }))} />
          <View>
            <Text style={ui.label}>Remarks (Optional)</Text>
            <TextInput accessibilityLabel="Remarks (optional)" value={remarks} onChangeText={setRemarks} placeholder="e.g. Balancing stock between shops"
              placeholderTextColor={C.muted} multiline numberOfLines={3} textAlignVertical="top" style={st.remarks} />
          </View>
        </View>
      )}
    </View>
  );

  const footer = wide ? (
    <View style={st.actions}>
      {step > 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="truck" size={16} color={C.primaryDark} />
          <Text style={st.actionsText}>{summaryLine}</Text>
        </View>
      ) : null}
      <View style={{ flex: 1 }} />
      {buttons}
    </View>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: C.canvas }}>
      <View style={[st.layout, wide && { flexDirection: 'row' }]}>
        <FlatList ref={list} style={{ flex: 1 }} data={step === 1 ? shown : []} keyExtractor={g => g.key} keyboardShouldPersistTaps="handled"
          contentContainerStyle={[st.content, wide && st.contentWide, { paddingBottom: wide ? 40 : 20 }]}
          ListHeaderComponent={header}
          ListEmptyComponent={step === 1 ? <Empty title="No Stock Found" text={groups.length ? 'Try another search or product type.' : `No stock in ${shopName(from)}.`} /> : null}
          ListFooterComponent={footer}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          renderItem={({ item: g }) => {
            const n = chosenOf(g), on = n > 0, title = `${g.name} (${labelOf(g)})`;
            return (
              <View style={[st.item, on && st.itemPicked]}>
                <View style={st.itemRow}>
                  <Pressable accessibilityRole="checkbox" accessibilityLabel={`Select ${title}`} accessibilityState={{ checked: on }}
                    onPress={() => (on ? clearGroup(g) : plus(g))} style={st.checkHit}>
                    <View style={[st.check, on && st.checkOn]}>{on ? <Icon name="check" size={15} color={C.onDark} /> : null}</View>
                  </Pressable>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={st.itemName}>{g.name}</Text>
                    <Text style={st.itemSub}>{[g.brand, labelOf(g)].filter(Boolean).join(' · ')}</Text>
                    <Text style={st.itemAvail}>
                      <Text style={{ color: C.primaryDark, fontWeight: '800' }}>{g.avail}</Text> available{g.unit ? (g.category === 'phone' ? ' · IMEI tracked' : ' · serial tracked') : ''}
                    </Text>
                  </View>
                  <Stepper title={title} value={n} max={g.avail} onMinus={() => minus(g)} onPlus={() => plus(g)} />
                </View>
                {g.unit && (
                  <View style={st.serials}>
                    {g.rows.map(r => {
                      const sel = !!picked[r.id];
                      return (
                        <Pressable key={r.id} accessibilityRole="checkbox" accessibilityLabel={unitText(r)} accessibilityState={{ checked: sel }}
                          onPress={() => toggleUnit(r.id)} style={[st.serial, sel && st.serialOn]}>
                          <Icon name={sel ? 'check' : 'upc-scan'} size={14} color={sel ? C.onDark : C.primaryDark} />
                          <Text style={[st.serialText, sel && { color: C.onDark }]}>{unitText(r)}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          }} />
        {wide ? (
          <View style={{ paddingTop: 150, paddingRight: 32 }}>
            <SummaryAside rows={[['From', shopName(from)], ['To', shopName(to)], ['When', fmtWhen(iso)], ['Products', String(chosen.length)], ['Units', String(units)]]} />
          </View>
        ) : null}
      </View>
      {wide ? null : <BottomBar summary={step > 0 ? summaryLine : ''}>{buttons}</BottomBar>}
      <Calendar visible={cal} value={date} onPick={v => { setCal(false); setDate(v); }} onClose={() => setCal(false)} />
    </View>
  );
}

const st = StyleSheet.create({
  layout: { flex: 1, width: '100%', maxWidth: 1120, alignSelf: 'center' },
  content: { paddingTop: 12, paddingHorizontal: 14 },
  contentWide: { paddingTop: 26, paddingLeft: 32, paddingRight: 20 },
  panel: { gap: 12, padding: 14, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.surface },
  swap: { alignSelf: 'center', width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line, borderRadius: 23, backgroundColor: C.primarySoft },
  calBtn: { width: 44, height: 44, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  error: { marginTop: 6, color: C.danger, fontSize: 12, fontWeight: '700' },
  remarks: { minHeight: 88, padding: 14, borderWidth: 1, borderColor: C.line, borderRadius: 14, color: C.ink, fontSize: 14, backgroundColor: C.surface },
  track: { paddingTop: 16, paddingBottom: 12, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.surface },
  railWrap: { paddingHorizontal: '16.666%', marginTop: 14, marginBottom: 26 },
  rail: { height: 6, borderRadius: 6, backgroundColor: C.line },
  railFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 6, backgroundColor: C.primaryDark },
  railDot: { position: 'absolute', top: -3, width: 12, height: 12, marginLeft: -6, borderWidth: 2, borderColor: C.line, borderRadius: 6, backgroundColor: C.surface },
  railDotDone: { borderColor: C.primaryDark, backgroundColor: C.primaryDark },
  truck: { position: 'absolute', top: -16, width: 38, height: 38, marginLeft: -19, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: C.surface, borderRadius: 12, backgroundColor: C.primaryDark },
  stop: { flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', gap: 3, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12 },
  stopIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: C.canvas },
  stopLabel: { color: C.muted, fontSize: 13, fontWeight: '800' },
  stopNote: { color: C.muted, fontSize: 11, fontWeight: '600' },
  item: { borderWidth: 1, borderColor: C.line, borderRadius: 14, backgroundColor: C.surface },
  itemPicked: { borderColor: C.primary, backgroundColor: '#F4FCF9' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 },
  checkHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  check: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: C.line, borderRadius: 8, backgroundColor: C.surface },
  checkOn: { borderColor: C.primaryDark, backgroundColor: C.primaryDark },
  itemName: { color: C.ink, fontSize: 15, fontWeight: '800' },
  itemSub: { marginTop: 2, color: C.muted, fontSize: 12 },
  itemAvail: { marginTop: 3, color: C.muted, fontSize: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: C.line, borderRadius: 12, backgroundColor: C.surface },
  stepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 24, color: C.ink, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  serials: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 10, paddingTop: 0 },
  serial: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: C.primarySoft },
  serialOn: { borderColor: C.primaryDark, backgroundColor: C.primaryDark },
  serialText: { color: C.primaryDark, fontSize: 12, fontWeight: '700' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  actionsText: { color: C.primaryDark, fontSize: 13, fontWeight: '700' },
  tick: { width: 80, height: 80, borderRadius: 40, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  doneT: { fontSize: 22, fontWeight: '800', color: C.ink, marginBottom: 8 },
  noBox: { backgroundColor: C.primarySoft, borderRadius: 10, paddingHorizontal: 22, paddingVertical: 8 },
  noT: { color: C.primaryDark, fontSize: 18, fontWeight: '800' },
});
