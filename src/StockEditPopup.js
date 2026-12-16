import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, Alert } from 'react-native';
import FontIcon from './FontIcon';
import { TrashIcon } from './ImportGroup';
import OcrScanner from './OcrScanner';
import Calendar, { CalendarIcon } from './Calendar';
import { INCH_OPTIONS } from './catalog';
import { useSubcats } from './SubcatChips';
import { findPhoneByImei, phoneAddedText } from './db';
import { fmtDate, parseDate } from './dt';
import { cleanAmount } from './ui';
import { P } from './StockItemPopup';

// Stock item EDIT popup (Yamuna's design "StockItemPopup.jsx", 2026-12-16), opened by the pencil on the item popup.
// Everything editable except Quantity and Purchase Price (locked); IMEI 1 too once it has a value (imeiFixed rule).
// Save -> onSave(patch) with the inventory fields.
const STORAGE_OPTIONS = ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'];
const RAM_OPTIONS = ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB'];
const money = v => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const typeOf = c => (c === 'phone' ? 'Phone' : c === 'tv' ? 'TV' : c === 'accessory' ? 'Accessory' : c);

const formFrom = r => {
  const d = r.purchase_date || r.added_on;
  return {
    name: r.name || '', brand: r.brand || '', subcategory: r.subcategory || '', color: r.color || '', storage: r.storage || '',
    ram: r.ram || '', inch: r.inch || '', imei: r.imei || '', imei2: r.imei2 || '', serial: r.serial || '',
    pdate: d ? fmtDate(new Date(d)) : '', price: String(Number(r.price) || ''),
  };
};

