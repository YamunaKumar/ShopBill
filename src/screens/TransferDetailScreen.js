import React, { useCallback, useState } from 'react';
import { Alert, BackHandler, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, reverseTransfer } from '../db';
import { catLabel } from '../catalog';
import { logAct } from '../activityLog';
import { BottomBar, Btn, C, Heading, InfoNote, ItemsCard, SummaryAside, TransferSlip, WIDE, fmtWhen, plural, statusOf } from '../TransferUI';

// One stock transfer (Yamuna's design "Stock Transfer", 2026-12-16): the transfer slip, its items (same item
// grouped, IMEIs / serials listed), remarks, a note, and Reverse transfer. A transfer is never deleted: Reverse
// moves the same items back as a new transfer. Computer: the summary at the right; phone: buttons fixed at the bottom.
export default function TransferDetailScreen({ route, navigation }) {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const id = route.params?.id;
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const d = await db();
    const tr = await d.getFirstAsync(
      `SELECT t.*, COALESCE(f.name, 'Deleted shop') AS from_name, COALESCE(o.name, 'Deleted shop') AS to_name,
              (f.id IS NULL OR o.id IS NULL) AS shop_gone, r.number AS rev_of, x.number AS rev_by, x.id AS rev_by_id
         FROM transfers t LEFT JOIN shops f ON f.id=t.from_shop LEFT JOIN shops o ON o.id=t.to_shop
         LEFT JOIN transfers r ON r.id=t.reverses_id LEFT JOIN transfers x ON x.reverses_id=t.id WHERE t.id=?`, [id]);
    const lines = await d.getAllAsync('SELECT * FROM transfer_lines WHERE transfer_id=? ORDER BY id', [id]);
    setData({ t: tr, lines });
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

  if (!data || !data.t || data.t.id !== id) return <View style={{ flex: 1, backgroundColor: C.canvas }} />;
  const { t, lines } = data;
  const status = statusOf(t);
  const units = lines.reduce((n, l) => n + l.qty, 0);
  const reversible = t.status === 'completed' && !t.reverses_id && !t.shop_gone;

  // the same item on several lines (one line per IMEI) shows as one row with its IMEIs / serials
  const rows = [];
  for (const l of lines) {
    const k = `${l.name}|${l.category}|${l.subcategory || ''}`;
    let r = rows.find(x => x.key === k);
    if (!r) { r = { key: k, name: l.name, kind: catLabel(l.category, l.subcategory), quantity: 0, codes: [] }; rows.push(r); }
    r.quantity += l.qty;
    if (l.imei) r.codes.push(`IMEI ${l.imei}`); else if (l.serial) r.codes.push(`S/N ${l.serial}`);
  }
  const note = t.shop_gone
    ? 'One of the shops of this transfer was deleted, so this transfer cannot be reversed. It stays in the history.'
    : status === 'Completed'
      ? 'A completed transfer cannot be deleted. Reverse it to move the same items back; both transfers stay in the history.'
      : status === 'Reversal'
        ? `This transfer moved the items of ${t.rev_of || 'an earlier transfer'} back. It cannot be reversed again.`
        : `This transfer was reversed by ${t.rev_by || 'a later transfer'}, so its items are back in the sending shop.`;

  const linkBtn = t.rev_by_id
    ? <Btn label={`Open ${t.rev_by}`} kind="ghost" onPress={() => navigation.navigate('TransferDetail', { id: t.rev_by_id, number: t.rev_by })} />
    : t.reverses_id
      ? <Btn label={`Open ${t.rev_of}`} kind="ghost" onPress={() => navigation.navigate('TransferDetail', { id: t.reverses_id, number: t.rev_of })} />
      : null;
  const buttons = (
    <>
      <Btn label="Back" kind="ghost" onPress={() => navigation.navigate('Transfers')} />
      {reversible ? <Btn label={busy ? 'Reversing...' : 'Reverse transfer'} icon="back" kind="soft" disabled={busy} onPress={reverse} style={wide ? null : { flex: 1 }} /> : null}
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.canvas }}>
      <ScrollView contentContainerStyle={[st.content, wide && st.contentWide]}>
        <Heading wide={wide} eyebrow="TRANSFER DETAILS" title={t.number} dot={false} />
        <View style={wide ? st.layout : null}>
          <View style={st.panel}>
            <TransferSlip when={t.transfer_date} from={t.from_name} to={t.to_name} status={status}
              fromNote={`${plural(units, 'unit')} sent`} moveNote={`${plural(rows.length, 'item')} · ${plural(units, 'unit')} moved`} toNote={`${plural(units, 'unit')} received`} />
            <ItemsCard title="Items" totalUnits={units}
              rows={rows.map(r => ({ key: r.key, name: r.name, quantity: r.quantity, detail: [r.kind, r.codes.join(', ')].filter(Boolean).join(' · ') }))} />
            <View style={st.remarks}>
              <Text style={st.remarksLabel}>REMARKS</Text>
              <Text style={st.remarksText}>{t.remarks || 'No remarks added'}</Text>
            </View>
            <InfoNote>{note}</InfoNote>
            {!wide && linkBtn}
            {wide ? <View style={st.actions}>{linkBtn}{buttons}</View> : null}
          </View>
          {wide ? (
            <SummaryAside rows={[['Status', status], ['From', t.from_name], ['To', t.to_name], ['When', fmtWhen(t.transfer_date)],
              ['Items', String(rows.length)], ['Units', String(units)]]} />
          ) : null}
        </View>
      </ScrollView>
      {wide ? null : <BottomBar>{buttons}</BottomBar>}
    </View>
  );
}

const st = StyleSheet.create({
  content: { width: '100%', maxWidth: 1120, alignSelf: 'center', paddingTop: 14, paddingHorizontal: 14, paddingBottom: 24 },
  contentWide: { paddingTop: 26, paddingHorizontal: 32, paddingBottom: 40 },
  layout: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  panel: { flex: 1, minWidth: 0, gap: 14 },
  remarks: { padding: 14, borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.surface },
  remarksLabel: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  remarksText: { marginTop: 6, color: C.ink, fontSize: 14 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
});
