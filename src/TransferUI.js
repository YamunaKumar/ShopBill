import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import FontIcon from './FontIcon';
import { ClearX } from './ui';

// Shared parts of the Stock Transfer pages (Yamuna's design "Stock Transfer", 2026-12-16). Icons the app font
// does not have are drawn or text (↺, ⇅, ⓘ), so the font is not rebuilt.
export const C = {
  canvas: '#F2F9F7', surface: '#FFFFFF', ink: '#0A262C', muted: '#5B6D6E', line: '#D8E4E1',
  primary: '#0A8F78', primaryDark: '#00433F', primarySoft: '#DBF6ED', navy: '#052834', onDark: '#F6FBFA',
  danger: '#C22823', dangerSoft: '#FFECE9', warn: '#7E4F04', warnSoft: '#FFF0D0', overlay: 'rgba(5,25,30,0.5)',
};
export const WIDE = 900;
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// 'completed' / 'reversed' in the database; a transfer that reverses another one is a Reversal
export const statusOf = t => (t.status === 'reversed' ? 'Reversed' : t.reverses_id ? 'Reversal' : 'Completed');
const TONES = {
  Completed: { color: C.primaryDark, soft: C.primarySoft, edge: C.primary, icon: 'box-seam' },
  Reversal: { color: C.warn, soft: C.warnSoft, edge: C.warn, icon: 'back' },
  Reversed: { color: C.danger, soft: C.dangerSoft, edge: C.danger, icon: 'back' },
};
export const toneOf = s => TONES[s] || TONES.Completed;

// "16 Dec 2026, 5:00 PM"
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtWhen = iso => {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return 'Not set';
  const h = d.getHours();
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

// an icon of the app font, or a drawn / text mark for the ones it lacks
export function Icon({ name, size = 18, color = C.ink }) {
  // text marks sit in a box exactly the icon size, centred both ways, like the font icons (FontIcon center)
  if (name === 'back' || name === 'swap') {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Text allowFontScaling={false} style={{ color, fontSize: size * 1.15, lineHeight: size * 1.3, fontWeight: '800', textAlign: 'center', includeFontPadding: false, textAlignVertical: 'center' }}>
          {name === 'back' ? '↺' : '⇅'}
        </Text>
      </View>
    );
  }
  if (name === 'info') {
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1.6, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: color, marginBottom: 1.5 }} />
        <View style={{ width: 2, height: size * 0.32, borderRadius: 1, backgroundColor: color }} />
      </View>
    );
  }
  // the tick is drawn with two lines (the font's tick sits off-centre on Android), as on New Bill (TickMark)
  if (name === 'check') {
    const w = Math.max(2, Math.round(size / 7));
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: size * 0.36, height: size * 0.68, marginTop: -size * 0.14, borderRightWidth: w, borderBottomWidth: w, borderColor: color, transform: [{ rotate: '45deg' }] }} />
      </View>
    );
  }
  if (name === 'minus') return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: size * 0.8, height: 2, borderRadius: 1, backgroundColor: color }} /></View>;
  return <FontIcon name={name} size={size} color={color} center />;
}

export function Btn({ label, icon, iconRight, kind = 'primary', onPress, disabled, style }) {
  const color = kind === 'primary' ? C.onDark : kind === 'soft' ? C.primaryDark : C.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled}
      onPress={onPress} style={({ pressed }) => [t.btn, t[`btn_${kind}`], disabled && { opacity: 0.45 }, pressed && { opacity: 0.8 }, style]}>
      {icon ? <Icon name={icon} size={17} color={color} /> : null}
      <Text numberOfLines={1} style={[t.btnText, { color }]}>{label}</Text>
      {iconRight ? <Icon name={iconRight} size={17} color={color} /> : null}
    </Pressable>
  );
}

export function Heading({ eyebrow, title, dot = true, copy, wide }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {eyebrow && wide ? <Text style={t.eyebrow}>{eyebrow}</Text> : null}
      <Text accessibilityRole="header" style={[t.h1, wide && t.h1Wide]}>{title}{dot ? <Text style={{ color: C.primary }}>.</Text> : null}</Text>
      {copy && wide ? <Text style={t.headingCopy}>{copy}</Text> : null}
    </View>
  );
}

