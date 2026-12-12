import React, { useEffect, useState } from 'react';
import { Alert, Modal, Text, TouchableOpacity, View } from 'react-native';
import { C } from './ui';
import { currentMember, isStaff, signedInUser, signOut } from './sync';
import { activeShop, allShops } from './db';

// pages staff do not see (Yamuna, 2026-12-11)
const OWNER_ONLY = ['Reports'];

// Log out (last in the menu, 2026-12-11): asks Yes/No, then back to the login page (App.js listens to onSignedOut).
// The data stays on this device; the next sign-in of the same account syncs it again.
const askLogout = () => Alert.alert('Log out', 'Log out of ShopBill on this device?', [
  { text: 'No', style: 'cancel' },
  { text: 'Yes', style: 'destructive', onPress: () => { signOut().catch(e => Alert.alert('Could not log out', String((e && e.message) || e))); } },
]);

// Who is logged in (top of the menu, 2026-12-12): user (e-mail, else mobile), shop, role.
// Staff: the shop they belong to; owner: the billing shop.
async function loadUser() {
  const u = await signedInUser().catch(() => null);
  const m = currentMember();
  let shop = null;
  if (m && m.role === 'staff' && m.shop_uid) shop = (await allShops()).find(x => x.uid === m.shop_uid);
  if (!shop) shop = await activeShop().catch(() => null);
  return {
    name: u ? (u.email || (u.phone ? '+91 ' + u.phone : '')) : '',
    shop: shop ? shop.name : '',
    role: m && m.role === 'staff' ? 'Staff' : 'Owner',
  };
}

export const MENU = [
  ['Home', 'Home'], ['Bill', 'New bill'], ['Stock', 'Stock'], ['Transfers', 'Stock transfer'],['Buyers', 'Customers'],
  // Invoices opens its two sub-items (Yamuna, 2026-12-13)
  ['InvoicesMenu', 'Invoices', [['Invoices', 'Customer invoices'], ['SupplierInvoices', 'Supplier invoices']]], ['Reports', 'Reports'], ['Shop', 'Shop'], ['Cloud', 'Cloud sync'],
];

// Hamburger button for the header. Opens the menu as a side sheet.
export function MenuButton({ navigation, current, color = C.ink }) {
  const [open, setOpen] = useState(false);
  const [me, setMe] = useState(null);
  const [subOpen, setSubOpen] = useState({}); // the menu items whose sub-items are shown
  useEffect(() => { if (open) loadUser().then(setMe).catch(() => setMe(null)); }, [open]);
  return (
    <View>
      <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="Menu" style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
        {[0, 1, 2].map(i => <View key={i} style={{ width: 22, height: 2.5, backgroundColor: color, marginVertical: 2.5, borderRadius: 2 }} />)}
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', flexDirection: 'row' }}>
          <View style={{ width: 260, backgroundColor: '#fff', paddingTop: 50 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: C.main, paddingHorizontal: 20, marginBottom: 12 }}>ShopBill</Text>
            {me ? (
              <View style={{ marginHorizontal: 12, marginBottom: 10, padding: 12, borderRadius: 10, backgroundColor: '#E2F1EB' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.btn, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>{(me.name || '?').charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: '#14213D' }}>{me.name || 'Not signed in'}</Text>
                    <View style={{ alignSelf: 'flex-start', marginTop: 3, paddingHorizontal: 8, paddingVertical: 1, borderRadius: 8, backgroundColor: me.role === 'Owner' ? C.btn : '#E8A33D' }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>{me.role}</Text>
                    </View>
                  </View>
                </View>
                {me.shop ? <Text numberOfLines={2} style={{ marginTop: 8, fontSize: 13, color: '#0E5A3C' }}>🏪 {me.shop}</Text> : null}
              </View>
            ) : null}
            {MENU.filter(([name]) => !(isStaff() && OWNER_ONLY.includes(name))).map(([name, label, subs]) => {
              if (!subs) {
                return (
                  <TouchableOpacity key={name} onPress={() => { setOpen(false); navigation.navigate(name); }}
                    style={{ paddingVertical: 14, paddingHorizontal: 20, backgroundColor: current === name ? C.mainSoft : '#fff' }}>
                    <Text style={{ fontSize: 16, color: C.ink, fontWeight: current === name ? '700' : '400' }}>{label}</Text>
                  </TouchableOpacity>
                );
              }
              // a parent item: tap to show / hide its sub-items (shown when one of them is the open page)
              const here = subs.some(([n]) => n === current);
              const shown = subOpen[name] ?? here;
              return (
                <View key={name}>
                  <TouchableOpacity onPress={() => setSubOpen(o => ({ ...o, [name]: !shown }))} accessibilityLabel={`${label}: ${shown ? 'hide' : 'show'} the sub menu`}
                    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 20 }}>
                    <Text style={{ flex: 1, fontSize: 16, color: C.ink, fontWeight: here ? '700' : '400' }}>{label}</Text>
                    <Text style={{ fontSize: 14, color: '#0E5A3C' }}>{shown ? '▾' : '▸'}</Text>
                  </TouchableOpacity>
                  {shown && subs.map(([n, l]) => (
                    <TouchableOpacity key={n} onPress={() => { setOpen(false); navigation.navigate(n); }}
                      style={{ paddingVertical: 12, paddingLeft: 38, paddingRight: 20, backgroundColor: current === n ? C.mainSoft : '#fff' }}>
                      <Text style={{ fontSize: 15, color: C.ink, fontWeight: current === n ? '700' : '400' }}>{l}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              );
            })}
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
