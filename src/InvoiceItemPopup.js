import React from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import FontIcon from './FontIcon';
import { TrashIcon, useItemEditor } from './ImportGroup';
import { INCH_OPTIONS, RAM_OPTIONS, STORAGE_OPTIONS } from './catalog';
import { money } from './invoice';
import Scanner from './Scanner';
import OcrScanner from './OcrScanner';
import SubcatChips from './SubcatChips';
import { FBox, FChips, fm } from './FormUI';
import { P } from './StockItemPopup';
import { cleanAmount } from './ui';

// A supplier-invoice item (Yamuna, 2026-12-16): the Stock item popup look. A bottom sheet on phones, a centred card
// on larger screens. Two faces in one popup:
//  - view: details (spec tiles, IMEI / serial list), PRICING (quantity, purchase and selling price, locked) and a
//    fixed dark footer "Total Item Cost" with "qty × ₹ selling price"; the pencil opens the edit face;
//  - edit: the Add New Stock boxes (FormUI) and a fixed dark footer: Total Item Cost + white Save.
// Same rules and Save as ImportGroup (useItemEditor). Props as ImportGroup.
const rs = v => `₹${money(Number(v) || 0)}`;
const typeOf = c => (c === 'phone' ? 'Phone' : c === 'tv' ? 'TV' : c === 'accessory' ? 'Accessory' : 'Item');
const iconOf = c => (c === 'phone' ? 'phone' : c === 'tv' ? 'tv' : 'headphones');

