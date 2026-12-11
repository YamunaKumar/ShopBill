import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { TrashIcon } from './ImportGroup';
import { parseBoxText } from './ocrParse';
import { ocrWorker, prepare, readLabel, takePhoto } from './webOcr';
import { Btn, cleanAmount, s, C } from './ui';

// Browser version of the box-label scan (same props as the phone's src/OcrScanner.js).
// 1) Camera with a red frame: the user fits the box label in the frame and taps "Take photo".
// 2) Only the part inside the red frame is read (tesseract.js), once, from a sharp still photo.
// 3) The values found (IMEI 1, IMEI 2, model, RAM, storage, colour, MRP) are shown with the photo:
//    "Use this" fills the form, "Take again" goes back to the camera. No camera: a message, the details are typed.
// only: e.g. ['imei2'] = the Scan button next to one field; just that value is looked for, shown and returned.
// anyOne: with several `only` fields (search: IMEI 1, IMEI 2, serial) one found value is enough.
// noEdit: no ✎ on the values read (billing and stock search: the number is used as read, 2026-12-11).
const hasCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const FIELDS = [['imei', 'IMEI 1'], ['imei2', 'IMEI 2'], ['serial', 'Serial No'], ['brand', 'Brand'], ['model', 'Model'], ['ram', 'RAM'], ['storage', 'Storage'], ['color', 'Colour'], ['mrp', 'Selling price (MRP)']];
const FRAME = { x: 0.06, y: 0.1, w: 0.88, h: 0.8 }; // the red frame, as a part of the camera picture
const RED = '#E53935';