export function SearchField({ value, onChangeText, placeholder, label }) {
  return (
    <View style={t.field}>
      <Icon name="search" size={18} color={C.muted} />
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={C.muted}
        autoCorrect={false} returnKeyType="search" style={t.fieldInput} />
      <ClearX value={value} onClear={onChangeText} />
    </View>
  );
}

// options: [{ key, label }]
export function Chips({ label, options, value, onChange }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityLabel={label}
      style={{ flexGrow: 0 }} contentContainerStyle={t.chips}>
      {options.map(o => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(o.key)}
            style={[t.chip, on && t.chipOn]}>
            <Text style={[t.chipText, on && { color: C.onDark }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// a shop select: tap = a list of shops. options: [{ value, label }]
export function ShopSelect({ label, value, options, onChange, hint, showLabel = true, style }) {
  const [open, setOpen] = useState(false);
  const cur = options.find(o => o.value === value);
  return (
    <View style={style}>
      {showLabel ? <Text style={t.label}>{label}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${cur ? cur.label : 'Not chosen'}`} onPress={() => setOpen(true)}
        style={({ pressed }) => [t.field, pressed && { opacity: 0.8 }]}>
        <Icon name="shop" size={18} color={C.primaryDark} />
        <Text numberOfLines={1} style={t.fieldValue}>{cur ? cur.label : 'Choose a shop'}</Text>
        <Icon name="chevron-down" size={15} color={C.muted} />
      </Pressable>
      {hint ? <Text style={t.hint}>{hint}</Text> : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel="Close list" onPress={() => setOpen(false)} style={t.overlay}>
          <Pressable onPress={() => {}} style={t.sheet}>
            <Text accessibilityRole="header" style={t.sheetTitle}>{label.toUpperCase()}</Text>
            <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
              {options.map(o => {
                const on = o.value === value;
                return (
                  <Pressable key={String(o.value)} accessibilityRole="button" accessibilityState={{ selected: on }}
                    onPress={() => { setOpen(false); onChange(o.value); }} style={[t.option, on && { backgroundColor: C.primarySoft }]}>
                    <Icon name="shop" size={17} color={on ? C.primaryDark : C.muted} />
                    <Text style={[t.optionText, on && { color: C.primaryDark }]}>{o.label}</Text>
                    {on ? <Icon name="check" size={16} color={C.primaryDark} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function StatusBadge({ status, onSlip }) {
  const tone = toneOf(status);
  return (
    <View style={[t.badge, { backgroundColor: onSlip && status === 'Completed' ? C.surface : tone.soft }]}>
      <Text style={[t.badgeText, { color: tone.color }]}>{status}</Text>
    </View>
  );
}

// a deleted shop is written in grey italics
export const ShopName = ({ shop, style, numberOfLines }) => (
  <Text numberOfLines={numberOfLines} style={[style, shop === 'Deleted shop' && { color: C.muted, fontStyle: 'italic' }]}>{shop}</Text>
);

// the "transfer slip": sending shop, on the move, receiving shop
export function TransferSlip({ when, from, to, fromNote, moveNote, toNote, status }) {
  return (
    <View style={t.slip}>
      <View style={t.slipHead}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="journal-text" size={16} color={C.primaryDark} />
          <Text style={t.slipTitle}>TRANSFER SLIP</Text>
          {status ? <StatusBadge status={status} onSlip /> : null}
        </View>
        <View style={t.slipDate}><Text style={t.slipDateText}>{fmtWhen(when)}</Text></View>
      </View>
      <View style={t.slipRoute}>
        <View style={t.slipLine} />
        <View style={t.slipRow}>
          <View style={[t.slipMark, t.slipMarkOut]}><Icon name="shop" size={17} color={C.primaryDark} /></View>
          <View style={t.slipCard}>
            <Text style={t.slipSmall}>SENDING SHOP</Text>
            <ShopName shop={from} style={t.slipShop} />
            <Text style={t.slipNote}>{fromNote}</Text>
          </View>
        </View>
        <View style={t.slipRow}>
          <View style={[t.slipMark, t.slipMarkMove]}><Icon name="truck" size={15} color={C.onDark} /></View>
          <Text style={t.slipMove}>{moveNote}</Text>
        </View>
        <View style={t.slipRow}>
          <View style={[t.slipMark, { backgroundColor: C.primaryDark }]}><Icon name="shop" size={17} color={C.onDark} /></View>
          <View style={t.slipCard}>
            <Text style={t.slipSmall}>RECEIVING SHOP</Text>
            <ShopName shop={to} style={t.slipShop} />
            <Text style={t.slipNote}>{toNote}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

// rows: [{ key, name, detail, quantity }]
export function ItemsCard({ title, rows, totalUnits }) {
  return (
    <View style={t.card}>
      <View style={t.cardHead}>
        <Text accessibilityRole="header" style={t.cardTitle}>{title.toUpperCase()}</Text>
        <View style={t.count}><Text style={t.countText}>{rows.length}</Text></View>
      </View>
      {rows.map(r => (
        <View key={r.key} style={t.itemRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={t.itemName}>{r.name}</Text>
            {!!r.detail && <Text style={t.itemDetail}>{r.detail}</Text>}
          </View>
          <Text style={t.itemQty}>× {r.quantity}</Text>
        </View>
      ))}
      <View style={t.totalRow}>
        <Text style={t.totalLabel}>Total Quantity</Text>
        <Text style={t.totalValue}>{plural(totalUnits, 'unit')}</Text>
      </View>
    </View>
  );
}

// computer only: the navy summary at the right. rows: [[label, value]]
export function SummaryAside({ rows, children }) {
  return (
    <View style={t.aside}>
      <Text accessibilityRole="header" style={t.asideTitle}>Transfer Summary</Text>
      {rows.map(([k, v]) => (
        <View key={k} style={t.asideRow}>
          <Text style={t.asideLabel}>{k}</Text>
          <Text style={t.asideValue}>{v}</Text>
        </View>
      ))}
      {children}
    </View>
  );
}

export const InfoNote = ({ children }) => (
  <View style={t.info}>
    <Icon name="info" size={16} color={C.primaryDark} />
    <Text style={t.infoText}>{children}</Text>
  </View>
);

export const Empty = ({ title, text }) => (
  <View style={t.empty}>
    <Icon name="search" size={28} color={C.muted} />
    <Text style={t.emptyTitle}>{title}</Text>
    <Text style={t.emptyText}>{text}</Text>
  </View>
);

// buttons fixed at the bottom of a phone screen
export const BottomBar = ({ children, summary }) => (
  <View style={t.bottomBar}>
    {summary ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="truck" size={15} color={C.primaryDark} />
        <Text style={t.bottomSummaryText}>{summary}</Text>
      </View>
    ) : null}
    <View style={{ flexDirection: 'row', gap: 10 }}>{children}</View>
  </View>
);

export const t = StyleSheet.create({
  btn: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, borderRadius: 14, borderWidth: 1 },
  btn_primary: { backgroundColor: C.primary, borderColor: C.primary },
  btn_ghost: { backgroundColor: C.surface, borderColor: C.line },
  btn_soft: { backgroundColor: C.primarySoft, borderColor: C.primary },
  btnText: { fontSize: 14, fontWeight: '700' },
  eyebrow: { marginBottom: 6, color: C.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  h1: { color: C.ink, fontSize: 26, fontWeight: '800', letterSpacing: -0.8 },
  h1Wide: { fontSize: 38, letterSpacing: -1.5 },
  headingCopy: { marginTop: 8, color: C.muted, fontSize: 13 },
  label: { marginBottom: 6, color: C.ink, fontSize: 12, fontWeight: '700' },
  hint: { marginTop: 6, color: C.muted, fontSize: 12 },
  field: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: C.line, borderRadius: 14, backgroundColor: C.surface },
  fieldInput: { flex: 1, minWidth: 0, minHeight: 48, paddingVertical: 0, color: C.ink, fontSize: 14 },
  fieldValue: { flex: 1, minWidth: 0, color: C.ink, fontSize: 14, fontWeight: '700' },
  chips: { flexDirection: 'row', gap: 8, paddingRight: 4 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderColor: C.line, borderRadius: 999, backgroundColor: C.surface },
  chipOn: { borderColor: C.primary, backgroundColor: C.primary },
  chipText: { color: C.ink, fontSize: 13, fontWeight: '700' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: C.overlay },
  sheet: { width: '100%', maxWidth: 420, padding: 14, borderRadius: 20, backgroundColor: C.surface },
  sheetTitle: { paddingHorizontal: 8, paddingVertical: 8, color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  option: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 12 },
  optionText: { flex: 1, color: C.ink, fontSize: 14, fontWeight: '700' },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  slip: { borderWidth: 1, borderStyle: 'dashed', borderColor: C.primary, borderRadius: 18, backgroundColor: C.primarySoft, overflow: 'hidden' },
  slipHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(0,115,94,0.35)' },
  slipTitle: { color: C.primaryDark, fontSize: 11, fontWeight: '800', letterSpacing: 1.3 },
  slipDate: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: C.surface },
  slipDateText: { color: C.ink, fontSize: 12, fontWeight: '700' },
  slipRoute: { gap: 12, padding: 14 },
  slipLine: { position: 'absolute', left: 33, top: 44, bottom: 44, width: 2, backgroundColor: C.primary },
  slipRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  slipMark: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  slipMarkOut: { borderWidth: 1, borderColor: C.primary, backgroundColor: C.surface },
  slipMarkMove: { width: 30, height: 30, marginHorizontal: 5, borderRadius: 15, backgroundColor: C.navy },
  slipCard: { flex: 1, minWidth: 0, padding: 12, borderWidth: 1, borderColor: C.line, borderRadius: 14, backgroundColor: C.surface },
  slipSmall: { color: C.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  slipShop: { marginTop: 3, color: C.ink, fontSize: 16, fontWeight: '800' },
  slipNote: { marginTop: 3, color: C.primaryDark, fontSize: 12, fontWeight: '700' },
  slipMove: { flex: 1, color: C.ink, fontSize: 12, fontWeight: '700' },
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.surface, overflow: 'hidden' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, borderBottomWidth: 1, borderBottomColor: C.line },
  cardTitle: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  count: { minWidth: 24, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: C.primarySoft },
  countText: { color: C.primaryDark, fontSize: 11, fontWeight: '800' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: C.line },
  itemName: { color: C.ink, fontSize: 15, fontWeight: '800' },
  itemDetail: { marginTop: 3, color: C.muted, fontSize: 12 },
  itemQty: { color: C.ink, fontSize: 14, fontWeight: '800' },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 14, backgroundColor: C.primarySoft },
  totalLabel: { color: C.primaryDark, fontSize: 13, fontWeight: '700' },
  totalValue: { color: C.primaryDark, fontSize: 17, fontWeight: '800' },
  aside: { width: 300, padding: 20, borderRadius: 18, backgroundColor: C.navy },
  asideTitle: { marginBottom: 8, color: C.onDark, fontSize: 16, fontWeight: '800' },
  asideRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(246,251,250,0.14)' },
  asideLabel: { color: 'rgba(246,251,250,0.7)', fontSize: 12 },
  asideValue: { flex: 1, color: C.onDark, fontSize: 13, fontWeight: '700', textAlign: 'right' },
  info: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: C.primarySoft },
  infoText: { flex: 1, color: C.primaryDark, fontSize: 12, lineHeight: 18 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 36, paddingHorizontal: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: C.line, borderRadius: 16, backgroundColor: C.surface },
  emptyTitle: { color: C.ink, fontSize: 15, fontWeight: '800' },
  emptyText: { color: C.muted, fontSize: 13, textAlign: 'center' },
  bottomBar: { gap: 8, paddingTop: 10, paddingBottom: 12, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.surface },
  bottomSummaryText: { color: C.primaryDark, fontSize: 12, fontWeight: '700' },
});
