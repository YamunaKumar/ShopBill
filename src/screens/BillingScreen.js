import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { db, createInvoice } from '../db';
import { calc, money, printInvoice, shareInvoicePdf } from '../invoice';
import OcrScanner from '../OcrScanner';
import ShopPicker from '../ShopPicker';
import { useShop } from '../useShop';
import { catLabel, isUnit, isUnitItem } from '../catalog';
import { TrashIcon } from '../ImportGroup';
import ItemInfo from '../ItemInfo';
import { ClearX, cleanAmount, C, titleCase } from '../ui';
const WARN = '#B3261E'; // New Bill keeps its red from before 2026-12-16 (Yamuna: do not change New Bill)
import { logAct } from '../activityLog';
import { fmtDate, fmtShowDate, parseDate } from '../dt';
import Calendar from '../Calendar';
import FontIcon from '../FontIcon';
import { kvGet, kvSet } from '../syncCore';

// New bill in Yamuna's design "shopbill-billing" (2026-12-13): cards Shop details, STEP 01 Buyer details,
// STEP 02 Items, STEP 03 Payment method, and the Bill summary (dark header, each item without GST + its GST split, price without GST, CGST/SGST or IGST,
// Total, Save). Computer (over 800 px): the summary at the right; phone (under 600 px): a bar at the bottom with the
// total and Save. Everything the bill did before stays: shop choice, repeat buyer by mobile, search and label scan,
// qty (accessories) and selling price per line, one GST % for the bill and CGST+SGST / IGST (✎ on Bill summary).
const B = {
  canvas: '#F2F9F7', surface: '#FFFFFF', ink: '#0A262C', muted: '#5B6D6E', line: '#D8E4E1',
  headA: '#0A8F78', headB: '#00735E',   // Bill summary header (teal, lighter than the old navy)
  primary: '#00735E', primaryDark: '#00433F', soft: '#DBF6ED', navy: '#052834', onDark: '#F6FBF9',
};
const web = Platform.OS === 'web';

const emptyCust = { name: '', mobile: '', address: '', gstin: '' };
const GST_CHOICES = [0, 5, 12, 18, 28];
const MAX_GST = 28;  // the + chip accepts an own GST % from 0 to this
const PAYMENTS = [['Cash', 'cash'], ['UPI', 'phone'], ['Card', 'credit-card'], ['Finance', 'cash-coin']];
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

// A small thin calendar mark for the bill date box (Yamuna, 2026-12-15: minimal size)
const MiniCal = () => (<View style={st.miniCal}><View style={st.miniCalTop} /></View>);

