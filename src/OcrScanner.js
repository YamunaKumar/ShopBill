import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Camera, useCameraDevice, useCodeScanner } from 'react-native-vision-camera';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import { pick, errorCodes, isErrorWithCode } from '@react-native-documents/picker';
import { mergeLabel } from './labelMerge';
import ScanReview, { ALL, loadCatalogue } from './ScanReview';
import { Btn, s, C } from './ui';

// Phone version of the box-label scan, same flow and look as the browser (src/OcrScanner.web.js) (Yamuna, 2026-12-13):
// 1) Popup with ✕ at the top right: camera with a red frame + Torch, then "Take photo", or "Choose from gallery"
//    (JPG / JPEG / PNG). No preview / crop / rotate.
// 2) Read on the phone, offline: printed text with ML Kit; barcodes with the camera's code scanner while the label
//    is in view (a gallery photo has text only, its IMEIs are read from the printed numbers).
// 3) Merged and checked by src/labelMerge.js (IMEI 15 digits + Luhn, barcode first, brand/model from the lists).
// 4) "Scanned product details" review (src/ScanReview.js): ✎ edit, red trash, ✓ for a flagged IMEI, "Use this".
// Props as before: onResult(fields, rawText), onClose, only, anyOne, noEdit.
const CODE_TYPES = ['code-128', 'code-39', 'code-93', 'ean-13', 'ean-8', 'upc-a', 'upc-e', 'itf', 'qr', 'data-matrix'];
const IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];
const RED = '#E53935';

