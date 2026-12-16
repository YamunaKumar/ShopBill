import React, { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { clearTransfers, db } from '../db';
import { currentMember } from '../sync';
import { TrashIcon } from '../ImportGroup';
import { logAct } from '../activityLog';
import { Btn, C, Chips, Empty, Heading, Icon, SearchField, ShopName, ShopSelect, StatusBadge, WIDE, fmtWhen, plural, statusOf, toneOf } from '../TransferUI';

// Stock transfer history (Yamuna's design "Stock Transfer", 2026-12-16): heading + New stock transfer, three totals
// (Transfers, Units moved, Reversed), search, shop filter, status chips, then one card per transfer. Tap = the details.
const STATUSES = ['Completed', 'Reversal', 'Reversed'];

export default function TransfersScreen({ navigation }) {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [shop, setShop] = useState('all');
  const [status, setStatus] = useState('All');
  const [tick, setTick] = useState(0); // read again after Clear history
  const canClear = currentMember()?.role !== 'staff';

  useFocusEffect(useCallback(() => {
    db().then(d => d.getAllAsync(
      `SELECT t.*, COALESCE(f.name, 'Deleted shop') AS from_name, COALESCE(o.name, 'Deleted shop') AS to_name, COUNT(l.id) AS lines, COALESCE(SUM(l.qty),0) AS units
         FROM transfers t LEFT JOIN shops f ON f.id=t.from_shop LEFT JOIN shops o ON o.id=t.to_shop
         LEFT JOIN transfer_lines l ON l.transfer_id=t.id GROUP BY t.id ORDER BY t.id DESC`)).then(setList);
  }, [tick])); // eslint-disable-line react-hooks/exhaustive-deps

  // red trash in the history header: removes ALL transfers (after Yes); the stock itself does not move
  const askClear = () => Alert.alert('Clear transfer history?',
    `All ${list.length} stock transfer(s) will be deleted, on every device. Every item stays in the shop it is in now. This cannot be undone.`, [
      { text: 'No', style: 'cancel' },
      { text: 'Yes', style: 'destructive', onPress: () => clearTransfers().then(() => logAct('Stock transfer', `Cleared transfer history (${list.length} transfer(s))`)).then(() => setTick(x => x + 1)).catch(e => Alert.alert('Could not clear', String((e && e.message) || e))) },
    ]);

  // shops in the history (a deleted shop is left out of the filter)
  const shops = useMemo(() => {
    const m = new Map();
    list.forEach(x => { if (x.from_name !== 'Deleted shop') m.set(String(x.from_shop), x.from_name); if (x.to_name !== 'Deleted shop') m.set(String(x.to_shop), x.to_name); });
    return [{ value: 'all', label: 'All shops' }, ...[...m].map(([value, label]) => ({ value, label }))];
  }, [list]);

  const ql = q.trim().toLowerCase();
  const shown = list.filter(x => (status === 'All' || statusOf(x) === status)
    && (shop === 'all' || String(x.from_shop) === shop || String(x.to_shop) === shop)
    && (!ql || [x.number, x.from_name, x.to_name, x.remarks].some(v => String(v || '').toLowerCase().includes(ql))));
  const count = v => list.filter(x => statusOf(x) === v).length;
  const units = list.reduce((n, x) => n + (Number(x.units) || 0), 0);
  const stats = [
    { icon: 'truck', value: list.length, label: 'Transfers' },
    { icon: 'box-seam', value: units, label: 'Units Moved' },
    { icon: 'back', value: count('Reversed'), label: 'Reversed' },
  ];
  const newTransfer = () => navigation.navigate('NewTransfer', { at: Date.now() });

  const header = (
    <View style={st.header}>
      <View style={wide ? st.headingRow : null}>
        {/* phones: no page heading, the top bar already says "Stock Transfer." (Yamuna, 2026-12-16) */}
        {width >= 600 && <Heading wide={wide} eyebrow="MOVE STOCK BETWEEN SHOPS" title="Stock Transfer" copy="Start a new transfer or open an old one to see its details." />}
        <Btn label="New stock transfer" icon="plus" onPress={newTransfer} style={wide ? { marginBottom: 14 } : null} />
      </View>
      <View style={st.stats}>
        {stats.map(x => (
          <View key={x.label} style={[st.stat, wide && st.statWide]}>
            <View style={st.statIcon}><Icon name={x.icon} size={18} color={C.primaryDark} /></View>
            <View style={wide ? null : { alignItems: 'center' }}>
              <Text style={st.statValue}>{x.value}</Text>
              <Text style={st.statLabel}>{x.label}</Text>
            </View>
          </View>
        ))}
      </View>
      <View style={wide ? { flexDirection: 'row', gap: 12 } : { gap: 10 }}>
        <View style={wide ? { flex: 1 } : null}>
          <SearchField label="Search transfers" value={q} onChangeText={setQ} placeholder="Search transfer no., shop or remarks" />
        </View>
        <ShopSelect label="Filter By Shop" showLabel={false} value={shop} options={shops} onChange={setShop} style={wide ? { width: 260 } : null} />
      </View>
      <Chips label="Filter by status" value={status} onChange={setStatus}
        options={[{ key: 'All', label: `All (${list.length})` }, ...STATUSES.map(v => ({ key: v, label: `${v} (${count(v)})` }))]} />
      <View style={st.listHead}>
        <Text accessibilityRole="header" style={st.listTitle}>TRANSFER HISTORY</Text>
        <View style={st.count}><Text style={st.countText}>{shown.length}</Text></View>
        <View style={{ flex: 1 }} />
        {canClear && list.length > 0 && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear transfer history" onPress={askClear} style={st.clear}>
            <TrashIcon color={C.danger} size={18} />
          </Pressable>
        )}
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.canvas }}>
      <FlatList data={shown} keyExtractor={x => String(x.id)} keyboardShouldPersistTaps="handled"
        contentContainerStyle={[st.content, wide && st.contentWide]}
        ListHeaderComponent={header}
        ListEmptyComponent={list.length
          ? <Empty title="No Transfers Found" text="Try another search, shop or status." />
          : <Empty title="No Stock Transfers Yet" text='Tap "New stock transfer" to move stock between your shops.' />}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        renderItem={({ item: x }) => {
          const s = statusOf(x), tone = toneOf(s);
          return (
            <Pressable accessibilityRole="button" accessibilityLabel={`Open ${x.number}`}
              onPress={() => navigation.navigate('TransferDetail', { id: x.id, number: x.number })}
              style={({ pressed }) => [st.record, pressed && { opacity: 0.85 }]}>
              {/* the coloured edge: a strip of its own (Android draws one thick rounded border side badly) */}
              <View style={[st.edge, { backgroundColor: tone.edge }]} />
              <View style={[st.recordIcon, { backgroundColor: tone.soft }]}><Icon name={tone.icon} size={19} color={tone.color} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={st.recordTop}>
                  <Text style={st.recordNumber}>{x.number}</Text>
                  <StatusBadge status={s} />
                </View>
                <View style={st.recordShops}>
                  <ShopName shop={x.from_name} style={st.recordShop} />
                  <Icon name="arrow-right" size={13} color={C.muted} />
                  <ShopName shop={x.to_name} style={st.recordShop} />
                </View>
                <Text style={st.recordMeta}>{fmtWhen(x.transfer_date)} · {plural(Number(x.lines) || 0, 'item')} · {plural(Number(x.units) || 0, 'unit')}</Text>
              </View>
              <Icon name="chevron-right" size={17} color={C.muted} />
            </Pressable>
          );
        }} />
    </View>
  );
}

const st = StyleSheet.create({
  content: { width: '100%', maxWidth: 1120, alignSelf: 'center', paddingTop: 16, paddingHorizontal: 14, paddingBottom: 28 },
  contentWide: { paddingTop: 30, paddingHorizontal: 32 },
  header: { gap: 12, marginBottom: 4 },
  headingRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, minHeight: 104, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 10, borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.surface },
  statWide: { minHeight: 0, flexDirection: 'row', justifyContent: 'flex-start', gap: 12, padding: 16 },
  statIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: C.primarySoft },
  statValue: { color: C.ink, fontSize: 22, fontWeight: '800' },
  statLabel: { color: C.muted, fontSize: 12, fontWeight: '600' },
  listHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  listTitle: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  count: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: C.primarySoft },
  countText: { color: C.primaryDark, fontSize: 11, fontWeight: '800' },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  record: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, paddingLeft: 17, borderWidth: 1, borderColor: C.line, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden' },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  recordIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  recordTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  recordNumber: { color: C.ink, fontSize: 15, fontWeight: '800' },
  recordShops: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 5 },
  recordShop: { color: C.primaryDark, fontSize: 12, fontWeight: '800' },
  recordMeta: { marginTop: 5, color: C.muted, fontSize: 12 },
});
