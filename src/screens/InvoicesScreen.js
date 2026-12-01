import React, { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db } from '../db';
import { money, printInvoice, shareInvoicePdf } from '../invoice';
import { Btn, Card, Segmented, s, C } from '../ui';
import PurchaseScreen from './PurchaseScreen';

const TYPES = [{ id: 'customer', label: 'Customer invoices' }, { id: 'supplier', label: 'Supplier invoices' }];

// Opened from the menu as Invoices > Customer or Invoices > Supplier ({ type } param).
export default function InvoicesScreen({ navigation, route }) {
  const type = route.params?.type === 'supplier' ? 'supplier' : 'customer';
  const setType = t => navigation.setParams({ type: t });
  const [list, setList] = useState([]);
  useFocusEffect(useCallback(() => {
    db().then(d => d.getAllAsync(
      'SELECT i.*, c.name AS cname FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id ORDER BY i.id DESC LIMIT 200')).then(setList);
  }, []));
  return (
    <View style={s.screen}>
      <Segmented value={type} options={TYPES} onSelect={setType} />
      {type === 'supplier' ? <PurchaseScreen /> : (
        <FlatList data={list} keyExtractor={i => String(i.id)}
          ListEmptyComponent={<Text style={s.mute}>No customer invoices yet. Create one from New bill in the menu.</Text>}
          renderItem={({ item: i }) => (
            <Card>
              <Text style={{ fontWeight: '600', color: C.ink }}>{i.number} · Rs. {money(i.total)}</Text>
              <Text style={s.mute}>{i.cname} · {new Date(i.date).toLocaleDateString('en-IN')} · {i.pay_mode}</Text>
              <View style={[s.row, { marginTop: 8 }]}>
                <Btn title="Print" kind="ghost" onPress={() => printInvoice(i.id)} style={{ flex: 1, marginRight: 8 }} />
                <Btn title="Share PDF" onPress={() => shareInvoicePdf(i.id)} style={{ flex: 1 }} />
              </View>
            </Card>)} />
      )}
    </View>
  );
}
