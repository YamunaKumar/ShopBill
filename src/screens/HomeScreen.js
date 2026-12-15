import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { isStaff } from '../sync';
import { db, activeShop } from '../db';
import { money } from '../invoice';
import FontIcon from '../FontIcon';
import { Brand, D, MenuButton, MenuList, WorkspaceCard, loadUser } from '../Menu';
import { titleCase } from '../ui';

// Home (Yamuna's design "shopbill-home-menu", 2026-12-13; Bootstrap font icons, src/FontIcon.js).
//  computer (over 900 px): the menu as a sidebar at the left (brand, shop card, WORKSPACE pages, Settings, Log out,
//    "Powered by Maya AI"); top bar "Workspace › Overview", Log, shop avatar.
//  tablet (600-900): ☰ + "ShopBill." in the top bar, no sidebar.
//  both: "YOUR BUSINESS, AT A GLANCE" / "Welcome to ShopBill." / shop + GSTIN; three summary cards; "What would you
//    like to do?" cards (icon, tag, title, line, ↗); "View reports" banner (not staff); footer line.
//  phone (under 600): "Overview" + shop + GSTIN; three equal small cards; "Quick actions" tiles (icon | title + 2-3 word line, 2 columns);
//    no bottom bar (removed by Yamuna 2026-12-13; the ☰ opens the menu). No "Create a bill" button anywhere.
// The top bar of this page is drawn here (App.js hides the navigator header for Home).
const TONE = { teal: [D.teal, D.tealL], amber: [D.amber, D.amberL], blue: [D.blue, D.blueL], violet: [D.violet, D.violetL] };

// [screen, title, line, icon, tone, tag, short line (phone tiles, 2-3 words; Yamuna 2026-12-13)]
const TOOLS = [
  ['Bill', 'New Bill', 'A quick sale. A perfect invoice.', 'receipt', 'teal', 'BILLING', 'Quick sale invoice'],
  ['Stock', 'Stock', 'Every item, right where you need it.', 'box', 'amber', 'INVENTORY', 'Items in shop'],
  ['Transfers', 'Stock Transfer', 'Move stock between your shops.', 'arrow-left-right', 'blue', 'INVENTORY', 'Move between shops'],
  ['Invoices', 'Invoices', 'All your invoices, neatly in one place.', 'file-earmark-text', 'violet', 'BILLING', 'Customer bills'],
  ['Buyers', 'Customers', 'Know your customers. Keep them close.', 'people', 'blue', 'PEOPLE', 'Buyers and history'],
  ['Shop', 'Shop', 'Your shop details and GST settings.', 'shop', 'teal', 'MANAGEMENT', 'Details and GST'],
  ['SupplierInvoices', 'Supplier', 'Suppliers, purchases and history.', 'truck', 'amber', 'PEOPLE', 'Purchase invoices'],
  ['Reports', 'Reports', 'See the bigger picture of your business.', 'bar-chart-line', 'violet', 'INSIGHTS', 'Sales and stock'],
];

// ₹ 1,234 with the paise smaller; the size shrinks when the amount would not fit the card
const Money = ({ v, size, room }) => {
  const [r, p] = money(v).split('.');
  const fs = room ? Math.max(12, Math.min(size, room / ((r.length + 2) * 0.6 + 1.5))) : size;
  return (
    <Text numberOfLines={1} style={{ fontSize: fs, fontWeight: '800', color: D.ink, letterSpacing: -1 }}>
      ₹ {r}<Text style={{ fontSize: fs * 0.62, fontWeight: '400', color: D.subtle }}>.{p || '00'}</Text>
    </Text>
  );
};

// two initials of the shop name
const initials = name => String(name || 'S').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'S';

