import React, {useCallback, useState} from 'react';
import {Alert, BackHandler, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {db, updateInvoice} from '../db';
import {calc, loadInvoice, money} from '../invoice';
import {catLabel, isUnitItem} from '../catalog';
import {currentMember} from '../sync';
import {G} from '../InvoiceUI';
import {Btn, Chip, Field, cleanAmount, s, C, titleCase } from '../ui';
import {askDeleteInvoice, dmy} from './InvoicesScreen';
import ImportGroup, {TrashIcon} from '../ImportGroup';
import { logAct } from '../activityLog';

const GST_CHOICES = [0, 5, 12, 18, 28];
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

// a sold line as a row of the item popup (view only)
const asRow = l => ({
  ...l.st,
  uid: l.id,
  name: l.name,
  category: l.st.category || (l.imei ? 'phone' : 'accessory'),
  imei: l.imei,
  imei2: l.imei2,
  serial: l.serial,
  qty: l.qty,
  price: l.price, // the price on this bill
  rate: l.st.cost, // the purchase price
  saved: true,
});

// One customer invoice: shop, date, payment mode, customer, every sold item on its own row, the GST and the total.
// The header (App.js) has Back, the PDF view and Share. Tap an item: the item popup, view only.
// Editing (Yamuna, 2026-12-11; not for staff): ✎ on an item changes its quantity and rate (before GST), the red trash
// removes it (asks first), ✎ on the GST section changes the GST type and GST % of the bill. Nothing is saved until
// "Save changes" (updateInvoice in db.js: the bill, its totals and the stock in one go).
export default function InvoiceDetailScreen({route, navigation}) {
  const id = route.params?.id;
  const [data, setData] = useState(null);
  const [item, setItem] = useState(null); // the sold line shown in the item popup
  const [reload, setReload] = useState(0);
  // the changes not saved yet
  const [draft, setDraft] = useState({}); // line id -> { qty, rate } (rate = before GST)
  const [removed, setRemoved] = useState([]); // line ids
  const [gst, setGst] = useState(null); // { rate, inter } for the whole bill; null = as saved
  const [editKey, setEditKey] = useState(null); // the line open for ✎
  const [editGst, setEditGst] = useState(false);
  const [custDraft, setCustDraft] = useState(null); // the buyer being changed: { name, mobile, address, gstin }; null = as saved
  const [editCust, setEditCust] = useState(false);
  const [busy, setBusy] = useState(false);
  const canEdit = currentMember()?.role !== 'staff';

  const clearDraft = () => {
    setDraft({});
    setRemoved([]);
    setGst(null);
    setEditKey(null);
    setEditGst(false);
    setCustDraft(null);
    setEditCust(false);
  };

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let live = true;
      clearDraft();
      (async () => {
        const {inv, lines, shop, cust} = await loadInvoice(id);
        // brand, colour and category come from the stock item that was sold; qty/status: what more can be sold
        const d = await db();
        const stock = await d.getAllAsync(
          `SELECT id, brand, color, inch, storage, ram, cost, category, subcategory, qty, status FROM inventory WHERE id IN (${
            lines.map(() => '?').join(',') || 'NULL'
          })`,
          lines.map(l => l.inventory_id),
        );
        const byId = Object.fromEntries(stock.map(x => [x.id, x]));
        if (live)
          setData({
            inv,
            shop,
            cust,
            lines: lines.map(l => ({...l, st: byId[l.inventory_id] || {}})),
          });
      })();
      // the phone's back button: to the invoice list
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        navigation.navigate('Invoices');
        return true;
      });
      return () => {
        live = false;
        sub.remove();
      };
    }, [id, navigation, reload]), // eslint-disable-line react-hooks/exhaustive-deps -- reload: read the bill again after Save
  );

  if (!data || data.inv.id !== id) return <View style={s.screen} />;
  const {inv, shop, cust, lines} = data;

  // the bill's GST as saved (the first line's %), or as being changed
  const savedRate = Number(lines[0]?.gst_rate) || 0;
  const rate = gst ? gst.rate : savedRate;
  const inter = gst ? gst.inter : !!inv.inter_state;
  const before = l => r2((Number(l.price) || 0) / (1 + (Number(l.gst_rate) || 0) / 100)); // saved price without GST
  // the lines as they are now (with the changes)
  const now = lines
    .filter(l => !removed.includes(l.id))
    .map(l => {
      const x = draft[l.id] || {};
      const qty = x.qty !== undefined ? x.qty : l.qty;
      const r = x.rate !== undefined ? Number(x.rate) || 0 : before(l);
      return {...l, qty, rateBefore: r, priceIncl: r2(r * (1 + rate / 100))};
    });
  const t = calc(now.map(l => ({...l, qty: Number(l.qty) || 0, price: l.priceIncl, gst_rate: rate})), 'Rs', inv.discount || 0, inter);
  const buyer = custDraft || {name: cust.name || '', mobile: cust.mobile || '', address: cust.address || '', gstin: cust.gstin || ''};
  const setBuyer = k => v => setCustDraft({...buyer, [k]: k === 'mobile' ? v.replace(/\D/g, '').slice(0, 10) : v});
  const dirty = !!(Object.keys(draft).length || removed.length || gst || custDraft);

  const unitOf = l => !!l.imei || isUnitItem({...l.st, serial: l.serial});
  const maxQty = l => l.qty + (l.st.status === 'in_stock' ? l.st.qty || 0 : 0); // what was sold + what is still in stock
  const setLine = (l, patch) => setDraft(d => ({...d, [l.id]: {...(d[l.id] || {}), ...patch}}));
  const removeLine = l => {
    if (now.length <= 1) {
      return Alert.alert('Cannot remove the last item', 'An invoice needs at least one item.');
    }
    Alert.alert('Delete item', `Are you sure you want to remove this item from the invoice?\n\n${l.name}${l.imei ? `\nIMEI ${l.imei}` : ''}\n\nIt goes back into stock when you save.`, [
      {text: 'No', style: 'cancel'},
      {text: 'Yes', style: 'destructive', onPress: () => { setRemoved(r => [...r, l.id]); setEditKey(null); }},
    ]);
  };
  const save = async () => {
    for (const l of now) {
      if (!(Number(l.qty) >= 1)) return Alert.alert('Check the quantity', `${l.name}: the quantity must be 1 or more.`);
      if (!(l.rateBefore > 0)) return Alert.alert('Check the rate', `${l.name}: enter the rate (before GST).`);
    }
    if (custDraft) {
      if (!custDraft.name.trim() || custDraft.mobile.length !== 10) return Alert.alert('Buyer details needed', 'Enter the buyer name and a 10-digit mobile number.');
      const g = custDraft.gstin.trim().toUpperCase();
      if (g && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return Alert.alert('Check the GSTIN', 'A GSTIN has 15 characters, e.g. 33ABCDE1234F1Z5, or leave it empty.');
    }
    setBusy(true);
    try {
      await updateInvoice(id, {
        lines: now.map(l => ({id: l.id, qty: Number(l.qty), price: l.priceIncl, gst_rate: rate})),
        interState: inter,
        customer: custDraft || undefined,
      });
      await logAct('Customer invoices', `Edited bill ${inv.number}`);
      clearDraft();
      setReload(x => x + 1);
      Alert.alert('Invoice saved', `${inv.number} was changed. Stock was updated.`);
    } catch (e) {
      Alert.alert('Could not save the changes', String((e && e.message) || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{flex: 1, backgroundColor: C.bg}}>
    <ScrollView style={s.screen} contentContainerStyle={{paddingBottom: 30}} keyboardShouldPersistTaps="handled">
      {/* the invoice number (was in the top bar, which now says "Invoice." like the other pages; 2026-12-16) */}
      <Text style={{color: C.ink, fontSize: 21, fontWeight: '800', letterSpacing: -0.4, marginBottom: 10, marginTop: 2}}>{inv.number}</Text>
      <View style={st.shopBox}>
        <View style={{flex: 1, paddingRight: 10}}>
          <Text style={st.shopName}>
            {String(shop.name || '').toUpperCase()}
          </Text>
          {!!shop.address && <Text style={st.mute}>{shop.address}</Text>}
        </View>
        <View style={st.meta}>
          <Text style={st.metaT}>
            Invoice Date <Text style={st.metaV}>{dmy(inv.date)}</Text>
          </Text>
          <Text style={st.metaT}>
            Payment Mode <Text style={st.metaV}>{inv.pay_mode || '-'}</Text>
          </Text>
        </View>
      </View>

      {/* the buyer: ✎ changes name, mobile, address and GSTIN (saved with "Save changes") */}
      <View style={st.custBox}>
        <View style={st.custHead}>
          <Text style={st.custTitle}>Customer{custDraft ? <Text style={st.changed}>  (changed)</Text> : null}</Text>
          {canEdit && (
            <TouchableOpacity onPress={() => setEditCust(v => !v)} hitSlop={10} accessibilityLabel="Edit customer" style={{paddingHorizontal: 6}}>
              <Text style={st.pencil}>{editCust ? '✓' : '✎'}</Text>
            </TouchableOpacity>
          )}
        </View>
        {editCust ? (
          <View style={{padding: 12}}>
            <Field label="Mobile number" value={buyer.mobile} onChangeText={setBuyer('mobile')} keyboardType="phone-pad" />
            <Field label="Name" value={buyer.name} onChangeText={setBuyer('name')} />
            <Field label="Address" value={buyer.address} onChangeText={setBuyer('address')} multiline />
            <Field label="GSTIN (optional)" value={buyer.gstin} onChangeText={v => setBuyer('gstin')(v.toUpperCase())} autoCapitalize="characters" />
          </View>
        ) : (
          <View style={{paddingHorizontal: 14, paddingVertical: 10}}>
            <Text style={st.custName}>{buyer.name || 'Walk-in'}{buyer.mobile ? <Text style={st.custMute}>{`  ·  ${buyer.mobile}`}</Text> : null}</Text>
            {!!buyer.address && <Text style={st.custMute}>{buyer.address}</Text>}
            {!!buyer.gstin && <Text style={st.custMute}>GSTIN {buyer.gstin}</Text>}
          </View>
        )}
      </View>

      <View style={st.items}>
        <Text style={st.itemsHead}>Items ({now.length})</Text>
        {now.map((l, k) => {
          const x = l.st,
            phone = x.category === 'phone' || (!x.category && l.imei);
          const sub = [
            x.brand,
            x.category === 'tv' ? x.inch : x.color,
            x.category === 'accessory' ? x.subcategory : '',
            x.category ? catLabel(x.category) : '',
          ]
            .filter(Boolean)
            .join(' • ');
          const id1 =
            phone && l.imei
              ? `IMEI No : ${l.imei}${l.imei2 ? ` / ${l.imei2}` : ''}`
              : l.serial
              ? `Serial No : ${l.serial}`
              : '';
          const editing = editKey === l.id;
          const unit = unitOf(l);
          const changed = !!draft[l.id];
          return (
            <View key={l.id} style={[st.line, k > 0 && {borderTopWidth: 1, borderColor: G.line}]}>
              <View style={st.lineTop}>
                <TouchableOpacity activeOpacity={0.6} onPress={() => setItem(l)} style={st.lineTap}>
                  <View style={st.no}>
                    <Text style={st.noT}>{k + 1}</Text>
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={st.name}>{l.name}{changed ? <Text style={st.changed}>  (changed)</Text> : null}</Text>
                    {!!sub && <Text style={st.mute}>{sub}</Text>}
                    {!!id1 && <Text style={st.mute}>{id1}</Text>}
                  </View>
                </TouchableOpacity>
                {canEdit && (
                  <View style={st.icons}>
                    <TouchableOpacity onPress={() => setEditKey(editing ? null : l.id)} hitSlop={8} accessibilityLabel="Edit item" style={st.iconBtn}>
                      <Text style={st.pencil}>{editing ? '✓' : '✎'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => removeLine(l)} hitSlop={8} accessibilityLabel="Delete item" style={st.iconBtn}>
                      <TrashIcon color={C.warn} size={20} />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
              {editing ? (
                // ✎: quantity (phones / TVs with a serial number stay 1) and the rate before GST
                <View style={st.editBox}>
                  <View style={st.editRow}>
                    <Text style={st.editK}>Qty</Text>
                    {unit ? (
                      <Text style={st.bold}>1 <Text style={st.mute}>(one per IMEI / serial no)</Text></Text>
                    ) : (
                      <View style={s.row}>
                        <Btn title="-" kind="ghost" onPress={() => setLine(l, {qty: Math.max(1, (Number(l.qty) || 1) - 1)})} style={st.qtyBtn} />
                        <TextInput style={[s.input, st.qtyIn]} keyboardType="number-pad" value={String(l.qty)} accessibilityLabel="Quantity"
                          onChangeText={v => {
                            const n = parseInt(v.replace(/\D/g, ''), 10);
                            setLine(l, {qty: Number.isNaN(n) ? '' : Math.min(maxQty(l), n)});
                          }} />
                        <Btn title="+" kind="ghost" onPress={() => {
                          const n = (Number(l.qty) || 0) + 1;
                          if (n > maxQty(l)) return Alert.alert('Not in stock', `Only ${maxQty(l)} of "${l.name}" can be on this bill (sold here + in stock).`);
                          setLine(l, {qty: n});
                          return undefined;
                        }} style={st.qtyBtn} />
                      </View>
                    )}
                  </View>
                  <View style={st.editRow}>
                    <Text style={st.editK}>Rate (Before GST)</Text>
                    <TextInput style={[s.input, st.rateIn]} keyboardType="decimal-pad" accessibilityLabel="Rate before GST"
                      value={draft[l.id]?.rate !== undefined ? String(draft[l.id].rate) : String(l.rateBefore)}
                      onChangeText={v => setLine(l, {rate: cleanAmount(v)})} />
                  </View>
                </View>
              ) : (
                <View style={st.lineBottom}>
                  <View style={st.qty}>
                    <Text style={st.mute}>
                      Qty : <Text style={st.bold}>{l.qty}</Text>
                    </Text>
                    <Text style={st.mute}>
                      Rate :{' '}
                      <Text style={st.bold}>
                        {'₹ '}
                        {money(l.rateBefore)}
                      </Text>
                    </Text>
                  </View>
                  <View style={st.amt}>
                    <Text style={st.amtL}>Amount</Text>
                    <Text style={st.amtV}>
                      {'₹ '}
                      {money(l.rateBefore * (Number(l.qty) || 0))}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </View>

      {/* GST of the bill: price before GST, discount, CGST + SGST (or IGST), round off; ✎ changes the GST type and % */}
      <View style={st.gstBox}>
        <View style={st.gstHead}>
          <Text style={st.gstTitle}>GST</Text>
          {canEdit && (
            <TouchableOpacity onPress={() => setEditGst(v => !v)} hitSlop={10} accessibilityLabel="Edit GST" style={{paddingHorizontal: 6}}>
              <Text style={st.pencil}>{editGst ? '✓' : '✎'}</Text>
            </TouchableOpacity>
          )}
        </View>
        {editGst && (
          <View style={st.gstEdit}>
            <Text style={s.label}>GST Type</Text>
            <View style={[s.row, {flexWrap: 'wrap', marginBottom: 8}]}>
              <Chip title="CGST + SGST (same state)" on={!inter} onPress={() => setGst({rate, inter: false})} />
              <Chip title="IGST (other state)" on={inter} onPress={() => setGst({rate, inter: true})} />
            </View>
            <Text style={s.label}>GST % For This Bill</Text>
            <View style={[s.row, {flexWrap: 'wrap'}]}>
              {GST_CHOICES.map(g => <Chip key={g} title={`${g}%`} on={rate === g} onPress={() => setGst({rate: g, inter})} />)}
            </View>
          </View>
        )}
        <View style={st.gstRow}><Text style={st.gstK}>Price Before GST</Text><Text style={st.gstV}>₹ {money(t.taxable)}</Text></View>
        {!!t.disc && <View style={st.gstRow}><Text style={st.gstK}>Discount (Included Above)</Text><Text style={st.gstV}>₹ {money(t.disc)}</Text></View>}
        {inter ? (
          <View style={st.gstRow}><Text style={st.gstK}>IGST {titleCase(rate)}%</Text><Text style={st.gstV}>₹ {money(t.igst)}</Text></View>
        ) : (
          <>
            <View style={st.gstRow}><Text style={st.gstK}>CGST {titleCase(rate / 2)}%</Text><Text style={st.gstV}>₹ {money(t.cgst)}</Text></View>
            <View style={st.gstRow}><Text style={st.gstK}>SGST {titleCase(rate / 2)}%</Text><Text style={st.gstV}>₹ {money(t.sgst)}</Text></View>
          </>
        )}
        {!!t.roundOff && <View style={st.gstRow}><Text style={st.gstK}>Round Off</Text><Text style={st.gstV}>₹ {t.roundOff > 0 ? '+' : ''}{money(t.roundOff)}</Text></View>}
      </View>


      {dirty && (
        <View style={st.saveBar}>
          <Text style={st.saveNote}>Changes are not saved yet. Saving also updates the stock.</Text>
          <View style={s.row}>
            <Btn title="Cancel changes" kind="ghost" onPress={clearDraft} disabled={busy} style={{flex: 1, marginRight: 8}} />
            <Btn title={busy ? 'Saving...' : 'Save changes'} onPress={save} disabled={busy} style={{flex: 1}} />
          </View>
        </View>
      )}
      {canEdit && !dirty && (
        // the whole invoice: asks Yes/No, its items go back into stock, then back to the invoice list
        <TouchableOpacity style={st.delBtn} activeOpacity={0.7} accessibilityLabel="Delete invoice"
          onPress={() => askDeleteInvoice(inv, () => navigation.navigate('Invoices'))}>
          <TrashIcon color={C.warn} size={20} />
          <Text style={st.delT}>Delete this invoice</Text>
        </TouchableOpacity>
      )}
      {!!item && (
        <ImportGroup
          readOnly
          canDelete={false}
          title="Sold item"
          items={[asRow(item)]}
          allRows={[]}
          onPatch={() => {}}
          onRemove={() => {}}
          onClose={() => setItem(null)}
        />
      )}
    </ScrollView>
    {/* Total Invoice Amount fixed at the bottom, does not scroll (Stock page Total bar, Yamuna 2026-12-16) */}
    <View style={st.totalBar}>
      <View style={{flex: 1, minWidth: 0}}>
        <Text style={st.totalBarL}>Total Invoice Amount</Text>
        <Text style={st.totalBarS} numberOfLines={1}>{dirty ? 'Changes not saved yet' : `${inv.number} · ${dmy(inv.date)}`}</Text>
      </View>
      <Text style={st.totalBarV} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>₹{money(dirty ? t.total : inv.total)}</Text>
    </View>
    </View>
  );
}

const st = StyleSheet.create({
  shopBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: G.head,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  shopName: {fontSize: 17, fontWeight: '800', color: G.ink},
  meta: {borderLeftWidth: 1, borderColor: '#BFD8CC', paddingLeft: 10},
  metaT: {color: G.ink, fontSize: 12, marginVertical: 1},
  metaV: {color: G.mute},
  custBox: {backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, overflow: 'hidden', marginBottom: 12},
  custHead: {flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, paddingHorizontal: 14, paddingVertical: 10},
  custTitle: {flex: 1, fontSize: 16, fontWeight: '700', color: G.ink},
  custName: {fontSize: 15, fontWeight: '700', color: G.ink},
  custMute: {color: G.mute, fontSize: 13, fontWeight: '400', marginTop: 2},
  items: {
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: G.line,
    overflow: 'hidden',
    marginBottom: 12,
  },
  itemsHead: {
    backgroundColor: G.head,
    color: G.ink,
    fontSize: 16,
    fontWeight: '700',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  line: {padding: 12},
  lineTop: {flexDirection: 'row', alignItems: 'flex-start'},
  lineTap: {flex: 1, flexDirection: 'row', alignItems: 'flex-start'},
  icons: {flexDirection: 'row', alignItems: 'center', marginLeft: 6},
  iconBtn: {paddingHorizontal: 6, paddingVertical: 2},
  pencil: {fontSize: 20, color: G.dark},
  changed: {color: '#B26A00', fontSize: 12, fontWeight: '600'},
  lineBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginLeft: 40,
  },
  editBox: {marginTop: 8, marginLeft: 40, backgroundColor: G.soft, borderRadius: 8, padding: 10},
  editRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 4},
  editK: {color: G.ink, fontWeight: '600', marginRight: 8},
  qtyBtn: {paddingVertical: 4, paddingHorizontal: 12},
  qtyIn: {width: 54, marginHorizontal: 6, paddingVertical: 4, textAlign: 'center'},
  rateIn: {width: 130, paddingVertical: 4},
  no: {
    width: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: G.head,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  noT: {color: G.ink, fontWeight: '800'},
  name: {fontSize: 15, fontWeight: '700', color: G.ink},
  mute: {color: G.mute, fontSize: 12, marginTop: 1},
  bold: {color: G.ink, fontWeight: '700'},
  qty: {flex: 1, borderLeftWidth: 2, borderColor: G.line, paddingLeft: 10},
  amt: {
    backgroundColor: G.greenBg,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 5,
    alignItems: 'center',
    minWidth: 110,
  },
  amtL: {color: G.ink, fontSize: 11, fontWeight: '600'},
  amtV: {color: G.green, fontSize: 14, fontWeight: '800'},
  gstBox: {backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, overflow: 'hidden', marginBottom: 12},
  gstHead: {flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, paddingHorizontal: 14, paddingVertical: 10},
  gstTitle: {flex: 1, fontSize: 16, fontWeight: '700', color: G.ink},
  gstEdit: {backgroundColor: G.soft, padding: 12},
  gstRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 7},
  gstK: {color: G.ink, fontSize: 14},
  gstV: {color: G.ink, fontSize: 14, fontWeight: '700'},
  total: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: G.head,
    borderRadius: 10,
    paddingLeft: 14,
    overflow: 'hidden',
  },
  totalL: {flex: 1, fontSize: 16, fontWeight: '800', color: G.ink},
  totalBox: {
    backgroundColor: G.dark,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  totalV: {color: '#fff', fontSize: 17, fontWeight: '800'},
  totalBar: {flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 22, backgroundColor: '#0E2A3A'},
  totalBarL: {color: '#fff', fontSize: 14, fontWeight: '800'},
  totalBarS: {color: 'rgba(255,255,255,0.68)', fontSize: 11, marginTop: 4},
  totalBarV: {color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: -0.6, marginLeft: 12, maxWidth: 230},
  saveBar: {marginTop: 12, backgroundColor: '#FFF6E5', borderRadius: 10, borderWidth: 1, borderColor: '#F2D49B', padding: 12},
  saveNote: {color: '#7A4B00', marginBottom: 8},
  delBtn: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 20, paddingVertical: 11,
    borderRadius: 8, borderWidth: 1.5, borderColor: C.warn, backgroundColor: '#fff'},
  delT: {color: C.warn, fontWeight: '700', fontSize: 15, marginLeft: 8},
});