export default function OcrScanner({ visible, onResult, onClose, only, anyOne, noEdit }) {
  const limited = !!(only && only.length);
  const main = limited ? ALL.filter(([k]) => only.includes(k)) : ALL;
  const names = main.map(([, l]) => l).join(', ');
  const device = useCameraDevice('back');
  const cam = useRef(null);
  const [granted, setGranted] = useState(() => Camera.getCameraPermissionStatus() === 'granted');
  const [busy, setBusy] = useState('');
  const [torch, setTorch] = useState(false);
  const [res, setRes] = useState(null);      // after reading: { f: fields, raw, err }
  const seen = useRef(new Map());            // barcodes seen while the label is in view: value -> height on the picture
  const cat = useRef(null);

  useEffect(() => {
    if (!visible) return;
    setRes(null); setBusy(''); setTorch(false);
    seen.current = new Map();
    loadCatalogue().then(c => { cat.current = c; }).catch(() => { cat.current = {}; });
    if (Camera.getCameraPermissionStatus() === 'granted') setGranted(true);
    else Camera.requestCameraPermission().then(r => setGranted(r === 'granted'));
  }, [visible]);

  const codeScanner = useCodeScanner({
    codeTypes: CODE_TYPES,
    onCodeScanned: codes => {
      for (const c of codes) {
        const v = String(c.value || '').trim();
        if (v && !seen.current.has(v)) seen.current.set(v, (c.frame && c.frame.y) || 0);
      }
    },
  });
  // barcodes top to bottom (IMEI 1 is usually above IMEI 2)
  const barcodes = () => [...seen.current.entries()].sort((a, b) => a[1] - b[1]).map(([v]) => v);

  const read = async (uri, codes) => {
    setBusy('Reading the label...');
    const out = await TextRecognition.recognize(uri);
    const raw = (out && out.text) || '';
    setRes({ f: mergeLabel(codes, raw, cat.current || {}), raw });
  };

  const capture = async () => {
    if (!cam.current || busy) return;
    setBusy('Taking the photo...');
    try {
      // the camera must stay active while the photo is taken, so it is never switched off here
      const photo = await cam.current.takePhoto({ flash: 'off', enableShutterSound: false });
      const uri = photo.path.startsWith('file://') ? photo.path : `file://${photo.path}`;
      await read(uri, barcodes()); // the photo is only in the app's temporary cache, never in the gallery
    } catch (e) {
      setRes({ f: {}, raw: '', err: `The label could not be read (${String((e && e.message) || e)}).` });
    } finally { setBusy(''); }
  };

  const choosePhoto = async () => {
    if (busy) return;
    let file;
    try {
      [file] = await pick({ type: IMAGE_TYPES, mode: 'import' });
    } catch (e) {
      if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) return;
      setRes({ f: {}, raw: '', err: `The gallery could not be opened (${String((e && e.message) || e)}).` });
      return;
    }
    if (!file) return;
    const okType = IMAGE_TYPES.includes(String(file.type || '').toLowerCase()) || /\.(jpe?g|png)$/i.test(file.name || '');
    if (!okType) { setRes({ f: {}, raw: '', err: 'Please choose a JPG, JPEG or PNG photo.' }); return; }
    try { await read(file.uri, []); }
    catch (e) { setRes({ f: {}, raw: '', err: `This photo could not be read (${String((e && e.message) || e)}).` }); }
    finally { setBusy(''); }
  };

  const retake = () => { seen.current = new Map(); setRes(null); };
  const focusAt = e => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    cam.current?.focus({ x, y }).catch(() => {});
  };
  const camOk = granted && !!device;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 12 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, maxHeight: '96%' }}>
          <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 6 }}>
              <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: C.ink }}>{res ? 'Scanned product details' : limited ? `Scan ${names}` : 'Label scan'}</Text>
              <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close scanner" style={{ paddingLeft: 12 }}>
                <Text style={{ fontSize: 22, lineHeight: 24, color: C.mute }}>{'✕'}</Text>
              </TouchableOpacity>
            </View>
            {res ? (
              <ScanReview res={res} setRes={setRes} main={main} limited={limited} anyOne={anyOne} noEdit={noEdit} names={names}
                onRetake={retake} onUse={onResult} />
            ) : (
              <View>
                {camOk ? (
                  <>
                    <Text style={[s.mute, { marginBottom: 8 }]}>{limited ? `Fit the label with the ${names} inside the red frame` : 'Fit the box label (with the barcodes) inside the red frame'}, hold still, then tap Take photo.</Text>
                    <View style={{ backgroundColor: '#000', borderRadius: 8, overflow: 'hidden', width: '100%', aspectRatio: 3 / 4, maxHeight: 420, marginBottom: 10 }}>
                      <Pressable style={{ flex: 1 }} onPress={focusAt}>
                        <Camera ref={cam} style={{ flex: 1 }} device={device} isActive={visible && !res} photo codeScanner={codeScanner}
                          torch={torch && device.hasTorch ? 'on' : 'off'} />
                      </Pressable>
                      <View pointerEvents="none" style={{ position: 'absolute', left: '6%', top: '10%', width: '88%', height: '80%', borderWidth: 3, borderColor: RED, borderRadius: 6 }} />
                      {!!device.hasTorch && (
                        <TouchableOpacity onPress={() => setTorch(t => !t)} accessibilityLabel="Torch"
                          style={{ position: 'absolute', right: 8, top: 8, backgroundColor: torch ? C.btn : 'rgba(0,0,0,0.55)', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 }}>
                          <Text style={{ color: '#fff', fontWeight: '700' }}>{torch ? 'Torch on' : 'Torch'}</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </>
                ) : (
                  <View style={{ marginBottom: 12 }}>
                    <Text style={[s.mute, { marginBottom: 8 }]}>
                      {granted ? 'No camera found on this phone.' : 'Camera access is needed to take a photo of the label.'} You can also choose a photo of the box label (JPG or PNG).
                    </Text>
                    {!granted && <Btn title="Allow camera" kind="ghost" onPress={() => Camera.requestCameraPermission().then(r => setGranted(r === 'granted'))} />}
                  </View>
                )}
                {!!busy && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                    <ActivityIndicator color={C.btn} /><Text style={[s.mute, { marginLeft: 8, flex: 1 }]}>{busy}</Text>
                  </View>
                )}
                {camOk ? (
                  <View style={s.row}>
                    <Btn title="Choose from gallery" kind="ghost" onPress={choosePhoto} disabled={!!busy} style={{ flex: 1, marginRight: 8 }} />
                    <Btn title="Take photo" onPress={capture} disabled={!!busy} style={{ flex: 1 }} />
                  </View>
                ) : (
                  <Btn title="Choose from gallery" onPress={choosePhoto} disabled={!!busy} />
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
