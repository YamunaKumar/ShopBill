import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, View } from 'react-native';
import { parseBoxText } from './ocrParse';
import { Btn, s, C } from './ui';
import { isPwa } from './Scanner.web';

// Browser version of the box-label scan (same props as the phone's src/OcrScanner.js).
// Installed app (PWA) with a camera: photo of the label -> text read with tesseract.js -> brand, model, colour, RAM, MRP.
// The reading files (about 5 MB) are downloaded the first time, so the first scan needs internet.
// In a normal browser tab: a message, the details are typed.
const hasCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

let workerReady = null;
const ocrWorker = () => (workerReady = workerReady || (async () => {
  const { createWorker } = await import('tesseract.js');
  return createWorker('eng');
})().catch(e => { workerReady = null; throw e; }));

export default function OcrScanner({ visible, onResult, onClose }) {
  const camOk = isPwa() && hasCamera();
  const video = useRef(null);
  const stream = useRef(null);
  const [busy, setBusy] = useState('');
  const [camErr, setCamErr] = useState('');

  useEffect(() => {
    if (!visible || !camOk) return undefined;
    let live = true;
    setBusy(''); setCamErr('');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .then(st => {
        if (!live) { st.getTracks().forEach(t => t.stop()); return; }
        stream.current = st;
        if (video.current) { video.current.srcObject = st; video.current.play().catch(() => {}); }
      })
      .catch(e => live && setCamErr(/denied|notallowed/i.test(String(e && (e.name + e.message)))
        ? 'Camera permission was refused. Allow the camera for ShopBill in the browser settings.' : 'No camera could be started.'));
    ocrWorker().catch(() => {}); // start downloading the reader while the camera opens
    return () => { live = false; if (stream.current) { stream.current.getTracks().forEach(t => t.stop()); stream.current = null; } };
  }, [visible, camOk]);

  const capture = async () => {
    const v = video.current;
    if (!v || !v.videoWidth || busy) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext('2d').drawImage(v, 0, 0);
    setBusy('Reading the label...');
    try {
      const w = await ocrWorker();
      const { data } = await w.recognize(canvas);
      const raw = (data && data.text) || '';
      onResult(parseBoxText(raw), raw);
    } catch (e) {
      onResult(null, String((e && e.message) || e));
    } finally { setBusy(''); }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: 520 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 6 }}>Label scan</Text>
          {!camOk ? (
            <View>
              <Text style={[s.mute, { marginBottom: 12 }]}>
                Label scan works in the installed ShopBill app (Install icon in the browser's address bar) and in the phone app. Here, type the details.
              </Text>
              <Btn title="Close" onPress={onClose} />
            </View>
          ) : (
            <View>
              <Text style={[s.mute, { marginBottom: 8 }]}>Fill the frame with the box label, hold still, then tap Read label.</Text>
              {!camErr ? (
                <View style={{ backgroundColor: '#000', borderRadius: 8, overflow: 'hidden', height: 300, marginBottom: 10 }}>
                  {React.createElement('video', { ref: video, muted: true, playsInline: true, autoPlay: true,
                    style: { width: '100%', height: '100%', objectFit: 'cover' } })}
                </View>
              ) : <Text style={{ color: C.warn, marginBottom: 10 }}>{camErr}</Text>}
              {!!busy && (
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                  <ActivityIndicator color={C.btn} /><Text style={[s.mute, { marginLeft: 8 }]}>{busy}</Text>
                </View>
              )}
              <View style={s.row}>
                <Btn title="Close scanner" kind="ghost" onPress={onClose} style={{ flex: 1, marginRight: 8 }} />
                <Btn title="Read label" onPress={capture} disabled={!!busy || !!camErr} style={{ flex: 1 }} />
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}