export default function OcrScanner({ visible, onResult, onClose, only, anyOne, noEdit }) {
  const fields = only && only.length ? FIELDS.filter(([k]) => only.includes(k)) : FIELDS;
  const names = fields.map(([, l]) => l).join(', ');
  const camOk = hasCamera();
  // the video box appears a moment after the Modal opens (react-native-web): keep it in state
  const [vid, setVid] = useState(null);
  const [ratio, setRatio] = useState(16 / 9);   // the camera picture's width / height (the box keeps it, so the frame matches)
  const [camErr, setCamErr] = useState('');
  const [busy, setBusy] = useState('');
  const [shot, setShot] = useState(null);       // after "Take photo": { url, p, raw }
  const [torch, setTorch] = useState(false);
  const [torchMsg, setTorchMsg] = useState('');
  const [rawOpen, setRawOpen] = useState(false);
  const [editKey, setEditKey] = useState(null); // the scanned value being edited with ✎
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

  // read a picture: only the part in `crop`, tried several ways (see readLabel), then show the photo and the values
  const readPicture = async (photo, crop) => {
    const url = prepare(photo, crop, 800, 'color').toDataURL('image/jpeg', 0.7);
    setBusy('Reading the label (first time: needs internet)...');
    const keep = fields.map(([k]) => k);
    const pick = x => Object.fromEntries(keep.map(k => [k, x[k] || '']));
    const { p, raw } = only && only.length
      ? await readLabel(photo, crop, parseBoxText, x => (anyOne ? keep.some(k => x[k]) : keep.every(k => x[k])))
      : await readLabel(photo, crop, parseBoxText);
    setShot({ url, raw, p: pick(p) }); setEditKey(null);
  };
  const capture = async () => {
    if (!vid || !vid.videoWidth || busy) return;
    setBusy('Taking the photo...');
    try { await readPicture(await takePhoto(vid, trackRef.current), FRAME); } // only the part inside the red frame
    catch (e) { setShot({ url: null, raw: '', p: {}, err: String((e && e.message) || e) }); }
    finally { setBusy(''); }
  };
  // a photo from the gallery / files, or (phone) taken with the phone's own camera app: sharper than a webcam
  const choosePhoto = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      setBusy('Opening the photo...');
      try { await readPicture(await window.createImageBitmap(file), { x: 0, y: 0, w: 1, h: 1 }); }
      catch (e) { setShot({ url: null, raw: '', p: {}, err: `This photo could not be opened (${String((e && e.message) || e)}).` }); }
      finally { setBusy(''); }
    };
    inp.click();
  };

  // values kept while ✎ edits them (an emptied one is kept until editing ends); removed ones are gone
  const found = shot ? fields.filter(([k]) => shot.p[k] || editKey === k) : [];
  const setVal = k => v => setShot(x => ({ ...x, p: { ...x.p, [k]: k === 'mrp' ? cleanAmount(v) : v } })); // price: no commas
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: 560, maxHeight: '96%', overflow: 'auto' }}>
          {/* title with a ✕ at the top right that closes the scanner */}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 6 }}>
            <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: C.ink }}>{only && only.length ? `Scan ${names}` : 'Label scan'}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close scanner" style={{ paddingLeft: 12 }}>
              <Text style={{ fontSize: 22, lineHeight: 24, color: C.mute }}>{'✕'}</Text>
            </TouchableOpacity>
          </View>
          {!camOk && !shot ? (
            <View>
              <Text style={[s.mute, { marginBottom: 12 }]}>No camera was found on this computer. Choose a photo of the box label, or type the details.</Text>
              {!!busy && <Text style={[s.mute, { marginBottom: 8 }]}>{busy}</Text>}
              <Btn title="Choose photo" onPress={choosePhoto} disabled={!!busy} style={{ marginBottom: 8 }} />
              <Btn title="Close" kind="ghost" onPress={onClose} />
            </View>
          ) : shot ? (
            // ---- the photo and what was read from it ----
            <View>
              {!!shot.url && React.createElement('img', { src: shot.url, alt: 'Label photo',
                style: { width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 8, border: `2px solid ${RED}`, marginBottom: 10 } })}
              {found.length ? (
                <View style={{ backgroundColor: '#E6F4EA', borderRadius: 8, padding: 10, marginBottom: 10 }}>
                  {found.map(([k, label]) => (
                    // each value: ✎ edits it in place, the red trash removes it (after Yes) so it is not filled in
                    <View key={k} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 38, borderBottomWidth: 1, borderColor: '#CFE8D6' }}>
                      <Text style={{ color: '#1B7A3E', fontSize: 15, fontWeight: '700', width: 132 }}>{label}</Text>
                      {editKey === k ? (
                        <TextInput value={shot.p[k]} autoFocus onChangeText={setVal(k)} onSubmitEditing={() => setEditKey(null)} onBlur={() => setEditKey(null)}
                          style={[s.input, { flex: 1, paddingVertical: 4, marginVertical: 3 }]} />
                      ) : (
                        <Text style={{ color: '#1B7A3E', fontSize: 15, flex: 1 }}>{shot.p[k]}</Text>
                      )}
                      {!noEdit && (
                        <TouchableOpacity onPress={() => setEditKey(editKey === k ? null : k)} hitSlop={8} accessibilityLabel={`Edit ${label}`} style={{ paddingHorizontal: 8 }}>
                          <Text style={{ fontSize: 20, color: '#0E5A3C' }}>{'✎'}</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity hitSlop={8} accessibilityLabel={`Delete ${label}`} style={{ paddingHorizontal: 6 }}
                        onPress={() => Alert.alert(`Remove ${label}?`, `"${shot.p[k]}" will not be filled in.`, [
                          { text: 'No', style: 'cancel' }, { text: 'Yes', style: 'destructive', onPress: () => { setVal(k)(''); setEditKey(null); } }])}>
                        <TrashIcon color={C.warn} size={20} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={{ color: C.warn, marginBottom: 10 }}>
                  {shot.err || (only && only.length ? `No ${names} was found.` : 'No IMEI, model, RAM, storage, colour or price was found.') + ' Take it again closer (the label filling the red frame), flat, in good light and not blurred, or tap Choose photo.'}
                </Text>
              )}
              {!!shot.raw && (
                <Text style={[s.mute, { fontSize: 12, marginBottom: 10 }]} numberOfLines={rawOpen ? undefined : 3} onPress={() => setRawOpen(x => !x)}>
                  Text read (tap to {rawOpen ? 'hide' : 'see all'}): {shot.raw}
                </Text>
              )}
              <View style={s.row}>
                <Btn title="Take again" kind="ghost" onPress={() => setShot(null)} style={{ flex: 1, marginRight: 8 }} />
                <Btn title="Use this" disabled={!found.length} onPress={() => onResult(Object.fromEntries(Object.entries(shot.p).map(([k, v]) => [k, String(v || '').trim()])), shot.raw)} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            // ---- camera with the red frame ----
            <View>
              <Text style={[s.mute, { marginBottom: 8 }]}>{only && only.length ? `Fit the label with the ${names} inside the red frame` : 'Fit the box label (with the IMEI numbers) inside the red frame'}, hold still, then tap Take photo.</Text>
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
              <Btn title="Choose photo (gallery / phone camera)" kind="ghost" onPress={choosePhoto} disabled={!!busy} style={{ marginTop: 8 }} />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}