const LockMark = () => (
  <View style={{ alignItems: 'center', marginRight: 6 }}>
    <View style={{ width: 8, height: 6, borderWidth: 1.6, borderBottomWidth: 0, borderColor: P.muted, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
    <View style={{ width: 12, height: 8, borderRadius: 2, backgroundColor: P.muted }} />
  </View>
);

export default function InvoiceItemPopup(props) {
  const { items, canDelete = true } = props;
  const win = useWindowDimensions();
  const narrow = win.width < 600;
  const e = useItemEditor(props);
  if (!e) return null;
  const { first, info, units, sell, setSell, editInfo, setEditInfo, openUnit, setOpenUnit, setDirty, qtyIn, setQtyIn,
    scanFor, setScanFor, serialScan, setSerialScan, cat, phone, tv, accLike, newCat, canQty, qty, total, setI, setU, save,
    removeAll, close, pendingImei, one, u1, showList, anySaved, dirty, reset } = e;
  const editing = editInfo;
  const cost = Number(first.rate) || 0;
  const sellN = Number(sell) || 0;

  // ✕ on the edit face: a saved item goes back to its details (asks first when something was typed); a new one closes
  const leaveEdit = () => {
    if (!anySaved) return close();
    if (!dirty) return reset();
    return Alert.alert('Unsaved changes', 'Some details were changed but not saved. Leave without saving them?', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: reset },
    ]);
  };

  const specs = (phone ? [['Storage', info.storage], ['RAM', info.ram], ['Colour', info.color]]
    : tv ? [['Inch', info.inch ? `${info.inch} Inch` : ''], ['Colour', info.color]]
    : [['Type', info.subcategory], ['Colour', info.color]]).filter(([, v]) => v);
  const fields = one ? [...(phone ? [['IMEI 1', u1.imei], ['IMEI 2', u1.imei2]] : []), ['Serial No', u1.serial]] : [];

  const view = (
    <>
      <Text style={ps.h3}>{phone ? 'PHONE DETAILS' : tv ? 'TV DETAILS' : 'ITEM DETAILS'}</Text>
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
      {!!fields.length && (
        <View style={ps.fields}>
          {fields.map(([k, v], n) => (
            <View key={k} style={[ps.field, n > 0 && ps.rowLine]}>
              <View style={ps.fieldIcon}><FontIcon name="upc-scan" size={15} color={P.dark} center /></View>
              <Text style={ps.fieldLabel}>{k}</Text>
              {v ? <Text style={[ps.fieldValue, ps.code]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{v}</Text>
                : <Text style={ps.notAdded}>Not added</Text>}
            </View>
          ))}
        </View>
      )}
      {showList && (
        <>
          <Text style={[ps.h3, { marginTop: 16 }]}>{phone ? `IMEI NUMBERS (${items.length})` : `SERIAL NUMBERS (${items.length})`}</Text>
          <View style={ps.fields}>
            {items.map((r, i) => {
              const u = units[r.uid] || r;
              return (
                <View key={r.uid} style={[ps.field, i > 0 && ps.rowLine]}>
                  <Text style={ps.no}>{i + 1}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[ps.unitMain, phone && !u.imei && { color: P.warn }]} numberOfLines={1}>
                      {phone ? (u.imei || 'IMEI 1 not entered') : (u.serial || r.serial || '-')}
                    </Text>
                    {phone && (!!u.imei2 || !!u.serial) && (
                      <Text style={ps.unitSub} numberOfLines={1}>{[u.imei2 && `IMEI 2 ${u.imei2}`, u.serial && `S/N ${u.serial}`].filter(Boolean).join(' · ')}</Text>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        </>
      )}
      <Text style={[ps.h3, { marginTop: 20 }]}>PRICING</Text>
      <View style={ps.priceCard}>
        <View style={ps.priceRow}>
          <Text style={ps.priceLabel}>{phone ? 'Quantity (Total IMEIs)' : 'Quantity'}</Text>
          <Text style={ps.stepValue}>{qty}</Text>
        </View>
        {[['Purchase Price', cost], ['Selling Price', sellN]].map(([k, v]) => (
          <View key={k} style={[ps.priceRow, ps.rowLine]}>
            <Text style={ps.priceLabel}>{k}{'\n'}<Text style={ps.small}>per unit</Text></Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}><LockMark /><Text style={ps.locked}>{rs(v)}</Text></View>
          </View>
        ))}
      </View>
    </>
  );

  const box = (label, value, onChange, o) => <FBox label={label} value={value} onChange={onChange} o={o} />;
  const two = (x, y) => <View style={fm.two}>{x}{y}</View>;
  const edit = (
    <>
      <Text style={fm.section}>{phone ? 'PHONE DETAILS' : tv ? 'TV DETAILS' : 'ITEM DETAILS'}</Text>
      <View style={fm.card}>
        {one && phone && (<>
          {box('IMEI 1', u1.imei, setU(first.uid, 'imei'), first.imei ? { locked: true, code: true } : { kb: 'number-pad', code: true, onScan: () => setScanFor({ uid: first.uid, k: 'imei' }) })}
          {box('IMEI 2', u1.imei2, setU(first.uid, 'imei2'), { kb: 'number-pad', code: true, onScan: () => setScanFor({ uid: first.uid, k: 'imei2' }) })}
        </>)}
        {tv ? (<>
          {two(box('Brand', info.brand, setI('brand'), { style: { flex: 1 } }),
            box('Inch', info.inch, v => setI('inch')(v.replace(/[^\d.]/g, '')), { kb: 'number-pad', style: { flex: 1 } }))}
          <FChips list={INCH_OPTIONS} value={info.inch} onPick={setI('inch')} lab={x => `${x} Inch`} />
          {box('Model', info.name, setI('name'))}
          {one && box('Serial No', u1.serial, setU(first.uid, 'serial'), { caps: 'characters', code: true })}
        </>) : (<>
          {accLike && (
            <View style={fm.field}>
              <Text style={fm.label}>Accessory Type {!info.subcategory && <Text style={{ color: P.danger }}>* choose one</Text>}</Text>
              <SubcatChips value={info.subcategory} onSelect={setI('subcategory')} />
            </View>
          )}
          {two(box('Brand', info.brand, setI('brand'), { style: { flex: 1 } }),
            box(accLike ? 'Item Name' : 'Model', info.name, setI('name'), { style: { flex: 1 } }))}
          {box('Colour', info.color, setI('color'))}
        </>)}
        {!phone && !tv && !accLike && !newCat && box('HSN (From The Invoice)', String(first.hsn || '-'), () => {}, { locked: true })}
        {phone && (<>
          {box('Memory', info.storage, setI('storage'))}
          <FChips list={STORAGE_OPTIONS} value={info.storage} onPick={setI('storage')} />
          {box('RAM', info.ram, setI('ram'))}
          <FChips list={RAM_OPTIONS} value={info.ram} onPick={setI('ram')} />
          {one && box('Serial No', u1.serial, setU(first.uid, 'serial'), { caps: 'characters', code: true, onScan: () => setSerialScan(true) })}
        </>)}
      </View>

      {/* several phones on one invoice line: tap a number to type or scan what is missing */}
      {showList && phone && (<>
        <Text style={fm.section}>{`IMEI NUMBERS (${items.length})`}</Text>
        <View style={[fm.card, { gap: 0, padding: 0, overflow: 'hidden' }]}>
          {items.map((r, i) => {
            const u = units[r.uid] || r;
            const open = openUnit === r.uid;
            return (
              <View key={r.uid} style={[{ paddingHorizontal: 14, paddingVertical: 11 }, i > 0 && ps.rowLine]}>
                <TouchableOpacity onPress={() => setOpenUnit(open ? null : r.uid)} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={ps.no}>{i + 1}</Text>
                  <Text style={[ps.unitMain, { flex: 1 }, !u.imei && { color: P.warn }]} numberOfLines={1}>{u.imei || 'IMEI 1 not entered'}</Text>
                  <Text style={{ color: P.primary, fontSize: 14 }}>{open ? '▾' : '▸'}</Text>
                </TouchableOpacity>
                {open && (
                  <View style={{ gap: 12, marginTop: 10 }}>
                    {box('IMEI 1', u.imei, setU(r.uid, 'imei'), r.imei ? { locked: true, code: true } : { kb: 'number-pad', code: true, onScan: () => setScanFor({ uid: r.uid, k: 'imei' }) })}
                    {box('IMEI 2', u.imei2, setU(r.uid, 'imei2'), { kb: 'number-pad', code: true, onScan: () => setScanFor({ uid: r.uid, k: 'imei2' }) })}
                    {box('Serial No', u.serial, setU(r.uid, 'serial'), { caps: 'characters', code: true })}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </>)}

      <Text style={fm.section}>PRICING</Text>
      <View style={fm.card}>
        {two(box('Purchase Price', money(cost), () => {}, { locked: true, style: { flex: 1 } }),
          box('Selling Price (With GST)', sell, v => { setSell(cleanAmount(v)); setDirty(true); }, { kb: 'decimal-pad', style: { flex: 1 } }))}
        <View style={fm.qtyRow}>
          <View style={{ flex: 1 }}>
            <Text style={fm.qtyLabel}>Quantity</Text>
            {!canQty && <Text style={fm.qtyHint}>{phone ? 'One per IMEI' : tv ? 'One per serial number' : 'Fixed on a saved invoice'}</Text>}
          </View>
          {canQty ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TouchableOpacity onPress={() => { setQtyIn(String(Math.max(1, (parseInt(qtyIn, 10) || 1) - 1))); setDirty(true); }} style={fm.step} accessibilityLabel="One less">
                <Text style={fm.stepText}>{'−'}</Text>
              </TouchableOpacity>
              <TextInput value={qtyIn} onChangeText={v => { setQtyIn(v.replace(/\D/g, '')); setDirty(true); }} keyboardType="number-pad" accessibilityLabel="Quantity" style={fm.qtyInput} />
              <TouchableOpacity onPress={() => { setQtyIn(String((parseInt(qtyIn, 10) || 0) + 1)); setDirty(true); }} style={fm.step} accessibilityLabel="One more">
                <Text style={fm.stepText}>+</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={fm.locked}><FontIcon name="lock" size={13} color={P.muted} center /><Text style={fm.lockedText}>{qty}</Text></View>
          )}
        </View>
      </View>
    </>
  );

  return (
    <Modal visible transparent animationType={narrow ? 'slide' : 'fade'} onRequestClose={editing ? leaveEdit : close} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[ps.overlay, narrow ? { justifyContent: 'flex-end' } : { justifyContent: 'center', alignItems: 'center' }]}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={editing ? leaveEdit : close} accessibilityLabel="Close item" />
          <View style={[ps.sheet, narrow ? [ps.sheetPhone, { maxHeight: win.height * 0.92 }] : { width: Math.min(560, win.width - 32), maxHeight: Math.min(win.height * 0.9, 820) }]}>
            {narrow && <View style={ps.grabber} />}
            <View style={[ps.header, narrow && { paddingTop: 12, paddingHorizontal: 16 }]}>
              <View style={ps.icon}><FontIcon name={iconOf(cat)} size={24} color="#fff" center /></View>
              <View style={{ flex: 1, minWidth: 0, marginLeft: 13 }}>
                <Text style={ps.title} numberOfLines={1}>{editing ? (anySaved ? 'Edit Item' : 'New Item') : (info.name || first.name)}</Text>
                <Text style={ps.sub} numberOfLines={1}>{[typeOf(accLike && info.subcategory ? 'accessory' : cat), editing ? info.name : info.brand].filter(Boolean).join(' · ')}</Text>
              </View>
              {!editing && (
                <TouchableOpacity style={ps.tool} onPress={() => setEditInfo(true)} accessibilityLabel="Edit item details" hitSlop={4}>
                  <FontIcon name="pencil" size={17} color={P.muted} center />
                </TouchableOpacity>
              )}
              {canDelete && (
                <TouchableOpacity style={ps.tool} onPress={removeAll} accessibilityLabel="Delete this item" hitSlop={4}>
                  <TrashIcon color={P.danger} size={18} />
                </TouchableOpacity>
              )}
              <TouchableOpacity style={ps.tool} onPress={editing ? leaveEdit : close} accessibilityLabel="Close" hitSlop={4}>
                <FontIcon name="x" size={22} color={P.muted} center />
              </TouchableOpacity>
            </View>
            <View style={[ps.pills, narrow && { paddingHorizontal: 16 }]}>
              <View style={[ps.pill, { backgroundColor: P.soft }]}>
                <View style={ps.dot} />
                <Text style={[ps.pillText, { color: P.dark }]}>{qty} {qty === 1 ? 'unit' : 'units'}</Text>
              </View>
              {phone && (
                <View style={[ps.pill, pendingImei ? { backgroundColor: P.warnSoft } : null]}>
                  <Text style={[ps.pillText, pendingImei ? { color: P.warn } : null]}>{pendingImei} IMEI pending</Text>
                </View>
              )}
            </View>

            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={[ps.body, narrow && { padding: 16 }, editing && { backgroundColor: P.canvas }]}
              keyboardShouldPersistTaps="handled">
              {editing ? edit : view}
            </ScrollView>

            {/* fixed at the bottom, does not scroll: the item cost (qty × selling price); on the edit face also Save */}
            <View style={[ps.footer, narrow && { paddingHorizontal: 16 }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={ps.totalLabel}>Total Item Cost</Text>
                <Text style={ps.totalAmt} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{rs(total)}</Text>
                <Text style={ps.totalSmall}>{qty} {'×'} {rs(sellN)}</Text>
              </View>
              {editing && (
                <TouchableOpacity onPress={save} style={fm.save} activeOpacity={0.85} accessibilityRole="button">
                  <Text style={fm.saveText}>Save</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>

      <Scanner visible={!!scanFor} onClose={() => setScanFor(null)} hint="Point at the IMEI barcode (15 digits)"
        accept={v => /^\d{15}$/.test(v)}
        onScan={v => { const f = scanFor; setScanFor(null); if (f) setU(f.uid, f.k)(v); }} />
      <OcrScanner visible={serialScan} only={['serial']} onClose={() => setSerialScan(false)}
        onResult={p => { setSerialScan(false); if (p && p.serial) setU(first.uid, 'serial')(p.serial); else Alert.alert('No Serial No found', 'Take the photo again closer, or type it.'); }} />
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
  rowLine: { borderTopWidth: 1, borderTopColor: P.line },
  fieldIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: P.canvas, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  fieldLabel: { flex: 1, fontSize: 13, color: P.muted },
  fieldValue: { fontSize: 14, fontWeight: '700', color: P.ink, textAlign: 'right', maxWidth: '62%' },
  code: { fontFamily: 'monospace', letterSpacing: 0.4 },
  notAdded: { fontSize: 13, color: P.muted },
  no: { width: 26, height: 26, lineHeight: 26, borderRadius: 8, backgroundColor: P.canvas, color: P.dark, fontWeight: '800', fontSize: 12, textAlign: 'center', marginRight: 11, overflow: 'hidden' },
  unitMain: { fontSize: 14, fontWeight: '700', color: P.ink, fontFamily: 'monospace' },
  unitSub: { fontSize: 12, color: P.muted, marginTop: 2 },
  priceCard: { borderWidth: 1, borderColor: P.line, borderRadius: 14, overflow: 'hidden' },
  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 58, paddingVertical: 8, paddingHorizontal: 13 },
  priceLabel: { fontSize: 13, fontWeight: '600', color: P.ink },
  small: { fontSize: 11, fontWeight: '500', color: P.muted },
  stepValue: { minWidth: 34, fontSize: 16, fontWeight: '800', color: P.ink, textAlign: 'center' },
  locked: { fontSize: 14, fontWeight: '700', color: P.muted },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 13, paddingBottom: 16, backgroundColor: P.dark },
  totalLabel: { fontSize: 11, fontWeight: '600', color: 'rgba(255,255,255,0.8)' },
  totalAmt: { fontSize: 22, fontWeight: '800', color: '#fff' },
  totalSmall: { fontSize: 11, color: 'rgba(255,255,255,0.75)' },
});
