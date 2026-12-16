import React, { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db } from '../db';
import { SearchBox } from '../ui';
import FontIcon from '../FontIcon';
import { P } from '../StockItemPopup';

const rupee = v => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Customers (Stock page look, 2026-12-16): one white filter card (search), "N customers", one card per buyer
// (icon, name, mobile · address, bills badge, chevron); open = the items they bought, one grey row each.
export default function CustomersScreen() {
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [hist, setHist] = useState([]);
  const win = useWindowDimensions();
  const narrow = win.width <= 600;

  const load = async () => {
    const d = await db(); const like = `%${q}%`;
    setList(await d.getAllAsync(
      `SELECT c.*, (SELECT COUNT(*) FROM invoices i WHERE i.customer_id=c.id) AS bills,
         (SELECT COALESCE(SUM(i.total), 0) FROM invoices i WHERE i.customer_id=c.id) AS spent FROM customers c
       WHERE c.name LIKE ? OR c.mobile LIKE ? ORDER BY c.name`, [like, like]));
  };
  useFocusEffect(useCallback(() => { load(); }, [q])); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async c => {
    if (open === c.id) return setOpen(null);
    const d = await db();
    setHist(await d.getAllAsync(
      `SELECT l.name, l.imei, l.imei2, l.serial, l.price, l.qty, i.number, i.date FROM invoice_lines l
       JOIN invoices i ON i.id=l.invoice_id WHERE i.customer_id=? ORDER BY i.date DESC`, [c.id]));
    setOpen(c.id);
    return undefined;
  };

  const head = (
    <View style={{ marginBottom: 12 }}>
      {!narrow && (
        <View style={{ marginBottom: 20 }}>
          <Text style={cs.eyebrow}>EVERY BUYER. EVERY BILL.</Text>
          <Text style={cs.headCopy}>Your customers and what they bought.</Text>
        </View>
      )}
      <View style={cs.controls}>
        <SearchBox value={q} onChangeText={setQ} placeholder="Search by name or mobile" style={{ marginBottom: 0 }} />
        <View style={cs.meta}>
          <Text style={{ color: P.muted, fontSize: 13 }}>
            <Text style={{ color: P.ink, fontWeight: '800', fontSize: 14 }}>{list.length} customer{list.length === 1 ? '' : 's'}</Text>
          </Text>
        </View>
      </View>
    </View>
  );

  const card = c => {
    const on = open === c.id;
    return (
      <View style={[cs.card, on && cs.cardOpen]}>
        {on && <View style={cs.bar} />}
        <TouchableOpacity onPress={() => toggle(c)} activeOpacity={0.8} style={[cs.toggle, on && { backgroundColor: '#E8F5F0' }]}>
          {!narrow && <View style={cs.icon}><FontIcon name="person" size={20} color={P.dark} center /></View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={cs.name} numberOfLines={1}>{c.name || 'Walk-in'}</Text>
              <View style={cs.badge}><Text style={cs.badgeText}>{c.bills}</Text></View>
            </View>
            <Text style={cs.desc} numberOfLines={2}>{['+91 ' + c.mobile, c.address].filter(Boolean).join(' · ')}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
            <Text style={cs.amt}>{rupee(c.spent)}</Text>
            <Text style={cs.small}>{c.bills} bill{c.bills === 1 ? '' : 's'}</Text>
          </View>
          <View style={[cs.expand, on && { backgroundColor: '#fff' }]}>
            <View style={{ transform: [{ rotate: on ? '180deg' : '0deg' }] }}>
              <FontIcon name="chevron-down" size={15} color={on ? P.dark : P.muted} center />
            </View>
          </View>
        </TouchableOpacity>
        {on && (
          <View style={cs.details}>
            <Text style={cs.detailHead}>Items Bought <Text style={{ color: P.muted, fontWeight: '600' }}>({hist.length})</Text></Text>
            {!hist.length && <Text style={cs.small}>No items yet.</Text>}
            {hist.map((h, k) => (
              <View key={k} style={cs.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={cs.rowName} numberOfLines={1}>{h.name}</Text>
                  <Text style={cs.small} numberOfLines={1}>{h.number} · {new Date(h.date).toLocaleDateString('en-IN')}</Text>
                  {!!(h.imei || h.serial) && (
                    <Text style={cs.small} numberOfLines={1}>{h.imei ? `IMEI ${h.imei}${h.imei2 ? ` / ${h.imei2}` : ''}` : ''}{h.serial ? `${h.imei ? ' · ' : ''}S/N ${h.serial}` : ''}</Text>
                  )}
                </View>
                <Text style={cs.rowAmt}>{rupee((Number(h.price) || 0) * (Number(h.qty) || 1))}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={cs.screen}>
      <FlatList data={list} keyExtractor={c => String(c.id)} keyboardShouldPersistTaps="handled" extraData={[open, hist]}
        contentContainerStyle={[narrow ? { padding: 13, paddingTop: 18 } : { padding: 24, paddingTop: 34 }, { width: '100%', maxWidth: 1000, alignSelf: 'center' }]}
        ListHeaderComponent={head}
        ListEmptyComponent={
          <View style={cs.empty}>
            <View style={cs.emptyIcon}><FontIcon name="people" size={26} color={P.dark} center /></View>
            <Text style={cs.emptyTitle}>{q ? 'No Matching Customers' : 'No Customers Yet'}</Text>
            <Text style={cs.emptyText}>{q ? 'Try another name or mobile number.' : 'Buyers appear here after their first invoice.'}</Text>
          </View>
        }
        renderItem={({ item }) => card(item)} />
    </View>
  );
}

const cs = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.canvas },
  eyebrow: { color: P.dark, fontSize: 10, fontWeight: '800', letterSpacing: 1.8, marginBottom: 8 },
  headCopy: { color: P.muted, marginTop: 4, fontSize: 14 },
  controls: { paddingTop: 15, paddingHorizontal: 15, borderWidth: 1, borderColor: P.line, borderRadius: 15, backgroundColor: P.surface, overflow: 'hidden',
    shadowColor: P.ink, shadowOpacity: 0.04, shadowRadius: 11, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  meta: { flexDirection: 'row', alignItems: 'center', marginTop: 14, marginHorizontal: -15, paddingHorizontal: 15, paddingVertical: 10, borderTopWidth: 1, borderTopColor: P.line, backgroundColor: P.canvas },
  card: { borderWidth: 1, borderColor: P.line, borderRadius: 14, backgroundColor: P.surface, overflow: 'hidden', marginBottom: 12,
    shadowColor: P.ink, shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  cardOpen: { borderColor: '#B9DDD3' },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: P.primary, zIndex: 2 },
  toggle: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingRight: 14, paddingLeft: 16 },
  icon: { width: 43, height: 43, borderRadius: 11, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  name: { fontSize: 16, fontWeight: '800', color: P.ink, letterSpacing: -0.2, marginRight: 7, flexShrink: 1 },
  badge: { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 6, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: P.dark, fontSize: 11, fontWeight: '800' },
  desc: { color: P.muted, fontSize: 12, marginTop: 4 },
  amt: { color: P.dark, fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  small: { color: P.muted, fontSize: 11, marginTop: 3 },
  expand: { width: 29, height: 29, borderRadius: 8, backgroundColor: P.canvas, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  details: { paddingHorizontal: 14, paddingBottom: 14 },
  detailHead: { fontSize: 13, fontWeight: '800', color: P.ink, paddingTop: 12, paddingBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', padding: 12, borderWidth: 1, borderColor: P.line, borderRadius: 10, backgroundColor: P.canvas, marginBottom: 8 },
  rowName: { color: P.ink, fontSize: 13, fontWeight: '800' },
  rowAmt: { color: P.dark, fontSize: 14, fontWeight: '800', marginLeft: 10 },
  empty: { alignItems: 'center', paddingVertical: 42, paddingHorizontal: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: '#A9D3C7', borderRadius: 14, backgroundColor: P.surface },
  emptyIcon: { width: 56, height: 56, borderRadius: 14, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: 15, fontSize: 17, fontWeight: '800', color: P.ink },
  emptyText: { marginTop: 7, color: P.muted, fontSize: 13, textAlign: 'center' },
});
