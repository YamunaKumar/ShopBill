import React, { useEffect, useState } from 'react';
import { Modal, Text, TextInput, View } from 'react-native';
import { Btn, s, C } from './ui';

// PC version of the barcode scanner: a USB barcode scanner (it types the code and presses Enter) or typing by hand.
// Same props as the phone scanner (src/Scanner.js).
export default function Scanner({ visible, onScan, onClose, hint = 'Scan the barcode', accept }) {
  const [val, setVal] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { if (visible) { setVal(''); setMsg(''); } }, [visible]);

  const done = () => {
    const v = val.trim();
    if (!v) return;
    if (accept && !accept(v)) { setMsg(`"${v}" does not look right for this box. Check it, or tap Use anyway.`); return; }
    onScan(v);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: 440 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 4 }}>Scan barcode</Text>
          <Text style={[s.mute, { marginBottom: 10 }]}>{hint}. Use a USB barcode scanner, or type the number and press Enter.</Text>
          <TextInput autoFocus value={val} onChangeText={t => { setVal(t); setMsg(''); }} onSubmitEditing={done}
            style={[s.input, { fontSize: 18, letterSpacing: 1 }]} placeholder="Waiting for the scanner..." placeholderTextColor="#8A9692" />
          {!!msg && <Text style={{ color: C.warn, marginTop: 6 }}>{msg}</Text>}
          <View style={[s.row, { marginTop: 12 }]}>
            <Btn title="Close" kind="ghost" onPress={onClose} style={{ flex: 1, marginRight: 8 }} />
            <Btn title={msg ? 'Use anyway' : 'Use this'} onPress={() => (msg ? onScan(val.trim()) : done())} style={{ flex: 1 }} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
