import React, { useCallback, useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { db, findManufacturer } from '../db';
import { fmtShow, fmtShowDate } from '../dt';
import { money } from '../invoice';
import { Btn, Card, H, s, C } from '../ui';

const Row = ({ k, v }) => (
  <View style={{ flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderColor: C.line }}>
    <Text style={[s.mute, { width: 130 }]}>{k}</Text>
    <Text style={{ flex: 1, color: C.ink }}>{v === null || v === undefined || v === '' ? '-' : String(v)}</Text>
  </View>
);

// One supplier invoice: its items as a list. Tap an item for the full details in a popup.
export default function PurchaseDetailScreen({ route }) {
  const id = route.params && route.params.id;
  const [head, setHead] = useState(null);
  const [items, setItems] = useState([]);
  const [sel, setSel] = useState(null);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    (async () => {
      const d = await db();
      setHead(await d.getFirstAsync(
        `SELECT p.*, s.name AS sname, s.gstin AS sgstin, sh.name AS shop_name, sh.gstin AS shop_gstin FROM purchases p
         LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN shops sh ON sh.id=p.shop_id WHERE p.id=?`, [id]));
      const rows = await d.getAllAsync(
        `SELECT pl.*, i.brand AS brand, i.qty AS stock_qty, i.status AS stock_status, i.price AS sell_price, pr.manufacturer AS manufacturer, pr.ean AS ean
         FROM purchase_lines pl LEFT JOIN inventory i ON i.id=pl.inventory_id LEFT JOIN products pr ON pr.id=i.product_id
         WHERE pl.purchase_id=? ORDER BY pl.id`, [id]);
      for (const r of rows) if (!r.manufacturer && r.brand) r.manufacturer = await findManufacturer(r.brand);
      setItems(rows);
      setSel(null);
    })();
  }, [id]));

  if (!head) return <View style={s.screen}><Text style={s.mute}>Loading...</Text></View>;
  const amt = r => r.rate * r.qty - (r.disc || 0);
  const cat = r => (r.category === 'accessory' ? `Accessory${r.subcategory ? ` · ${r.subcategory}` : ''}` : r.category === 'tv' ? 'TV' : 'Phone');
  const stock = r => (r.stock_qty === null || r.stock_qty === undefined ? 'Item deleted from stock'
    : r.stock_status === 'sold' || r.stock_qty <= 0 ? 'Sold out (0)' : `${r.stock_qty} available`);

  return (
    <View style={s.screen}>
      <ScrollView>
        <Card style={{ backgroundColor: C.mainSoft }}>
          <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>Invoice {head.invoice_no || '(no number)'}</Text>
          <Text style={{ color: C.ink }}>{head.sname}</Text>
          <Text style={s.mute}>Purchased {fmtShowDate(head.purchase_date)} · {head.shop_name}</Text>
          <Text style={{ fontSize: 22, fontWeight: '700', color: C.ink, marginTop: 4 }}>₹ {money(head.total)}</Text>
        </Card>
        <H>Items ({items.length})</H>
        {items.map(r => (
          <TouchableOpacity key={r.id} activeOpacity={0.8} onPress={() => setSel(r)}>
            <Card>
              <Text style={{ fontWeight: '700', color: C.ink }}>{r.name}</Text>
              <Text style={s.mute}>{cat(r)} · Manufacturer: {r.manufacturer || '-'}</Text>
              <View style={[s.row, { marginTop: 4 }]}>
                <Text style={[s.mute, { flex: 1 }]}>Discount ₹ {money(r.disc || 0)}</Text>
                <Text style={{ color: C.ink, fontWeight: '700' }}>Purchase ₹ {money(amt(r))}</Text>
              </View>
            </Card>
          </TouchableOpacity>))}
        {!items.length && <Text style={s.mute}>No items on this invoice.</Text>}
        <View style={{ height: 30 }} />
      </ScrollView>

      <Modal transparent visible={!!sel} animationType="fade" onRequestClose={() => setSel(null)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setSel(null)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 }}>
          <TouchableOpacity activeOpacity={1} style={{ backgroundColor: '#fff', borderRadius: 10, padding: 16, maxHeight: '85%' }}>
            {!!sel && (
              <ScrollView>
                <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink, marginBottom: 6 }}>{sel.name}</Text>
                <Row k="Supplier" v={head.sname} />
                <Row k="Supplier GSTIN" v={head.sgstin} />
                <Row k="Shop name" v={head.shop_name} />
                <Row k="Shop GSTIN" v={head.shop_gstin} />
                <Row k="Stock available" v={stock(sel)} />
                <Row k="Purchase amount" v={`₹ ${money(amt(sel))}${sel.disc ? ` (discount ₹ ${money(sel.disc)})` : ''}`} />
                <Row k="Brand" v={sel.brand} />
                <Row k="Model" v={sel.name} />
                <Row k="Manufacturer" v={sel.manufacturer} />
                <Row k="HSN" v={sel.hsn} />
                <Row k="GST %" v={sel.gst_rate} />
                <Row k="EAN" v={sel.ean} />
                <Row k="IMEI" v={sel.imei ? `${sel.imei}${sel.imei2 ? ` / ${sel.imei2}` : ''}` : null} />
                <Btn title="Close" kind="ghost" onPress={() => setSel(null)} style={{ marginTop: 12 }} />
              </ScrollView>)}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}
