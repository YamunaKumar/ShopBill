import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, deleteInvoice, updateInvoice } from '../db';
import { currentMember } from '../sync';
import { TrashIcon } from '../ImportGroup';
import { money } from '../invoice';
import { G } from '../InvoiceUI';
import { DocIcon } from '../Icons';
import FontIcon from '../FontIcon';
import { Dropdown, s, C, SearchBox } from '../ui';
import { logAct } from '../activityLog';

const DATES = [
  { id: 'all', label: 'All dates' }, { id: 'today', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'Last 7 days' }, { id: 'month', label: 'This month' }, { id: 'lastmonth', label: 'Last month' },
  { id: 'fy', label: 'This financial year' },
];
const SORTS = [
  { id: 'latest', label: 'Sort: Latest' }, { id: 'oldest', label: 'Sort: Oldest' },
  { id: 'high', label: 'Sort: Highest amount' }, { id: 'low', label: 'Sort: Lowest amount' },
];

const p2 = n => String(n).padStart(2, '0');
export const dmy = iso => { const d = new Date(iso); return `${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()}`; };

// [from, to) for a date filter
function range(id) {
  const n = new Date(), day = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  const add = (d, k) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k);
  switch (id) {
    case 'today': return [day, add(day, 1)];
    case 'yesterday': return [add(day, -1), day];
    case 'week': return [add(day, -6), add(day, 1)];
    case 'month': return [new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 1)];
    case 'lastmonth': return [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 1)];
    case 'fy': { const y = n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1; return [new Date(y, 3, 1), new Date(y + 1, 3, 1)]; }
    default: return null;
  }
}

// Delete a whole customer invoice: asks Yes/No first; its items go back into stock (deleteInvoice in db.js).
// Not for staff. done(): after it is deleted (reload the list / leave the details page).
export function askDeleteInvoice(inv, done) {
  Alert.alert('Delete invoice', `Are you sure you want to delete invoice ${inv.number}${inv.total != null ? ` (₹ ${money(inv.total)})` : ''}?

Its items go back into stock. This cannot be undone.`, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: async () => {
      try {
        await deleteInvoice(inv.id);
        await logAct('Customer invoices', `Deleted bill ${inv.number}${inv.total != null ? `, Rs. ${inv.total}` : ''}`);
        done && done();
      }
      catch (e) { Alert.alert('Could not delete the invoice', String((e && e.message) || e)); }
    } },
  ]);
}

// Trash on one item of a customer invoice in the list (Yamuna, 2026-12-15): Yes/No, then the bill is saved without
// it (updateInvoice: the item goes back into stock, totals again; number and date stay). The only item of the bill
// -> delete the whole invoice. Not for staff.
function askDeleteLine(inv, line, lines, done) {
  if (lines.length <= 1) return askDeleteInvoice(inv, done);
  return Alert.alert('Delete item', `Are you sure you want to delete "${line.name}" from invoice ${inv.number}?

It goes back into stock and the invoice total changes.`, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: async () => {
      try {
        await updateInvoice(inv.id, { lines: lines.filter(l => l.id !== line.id).map(l => ({ id: l.id, qty: l.qty, price: l.price, gst_rate: l.gst_rate })),
          interState: !!inv.inter_state });
        await logAct('Customer invoices', `Edited bill ${inv.number}: deleted item ${line.name}${line.imei ? ` (IMEI ${line.imei})` : ''}`);
        done && done();
      } catch (e) { Alert.alert('Could not delete the item', String((e && e.message) || e)); }
    } },
  ]);
}

// One customer invoice: number, shop, customer, date, payment mode and the amount (tap: the invoice details),
// then its items, each with a red trash (owner).
const InvoiceCard = React.memo(({ i, lines, onOpen, onDelete, onDeleteLine }) => (
  <View style={st.cardWrap}>
  <TouchableOpacity onPress={() => onOpen(i)} style={st.card} activeOpacity={0.7}>
    <View style={st.docBox}><DocIcon /></View>
    <View style={{ flex: 1, marginRight: 8 }}>
      <Text style={st.no}>{i.number}</Text>
      <Text style={st.shop} numberOfLines={2}>Shop: <Text style={{ fontWeight: '700' }}>{i.sname || '-'}</Text></Text>
      <Text style={s.mute} numberOfLines={2}>{[i.cname || 'Walk-in', dmy(i.date), i.pay_mode].filter(Boolean).join(' • ')}</Text>
    </View>
    <View style={st.amt}><Text style={st.amtT}>{'₹ '}{money(i.total)}</Text></View>
    {onDelete ? (
      <TouchableOpacity onPress={() => onDelete(i)} hitSlop={8} accessibilityLabel="Delete invoice" style={{ paddingHorizontal: 6 }}>
        <TrashIcon color={C.warn} size={20} />
      </TouchableOpacity>
    ) : null}
    <View style={st.arrow}><FontIcon name="chevron-right" size={14} color={C.mute} center /></View>
  </TouchableOpacity>
  {(lines || []).map(l => (
    <View key={l.id} style={st.line}>
      <View style={{ flex: 1, marginRight: 8 }}>
        <Text style={st.lineName} numberOfLines={1}>{l.name}</Text>
        <Text style={s.mute} numberOfLines={1}>{[l.imei && `IMEI ${l.imei}`, !l.imei && l.serial && `S/N ${l.serial}`, `Qty ${l.qty}`].filter(Boolean).join(' • ')}</Text>
      </View>
      <Text style={st.lineAmt}>{'₹ '}{money((l.price || 0) * (l.qty || 0))}</Text>
      {onDeleteLine ? (
        <TouchableOpacity onPress={() => onDeleteLine(i, l, lines)} hitSlop={8} accessibilityLabel={`Delete ${l.name} from this invoice`} style={{ paddingLeft: 10 }}>
          <TrashIcon color={C.warn} size={18} />
        </TouchableOpacity>
      ) : null}
    </View>
  ))}
  </View>
));