export default function BillingScreen() {
  const { shops, activeId, shop, pick, reload } = useShop();
  const { width } = useWindowDimensions();
  const phone = width < 600;
  const twoCol = width > 800;               // the summary at the right
  const sumW = width > 1050 ? 340 : 300;
  const bar = !twoCol;                      // the fixed bottom bar (total + Save) whenever the summary is not at the right
  const [cust, setCust] = useState(emptyCust);
  const [repeat, setRepeat] = useState(null);
  const [lines, setLines] = useState([]);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState([]);
  const [info, setInfo] = useState(null); // a bill line's stock item shown in the details popup
  const dType = '%'; // no discount on bills: the discount fields were removed (dVal stays empty)
  const [dVal, setDVal] = useState('');
  const [inter, setInter] = useState(false);
  const [pay, setPay] = useState('Cash');
  const [billDate, setBillDate] = useState(fmtDate()); // bill date YYYY-MM-DD, editable in the Bill Summary
  const [dateOpen, setDateOpen] = useState(false);
  const [scan, setScan] = useState(false);

  // The selling price INCLUDES GST (Yamuna, 2026-12-15; before that GST was added on top): calc() takes the GST out of
  // each line, and the Bill summary shows every item's price without GST and its CGST + SGST (or IGST).
  // One common GST % for the bill, default 18; chips 0/5/12/18/28 and a + chip for an own value (0 to MAX_GST),
  // changed with ✎ on the Bill summary. Saved as GST-included price + GST %, like every bill before.
  const [billGst, setBillGst] = useState(18);
  // The GST % chips (Yamuna, 2026-12-15): long-press a chip -> all chips wiggle with a red x (remove, Yes/No);
  // an own % typed in the + box is added as a chip. Saved on this device (kv 'gst_choices').
  const [gstList, setGstList] = useState(GST_CHOICES);
  useEffect(() => { (async () => {
    try { const v = JSON.parse(await kvGet(await db(), 'gst_choices')); if (Array.isArray(v) && v.length) setGstList(v); } catch (e) { /* keep the default list */ }
  })(); }, []);
  const saveGstList = async l => { const sorted = [...new Set(l)].sort((a, b) => a - b); setGstList(sorted); try { await kvSet(await db(), 'gst_choices', JSON.stringify(sorted)); } catch (e) { /* stays for this bill */ } };
  const addGst = g => { if (!gstList.includes(g)) saveGstList([...gstList, g]); };
  const removeGst = g => {
    if (gstList.length <= 1) return Alert.alert('Keep one GST %', 'The list needs at least one GST %.');
    return Alert.alert('Remove GST %', `Remove ${g}% from the GST list?`, [
      { text: 'No', style: 'cancel' },
      { text: 'Yes', style: 'destructive', onPress: () => saveGstList(gstList.filter(x => x !== g)) },
    ]);
  };
  const gstProps = { list: gstList, onAdd: addGst, onRemove: removeGst };
  // GST per item (Yamuna, 2026-12-15): a line's own GST % (l.gst) wins; null = the common bill GST %.
  // Choosing a common % sets every item to it; ✎ on an item in the Bill summary changes only that item.
  const lineGst = l => (l.gst ?? billGst);
  const [gstOpen, setGstOpen] = useState(null);         // index of the item whose GST chips are open in the summary
  const billLines = lines.map(l => ({ inv: { ...l.inv, gst_rate: lineGst(l) }, qty: l.qty, price: Number(l.price) || 0 }));
  const rates = [...new Set(billLines.map(l => l.inv.gst_rate))];
  const oneRate = rates.length === 1 ? rates[0] : undefined;   // the % shown on the bill totals only when all items share it
  const totals = useMemo(() => calc(billLines.map(l => ({ ...l.inv, qty: l.qty, price: l.price })), dType, dVal, inter), [lines, dType, dVal, inter, billGst]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bill summary figures: each item's tax = its price with GST - its price without GST (so the two always add up),
  // CGST = half (rounded), SGST = the rest; the bill totals are the sums of the item lines, so nothing is a paisa off.
  const split = totals.lines.map(l => { const tax = r2(l.net - l.taxableValue), cg = r2(tax / 2); return { tax, cg, sg: r2(tax - cg) }; });
  const sum = f => r2(split.reduce((a, x) => a + x[f], 0));
  const sumTaxable = r2(totals.lines.reduce((a, l) => a + l.taxableValue, 0));
  const sumRound = r2(totals.total - totals.lines.reduce((a, l) => a + l.net, 0));
  // Save slides up once the bill has items (not saved yet) and slides away when it is empty again (after Save,
  // or the last item removed) (Yamuna, 2026-12-15). 0 = hidden, 1 = shown.
  const hasItems = lines.length > 0;
  const saveIn = useRef(new Animated.Value(hasItems ? 1 : 0)).current;
  const [barShown, setBarShown] = useState(hasItems);   // the bar stays drawn until its slide-away has finished
  // then the Save button itself slides in from the right and settles with a small spring (1 = off to the right)
  const saveX = useRef(new Animated.Value(hasItems ? 0 : 1)).current;
  useEffect(() => {
    const bar = Animated.timing(saveIn, { toValue: hasItems ? 1 : 0, duration: hasItems ? 320 : 220, easing: hasItems ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic), useNativeDriver: false });
    if (hasItems) {
      setBarShown(true);
      saveX.setValue(1);
      Animated.parallel([bar, Animated.sequence([Animated.delay(140),
        Animated.spring(saveX, { toValue: 0, friction: 7, tension: 60, useNativeDriver: false })])]).start();
    } else {
      Animated.parallel([bar, Animated.timing(saveX, { toValue: 1, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: false })])
        .start(({ finished }) => { if (finished) setBarShown(false); });
    }
  }, [hasItems, saveIn, saveX]);
  const saveSlide = { opacity: saveX.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.6, 0] }),
    transform: [{ translateX: saveX.interpolate({ inputRange: [0, 1], outputRange: [0, 240] }) }] };
  const [editTot, setEditTot] = useState(false);       // ✎ on the bill summary: GST type and the bill's GST %
  const units = lines.reduce((n, l) => n + l.qty, 0);

  const onMobile = async v => {
    const m = v.replace(/\D/g, '').slice(0, 10);
    setCust(c => ({ ...c, mobile: m }));
    setRepeat(null);
    if (m.length === 10) {
      const d = await db();
      const c = await d.getFirstAsync('SELECT * FROM customers WHERE mobile=?', [m]);
      if (c) {
        const n = await d.getFirstAsync('SELECT COUNT(*) n FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.customer_id=?', [c.id]);
        setCust({ name: c.name, mobile: c.mobile, address: c.address || '', gstin: c.gstin || '' });
        setRepeat(n.n);
      }
    }
  };

  const search = async text => {
    setQ(text);
    if (text.trim().length < 2) return setHits([]);
    const d = await db(); const like = `%${text.trim()}%`;
    setHits(await d.getAllAsync("SELECT * FROM inventory WHERE status='in_stock' AND qty>0 AND (name LIKE ? OR imei LIKE ? OR imei2 LIKE ? OR serial LIKE ? OR brand LIKE ? OR color LIKE ? OR ram LIKE ? OR storage LIKE ? OR subcategory LIKE ? OR category LIKE ?) LIMIT 8", [like, like, like, like, like, like, like, like, like, like]));
    return undefined;
  };
  // "Browse stock" (empty bill): the newest items in stock of the chosen shop
  const browse = async () => {
    const d = await db();
    setHits(await d.getAllAsync("SELECT * FROM inventory WHERE status='in_stock' AND qty>0 AND shop_id=? ORDER BY id DESC LIMIT 20", [shop.id]));
  };
  const addItem = inv => {
    setLines(ls => {
      const ex = ls.find(l => l.inv.id === inv.id);
      if (ex) {
        if (inv.imei || ex.qty >= inv.qty) { Alert.alert('Already added', inv.imei ? 'This IMEI is already on the bill.' : 'No more stock available.'); return ls; }
        return ls.map(l => (l === ex ? { ...l, qty: l.qty + 1 } : l));
      }
      // price: the selling price from stock (GST included); calc takes out the bill's GST %
      return [...ls, { inv, qty: 1, price: inv.price }];
    });
    setQ(''); setHits([]);
  };
  // scan (2026-12-11): the phone label scan reads IMEI 1 / IMEI 2 / serial from the box; the item in stock with
  // any of them is added to the bill
  const onScan = async (p, text) => {
    setScan(false);
    const codes = [...new Set([p && p.imei, p && p.imei2, p && p.serial].filter(Boolean).map(x => String(x).trim()))];
    if (!codes.length) return Alert.alert('No IMEI or serial found', `${text ? 'Text was read, but' : 'No text was read, so'} no IMEI or serial number was found. Take the photo again closer, or type it in the search box.`);
    const d = await db();
    const qs = codes.map(() => '?').join(',');
    const inv = await d.getFirstAsync(`SELECT * FROM inventory WHERE status='in_stock' AND qty>0 AND (imei IN (${qs}) OR imei2 IN (${qs}) OR serial IN (${qs}))`,
      [...codes, ...codes, ...codes]);
    if (inv) addItem(inv);
    else Alert.alert('Not in stock', `Nothing in stock matches ${codes.join(' / ')}. Add it under Stock first.`);
    return undefined;
  };
  // accessories only: quantity is limited to what is in stock (phones are always 1)
  const setQty = (i, n) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, qty: Math.max(1, Math.min(l.inv.qty, n)) } : l)));
  // trash on a bill line: asks first, like every delete
  const removeLine = i => Alert.alert('Delete item', 'Are you sure you want to delete this item from the bill?', [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: () => { setGstOpen(null); setLines(ls => ls.filter((_, k) => k !== i)); } },
  ]);
  // "37,499" is 37499 (commas dropped), not 0
  const setLineGst = (i, g) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, gst: g } : l)));
  const setCommonGst = g => { setBillGst(g); setLines(ls => ls.map(l => ({ ...l, gst: null }))); };
  const setPrice = (i, v) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, price: Number(cleanAmount(v)) || 0 } : l)));

  const reset = () => { setBillDate(fmtDate()); setDateOpen(false); setCust(emptyCust); setRepeat(null); setLines([]); setDVal(''); setInter(false); setPay('Cash'); setEditTot(false); setBillGst(18); setGstOpen(null); };

  const save = async () => {
    if (!cust.name.trim() || cust.mobile.length !== 10) return Alert.alert('Buyer details needed', 'Enter the buyer name and a 10-digit mobile number.');
    if (!lines.length) return Alert.alert('Add at least one item to the bill');
    if (!shop.gstin) return Alert.alert('Shop GST number missing', 'Add a GST number for this shop under Shop before billing.');
    if (lines.some(l => !(Number(l.price) > 0))) return Alert.alert('Price missing', 'An item has no selling price. Enter the price on that line.');
    const dayIso = parseDate(billDate);
    if (!dayIso) return Alert.alert('Check the bill date', 'Pick the bill date in the Bill Summary.');
    if (billDate > fmtDate()) return Alert.alert('Bill date in the future', 'The bill date cannot be after today. Pick today or an earlier day in the Bill Summary.');
    try {
      const id = await createInvoice({ shop, customer: cust, lines: billLines, discountType: dType, discountVal: dVal, interState: inter, payMode: pay, billDate: dayIso });
      const made = await (await db()).getFirstAsync('SELECT number, total FROM invoices WHERE id=?', [id]).catch(() => null);
      await logAct('New bill', `Created bill ${made ? made.number : `#${id}`}, ${cust.name.trim()} ${cust.mobile}, ${lines.length} item(s), Rs. ${made ? made.total : ''}`);
      Alert.alert('Invoice saved', 'What would you like to do?', [
        { text: 'Print', onPress: () => printInvoice(id) },
        { text: 'Share PDF', onPress: () => shareInvoicePdf(id) },
        { text: 'Done' },
      ]);
      reset(); reload();
    } catch (e) { Alert.alert('Could not save invoice', String(e.message)); }
    return undefined;
  };

  if (!shop) return null;

  const shopCard = (
    <View style={[st.card, st.shopCard, !phone && width > 1050 && st.shopCardWide]}>
      {!phone && (width > 1050 || width <= 800) && (
        <View style={[st.head, { padding: 0, flex: 1 }]}>
          <SectionIcon name="shop" />
          <View><Text style={st.kicker}>BILLING FROM</Text><Text style={st.h2}>Shop Details</Text></View>
        </View>
      )}
      <View style={{ flex: width > 1050 || (width <= 800 && !phone) ? 0.9 : undefined, minWidth: phone ? undefined : 230 }}>
        <ShopPicker shops={shops} activeId={activeId} shop={shop} onPick={pick} label="Select shop" classic />
      </View>
    </View>
  );

  const buyerCard = (
    <View style={st.card}>
      <View style={st.head}>
        <SectionIcon name="person" />
        <View><Text style={st.kicker}>STEP 01</Text><Text style={st.h2}>Buyer Details</Text></View>
        <Text style={st.meta}>Required *</Text>
      </View>
      <View style={[st.body, !phone && st.grid2]}>
        <View style={!phone && st.half}>
          <Label text="Mobile number" req />
          <View style={st.group}>
            <Text style={st.prefix}>+91</Text>
            <TextInput style={st.groupInput} value={cust.mobile} onChangeText={onMobile} keyboardType="number-pad" placeholder="98765 43210"
              placeholderTextColor="#9AABAA" accessibilityLabel="Mobile number" />
          </View>
          {repeat !== null && <Text style={st.repeat}>Repeat buyer · {repeat} item(s) bought before</Text>}
        </View>
        <View style={!phone && st.half}>
          <Label text="Customer name" req />
          <TextInput style={st.input} value={cust.name} onChangeText={v => setCust({ ...cust, name: v })} placeholder="Enter customer name"
            placeholderTextColor="#9AABAA" accessibilityLabel="Customer name" />
        </View>
        <View style={{ width: '100%' }}>
          <Label text="Address" small="Optional" />
          <TextInput style={st.input} value={cust.address} onChangeText={v => setCust({ ...cust, address: v })} placeholder="Street, area, city"
            placeholderTextColor="#9AABAA" accessibilityLabel="Address" />
        </View>
      </View>
    </View>
  );

  const itemsCard = (
    <View style={st.card}>
      <View style={st.head}>
        <SectionIcon name="box-seam" />
        <View><Text style={st.kicker}>STEP 02</Text><Text style={st.h2}>Items</Text></View>
        <Text style={st.count}>{units} {units === 1 ? 'item' : 'items'}</Text>
      </View>
      <View style={st.body}>
        <View style={st.searchRow}>
          <View style={st.searchWrap}>
            <FontIcon name="search" size={17} color={B.muted} style={{ marginLeft: 14 }} />
            <TextInput style={st.searchInput} value={q} onChangeText={search} placeholder="Search model, brand, IMEI or serial"
              placeholderTextColor="#9AABAA" accessibilityLabel="Search stock" />
            <ClearX value={q} onClear={() => search('')} />
          </View>
          <TouchableOpacity onPress={() => setScan(true)} style={[st.scanBtn, phone && { minWidth: 49 }]} accessibilityLabel="Scan item label">
            <FontIcon name="upc-scan" size={20} color={B.primaryDark} />
            {!phone && <Text style={st.scanT}>Scan</Text>}
          </TouchableOpacity>
        </View>

        {hits.map(h => (
          <TouchableOpacity key={h.id} onPress={() => addItem(h)} style={st.hit}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.lineName}>{h.name}</Text>
              <Text style={st.mute}>{[h.category === 'accessory' ? h.subcategory : isUnit(h.category) ? '' : h.category, h.color, h.storage, h.ram].filter(Boolean).join(' · ')}{h.color || h.ram || h.storage || h.category === 'accessory' ? ' · ' : ''}{h.imei ? `IMEI ${h.imei}${h.imei2 ? ` / ${h.imei2}` : ''}` : h.category === 'tv' && h.serial ? `TV · S/N ${h.serial}` : `${h.qty} in stock`}</Text>
            </View>
            <Text style={st.hitPrice}>₹ {money(h.price)}</Text>
            <FontIcon name="plus" size={18} color={B.primary} style={{ marginLeft: 8 }} />
          </TouchableOpacity>))}

        {lines.map((l, i) => (
          <View key={l.inv.id} style={st.line}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              {/* tap the name: the item's details */}
              <TouchableOpacity onPress={() => setInfo(l.inv)} style={{ flex: 1 }}>
                <Text style={st.lineName}>{l.inv.name}</Text>
                {!isUnitItem(l.inv) && <Text style={st.mute}>{l.inv.subcategory || catLabel(l.inv.category)} · {l.inv.qty} in stock</Text>}
                {!!l.inv.imei && <Text style={st.mute}>IMEI {l.inv.imei}{l.inv.imei2 ? ` / ${l.inv.imei2}` : ''}{l.inv.serial ? ` · S/N ${l.inv.serial}` : ''}</Text>}
                {!l.inv.imei && !!l.inv.serial && <Text style={st.mute}>{l.inv.category === 'tv' ? 'TV · ' : ''}S/N {l.inv.serial}</Text>}
              </TouchableOpacity>
              <TouchableOpacity onPress={() => removeLine(i)} accessibilityLabel="Delete this item" hitSlop={10} style={{ paddingLeft: 10 }}>
                <TrashIcon color={WARN} size={20} />
              </TouchableOpacity>
            </View>
            <View style={st.lineFoot}>
              {!isUnitItem(l.inv) ? (
                <View style={st.stepper}>
                  <TouchableOpacity onPress={() => setQty(i, l.qty - 1)} style={st.stepBtn} accessibilityLabel="One less"><Text style={st.stepT}>−</Text></TouchableOpacity>
                  <TextInput style={st.qty} keyboardType="number-pad" value={String(l.qty)} accessibilityLabel="Quantity"
                    onChangeText={v => { const n = parseInt(v.replace(/\D/g, ''), 10); if (!Number.isNaN(n)) setQty(i, n); }} />
                  <TouchableOpacity onPress={() => setQty(i, l.qty + 1)} style={st.stepBtn} accessibilityLabel="One more"><Text style={st.stepT}>+</Text></TouchableOpacity>
                </View>
              ) : <View style={st.qtyOne}><Text style={st.mute}>Qty 1</Text></View>}
              <View style={{ flex: 1 }} />
              <View>
                <Text style={[st.mute, { fontSize: 11, textAlign: 'right', marginBottom: 3 }]}>Selling Price (Incl. GST)</Text>
                <View style={[st.group, { height: 40, width: 140 }]}>
                  <Text style={[st.prefix, { paddingHorizontal: 10 }]}>₹</Text>
                  <TextInput style={[st.groupInput, { textAlign: 'right' }]} keyboardType="decimal-pad" defaultValue={String(l.price)}
                    onChangeText={v => setPrice(i, v)} accessibilityLabel="Selling price including GST" />
                </View>
              </View>
            </View>
          </View>))}

        {!lines.length && !hits.length && (
          <View style={st.empty}>
            <View style={st.emptyIcon}><FontIcon name="receipt" size={23} color={B.primary} /></View>
            <View style={{ flex: 1, minWidth: 0, marginLeft: 13 }}>
              <Text style={st.emptyT}>Your bill starts here</Text>
              <Text style={st.emptyS}>Search your stock or scan a product label.</Text>
              {phone && <BrowseBtn onPress={browse} style={{ marginTop: 8 }} />}
            </View>
            {!phone && <BrowseBtn onPress={browse} style={{ marginLeft: 13 }} />}
          </View>
        )}
      </View>
    </View>
  );

  const payCard = (
    <View style={st.card}>
      <View style={st.head}>
        <SectionIcon name="wallet2" />
        <View><Text style={st.kicker}>STEP 03</Text><Text style={st.h2}>Payment Method</Text></View>
      </View>
      <View style={[st.body, st.payGrid, { gap: phone ? 7 : 10 }]}>
        {PAYMENTS.map(([name, icon]) => {
          const on = pay === name;
          return (
            <Pressable key={name} onPress={() => setPay(name)} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={({ hovered }) => [st.pay, phone && st.payPhone, on ? st.payOn : hovered && { borderColor: B.primary }]}>
              <FontIcon name={icon} size={20} color={on ? B.primaryDark : B.muted} />
              <Text style={[st.payT, phone ? { marginTop: 6 } : { marginLeft: 8 }, on && { color: B.primaryDark }]}>{name}</Text>
              {on && <View style={st.payCheck}><TickMark size={10} color={B.onDark} /></View>}
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  const summary = (
    <View style={[st.summary, twoCol && { width: sumW }, web && twoCol && { position: 'sticky', top: 24 }]}>
      <View style={[st.sumHead, web && { backgroundImage: `linear-gradient(135deg, ${B.headA}, ${B.headB})` }]}>
        <View style={{ flex: 1 }}>
          <Text style={st.sumKicker}>OVERVIEW</Text>
          <Text style={st.sumTitle}>Bill Summary</Text>
        </View>
        {/* ✎: the GST type and the one GST % of this bill */}
        <Wiggle on={editTot} slow>
        <TouchableOpacity onPress={() => setEditTot(x => !x)} hitSlop={10} accessibilityLabel="Edit GST" style={[st.sumEdit, editTot && st.sumEditOn]}>
          {editTot ? <TickMark size={14} color={B.headB} thick={2.4} /> : <FontIcon name="pencil" size={17} color={B.onDark} />}
        </TouchableOpacity>
        </Wiggle>
        <FontIcon name="receipt" size={25} color={B.onDark} style={{ opacity: 0.85, marginLeft: 12 }} />
      </View>
      <View style={[st.sumBody, phone && { padding: 17 }]}>
        <View style={st.sumShop}>
          <FontIcon name="shop" size={15} color={B.primary} />
          {/* the shop and, under it, its GSTIN (Yamuna, 2026-12-15) */}
          <View style={{ flex: 1, marginLeft: 7, justifyContent: 'center' }}>
            <Text style={[st.sumShopT, { marginLeft: 0, flex: 0 }]} numberOfLines={1}>{shop.name}</Text>
            <Text style={[st.sumGstin, !shop.gstin && { color: WARN }]} numberOfLines={1}>{shop.gstin ? `GSTIN ${shop.gstin}` : 'GSTIN not set'}</Text>
          </View>
          {/* the bill date (today: the bill is saved with today's date) at the right of the shop (Yamuna, 2026-12-15) */}
          {/* editable always (Yamuna, 2026-12-15): tap = calendar; the bill and its number's FY take this date */}
          <TouchableOpacity onPress={() => setDateOpen(true)} accessibilityLabel="Change the bill date" style={{ alignItems: 'flex-end', marginLeft: 10 }}>
            <Text style={st.sumDateL}>Date</Text>
            <View style={st.sumDateBox}>
              <Text style={st.sumDate}>{fmtShowDate(parseDate(billDate) || new Date().toISOString())}</Text>
              <MiniCal />
            </View>
          </TouchableOpacity>
          <Calendar visible={dateOpen} dateOnly value={billDate} onPick={v => { setDateOpen(false); setBillDate(v); }} onClose={() => setDateOpen(false)} />
        </View>
        {editTot && (
          <View style={st.gstEdit}>
            <Text style={st.gstLabel}>GST Type</Text>
            <View style={st.pills}>
              <Pill text="CGST + SGST (same state)" on={!inter} onPress={() => setInter(false)} />
              <Pill text="IGST (other state)" on={inter} onPress={() => setInter(true)} />
            </View>
            <Text style={[st.gstLabel, { marginTop: 10 }]}>Common GST % (Sets Every Item)</Text>
            <GstPicker value={oneRate ?? billGst} onChange={setCommonGst} {...gstProps} />
          </View>
        )}
        {/* each item: its price without GST and its GST split (after any discount share) */}
        {!!totals.lines.length && (
          <View style={st.itemTax}>
            {totals.lines.map((l, i) => (
              <React.Fragment key={i}>
              {i > 0 && <View style={st.itemSep} />}
              {/* the item whose GST is being changed: a highlighted border that pulses; tap its GST button again to keep the % */}
              <EditGlow on={gstOpen === i} still={phone} style={st.itemTaxRow}>
                <View style={[st.row, { marginBottom: 2 }]}>
                  <Text style={[st.itemTaxName, { flex: 1, marginBottom: 0 }]} numberOfLines={1}>{l.name}{l.qty > 1 ? `  × ${l.qty}` : ''}</Text>
                  {/* this item's GST %: tap to change it for this item only */}
                  {/* while this item is being edited its GST button wiggles gently (tap it again to keep the %) */}
                  <Wiggle on={gstOpen === i} slow>
                  <TouchableOpacity onPress={() => setGstOpen(o => (o === i ? null : i))} hitSlop={8} style={[st.itemGst, gstOpen === i && st.itemGstOn]}
                    accessibilityLabel={`GST ${l.gst_rate} percent for ${l.name}, change`}>
                    <Text style={[st.itemGstT, gstOpen === i && { color: '#FFFFFF' }]}>GST {l.gst_rate}%</Text>
                    {gstOpen === i ? <View style={{ marginLeft: 8, width: 12, alignItems: 'center' }}><TickMark size={11} color="#FFFFFF" /></View>
                      : <FontIcon name="pencil" size={12} color={B.primaryDark} style={{ marginLeft: 6 }} />}
                  </TouchableOpacity>
                  </Wiggle>
                </View>
                {gstOpen === i && (
                  <View style={{ paddingVertical: 8 }}>
                    <Text style={[st.gstLabel, { fontSize: 11 }]}>GST % For This Item</Text>
                    <GstPicker value={l.gst_rate} onChange={g => setLineGst(i, g)} {...gstProps} />
                  </View>
                )}
                <ItemTax k="Price without GST" v={l.taxableValue} />
                {inter ? <ItemTax k={`IGST ${l.gst_rate}%`} v={split[i].tax} /> : (<>
                  <ItemTax k={`CGST ${r2(l.gst_rate / 2)}%`} v={split[i].cg} />
                  <ItemTax k={`SGST ${r2(l.gst_rate / 2)}%`} v={split[i].sg} />
                </>)}
                <ItemTax k="Price with GST" v={l.net} strong />
              </EditGlow>
              </React.Fragment>
            ))}
          </View>
        )}
        <View style={st.sumLines}>
          <SumLine k="Price without GST" v={sumTaxable} />
          {inter ? <SumLine k="IGST" pct={oneRate} v={sum('tax')} /> : (<>
            <SumLine k="CGST" pct={oneRate === undefined ? undefined : r2(oneRate / 2)} v={sum('cg')} />
            <SumLine k="SGST" pct={oneRate === undefined ? undefined : r2(oneRate / 2)} v={sum('sg')} />
          </>)}
          {!!sumRound && <SumLine k="Round off" v={sumRound} sign />}
        </View>
        <View style={[st.total, { marginHorizontal: phone ? -17 : -22, paddingHorizontal: phone ? 17 : 22 }]}>
          <View>
            <Text style={st.totalK}>Total</Text>
            <Text style={st.totalS}>Including GST</Text>
          </View>
          <Text style={st.totalV}>₹{money(totals.total)}</Text>
        </View>
        <View style={st.assure}>
          <FontIcon name="shield-check" size={16} color={B.primary} />
          <Text style={st.assureT}>Clear GST breakdown for every bill</Text>
        </View>
        {/* Save in the summary only when it is at the right (over 800 px); otherwise Save is in the fixed bar below the page */}
        {!bar && (
          <Animated.View pointerEvents={hasItems ? 'auto' : 'none'} style={{ overflow: 'hidden', opacity: saveIn,
            maxHeight: saveIn.interpolate({ inputRange: [0, 1], outputRange: [0, 80] }),
            }}>
            <Animated.View style={saveSlide}>
            <TouchableOpacity onPress={save} style={st.primary} accessibilityRole="button">
              <Text style={st.primaryT}>Save</Text>
              <FontIcon name="arrow-right" size={17} color={B.onDark} style={{ marginLeft: 8 }} />
            </TouchableOpacity>
            </Animated.View>
          </Animated.View>
        )}
      </View>
    </View>
  );

  return (
    <View style={[st.screen, web && { backgroundImage: `linear-gradient(180deg, ${B.soft} 0, ${B.canvas} 260px)` }]}>
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: phone ? 14 : width <= 1050 ? 24 : 32, paddingTop: phone ? 16 : 34, paddingBottom: 28 }}>
        <View style={{ width: '100%', maxWidth: 1176, alignSelf: 'center' }}>
          {!phone && (
            <View style={st.headingRow}>
              <View style={{ flex: 1 }}>
                <Text style={st.eyebrow}>FAST. ACCURATE. PROFESSIONAL.</Text>
                <Text style={st.headingCopy}>Everything you need for a clean, GST-ready invoice.</Text>
              </View>
            </View>
          )}
          <View style={twoCol ? { flexDirection: 'row', alignItems: 'flex-start', gap: width > 1050 ? 24 : 18 } : null}>
            <View style={[{ gap: phone ? 13 : 18 }, twoCol && { flex: 1, minWidth: 0 }]}>
              {shopCard}
              {buyerCard}
              {itemsCard}
              {payCard}
              {!twoCol && summary}
            </View>
            {twoCol && summary}
          </View>
          <View style={[st.footer, phone && { marginTop: 18 }]}>
            <FontIcon name="lock" size={13} color={B.muted} />
            <Text style={st.footerT}>The bill is saved only when you press Save.</Text>
          </View>
        </View>
      </ScrollView>

      {bar && barShown && (
        // fixed under the page (the page scrolls above it, the bar never moves): total incl. GST and Save.
        // It slides up from below the screen edge when the first item is added (keeps its own height: animating
        // the height broke the row layout on Android), then Save slides in from the right.
        <View style={{ overflow: 'hidden' }} pointerEvents={hasItems ? 'auto' : 'none'}>
        <Animated.View style={[st.mobileBar, !phone && { paddingHorizontal: 24 },
          { transform: [{ translateY: saveIn.interpolate({ inputRange: [0, 1], outputRange: [110, 0] }) }] }]}>
          {/* the total takes the room left, Save keeps its full size (never pushed off the screen) */}
          <View style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
            <Text style={st.mobileK} numberOfLines={1}>Total Incl. GST</Text>
            <Text style={st.mobileV} numberOfLines={1}>₹{money(totals.total)}</Text>
          </View>
          {/* fixed width: inside the animated bar Android otherwise stretched Save over the whole row */}
          <Animated.View style={[{ width: phone ? 150 : 190 }, saveSlide]}>
            <TouchableOpacity onPress={save} style={[st.primary, { marginTop: 0 }]} accessibilityRole="button">
              <Text style={st.primaryT}>Save</Text>
              <FontIcon name="arrow-right" size={17} color={B.onDark} style={{ marginLeft: 8 }} />
            </TouchableOpacity>
          </Animated.View>
        </Animated.View>
        </View>
      )}
      <OcrScanner visible={scan} only={['imei', 'imei2', 'serial']} anyOne noEdit onClose={() => setScan(false)} onResult={onScan} />
      <ItemInfo item={info} onClose={() => setInfo(null)} />
    </View>
  );
}

const BrowseBtn = ({ onPress, style }) => (
  <TouchableOpacity onPress={onPress} style={[st.row, style]}>
    <Text style={st.browse}>Browse stock</Text>
    <FontIcon name="arrow-right" size={15} color={B.primaryDark} style={{ marginLeft: 6 }} />
  </TouchableOpacity>
);
const SectionIcon = ({ name }) => (
  <View style={st.secIcon}><FontIcon name={name} size={20} color={B.primaryDark} /></View>
);
const Label = ({ text, req, small }) => (
  <View style={st.labelRow}>
    <Text style={st.label}>{titleCase(text)}</Text>
    {req && <Text style={[st.label, { color: B.primary, marginLeft: 4 }]}>*</Text>}
    {small && <Text style={st.labelSmall}>{titleCase(small)}</Text>}
  </View>
);
const SumLine = ({ k, pct, v, sign }) => (
  <View style={st.sumLine}>
    <Text style={st.sumK}>{titleCase(k)}{pct !== undefined && <Text style={st.sumPct}>  {pct}%</Text>}</Text>
    <Text style={st.sumV}>{v < 0 ? '−' : sign && v > 0 ? '+' : ''}₹{money(Math.abs(v))}</Text>
  </View>
);
// A tick and a cross drawn with lines, so they sit exactly in the middle of a round badge or button
// (the icon font is measured wider than it is drawn on Android, which pushed these marks to the left; 2026-12-15).
const TickMark = ({ size, color, thick = 2 }) => (
  <View style={{ width: size * 0.42, height: size * 0.8, marginTop: -size * 0.18, borderRightWidth: thick, borderBottomWidth: thick, borderColor: color, transform: [{ rotate: '45deg' }] }} />
);
const CrossMark = ({ size, color, thick = 2 }) => (
  <View style={{ width: size, height: size }}>
    {['45deg', '-45deg'].map(r => (
      <View key={r} style={{ position: 'absolute', left: -size * 0.1, top: (size - thick) / 2, width: size * 1.2, height: thick, borderRadius: thick, backgroundColor: color, transform: [{ rotate: r }] }} />
    ))}
  </View>
);
const ND = Platform.OS !== 'web';
// A block with a highlighted border that pulses while it is being edited (on); off = no border, no animation.
// The border is always there (clear when off) so nothing moves when it turns on.
// still: the border stays lit without pulsing (phone screens, Yamuna 2026-12-15)
function EditGlow({ on, still, style, children }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) { a.stopAnimation(); a.setValue(0); return undefined; }
    if (still) { a.stopAnimation(); a.setValue(1); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
      Animated.timing(a, { toValue: 0.25, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [on, still, a]);
  const borderColor = !on ? 'transparent' : still ? B.headA
    : a.interpolate({ inputRange: [0, 1], outputRange: ['rgba(0,115,94,0.25)', 'rgba(0,115,94,1)'] });
  return <Animated.View style={[st.glow, style, { borderColor }, on && { backgroundColor: '#F3FBF8' }]}>{children}</Animated.View>;
}   // native driver for the wiggle on the phone
// A chip that wiggles while the list is being edited (long press)
// slow: the gentle wiggle of the selected chip (Yamuna, 2026-12-15), with a short rest between wiggles
function Wiggle({ on, slow, children }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // off: ease back to straight (a plain setValue could leave a native-driven chip tilted where the loop stopped)
    if (!on) { Animated.timing(a, { toValue: 0, duration: 80, useNativeDriver: ND }).start(); return undefined; }
    const t = slow ? 2 : 1;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: 1, duration: 90 * t, useNativeDriver: ND }),
      Animated.timing(a, { toValue: -1, duration: 180 * t, useNativeDriver: ND }),
      Animated.timing(a, { toValue: 0, duration: 90 * t, useNativeDriver: ND }),
      ...(slow ? [Animated.delay(500)] : []),
    ]));
    loop.start();
    return () => loop.stop();
  }, [on, slow, a]);
  const rotate = a.interpolate({ inputRange: [-1, 1], outputRange: ['-4deg', '4deg'] });
  return <Animated.View style={{ transform: [{ rotate }] }}>{children}</Animated.View>;
}
// GST % chips (the saved list) and + ; used for the bill and for each item (Yamuna, 2026-12-15).
// Tap a chip = that %. + turns into a small box in the same row: the % typed (0 to MAX_GST) is selected at once and
// added to the list when the box is left. Long-press any chip: all chips wiggle with a red x at the top right
// (x = remove that % from the list, Yes/No); Done (or a tap on a chip) ends it.
function GstPicker({ value, onChange, list, onAdd, onRemove }) {
  const [own, setOwn] = useState(list.includes(value) ? null : String(value));
  const [edit, setEdit] = useState(false);
  const ownOn = own !== null && own !== '';
  const keepOwn = () => { const n = Number(own); if (ownOn && !Number.isNaN(n)) { onAdd(r2(n)); setOwn(null); } else if (own === '') setOwn(null); };
  return (
    <View style={[st.pills, { alignItems: 'center', gap: 4 }]}>
      {list.map(g => (
        <View key={g} style={st.chipWrap}>
          <Wiggle on={edit}>
            <Pill text={`${g}%`} on={value === g && !ownOn} onLongPress={() => setEdit(true)}
              onPress={() => { if (edit) { setEdit(false); return; } setOwn(null); onChange(g); }} />
          </Wiggle>
          {edit && (
            <TouchableOpacity onPress={() => onRemove(g)} hitSlop={8} style={st.chipX} accessibilityLabel={`Remove ${g} percent`}>
              <CrossMark size={8} color="#FFFFFF" />
            </TouchableOpacity>
          )}
        </View>
      ))}
      <View style={st.chipWrap}>
        {edit ? <Pill text="Done" on onPress={() => setEdit(false)} /> : own === null ? <Pill text="+" onPress={() => setOwn('')} onLongPress={() => setEdit(true)} /> : (
          <View style={[st.pill, st.ownBox, ownOn && st.pillOn]}>
            <TextInput style={st.ownInput} keyboardType="decimal-pad" value={own} autoFocus placeholder={`0-${MAX_GST}`}
              placeholderTextColor={B.muted} accessibilityLabel={`Own GST percent, 0 to ${MAX_GST}`}
              onBlur={keepOwn} onSubmitEditing={keepOwn}
              onChangeText={v => {
                const t = v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
                const n = Number(t);
                if (t !== '' && (Number.isNaN(n) || n > MAX_GST)) return;
                setOwn(t);
                if (t !== '' && !Number.isNaN(n)) onChange(r2(n));
              }} />
            <Text style={[st.pillT, ownOn && { color: B.primaryDark, fontWeight: '700' }]}>%</Text>
          </View>
        )}
      </View>
    </View>
  );
}
const ItemTax = ({ k, v, strong }) => (
  <View style={st.itemTaxLine}>
    <Text style={[st.itemTaxK, strong && { color: B.ink, fontWeight: '700' }]}>{titleCase(k)}</Text>
    <Text style={[st.itemTaxV, strong && { color: B.primaryDark }]}>₹{money(v)}</Text>
  </View>
);
const Pill = ({ text, on, onPress, onLongPress }) => (
  <TouchableOpacity onPress={onPress} onLongPress={onLongPress} delayLongPress={400} style={[st.pill, on && st.pillOn]} accessibilityState={{ selected: !!on }}>
    <Text style={[st.pillT, on && { color: B.primaryDark, fontWeight: '700' }]}>{text}</Text>
  </TouchableOpacity>
);

