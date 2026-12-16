import React, { useRef, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View, StyleSheet, Modal, ScrollView, useWindowDimensions } from 'react-native';
import Calendar, { CalendarIcon } from './Calendar';
import FontIcon from './FontIcon';

// btn: the colour of every button (filled, outline, selected tab / chip)
// 2026-12-16: the Stock page look everywhere (design colours P in StockItemPopup.js): canvas #F3F8F6, lines #DAE5E2, ink #13282F
export const C = { ink: '#13282F', bg: '#F3F8F6', card: '#FFFFFF', line: '#DAE5E2', main: '#064A47', btn: '#0A8F78', mainSoft: '#E0F4EE', warn: '#C9302C', mute: '#5E7070' };

export const Field = ({ label, style, ...p }) => (
  <View style={[{ marginBottom: 10 }, style]}>
    <Text style={s.label}>{titleCase(label)}</Text>
    <TextInput style={s.input} placeholderTextColor="#9AA5A0" {...p} />
  </View>
);
// Date and time field: typed as YYYY-MM-DD HH:mm, or picked with the calendar icon (opens on the date in the field).
// dateOnly: a date without time ("YYYY-MM-DD")
export function DateTimeField({ label, value, onChange, style, dateOnly }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[{ marginBottom: 10 }, style]}>
      <Text style={s.label}>{titleCase(label)}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TextInput style={[s.input, { flex: 1, minWidth: 0, marginRight: 8 }]} value={value} onChangeText={onChange} placeholder={dateOnly ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm'} placeholderTextColor="#9AA5A0" />
        <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="Open the calendar" style={{ height: 46, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 11, backgroundColor: C.mainSoft }}>
          <CalendarIcon color={C.main} />
        </TouchableOpacity>
      </View>
      <Calendar visible={open} dateOnly={dateOnly} value={value} onPick={v => { setOpen(false); onChange(v); }} onClose={() => setOpen(false)} />
    </View>
  );
}
// classic: the look from before 2026-12-16, kept for New Bill (Yamuna: "Dont change New Bill")
export const Btn = ({ title, onPress, kind = 'main', style, disabled, classic }) => (
  <TouchableOpacity disabled={disabled} onPress={onPress}
    style={[classic ? old.btn : s.btn, kind === 'ghost' && (classic ? old.ghost : s.ghost), kind === 'danger' && { backgroundColor: classic ? '#B3261E' : C.warn }, disabled && { opacity: 0.4 }, style]}>
    <Text style={[classic ? old.btnT : s.btnT, kind === 'ghost' && { color: C.btn }]}>{title}</Text>
  </TouchableOpacity>
);
export const Chip = ({ title, on, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[s.chip, on && { backgroundColor: C.btn, borderColor: C.btn }]}>
    <Text style={{ color: on ? '#fff' : C.ink, fontSize: 13, fontWeight: '700' }}>{title}</Text>
  </TouchableOpacity>
);
// Two-or-more option switch (e.g. Phone | Accessories). options: [{ id, label }]
// Amount boxes (purchase price, selling price, MRP...): digits and one decimal point only, so "37,499.00" or
// "Rs. 37 499" become "37499.00" / "37499" (no commas, typed, pasted or from the scanner).
export const cleanAmount = v => {
  // a currency word in front ("Rs.", "INR", "₹") goes with its dot; then only digits and dots are kept
  const t = String(v ?? '').replace(/^[^\d]*[A-Za-z₹][^\d]*/, '').replace(/[^\d.]/g, '');
  const i = t.indexOf('.');
  return i < 0 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, '');
};

