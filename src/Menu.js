import React, { useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { C } from './ui';

// [screen, label, sub-items]. A menu item with sub-items is a heading; each
// sub-item opens the screen with { type } so it lands on that list.
export const MENU = [
  ['Home', 'Home'], ['Bill', 'New bill'], ['Stock', 'Stock'], ['Buyers', 'Buyers'],
  ['Invoices', 'Invoices', [['customer', 'Customer'], ['supplier', 'Supplier']]],
  ['Shop', 'Shop'],
];

const Item = ({ label, on, sub, onPress }) => (
  <TouchableOpacity onPress={onPress}
    style={{ paddingVertical: sub ? 12 : 14, paddingLeft: sub ? 40 : 20, paddingRight: 20, backgroundColor: on ? C.mainSoft : '#fff' }}>
    <Text style={{ fontSize: sub ? 15 : 16, color: C.ink, fontWeight: on ? '700' : '400' }}>{label}</Text>
  </TouchableOpacity>
);

// Hamburger button for the header. Opens the menu as a side sheet.
// `current` is the open screen's name, `currentType` its { type } param (Invoices).
export function MenuButton({ navigation, current, currentType }) {
  const [open, setOpen] = useState(false);
  const go = (name, params) => { setOpen(false); navigation.navigate(name, params); };
  return (
    <View>
      <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="Menu" style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
        {[0, 1, 2].map(i => <View key={i} style={{ width: 22, height: 2.5, backgroundColor: C.ink, marginVertical: 2.5, borderRadius: 2 }} />)}
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        {/* The panel and the dimmed backdrop are siblings, so scrolling the panel never closes it. */}
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView style={{ width: 260, flexGrow: 0, backgroundColor: '#fff' }} contentContainerStyle={{ paddingTop: 50, paddingBottom: 20 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: C.main, paddingHorizontal: 20, marginBottom: 12 }}>ShopBill</Text>
            {MENU.map(([name, label, subs]) => subs ? (
              <View key={name}>
                <Text style={{ fontSize: 16, color: C.ink, paddingTop: 14, paddingBottom: 4, paddingHorizontal: 20 }}>{label}</Text>
                {subs.map(([type, subLabel]) => (
                  <Item key={type} sub label={subLabel} on={current === name && (currentType || subs[0][0]) === type}
                    onPress={() => go(name, { type })} />
                ))}
              </View>
            ) : (
              <Item key={name} label={label} on={current === name} onPress={() => go(name)} />
            ))}
          </ScrollView>
          <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)} accessibilityLabel="Close menu"
            style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }} />
        </View>
      </Modal>
    </View>
  );
}
