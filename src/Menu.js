import React, { useState } from 'react';
import { Alert, Modal, Text, TouchableOpacity, View } from 'react-native';
import { C } from './ui';
import { isStaff, signOut } from './sync';

// pages staff do not see (Yamuna, 2026-12-11)
const OWNER_ONLY = ['Reports'];

// Log out (last in the menu, 2026-12-11): asks Yes/No, then back to the login page (App.js listens to onSignedOut).
// The data stays on this device; the next sign-in of the same account syncs it again.
const askLogout = () => Alert.alert('Log out', 'Log out of ShopBill on this device?', [
  { text: 'No', style: 'cancel' },
  { text: 'Yes', style: 'destructive', onPress: () => { signOut().catch(e => Alert.alert('Could not log out', String((e && e.message) || e))); } },
]);

export const MENU = [
  ['Home', 'Home'], ['Bill', 'New bill'], ['Stock', 'Stock'], ['Transfers', 'Stock transfer'],['Buyers', 'Customers'], ['Invoices', 'Invoices'], ['Reports', 'Reports'], ['Shop', 'Shop'], ['Cloud', 'Cloud sync'],
];

// Hamburger button for the header. Opens the menu as a side sheet.
export function MenuButton({ navigation, current, color = C.ink }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="Menu" style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
        {[0, 1, 2].map(i => <View key={i} style={{ width: 22, height: 2.5, backgroundColor: color, marginVertical: 2.5, borderRadius: 2 }} />)}
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', flexDirection: 'row' }}>
          <View style={{ width: 260, backgroundColor: '#fff', paddingTop: 50 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: C.main, paddingHorizontal: 20, marginBottom: 12 }}>ShopBill</Text>
            {MENU.filter(([name]) => !(isStaff() && OWNER_ONLY.includes(name))).map(([name, label]) => (
              <TouchableOpacity key={name} onPress={() => { setOpen(false); navigation.navigate(name); }}
                style={{ paddingVertical: 14, paddingHorizontal: 20, backgroundColor: current === name ? C.mainSoft : '#fff' }}>
                <Text style={{ fontSize: 16, color: C.ink, fontWeight: current === name ? '700' : '400' }}>{label}</Text>
              </TouchableOpacity>
            ))}
            <View style={{ height: 1, backgroundColor: C.line, marginVertical: 8, marginHorizontal: 20 }} />
            <TouchableOpacity onPress={() => { setOpen(false); askLogout(); }} accessibilityLabel="Log out"
              style={{ paddingVertical: 14, paddingHorizontal: 20 }}>
              <Text style={{ fontSize: 16, color: C.warn, fontWeight: '700' }}>Log out</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}