export default function HomeScreen({ navigation }) {
  const [sum, setSum] = useState(null);
  const [me, setMe] = useState(null);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const phone = width < 600;
  const desk = width > 900;               // sidebar
  const narrowDesk = width <= 1150;
  const staff = isStaff();
  useFocusEffect(useCallback(() => {
    (async () => {
      const d = await db();
      const sh = await activeShop();
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const one = (sql, p = []) => d.getFirstAsync(sql, p);
      const phones = await one("SELECT COUNT(*) n FROM inventory WHERE status='in_stock' AND (category IS NULL OR category='phone')");
      const tvs = await one("SELECT COUNT(*) n FROM inventory WHERE status='in_stock' AND category='tv'");
      const acc = await one("SELECT COALESCE(SUM(qty),0) n FROM inventory WHERE status='in_stock' AND category='accessory'");
      const sales = await one('SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM invoices WHERE date>=?', [today.toISOString()]);
      // today's supplier invoices at the selling price of their items (the main price; purchase price when none is set)
      const buys = await one(`SELECT COUNT(*) n, COALESCE((SELECT SUM(pl.qty * COALESCE(NULLIF(i.price, 0), pl.rate)) FROM purchase_lines pl
          JOIN purchases p2 ON p2.id = pl.purchase_id LEFT JOIN inventory i ON i.id = pl.inventory_id WHERE p2.purchase_date >= ?), 0) t
        FROM purchases WHERE purchase_date>=?`, [today.toISOString(), today.toISOString()]);
      setSum({ sh, phones: phones.n, tvs: tvs.n, acc: acc.n, sales, buys });
      setMe(await loadUser().catch(() => null));
    })();
  }, []));

  const go = (name, params) => navigation.navigate(name, params);
  const tools = TOOLS.filter(([name]) => !(staff && name === 'Reports'));
  const total = sum ? sum.phones + sum.tvs + sum.acc : 0;
  const shopName = sum?.sh?.name || me?.shop || '';

  // sizes that follow the window width (the design's CSS breakpoints)
  const sideW = desk ? (narrowDesk ? 210 : 236) : 0;
  const padH = phone ? 18 : narrowDesk ? 25 : 38;
  const inner = Math.min(1400, width - sideW) - padH * 2;      // width of the page content
  const gap = phone ? 10 : 15;
  const toolW = (inner - gap) / 2;
  const statGap = phone ? 8 : 17;
  const phoneCard = (inner - statGap * 2) / 3;                  // phone: three equal cards

  const statCards = sum && (phone ? (
    <View style={[st.stats, { gap: statGap, marginTop: 16 }]}>
      <PhoneStat title="Stock On Hand" icon="box" tone="teal" w={phoneCard} onPress={() => go('Stock')}
        value={<Text style={st.phoneTotal}>{total}</Text>} pill={`${total} items`} />
      <PhoneStat title="Today’s Sales" icon="arrow-up-right" tone="teal" w={phoneCard}
        value={<Money v={sum.sales.t} size={23} room={phoneCard - 12} />} pill={`${sum.sales.n} ${sum.sales.n === 1 ? 'invoice' : 'invoices'}`} />
      <PhoneStat title="Today’s Purchases" icon="arrow-down-left" tone="amber" w={phoneCard}
        value={<Money v={sum.buys.t} size={23} room={phoneCard - 12} />} pill={`${sum.buys.n} ${sum.buys.n === 1 ? 'purchase' : 'purchases'}`} />
    </View>
  ) : (
    <View style={[st.stats, { gap: statGap, marginTop: 32 }]}>
      <TouchableOpacity activeOpacity={0.85} onPress={() => go('Stock')} style={[st.card, { flex: 1.35 }]}>
        <CardTitle title="Stock On Hand" icon="box" tone="teal" />
        <Text style={st.stockTotal}>{total}<Text style={st.stockNote}>   items in your shop</Text></Text>
        <View style={[st.breakdown, narrowDesk && { gap: 12 }]}>
          <Part icon="phone" n={sum.phones} label="Phones" />
          <Part icon="tv" n={sum.tvs} label="TVs" />
          <Part icon="headphones" n={sum.acc} label="Accessories" />
        </View>
      </TouchableOpacity>
      <View style={[st.card, { flex: 1 }]}>
        <CardTitle title="Today’s Sales" icon="arrow-up-right" tone="teal" />
        <View style={st.moneyBox}><Money v={sum.sales.t} size={30} room={(inner - statGap * 2) / 3.35 - 42} /></View>
        <Foot pill={`${sum.sales.n} ${sum.sales.n === 1 ? 'invoice' : 'invoices'}`} tone="teal" text="Sales today" />
      </View>
      <View style={[st.card, { flex: 1 }]}>
        <CardTitle title="Today’s Purchases" icon="arrow-down-left" tone="amber" />
        <View style={st.moneyBox}><Money v={sum.buys.t} size={30} room={(inner - statGap * 2) / 3.35 - 42} /></View>
        <Foot pill={`${sum.buys.n} ${sum.buys.n === 1 ? 'purchase' : 'purchases'}`} tone="amber" text="Added today" />
      </View>
    </View>
  ));

  return (
    <View style={[st.screen, { paddingTop: insets.top }]}>
      {desk && (
        <View style={[st.side, { width: sideW }]}>
          <ScrollView contentContainerStyle={[st.sideIn, { paddingHorizontal: narrowDesk ? 14 : 20 }]}>
            <View style={{ paddingLeft: 10 }}><Brand /></View>
            <View style={{ marginVertical: 28 }}><WorkspaceCard me={me} onPress={() => go('Shop')} /></View>
            <MenuList navigation={navigation} current="Home" />
            <View style={st.sideBottom}>
              <View style={st.ai}>
                <FontIcon name="stars" size={16} color={D.teal} />
                <Text style={st.aiT}>Powered by <Text style={{ fontWeight: '800', color: D.teal }}>Maya AI</Text></Text>
              </View>
            </View>
          </ScrollView>
        </View>
      )}

      <View style={{ flex: 1 }}>
        {/* top bar */}
        <View style={[st.top, { height: phone ? 65 : desk ? 82 : 72, paddingHorizontal: phone ? 6 : narrowDesk ? 14 : 30 }]}>
          {desk ? (
            <View style={[st.row, { paddingLeft: narrowDesk ? 11 : 8 }]}>
              <Text style={st.crumb}>Workspace</Text>
              <FontIcon name="chevron-right" size={12} color={D.subtle} style={{ marginHorizontal: 10 }} />
              <Text style={[st.crumb, { color: D.ink, fontWeight: '600' }]}>Overview</Text>
            </View>
          ) : (
            <View style={st.row}>
              <MenuButton navigation={navigation} current="Home" color={D.ink} />
              <Brand size={24} />
            </View>
          )}
          <View style={st.row}>
            <TouchableOpacity onPress={() => go('ActivityLog')} accessibilityLabel="Activity log" style={st.logBtn}>
              <FontIcon name="journal-text" size={20} color={D.subtle} />
              <Text style={st.logT}>Log</Text>
            </TouchableOpacity>
            {!phone && <View style={st.topDivider} />}
            <TouchableOpacity onPress={() => go('Shop')} accessibilityLabel="Shop profile" style={[st.row, { paddingHorizontal: 8 }]}>
              <View style={[st.avatar, phone && { width: 32, height: 32, borderRadius: 16 }]}><Text style={st.avatarT}>{initials(shopName)}</Text></View>
              {!narrowDesk && (
                <View style={{ marginLeft: 10 }}>
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: D.ink, maxWidth: 200 }}>{shopName || 'Your shop'}</Text>
                  <Text style={{ fontSize: 11, color: D.subtle, marginTop: 2 }}>{staff ? 'Staff' : 'Shop owner'}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: padH, paddingTop: phone ? 20 : width >= 1600 ? 55 : 40, paddingBottom: phone ? 28 : 24 }}>
          <View style={{ width: '100%', maxWidth: 1400 - padH * 2, alignSelf: 'center' }}>
            {/* welcome */}
            {phone ? (
              <>
                <Text style={[st.h1, { fontSize: 25, letterSpacing: -0.7 }]}>Overview</Text>
                {!!shopName && (
                  <View style={[st.shopInfo, { marginTop: 8 }]}>
                    <FontIcon name="shop" size={14} color={D.subtle} />
                    <Text style={st.shopName}>{shopName}</Text>
                    <Gstin sh={sum?.sh} onPress={() => go('Shop')} />
                  </View>
                )}
              </>
            ) : (
              <>
                <Text style={st.eyebrow}>YOUR BUSINESS, AT A GLANCE</Text>
                <Text style={[st.h1, { fontSize: desk ? 34 : 28 }]}>Welcome to ShopBill<Text style={{ color: D.teal }}>.</Text></Text>
                <Text style={st.lead}>Less busywork. More business. Let’s make today a good one.</Text>
                {!!shopName && (
                  <View style={st.shopInfo}>
                    <FontIcon name="shop" size={14} color={D.subtle} />
                    <Text style={st.shopName}>{shopName}</Text>
                    <Gstin sh={sum?.sh} onPress={() => go('Shop')} />
                  </View>
                )}
              </>
            )}

            {statCards}

            {/* quick actions */}
            <View style={[st.sectionHead, { marginTop: phone ? 22 : 37, marginBottom: phone ? 12 : 19 }]}>
              <View style={{ flex: 1 }}>
                <Text style={st.h2}>{phone ? 'Quick Actions' : 'What Would You Like To Do?'}</Text>
                {!phone && <Text style={st.h2sub}>Everything you need to run your shop, one tap away.</Text>}
              </View>
              {desk && <Text style={st.sectionLabel}>YOUR QUICK ACTIONS</Text>}
            </View>
            <View style={[st.grid, { gap }]}>
              {tools.map(([name, title, line, icon, tone, tag, short]) => {
                const [fg, bg] = TONE[tone];
                return phone ? (
                  <TouchableOpacity key={title} activeOpacity={0.85} onPress={() => go(name)} accessibilityLabel={title} style={[st.tile, { width: toolW }]}>
                    <View style={[st.tileIcon, { backgroundColor: bg }]}><FontIcon name={icon} size={23} color={fg} /></View>
                    <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
                      <Text numberOfLines={1} style={st.tileT}>{title}</Text>
                      <Text numberOfLines={2} style={st.tileS}>{short}</Text>
                    </View>
                  </TouchableOpacity>
                ) : (
                  <Pressable key={title} onPress={() => go(name)} accessibilityRole="button" accessibilityLabel={title}
                    style={({ hovered }) => [st.tool, { width: toolW, padding: width >= 1600 ? 26 : narrowDesk ? 18 : 21 },
                      hovered && { borderColor: D.teal, transform: [{ translateY: -2 }] }]}>
                    <View style={[st.toolIcon, { backgroundColor: bg }]}><FontIcon name={icon} size={25} color={fg} /></View>
                    <View style={{ flex: 1, minWidth: 0, marginLeft: narrowDesk ? 12 : 16 }}>
                      <Text style={st.tag}>{tag}</Text>
                      <Text style={st.toolTitle}>{titleCase(title)}</Text>
                      <Text style={st.toolLine}>{line}</Text>
                    </View>
                    <FontIcon name="arrow-up-right" size={20} color={D.subtle} style={{ marginLeft: 8 }} />
                  </Pressable>
                );
              })}
            </View>

            {!phone && !staff && (
              <View style={st.banner}>
                <FontIcon name="stars" size={24} color={D.teal} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.bannerT}>A little clarity goes a long way.</Text>
                  <Text style={st.bannerS}>Explore your reports to get a fresh perspective on your shop.</Text>
                </View>
                <TouchableOpacity onPress={() => go('Reports')} style={st.row}>
                  <Text style={st.bannerBtn}>View reports</Text>
                  <FontIcon name="arrow-right" size={17} color={D.teal} style={{ marginLeft: 8 }} />
                </TouchableOpacity>
              </View>
            )}
            {!phone && <Text style={st.footer}>ShopBill · Bills, stock &amp; GST — all in one place</Text>}
          </View>
        </ScrollView>

      </View>
    </View>
  );
}

