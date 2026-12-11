import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, deleteInvoice } from '../db';
import { currentMember } from '../sync';
import { TrashIcon } from '../ImportGroup';
import { money } from '../invoice';
import { G } from '../InvoiceUI';
import { DocIcon } from '../Icons';
import { Dropdown, Segmented, s, C } from '../ui';
import PurchaseScreen from './PurchaseScreen';

const TYPES = [{ id: 'customer', label: 'Customer invoices' }, { id: 'supplier', label: 'Supplier invoices' }];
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
      try { await deleteInvoice(inv.id); done && done(); }
      catch (e) { Alert.alert('Could not delete the invoice', String((e && e.message) || e)); }
    } },
  ]);
}

// One customer invoice: number, shop, customer, date, payment mode and the amount. Tap: the invoice details.
const InvoiceCard = React.memo(({ i, onOpen, onDelete }) => (
  <TouchableOpacity onPress={() => onOpen(i)} style={st.card} activeOpacity={0.7}>
    <View style={st.docBox}><DocIcon /></View>
    <View style={{ flex: 1, marginRight: 8 }}>
      <Text style={st.no}>{i.number}</Text>
      <Text style={st.shop} numberOfLines={2}>Shop: <Text style={{ fontWeight: '700' }}>{i.sname || '-'}</Text></Text>
      <Text style={s.mute} numberOfLines={1}>{[i.cname || 'Walk-in', dmy(i.date), i.pay_mode].filter(Boolean).join(' • ')}</Text>
    </View>
    <View style={st.amt}><Text style={st.amtT}>{'₹ '}{money(i.total)}</Text></View>
    {onDelete ? (
      <TouchableOpacity onPress={() => onDelete(i)} hitSlop={8} accessibilityLabel="Delete invoice" style={{ paddingHorizontal: 6 }}>
        <TrashIcon color={C.warn} size={20} />
      </TouchableOpacity>
    ) : null}
    <Text style={st.arrow}>{'›'}</Text>
  </TouchableOpacity>
));

export default function InvoicesScreen({ navigation, route }) {
  const [type, setType] = useState('customer');
  // Home's "Supplier" tile opens this page on the supplier tab
  const want = route?.params?.type;
  useEffect(() => { if (want) { setType(want); navigation.setParams({ type: undefined }); } }, [want, navigation]);
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [shop, setShop] = useState('all');
  const [date, setDate] = useState('all');
  const [sort, setSort] = useState('latest');

  const [reload, setReload] = useState(0);
  const canDelete = currentMember()?.role !== 'staff';
  useFocusEffect(useCallback(() => {
    db().then(d => d.getAllAsync(
      'SELECT i.id, i.number, i.date, i.total, i.pay_mode, i.shop_id, i.shop_json, c.name AS cname, c.mobile FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id ORDER BY i.id DESC'))
      .then(rows => setList(rows.map(r => {
        let sname = '';
        try { sname = JSON.parse(r.shop_json || '{}').name || ''; } catch (e) { /* old row without a shop snapshot */ }
        return { ...r, sname };
      })));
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

  const open = useCallback(i => navigation.navigate('InvoiceDetail', { id: i.id, number: i.number }), [navigation]);

  return (
    <View style={s.screen}>
      <Segmented value={type} options={TYPES} onSelect={setType} />
      {type === 'supplier' ? <PurchaseScreen /> : (
        <FlatList data={shown} keyExtractor={i => String(i.id)} keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View>
              <TextInput style={[s.input, { marginBottom: 10 }]} value={q} onChangeText={setQ}
                placeholder="Search by Invoice No., Customer or Shop" placeholderTextColor="#8A9692" />
              <View style={s.row}>
                <View style={{ flex: 1, marginRight: 8 }}><Dropdown value={shop} options={shops} onSelect={setShop} /></View>
                <View style={{ flex: 1 }}><Dropdown value={date} options={DATES} onSelect={setDate} /></View>
              </View>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={st.count}>{shown.length} Invoice{shown.length === 1 ? '' : 's'}</Text>
                <View style={{ width: 190 }}><Dropdown value={sort} options={SORTS} onSelect={setSort} /></View>
              </View>
            </View>}
          ListEmptyComponent={<Text style={s.mute}>{list.length ? 'No invoices match.' : 'No customer invoices yet. Create one from New bill.'}</Text>}
          renderItem={({ item }) => <InvoiceCard i={item} onOpen={open} onDelete={canDelete ? x => askDeleteInvoice(x, () => setReload(n => n + 1)) : null} />} />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, padding: 12, marginBottom: 10, elevation: 1 },
  docBox: { width: 46, height: 46, borderRadius: 8, backgroundColor: G.head, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  no: { fontSize: 16, fontWeight: '800', color: G.ink },
  shop: { color: G.green, fontSize: 13, marginVertical: 1 },
  amt: { backgroundColor: G.greenBg, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  amtT: { color: G.green, fontWeight: '800', fontSize: 15 },
  arrow: { fontSize: 26, color: G.ink, marginLeft: 8 },
  count: { fontSize: 17, fontWeight: '700', color: C.ink, marginBottom: 10 },
});
