import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { isStaff } from '../sync';
import { useFocusEffect } from '@react-navigation/native';
import { db, activeShop } from '../db';
import { money } from '../invoice';

// [screen, title, line, icon, accent colour, soft icon background, navigation params]
const TILES = [
  ['Bill', 'New Bill', 'Sell items and make an invoice', '🧾', '#2F6FED', '#E6EEFD'],
  ['Stock', 'Stock', 'Phones, TVs and accessories', '📦', '#3BB54A', '#E7F6E9'],
  ['Transfers', 'Stock Transfer', 'Move stock between your shops, with history', '🔁', '#F28C28', '#FDEFE1'],
  ['Invoices', 'Invoices', 'Customer and supplier invoices', '🗂️', '#8B5CF6', '#F0EAFE'],
  ['Buyers', 'Customers', 'Customer history', '👥', '#1FB5D6', '#E2F6FA'],
  ['Shop', 'Shop', 'Shop details and GST number', '🏪', '#2F6FED', '#E6EEFD'],
  ['Invoices', 'Supplier', 'Supplier invoices and purchase history', '🚚', '#3157C9', '#E6EBFA', { type: 'supplier' }],
  ['Reports', 'Reports', 'Sales, stock availability and stock value', '📊', '#E0457B', '#FCE8EF'],
];

// One number in the summary strip at the top
const Stat = ({ icon, bg, label, value, green, wide }) => (
  <View style={[st.stat, wide ? st.statWide : st.statNarrow]}>
    <View style={[st.statIcon, { backgroundColor: bg }]}><Text style={st.statEmoji}>{icon}</Text></View>
    <View style={st.flex}>
      <Text style={st.statLabel} numberOfLines={1}>{label}</Text>
      <Text style={[st.statValue, green && st.green]} numberOfLines={1}>{value}</Text>
    </View>
  </View>
);

// Master page: shop summary and shortcuts. Every section is also in the menu (top left).
export default function HomeScreen({ navigation }) {
  const [sum, setSum] = useState(null);
  const { width } = useWindowDimensions();
  const twoCols = width >= 720;   // PC / tablet: tiles in two columns, phone: one column
  const wideStats = width >= 900; // PC: all five numbers in one row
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
    })();
  }, []));

  return (
    <ScrollView style={st.screen} contentContainerStyle={st.content}>
      <Text style={st.title}>Welcome to ShopBill</Text>
      <Text style={st.sub}>Manage your shop operations: billing, stock, transfers and more.</Text>
      {!!sum?.sh?.name && <Text style={st.shop}>{sum.sh.name}{sum.sh.gstin ? `  ·  GSTIN ${sum.sh.gstin}` : ''}</Text>}

      {sum && (
        <View style={st.stats}>
          <Stat wide={wideStats} icon="🛒" bg="#E7F6E9" label="In Stock (Phones)" value={sum.phones} green />
          <Stat wide={wideStats} icon="📺" bg="#EEF0F3" label="In Stock (TVs)" value={sum.tvs} green />
          <Stat wide={wideStats} icon="🎧" bg="#FDEFE1" label="In Stock (Accessory)" value={sum.acc} green />
          <Stat wide={wideStats} icon="📄" bg="#E6EEFD" label={`Today's Sales (${sum.sales.n})`} value={`₹ ${money(sum.sales.t)}`} />
          <Stat wide={wideStats} icon="🛍️" bg="#F0EAFE" label={`Today's Purchases (${sum.buys.n})`} value={`₹ ${money(sum.buys.t)}`} />
        </View>
      )}

      <View style={st.grid}>
        {TILES.filter(([name]) => !(isStaff() && name === 'Reports')).map(([name, title, line, icon, accent, soft, params]) => (
          <TouchableOpacity key={title} activeOpacity={0.85} onPress={() => navigation.navigate(name, params)}
            style={[st.tile, { borderLeftColor: accent }, twoCols ? st.half : st.full]} accessibilityLabel={title}>
            <View style={[st.tileIcon, { backgroundColor: soft }]}><Text style={st.tileEmoji}>{icon}</Text></View>
            <View style={st.flex}>
              <Text style={st.tileTitle}>{title}</Text>
              <Text style={st.tileLine}>{line}</Text>
            </View>
            <Text style={st.chev}>›</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
}

const shadow = { shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 };
const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F5F7' },
  content: { padding: 16, paddingBottom: 32 },
  flex: { flex: 1 },
  title: { fontSize: 26, fontWeight: '800', color: '#111' },
  sub: { fontSize: 15, color: '#4B5563', marginTop: 4, marginBottom: 10 },
  shop: { fontSize: 13, fontWeight: '700', color: '#0E5A3C', marginBottom: 14 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: '#fff', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 6, marginBottom: 16, ...shadow },
  stat: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8 },
  statWide: { width: '20%' },
  statNarrow: { width: '50%' },
  statIcon: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  statEmoji: { fontSize: 22 },
  statLabel: { fontSize: 12.5, color: '#374151' },
  statValue: { fontSize: 20, fontWeight: '800', color: '#111' },
  green: { color: '#1B7A3E' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  tile: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 14, borderLeftWidth: 5, padding: 14, marginBottom: 14, ...shadow },
  half: { width: '48.5%' },
  full: { width: '100%' },
  tileIcon: { width: 56, height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  tileEmoji: { fontSize: 28 },
  tileTitle: { fontSize: 18, fontWeight: '800', color: '#111' },
  tileLine: { fontSize: 14, color: '#4B5563', marginTop: 2 },
  chev: { fontSize: 30, color: '#111', marginLeft: 8, marginTop: -4 },
});
