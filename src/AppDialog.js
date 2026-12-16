import React, { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import FontIcon from './FontIcon';
import { TrashIcon } from './ImportGroup';
import { P } from './StockItemPopup';

// Every Alert.alert in the app (Yes/No questions, "Saved", "Deleted", log out, checks) as one dialog in the Stock look
// (Yamuna, 2026-12-16): centred white card, round icon at the top (red trash for a delete, log-out arrow, green tick
// for a done message, amber "!" for a check, teal "?" for a question), bold title, grey message, rounded buttons
// (No / Cancel = white with a border, Yes = teal, a destructive Yes = red). Several in a row are shown one after
// the other. installAppDialog() replaces Alert.alert; <AppDialogHost /> sits once at the top of App.js.
let queue = [];
let notify = null;
export function installAppDialog() {
  Alert.alert = (title, message, buttons, options) => {
    queue = [...queue, { title: title || '', message: message || '', buttons: buttons && buttons.length ? buttons : [{ text: 'OK' }], options: options || {} }];
    if (notify) notify(queue[0]);
  };
}

const kindOf = d => {
  const t = `${d.title} ${d.message}`.toLowerCase();
  const destructive = d.buttons.some(b => b.style === 'destructive');
  if (/log ?out|sign out/.test(t)) return 'logout';
  if (destructive && /delet|remov|erase|clear/.test(t)) return 'delete';
  if (d.buttons.length > 1) return destructive ? 'warn' : 'ask';
  if (/saved|deleted|added|created|done|success|updated|signed in|synced|sent/.test(t) && !/not |cannot|could not|failed|missing/.test(t)) return 'ok';
  return 'warn';
};

const Badge = ({ kind }) => {
  const bg = kind === 'delete' || kind === 'logout' ? '#FBEAE7' : kind === 'warn' ? '#FBEFD2' : P.soft;
  return (
    <View style={[ds.badge, { backgroundColor: bg }]}>
      {kind === 'delete' ? <TrashIcon color={P.danger} size={24} />
        : kind === 'logout' ? <FontIcon name="box-arrow-right" size={24} color={P.danger} center />
        : kind === 'ok' ? <FontIcon name="check" size={30} color={P.primary} center />
        : <Text style={[ds.mark, { color: kind === 'warn' ? '#8A5A10' : P.primary }]}>{kind === 'warn' ? '!' : '?'}</Text>}
    </View>
  );
};

export function AppDialogHost() {
  const [cur, setCur] = useState(queue[0] || null);
  const { width } = useWindowDimensions();
  useEffect(() => {
    notify = d => setCur(c => c || d);
    if (queue[0]) setCur(queue[0]);
    return () => { notify = null; };
  }, []);
  if (!cur) return null;

  const press = b => {
    queue = queue.slice(1);
    setCur(queue[0] || null);
    if (b && b.onPress) setTimeout(() => b.onPress(), 0); // after this dialog is gone, so a follow-up question shows next
  };
  const cancelBtn = cur.buttons.find(b => b.style === 'cancel');
  // back button / tap outside: the No / Cancel button; a single OK closes; otherwise stays open
  const dismiss = () => {
    if (cancelBtn) return press(cancelBtn);
    if (cur.buttons.length === 1 && cur.options.cancelable !== false) return press(cur.buttons[0]);
    return undefined;
  };
  const kind = kindOf(cur);
  const stack = cur.buttons.length > 2 || (width < 360 && cur.buttons.some(b => (b.text || '').length > 12));
  // the cancel button first (left / top), the main one last
  const ordered = [...cur.buttons.filter(b => b.style === 'cancel'), ...cur.buttons.filter(b => b.style !== 'cancel')];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss} statusBarTranslucent>
      <View style={ds.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="Close" />
        <View style={[ds.card, { width: Math.min(400, width - 40) }]} accessibilityRole="alert">
          <Badge kind={kind} />
          {!!cur.title && <Text style={ds.title}>{cur.title}</Text>}
          {!!cur.message && <Text style={ds.msg}>{cur.message}</Text>}
          <View style={[ds.row, stack && { flexDirection: 'column' }]}>
            {ordered.map((b, i) => {
              const cancel = b.style === 'cancel' || (ordered.length > 1 && i < ordered.length - 1 && b.style !== 'destructive');
              const red = b.style === 'destructive';
              return (
                <TouchableOpacity key={`${b.text}${i}`} onPress={() => press(b)} activeOpacity={0.85} accessibilityRole="button"
                  style={[ds.btn, stack ? { alignSelf: 'stretch' } : { flex: 1 }, cancel ? ds.btnGhost : { backgroundColor: red ? P.danger : P.primary }]}>
                  <Text style={[ds.btnText, cancel && { color: P.ink }]} numberOfLines={2}>{b.text || 'OK'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const ds = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(14,30,36,0.5)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { alignItems: 'center', backgroundColor: P.surface, borderRadius: 22, paddingTop: 24, paddingHorizontal: 22, paddingBottom: 20,
    borderWidth: 1, borderColor: P.line, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 30, shadowOffset: { width: 0, height: 12 }, elevation: 12 },
  badge: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  mark: { fontSize: 28, fontWeight: '900', lineHeight: 32 },
  title: { fontSize: 19, fontWeight: '800', color: P.ink, textAlign: 'center' },
  msg: { fontSize: 14, lineHeight: 20, color: P.muted, textAlign: 'center', marginTop: 8 },
  row: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 20 },
  btn: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  btnGhost: { backgroundColor: P.surface, borderWidth: 1.5, borderColor: P.line },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800', textAlign: 'center' },
});
