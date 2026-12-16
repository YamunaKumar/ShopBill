import React, { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { C } from './ui';
import { currentMember, isStaff, signedInUser, signOut } from './sync';
import { activeShop, allShops } from './db';
import FontIcon from './FontIcon';

// Colours of Yamuna's Home + menu design ("shopbill-home-menu", 2026-12-13), shared with HomeScreen
export const D = {
  canvas: '#F5F8F7', surface: '#FFFFFF', ink: '#122927', subtle: '#60706E', line: '#E0E8E6',
  teal: '#056E5A', tealL: '#D9F2E8', amber: '#B77016', amberL: '#FFF1DD', blue: '#367AC1', blueL: '#E4F0FD',
  violet: '#7E61B6', violetL: '#F2EDFE', glow: '#3FBE90',
};

// pages staff do not see (Yamuna, 2026-12-11)
const OWNER_ONLY = ['Reports'];

// Log out (last in the menu, 2026-12-11): asks Yes/No, then back to the login page (App.js listens to onSignedOut).
// The data stays on this device; the next sign-in of the same account syncs it again.
export const askLogout = () => Alert.alert('Log out', 'Log out of ShopBill on this device?', [
  { text: 'No', style: 'cancel' },
  { text: 'Yes', style: 'destructive', onPress: () => { signOut().catch(e => Alert.alert('Could not log out', String((e && e.message) || e))); } },
]);

// Who is logged in (2026-12-12): user (e-mail, else mobile), shop, role.
// Staff: the shop they belong to; owner: the billing shop.
export async function loadUser() {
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

// [route, label, icon] in the order of the design; Settings = Cloud sync (account and settings)
export const MENU = [
  ['Home', 'Overview', 'grid-1x2'], ['Bill', 'New Bill', 'receipt'], ['Stock', 'Stock', 'box'],
  ['Transfers', 'Stock Transfer', 'arrow-left-right'],
  // Invoices opens its two sub-items (Yamuna, 2026-12-13)
  ['InvoicesMenu', 'Invoices', 'file-earmark-text', [['Invoices', 'Customer invoices'], ['SupplierInvoices', 'Supplier invoices']]],
  ['Buyers', 'Customers', 'people'], ['Shop', 'Shop', 'shop'], ['Reports', 'Reports', 'bar-chart-line'],
];
// pages opened from a menu page count as that page (the menu marks it)
const PARENT = { InvoiceDetail: 'Invoices', InvoicePdf: 'Invoices', PurchaseDetail: 'SupplierInvoices', NewTransfer: 'Transfers', TransferDetail: 'Transfers', ProductDetail: 'Stock', Products: 'Stock' };

// "More" on the Home bottom bar opens the menu (2026-12-13)
const homeOpeners = new Set();
export const openMenu = () => homeOpeners.forEach(f => f());

// one menu line: icon + label; the open page is teal on light teal with a dot at the right
// sub: a sub-item (indented, no icon); open: true / false = a parent item with its sub-items shown / hidden (chevron)
function NavItem({ icon, label, active, onPress, color, sub, open, bold }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!active }}
      accessibilityLabel={open === undefined ? label : `${label}: ${open ? 'hide' : 'show'} the sub menu`}
      style={({ hovered }) => [{ flexDirection: 'row', alignItems: 'center', paddingVertical: sub ? 9 : 11, paddingHorizontal: 13, paddingLeft: sub ? 45 : 13, marginVertical: 2, borderRadius: 8 },
        active ? { backgroundColor: D.tealL } : hovered ? { backgroundColor: D.canvas } : null]}>
      {sub ? null : <FontIcon name={icon} size={19} color={color || (active || bold ? D.teal : D.subtle)} />}
      <Text style={{ marginLeft: sub ? 0 : 13, flex: 1, fontSize: sub ? 13 : 14, color: color || (active || bold ? D.teal : D.ink), fontWeight: active || color || bold ? '700' : '400' }}>{label}</Text>
      {active ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: D.teal }} /> : null}
      {open === undefined ? null : <FontIcon name={open ? 'chevron-down' : 'chevron-right'} size={13} color={D.subtle} />}
    </Pressable>
  );
}

