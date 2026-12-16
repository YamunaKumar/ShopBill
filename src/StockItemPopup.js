import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import FontIcon from './FontIcon';
import { TrashIcon } from './ImportGroup';
import { fmtShowDate } from './dt';

// The Stock item popup (Yamuna's design "StockItemPopup", 2026-12-16): a bottom sheet on phones, a centred card on
// larger screens. Header: icon, name, "Phone · Brand", pencil (onEdit = the full edit page), red trash (onRemove,
// asks Yes/No in the caller), ✕. Pills: In stock / Sold, IMEI pending (phones without IMEI 1). Details: spec tiles
// (Storage, RAM, Colour / Inch / Type) and a list (IMEI 1, IMEI 2, Serial No, Purchased On). Pricing: quantity
// (− / + only for items counted by qty: accessories, TVs without a serial), purchase price (locked), selling price
// (typed), profit or loss per unit. Dark footer: Total Gross Price (qty × selling price) and Save (onSave({ qty, price })).
// Colours from the design (stock.css, oklch turned into hex).
export const P = {
  canvas: '#F3F8F6', surface: '#FFFFFF', ink: '#13282F', muted: '#5E7070', line: '#DAE5E2',
  primary: '#0A8F78', dark: '#064A47', soft: '#E0F4EE', navy: '#0E2A3A',
  danger: '#C9302C', dangerSoft: '#FBEAE7', warn: '#8A5A10', warnSoft: '#FBEFD2',
};
const money = v => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const iconOf = c => ((c || 'phone') === 'phone' ? 'phone' : c === 'tv' ? 'tv' : 'headphones');
const typeOf = r => {
  const c = r.category || 'phone';
  return c === 'phone' ? 'Phone' : c === 'tv' ? 'TV' : c === 'accessory' ? 'Accessory' : c;
};

