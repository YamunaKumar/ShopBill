import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { catLabel } from './catalog';
import { money } from './invoice';
import { G as G2 } from './InvoiceUI';
// New Bill only: its colours from before 2026-12-16 (Yamuna: do not change New Bill)
const G = { ...G2, ink: '#14213D', mute: '#5F6B66', line: '#DCE5DF' };
import { Btn } from './ui';

// A bill line's details (read-only): what the stock item is.
export default function ItemInfo({ item, onClose }) {
  if (!item) return null;
  const i = item;
  const tv = i.category === 'tv', phone = (i.category || 'phone') === 'phone';
  const rows = [
    ['Category', catLabel(i.category, i.subcategory)], ['Brand', i.brand], tv ? ['Inch', i.inch ? `${i.inch} Inch` : ''] : ['Colour', i.color],
    ...(phone ? [['Memory', i.storage], ['RAM', i.ram], ['IMEI 1', i.imei], ['IMEI 2', i.imei2]] : []),
    ['Serial No', i.serial], ...(i.category === 'accessory' ? [] : [['HSN', i.hsn]]), // no HSN for accessories (2026-12-13)
    ['GST', `${i.gst_rate ?? 0}%`], ['Selling price', `₹ ${money(i.price)}`],
    ...(phone || tv ? [] : [['In stock', String(i.qty)]]),
  ];
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 18 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, overflow: 'hidden', maxHeight: '85%' }}>
          <View style={{ backgroundColor: G.head, padding: 14 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: G.ink }}>{i.name}</Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 14 }}>
            {rows.map(([k, v]) => (
              <View key={k} style={st.info}>
                <Text style={{ width: 120, color: G.mute }}>{k}</Text>
                <Text style={{ flex: 1, color: G.ink, fontWeight: '600' }}>{v || '-'}</Text>
              </View>
            ))}
            <Btn classic title="Close" onPress={onClose} style={{ marginTop: 14 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  info: { flexDirection: 'row', paddingVertical: 7, borderBottomWidth: 1, borderColor: G.line },
});
