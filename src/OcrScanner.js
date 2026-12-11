import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, ActivityIndicator, Pressable, TouchableOpacity } from 'react-native';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import { parseBoxText } from './ocrParse';
import { Btn } from './ui';

// Takes a photo of the box label, reads the text on the phone (offline) and returns the parsed fields.
// Opens ready to shoot (camera permission is only asked the first time). Has a torch and a "Close scanner" button.
// onResult(parsed | null, rawTextOrErrorMessage)
export default function OcrScanner({ visible, onResult, onClose }) {
  const device = useCameraDevice('back');
  const cam = useRef(null);
  const [granted, setGranted] = useState(() => Camera.getCameraPermissionStatus() === 'granted');
  const [busy, setBusy] = useState(false);
  const [torch, setTorch] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setBusy(false);
    setTorch(false);
    if (Camera.getCameraPermissionStatus() === 'granted') setGranted(true);
    else Camera.requestCameraPermission().then(r => setGranted(r === 'granted'));
  }, [visible]);

  const capture = async () => {
    if (!cam.current || busy) return;
    setBusy(true);
    try {
      // the camera must stay active while the photo is taken, so it is never switched off here
      const photo = await cam.current.takePhoto({ flash: 'off', enableShutterSound: false });
      const uri = photo.path.startsWith('file://') ? photo.path : `file://${photo.path}`;
      const res = await TextRecognition.recognize(uri);
      const raw = res?.text || '';
      onResult(parseBoxText(raw), raw);
    } catch (e) {
      onResult(null, String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const focusAt = e => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    cam.current?.focus({ x, y }).catch(() => {});
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {granted && device ? (
          <View style={{ flex: 1 }}>
            <Pressable style={{ flex: 1 }} onPress={focusAt}>
              <Camera ref={cam} style={{ flex: 1 }} device={device} isActive={visible} photo
                torch={torch && device.hasTorch ? 'on' : 'off'} />
            </Pressable>
            <Text pointerEvents="none" style={{ position: 'absolute', top: 24, left: 16, right: 64, color: '#fff', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.55)', padding: 8, borderRadius: 6 }}>
              Fit the label (brand, model, colour, RAM, MRP) in view. Tap the text to focus, use the torch in poor light, then tap Capture.
            </Text>
            {busy && (
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' }}>
                <ActivityIndicator size="large" color="#fff" />
                <Text style={{ color: '#fff', marginTop: 10 }}>Reading label...</Text>
              </View>
            )}
          </View>
        ) : (
          <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
            <Text style={{ color: '#fff', marginBottom: 12 }}>
              {granted ? 'No camera found on this device.' : 'Camera access is needed to read the box label.'}
            </Text>
            {!granted && <Btn title="Allow camera" onPress={() => Camera.requestCameraPermission().then(r => setGranted(r === 'granted'))} />}
          </View>
        )}
        {/* ✕ at the top right closes the scanner */}
        <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close scanner"
          style={{ position: 'absolute', top: 22, right: 14, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 22, lineHeight: 24 }}>{'✕'}</Text>
        </TouchableOpacity>
        <View style={{ flexDirection: 'row', margin: 16 }}>
          {!!device?.hasTorch && (
            <Btn title={torch ? 'Torch: on' : 'Torch: off'} kind="ghost" onPress={() => setTorch(t => !t)}
              style={{ flex: 1, marginRight: 8, backgroundColor: torch ? '#FFE9A8' : '#fff' }} />
          )}
          <Btn title="Close scanner" kind="ghost" onPress={onClose} style={{ flex: 1.3, marginRight: 8, backgroundColor: '#fff' }} />
          <Btn title="Capture" onPress={capture} disabled={busy || !granted || !device} style={{ flex: 1.4 }} />
        </View>
      </View>
    </Modal>
  );
}
