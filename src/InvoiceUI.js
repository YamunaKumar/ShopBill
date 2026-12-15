import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { titleCase } from './ui';

// Building blocks of the supplier invoice page: a section with a dark green header (icon, title, pencil, chevron),
// a value tile, a small badge and a green total box.
export const G = { head: '#E2F1EB', dark: '#0E5A3C', soft: '#E6F4EA', green: '#1B7A3E', greenBg: '#DDF3E2', ink: '#14213D', mute: '#5F6B66', line: '#DCE5DF' };

// chevron drawn with two borders of a turned square: up when open, down when closed
export const Chevron = ({ up, color = '#0E5A3C' }) => (
  <View style={{ width: 11, height: 11, borderColor: color, borderTopWidth: 2.5, borderLeftWidth: 2.5,
    transform: [{ translateY: up ? 3 : -3 }, { rotate: up ? '45deg' : '225deg' }] }} />
);

// A section: dark green header with an icon and title; the pencil (when onEdit is given) and the chevron at the right.
// action: an extra header button (e.g. the chart / table switch), shown before the chevron.
export function GSection({ icon, title, onEdit, editing, startOpen = true, action, children }) {
  const [on, setOn] = useState(startOpen);
  return (
    <View style={st.section}>
      <View style={st.head}>
        <TouchableOpacity onPress={() => setOn(x => !x)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
          {!!icon && <Text style={st.icon}>{icon}</Text>}
          <Text style={st.title} numberOfLines={1}>{titleCase(title)}</Text>
        </TouchableOpacity>
        {!!onEdit && (
          <TouchableOpacity onPress={() => { onEdit(); setOn(true); }} accessibilityLabel={`Edit ${title}`} hitSlop={8}
            style={[st.btn, editing && { backgroundColor: 'rgba(14,90,60,0.14)' }]}>
            <Text style={{ color: G.dark, fontSize: 20 }}>{'✎'}</Text>
          </TouchableOpacity>
        )}
        {action || null}
        <TouchableOpacity onPress={() => setOn(x => !x)} hitSlop={8} style={st.btn}><Chevron up={on} /></TouchableOpacity>
      </View>
      {on && <View>{children}</View>}
    </View>
  );
}

// A value tile: icon at the left, a small label and a bold value; green for amounts.
export const Tile = ({ icon, label, value, green, style }) => (
  <View style={[st.tile, green && { backgroundColor: G.greenBg, borderColor: '#B9E3C4' }, style]}>
    {!!icon && <Text style={[st.tileIcon, green && { color: G.green }]}>{icon}</Text>}
    <View style={{ flex: 1 }}>
      <Text style={st.tileLabel}>{titleCase(label)}</Text>
      <Text style={[st.tileValue, green && { color: G.ink }]} numberOfLines={2}>{value || '-'}</Text>
    </View>
  </View>
);

export const Badge = ({ text }) => (
  <View style={st.badge}><Text style={{ color: G.green, fontSize: 12, fontWeight: '600' }}>{text}</Text></View>
);

const st = StyleSheet.create({
  section: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: G.line, marginBottom: 12, overflow: 'hidden', elevation: 1 },
  head: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, paddingLeft: 14, paddingRight: 6, minHeight: 48 },
  icon: { color: G.dark, fontSize: 18, marginRight: 12, width: 24, textAlign: 'center' },
  title: { color: G.ink, fontSize: 17, fontWeight: '700', flexShrink: 1 },
  btn: { width: 38, height: 38, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  tile: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F2F5F3', borderRadius: 8, borderWidth: 1, borderColor: G.line, padding: 10 },
  tileIcon: { fontSize: 20, color: G.dark, marginRight: 10 },
  tileLabel: { color: G.mute, fontSize: 12 },
  tileValue: { color: G.ink, fontSize: 15, fontWeight: '700', marginTop: 2 },
  badge: { backgroundColor: G.soft, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2, marginLeft: 8 },
});
