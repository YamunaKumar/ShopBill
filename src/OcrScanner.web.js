import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { TrashIcon } from './ImportGroup';
import { mergeLabel } from './labelMerge';
import { paddleReady, readLabelImage, takePhoto, toCanvas } from './webLabel';
import { db } from './db';
import { Btn, cleanAmount, s, C } from './ui';

// Browser version of the box-label scan (same props as the phone's src/OcrScanner.js). Yamuna's flow, 2026-12-12:
// 1) Picture: "Take photo" (camera, red frame) or "Choose from gallery" (JPG / JPEG / PNG; on a phone also its camera).
//    No preview / crop / rotate. The picture is only kept in memory while it is read, never saved.
// 2) Barcode (ZXing) and printed text (PaddleOCR.js) are read at the same time (src/webLabel.js).
// 3) Merged and checked (src/labelMerge.js): IMEI = 15 digits + Luhn, barcode first; S.No barcode first; brand and
//    model matched to the brand list / Products / stock; price as a number; barcode and text disagree -> "Check".
// 4) Review: IMEI 1, IMEI 2, Brand, Model, Colour, RAM, Memory, Price, S.No in one list, each with ✎ edit and a red
//    trash (Yes/No). A flagged IMEI must be ticked ✓ or changed before "Use this". "Use this" fills the form; the
//    form's own Save stores it.
// only: e.g. ['imei2'] = the Scan button next to one field; just that value is shown and returned.
// anyOne: with several `only` fields (search: IMEI 1, IMEI 2, serial) one found value is enough.
// noEdit: no ✎ on the values read (billing and stock search, 2026-12-11).
const hasCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
// all values in one list, in this order (Yamuna, 2026-12-12: no "More"); S.No last
const ALL = [['imei', 'IMEI 1'], ['imei2', 'IMEI 2'], ['brand', 'Brand'], ['model', 'Model'], ['color', 'Colour'], ['ram', 'RAM'],
  ['storage', 'Memory'], ['mrp', 'Price'], ['serial', 'S.No']];
const FRAME = { x: 0.06, y: 0.1, w: 0.88, h: 0.8 }; // the red frame, as a part of the camera picture
const RED = '#E53935';
const IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];

// the lists the values are matched against (brands, Products, stock names, serials in stock)
async function loadCatalogue() {
  const d = await db();
  const [brands, products, names, serials] = await Promise.all([
    d.getAllAsync('SELECT brand FROM brands').catch(() => []),
    d.getAllAsync('SELECT model, brand, ean FROM products').catch(() => []),
    d.getAllAsync('SELECT DISTINCT name, brand FROM inventory').catch(() => []),
    d.getAllAsync("SELECT serial FROM inventory WHERE status='in_stock' AND qty > 0 AND COALESCE(serial, '') <> ''").catch(() => []),
  ]);
  return { brands: brands.map(x => x.brand).filter(Boolean), products, names, serials: new Set(serials.map(x => String(x.serial).toUpperCase())) };
}