// "· GSTIN 33ABC..." after the shop name; a shop without one shows "GSTIN not set" (tap -> Shop)
function Gstin({ sh, onPress }) {
  if (!sh) return null;
  return (
    <>
      <View style={st.dot} />
      {sh.gstin
        ? <Text style={st.gst}>GSTIN <Text style={{ color: D.ink, fontWeight: '600' }}>{sh.gstin}</Text></Text>
        : <TouchableOpacity onPress={onPress}><Text style={[st.gst, { color: D.amber, fontWeight: '700' }]}>GSTIN not set</Text></TouchableOpacity>}
    </>
  );
}

function CardTitle({ title, icon, tone }) {
  const [fg, bg] = TONE[tone];
  return (
    <View style={st.cardTitle}>
      <Text style={st.cardLabel}>{titleCase(title)}</Text>
      <View style={[st.statIcon, { backgroundColor: bg }]}><FontIcon name={icon} size={19} color={fg} /></View>
    </View>
  );
}
const Foot = ({ pill, tone, text }) => (
  <View style={st.row}>
    <Text style={[st.pill, { backgroundColor: TONE[tone][1], color: TONE[tone][0] }]}>{pill}</Text>
    <Text style={st.footT}>{text}</Text>
  </View>
);
// phone summary card: icon, title, value, pill (all centred, equal size)
function PhoneStat({ title, icon, tone, value, pill, w, onPress }) {
  const [fg, bg] = TONE[tone];
  const Box = onPress ? TouchableOpacity : View;
  return (
    <Box onPress={onPress} activeOpacity={0.85} style={[st.card, st.phoneStat, { width: w }]}>
      <View style={[st.statIcon, { width: 28, height: 28, borderRadius: 8, backgroundColor: bg }]}><FontIcon name={icon} size={16} color={fg} /></View>
      <Text style={st.phoneStatT} numberOfLines={2}>{title}</Text>
      <View style={{ marginTop: 6, marginBottom: 8 }}>{value}</View>
      <Text numberOfLines={1} style={[st.pill, { marginTop: 'auto', fontSize: 10, backgroundColor: bg, color: fg }]}>{pill}</Text>
    </Box>
  );
}
const Part = ({ icon, n, label }) => (
  <View>
    <View style={st.row}>
      <FontIcon name={icon} size={15} color={D.subtle} />
      <Text style={st.partN}>{n}</Text>
    </View>
    <Text style={st.partL}>{label}</Text>
  </View>
);

