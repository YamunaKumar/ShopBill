import React, { useEffect, useRef, useState } from 'react';
import { Modal, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Btn, s, C } from './ui';
import { findImeis, findLabelledImeis } from './ocrParse';
import { readFrame } from './webLabel'; // printed IMEIs: PaddleOCR (was tesseract.js, 2026-12-12)

// PC / browser version of the barcode scanner (same props as the phone's src/Scanner.js).
//  - With a camera (installed app or browser tab): scans with the camera (zxing), with a torch where the camera has one.
//  - Always: a box for a USB barcode scanner (it types the code and presses Enter) or typing by hand.
export const isPwa = () => typeof window !== 'undefined' && !!(
  (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: window-controls-overlay)').matches))
  || window.navigator.standalone === true);
const hasCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

export default function Scanner({ visible, onScan, onClose, hint = 'Scan the barcode', accept, want }) {
  const camOk = hasCamera(); // camera in the installed app and in a normal browser tab (https or localhost)
  const [val, setVal] = useState('');
  const [msg, setMsg] = useState('');
  const [seen, setSeen] = useState([]);       // codes the camera read that do not match (tap to use)
  const [camErr, setCamErr] = useState('');
  const [ocrMsg, setOcrMsg] = useState('');
  const [torchMsg, setTorchMsg] = useState('');   // the printed-number reading (OCR) is running
  const [torch, setTorch] = useState(null);   // null = no torch on this camera
  // the video box appears a moment after the Modal opens (react-native-web), so keep it in state and start the camera then
  const [vid, setVid] = useState(null);
  const controls = useRef(null);
  const done = useRef(false);
  const cb = useRef({});
  cb.current = { onScan, accept, want }; // want: 'imei' or 'imei2' = which labelled number to take from the printed text

  useEffect(() => { if (visible) { setVal(''); setMsg(''); setSeen([]); setCamErr(''); setOcrMsg(''); setTorchMsg(''); setTorch(null); done.current = false; } }, [visible]);

  // camera: start when the scanner opens, stop when it closes
  useEffect(() => {
    if (!visible || !camOk || !vid) return undefined;
    let live = true, stream = null, timer = null, zx = null;
    const seenSet = new Set();
    const got = text => {
      if (!live || done.current) return;
      const v = String(text || '').trim();
      if (!v) return;
      const { accept: ok, onScan: use } = cb.current;
      if (!ok || ok(v)) { done.current = true; use(v); return; }
      if (!seenSet.has(v)) { seenSet.add(v); setSeen([...seenSet].slice(-6)); }
    };
    // No barcode after 3 seconds (a webcam often cannot focus on the thin IMEI bars): also read the printed
    // numbers with OCR. One IMEI that fits: used at once; two (IMEI 1 and 2): listed to tap the right one.
    const ocrFallback = async () => {
      await new Promise(r => setTimeout(r, 3000));
      if (!live || done.current) return;
      setOcrMsg('Barcode not read yet: also reading the printed numbers...');
      try {
        while (live && !done.current) {
          const raw = await readFrame(vid);
          if (!live || done.current) return;
          // the IMEI 1 / IMEI 2 box: the number printed after that label is used at once
          const lab = (cb.current.want === 'imei' || cb.current.want === 'imei2') ? findLabelledImeis(raw)[cb.current.want] : '';
          if (lab && (!cb.current.accept || cb.current.accept(lab))) { got(lab); return; }
          const nums = findImeis(raw).filter(x => !cb.current.accept || cb.current.accept(x));
          if (nums.length === 1 && !seenSet.size) { got(nums[0]); return; }
          for (const x of nums) if (!seenSet.has(x)) { seenSet.add(x); setSeen([...seenSet].slice(-6)); }
          await new Promise(r => setTimeout(r, 300));
        }
      } catch (e) { if (live) setOcrMsg('The number reader could not start (it needs internet the first time).'); }
    };
    (async () => {
      try {
        // a sharp, wide picture: IMEI barcodes are long and thin, a small (640 px) picture blurs the bars
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
          facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (!live) { stream.getTracks().forEach(t => t.stop()); return; }
        const track = stream.getVideoTracks()[0];
        const caps = (track.getCapabilities && track.getCapabilities()) || {};
        if (caps.focusMode && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        controls.current = {
          stop: () => { if (timer) clearTimeout(timer); if (zx) zx.stop(); stream.getTracks().forEach(t => t.stop()); },
          switchTorch: caps.torch ? on => track.applyConstraints({ advanced: [{ torch: on }] }) : null,
        };
        if (caps.torch) setTorch(false);
        vid.srcObject = stream;
        await vid.play().catch(() => {});
        ocrFallback();

        // 1) the browser's own barcode reader (Chrome on Android, Mac): fast and good with IMEI barcodes
        let native = null;
        if (typeof window.BarcodeDetector === 'function') {
          const want = ['code_128', 'ean_13', 'ean_8', 'code_39', 'code_93', 'upc_a', 'upc_e', 'itf', 'codabar', 'qr_code', 'data_matrix', 'pdf417'];
          const have = await window.BarcodeDetector.getSupportedFormats().catch(() => []);
          const formats = want.filter(f => have.includes(f));
          if (formats.length) native = new window.BarcodeDetector({ formats });
        }
        if (native) {
          const tick = async () => {
            if (!live || done.current) return;
            try { if (vid.readyState >= 2) for (const b of await native.detect(vid)) got(b.rawValue); } catch (e) { /* next frame */ }
            timer = setTimeout(tick, 120);
          };
          tick();
          return;
        }
        // 2) otherwise zxing (Chrome / Edge on Windows), told which barcodes to look for and to try harder
        const [{ BrowserMultiFormatReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
        if (!live) return;
        const hints = new Map();
        hints.set(DecodeHintType.TRY_HARDER, true);
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.ITF, BarcodeFormat.QR_CODE]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 80, delayBetweenScanSuccess: 300 });
        zx = await reader.decodeFromVideoElement(vid, result => { if (result) got(result.getText()); });
        if (!live) zx.stop();
      } catch (e) {
        if (live) setCamErr(/denied|permission|notallowed/i.test(String(e && (e.name + e.message))) ? 'Camera permission was refused. Allow the camera for ShopBill in the browser settings, or use the box below.' : 'No camera could be started. Use the box below.');
      }
    })();
    return () => {
      live = false;
      if (controls.current) { controls.current.stop(); controls.current = null; } else if (stream) stream.getTracks().forEach(t => t.stop());
    };
  }, [visible, camOk, vid]);

  const flipTorch = async () => {
    if (!controls.current || !controls.current.switchTorch) { setTorchMsg('This camera has no torch (most PC webcams). Use a desk lamp, or the phone.'); return; }
    try { await controls.current.switchTorch(!torch); setTorch(!torch); } catch (e) { setTorchMsg('The torch could not be switched on.'); }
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
            {hint}. {camOk ? 'Hold the barcode flat, in good light, about 15 to 25 cm from the camera (fill the width, keep it sharp), or use the box below.' : 'Use a USB barcode scanner, or type the number and press Enter.'}
          </Text>

          {camOk && !camErr && (
            <View style={{ backgroundColor: '#000', borderRadius: 8, overflow: 'hidden', height: 260, marginBottom: 10 }}>
              {React.createElement('video', { ref: setVid, muted: true, playsInline: true, autoPlay: true,
                style: { width: '100%', height: '100%', objectFit: 'cover' } })}
              <TouchableOpacity onPress={flipTorch} accessibilityLabel="Torch" style={{ position: 'absolute', right: 8, top: 8, backgroundColor: torch ? C.btn : 'rgba(0,0,0,0.5)', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 }}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>{torch ? 'Torch on' : 'Torch'}</Text>
              </TouchableOpacity>
            </View>
          )}
          {!!camErr && <Text style={{ color: C.warn, marginBottom: 8 }}>{camErr}</Text>}
          {!!torchMsg && <Text style={{ color: C.warn, marginBottom: 8 }}>{torchMsg}</Text>}
          {!camErr && !!ocrMsg && <Text style={[s.mute, { marginBottom: 8 }]}>{ocrMsg}</Text>}
          {seen.length > 0 && (
            <View style={{ marginBottom: 8 }}>
              <Text style={s.mute}>Numbers seen (tap the right one):</Text>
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
