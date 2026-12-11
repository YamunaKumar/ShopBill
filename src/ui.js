import React, { useState } from 'react';
import { Text, TextInput, TouchableOpacity, View, StyleSheet, Modal, ScrollView } from 'react-native';
import Calendar, { CalendarIcon } from './Calendar';

// btn: the colour of every button (filled, outline, selected tab / chip)
export const C = { ink: '#16212B', bg: '#F1F3F2', card: '#FFFFFF', line: '#D5DAD8', main: '#0E5A4E', btn: '#0A8F78', mainSoft: '#DCEDE9', warn: '#B3261E', mute: '#5F6B66' };

export const Field = ({ label, style, ...p }) => (
  <View style={[{ marginBottom: 10 }, style]}>
    <Text style={s.label}>{label}</Text>
    <TextInput style={s.input} placeholderTextColor="#9AA5A0" {...p} />
  </View>
);
// Date and time field: typed as YYYY-MM-DD HH:mm, or picked with the calendar icon (opens on the date in the field).
export function DateTimeField({ label, value, onChange, style }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[{ marginBottom: 10 }, style]}>
      <Text style={s.label}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TextInput style={[s.input, { flex: 1, marginRight: 8 }]} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD HH:mm" placeholderTextColor="#9AA5A0" />
        <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="Open the calendar" style={{ paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: C.btn, borderRadius: 6 }}>
          <CalendarIcon />
        </TouchableOpacity>
      </View>
      <Calendar visible={open} value={value} onPick={v => { setOpen(false); onChange(v); }} onClose={() => setOpen(false)} />
    </View>
  );
}
export const Btn = ({ title, onPress, kind = 'main', style, disabled }) => (
  <TouchableOpacity disabled={disabled} onPress={onPress}
    style={[s.btn, kind === 'ghost' && s.ghost, kind === 'danger' && { backgroundColor: C.warn }, disabled && { opacity: 0.4 }, style]}>
    <Text style={[s.btnT, kind === 'ghost' && { color: C.btn }]}>{title}</Text>
  </TouchableOpacity>
);
export const Chip = ({ title, on, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[s.chip, on && { backgroundColor: C.btn, borderColor: C.btn }]}>
    <Text style={{ color: on ? '#fff' : C.ink }}>{title}</Text>
  </TouchableOpacity>
);
// Two-or-more option switch (e.g. Phone | Accessories). options: [{ id, label }]
export const Segmented = ({ value, options, onSelect, gap = 0 }) => (
  <View style={{ flexDirection: 'row', backgroundColor: '#E3E8E6', borderRadius: 8, padding: 3, marginBottom: 12 }}>
    {options.map((o, i) => (
      <TouchableOpacity key={o.id} onPress={() => onSelect(o.id)} accessibilityRole="button"
        style={{ flex: 1, marginLeft: i ? gap : 0, paddingVertical: 9, borderRadius: 6, alignItems: 'center', backgroundColor: value === o.id ? C.btn : 'transparent' }}>
        <Text style={{ fontWeight: '700', color: value === o.id ? '#fff' : C.ink }}>{o.label}</Text>
      </TouchableOpacity>
    ))}
  </View>
);
// Simple combo box: shows the selected option and opens a pick-list. options: [{ id, label }]
export function Dropdown({ label, value, options, onSelect }) {
  const [open, setOpen] = useState(false);
  const sel = options.find(o => o.id === value);
  return (
    <View style={{ marginBottom: 10 }}>
      {!!label && <Text style={s.label}>{label}</Text>}
      <TouchableOpacity style={[s.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]} onPress={() => setOpen(true)}>
        <Text style={{ color: C.ink, fontSize: 15, flex: 1 }} numberOfLines={1}>{sel ? sel.label : 'Select'}</Text>
        <Text style={{ color: C.mute, marginLeft: 8 }}>{'\u25BE'}</Text>
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 8, maxHeight: '70%' }}>
            <ScrollView>
              {options.map(o => (
                <TouchableOpacity key={o.id} onPress={() => { setOpen(false); onSelect(o.id); }}
                  style={{ padding: 14, borderBottomWidth: 1, borderColor: C.line, backgroundColor: o.id === value ? C.mainSoft : '#fff' }}>
                  <Text style={{ color: C.ink, fontSize: 15 }}>{o.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}
// Small barcode-style icon button for search fields.
export const ScanIconButton = ({ onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityLabel="Scan barcode"
    style={{ width: 44, height: 40, marginLeft: 8, borderWidth: 1, borderColor: C.main, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' }}>
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 18 }}>
      {[2, 1, 3, 1, 2, 1, 3].map((w, i) => (
        <View key={i} style={{ width: w, height: i % 3 === 1 ? 14 : 18, backgroundColor: C.main, marginRight: 2 }} />
      ))}
    </View>
  </TouchableOpacity>
);
export const Card = ({ children, style }) => <View style={[s.card, style]}>{children}</View>;
export const H = ({ children }) => <Text style={s.h}>{children}</Text>;

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, padding: 14 },
  label: { fontSize: 12, color: C.mute, marginBottom: 3 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, color: C.ink },
  btn: { backgroundColor: C.btn, borderRadius: 6, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center' },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.btn },
  btnT: { color: '#fff', fontWeight: '600', fontSize: 15 },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, backgroundColor: '#fff' },
  card: { backgroundColor: C.card, borderRadius: 8, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: C.line },
  h: { fontSize: 17, fontWeight: '700', color: C.ink, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
  mute: { color: C.mute, fontSize: 12 },
});
