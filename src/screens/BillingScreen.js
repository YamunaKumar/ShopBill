import React, { useMemo, useState } from 'react';
import { ScrollView, Text, View, TextInput, Switch, Alert, TouchableOpacity } from 'react-native';
import { db, createInvoice } from '../db';
import { calc, money, printInvoice, shareInvoicePdf } from '../invoice';
import Scanner from '../Scanner';
import ShopPicker from '../ShopPicker';
import { useShop } from '../useShop';
import { catLabel, isUnit } from '../catalog';
import { TrashIcon } from '../ImportGroup';
import ItemInfo from '../ItemInfo';
import { Btn, Card, Chip, Field, H, ScanIconButton, s, C } from '../ui';

const emptyCust = { name: '', mobile: '', address: '', gstin: '' };

export default function BillingScreen() {
  const { shops, activeId, shop, pick, reload } = useShop();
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

  const totals = useMemo(() => calc(lines.map(l => ({ ...l.inv, qty: l.qty, price: l.price })), dType, dVal, inter), [lines, dType, dVal, inter]);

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
  };
  const addItem = inv => {
    setLines(ls => {
      const ex = ls.find(l => l.inv.id === inv.id);
      if (ex) {
        if (inv.imei || ex.qty >= inv.qty) { Alert.alert('Already added', inv.imei ? 'This IMEI is already on the bill.' : 'No more stock available.'); return ls; }
        return ls.map(l => (l === ex ? { ...l, qty: l.qty + 1 } : l));
      }
      return [...ls, { inv, qty: 1, price: inv.price }];
    });
    setQ(''); setHits([]);
  };
  const onScan = async code => {
    setScan(false);
    const d = await db();
    const inv = await d.getFirstAsync("SELECT * FROM inventory WHERE status='in_stock' AND qty>0 AND (imei=? OR imei2=? OR serial=?)", [code, code, code]);
    inv ? addItem(inv) : Alert.alert('Not in stock', `Nothing in stock matches ${code}. Add it under Stock first.`);
  };
  // accessories only: quantity is limited to what is in stock (phones are always 1)
  const setQty = (i, q) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, qty: Math.max(1, Math.min(l.inv.qty, q)) } : l)));
  // trash on a bill line: asks first, like every delete
  const removeLine = i => Alert.alert('Delete item', 'Are you sure you want to delete this item from the bill?', [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: () => setLines(ls => ls.filter((_, k) => k !== i)) },
  ]);
  const setPrice = (i, v) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, price: Number(v) || 0 } : l)));

  const reset = () => { setCust(emptyCust); setRepeat(null); setLines([]); setDVal(''); setInter(false); setPay('Cash'); };

  const save = async () => {
    if (!cust.name.trim() || cust.mobile.length !== 10) return Alert.alert('Buyer details needed', 'Enter the buyer name and a 10-digit mobile number.');
    if (!lines.length) return Alert.alert('Add at least one item to the bill');
    if (!shop.gstin) return Alert.alert('Shop GST number missing', 'Add a GST number for this shop under Shop before billing.');
    if (lines.some(l => !(Number(l.price) > 0))) return Alert.alert('Price missing', 'An item has no selling price. Enter the price on that line.');
    try {
      const id = await createInvoice({ shop, customer: cust, lines, discountType: dType, discountVal: dVal, interState: inter, payMode: pay });
      Alert.alert('Invoice saved', 'What would you like to do?', [
        { text: 'Print', onPress: () => printInvoice(id) },
        { text: 'Share PDF', onPress: () => shareInvoicePdf(id) },
        { text: 'Done' },
      ]);
      reset(); reload();
    } catch (e) { Alert.alert('Could not save invoice', String(e.message)); }
  };

  if (!shop) return null;
  return (
    <ScrollView style={s.screen} keyboardShouldPersistTaps="handled">
      <ShopPicker shops={shops} activeId={activeId} shop={shop} onPick={pick} />
      <H>Buyer</H>
      <Card>
        <Field label={<>Mobile number <Text style={{ color: C.warn }}>*</Text></>} value={cust.mobile} onChangeText={onMobile} keyboardType="number-pad" />
        {repeat !== null && <Text style={{ color: C.main, marginBottom: 8 }}>Repeat buyer · {repeat} item(s) bought before</Text>}
        <Field label={<>Name <Text style={{ color: C.warn }}>*</Text></>} value={cust.name} onChangeText={v => setCust({ ...cust, name: v })} />
        <Field label="Address" value={cust.address} onChangeText={v => setCust({ ...cust, address: v })} multiline />
      </Card>

      <H>Items</H>
      <Card>
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1, marginRight: 8 }]} placeholder="Search model, accessory, brand, IMEI or serial" value={q} onChangeText={search} />
          <ScanIconButton onPress={() => setScan(true)} />
        </View>
        {hits.map(h => (
          <TouchableOpacity key={h.id} onPress={() => addItem(h)} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: C.line }}>
            <Text style={{ color: C.ink }}>{h.name}</Text>
            <Text style={s.mute}>{[h.category === 'accessory' ? h.subcategory : isUnit(h.category) ? '' : h.category, h.color, h.storage, h.ram].filter(Boolean).join(' · ')}{h.color || h.ram || h.storage || h.category === 'accessory' ? ' · ' : ''}{h.imei ? `IMEI ${h.imei}${h.imei2 ? ` / ${h.imei2}` : ''}` : h.category === 'tv' && h.serial ? `TV · S/N ${h.serial}` : `${h.qty} in stock`} · {money(h.price)}</Text>
          </TouchableOpacity>))}
        {lines.map((l, i) => (
          <View key={l.inv.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line }}>
            {/* name, and the trash at the top right: take the item off this bill */}
            <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              {/* tap the name: the item's details */}
              <TouchableOpacity onPress={() => setInfo(l.inv)} style={{ flex: 1 }}>
                <Text style={{ fontWeight: '600', color: C.ink }}>{l.inv.name}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => removeLine(i)} accessibilityLabel="Delete this item" hitSlop={10} style={{ paddingLeft: 10 }}>
                <TrashIcon color={C.warn} size={20} />
              </TouchableOpacity>
            </View>
            {!isUnit(l.inv.category) && <Text style={s.mute}>{l.inv.subcategory || catLabel(l.inv.category)} · {l.inv.qty} in stock</Text>}
            {!!l.inv.imei && <Text style={s.mute}>IMEI {l.inv.imei}{l.inv.imei2 ? ` / ${l.inv.imei2}` : ''}{l.inv.serial ? ` · S/N ${l.inv.serial}` : ''}</Text>}
            {!l.inv.imei && !!l.inv.serial && <Text style={s.mute}>{l.inv.category === 'tv' ? 'TV · ' : ''}S/N {l.inv.serial}</Text>}
            <View style={[s.row, { marginTop: 6 }]}>
              {!isUnit(l.inv.category) ? (
                <View style={s.row}>
                  <Btn title="-" kind="ghost" onPress={() => setQty(i, l.qty - 1)} style={{ paddingVertical: 4, paddingHorizontal: 12 }} />
                  <TextInput style={[s.input, { width: 54, marginHorizontal: 6, paddingVertical: 4, textAlign: 'center' }]} keyboardType="number-pad"
                    value={String(l.qty)} onChangeText={v => { const n = parseInt(v.replace(/\D/g, ''), 10); if (!Number.isNaN(n)) setQty(i, n); }} />
                  <Btn title="+" kind="ghost" onPress={() => setQty(i, l.qty + 1)} style={{ paddingVertical: 4, paddingHorizontal: 12 }} />
                  <Text style={[s.mute, { marginLeft: 6 }]}>× price</Text>
                </View>
              ) : <Text style={s.mute}>Qty 1 × price</Text>}
              <TextInput style={[s.input, { width: 110, marginLeft: 8, paddingVertical: 4 }]} keyboardType="decimal-pad"
                defaultValue={String(l.price)} onChangeText={v => setPrice(i, v)} />
            </View>
          </View>))}
        {!lines.length && <Text style={[s.mute, { marginTop: 8 }]}>No items yet. Scan the box or search above.</Text>}
      </Card>

      <H>Payment</H>
      <Card>
        <View style={s.row}>
          {['Cash', 'UPI', 'Card', 'Finance'].map(p => <Chip key={p} title={p} on={pay === p} onPress={() => setPay(p)} />)}
        </View>
        <View style={[s.row, { marginTop: 12 }]}>
          <Switch value={inter} onValueChange={setInter} trackColor={{ true: C.main }} />
          <Text style={{ marginLeft: 8, color: C.ink }}>Buyer is in another state (IGST)</Text>
        </View>
      </Card>

      <Card style={{ backgroundColor: C.mainSoft }}>
        <Text style={s.mute}>Gross {money(totals.gross)}</Text>
        <Text style={s.mute}>Taxable {money(totals.taxable)} · {inter ? `IGST ${money(totals.igst)}` : `CGST ${money(totals.cgst)} + SGST ${money(totals.sgst)}`}</Text>
        <Text style={{ fontSize: 24, fontWeight: '700', color: C.ink, marginTop: 4 }}>Rs. {money(totals.total)}</Text>
      </Card>
      <Btn title="Save invoice" onPress={save} style={{ marginBottom: 40 }} />
      <Scanner visible={scan} onClose={() => setScan(false)} onScan={onScan} hint="Scan the IMEI or serial barcode on the box" />
      <ItemInfo item={info} onClose={() => setInfo(null)} />
    </ScrollView>
  );
}