export default function InvoicesScreen({ navigation, route }) {
  // customer invoices only (Yamuna, 2026-12-13): supplier invoices have their own page (SupplierInvoices);
  // an old link to this page with { type: 'supplier' } goes there
  const want = route?.params?.type;
  useEffect(() => { if (want === 'supplier') { navigation.setParams({ type: undefined }); navigation.navigate('SupplierInvoices'); } }, [want, navigation]);
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [shop, setShop] = useState('all');
  const [date, setDate] = useState('all');
  const [sort, setSort] = useState('latest');

  const [reload, setReload] = useState(0);
  const [linesOf, setLinesOf] = useState({});   // invoice id -> its items
  const canDelete = currentMember()?.role !== 'staff';
  useFocusEffect(useCallback(() => {
    db().then(d => d.getAllAsync(
      'SELECT i.id, i.number, i.date, i.total, i.pay_mode, i.inter_state, i.shop_id, i.shop_json, c.name AS cname, c.mobile FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id ORDER BY i.id DESC'))
      .then(rows => setList(rows.map(r => {
        let sname = '';
        try { sname = JSON.parse(r.shop_json || '{}').name || ''; } catch (e) { /* old row without a shop snapshot */ }
        return { ...r, sname };
      })));
    db().then(d => d.getAllAsync('SELECT id, invoice_id, name, imei, serial, qty, price, gst_rate FROM invoice_lines ORDER BY id'))
      .then(rows => { const m = {}; for (const r of rows) (m[r.invoice_id] = m[r.invoice_id] || []).push(r); setLinesOf(m); });
  }, [reload])); // eslint-disable-line react-hooks/exhaustive-deps -- reload: after a delete

  // shops seen on invoices (the name printed on the invoice)
  const shops = useMemo(() => {
    const m = new Map();
    list.forEach(i => { if (!m.has(i.shop_id)) m.set(i.shop_id, i.sname || `Shop ${i.shop_id}`); });
    return [{ id: 'all', label: 'All shops' }, ...[...m].map(([id, label]) => ({ id: String(id), label }))];
  }, [list]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase(), r = range(date);
    const out = list.filter(i =>
      (shop === 'all' || String(i.shop_id) === shop) &&
      (!r || (new Date(i.date) >= r[0] && new Date(i.date) < r[1])) &&
      (!t || [i.number, i.cname, i.mobile, i.sname].some(v => String(v || '').toLowerCase().includes(t))));
    const by = { latest: (a, b) => b.date.localeCompare(a.date) || b.id - a.id, oldest: (a, b) => a.date.localeCompare(b.date) || a.id - b.id,
      high: (a, b) => b.total - a.total, low: (a, b) => a.total - b.total }[sort];
    return out.sort(by);
  }, [list, q, shop, date, sort]);

  const narrow = useWindowDimensions().width <= 600;
  const open = useCallback(i => navigation.navigate('InvoiceDetail', { id: i.id, number: i.number }), [navigation]);

  return (
    <View style={[s.screen, { padding: 0 }]}>
      {(
        <FlatList style={{ flex: 1 }} data={shown} keyExtractor={i => String(i.id)} keyboardShouldPersistTaps="handled"
          contentContainerStyle={[narrow ? { padding: 13, paddingTop: 18 } : { padding: 24, paddingTop: 34 }, { width: '100%', maxWidth: 1000, alignSelf: 'center' }]}
          ListHeaderComponent={
            // Stock page look (2026-12-16): one white filter card; the count + sort in its grey foot
            <View style={{ marginBottom: 12 }}>
              {!narrow && (
                <View style={{ marginBottom: 20 }}>
                  <Text style={st.eyebrow}>EVERY BILL. EVERY RUPEE.</Text>
                  <Text style={st.headCopy}>Every bill you made, ready to open, print or share.</Text>
                </View>
              )}
              <View style={st.controls}>
                <SearchBox style={{ marginBottom: 10 }} value={q} onChangeText={setQ} placeholder="Search by Invoice No., Customer or Shop" />
                <View style={s.row}>
                  <View style={{ flex: 1, marginRight: 8 }}><Dropdown value={shop} options={shops} onSelect={setShop} /></View>
                  <View style={{ flex: 1 }}><Dropdown value={date} options={DATES} onSelect={setDate} /></View>
                </View>
                <View style={st.meta}>
                  <Text style={{ flex: 1, color: C.mute, fontSize: 13 }}>
                    <Text style={st.count}>{shown.length} invoice{shown.length === 1 ? '' : 's'}</Text>
                  </Text>
                  <Dropdown inline value={sort} options={SORTS} onSelect={setSort} />
                </View>
              </View>
            </View>}
          ListEmptyComponent={
            <View style={st.empty}>
              <View style={st.emptyIcon}><DocIcon /></View>
              <Text style={st.emptyTitle}>{list.length ? 'No Matching Invoices' : 'No Customer Invoices Yet'}</Text>
              <Text style={st.emptyText}>{list.length ? 'Try another search, shop or date.' : 'Create one from New Bill.'}</Text>
            </View>}
          renderItem={({ item }) => <InvoiceCard i={item} lines={linesOf[item.id]} onOpen={open}
            onDelete={canDelete ? x => askDeleteInvoice(x, () => setReload(n => n + 1)) : null}
            onDeleteLine={canDelete ? (x, l, ls) => askDeleteLine(x, l, ls, () => setReload(n => n + 1)) : null} />} />
      )}
      {/* the total of the listed invoices: fixed at the bottom, does not scroll (Stock page Total bar, Yamuna 2026-12-16) */}
      {!!shown.length && (
        <View style={st.totalBar}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={st.totalLabel}>Total Invoice Amount</Text>
            <Text style={st.totalSmall} numberOfLines={1}>{shown.length} invoice{shown.length === 1 ? '' : 's'} · {q.trim() || shop !== 'all' || date !== 'all' ? 'Invoices listed' : 'All invoices'}</Text>
          </View>
          <Text style={st.totalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>₹{money(shown.reduce((n, i) => n + (Number(i.total) || 0), 0))}</Text>
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  totalBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 22, backgroundColor: '#0E2A3A' },
  totalLabel: { color: '#fff', fontSize: 14, fontWeight: '800' },
  totalSmall: { color: 'rgba(255,255,255,0.68)', fontSize: 11, marginTop: 4 },
  totalValue: { color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: -0.6, marginLeft: 12, maxWidth: 230 },
  eyebrow: { color: '#064A47', fontSize: 10, fontWeight: '800', letterSpacing: 1.8, marginBottom: 8 },
  headCopy: { color: C.mute, marginTop: 4, fontSize: 14 },
  controls: { paddingTop: 15, paddingHorizontal: 15, borderWidth: 1, borderColor: C.line, borderRadius: 15, backgroundColor: '#fff', overflow: 'hidden',
    shadowColor: C.ink, shadowOpacity: 0.04, shadowRadius: 11, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  meta: { flexDirection: 'row', alignItems: 'center', marginTop: 4, marginHorizontal: -15, paddingHorizontal: 15, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg },
  cardWrap: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: C.line, marginBottom: 12, overflow: 'hidden',
    shadowColor: C.ink, shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', paddingVertical: 15, paddingHorizontal: 14 },
  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, marginHorizontal: 12, marginBottom: 8, borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: C.bg },
  lineName: { color: C.ink, fontWeight: '800', fontSize: 13 },
  lineAmt: { color: '#064A47', fontWeight: '800', fontSize: 13 },
  docBox: { width: 43, height: 43, borderRadius: 11, backgroundColor: '#E0F4EE', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  no: { fontSize: 16, fontWeight: '800', color: C.ink, letterSpacing: -0.2 },
  shop: { color: '#064A47', fontSize: 12, marginVertical: 3 },
  amt: { paddingHorizontal: 2 },
  amtT: { color: '#064A47', fontWeight: '800', fontSize: 16, letterSpacing: -0.3 },
  arrow: { width: 28, height: 28, borderRadius: 8, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  count: { fontSize: 14, fontWeight: '800', color: C.ink },
  empty: { alignItems: 'center', paddingVertical: 42, paddingHorizontal: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: '#A9D3C7', borderRadius: 14, backgroundColor: '#fff' },
  emptyIcon: { width: 56, height: 56, borderRadius: 14, backgroundColor: '#E0F4EE', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: 15, fontSize: 17, fontWeight: '800', color: C.ink },
  emptyText: { marginTop: 7, color: C.mute, fontSize: 13, textAlign: 'center' },
});
