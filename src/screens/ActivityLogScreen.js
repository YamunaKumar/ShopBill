// Activity log page (Yamuna, 2026-12-13): opened from the log icon in the Home top bar.
// Every create / edit / delete as [user][date time][page][action], newest first; search; "Share log file" sends
// the lines as a .txt file (phone: share sheet; browser: share or download). Staff see only their own lines.
import React, { useCallback, useState } from 'react';
import { Alert, FlatList, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db } from '../db';
import { isStaff, signedInUser } from '../sync';
import { logLine, logTime } from '../activityLog';
import { shareText } from '../reportExport';
import { G } from '../InvoiceUI';
import { Btn, SearchBox, s } from '../ui';

const SHOW = 300; // lines drawn on the page (the shared file has them all)

export default function ActivityLogScreen() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const d = await db();
    let list = await d.getAllAsync('SELECT at, user, ui, action FROM activity_log ORDER BY at DESC, id DESC');
    if (isStaff()) {
      const u = await signedInUser().catch(() => null);
      const me = u ? (u.email || (u.phone ? `+91 ${u.phone}` : '')) : '';
      list = list.filter(r => r.user === me);
    }
    setRows(list);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? rows.filter(r => { const t = logLine(r).toLowerCase(); return words.every(w => t.includes(w)); }) : rows;

  const share = async () => {
    if (!shown.length) return Alert.alert('Nothing to share', 'The log has no lines yet.');
    setBusy(true);
    try {
      // oldest first in the file, like a diary
      const text = `ShopBill activity log, made ${logTime()}${words.length ? `, search "${q.trim()}"` : ''}\n${'-'.repeat(40)}\n`
        + [...shown].reverse().map(logLine).join('\n') + '\n';
      await shareText(text, `ShopBill-log-${logTime().slice(0, 10)}`);
    } catch (e) {
      Alert.alert('Could not share the log', String((e && e.message) || e));
    } finally { setBusy(false); }
  };

  return (
    <View style={s.screen}>
      <FlatList data={shown.slice(0, SHOW)} keyExtractor={(r, i) => `${r.at}|${i}`} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <SearchBox style={{ marginBottom: 10 }} value={q} onChangeText={setQ} autoCapitalize="none"
              placeholder="Search user, date, page, IMEI, bill no..." />
            <Btn title={busy ? 'Preparing...' : `Share log file (${shown.length} line${shown.length === 1 ? '' : 's'})`} onPress={share} disabled={busy}
              style={{ marginBottom: 12 }} />
            {!rows.length && <Text style={s.mute}>Nothing logged yet. Every bill, stock item, supplier invoice, transfer and shop that is added, changed or deleted is written here.</Text>}
            {!!rows.length && !shown.length && <Text style={s.mute}>No log lines match.</Text>}
          </View>}
        renderItem={({ item: r }) => (
          <View style={{ backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#E3E8E6', padding: 10, marginBottom: 8 }}>
            <Text style={{ color: G.ink, fontWeight: '700', fontSize: 15 }}>{r.action}</Text>
            <Text style={{ color: G.mute, fontSize: 13, marginTop: 3 }}>{r.at} · {r.ui} · {r.user}</Text>
          </View>
        )}
        ListFooterComponent={shown.length > SHOW
          ? <Text style={[s.mute, { textAlign: 'center', marginVertical: 8 }]}>Showing the newest {SHOW} of {shown.length}. The shared file has them all.</Text> : null}
      />
    </View>
  );
}
