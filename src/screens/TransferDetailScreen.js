import React, { useCallback, useState } from 'react';
import { Alert, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, reverseTransfer } from '../db';
import { fmtShow } from '../dt';
import { catLabel } from '../catalog';
import { G } from '../InvoiceUI';
import { Btn, s, titleCase } from '../ui';
import { statusBadge } from './TransfersScreen';
import { logAct } from '../activityLog';

// One stock transfer: number, status, shops, date, remarks, every item (with IMEI / serial) and the total.
// A transfer is never deleted: "Reverse transfer" moves the same items back as a new transfer.
export default function TransferDetailScreen({ route, navigation }) {
  const id = route.params?.id;
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const d = await db();
    const t = await d.getFirstAsync(
      `SELECT t.*, COALESCE(f.name, 'Deleted shop') AS from_name, COALESCE(o.name, 'Deleted shop') AS to_name,
              (f.id IS NULL OR o.id IS NULL) AS shop_gone, r.number AS rev_of, x.number AS rev_by, x.id AS rev_by_id
         FROM transfers t LEFT JOIN shops f ON f.id=t.from_shop LEFT JOIN shops o ON o.id=t.to_shop
         LEFT JOIN transfers r ON r.id=t.reverses_id LEFT JOIN transfers x ON x.reverses_id=t.id WHERE t.id=?`, [id]);
    const lines = await d.getAllAsync('SELECT * FROM transfer_lines WHERE transfer_id=? ORDER BY id', [id]);
    setData({ t, lines });
  }, [id]);

  useFocusEffect(useCallback(() => {
    if (id) load();
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { navigation.navigate('Transfers'); return true; });
    return () => sub.remove();
  }, [id, load, navigation]));

  const reverse = () => Alert.alert('Reverse transfer', `Move every item of ${data.t.number} back from ${data.t.to_name} to ${data.t.from_name}?`, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', style: 'destructive', onPress: async () => {
      setBusy(true);
      try {
        const r = await reverseTransfer(id);
        await logAct('Stock transfer', `Reversed transfer ${data.t.number} as ${r.number}`);
        Alert.alert('Transfer reversed', `The items are back in ${data.t.from_name}. Reversal number: ${r.number}.`);
        load();
      } catch (e) {
        Alert.alert('Could not reverse', `${String((e && e.message) || e)}\n\nNothing was moved.`);
      } finally {
        setBusy(false);
      }
    } },
  ]);

  if (!data || !data.t || data.t.id !== id) return <View style={s.screen} />;
  const { t, lines } = data;
  const [label, bg, fg] = statusBadge(t);
  const units = lines.reduce((n, l) => n + l.qty, 0);

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 30 }}>
      <View style={st.top}>
        <Text style={st.no}>{t.number}</Text>
        <View style={[st.badge, { backgroundColor: bg }]}><Text style={{ color: fg, fontWeight: '800' }}>{label}</Text></View>
      </View>
      <View style={st.box}>
        {[['From shop', t.from_name], ['To shop', t.to_name], ['Transfer date', fmtShow(t.transfer_date)], ['Remarks', t.remarks || '-'],
          ...(t.rev_of ? [['Reverses', t.rev_of]] : []), ...(t.rev_by ? [['Reversed by', t.rev_by]] : [])].map(([k, v], i, a) => (
          <View key={k} style={[st.kv, i === a.length - 1 && { borderBottomWidth: 0 }]}><Text style={st.k}>{titleCase(k)}</Text><Text style={st.v}>{v || '-'}</Text></View>
        ))}
      </View>
      <View style={st.table}>
        <View style={st.thead}><Text style={[st.th, { flex: 1 }]}>Items ({lines.length})</Text><Text style={st.th}>Qty</Text></View>
        {lines.map(l => (
          <View key={l.id} style={st.tr}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={st.name}>{l.name}</Text>
              <Text style={[s.mute, { fontSize: 12 }]}>
                {[catLabel(l.category, l.subcategory), l.imei ? `IMEI ${l.imei}${l.imei2 ? ` / ${l.imei2}` : ''}` : l.serial ? `S/N ${l.serial}` : ''].filter(Boolean).join(' • ')}
              </Text>
            </View>
            <Text style={st.qty}>{l.qty}</Text>
          </View>
        ))}
        <View style={st.total}><Text style={[st.totalT, { flex: 1 }]}>Total Quantity</Text><Text style={st.totalT}>{units}</Text></View>
      </View>
      {t.status === 'completed' && !t.reverses_id && !t.shop_gone && (
        <Btn title={busy ? 'Reversing...' : 'Reverse transfer'} kind="ghost" disabled={busy} onPress={reverse} />
      )}
      <Text style={[s.mute, { marginTop: 10, fontSize: 12 }]}>
        {t.shop_gone
          ? 'One of the shops of this transfer was deleted, so this transfer cannot be reversed. It stays in the history.'
          : 'A completed transfer cannot be deleted. Reverse it to move the same items back; both transfers stay in the history.'}
      </Text>
      {!!t.rev_by_id && <Btn title={`Open reversal ${t.rev_by}`} kind="ghost" style={{ marginTop: 10 }}
        onPress={() => navigation.navigate('TransferDetail', { id: t.rev_by_id, number: t.rev_by })} />}
      {!!t.reverses_id && <Btn title={`Open ${t.rev_of}`} kind="ghost" style={{ marginTop: 10 }}
        onPress={() => navigation.navigate('TransferDetail', { id: t.reverses_id, number: t.rev_of })} />}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, borderRadius: 10, padding: 12, marginBottom: 12 },
  no: { flex: 1, fontSize: 18, fontWeight: '800', color: G.ink },
  badge: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  box: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, marginBottom: 12, paddingHorizontal: 12 },
  kv: { flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderColor: G.line },
  k: { width: 120, color: G.mute },
  v: { flex: 1, color: G.ink, fontWeight: '700' },
  table: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, overflow: 'hidden', marginBottom: 12 },
  thead: { flexDirection: 'row', backgroundColor: G.head, paddingHorizontal: 12, paddingVertical: 10 },
  th: { color: G.ink, fontWeight: '800' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderColor: G.line },
  name: { fontSize: 15, fontWeight: '700', color: G.ink },
  qty: { fontSize: 16, fontWeight: '800', color: G.ink },
  total: { flexDirection: 'row', backgroundColor: G.greenBg, paddingHorizontal: 12, paddingVertical: 12 },
  totalT: { color: G.green, fontWeight: '800', fontSize: 16 },
});