const soft = { shadowColor: '#122927', shadowOpacity: 0.04, shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, elevation: 1 };
const st = StyleSheet.create({
  screen: { flex: 1, flexDirection: 'row', backgroundColor: D.canvas },
  row: { flexDirection: 'row', alignItems: 'center' },
  side: { backgroundColor: D.surface, borderRightWidth: 1, borderRightColor: D.line },
  sideIn: { flexGrow: 1, paddingTop: 34, paddingBottom: 22 },
  sideBottom: { marginTop: 'auto', paddingTop: 28, paddingHorizontal: 10 },
  ai: { flexDirection: 'row', alignItems: 'center' },
  aiT: { color: D.teal, fontSize: 12, marginLeft: 7 },
  top: { backgroundColor: D.surface, borderBottomWidth: 1, borderBottomColor: D.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  crumb: { color: D.subtle, fontSize: 13 },
  logBtn: { alignItems: 'center', paddingHorizontal: 10, paddingVertical: 2 },
  logT: { color: D.subtle, fontSize: 10, fontWeight: '700', marginTop: 1 },
  topDivider: { width: 1, height: 28, backgroundColor: D.line, marginHorizontal: 8 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: D.tealL, borderWidth: 1, borderColor: D.line, alignItems: 'center', justifyContent: 'center' },
  avatarT: { color: D.teal, fontSize: 12, fontWeight: '800' },
  eyebrow: { color: D.teal, fontSize: 10, fontWeight: '700', letterSpacing: 1.8, marginBottom: 10 },
  h1: { fontWeight: '800', color: D.ink, letterSpacing: -1.3 },
  lead: { fontSize: 13, color: D.subtle, marginTop: 10 },
  shopInfo: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 17 },
  shopName: { color: D.teal, fontWeight: '700', fontSize: 12, marginLeft: 7 },
  dot: { width: 3, height: 3, borderRadius: 2, backgroundColor: D.subtle, marginHorizontal: 9 },
  gst: { color: D.subtle, fontSize: 12 },
  stats: { flexDirection: 'row' },
  card: { backgroundColor: D.surface, borderWidth: 1, borderColor: D.line, borderRadius: 12, padding: 21, ...soft },
  cardTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardLabel: { fontSize: 12, color: D.subtle, flexShrink: 1 },
  statIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  stockTotal: { fontSize: 34, fontWeight: '800', color: D.ink, letterSpacing: -1, marginTop: 4 },
  stockNote: { fontSize: 11, fontWeight: '400', color: D.subtle, letterSpacing: 0 },
  breakdown: { flexDirection: 'row', gap: 17, marginTop: 12 },
  partN: { fontSize: 13, fontWeight: '800', color: D.ink, marginLeft: 6 },
  partL: { fontSize: 10, color: D.subtle, marginTop: 3 },
  moneyBox: { marginTop: 9, marginBottom: 22 },
  pill: { fontSize: 10, paddingVertical: 4, paddingHorizontal: 7, borderRadius: 5, overflow: 'hidden' },
  footT: { fontSize: 10, color: D.subtle, marginLeft: 10 },
  phoneStat: { height: 156, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center' },
  phoneStatT: { fontSize: 11, lineHeight: 14, color: D.subtle, textAlign: 'center', minHeight: 28, maxWidth: 78, marginTop: 7 },
  phoneTotal: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: D.ink, letterSpacing: -1 },
  sectionHead: { flexDirection: 'row', alignItems: 'center' },
  h2: { fontSize: 19, fontWeight: '700', color: D.ink, letterSpacing: -0.5 },
  h2sub: { fontSize: 12, color: D.subtle, marginTop: 6 },
  sectionLabel: { fontSize: 9, letterSpacing: 1.5, color: D.subtle },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tool: { flexDirection: 'row', alignItems: 'center', backgroundColor: D.surface, borderWidth: 1, borderColor: D.line, borderRadius: 11, ...soft },
  toolIcon: { width: 53, height: 55, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  tag: { fontSize: 9, fontWeight: '700', letterSpacing: 1.2, color: D.subtle },
  toolTitle: { fontSize: 16, fontWeight: '700', color: D.ink, marginTop: 5, letterSpacing: -0.3 },
  toolLine: { fontSize: 11, color: D.subtle, marginTop: 5, lineHeight: 16 },
  tile: { height: 80, flexDirection: 'row', alignItems: 'center', backgroundColor: D.surface, borderWidth: 1, borderColor: D.line, borderRadius: 11, paddingHorizontal: 10, ...soft },
  tileIcon: { width: 43, height: 43, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tileT: { fontSize: 13, fontWeight: '700', color: D.ink, letterSpacing: -0.15 },
  tileS: { fontSize: 11, color: D.subtle, marginTop: 2, lineHeight: 14 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 15, marginTop: 27, backgroundColor: D.tealL, borderWidth: 1, borderColor: '#C9E6DB', borderRadius: 12, padding: 21 },
  bannerT: { fontSize: 14, fontWeight: '700', color: D.ink },
  bannerS: { fontSize: 11, color: D.subtle, marginTop: 5 },
  bannerBtn: { color: D.teal, fontWeight: '700', fontSize: 13 },
  footer: { fontSize: 10, color: D.subtle, marginTop: 28 },
});
