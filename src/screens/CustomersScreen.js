import React, { useCallback, useState } from 'react';
import { FlatList, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db } from '../db';
import { Card, Field, s, C } from '../ui';

export default function CustomersScreen() {
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [hist, setHist] = useState([]);

  const load = async () => {
    const d = await db(); const like = `%${q}%`;
    setList(await d.getAllAsync(
      `SELECT c.*, (SELECT COUNT(*) FROM invoices i WHERE i.customer_id=c.id) AS bills FROM customers c
       WHERE c.name LIKE ? OR c.mobile LIKE ? ORDER BY c.name`, [like, like]));
  };
  useFocusEffect(useCallback(() => { load(); }, [q]));

  const toggle = async c => {
    if (open === c.id) return setOpen(null);
    const d = await db();
    setHist(await d.getAllAsync(
      `SELECT l.name, l.imei, l.imei2, l.serial, l.price, i.number, i.date FROM invoice_lines l
       JOIN invoices i ON i.id=l.invoice_id WHERE i.customer_id=? ORDER BY i.date DESC`, [c.id]));
    setOpen(c.id);
  };

  return (
    <View style={s.screen}>
      <Field label="Search by name or mobile" value={q} onChangeText={setQ} />
      <FlatList data={list} keyExtractor={c => String(c.id)}
        ListEmptyComponent={<Text style={s.mute}>Buyers appear here after their first invoice.</Text>}
        renderItem={({ item: c }) => (
          <TouchableOpacity onPress={() => toggle(c)}>
            <Card>
              <Text style={{ fontWeight: '600', color: C.ink }}>{c.name}</Text>
              <Text style={s.mute}>{c.mobile}{c.address ? ` · ${c.address}` : ''} · {c.bills} invoice(s)</Text>
              {open === c.id && hist.map((h, k) => (
                <View key={k} style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderColor: C.line }}>
                  <Text style={{ color: C.ink }}>{h.name}</Text>
                  <Text style={s.mute}>{h.number} · {new Date(h.date).toLocaleDateString('en-IN')} · Rs. {h.price}</Text>
                  {!!h.imei && <Text style={s.mute}>IMEI {h.imei}{h.imei2 ? ` / ${h.imei2}` : ''}{h.serial ? ` · S/N ${h.serial}` : ''}</Text>}
                </View>))}
            </Card>
          </TouchableOpacity>)} />
    </View>
  );
}
