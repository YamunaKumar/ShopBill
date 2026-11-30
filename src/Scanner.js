import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity } from 'react-native';
import { Camera, useCameraDevice, useCodeScanner } from 'react-native-vision-camera';
import { Btn } from './ui';

const TYPES = ['code-128', 'code-39', 'code-93', 'codabar', 'ean-13', 'ean-8', 'itf', 'upc-e', 'upc-a', 'qr', 'pdf-417', 'aztec'];
const isGranted = () => Camera.getCameraPermissionStatus() === 'granted';

// Barcode scanner. It starts scanning the moment it opens (camera permission is only asked the first time),
// has a torch and a "Close scanner" button, and starts fresh every time it is opened.
// `accept(value)` auto-picks the first barcode that matches (for example a 15-digit IMEI).
// Barcodes seen but not matched are listed so the right one can be tapped.
export default function Scanner({ visible, onScan, onClose, hint = 'Point the camera at the barcode', accept }) {
  const device = useCameraDevice('back');
  const [granted, setGranted] = useState(isGranted);
  const [torch, setTorch] = useState(false);
  const [seen, setSeen] = useState([]);
  const done = useRef(false);
  const seenRef = useRef(new Set());
  const cb = useRef({});
  cb.current = { onScan, accept };

  useEffect(() => {
    if (!visible) return;
    done.current = false;
    seenRef.current = new Set();
    setSeen([]);
    setTorch(false);
    if (isGranted()) setGranted(true);
    else Camera.requestCameraPermission().then(r => setGranted(r === 'granted'));
  }, [visible]);

  const pick = v => { if (!done.current) { done.current = true; cb.current.onScan(v); } };

  const codeScanner = useCodeScanner({
    codeTypes: TYPES,
    onCodeScanned: codes => {
      if (done.current) return;
      const vals = codes.map(c => String(c.value || '').trim()).filter(Boolean);
      const ok = vals.find(v => !cb.current.accept || cb.current.accept(v));
      if (ok) return pick(ok);
      let added = false;
      for (const v of vals) if (!seenRef.current.has(v)) { seenRef.current.add(v); added = true; }
      if (added) setSeen([...seenRef.current].slice(-6));
    },
  });

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {granted && device ? (
          <View style={{ flex: 1 }}>
            <Camera style={{ flex: 1 }} device={device} isActive={visible} codeScanner={codeScanner} torch={torch && device.hasTorch ? 'on' : 'off'} />
            <Text style={{ position: 'absolute', top: 24, left: 16, right: 16, color: '#fff', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.55)', padding: 8, borderRadius: 6 }}>
              {hint}
            </Text>
            {seen.length > 0 && (
              <View style={{ position: 'absolute', bottom: 8, left: 12, right: 12, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 8, padding: 8 }}>
                <Text style={{ color: '#fff', marginBottom: 6 }}>Other barcodes seen. Tap one to use it:</Text>
                {seen.map(v => (
                  <TouchableOpacity key={v} onPress={() => pick(v)} style={{ backgroundColor: '#fff', borderRadius: 6, padding: 8, marginBottom: 4 }}>
                    <Text>{v}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        ) : (
          <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
            <Text style={{ color: '#fff', marginBottom: 12 }}>
              {granted ? 'No camera found on this device.' : 'Camera access is needed to scan barcodes.'}
            </Text>
            {!granted && <Btn title="Allow camera" onPress={() => Camera.requestCameraPermission().then(r => setGranted(r === 'granted'))} />}
          </View>
        )}
        <View style={{ flexDirection: 'row', margin: 16 }}>
          {!!device?.hasTorch && (
            <Btn title={torch ? 'Torch: on' : 'Torch: off'} kind="ghost" onPress={() => setTorch(t => !t)}
              style={{ flex: 1, marginRight: 8, backgroundColor: torch ? '#FFE9A8' : '#fff' }} />
          )}
          <Btn title="Close scanner" kind="ghost" onPress={onClose} style={{ flex: 1.3, backgroundColor: '#fff' }} />
        </View>
      </View>
    </Modal>
  );
}
