import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { fmtDate, fmtInput, parseDate, parseInput } from './dt';

// A calendar for the date and time fields: opens on the date already in the field (today if the field is empty or
// not a valid date). Pick a day, set the time, OK writes "YYYY-MM-DD HH:mm" back. No native date picker needed.
const DARK = '#0E5A3C', BTN = '#0A8F78', SHADE = '#E2F1EB', INK = '#14213D', MUTE = '#5F6B66', LINE = '#DCE5DF';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const p2 = n => String(n).padStart(2, '0');

// dateOnly: no time row, OK writes "YYYY-MM-DD"
export default function Calendar({ visible, value, onPick, onClose, dateOnly }) {
  const [sel, setSel] = useState(new Date());
  const [view, setView] = useState({ y: 0, m: 0 }); // the month shown
  const [hh, setHh] = useState('00');
  const [mm, setMm] = useState('00');

  // opened: start on the field's date and time
  useEffect(() => {
    if (!visible) return;
    const iso = dateOnly ? parseDate(value) : parseInput(value);
    const d = iso ? new Date(iso) : new Date();
    setSel(d);
    setView({ y: d.getFullYear(), m: d.getMonth() });
    setHh(p2(d.getHours()));
    setMm(p2(d.getMinutes()));
  }, [visible, value]);

  const first = new Date(view.y, view.m, 1).getDay();
  const days = new Date(view.y, view.m + 1, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const today = new Date();
  const same = (d, n) => d.getFullYear() === view.y && d.getMonth() === view.m && d.getDate() === n;
  const move = k => setView(v => { const d = new Date(v.y, v.m + k, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  const ok = () => {
    if (dateOnly) return onPick(fmtDate(sel));
    const h = Math.min(23, Number(hh) || 0), mi = Math.min(59, Number(mm) || 0);
    onPick(fmtInput(new Date(sel.getFullYear(), sel.getMonth(), sel.getDate(), h, mi)));
  };

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={st.back}>
        <View style={st.box}>
          <View style={st.head}>
            <TouchableOpacity onPress={() => move(-1)} hitSlop={10} style={st.nav}><Text style={st.navT}>{'‹'}</Text></TouchableOpacity>
            <Text style={st.month}>{MONTHS[view.m]} {view.y}</Text>
            <TouchableOpacity onPress={() => move(1)} hitSlop={10} style={st.nav}><Text style={st.navT}>{'›'}</Text></TouchableOpacity>
          </View>
          <View style={st.row}>{DAYS.map(d => <Text key={d} style={st.dow}>{d}</Text>)}</View>
          {Array.from({ length: cells.length / 7 }, (_, w) => (
            <View key={w} style={st.row}>
              {cells.slice(w * 7, w * 7 + 7).map((n, i) => {
                const on = n && same(sel, n), now = n && same(today, n);
                return (
                  <TouchableOpacity key={i} disabled={!n} onPress={() => setSel(new Date(view.y, view.m, n))} style={st.cell}>
                    <View style={[st.day, now && { borderWidth: 1, borderColor: BTN }, on && { backgroundColor: BTN }]}>
                      <Text style={{ color: on ? '#fff' : INK, fontWeight: on ? '800' : '400' }}>{n || ''}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
          {!dateOnly && <View style={st.time}>
            <Text style={{ color: MUTE, marginRight: 10 }}>Time</Text>
            <TextInput style={st.tIn} value={hh} keyboardType="number-pad" maxLength={2} onChangeText={v => setHh(v.replace(/\D/g, ''))} />
            <Text style={{ fontSize: 18, color: INK, marginHorizontal: 6 }}>:</Text>
            <TextInput style={st.tIn} value={mm} keyboardType="number-pad" maxLength={2} onChangeText={v => setMm(v.replace(/\D/g, ''))} />
            <Text style={{ color: MUTE, marginLeft: 10 }}>(24 hour)</Text>
          </View>}
          <View style={{ flexDirection: 'row', padding: 12 }}>
            <TouchableOpacity onPress={onClose} style={[st.btn, { backgroundColor: '#fff', borderWidth: 1, borderColor: BTN, marginRight: 8 }]}>
              <Text style={{ color: BTN, fontWeight: '700' }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={ok} style={[st.btn, { backgroundColor: BTN }]}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// A small calendar drawn with views (the button next to a date field)
export const CalendarIcon = ({ color = BTN, size = 22 }) => (
  <View style={{ width: size, height: size, borderWidth: 2, borderColor: color, borderRadius: 4, overflow: 'hidden' }}>
    <View style={{ height: size * 0.28, backgroundColor: color }} />
    <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', padding: 2, justifyContent: 'space-between' }}>
      {[0, 1, 2, 3].map(i => <View key={i} style={{ width: size * 0.22, height: size * 0.18, backgroundColor: color, borderRadius: 1, marginBottom: 1 }} />)}
    </View>
  </View>
);

const st = StyleSheet.create({
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 20 },
  box: { backgroundColor: '#fff', borderRadius: 12, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', backgroundColor: SHADE, paddingVertical: 10, paddingHorizontal: 8 },
  nav: { width: 40, alignItems: 'center' },
  navT: { fontSize: 28, color: DARK, lineHeight: 30 },
  month: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: INK },
  row: { flexDirection: 'row', paddingHorizontal: 8 },
  dow: { flex: 1, textAlign: 'center', color: MUTE, paddingVertical: 6, fontWeight: '600' },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 3 },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  time: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderColor: LINE, marginTop: 6, paddingHorizontal: 16, paddingTop: 12 },
  tIn: { width: 52, borderWidth: 1, borderColor: LINE, borderRadius: 6, textAlign: 'center', fontSize: 16, paddingVertical: 6, color: INK },
  btn: { flex: 1, borderRadius: 6, paddingVertical: 11, alignItems: 'center' },
});
