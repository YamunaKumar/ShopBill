import React from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import FontIcon from './FontIcon';
import { P } from './StockItemPopup';
import { titleCase } from './ui';

// The add / edit form look of Stock -> Add New Stock (2026-12-16), shared with Supplier invoices -> Add items by hand:
// section captions, white cards, rounded boxes with a soft Scan button inside, pill chips, the quantity row,
// and the dark footer (total + white button).

// one labelled box; o: { kb, caps, code, placeholder, locked, onScan, style, multiline, maxLength }
export const FBox = ({ label, value, onChange, o = {} }) => (
  <View style={[fm.field, o.style]}>
    <Text style={fm.label}>{titleCase(label)}</Text>
    <View style={[fm.control, o.locked && { backgroundColor: P.canvas }]}>
      <TextInput value={value} onChangeText={onChange} editable={!o.locked} accessibilityLabel={label}
        placeholder={o.placeholder} placeholderTextColor="#8A9A98"
        keyboardType={o.kb || 'default'} autoCapitalize={o.caps || 'words'} autoCorrect={false}
        multiline={!!o.multiline} maxLength={o.maxLength}
        style={[fm.input, o.code && { letterSpacing: 0.6 }, o.locked && { color: P.muted },
          o.multiline && { minHeight: 84, paddingVertical: 10, textAlignVertical: 'top' }]} />
      {!!o.onScan && (
        <TouchableOpacity onPress={o.onScan} style={fm.scan} activeOpacity={0.8} accessibilityLabel={`Scan ${label}`}>
          <FontIcon name="upc-scan" size={15} color={P.dark} center />
          <Text style={fm.scanText}>Scan</Text>
        </TouchableOpacity>
      )}
    </View>
  </View>
);

// a row of pill chips; tapping the chosen one clears it
export const FChips = ({ list, value, onPick, lab = x => x }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={fm.chips}>
    {list.map(x => {
      const on = value === x;
      return (
        <TouchableOpacity key={x} onPress={() => onPick(on ? '' : x)} style={[fm.chip, on && fm.chipOn]} activeOpacity={0.8}
          accessibilityRole="button" accessibilityState={{ selected: on }}>
          <Text style={[fm.chipText, on && { color: '#fff' }]}>{lab(x)}</Text>
        </TouchableOpacity>
      );
    })}
  </ScrollView>
);

export const fm = StyleSheet.create({
  section: { marginBottom: 9, marginLeft: 2, color: P.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  card: { gap: 14, padding: 14, marginBottom: 20, borderWidth: 1, borderColor: P.line, borderRadius: 14, backgroundColor: P.surface,
    shadowColor: P.ink, shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 1 },
  tabs: { flexDirection: 'row', gap: 7, marginTop: -4 },
  two: { flexDirection: 'row', gap: 10 },
  field: { gap: 6, minWidth: 0 },
  label: { color: P.muted, fontSize: 12, fontWeight: '700' },
  control: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingLeft: 12, paddingRight: 5, borderWidth: 1.5, borderColor: P.line, borderRadius: 11, backgroundColor: P.surface },
  input: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 0, color: P.ink, fontSize: 15, fontWeight: '600' },
  scan: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingHorizontal: 10, borderRadius: 8, backgroundColor: P.soft },
  scanText: { color: P.dark, fontSize: 12, fontWeight: '800' },
  scanLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 11, borderWidth: 1.5, borderColor: '#B9DDD3', borderStyle: 'dashed', backgroundColor: P.soft },
  scanLabelText: { color: P.dark, fontSize: 14, fontWeight: '800' },
  chips: { gap: 7, paddingRight: 4 },
  chip: { minHeight: 36, paddingHorizontal: 13, justifyContent: 'center', borderWidth: 1.5, borderColor: P.line, borderRadius: 999, backgroundColor: P.surface },
  chipOn: { borderColor: P.primary, backgroundColor: P.primary },
  chipText: { color: P.ink, fontSize: 13, fontWeight: '700' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: P.line },
  qtyLabel: { color: P.ink, fontSize: 13, fontWeight: '700' },
  qtyHint: { color: P.muted, fontSize: 11, marginTop: 2 },
  locked: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  lockedText: { color: P.muted, fontSize: 15, fontWeight: '800' },
  step: { width: 38, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: P.soft },
  stepText: { color: P.dark, fontSize: 20, fontWeight: '800', lineHeight: 22 },
  qtyInput: { width: 56, minHeight: 38, paddingVertical: 0, borderWidth: 1.5, borderColor: P.line, borderRadius: 9, textAlign: 'center', color: P.ink, fontSize: 15, fontWeight: '800' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 13, backgroundColor: P.dark },
  totalLabel: { color: '#fff', opacity: 0.8, fontSize: 11, fontWeight: '600' },
  totalValue: { color: '#fff', fontSize: 21, fontWeight: '800' },
  totalHint: { color: '#fff', opacity: 0.75, fontSize: 11 },
  save: { minWidth: 130, minHeight: 48, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#fff' },
  saveText: { color: P.dark, fontSize: 15, fontWeight: '800' },
});