export default function StockEditPopup({ row, onClose, onSave, onRemove }) {
  const { width } = useWindowDimensions();
  const wide = width >= 600;
  const subcats = useSubcats();
  const [f, setF] = useState(() => formFrom(row));
  const [scan, setScan] = useState(null); // 'imei' | 'imei2' | 'serial'
  const [cal, setCal] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const cat = row.category || 'phone';
  const isPhone = cat === 'phone', isTv = cat === 'tv', isAcc = !isPhone && !isTv;
  const imeiFixed = !!row.imei; // IMEI 1 is not changed once saved
  const qty = Number(row.qty) || 1;
  const cost = Number(row.cost) || 0;
  const selling = Number(f.price) || 0;
  const profit = Math.round((selling - cost) * 100) / 100;

  const field = (key, label, o = {}) => (
    <View style={es.field}>
      <Text style={es.label}>{label}</Text>
      {o.fixed ? (
        <View style={[es.control, { backgroundColor: P.canvas }]}>
          <Text style={[es.input, es.code, { paddingVertical: 12 }]}>{f[key]}</Text>
          <FontIcon name="lock" size={13} color={P.muted} center />
          <View style={{ width: 8 }} />
        </View>
      ) : (
        <View style={es.control}>
          <TextInput accessibilityLabel={label} value={f[key]} onChangeText={v => set(key, o.clean ? o.clean(v) : v)}
            placeholder={o.placeholder || 'Not added'} placeholderTextColor={P.muted}
            keyboardType={o.numeric ? 'number-pad' : 'default'} autoCapitalize={o.numeric ? 'none' : o.caps || 'words'}
            style={[es.input, o.numeric && es.code]} />
          {o.scan && (
            <Pressable accessibilityRole="button" accessibilityLabel={`Scan ${label}`} onPress={() => setScan(key)} style={es.scan}>
              <FontIcon name="upc-scan" size={15} color={P.dark} center />
              <Text style={es.scanText}>Scan</Text>
            </Pressable>
          )}
          {o.cal && (
            <Pressable accessibilityRole="button" accessibilityLabel="Open the calendar" onPress={() => setCal(true)} style={es.scan}>
              <CalendarIcon />
            </Pressable>
          )}
        </View>
      )}
      {!!o.choices && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={es.chips}>
          {o.choices.map(c => {
            const on = f[key] === c;
            return (
              <Pressable key={c} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => set(key, on ? '' : c)} style={[es.chip, on && es.chipOn]}>
                <Text style={[es.chipText, on && { color: '#fff' }]}>{o.chipLabel ? o.chipLabel(c) : c}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  const onOcr = (p, text) => {
    const k = scan;
    setScan(null);
    const v = p && p[k];
    const label = { imei: 'IMEI 1', imei2: 'IMEI 2', serial: 'Serial No' }[k];
    if (!v) return Alert.alert(`No ${label} found`, `${text ? 'Text was read, but' : 'No text was read, so'} no ${label} was found. Take the photo again closer, or type it.`);
    set(k, v);
    return undefined;
  };

  const save = async () => {
    if (!f.name.trim()) return Alert.alert(isAcc ? 'Enter the item name' : 'Enter the model name');
    if (!selling) return Alert.alert('Enter the selling price');
    const pIso = parseDate(f.pdate);
    if (!pIso) return Alert.alert('Check the purchase date', 'Use the format YYYY-MM-DD, for example 2026-11-30, or pick it in the calendar.');
    const i1 = isPhone ? f.imei.trim() : '', i2 = isPhone ? f.imei2.trim() : '';
    if (i1 && i1 === i2) return Alert.alert('IMEI 1 and IMEI 2 are the same', 'Scan or type the second IMEI.');
    const dup = isPhone ? await findPhoneByImei([i1, i2], row.id) : null;
    if (dup) return Alert.alert('Phone already added', phoneAddedText(dup));
    onSave({
      name: f.name.trim(), brand: f.brand.trim(), color: isTv ? row.color || '' : f.color.trim(),
      storage: isPhone ? f.storage.trim() : '', ram: isPhone ? f.ram.trim() : '', inch: isTv ? f.inch.trim() : '',
      imei: i1, imei2: i2, serial: isAcc ? row.serial || '' : f.serial.trim(),
      subcategory: isAcc ? f.subcategory.trim() || row.subcategory : row.subcategory,
      category: cat, price: String(selling), purchase_date: pIso,
    });
    return undefined;
  };

  return (
    <Modal visible transparent animationType={wide ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[es.backdrop, wide && es.backdropWide]}>
          <Pressable accessibilityLabel="Close item" style={StyleSheet.absoluteFill} onPress={onClose} />
          <View style={[es.sheet, wide && es.sheetWide]}>
            {!wide && <View style={es.grabber} />}

            <View style={es.header}>
              <View style={es.headerIcon}>
                <FontIcon name={isPhone ? 'phone' : isTv ? 'tv' : 'headphones'} size={24} color="#fff" center />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text accessibilityRole="header" numberOfLines={1} style={es.title}>{f.name || 'Untitled Item'}</Text>
                <Text numberOfLines={1} style={es.subtitle}>{typeOf(cat)} · {f.brand || 'No brand'}</Text>
              </View>
              {!!onRemove && (
                <Pressable accessibilityRole="button" accessibilityLabel="Remove item" onPress={onRemove} style={es.tool}>
                  <TrashIcon color={P.danger} size={18} />
                </Pressable>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={es.tool}>
                <FontIcon name="x" size={22} color={P.muted} center />
              </Pressable>
            </View>

            <View style={es.pills}>
              <View style={[es.pill, { backgroundColor: P.soft }]}>
                <View style={es.dot} />
                <Text style={[es.pillText, { color: P.dark }]}>In stock</Text>
              </View>
              {isPhone && (
                <View style={[es.pill, !f.imei && { backgroundColor: P.warnSoft }]}>
                  <Text style={[es.pillText, !f.imei && { color: P.warn }]}>{f.imei ? 0 : 1} IMEI pending</Text>
                </View>
              )}
            </View>

            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={es.body} keyboardShouldPersistTaps="handled">
              <Text style={es.section}>{isPhone ? 'PHONE DETAILS' : isTv ? 'TV DETAILS' : 'ITEM DETAILS'}</Text>
              <View style={es.card}>
                {field('name', isAcc ? 'Item Name' : 'Model')}
                {field('brand', 'Brand')}
                {isAcc && field('subcategory', 'Type', { choices: subcats })}
                {!isTv && field('color', 'Colour')}
                {isTv && field('inch', 'Inch', { numeric: true, clean: v => v.replace(/[^\d.]/g, ''), choices: INCH_OPTIONS, chipLabel: x => `${x} Inch` })}
                {isPhone && field('storage', 'Memory', { choices: STORAGE_OPTIONS })}
                {isPhone && field('ram', 'RAM', { choices: RAM_OPTIONS })}
              </View>

              <Text style={es.section}>{isPhone ? 'IMEI & PURCHASE' : isTv ? 'SERIAL & PURCHASE' : 'PURCHASE'}</Text>
              <View style={es.card}>
                {isPhone && field('imei', 'IMEI 1', imeiFixed ? { fixed: true } : { scan: true, numeric: true })}
                {isPhone && field('imei2', 'IMEI 2', { scan: true, numeric: true })}
                {!isAcc && field('serial', 'Serial No', { scan: true, caps: 'characters' })}
                {field('pdate', 'Purchase Date', { placeholder: 'YYYY-MM-DD', cal: true, caps: 'none' })}
              </View>

              <Text style={es.section}>PRICING</Text>
              <View style={es.priceCard}>
                <View style={es.priceRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={es.priceLabel}>Quantity</Text>
                    <Text style={es.priceHint}>{isPhone ? 'total IMEIs' : 'units in stock'}</Text>
                  </View>
                  <View style={es.locked} accessibilityLabel={`Quantity ${qty}, locked`}>
                    <FontIcon name="lock" size={13} color={P.muted} center />
                    <Text style={es.lockedText}>{qty}</Text>
                  </View>
                </View>
                <View style={[es.priceRow, es.rowLine]}>
                  <View style={{ flex: 1 }}>
                    <Text style={es.priceLabel}>Purchase Price</Text>
                    <Text style={es.priceHint}>per unit</Text>
                  </View>
                  <View style={es.locked} accessibilityLabel={`Purchase price ${money(cost)}, locked`}>
                    <FontIcon name="lock" size={13} color={P.muted} center />
                    <Text style={es.lockedText}>{money(cost)}</Text>
                  </View>
                </View>
                <View style={[es.priceRow, es.rowLine]}>
                  <View style={{ flex: 1 }}>
                    <Text style={es.priceLabel}>Selling Price</Text>
                    <Text style={es.priceHint}>per unit</Text>
                  </View>
                  <View style={es.priceInputWrap}>
                    <Text style={{ color: P.muted, fontSize: 14 }}>₹</Text>
                    <TextInput accessibilityLabel="Selling price" value={f.price} onChangeText={v => set('price', cleanAmount(v))}
                      keyboardType="decimal-pad" placeholder="0" placeholderTextColor={P.muted} style={es.priceInput} />
                  </View>
                </View>
                <View style={[es.profit, profit < 0 && { backgroundColor: P.dangerSoft }]}>
                  <Text style={[es.profitText, profit < 0 && { color: P.danger }]}>{profit < 0 ? 'Loss Per Unit' : 'Profit Per Unit'}</Text>
                  <Text style={[es.profitText, { fontSize: 14 }, profit < 0 && { color: P.danger }]}>{money(Math.abs(profit))}</Text>
                </View>
              </View>
            </ScrollView>

            <View style={es.footer}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={es.totalLabel}>Total Gross Price</Text>
                <Text style={es.totalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{money(qty * selling)}</Text>
                <Text style={es.totalHint}>{qty} × {money(selling)}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Save" onPress={save} style={es.save}>
                <Text style={es.saveText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
      <OcrScanner visible={!!scan} only={scan ? [scan] : null} onClose={() => setScan(null)} onResult={onOcr} />
      <Calendar visible={cal} dateOnly value={f.pdate} onPick={v => { setCal(false); set('pdate', v); }} onClose={() => setCal(false)} />
    </Modal>
  );
}

const es = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(14,30,36,0.5)' },
  backdropWide: { justifyContent: 'center', alignItems: 'center', padding: 24 },
  sheet: { maxHeight: '92%', backgroundColor: P.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden' },
  sheetWide: { width: 520, maxWidth: '100%', maxHeight: '90%', borderRadius: 20 },
  grabber: { alignSelf: 'center', width: 40, height: 4, marginTop: 9, borderRadius: 4, backgroundColor: P.line },
  header: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 16, paddingTop: 14 },
  headerIcon: { width: 50, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: P.primary },
  title: { color: P.ink, fontSize: 20, fontWeight: '800' },
  subtitle: { marginTop: 2, color: P.muted, fontSize: 13 },
  tool: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: P.line },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: P.canvas },
  pillText: { color: P.ink, fontSize: 12, fontWeight: '700' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: P.primary },
  body: { padding: 16, paddingBottom: 20 },
  section: { marginBottom: 9, color: P.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  card: { gap: 14, padding: 14, marginBottom: 20, borderWidth: 1, borderColor: P.line, borderRadius: 14 },
  field: { gap: 6 },
  label: { color: P.muted, fontSize: 12, fontWeight: '700' },
  control: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingLeft: 12, paddingRight: 5, borderWidth: 1.5, borderColor: P.line, borderRadius: 11, backgroundColor: P.surface },
  input: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 0, color: P.ink, fontSize: 16, fontWeight: '600' },
  code: { letterSpacing: 0.6 },
  scan: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingHorizontal: 11, borderRadius: 8, backgroundColor: P.soft },
  scanText: { color: P.dark, fontSize: 12, fontWeight: '800' },
  chips: { gap: 7, paddingRight: 4 },
  chip: { minHeight: 38, paddingHorizontal: 13, justifyContent: 'center', borderWidth: 1.5, borderColor: P.line, borderRadius: 999, backgroundColor: P.surface },
  chipOn: { borderColor: P.primary, backgroundColor: P.primary },
  chipText: { color: P.ink, fontSize: 13, fontWeight: '700' },
  priceCard: { borderWidth: 1, borderColor: P.line, borderRadius: 14, overflow: 'hidden' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 13, paddingVertical: 8 },
  rowLine: { borderTopWidth: 1, borderTopColor: P.line },
  priceLabel: { color: P.ink, fontSize: 13, fontWeight: '600' },
  priceHint: { color: P.muted, fontSize: 11 },
  locked: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  lockedText: { color: P.muted, fontSize: 14, fontWeight: '700' },
  priceInputWrap: { flexDirection: 'row', alignItems: 'center', gap: 6, width: 140, minHeight: 44, paddingHorizontal: 12, borderWidth: 1.5, borderColor: P.line, borderRadius: 10 },
  priceInput: { flex: 1, minWidth: 0, minHeight: 40, paddingVertical: 0, color: P.ink, fontSize: 16, fontWeight: '700', textAlign: 'right' },
  profit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, paddingVertical: 11, borderTopWidth: 1, borderTopColor: P.line, backgroundColor: P.soft },
  profitText: { color: P.dark, fontSize: 12, fontWeight: '700' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 14, backgroundColor: P.dark },
  totalLabel: { color: '#fff', opacity: 0.8, fontSize: 11, fontWeight: '600' },
  totalValue: { color: '#fff', fontSize: 22, fontWeight: '800' },
  totalHint: { color: '#fff', opacity: 0.75, fontSize: 11 },
  save: { minWidth: 112, minHeight: 48, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#fff' },
  saveText: { color: P.dark, fontSize: 15, fontWeight: '800' },
});