// The menu itself (the phone drawer and the Home sidebar on a computer): WORKSPACE, the pages, a line, Settings, Log out
export function MenuList({ navigation, current, onDone = () => {} }) {
  const here = PARENT[current] || current;
  const go = name => { onDone(); navigation.navigate(name); };
  const [subOpen, setSubOpen] = useState({}); // parent items whose sub-items are shown (open by default when one of them is the open page)
  return (
    <View>
      <Text style={{ color: D.subtle, fontSize: 10, fontWeight: '700', letterSpacing: 1.7, marginHorizontal: 12, marginBottom: 10 }}>WORKSPACE</Text>
      {MENU.filter(([name]) => !(isStaff() && OWNER_ONLY.includes(name))).map(([name, label, icon, subs]) => {
        if (!subs) return <NavItem key={name} icon={icon} label={label} active={here === name} onPress={() => go(name)} />;
        const inside = subs.some(([n]) => n === here);
        const shown = subOpen[name] ?? inside;
        return (
          <View key={name}>
            <NavItem icon={icon} label={label} bold={inside} open={shown} onPress={() => setSubOpen(o => ({ ...o, [name]: !shown }))} />
            {shown && subs.map(([n, l]) => <NavItem key={n} sub label={l} active={here === n} onPress={() => go(n)} />)}
          </View>
        );
      })}
      <View style={{ height: 1, backgroundColor: D.line, marginTop: 18, marginBottom: 12, marginHorizontal: 10 }} />
      <NavItem icon="gear" label="Settings" active={here === 'Cloud'} onPress={() => go('Cloud')} />
      <NavItem icon="box-arrow-right" label="Log out" color={C.warn} onPress={() => { onDone(); askLogout(); }} />
    </View>
  );
}

// the shop / who is signed in (design "workspace label"): shop icon, shop name, e-mail or mobile and Owner / Staff
export function WorkspaceCard({ me, onPress }) {
  if (!me) return null;
  return (
    <TouchableOpacity onPress={onPress} disabled={!onPress} accessibilityLabel="Shop"
      style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 10, borderWidth: 1, borderColor: D.line, borderRadius: 11 }}>
      <View style={{ width: 38, height: 38, borderRadius: 9, backgroundColor: D.tealL, alignItems: 'center', justifyContent: 'center' }}>
        <FontIcon name="shop" size={19} color={D.teal} />
      </View>
      <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
        <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: D.ink }}>{me.shop || 'Your shop'}</Text>
        <Text numberOfLines={1} style={{ fontSize: 11, color: D.subtle, marginTop: 2 }}>{me.name || 'Not signed in'}</Text>
        <View style={{ alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 5, backgroundColor: me.role === 'Owner' ? D.tealL : D.amberL }}>
          <Text style={{ fontSize: 10, fontWeight: '700', color: me.role === 'Owner' ? D.teal : D.amber }}>{me.role}</Text>
        </View>
      </View>
      {onPress ? <FontIcon name="chevron-right" size={14} color={D.subtle} /> : null}
    </TouchableOpacity>
  );
}

export const Brand = ({ size = 29, text = 'ShopBill' }) => (
  <Text style={{ fontSize: size, fontWeight: '800', letterSpacing: -1.5, color: D.ink }}>{text}<Text style={{ color: D.teal }}>.</Text></Text>
);

// ☰ button for the header. Opens the menu as a drawer from the left.
export function MenuButton({ navigation, current, color = C.ink }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (current !== 'Home') return undefined;
    const f = () => setOpen(true);
    homeOpeners.add(f);
    return () => { homeOpeners.delete(f); };
  }, [current]);
  const [me, setMe] = useState(null);
  useEffect(() => { if (open) loadUser().then(setMe).catch(() => setMe(null)); }, [open]);
  const close = () => setOpen(false);
  return (
    <View>
      <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="Open navigation" style={{ paddingHorizontal: 14, paddingVertical: 8 }}>
        <FontIcon name="list" size={24} color={color} />
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={close}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ width: 300, maxWidth: '88%', backgroundColor: D.surface }}>
            <ScrollView contentContainerStyle={{ paddingTop: 26, paddingHorizontal: 20, paddingBottom: 24 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 10 }}>
                <Brand />
                <TouchableOpacity onPress={close} accessibilityLabel="Close navigation" style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                  <FontIcon name="x" size={24} color={D.subtle} />
                </TouchableOpacity>
              </View>
              <View style={{ marginTop: 22, marginBottom: 22 }}>
                <WorkspaceCard me={me} onPress={() => { close(); navigation.navigate('Shop'); }} />
              </View>
              <MenuList navigation={navigation} current={current} onDone={close} />
            </ScrollView>
          </View>
          <Pressable onPress={close} accessibilityLabel="Close navigation" style={{ flex: 1, backgroundColor: 'rgba(18,41,39,0.45)' }} />
        </View>
      </Modal>
    </View>
  );
}