export const Segmented = ({ value, options, onSelect, gap = 0 }) => (
  <View style={{ flexDirection: 'row', marginBottom: 12 }}>
    {options.map((o, i) => (
      <TouchableOpacity key={o.id} onPress={() => onSelect(o.id)} accessibilityRole="button" accessibilityState={{ selected: value === o.id }}
        style={{ flex: 1, marginLeft: i ? Math.max(gap, 7) : 0, minHeight: 38, justifyContent: 'center', borderRadius: 999, borderWidth: 1.5, alignItems: 'center',
          borderColor: value === o.id ? C.btn : C.line, backgroundColor: value === o.id ? C.btn : '#fff' }}>
        <Text style={{ fontWeight: '700', fontSize: 13, color: value === o.id ? '#fff' : C.mute }}>{o.label}</Text>
      </TouchableOpacity>
    ))}
  </View>
);
// Simple combo box: shows the selected option and opens a pick-list. options: [{ id, label }]
// inline: a small box as wide as its text; the list floats over the page right under the box, lined up with
// its right edge (nothing below moves, no dark popup). Tapping outside the list closes it.
export function Dropdown({ label, value, options, onSelect, inline, classic }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(null); // inline: where the box is on the screen { x, y, w, h }
  const box = useRef(null);
  const win = useWindowDimensions();
  const sel = options.find(o => o.id === value);
  // classic (New Bill): the colours from before 2026-12-16
  const K = classic ? { ink: '#16212B', mute: '#5F6B66', line: '#D5DAD8', mainSoft: '#DCEDE9' } : C;
  const tapBox = () => {
    if (!inline) return setOpen(true);
    if (open) return setOpen(false);
    if (!box.current) return setOpen(true);
    box.current.measureInWindow((x, y, w, h) => { setAt({ x, y, w, h }); setOpen(true); });
    return undefined;
  };
  return (
    <View style={inline ? { alignSelf: 'flex-end' } : { marginBottom: 10 }}>
      {!!label && <Text style={classic ? old.label : s.label}>{titleCase(label)}</Text>}
      <TouchableOpacity ref={box} onPress={tapBox}
        style={[classic ? old.input : s.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, inline && { paddingVertical: 6, minHeight: 38, borderRadius: 9 }]}>
        <Text style={[{ color: K.ink, fontSize: 15 }, !inline && { flex: 1 }]} numberOfLines={1}>{sel ? sel.label : 'Select'}</Text>
        <Text style={{ color: K.mute, marginLeft: 8 }}>{inline && open ? '\u25B4' : '\u25BE'}</Text>
      </TouchableOpacity>
      <Modal transparent visible={!!inline && open && !!at} animationType="none" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)} style={{ flex: 1 }}>
          {!!at && (
            <View style={{ position: 'absolute', top: at.y + at.h + 4, right: Math.max(8, win.width - (at.x + at.w)), minWidth: Math.max(at.w, 160),
              backgroundColor: '#fff', borderWidth: 1, borderColor: K.line, borderRadius: 12, overflow: 'hidden',
              shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 8 }}>
              {options.map(o => (
                <TouchableOpacity key={o.id} onPress={() => { setOpen(false); onSelect(o.id); }}
                  style={{ paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 1, borderColor: K.line, backgroundColor: o.id === value ? K.mainSoft : '#fff' }}>
                  <Text style={{ color: K.ink, fontSize: 15, fontWeight: o.id === value ? '700' : '400' }}>{o.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </TouchableOpacity>
      </Modal>
      <Modal transparent visible={!inline && open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: classic ? 8 : 16, maxHeight: '70%', overflow: 'hidden' }}>
            <ScrollView>
              {options.map(o => (
                <TouchableOpacity key={o.id} onPress={() => { setOpen(false); onSelect(o.id); }}
                  style={{ padding: 14, borderBottomWidth: 1, borderColor: K.line, backgroundColor: o.id === value ? K.mainSoft : '#fff' }}>
                  <Text style={{ color: K.ink, fontSize: 15 }}>{o.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}
// ✕ that empties a search box; shown only while something is typed (Yamuna, 2026-12-13: on every search in the app)
export const ClearX = ({ value, onClear }) => (value ? (
  <TouchableOpacity onPress={() => onClear('')} hitSlop={8} accessibilityLabel="Clear search"
    style={{ paddingHorizontal: 8, alignSelf: 'stretch', justifyContent: 'center' }}>
    <Text style={{ color: '#6B7772', fontSize: 17 }}>{'\u2715'}</Text>
  </TouchableOpacity>
) : null);

// a search box (Stock page look): magnifier at the left, the ✕ clear icon at the right end
export const SearchBox = ({ value, onChangeText, style, ...rest }) => (
  <View style={[s.input, { flexDirection: 'row', alignItems: 'center', paddingVertical: 0, paddingRight: 0, paddingLeft: 13 }, style]}>
    <FontIcon name="search" size={17} color={C.mute} center />
    <TextInput value={value} onChangeText={onChangeText} placeholderTextColor="#8A9A98" {...rest}
      style={{ flex: 1, minWidth: 0, fontSize: 14, color: C.ink, paddingVertical: 9, marginLeft: 10 }} />
    <ClearX value={value} onClear={onChangeText} />
  </View>
);

// Small barcode-style icon button for search fields.
export const ScanIconButton = ({ onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityLabel="Scan barcode"
    style={{ width: 44, height: 40, marginLeft: 8, borderWidth: 1, borderColor: '#B9DDD3', borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: C.mainSoft }}>
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 18 }}>
      {[2, 1, 3, 1, 2, 1, 3].map((w, i) => (
        <View key={i} style={{ width: w, height: i % 3 === 1 ? 14 : 18, backgroundColor: C.main, marginRight: 2 }} />
      ))}
    </View>
  </TouchableOpacity>
);
// Headers: first letter of every word in capitals (Yamuna, 2026-12-15). Only lower-case first letters change, so GST, IMEI, iPhone stay.
export const titleCase = t => (typeof t === 'string' ? t.replace(/(^|[\s(\/])([a-z])/g, (m, p, c) => p + c.toUpperCase()) : t);
export const Card = ({ children, style }) => <View style={[s.card, style]}>{children}</View>;
export const H = ({ children }) => <Text style={s.h}>{children}</Text>;

// the look from before 2026-12-16 (New Bill keeps it: Btn / Dropdown classic)
const old = StyleSheet.create({
  label: { fontSize: 12, color: '#5F6B66', marginBottom: 3 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#D5DAD8', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, color: '#16212B' },
  btn: { backgroundColor: C.btn, borderRadius: 6, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center' },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.btn },
  btnT: { color: '#fff', fontWeight: '600', fontSize: 15 },
});

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, padding: 13 },
  label: { fontSize: 12, color: C.mute, fontWeight: '700', marginBottom: 6 },
  input: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: C.line, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 10, minHeight: 46, fontSize: 15, color: C.ink },
  btn: { backgroundColor: C.btn, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', minHeight: 46 },
  ghost: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: C.btn },
  btnT: { color: '#fff', fontWeight: '800', fontSize: 15 },
  chip: { borderWidth: 1.5, borderColor: C.line, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8, marginRight: 7, backgroundColor: '#fff' },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: C.line,
    shadowColor: C.ink, shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 1 },
  h: { fontSize: 17, fontWeight: '800', color: C.ink, marginBottom: 8, letterSpacing: -0.2 },
  row: { flexDirection: 'row', alignItems: 'center' },
  mute: { color: C.mute, fontSize: 12 },
});
