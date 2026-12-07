import React, {useCallback, useState} from 'react';
import {BackHandler, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {db} from '../db';
import {loadInvoice, money} from '../invoice';
import {catLabel} from '../catalog';
import {G} from '../InvoiceUI';
import {s} from '../ui';
import {dmy} from './InvoicesScreen';
import ImportGroup from '../ImportGroup';

// a sold line as a row of the item popup (view only)
const asRow = l => ({
  ...l.st,
  uid: l.id,
  name: l.name,
  category: l.st.category || (l.imei ? 'phone' : 'accessory'),
  imei: l.imei,
  imei2: l.imei2,
  serial: l.serial,
  qty: l.qty,
  price: l.price, // the price on this bill
  rate: l.st.cost, // the purchase price
  saved: true,
});

// One customer invoice: shop, date, payment mode, customer, every sold item on its own row, and the total.
// The header (App.js) has Back, the PDF view and Share. Tap an item: the item popup, view only.
export default function InvoiceDetailScreen({route, navigation}) {
  const id = route.params?.id;
  const [data, setData] = useState(null);
  const [item, setItem] = useState(null); // the sold line shown in the item popup

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let live = true;
      (async () => {
        const {inv, lines, shop, cust} = await loadInvoice(id);
        // brand, colour and category come from the stock item that was sold
        const d = await db();
        const stock = await d.getAllAsync(
          `SELECT id, brand, color, inch, storage, ram, cost, category, subcategory FROM inventory WHERE id IN (${
            lines.map(() => '?').join(',') || 'NULL'
          })`,
          lines.map(l => l.inventory_id),
        );
        const byId = Object.fromEntries(stock.map(x => [x.id, x]));
        if (live)
          setData({
            inv,
            shop,
            cust,
            lines: lines.map(l => ({...l, st: byId[l.inventory_id] || {}})),
          });
      })();
      // the phone's back button: to the invoice list
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        navigation.navigate('Invoices');
        return true;
      });
      return () => {
        live = false;
        sub.remove();
      };
    }, [id, navigation]),
  );

  if (!data || data.inv.id !== id) return <View style={s.screen} />;
  const {inv, shop, cust, lines} = data;

  return (
    <ScrollView style={s.screen} contentContainerStyle={{paddingBottom: 30}}>
      <View style={st.shopBox}>
        <View style={{flex: 1, paddingRight: 10}}>
          <Text style={st.shopName}>
            {String(shop.name || '').toUpperCase()}
          </Text>
          {!!shop.address && <Text style={st.mute}>{shop.address}</Text>}
        </View>
        <View style={st.meta}>
          <Text style={st.metaT}>
            Invoice Date <Text style={st.metaV}>{dmy(inv.date)}</Text>
          </Text>
          <Text style={st.metaT}>
            Payment Mode <Text style={st.metaV}>{inv.pay_mode || '-'}</Text>
          </Text>
        </View>
      </View>

      <Text style={st.cust}>
        Customer :{' '}
        <Text style={{fontWeight: '700'}}>{cust.name || 'Walk-in'}</Text>
        {cust.mobile ? `  ·  ${cust.mobile}` : ''}
      </Text>

      <View style={st.items}>
        <Text style={st.itemsHead}>Items ({lines.length})</Text>
        {lines.map((l, k) => {
          const x = l.st,
            phone = x.category === 'phone' || (!x.category && l.imei);
          const sub = [
            x.brand,
            x.category === 'tv' ? x.inch : x.color,
            x.category === 'accessory' ? x.subcategory : '',
            x.category ? catLabel(x.category) : '',
          ]
            .filter(Boolean)
            .join(' • ');
          const id1 =
            phone && l.imei
              ? `IMEI No : ${l.imei}${l.imei2 ? ` / ${l.imei2}` : ''}`
              : l.serial
              ? `Serial No : ${l.serial}`
              : '';
          return (
            <TouchableOpacity
              key={l.id}
              onPress={() => setItem(l)}
              activeOpacity={0.6}
              style={[
                st.line,
                k > 0 && {borderTopWidth: 1, borderColor: G.line},
              ]}>
              <View style={st.lineTop}>
                <View style={st.no}>
                  <Text style={st.noT}>{k + 1}</Text>
                </View>
                <View style={{flex: 1}}>
                  <Text style={st.name}>{l.name}</Text>
                  {!!sub && <Text style={st.mute}>{sub}</Text>}
                  {!!id1 && <Text style={st.mute}>{id1}</Text>}
                </View>
              </View>
              <View style={st.lineBottom}>
                <View style={st.qty}>
                  <Text style={st.mute}>
                    Qty : <Text style={st.bold}>{l.qty}</Text>
                  </Text>
                  <Text style={st.mute}>
                    Rate :{' '}
                    <Text style={st.bold}>
                      {'₹ '}
                      {money(l.price)}
                    </Text>
                  </Text>
                </View>
                <View style={st.amt}>
                  <Text style={st.amtL}>Amount</Text>
                  <Text style={st.amtV}>
                    {'₹ '}
                    {money(l.price * l.qty)}
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={st.total}>
        <Text style={st.totalL}>Total Invoice Amount</Text>
        <View style={st.totalBox}>
          <Text style={st.totalV}>
            {'₹ '}
            {money(inv.total)}
          </Text>
        </View>
      </View>
      {!!item && (
        <ImportGroup
          readOnly
          canDelete={false}
          title="Sold item"
          items={[asRow(item)]}
          allRows={[]}
          onPatch={() => {}}
          onRemove={() => {}}
          onClose={() => setItem(null)}
        />
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  shopBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: G.head,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  shopName: {fontSize: 17, fontWeight: '800', color: G.ink},
  meta: {borderLeftWidth: 1, borderColor: '#BFD8CC', paddingLeft: 10},
  metaT: {color: G.ink, fontSize: 12, marginVertical: 1},
  metaV: {color: G.mute},
  cust: {color: G.ink, fontSize: 15, marginHorizontal: 4, marginBottom: 12},
  items: {
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: G.line,
    overflow: 'hidden',
    marginBottom: 12,
  },
  itemsHead: {
    backgroundColor: G.head,
    color: G.ink,
    fontSize: 16,
    fontWeight: '700',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  line: {padding: 12},
  lineTop: {flexDirection: 'row', alignItems: 'flex-start'},
  lineBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginLeft: 40,
  },
  no: {
    width: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: G.head,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  noT: {color: G.ink, fontWeight: '800'},
  name: {fontSize: 15, fontWeight: '700', color: G.ink},
  mute: {color: G.mute, fontSize: 12, marginTop: 1},
  bold: {color: G.ink, fontWeight: '700'},
  qty: {flex: 1, borderLeftWidth: 2, borderColor: G.line, paddingLeft: 10},
  amt: {
    backgroundColor: G.greenBg,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 5,
    alignItems: 'center',
    minWidth: 110,
  },
  amtL: {color: G.ink, fontSize: 11, fontWeight: '600'},
  amtV: {color: G.green, fontSize: 14, fontWeight: '800'},
  total: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: G.head,
    borderRadius: 10,
    paddingLeft: 14,
    overflow: 'hidden',
  },
  totalL: {flex: 1, fontSize: 16, fontWeight: '800', color: G.ink},
  totalBox: {
    backgroundColor: G.dark,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  totalV: {color: '#fff', fontSize: 17, fontWeight: '800'},
});
