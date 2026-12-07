import React, { useEffect, useRef, useState } from 'react';
import { Modal, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Btn, s, C } from './ui';

// PC / browser version of the barcode scanner (same props as the phone's src/Scanner.js).
//  - Installed app (PWA) with a camera: scans with the camera (zxing), with a torch where the camera has one.
//  - Always: a box for a USB barcode scanner (it types the code and presses Enter) or typing by hand.
export const isPwa = () => typeof window !== 'undefined' && !!(
  (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: window-controls-overlay)').matches))
  || window.navigator.standalone === true);
const hasCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

export default function Scanner({ visible, onScan, onClose, hint = 'Scan the barcode', accept }) {
  const camOk = isPwa() && hasCamera();
  const [val, setVal] = useState('');
  const [msg, setMsg] = useState('');
  const [seen, setSeen] = useState([]);       // codes the camera read that do not match (tap to use)
  const [camErr, setCamErr] = useState('');
  const [torch, setTorch] = useState(null);   // null = no torch on this camera
  const video = useRef(null);
  const controls = useRef(null);
  const done = useRef(false);
  const cb = useRef({});
  cb.current = { onScan, accept };

  useEffect(() => { if (visible) { setVal(''); setMsg(''); setSeen([]); setCamErr(''); setTorch(null); done.current = false; } }, [visible]);

  // camera: start when the scanner opens, stop when it closes
  useEffect(() => {
    if (!visible || !camOk) return undefined;
    let live = true;
    const seenSet = new Set();
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (!live || !video.current) return;
        const reader = new BrowserMultiFormatReader();
        const c = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current, result => {
          if (!result || done.current) return;
          const v = String(result.getText() || '').trim();
          if (!v) return;
          const { accept: ok, onScan: use } = cb.current;
          if (!ok || ok(v)) { done.current = true; use(v); return; }
          if (!seenSet.has(v)) { seenSet.add(v); setSeen([...seenSet].slice(-6)); }
        });
        if (!live) { c.stop(); return; }
        controls.current = c;
        if (c.switchTorch) setTorch(false);
      } catch (e) {
        if (live) setCamErr(/denied|permission|notallowed/i.test(String(e && (e.name + e.message))) ? 'Camera permission was refused. Allow the camera for ShopBill in the browser settings, or use the box below.' : 'No camera could be started. Use the box below.');
      }
    })();
    return () => { live = false; if (controls.current) { controls.current.stop(); controls.current = null; } };
  }, [visible, camOk]);

  const flipTorch = async () => {
    if (!controls.current || !controls.current.switchTorch) return;
    try { await controls.current.switchTorch(!torch); setTorch(!torch); } catch (e) { setTorch(null); }
  };

  const typed = () => {
    const v = val.trim();
    if (!v) return;
    if (accept && !accept(v)) { setMsg(`"${v}" does not look right for this box. Check it, or tap Use anyway.`); return; }
    done.current = true;
    onScan(v);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: 480 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 4 }}>Scan barcode</Text>
          <Text style={[s.mute, { marginBottom: 10 }]}>
            {hint}. {camOk ? 'Hold the barcode in front of the camera, or use the box below.' : 'Use a USB barcode scanner, or type the number and press Enter.'}
          </Text>

          {camOk && !camErr && (
            <View style={{ backgroundColor: '#000', borderRadius: 8, overflow: 'hidden', height: 260, marginBottom: 10 }}>
              {React.createElement('video', { ref: video, muted: true, playsInline: true, autoPlay: true,
                style: { width: '100%', height: '100%', objectFit: 'cover' } })}
              {torch !== null && (
                <TouchableOpacity onPress={flipTorch} style={{ position: 'absolute', right: 8, top: 8, backgroundColor: torch ? C.btn : 'rgba(0,0,0,0.5)', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 }}>
                  <Text style={{ color: '#fff', fontWeight: '700' }}>{torch ? 'Torch on' : 'Torch'}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          {!!camErr && <Text style={{ color: C.warn, marginBottom: 8 }}>{camErr}</Text>}
          {seen.length > 0 && (
            <View style={{ marginBottom: 8 }}>
              <Text style={s.mute}>Other barcodes seen (tap the right one):</Text>
              {seen.map(v => (
                <TouchableOpacity key={v} onPress={() => { done.current = true; onScan(v); }} style={{ paddingVertical: 6 }}>
                  <Text style={{ color: C.btn, fontWeight: '700', fontSize: 16 }}>{v}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <TextInput autoFocus={!camOk} value={val} onChangeText={t => { setVal(t); setMsg(''); }} onSubmitEditing={typed}
            style={[s.input, { fontSize: 18, letterSpacing: 1 }]} placeholder={camOk ? 'Or type / USB scanner...' : 'Waiting for the scanner...'} placeholderTextColor="#8A9692" />
          {!!msg && <Text style={{ color: C.warn, marginTop: 6 }}>{msg}</Text>}
          <View style={[s.row, { marginTop: 12 }]}>
            <Btn title="Close scanner" kind="ghost" onPress={onClose} style={{ flex: 1, marginRight: 8 }} />
            <Btn title={msg ? 'Use anyway' : 'Use this'} onPress={() => (msg ? onScan(val.trim()) : typed())} style={{ flex: 1 }} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
