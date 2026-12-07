import React, { useCallback, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, activeShop } from '../db';
import { money } from '../invoice';
import { Card, H, s, C } from '../ui';

const TILES = [
  ['Bill', 'New bill', 'Sell items and make an invoice'],
  ['Stock', 'Stock', 'Phones and accessories'],
  ['Transfers', 'Stock transfer', 'Move stock between your shops, with history'],
  ['Products', 'Products', 'EAN, manufacturer, HSN and GST % of each model'],
  ['Invoices', 'Invoices', 'Customer and supplier invoices'],
  ['Buyers', 'Buyers', 'Buyer history'],
  ['Shop', 'Shop', 'Shop details and GST number'],
];

// Master page: shop summary and shortcuts. Every section is also in the menu (top left).
export default function HomeScreen({ navigation }) {
  const [st, setSt] = useState(null);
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
      const buys = await one('SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM purchases WHERE purchase_date>=?', [today.toISOString()]);
      setSt({ sh, phones: phones.n, tvs: tvs.n, acc: acc.n, sales, buys });
    })();
  }, []));
  return (
    <ScrollView style={s.screen}>
      {st && (
        <Card style={{ backgroundColor: C.mainSoft }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: C.ink }}>{st.sh?.name || 'No shop added yet'}</Text>
          <Text style={s.mute}>GSTIN {st.sh?.gstin || 'not set'}</Text>
          <View style={{ height: 8 }} />
          <Text style={{ color: C.ink }}>In stock: {st.phones} phone(s) · {st.tvs} TV(s) · {st.acc} accessory item(s)</Text>
          <Text style={{ color: C.ink }}>Sales today: {st.sales.n} · Rs. {money(st.sales.t)}</Text>
          <Text style={{ color: C.ink }}>Purchases today: {st.buys.n} · Rs. {money(st.buys.t)}</Text>
        </Card>
      )}
      <H>Go to</H>
      {TILES.map(([name, title, sub]) => (
        <TouchableOpacity key={name} activeOpacity={0.8} onPress={() => navigation.navigate(name)}>
          <Card><Text style={{ fontSize: 16, fontWeight: '700', color: C.main }}>{title}</Text><Text style={s.mute}>{sub}</Text></Card>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}
