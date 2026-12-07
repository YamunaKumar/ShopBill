import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { activeShop, db } from '../db';
import { gstinValid } from '../invoiceParse';
import { G } from '../InvoiceUI';
import { Btn, Field, s as ui, C } from '../ui';
import { gstLookup, kickSync, lastPhone, signOut } from '../sync';

// First login of a new account: the shop's GSTIN -> details from the GST lookup (name, address, state, status)
// -> checked / edited -> saved as the billing shop. If the lookup is not available, the details are typed in.
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

export default function GstSetupScreen({ onDone, onSignedOut }) {
  const [gstin, setGstin] = useState('');
  const [info, setInfo] = useState(null);    // the lookup result
  const [form, setForm] = useState(null);    // { name, address, phone } once fetched or typed
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const set = k => v => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => { activeShop().then(sh => sh && sh.gstin && setGstin(sh.gstin)).catch(() => {}); }, []);

  const g = gstin.toUpperCase().trim();
  const check = () => {
    if (!GSTIN.test(g)) throw new Error('A GSTIN is 15 characters, like 33ABCDE1234F1Z7.');
    if (!gstinValid(g)) throw new Error(`${g} is not a valid GSTIN: one character is wrong (the last one is a check digit).`);
  };
  const run = async (what, fn) => {
    setErr(''); setBusy(what);
    try { await fn(); } catch (e) { setErr(String((e && e.message) || e)); } finally { setBusy(''); }
  };

  const fetchDetails = () => run('Getting GST details...', async () => {
    check();
    const phone = await lastPhone();
    try {
      const r = await gstLookup(g);
      setInfo(r);
      setForm({ name: r.tradeName || r.legalName, address: r.address, phone });
    } catch (e) {
      setInfo(null);
      setForm(f => f || { name: '', address: '', phone });
      throw new Error(`${(e && e.message) || e}\nYou can type the shop details below.`);
    }
  });
  const byHand = () => run('', async () => { check(); setInfo(null); setForm({ name: '', address: '', phone: await lastPhone() }); });

  const save = () => run('Saving...', async () => {
    check();
    if (!form.name.trim()) throw new Error('Enter the shop name.');
    const d = await db();
    const sh = await activeShop();
    const same = await d.getFirstAsync('SELECT name FROM shops WHERE gstin=? AND id<>?', [g, sh ? sh.id : 0]);
    if (same) throw new Error(`This GSTIN is already used by the shop "${same.name}".`);
    if (sh) {
      await d.runAsync('UPDATE shops SET name=?,address=?,phone=?,gstin=?,state_code=? WHERE id=?',
        [form.name.trim(), form.address.trim(), form.phone.trim(), g, g.slice(0, 2), sh.id]);
    } else {
      await d.runAsync("INSERT INTO shops(name,address,phone,gstin,state_code,prefix,terms,active) VALUES(?,?,?,?,?,'INV','',1)",
        [form.name.trim(), form.address.trim(), form.phone.trim(), g, g.slice(0, 2)]);
    }
    kickSync(0);
    onDone();
  });

  const active = info && /active/i.test(info.status || '');
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={st.page} keyboardShouldPersistTaps="handled">
        <View style={st.card}>
          <View style={st.head}>
            <Text style={st.title}>Set up your shop</Text>
            <Text style={st.sub}>Enter the shop's GST number. The name and address are filled in from GST.</Text>
          </View>
          <View style={{ padding: 18 }}>
            <Text style={ui.label}>GST number (GSTIN)</Text>
            <TextInput value={gstin} onChangeText={t => { setGstin(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15)); setInfo(null); setForm(null); setErr(''); }}
              autoCapitalize="characters" maxLength={15} placeholder="33ABCDE1234F1Z7" placeholderTextColor="#9AA5A0" autoFocus
              style={[ui.input, st.gstin]} onSubmitEditing={fetchDetails} />
            {!form && <Btn title="Fetch details" onPress={fetchDetails} disabled={!!busy} style={{ marginTop: 12 }} />}

            {!!info && (
              <View style={st.found}>
                <View style={st.foundTop}>
                  <Text style={st.foundName}>{info.legalName || info.tradeName}</Text>
                  {!!info.status && (
                    <Text style={[st.status, active ? st.ok : st.bad]}>{info.status}</Text>
                  )}
                </View>
                {!!info.tradeName && info.tradeName !== info.legalName && <Text style={st.foundLine}>Trade name: {info.tradeName}</Text>}
                {!!info.type && <Text style={st.foundLine}>Type: {info.type}</Text>}
                {!!info.registeredOn && <Text style={st.foundLine}>Registered on: {info.registeredOn}</Text>}
                <Text style={st.foundLine}>State code: {info.stateCode}</Text>
                {!active && !!info.status && <Text style={st.warn}>This GSTIN is not active. Check it before billing with it.</Text>}
              </View>
            )}

            {!!form && (
              <View style={{ marginTop: 14 }}>
                <Text style={st.sec}>Check your shop details</Text>
                <Field label="Shop name (printed on the invoice)" value={form.name} onChangeText={set('name')} />
                <Field label="Address" value={form.address} onChangeText={set('address')} multiline />
                <Field label="Phone" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
                <Text style={[ui.mute, { marginBottom: 10 }]}>State code {g.slice(0, 2)} is taken from the GSTIN.</Text>
                <Btn title="Save and start" onPress={save} disabled={!!busy} />
              </View>
            )}

            {!!busy && <View style={st.busy}><ActivityIndicator color={C.btn} /><Text style={st.busyT}>{busy}</Text></View>}
            {!!err && <Text style={st.err}>{err}</Text>}

            <View style={st.links}>
              {!form ? (
                <TouchableOpacity onPress={byHand}><Text style={st.link}>Type the details myself</Text></TouchableOpacity>
              ) : <View />}
              <TouchableOpacity onPress={() => signOut().then(onSignedOut)}><Text style={st.link}>Log out</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 520, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: G.line, overflow: 'hidden' },
  head: { backgroundColor: G.head, padding: 18 },
  title: { fontSize: 20, fontWeight: '800', color: G.ink },
  sub: { color: G.mute, marginTop: 4 },
  gstin: { fontSize: 18, letterSpacing: 1.5, fontWeight: '700' },
  found: { marginTop: 14, backgroundColor: G.soft, borderRadius: 8, padding: 12 },
  foundTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  foundName: { fontSize: 16, fontWeight: '800', color: G.ink, flex: 1, marginRight: 8 },
  foundLine: { color: G.ink, marginTop: 3 },
  status: { fontWeight: '800', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' },
  ok: { color: G.green, backgroundColor: G.greenBg },
  bad: { color: C.warn, backgroundColor: '#FDECEA' },
  warn: { color: C.warn, marginTop: 6 },
  sec: { fontSize: 16, fontWeight: '800', color: G.ink, marginBottom: 8 },
  busy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  busyT: { color: G.mute, marginLeft: 8 },
  err: { color: C.warn, marginTop: 12 },
  links: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
  link: { color: C.btn, fontWeight: '700', fontSize: 15 },
});