const shadow = { shadowColor: B.ink, shadowOpacity: 0.04, shadowRadius: 13, shadowOffset: { width: 0, height: 8 }, elevation: 1 };
const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: B.canvas },
  row: { flexDirection: 'row', alignItems: 'center' },
  headingRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 27 },
  eyebrow: { color: B.primaryDark, fontSize: 10, fontWeight: '800', letterSpacing: 1.8, marginBottom: 8 },
  headingCopy: { color: B.muted, fontSize: 14 },
  draft: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 13, borderWidth: 1, borderColor: B.line, borderRadius: 10, backgroundColor: B.surface },
  draftT: { color: B.muted, fontSize: 12 },
  card: { backgroundColor: B.surface, borderWidth: 1, borderColor: B.line, borderRadius: 16, overflow: 'hidden', ...shadow },
  shopCard: { paddingVertical: 16, paddingHorizontal: 18 },
  shopCardWide: { flexDirection: 'row', alignItems: 'center', gap: 24 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 18, paddingHorizontal: 18, paddingBottom: 14 },
  secIcon: { width: 41, height: 41, borderRadius: 11, backgroundColor: B.soft, alignItems: 'center', justifyContent: 'center' },
  kicker: { color: B.primary, fontSize: 9, fontWeight: '800', letterSpacing: 1.3, marginBottom: 2 },
  h2: { color: B.ink, fontSize: 16, fontWeight: '700', letterSpacing: -0.25 },
  meta: { marginLeft: 'auto', color: B.muted, fontSize: 11 },
  count: { marginLeft: 'auto', paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: B.canvas, color: B.muted, fontSize: 11, fontWeight: '600', overflow: 'hidden' },
  body: { paddingHorizontal: 18, paddingBottom: 18 },
  grid2: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  half: { flexGrow: 1, flexBasis: '40%', minWidth: 0 },
  labelRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 7, marginTop: 2 },
  label: { color: B.ink, fontSize: 13, fontWeight: '700' },
  labelSmall: { marginLeft: 'auto', color: B.muted, fontSize: 11 },
  input: { height: 46, borderWidth: 1, borderColor: B.line, borderRadius: 10, backgroundColor: B.surface, color: B.ink, paddingHorizontal: 13, fontSize: 14, marginBottom: 12 },
  group: { flexDirection: 'row', alignItems: 'center', height: 46, borderWidth: 1, borderColor: B.line, borderRadius: 10, overflow: 'hidden', backgroundColor: B.surface, marginBottom: 4 },
  prefix: { paddingHorizontal: 12, color: B.muted, fontSize: 14, borderRightWidth: 1, borderRightColor: B.line, height: '100%', textAlignVertical: 'center', lineHeight: 44 },
  groupInput: { flex: 1, minWidth: 0, height: '100%', paddingHorizontal: 12, paddingVertical: 0, color: B.ink, fontSize: 14 },
  repeat: { color: B.primary, fontSize: 12, fontWeight: '600', marginBottom: 8 },
  searchRow: { flexDirection: 'row', gap: 10 },
  searchWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 48, borderWidth: 1, borderColor: B.line, borderRadius: 10, backgroundColor: B.surface },
  searchInput: { flex: 1, minWidth: 0, height: '100%', paddingHorizontal: 10, paddingVertical: 0, color: B.ink, fontSize: 14 },
  scanBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minWidth: 84, paddingHorizontal: 12, borderWidth: 1, borderColor: B.primary, borderRadius: 10, backgroundColor: B.soft },
  scanT: { color: B.primaryDark, fontSize: 13, fontWeight: '700', marginLeft: 7 },
  hit: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderColor: B.line },
  hitPrice: { color: B.ink, fontWeight: '700', fontSize: 13, marginLeft: 8 },
  line: { paddingVertical: 12, borderBottomWidth: 1, borderColor: B.line },
  lineName: { color: B.ink, fontWeight: '700', fontSize: 14 },
  mute: { color: B.muted, fontSize: 12, marginTop: 2 },
  lineFoot: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: B.line, borderRadius: 10, height: 40, overflow: 'hidden', marginBottom: 4 },
  qtyOne: { height: 40, marginBottom: 4, justifyContent: 'center' },   // same height as the price box, so "Qty 1" sits level with it
  stepBtn: { width: 36, height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: B.canvas },
  stepT: { color: B.primaryDark, fontSize: 18, fontWeight: '700' },
  qty: { width: 48, height: '100%', paddingVertical: 0, textAlign: 'center', color: B.ink, fontSize: 14, borderLeftWidth: 1, borderRightWidth: 1, borderColor: B.line },
  empty: { flexDirection: 'row', alignItems: 'center', marginTop: 15, padding: 16, borderRadius: 11, backgroundColor: B.canvas },
  emptyIcon: { width: 45, height: 45, borderRadius: 10, backgroundColor: B.surface, borderWidth: 1, borderColor: B.line, alignItems: 'center', justifyContent: 'center' },
  emptyT: { color: B.ink, fontSize: 14, fontWeight: '700' },
  emptyS: { color: B.muted, fontSize: 12, marginTop: 3 },
  browse: { color: B.primaryDark, fontSize: 13, fontWeight: '700' },
  payGrid: { flexDirection: 'row' },
  pay: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 49, borderWidth: 1, borderColor: B.line, borderRadius: 10, backgroundColor: B.surface },
  payPhone: { flexDirection: 'column', minHeight: 65 },
  payOn: { borderColor: B.primary, borderWidth: 2, backgroundColor: B.soft },
  payT: { color: B.muted, fontSize: 13, fontWeight: '600' },
  payCheck: { position: 'absolute', top: 6, right: 6, width: 18, height: 18, borderRadius: 9, backgroundColor: B.primary, alignItems: 'center', justifyContent: 'center' },
  summary: { backgroundColor: B.surface, borderWidth: 1, borderColor: B.line, borderRadius: 16, overflow: 'hidden', ...shadow, shadowOpacity: 0.09 },
  sumHead: { flexDirection: 'row', alignItems: 'center', padding: 21, backgroundColor: B.headA },   // lighter teal (was navy, Yamuna 2026-12-15: too dark)
  sumKicker: { color: B.onDark, opacity: 0.72, fontSize: 9, letterSpacing: 1.5, marginBottom: 4 },
  sumTitle: { color: B.onDark, fontSize: 19, fontWeight: '700', letterSpacing: -0.4 },
  sumEditOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF', borderWidth: 2 },   // the open ✓: white, stands out on the teal
  sumEdit: { width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(246,251,249,0.35)', alignItems: 'center', justifyContent: 'center' },
  sumBody: { padding: 22, paddingTop: 18 },
  sumShop: { flexDirection: 'row', alignItems: 'center', paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: B.line },
  sumDateL: { color: B.muted, fontSize: 12 },
  sumDate: { color: B.ink, fontSize: 13, fontWeight: '700' },
  sumDateBox: { flexDirection: 'row', alignItems: 'center', marginTop: 3, borderWidth: 1, borderColor: B.line, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  miniCal: { width: 12, height: 12, borderWidth: 1.3, borderColor: B.headA, borderRadius: 2.5, marginLeft: 6, overflow: 'hidden' },
  miniCalTop: { height: 3, backgroundColor: B.headA },
  sumShopT: { color: B.muted, fontSize: 12, marginLeft: 7, flex: 1 },
  gstEdit: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: B.line },
  gstLabel: { color: B.ink, fontSize: 12, fontWeight: '700', marginBottom: 7 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  pill: { paddingVertical: 6, paddingHorizontal: 11, borderRadius: 8, borderWidth: 1, borderColor: B.line, backgroundColor: B.surface },
  pillOn: { borderColor: B.primary, backgroundColor: B.soft },
  pillT: { color: B.muted, fontSize: 12 },
  chipWrap: { paddingTop: 8, paddingRight: 8 },   // room for the red x at the top right corner
  chipX: { position: 'absolute', top: 0, right: 0, width: 18, height: 18, borderRadius: 9, backgroundColor: WARN, alignItems: 'center', justifyContent: 'center' },
  ownBox: { flexDirection: 'row', alignItems: 'center', paddingVertical: 0, height: 31, paddingLeft: 6 },
  ownInput: { width: 44, height: '100%', paddingVertical: 0, paddingHorizontal: 2, textAlign: 'right', color: B.ink, fontSize: 12, fontWeight: '700' },
  sumLines: { paddingVertical: 17, gap: 13 },
  sumLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemTax: { paddingTop: 12, borderBottomWidth: 1, borderBottomColor: B.line },
  itemTaxRow: { paddingVertical: 10, gap: 4 },
  glow: { borderWidth: 2, borderRadius: 12, marginHorizontal: -10, paddingHorizontal: 8 },   // content stays in line (-10 + 2 + 8 = 0)
  itemSep: { height: 1, backgroundColor: B.line },
  sumGstin: { color: B.muted, fontSize: 11, marginTop: 2 },
  itemTaxName: { color: B.ink, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  itemTaxLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemTaxK: { color: B.muted, fontSize: 12 },
  itemGst: { flexDirection: 'row', alignItems: 'center', marginLeft: 10, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 8, borderWidth: 1, borderColor: B.line, backgroundColor: B.surface },
  itemGstOn: { backgroundColor: B.headA, borderColor: B.headB },   // the open "GST 18% ✓": filled teal, white text
  itemGstT: { color: B.primaryDark, fontSize: 12, fontWeight: '700' },
  itemTaxV: { color: B.ink, fontSize: 12, fontWeight: '600' },
  sumK: { color: B.muted, fontSize: 13 },
  sumPct: { color: B.primaryDark, fontSize: 11 },
  sumV: { color: B.ink, fontSize: 13, fontWeight: '700' },
  total: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 16, backgroundColor: B.soft, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#C2E6DA' },
  totalK: { color: B.ink, fontSize: 15, fontWeight: '800' },
  totalS: { color: B.muted, fontSize: 11, marginTop: 2 },
  totalV: { color: B.primaryDark, fontSize: 25, fontWeight: '800', letterSpacing: -0.8 },
  assure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginVertical: 15 },
  assureT: { color: B.muted, fontSize: 11, marginLeft: 6 },
  primary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 10, backgroundColor: B.primary, paddingHorizontal: 18 },
  primaryT: { color: B.onDark, fontSize: 15, fontWeight: '800' },
  footer: { flexDirection: 'row', alignItems: 'center', marginTop: 24 },
  footerT: { color: B.muted, fontSize: 11, marginLeft: 6 },
  mobileBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 10, paddingHorizontal: 15, backgroundColor: B.surface, borderTopWidth: 1, borderTopColor: B.line, elevation: 8,
    shadowColor: B.ink, shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: -8 } },
  mobileK: { color: B.muted, fontSize: 11 },
  mobileV: { color: B.ink, fontSize: 21, fontWeight: '800', letterSpacing: -0.5, marginTop: 1 },
});