export default function OcrScanner({ visible, onResult, onClose, only, anyOne, noEdit }) {
  const limited = !!(only && only.length);
  const main = limited ? ALL.filter(([k]) => only.includes(k)) : ALL;
  const names = main.map(([, l]) => l).join(', ');
  const camOk = hasCamera();
  const [vid, setVid] = useState(null);         // the video box appears a moment after the Modal opens
  const [ratio, setRatio] = useState(16 / 9);
  const [camErr, setCamErr] = useState('');
  const [busy, setBusy] = useState('');
  const [res, setRes] = useState(null);         // after reading: { f: fields, raw, codes, err }
  const [torch, setTorch] = useState(false);
  const [torchMsg, setTorchMsg] = useState('');
  const [editKey, setEditKey] = useState(null);
  const trackRef = useRef(null);
  const torchFn = useRef(null);
  const cat = useRef(null);

  useEffect(() => {
    if (!visible) return;
    setRes(null); setBusy(''); setCamErr(''); setTorch(false); setTorchMsg('');
    loadCatalogue().then(c => { cat.current = c; }).catch(() => { cat.current = {}; });
    paddleReady().catch(() => {}); // get the text reader ready (first time: downloads it) while the label is lined up
  }, [visible]);

  // camera on while the scanner is open and no result is shown
  useEffect(() => {
    if (!visible || !camOk || !vid || res) return undefined;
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
      } catch (e) {
        if (live) setCamErr(/denied|notallowed|permission/i.test(String(e && (e.name + e.message)))
          ? 'Camera permission was refused. Allow the camera for ShopBill in the browser settings, or choose a photo from the gallery.' : 'No camera could be started. Choose a photo from the gallery.');
      }
    })();
    return () => { live = false; trackRef.current = null; if (stream) stream.getTracks().forEach(t => t.stop()); };
  }, [visible, camOk, vid, res]); // eslint-disable-line react-hooks/exhaustive-deps

  const flipTorch = async () => {
    if (!torchFn.current) { setTorchMsg('This camera has no torch (most PC webcams). Use a desk lamp, or the phone.'); return; }
    try { await torchFn.current(!torch); setTorch(!torch); setTorchMsg(''); } catch (e) { setTorchMsg('The torch could not be switched on.'); }
  };

  // read one picture (camera photo or gallery image); the picture is dropped right after
  const readPicture = async (pic, crop) => {
    setBusy('Reading barcodes and text (first time: downloads the reader, needs internet)...');
    let canvas = toCanvas(pic, crop);
    if (pic && typeof pic.close === 'function') pic.close(); // free the photo
    try {
      const { codes, text } = await readLabelImage(canvas);
      const f = mergeLabel(codes, text, cat.current || {});
      setRes({ f, raw: text, codes }); setEditKey(null);
    } finally {
      if (canvas) { canvas.width = 0; canvas.height = 0; } // drop the picture from memory
      canvas = null;
    }
  };
  const capture = async () => {
    if (!vid || !vid.videoWidth || busy) return;
    setBusy('Taking the photo...');
    try { await readPicture(await takePhoto(vid, trackRef.current), FRAME); } // only the part inside the red frame
    catch (e) { setRes({ f: {}, raw: '', codes: [], err: `The label could not be read (${String((e && e.message) || e)}).` }); }
    finally { setBusy(''); }
  };
  // a photo from the gallery (or, on a phone, taken with its camera app): JPG / JPEG / PNG only
  const choosePhoto = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/jpeg,image/png,.jpg,.jpeg,.png';
    inp.onchange = async () => {
      const file = inp.files && inp.files[0];
      inp.value = '';
      if (!file) return;
      const okType = IMAGE_TYPES.includes(String(file.type).toLowerCase()) || /\.(jpe?g|png)$/i.test(file.name || '');
      if (!okType) { setRes({ f: {}, raw: '', codes: [], err: 'Please choose a JPG, JPEG or PNG photo.' }); return; }
      setBusy('Opening the photo...');
      try { await readPicture(await window.createImageBitmap(file), { x: 0, y: 0, w: 1, h: 1 }); }
      catch (e) { setRes({ f: {}, raw: '', codes: [], err: `This photo could not be read (${String((e && e.message) || e)}).` }); }
      finally { setBusy(''); }
    };
    inp.click();
  };

  // ---- review ----
  const f = (res && res.f) || {};
  const setField = (k, patch) => setRes(x => ({ ...x, f: { ...x.f, [k]: { ...(x.f[k] || {}), ...patch } } }));
  const setVal = k => v => setField(k, { value: k === 'mrp' ? cleanAmount(v) : v, check: '', src: 'edited' }); // typed by hand = checked
  const remove = (k, label) => Alert.alert(`Remove ${label}?`, `"${(f[k] && f[k].value) || ''}" will not be filled in.`, [
    { text: 'No', style: 'cancel' }, { text: 'Yes', style: 'destructive', onPress: () => { setField(k, { value: '', check: '', src: '', note: '' }); setEditKey(null); } }]);
  const shownKeys = main.map(([k]) => k);
  const vals = Object.fromEntries(shownKeys.map(k => [k, String((f[k] && f[k].value) || '').trim()]));
  const haveAny = shownKeys.some(k => vals[k]);
  const haveNeeded = limited && !anyOne ? shownKeys.every(k => vals[k]) : haveAny;
  // never use an uncertain IMEI: a flagged IMEI 1 / IMEI 2 must be ticked or changed first
  const imeiUnsure = ['imei', 'imei2'].some(k => shownKeys.includes(k) && f[k] && f[k].value && f[k].check);

  const row = ([k, label]) => {
    const x = f[k] || {}, v = x.value || '';
    const shown = k === 'mrp' && v && editKey !== k ? `₹ ${Math.trunc(Number(v)).toLocaleString('en-IN')}` : v; // whole rupees
    return (
      <View key={k} style={st.row}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 38 }}>
          <Text style={st.label}>{label}</Text>
          {editKey === k ? (
            <TextInput value={v} autoFocus onChangeText={setVal(k)} onSubmitEditing={() => setEditKey(null)} onBlur={() => setEditKey(null)}
              keyboardType={k === 'imei' || k === 'imei2' || k === 'mrp' ? 'numeric' : 'default'} style={[s.input, { flex: 1, paddingVertical: 4, marginVertical: 3 }]} />
          ) : (
            <Text style={[st.value, !v && st.empty]} selectable>{v ? shown : 'Not found'}</Text>
          )}
          {!noEdit && (
            <TouchableOpacity onPress={() => setEditKey(editKey === k ? null : k)} hitSlop={8} accessibilityLabel={`Edit ${label}`} style={{ paddingHorizontal: 8 }}>
              <Text style={{ fontSize: 20, color: '#0E5A3C' }}>{'✎'}</Text>
            </TouchableOpacity>
          )}
          {!!v && (
            <TouchableOpacity hitSlop={8} accessibilityLabel={`Delete ${label}`} style={{ paddingHorizontal: 6 }} onPress={() => remove(k, label)}>
              <TrashIcon color={C.warn} size={20} />
            </TouchableOpacity>
          )}
        </View>
        {/* no source text under the values (Yamuna, 2026-12-12); only a warning when barcode and text disagree,
            or the serial is already in stock */}
        {!!v && (!!x.check || x.note === 'Already in stock') && (
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginLeft: 100, marginBottom: 4 }}>
            {!!x.check && (
              <>
                <Text style={st.warnT}>⚠ Check: {x.check}</Text>
                <TouchableOpacity onPress={() => setField(k, { check: '' })} accessibilityLabel={`${label} is right`} style={st.okBtn}>
                  <Text style={st.okBtnT}>✓ It is right</Text>
                </TouchableOpacity>
              </>
            )}
            {x.note === 'Already in stock' && <Text style={st.warnT}>Already in stock</Text>}
          </View>
        )}
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: 560, maxHeight: '96%', overflow: 'auto' }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 6 }}>
            <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: C.ink }}>{res ? 'Scanned product details' : limited ? `Scan ${names}` : 'Label scan'}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close scanner" style={{ paddingLeft: 12 }}>
              <Text style={{ fontSize: 22, lineHeight: 24, color: C.mute }}>{'✕'}</Text>
            </TouchableOpacity>
          </View>
          {res ? (
            // ---- what was read: check, change (✎) or remove (trash) each value ----
            <View>
              {res.err ? <Text style={{ color: C.warn, marginBottom: 10 }}>{res.err}</Text> : (
                <>
                  <View style={st.box}>
                    {main.map(row)}
                  </View>
                  {!haveAny && (
                    <Text style={{ color: C.warn, marginBottom: 10 }}>
                      {limited ? `No ${names} was found.` : 'Nothing was found.'} Take it again closer (the label filling the red frame), flat, in good light and not blurred, or choose a sharper photo.
                    </Text>
                  )}
                  {imeiUnsure && <Text style={{ color: C.warn, marginBottom: 8 }}>The barcode and the printed IMEI are not the same. Tick ✓ if it is right, or change it with ✎.</Text>}
                </>
              )}
              <View style={s.row}>
                <Btn title="Take again" kind="ghost" onPress={() => setRes(null)} style={{ flex: 1, marginRight: 8 }} />
                <Btn title="Use this" disabled={!haveNeeded || imeiUnsure || !!res.err}
                  onPress={() => onResult(Object.fromEntries(shownKeys.map(k => [k, vals[k]])), res.raw)} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            // ---- choose the picture: camera with the red frame, or the gallery ----
            <View>
              {camOk && !camErr ? (
                <>
                  <Text style={[s.mute, { marginBottom: 8 }]}>{limited ? `Fit the label with the ${names} inside the red frame` : 'Fit the box label (with the barcodes) inside the red frame'}, hold still, then tap Take photo.</Text>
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
                </>
              ) : (
                <Text style={[s.mute, { marginBottom: 12 }]}>{camErr || 'No camera was found on this computer.'} Choose a photo of the box label (JPG or PNG).</Text>
              )}
              {!!torchMsg && <Text style={{ color: C.warn, marginBottom: 8 }}>{torchMsg}</Text>}
              {!!busy && (
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                  <ActivityIndicator color={C.btn} /><Text style={[s.mute, { marginLeft: 8, flex: 1 }]}>{busy}</Text>
                </View>
              )}
              {camOk && !camErr ? (
                <View style={s.row}>
                  <Btn title="Choose from gallery" kind="ghost" onPress={choosePhoto} disabled={!!busy} style={{ flex: 1, marginRight: 8 }} />
                  <Btn title="Take photo" onPress={capture} disabled={!!busy} style={{ flex: 1 }} />
                </View>
              ) : (
                <Btn title="Choose from gallery" onPress={choosePhoto} disabled={!!busy} />
              )}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const st = {
  box: { backgroundColor: '#E6F4EA', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 10 },
  row: { borderBottomWidth: 1, borderColor: '#CFE8D6' },
  label: { color: '#1B7A3E', fontSize: 15, fontWeight: '700', width: 100 },
  value: { color: '#14213D', fontSize: 15, flex: 1, fontWeight: '600' },
  empty: { color: C.mute, fontWeight: '400', fontStyle: 'italic' },
  warnT: { color: C.warn, fontSize: 12, fontWeight: '700', marginRight: 8 },
  okBtn: { borderWidth: 1, borderColor: C.btn, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  okBtnT: { color: C.btn, fontWeight: '700', fontSize: 12 },
};
