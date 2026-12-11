import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, TouchableOpacity, View } from 'react-native';
import { parseBoxText } from './ocrParse';
import { ocrWorker, prepare, readCanvas, takePhoto } from './webOcr';
import { Btn, s, C } from './ui';

// Browser version of the box-label scan (same props as the phone's src/OcrScanner.js).
// 1) Camera with a red frame: the user fits the box label in the frame and taps "Take photo".
// 2) Only the part inside the red frame is read (tesseract.js), once, from a sharp still photo.
// 3) The values found (IMEI 1, IMEI 2, model, RAM, storage, colour, MRP) are shown with the photo:
//    "Use this" fills the form, "Take again" goes back to the camera. No camera: a message, the details are typed.
const hasCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const FIELDS = [['imei', 'IMEI 1'], ['imei2', 'IMEI 2'], ['brand', 'Brand'], ['model', 'Model'], ['ram', 'RAM'], ['storage', 'Storage'], ['color', 'Colour'], ['mrp', 'MRP']];
const FRAME = { x: 0.06, y: 0.1, w: 0.88, h: 0.8 }; // the red frame, as a part of the camera picture
const RED = '#E53935';

export default function OcrScanner({ visible, onResult, onClose }) {
  const camOk = hasCamera();
  // the video box appears a moment after the Modal opens (react-native-web): keep it in state
  const [vid, setVid] = useState(null);
  const [ratio, setRatio] = useState(16 / 9);   // the camera picture's width / height (the box keeps it, so the frame matches)
  const [camErr, setCamErr] = useState('');
  const [busy, setBusy] = useState('');
  const [shot, setShot] = useState(null);       // after "Take photo": { url, p, raw }
  const [torch, setTorch] = useState(false);
  const [torchMsg, setTorchMsg] = useState('');
  const trackRef = useRef(null);
  const torchFn = useRef(null);                 // turns the camera light on / off; null = this camera has no light

  useEffect(() => { if (visible) { setShot(null); setBusy(''); setCamErr(''); setTorch(false); setTorchMsg(''); } }, [visible]);

  // camera on while the scanner is open and no photo is being shown
  useEffect(() => {
    if (!visible || !camOk || !vid || shot) return undefined;
    let live = true, stream = null;
    torchFn.current = null; trackRef.current = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (!live) { stream.getTracks().forEach(t => t.stop()); return; }
        const track = stream.getVideoTracks()[0];
        trackRef.current = track;
        const caps = (track.getCapabilities && track.getCapabilities()) || {};
        if (caps.focusMode && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        if (caps.torch) torchFn.current = on => track.applyConstraints({ advanced: [{ torch: on }] });
        vid.onloadedmetadata = () => { if (vid.videoWidth && vid.videoHeight) setRatio(vid.videoWidth / vid.videoHeight); };
        vid.srcObject = stream; await vid.play().catch(() => {});
        if (torch && torchFn.current) torchFn.current(true).catch(() => {});
        ocrWorker().catch(() => {}); // get the text reader ready while the label is lined up
      } catch (e) {
        if (live) setCamErr(/denied|notallowed|permission/i.test(String(e && (e.name + e.message)))
          ? 'Camera permission was refused. Allow the camera for ShopBill in the browser settings.' : 'No camera could be started.');
      }
    })();
    return () => { live = false; trackRef.current = null; if (stream) stream.getTracks().forEach(t => t.stop()); };
  }, [visible, camOk, vid, shot]); // eslint-disable-line react-hooks/exhaustive-deps

  const flipTorch = async () => {
    if (!torchFn.current) { setTorchMsg('This camera has no torch (most PC webcams). Use a desk lamp, or the phone.'); return; }
    try { await torchFn.current(!torch); setTorch(!torch); setTorchMsg(''); } catch (e) { setTorchMsg('The torch could not be switched on.'); }
  };

  const capture = async () => {
    if (!vid || !vid.videoWidth || busy) return;
    setBusy('Taking the photo...');
    try {
      const photo = await takePhoto(vid, trackRef.current);
      const c = prepare(photo, FRAME, 2000); // only the part inside the red frame
      const url = c.toDataURL('image/jpeg', 0.7);
      setBusy('Reading the label (first time: needs internet)...');
      const raw = await readCanvas(c);
      setShot({ url, raw, p: parseBoxText(raw) });
    } catch (e) {
      setShot({ url: null, raw: '', p: {}, err: String((e && e.message) || e) });
    } finally { setBusy(''); }
  };

  const found = shot ? FIELDS.filter(([k]) => shot.p[k]) : [];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: 560, maxHeight: '96%', overflow: 'auto' }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 6 }}>Label scan</Text>
          {!camOk ? (
            <View>
              <Text style={[s.mute, { marginBottom: 12 }]}>No camera was found on this computer. Type the details, or use the phone app.</Text>
              <Btn title="Close" onPress={onClose} />
            </View>
          ) : shot ? (
            // ---- the photo and what was read from it ----
            <View>
              {!!shot.url && React.createElement('img', { src: shot.url, alt: 'Label photo',
                style: { width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 8, border: `2px solid ${RED}`, marginBottom: 10 } })}
              {found.length ? (
                <View style={{ backgroundColor: '#E6F4EA', borderRadius: 8, padding: 10, marginBottom: 10 }}>
                  {found.map(([k, label]) => (
                    <Text key={k} style={{ color: '#1B7A3E', fontSize: 15, marginBottom: 2 }}><Text style={{ fontWeight: '700' }}>{label}: </Text>{shot.p[k]}</Text>
                  ))}
                </View>
              ) : (
                <Text style={{ color: C.warn, marginBottom: 10 }}>
                  {shot.err || 'Nothing could be read from this photo. Take it again: label flat, filling the red frame, in good light, not blurred.'}
                </Text>
              )}
              <View style={s.row}>
                <Btn title="Take again" kind="ghost" onPress={() => setShot(null)} style={{ flex: 1, marginRight: 8 }} />
                <Btn title="Use this" disabled={!found.length} onPress={() => onResult(shot.p, shot.raw)} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            // ---- camera with the red frame ----
            <View>
              <Text style={[s.mute, { marginBottom: 8 }]}>Fit the box label (with the IMEI numbers) inside the red frame, hold still, then tap Take photo.</Text>
              {!camErr ? (
                <View style={{ backgroundColor: '#000', borderRadius: 8, overflow: 'hidden', width: '100%', aspectRatio: ratio, maxHeight: 360, marginBottom: 10 }}>
                  {React.createElement('video', { ref: setVid, muted: true, playsInline: true, autoPlay: true,
                    style: { width: '100%', height: '100%', objectFit: 'fill' } })}
                  <View pointerEvents="none" style={{ position: 'absolute', left: `${FRAME.x * 100}%`, top: `${FRAME.y * 100}%`,
                    width: `${FRAME.w * 100}%`, height: `${FRAME.h * 100}%`, borderWidth: 3, borderColor: RED, borderRadius: 6 }} />
                  <TouchableOpacity onPress={flipTorch} accessibilityLabel="Torch"
                    style={{ position: 'absolute', right: 8, top: 8, backgroundColor: torch ? C.btn : 'rgba(0,0,0,0.55)', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 }}>
                    <Text style={{ color: '#fff', fontWeight: '700' }}>{torch ? 'Torch on' : 'Torch'}</Text>
                  </TouchableOpacity>
                </View>
              ) : <Text style={{ color: C.warn, marginBottom: 10 }}>{camErr}</Text>}
              {!!torchMsg && <Text style={{ color: C.warn, marginBottom: 8 }}>{torchMsg}</Text>}
              {!!busy && (
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                  <ActivityIndicator color={C.btn} /><Text style={[s.mute, { marginLeft: 8 }]}>{busy}</Text>
                </View>
              )}
              <View style={s.row}>
                <Btn title="Close scanner" kind="ghost" onPress={onClose} style={{ flex: 1, marginRight: 8 }} />
                <Btn title="Take photo" onPress={capture} disabled={!!busy || !!camErr} style={{ flex: 1 }} />
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}
