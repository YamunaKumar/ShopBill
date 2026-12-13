import React, { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { db, createInvoice } from '../db';
import { calc, money, printInvoice, shareInvoicePdf } from '../invoice';
import OcrScanner from '../OcrScanner';
import ShopPicker from '../ShopPicker';
import { useShop } from '../useShop';
import { catLabel, isUnit, isUnitItem } from '../catalog';
import { TrashIcon } from '../ImportGroup';
import ItemInfo from '../ItemInfo';
import { ClearX, cleanAmount, C } from '../ui';
import { logAct } from '../activityLog';
import FontIcon from '../FontIcon';

// New bill in Yamuna's design "shopbill-billing" (2026-12-13): cards Shop details, STEP 01 Buyer details,
// STEP 02 Items, STEP 03 Payment method, and the Bill summary (dark header, price before GST, CGST/SGST or IGST,
// Total, Save). Computer (over 800 px): the summary at the right; phone (under 600 px): a bar at the bottom with the
// total and Save. Everything the bill did before stays: shop choice, repeat buyer by mobile, search and label scan,
// qty (accessories) and selling price per line, one GST % for the bill and CGST+SGST / IGST (✎ on Bill summary).
const B = {
  canvas: '#F2F9F7', surface: '#FFFFFF', ink: '#0A262C', muted: '#5B6D6E', line: '#D8E4E1',
  primary: '#00735E', primaryDark: '#00433F', soft: '#DBF6ED', navy: '#052834', onDark: '#F6FBF9',
};
const web = Platform.OS === 'web';

const emptyCust = { name: '', mobile: '', address: '', gstin: '' };
const GST_CHOICES = [0, 5, 12, 18, 28];
const PAYMENTS = [['Cash', 'cash'], ['UPI', 'phone'], ['Card', 'credit-card'], ['Finance', 'cash-coin']];
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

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
  const [scan, setScan] = useState(false);

  // GST is added on top of the selling price (Yamuna, 2026-12-11): a line's billed price is its selling price + its GST %.
  // The bill is saved with that GST-included price and the GST %, so the printed invoice shows the selling price as the
  // taxable value with CGST + SGST (or IGST) on top, and older bills (saved GST-included) print as before.
  // One GST % for the whole bill (Yamuna, 2026-12-11: not per item), changed with ✎ on the Bill summary.
  const [billGst, setBillGst] = useState(18);
  const withGst = l => r2((Number(l.price) || 0) * (1 + billGst / 100));
  const billLines = lines.map(l => ({ inv: { ...l.inv, gst_rate: billGst }, qty: l.qty, price: withGst(l) }));
  const totals = useMemo(() => calc(billLines.map(l => ({ ...l.inv, qty: l.qty, price: l.price })), dType, dVal, inter), [lines, dType, dVal, inter, billGst]); // eslint-disable-line react-hooks/exhaustive-deps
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
      // price: the selling price (before GST); GST is the bill's GST %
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
    { text: 'Yes', style: 'destructive', onPress: () => setLines(ls => ls.filter((_, k) => k !== i)) },
  ]);
  // "37,499" is 37499 (commas dropped), not 0
  const setPrice = (i, v) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, price: Number(cleanAmount(v)) || 0 } : l)));

  const reset = () => { setCust(emptyCust); setRepeat(null); setLines([]); setDVal(''); setInter(false); setPay('Cash'); setEditTot(false); setBillGst(18); };

  const save = async () => {
    if (!cust.name.trim() || cust.mobile.length !== 10) return Alert.alert('Buyer details needed', 'Enter the buyer name and a 10-digit mobile number.');
    if (!lines.length) return Alert.alert('Add at least one item to the bill');
    if (!shop.gstin) return Alert.alert('Shop GST number missing', 'Add a GST number for this shop under Shop before billing.');
    if (lines.some(l => !(Number(l.price) > 0))) return Alert.alert('Price missing', 'An item has no selling price. Enter the price on that line.');
    try {
      const id = await createInvoice({ shop, customer: cust, lines: billLines, discountType: dType, discountVal: dVal, interState: inter, payMode: pay });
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
          <View><Text style={st.kicker}>BILLING FROM</Text><Text style={st.h2}>Shop details</Text></View>
        </View>
      )}
      <View style={{ flex: width > 1050 || (width <= 800 && !phone) ? 0.9 : undefined, minWidth: phone ? undefined : 230 }}>
        <ShopPicker shops={shops} activeId={activeId} shop={shop} onPick={pick} label="Select shop" />
      </View>
    </View>
  );

  const buyerCard = (
    <View style={st.card}>
      <View style={st.head}>
        <SectionIcon name="person" />
        <View><Text style={st.kicker}>STEP 01</Text><Text style={st.h2}>Buyer details</Text></View>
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
                <TrashIcon color={C.warn} size={20} />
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
              ) : <Text style={st.mute}>Qty 1</Text>}
              <View style={{ flex: 1 }} />
              <View>
                <Text style={[st.mute, { fontSize: 11, textAlign: 'right', marginBottom: 3 }]}>Selling price (before GST)</Text>
                <View style={[st.group, { height: 40, width: 140 }]}>
                  <Text style={[st.prefix, { paddingHorizontal: 10 }]}>₹</Text>
                  <TextInput style={[st.groupInput, { textAlign: 'right' }]} keyboardType="decimal-pad" defaultValue={String(l.price)}
                    onChangeText={v => setPrice(i, v)} accessibilityLabel="Selling price before GST" />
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
        <View><Text style={st.kicker}>STEP 03</Text><Text style={st.h2}>Payment method</Text></View>
      </View>
      <View style={[st.body, st.payGrid, { gap: phone ? 7 : 10 }]}>
        {PAYMENTS.map(([name, icon]) => {
          const on = pay === name;
          return (
            <Pressable key={name} onPress={() => setPay(name)} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={({ hovered }) => [st.pay, phone && st.payPhone, on ? st.payOn : hovered && { borderColor: B.primary }]}>
              <FontIcon name={icon} size={20} color={on ? B.primaryDark : B.muted} />
              <Text style={[st.payT, phone ? { marginTop: 6 } : { marginLeft: 8 }, on && { color: B.primaryDark }]}>{name}</Text>
              {on && <View style={st.payCheck}><FontIcon name="check" size={12} color={B.onDark} /></View>}
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  const summary = (
    <View style={[st.summary, twoCol && { width: sumW }, web && twoCol && { position: 'sticky', top: 24 }]}>
      <View style={[st.sumHead, web && { backgroundImage: `linear-gradient(135deg, ${B.navy}, ${B.primaryDark})` }]}>
        <View style={{ flex: 1 }}>
          <Text style={st.sumKicker}>OVERVIEW</Text>
          <Text style={st.sumTitle}>Bill summary</Text>
        </View>
        {/* ✎: the GST type and the one GST % of this bill */}
        <TouchableOpacity onPress={() => setEditTot(x => !x)} hitSlop={10} accessibilityLabel="Edit GST" style={st.sumEdit}>
          <FontIcon name={editTot ? 'check' : 'pencil'} size={17} color={B.onDark} />
        </TouchableOpacity>
        <FontIcon name="receipt" size={25} color={B.onDark} style={{ opacity: 0.85, marginLeft: 12 }} />
      </View>
      <View style={[st.sumBody, phone && { padding: 17 }]}>
        <View style={st.sumShop}>
          <FontIcon name="shop" size={15} color={B.primary} />
          <Text style={st.sumShopT} numberOfLines={1}>{shop.name}</Text>
        </View>
        {editTot && (
          <View style={st.gstEdit}>
            <Text style={st.gstLabel}>GST type</Text>
            <View style={st.pills}>
              <Pill text="CGST + SGST (same state)" on={!inter} onPress={() => setInter(false)} />
              <Pill text="IGST (other state)" on={inter} onPress={() => setInter(true)} />
            </View>
            <Text style={[st.gstLabel, { marginTop: 10 }]}>GST % for this bill</Text>
            <View style={st.pills}>
              {GST_CHOICES.map(g => <Pill key={g} text={`${g}%`} on={billGst === g} onPress={() => setBillGst(g)} />)}
            </View>
          </View>
        )}
        <View style={st.sumLines}>
          <SumLine k="Price before GST" v={totals.taxable} />
          {inter ? <SumLine k="IGST" pct={billGst} v={totals.igst} /> : (<>
            <SumLine k="CGST" pct={billGst / 2} v={totals.cgst} />
            <SumLine k="SGST" pct={billGst / 2} v={totals.sgst} />
          </>)}
          {!!totals.roundOff && <SumLine k="Round off" v={totals.roundOff} sign />}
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
          <TouchableOpacity onPress={save} style={st.primary} accessibilityRole="button">
            <Text style={st.primaryT}>Save</Text>
            <FontIcon name="arrow-right" size={17} color={B.onDark} style={{ marginLeft: 8 }} />
          </TouchableOpacity>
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
              <View style={st.draft}>
                <FontIcon name="file-earmark-text" size={17} color={B.primary} />
                <Text style={st.draftT}>Draft bill</Text>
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

      {bar && (
        // fixed under the page (the page scrolls above it, the bar never moves): total incl. GST and Save
        <View style={[st.mobileBar, !phone && { paddingHorizontal: 24 }]}>
          <View>
            <Text style={st.mobileK}>Total incl. GST</Text>
            <Text style={st.mobileV}>₹{money(totals.total)}</Text>
          </View>
          <TouchableOpacity onPress={save} style={[st.primary, { minWidth: phone ? 125 : 180, marginTop: 0 }]} accessibilityRole="button">
            <Text style={st.primaryT}>Save</Text>
            <FontIcon name="arrow-right" size={17} color={B.onDark} style={{ marginLeft: 8 }} />
          </TouchableOpacity>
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
    <Text style={st.label}>{text}</Text>
    {req && <Text style={[st.label, { color: B.primary, marginLeft: 4 }]}>*</Text>}
    {small && <Text style={st.labelSmall}>{small}</Text>}
  </View>
);
const SumLine = ({ k, pct, v, sign }) => (
  <View style={st.sumLine}>
    <Text style={st.sumK}>{k}{pct !== undefined && <Text style={st.sumPct}>  {pct}%</Text>}</Text>
    <Text style={st.sumV}>{v < 0 ? '−' : sign && v > 0 ? '+' : ''}₹{money(Math.abs(v))}</Text>
  </View>
);
const Pill = ({ text, on, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[st.pill, on && st.pillOn]} accessibilityState={{ selected: !!on }}>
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
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: B.line, borderRadius: 10, height: 40, overflow: 'hidden' },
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
  payCheck: { position: 'absolute', top: 4, right: 4, width: 17, height: 17, borderRadius: 9, backgroundColor: B.primary, alignItems: 'center', justifyContent: 'center' },
  summary: { backgroundColor: B.surface, borderWidth: 1, borderColor: B.line, borderRadius: 16, overflow: 'hidden', ...shadow, shadowOpacity: 0.09 },
  sumHead: { flexDirection: 'row', alignItems: 'center', padding: 21, backgroundColor: B.navy },
  sumKicker: { color: B.onDark, opacity: 0.72, fontSize: 9, letterSpacing: 1.5, marginBottom: 4 },
  sumTitle: { color: B.onDark, fontSize: 19, fontWeight: '700', letterSpacing: -0.4 },
  sumEdit: { width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(246,251,249,0.35)', alignItems: 'center', justifyContent: 'center' },
  sumBody: { padding: 22, paddingTop: 18 },
  sumShop: { flexDirection: 'row', alignItems: 'center', paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: B.line },
  sumShopT: { color: B.muted, fontSize: 12, marginLeft: 7, flex: 1 },
  gstEdit: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: B.line },
  gstLabel: { color: B.ink, fontSize: 12, fontWeight: '700', marginBottom: 7 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  pill: { paddingVertical: 6, paddingHorizontal: 11, borderRadius: 8, borderWidth: 1, borderColor: B.line, backgroundColor: B.surface },
  pillOn: { borderColor: B.primary, backgroundColor: B.soft },
  pillT: { color: B.muted, fontSize: 12 },
  sumLines: { paddingVertical: 17, gap: 13 },
  sumLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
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