// small drawn marks (no new font icons needed: the app font is cut to the icons it uses)
const CalMark = () => (
  <View style={{ width: 15, height: 15, borderWidth: 1.6, borderColor: P.dark, borderRadius: 3 }}>
    <View style={{ height: 4, backgroundColor: P.dark }} />
  </View>
);
const LockMark = () => (
  <View style={{ alignItems: 'center', marginRight: 6 }}>
    <View style={{ width: 8, height: 6, borderWidth: 1.6, borderBottomWidth: 0, borderColor: P.muted, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
    <View style={{ width: 12, height: 8, borderRadius: 2, backgroundColor: P.muted }} />
  </View>
);
const FieldIcon = ({ kind }) => (
  <View style={ps.fieldIcon}>
    {kind === 'code' ? <FontIcon name="upc-scan" size={15} color={P.dark} center />
      : kind === 'date' ? <CalMark />
      : <Text style={{ color: P.dark, fontSize: 15, fontWeight: '800' }}>#</Text>}
  </View>
);

export default function StockItemPopup({ row, onClose, onSave, onEdit, onRemove }) {
  const win = useWindowDimensions();
  const phone = win.width < 600;
  const cat = row.category || 'phone';
  const sold = row.status === 'sold';
  // counted by qty: accessories and TVs without a serial; phones and TVs with a serial are one unit each
  const qty = Number(row.qty) || 1;
  const cost = Number(row.cost) || 0;
  const selling = Number(row.price) || 0;
  const gstRate = Number(row.gst_rate) || 18;
  const gstAmt = selling > 0 ? Math.round(selling * gstRate / (100 + gstRate) * 100) / 100 : 0;
  const imeiPending = cat === 'phone' && !row.imei ? 1 : 0;
  const editable = !sold;

  const specs = (cat === 'phone' ? [['Storage', row.storage], ['RAM', row.ram], ['Colour', row.color]]
    : cat === 'tv' ? [['Inch', row.inch ? `${row.inch} Inch` : ''], ['Colour', row.color]]
    : [['Type', row.subcategory], ['Colour', row.color]]).filter(([, v]) => v);
  const pdate = row.purchase_date || row.added_on;
  const fields = [
    ...(cat === 'phone' ? [['IMEI 1', row.imei, 'code'], ['IMEI 2', row.imei2, 'code']] : []),
    ['Purchased On', pdate ? fmtShowDate(pdate) : '', 'date'],
    ...(cat !== 'accessory' ? [['Serial No', row.serial, 'serial']] : []),
  ];

  return (
    <Modal transparent visible animationType={phone ? 'slide' : 'fade'} onRequestClose={onClose}>
      <View style={[ps.overlay, phone ? { justifyContent: 'flex-end' } : { justifyContent: 'center', alignItems: 'center' }]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} accessibilityLabel="Close item" />
        <View style={[ps.sheet, phone ? ps.sheetPhone : { width: Math.min(520, win.width - 32), maxHeight: Math.min(win.height * 0.88, 780) },
          phone && { maxHeight: win.height * 0.92 }]}>
          {phone && <View style={ps.grabber} />}

          <View style={[ps.header, phone && { paddingTop: 12, paddingHorizontal: 16 }]}>
            <View style={ps.icon}><FontIcon name={iconOf(cat)} size={24} color="#fff" center /></View>
            <View style={{ flex: 1, minWidth: 0, marginLeft: 13 }}>
              <Text style={ps.title} numberOfLines={1}>{row.name}</Text>
              <Text style={ps.sub} numberOfLines={1}>{[typeOf(row), row.brand].filter(Boolean).join(' · ')}</Text>
            </View>
            {editable && !!onEdit && (
              <TouchableOpacity style={ps.tool} onPress={onEdit} accessibilityLabel="Edit item details" hitSlop={4}>
                <FontIcon name="pencil" size={17} color={P.muted} center />
              </TouchableOpacity>
            )}
            {!!onRemove && (
              <TouchableOpacity style={ps.tool} onPress={onRemove} accessibilityLabel="Remove item" hitSlop={4}>
                <TrashIcon color={P.danger} size={18} />
              </TouchableOpacity>
            )}
            <TouchableOpacity style={ps.tool} onPress={onClose} accessibilityLabel="Close item" hitSlop={4}>
              <FontIcon name="x" size={22} color={P.muted} center />
            </TouchableOpacity>
          </View>

          <View style={[ps.pills, phone && { paddingHorizontal: 16 }]}>
            <View style={[ps.pill, sold ? { backgroundColor: P.dangerSoft } : { backgroundColor: P.soft }]}>
              <View style={[ps.dot, sold && { backgroundColor: P.danger }]} />
              <Text style={[ps.pillText, { color: sold ? P.danger : P.dark }]}>{sold ? 'Sold' : 'In stock'}</Text>
            </View>
            {cat === 'phone' && (
              <View style={[ps.pill, imeiPending ? { backgroundColor: P.warnSoft } : null]}>
                <Text style={[ps.pillText, imeiPending ? { color: P.warn } : null]}>{imeiPending} IMEI pending</Text>
              </View>
            )}
          </View>

          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={[ps.body, phone && { padding: 16 }]} keyboardShouldPersistTaps="handled">
            <Text style={ps.h3}>{cat === 'phone' ? 'PHONE DETAILS' : 'ITEM DETAILS'}</Text>
            {!!specs.length && (
              <View style={ps.specs}>
                {specs.map(([k, v]) => (
                  <View key={k} style={ps.spec}>
                    <Text style={ps.specK}>{k}</Text>
                    <Text style={ps.specV} numberOfLines={1}>{v}</Text>
                  </View>
                ))}
              </View>
            )}
            <View style={ps.fields}>
              {fields.map(([k, v, kind], n) => (
                <View key={k} style={[ps.field, n > 0 && { borderTopWidth: 1, borderTopColor: P.line }]}>
                  <FieldIcon kind={kind} />
                  <Text style={ps.fieldLabel}>{k}</Text>
                  {v ? <Text style={[ps.fieldValue, kind === 'code' && ps.code]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{v}</Text>
                    : <Text style={ps.notAdded}>Not added</Text>}
                </View>
              ))}
            </View>

            <Text style={[ps.h3, { marginTop: 20 }]}>PRICING</Text>
            <View style={ps.priceCard}>
              <View style={ps.priceRow}>
                <Text style={ps.priceLabel}>{cat === 'phone' ? 'Quantity (Total IMEIs)' : 'Quantity'}</Text>
                <Text style={ps.stepValue}>{qty}</Text>
              </View>
              <View style={[ps.priceRow, ps.rowLine]}>
                <Text style={ps.priceLabel}>Purchase Price{'\n'}<Text style={ps.small}>per unit</Text></Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <LockMark />
                  <Text style={ps.locked}>{money(cost)}</Text>
                </View>
              </View>
              <View style={[ps.priceRow, ps.rowLine]}>
                <Text style={ps.priceLabel}>Selling Price{'\n'}<Text style={ps.small}>per unit</Text></Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <LockMark />
                  <Text style={ps.locked}>{money(selling)}</Text>
                </View>
              </View>
              <View style={ps.gstRow}>
                <Text style={ps.gstLabel}>Incl. of GST ({gstRate}%)</Text>
                <Text style={ps.gstAmt}>{money(gstAmt)}</Text>
              </View>
            </View>
          </ScrollView>

          <View style={[ps.footer, phone && { paddingHorizontal: 16 }]}>
            <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-end' }}>
              <Text style={ps.totalLabel}>Total Gross Price</Text>
              <Text style={ps.totalAmt} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{money(Math.max(0, qty) * Math.max(0, selling))}</Text>
              <Text style={ps.totalSmall}>{qty} × {money(selling)}</Text>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const ps = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(14,30,36,0.5)' },
  sheet: { backgroundColor: P.surface, borderRadius: 22, borderWidth: 1, borderColor: P.line, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 30, shadowOffset: { width: 0, height: 12 }, elevation: 12 },
  sheetPhone: { width: '100%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderLeftWidth: 0, borderRightWidth: 0, borderBottomWidth: 0 },
  grabber: { width: 40, height: 4, borderRadius: 4, backgroundColor: P.line, alignSelf: 'center', marginTop: 9 },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: 20, paddingHorizontal: 20 },
  icon: { width: 50, height: 50, borderRadius: 14, backgroundColor: P.primary, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '800', color: P.ink },
  sub: { fontSize: 13, color: P.muted, marginTop: 3 },
  tool: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: P.line },
  pill: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, backgroundColor: P.canvas },
  pillText: { fontSize: 12, fontWeight: '700', color: P.ink },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: P.primary, marginRight: 6 },
  body: { padding: 20, paddingTop: 18 },
  h3: { fontSize: 11, fontWeight: '800', letterSpacing: 1.1, color: P.muted, marginBottom: 10 },
  specs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  spec: { flexGrow: 1, flexBasis: 96, borderRadius: 12, backgroundColor: P.soft, paddingVertical: 11, paddingHorizontal: 13 },
  specK: { fontSize: 11, fontWeight: '600', color: P.dark },
  specV: { fontSize: 15, fontWeight: '800', color: P.ink, marginTop: 3 },
  fields: { borderWidth: 1, borderColor: P.line, borderRadius: 14 },
  field: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingVertical: 8, paddingHorizontal: 13 },
  fieldIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: P.canvas, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  fieldLabel: { flex: 1, fontSize: 13, color: P.muted },
  fieldValue: { fontSize: 14, fontWeight: '700', color: P.ink, textAlign: 'right', maxWidth: '62%' },
  code: { fontFamily: 'monospace', letterSpacing: 0.4 },
  notAdded: { fontSize: 13, color: P.muted },
  priceCard: { borderWidth: 1, borderColor: P.line, borderRadius: 14, overflow: 'hidden' },
  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 58, paddingVertical: 8, paddingHorizontal: 13 },
  rowLine: { borderTopWidth: 1, borderTopColor: P.line },
  priceLabel: { fontSize: 13, fontWeight: '600', color: P.ink },
  small: { fontSize: 11, fontWeight: '500', color: P.muted },
  stepValue: { minWidth: 34, fontSize: 16, fontWeight: '800', color: P.ink, textAlign: 'center' },
  locked: { fontSize: 14, fontWeight: '700', color: P.muted },
  gstRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 11, paddingHorizontal: 13, borderTopWidth: 1, borderTopColor: P.line, borderStyle: 'dashed', backgroundColor: P.soft },
  gstLabel: { fontSize: 12, fontWeight: '700', color: P.dark },
  gstAmt: { fontSize: 14, fontWeight: '800', color: P.dark },
  footer: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 13, paddingBottom: 16, backgroundColor: P.dark },
  totalLabel: { fontSize: 11, fontWeight: '600', color: 'rgba(255,255,255,0.8)' },
  totalAmt: { fontSize: 22, fontWeight: '800', color: '#fff' },
  totalSmall: { fontSize: 11, color: 'rgba(255,255,255,0.75)' },
});
