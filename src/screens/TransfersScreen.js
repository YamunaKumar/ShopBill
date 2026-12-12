import React, { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { clearTransfers, db } from '../db';
import { currentMember } from '../sync';
import { TrashIcon } from '../ImportGroup';
import { G } from '../InvoiceUI';
import { Btn, Dropdown, s, C, SearchBox } from '../ui';
import { dmy } from './InvoicesScreen';
import { logAct } from '../activityLog';

// Stock transfer history: one card per transfer (number, date, from -> to, units, status). Tap: the details.
// "New stock transfer" opens the three-step form (NewTransferScreen).
export const statusBadge = t => (t.status === 'reversed' ? ['Reversed', '#FDECEA', C.warn] : t.reverses_id ? ['Reversal', '#FFF4E0', '#8A5A00'] : ['Completed', G.greenBg, G.green]);

export default function TransfersScreen({ navigation }) {
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [shop, setShop] = useState('all');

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

  const shops = useMemo(() => {
    const m = new Map();
    list.forEach(t => { m.set(t.from_shop, t.from_name); m.set(t.to_shop, t.to_name); });
    return [{ id: 'all', label: 'All shops' }, ...[...m].map(([id, label]) => ({ id: String(id), label: label || `Shop ${id}` }))];
  }, [list]);

  const shown = list.filter(t => {
    const ql = q.trim().toLowerCase();
    return (shop === 'all' || String(t.from_shop) === shop || String(t.to_shop) === shop)
      && (!ql || [t.number, t.from_name, t.to_name, t.remarks].some(v => String(v || '').toLowerCase().includes(ql)));
  });

  return (
    <View style={s.screen}>
      <FlatList data={shown} keyExtractor={t => String(t.id)} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <Btn title="+  New stock transfer" onPress={() => navigation.navigate('NewTransfer', { at: Date.now() })} style={{ marginBottom: 12 }} />
            <SearchBox style={{ marginBottom: 10 }} value={q} onChangeText={setQ} placeholder="Search by transfer no., shop or remarks" />
            <Dropdown value={shop} options={shops} onSelect={setShop} />
            <View style={st.head}>
              <Text style={[st.headT, { flex: 1 }]}>Transfer History ({shown.length})</Text>
              {canClear && list.length > 0 && (
                <TouchableOpacity onPress={askClear} hitSlop={10} accessibilityLabel="Clear transfer history">
                  <TrashIcon color={C.warn} size={20} />
                </TouchableOpacity>
              )}
            </View>
          </View>}
        ListEmptyComponent={<Text style={[s.mute, { padding: 12 }]}>{list.length ? 'No transfers match.' : 'No stock transfers yet. Tap "New stock transfer" to move stock between your shops.'}</Text>}
        renderItem={({ item: t }) => {
          const [label, bg, fg] = statusBadge(t);
          return (
            <TouchableOpacity activeOpacity={0.7} style={st.card} onPress={() => navigation.navigate('TransferDetail', { id: t.id, number: t.number })}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={st.no}>{t.number}</Text>
                  <View style={[st.badge, { backgroundColor: bg }]}><Text style={{ color: fg, fontWeight: '700', fontSize: 12 }}>{label}</Text></View>
                </View>
                <Text style={st.route} numberOfLines={2}>{t.from_name || '-'}  {'→'}  {t.to_name || '-'}</Text>
                <Text style={s.mute}>{dmy(t.transfer_date)} {'•'} {t.lines} item line(s) {'•'} {t.units} unit(s)</Text>
              </View>
              <Text style={st.arrow}>{'›'}</Text>
            </TouchableOpacity>
          );
        }} />
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 10 },
  headT: { color: G.ink, fontSize: 16, fontWeight: '800' },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, padding: 12, marginBottom: 10 },
  no: { fontSize: 16, fontWeight: '800', color: G.ink, marginRight: 8 },
  badge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  route: { color: G.green, fontSize: 14, fontWeight: '600', marginVertical: 2 },
  arrow: { fontSize: 26, color: G.ink, marginLeft: 8 },
});
