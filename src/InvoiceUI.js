import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { titleCase } from './ui';
import FontIcon from './FontIcon';

// Building blocks of the supplier invoice page: a section with a dark green header (icon, title, pencil, chevron),
// a value tile, a small badge and a green total box.
export const G = { head: '#E2F1EB', dark: '#0E5A3C', soft: '#E6F4EA', green: '#1B7A3E', greenBg: '#DDF3E2', ink: '#13282F', mute: '#5E7070', line: '#DAE5E2' };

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
        <TouchableOpacity onPress={() => setOn(x => !x)} hitSlop={8} style={st.btn} accessibilityLabel={on ? 'Fold' : 'Open'}>
          {/* the Stock page arrow box (2026-12-16) */}
          <View style={[st.expand, on && { backgroundColor: '#fff' }]}>
            <View style={{ transform: [{ rotate: on ? '180deg' : '0deg' }] }}>
              <FontIcon name="chevron-down" size={15} color={on ? G.dark : G.mute} center />
            </View>
          </View>
        </TouchableOpacity>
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
  // Stock page look (2026-12-16): rounded white cards with a soft shadow, bold titles
  section: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: G.line, marginBottom: 13, overflow: 'hidden',
    shadowColor: G.ink, shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 1 },
  head: { flexDirection: 'row', alignItems: 'center', backgroundColor: G.head, paddingLeft: 15, paddingRight: 8, minHeight: 50 },
  icon: { color: G.dark, fontSize: 18, marginRight: 12, width: 24, textAlign: 'center' },
  title: { color: G.ink, fontSize: 16, fontWeight: '800', flexShrink: 1, letterSpacing: -0.2 },
  btn: { width: 38, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  expand: { width: 29, height: 29, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' },
  tile: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: G.line, padding: 12 },
  tileIcon: { fontSize: 20, color: G.dark, marginRight: 10 },
  tileLabel: { color: G.mute, fontSize: 11, fontWeight: '700' },
  tileValue: { color: G.ink, fontSize: 16, fontWeight: '800', marginTop: 3, letterSpacing: -0.2 },
  badge: { backgroundColor: G.soft, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2, marginLeft: 8 },
});
