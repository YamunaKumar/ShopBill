import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, createPurchase } from '../db';
import { fmtInput, fmtShow, parseInput } from '../dt';
import { money } from '../invoice';
import { CATEGORIES, DEFAULT_SUB, RAM_OPTIONS, STORAGE_OPTIONS, SUBCATS } from '../catalog';
import Scanner from '../Scanner';
import ShopPicker from '../ShopPicker';
import { useShop } from '../useShop';
import { Btn, Card, Chip, DateTimeField, Field, H, Segmented, s, C } from '../ui';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const blankLine = { category: 'phone', subcategory: DEFAULT_SUB, name: '', brand: '', color: '', storage: '', ram: '', imei: '', imei2: '', serial: '',
  hsn: '85171300', gst_rate: '18', rate: '', price: '', qty: '1' };
const blankHead = { supplierName: '', gstin: '', address: '', phone: '', invoiceNo: '', irn: '', total: '' };

// Supplier (purchase) invoices. The purchase date is the main date of the invoice and becomes the purchase date of every stock item.
export default function PurchaseScreen() {
  const { shops, activeId, shop, pick } = useShop();
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const [lines, setLines] = useState([]);
  const [adding, setAdding] = useState(false);
  const [h, setH] = useState(blankHead);
  const [pdate, setPdate] = useState(fmtInput());
  const [rows, setRows] = useState([]);
  const [ln, setLn] = useState(blankLine);
  const [scan, setScan] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const d = await db();
    setList(await d.getAllAsync(
      `SELECT p.*, s.name AS sname, s.gstin AS sgstin, sh.name AS shop_name FROM purchases p
       LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN shops sh ON sh.id=p.shop_id ORDER BY p.purchase_date DESC, p.id DESC LIMIT 200`));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggle = async p => {
    if (open === p.id) return setOpen(null);
    const d = await db();
    setLines(await d.getAllAsync('SELECT * FROM purchase_lines WHERE purchase_id=? ORDER BY id', [p.id]));
    setOpen(p.id);
  };

  // the supplier GSTIN identifies the supplier: fill the rest in for a known one
  const onGstin = async v => {
    const g = v.toUpperCase().replace(/\s/g, '').slice(0, 15);
    setH(x => ({ ...x, gstin: g }));
    if (g.length === 15) {
      const d = await db();
      const sup = await d.getFirstAsync('SELECT * FROM suppliers WHERE gstin=?', [g]);
      if (sup) setH(x => ({ ...x, gstin: g, supplierName: sup.name || '', address: sup.address || '', phone: sup.phone || '' }));
    }
  };

  const setHead = k => v => setH(x => ({ ...x, [k]: v }));
  const setL = k => v => setLn(x => ({ ...x, [k]: v }));
  const isPhone = ln.category === 'phone';
  const switchCat = c => setLn(x => (c === 'accessory'
    ? { ...x, category: c, imei: '', imei2: '', serial: '', ram: '', storage: '', hsn: '8518' }
    : { ...x, category: c, qty: '1', hsn: '85171300' }));

  const shopGst = shop && shop.gstin;
  const inter = !!(shopGst && h.gstin.length >= 2 && h.gstin.slice(0, 2) !== shopGst.slice(0, 2));
  const totals = useMemo(() => {
    let gross = 0, taxable = 0;
    for (const r of rows) { const net = r.rate * r.qty; gross += net; taxable += net / (1 + r.gst_rate / 100); }
    const total = Math.round(gross), tax = gross - taxable;
    return { gross, taxable, tax, total, round: total - gross };
  }, [rows]);

  const addLine = () => {
    const rate = Number(ln.rate), qty = isPhone ? 1 : parseInt(ln.qty, 10);
    if (!ln.name.trim()) return Alert.alert(isPhone ? 'Enter the model name' : 'Enter the item name');
    if (!(rate > 0)) return Alert.alert('Enter the rate (including tax) from the invoice');
    if (!(qty >= 1)) return Alert.alert('Quantity must be 1 or more');
    const i1 = ln.imei.trim(), i2 = ln.imei2.trim();
    if (isPhone && !i1) return Alert.alert('Enter IMEI 1', 'Phones are tracked by IMEI. On the supplier invoice it is usually printed as "Batch".');
    if (i1 && i1 === i2) return Alert.alert('IMEI 1 and IMEI 2 are the same');
    const taken = rows.find(r => r.category === 'phone' && [i1, i2].filter(Boolean).some(x => x === r.imei || x === r.imei2));
    if (taken) return Alert.alert('IMEI already on this invoice', taken.name);
    setRows(r => [...r, { ...ln, name: ln.name.trim(), rate, qty, imei: i1, imei2: i2, gst_rate: Number(ln.gst_rate) || 0, price: Number(ln.price) || 0 }]);
    setLn({ ...blankLine, category: ln.category, subcategory: ln.subcategory, hsn: ln.hsn, gst_rate: ln.gst_rate });
  };

  const reset = () => { setH(blankHead); setRows([]); setLn(blankLine); setPdate(fmtInput()); setAdding(false); };

  const save = async () => {
    if (saving) return;
    if (!shop) return Alert.alert('Choose a shop');
    if (!shop.gstin) return Alert.alert('Shop GST number missing', 'Add a GST number for this shop under Shop before entering supplier invoices.');
    const iso = parseInput(pdate);
    if (!iso) return Alert.alert('Check the purchase date', 'Use the format YYYY-MM-DD HH:mm, for example 2026-11-30 14:30.');
    if (!h.supplierName.trim()) return Alert.alert('Enter the supplier name');
    if (!GSTIN.test(h.gstin)) return Alert.alert('Check the supplier GST number', 'It should be 15 characters, like 33ABCDE1234F1Z5.');
    if (!h.invoiceNo.trim()) return Alert.alert('Enter the supplier invoice number');
    if (!rows.length) return Alert.alert('Add at least one item');
    setSaving(true);
    try {
      await createPurchase({
        shop, supplier: { name: h.supplierName.trim(), gstin: h.gstin, address: h.address, phone: h.phone },
        invoiceNo: h.invoiceNo.trim(), irn: h.irn.trim(), purchaseDate: iso, invoiceTotal: Number(h.total) || 0, lines: rows,
      });
      reset(); await load();
      Alert.alert('Supplier invoice saved', 'The items were added to stock. Set their selling prices in the Stock menu if you left them blank.');
    } catch (e) { Alert.alert('Could not save', String(e.message)); }
    finally { setSaving(false); }
  };

  if (!adding) {
    return (
      <ScrollView keyboardShouldPersistTaps="handled">
        <Btn title="New supplier invoice" onPress={() => setAdding(true)} style={{ marginBottom: 10 }} />
        {!list.length && <Text style={s.mute}>No supplier invoices yet.</Text>}
        {list.map(p => (
          <TouchableOpacity key={p.id} activeOpacity={0.8} onPress={() => toggle(p)}>
            <Card>
              <Text style={{ fontWeight: '700', color: C.ink }}>Purchased {fmtShow(p.purchase_date)}</Text>
              <Text style={{ color: C.ink }}>{p.sname} · {p.invoice_no}</Text>
              <Text style={s.mute}>{p.sgstin} · Shop: {p.shop_name}</Text>
              <Text style={s.mute}>Rs. {money(p.total)} · {p.inter_state ? `IGST ${money(p.igst)}` : `CGST ${money(p.cgst)} + SGST ${money(p.sgst)}`}</Text>
              {open === p.id && lines.map(l => (
                <View key={l.id} style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderColor: C.line }}>
                  <Text style={{ color: C.ink }}>{l.name}{l.subcategory ? ` (${l.subcategory})` : ''}</Text>
                  <Text style={s.mute}>HSN {l.hsn} · Qty {l.qty} · Rate {money(l.rate)} incl. {l.gst_rate}% GST{l.imei ? ` · IMEI ${l.imei}${l.imei2 ? ` / ${l.imei2}` : ''}` : ''}</Text>
                </View>))}
            </Card>
          </TouchableOpacity>))}
        <View style={{ height: 30 }} />
      </ScrollView>
    );
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled">
      <ShopPicker shops={shops} activeId={activeId} shop={shop} onPick={pick} label="Our shop (buyer on the supplier invoice)" />
      {!!shop && <Text style={[s.mute, { marginBottom: 8 }]}>Shop GSTIN: {shop.gstin || 'not set'}</Text>}
      <H>Supplier invoice</H>
      <Card>
        <DateTimeField label="Purchase date and time (main date)" value={pdate} onChange={setPdate} />
        <Field label="Supplier GSTIN" value={h.gstin} onChangeText={onGstin} autoCapitalize="characters" maxLength={15} />
        <Field label="Supplier name" value={h.supplierName} onChangeText={setHead('supplierName')} />
        <Field label="Supplier address" value={h.address} onChangeText={setHead('address')} multiline />
        <Field label="Supplier phone / email" value={h.phone} onChangeText={setHead('phone')} />
        <Field label="Supplier invoice number" value={h.invoiceNo} onChangeText={setHead('invoiceNo')} autoCapitalize="characters" />
        <Field label="IRN (e-invoice, optional)" value={h.irn} onChangeText={setHead('irn')} />
        <Field label="Invoice total from the supplier invoice (to check)" value={h.total} onChangeText={setHead('total')} keyboardType="decimal-pad" />
      </Card>

      <H>Items on this invoice</H>
      <Card>
        <Segmented value={ln.category} options={CATEGORIES} onSelect={switchCat} />
        {!isPhone && (
          <View>
            <Text style={s.label}>Accessory type</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {SUBCATS.map(x => <Chip key={x} title={x} on={ln.subcategory === x} onPress={() => setL('subcategory')(x)} />)}
            </ScrollView>
          </View>
        )}
        <Field label={isPhone ? 'Model name' : 'Item name'} value={ln.name} onChangeText={setL('name')} />
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="Brand" value={ln.brand} onChangeText={setL('brand')} />
          <Field style={{ flex: 1 }} label="Colour" value={ln.color} onChangeText={setL('color')} />
        </View>
        {isPhone && (
          <View>
            <Field label="Memory (storage)" value={ln.storage} onChangeText={setL('storage')} placeholder="e.g. 128 GB" style={{ marginBottom: 6 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {STORAGE_OPTIONS.map(r => <Chip key={r} title={r} on={ln.storage === r} onPress={() => setL('storage')(ln.storage === r ? '' : r)} />)}
            </ScrollView>
            <Field label="RAM" value={ln.ram} onChangeText={setL('ram')} placeholder="e.g. 6 GB" style={{ marginBottom: 6 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
              {RAM_OPTIONS.map(r => <Chip key={r} title={r} on={ln.ram === r} onPress={() => setL('ram')(ln.ram === r ? '' : r)} />)}
            </ScrollView>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 1 (Batch on invoice)" value={ln.imei} onChangeText={setL('imei')} keyboardType="number-pad" />
              <Btn title="Scan" kind="ghost" onPress={() => setScan('imei')} style={{ marginTop: 8 }} />
            </View>
            <View style={s.row}>
              <Field style={{ flex: 1, marginRight: 8 }} label="IMEI 2 (dual SIM)" value={ln.imei2} onChangeText={setL('imei2')} keyboardType="number-pad" />
              <Btn title="Scan" kind="ghost" onPress={() => setScan('imei2')} style={{ marginTop: 8 }} />
            </View>
            <Field label="Serial number" value={ln.serial} onChangeText={setL('serial')} autoCapitalize="characters" />
          </View>
        )}
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="HSN" value={ln.hsn} onChangeText={setL('hsn')} />
          <Field style={{ flex: 1, marginRight: 8 }} label="GST %" value={ln.gst_rate} onChangeText={setL('gst_rate')} keyboardType="decimal-pad" />
          {isPhone
            ? <Field style={{ flex: 1 }} label="Qty" value="1" editable={false} />
            : <Field style={{ flex: 1 }} label="Qty" value={ln.qty} onChangeText={v => setL('qty')(v.replace(/\D/g, ''))} keyboardType="number-pad" />}
        </View>
        <View style={s.row}>
          <Field style={{ flex: 1, marginRight: 8 }} label="Rate incl. tax (per item)" value={ln.rate} onChangeText={setL('rate')} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="Selling price (optional)" value={ln.price} onChangeText={setL('price')} keyboardType="decimal-pad" />
        </View>
        <Btn title="Add item to invoice" onPress={addLine} />
        {rows.map((r, i) => (
          <View key={i} style={{ marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderColor: C.line }}>
            <Text style={{ color: C.ink, fontWeight: '600' }}>{r.name}{r.category === 'accessory' ? ` (${r.subcategory})` : ''}</Text>
            <Text style={s.mute}>{[r.storage, r.ram && `RAM ${r.ram}`, r.color].filter(Boolean).join(' · ')}{r.imei ? ` IMEI ${r.imei}${r.imei2 ? ` / ${r.imei2}` : ''}` : ''}</Text>
            <View style={s.row}>
              <Text style={[s.mute, { flex: 1 }]}>Qty {r.qty} × {money(r.rate)} = {money(r.qty * r.rate)}</Text>
              <Btn title="Remove" kind="ghost" onPress={() => setRows(x => x.filter((_, k) => k !== i))} style={{ paddingVertical: 4 }} />
            </View>
          </View>))}
      </Card>

      <Card style={{ backgroundColor: C.mainSoft }}>
        <Text style={s.mute}>Taxable {money(totals.taxable)} · {inter ? `IGST ${money(totals.tax)}` : `CGST ${money(totals.tax / 2)} + SGST ${money(totals.tax / 2)}`}</Text>
        <Text style={s.mute}>Round off {money(totals.round)} · {inter ? 'Other state purchase' : 'Same state purchase'}</Text>
        <Text style={{ fontSize: 24, fontWeight: '700', color: C.ink, marginTop: 4 }}>Rs. {money(totals.total)}</Text>
      </Card>
      <Btn title={saving ? 'Saving...' : 'Save supplier invoice'} onPress={save} disabled={saving} style={{ marginBottom: 8 }} />
      <Btn title="Cancel" kind="ghost" onPress={reset} style={{ marginBottom: 40 }} />
      <Scanner visible={!!scan} onClose={() => setScan(null)} hint="Point at the IMEI barcode (15 digits)"
        accept={v => /^\d{14,16}$/.test(v)} onScan={v => { setL(scan)(v); setScan(null); }} />
    </ScrollView>
  );
}
