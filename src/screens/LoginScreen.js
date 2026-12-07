import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { G } from '../InvoiceUI';
import { Btn, Field, s as ui, C } from '../ui';
import { lastEmail, lastPhone, sendOtp, signIn, syncNow, verifyOtp } from '../sync';

// Login: mobile number -> OTP (SMS) -> signed in. "Sign in with e-mail" stays as a backup.
// After signing in, the shop's data comes down from the cloud before the app opens (onDone).
const WAIT = 30; // seconds before "Resend OTP"

export default function LoginScreen({ onDone }) {
  const [mode, setMode] = useState('phone'); // phone | otp | email
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState('');     // what is happening now (shown with a spinner)
  const [err, setErr] = useState('');
  const [left, setLeft] = useState(0);      // seconds until Resend
  const tick = useRef(null);

  useEffect(() => {
    lastPhone().then(p => p && setMobile(p)).catch(() => {});
    lastEmail().then(e => e && setEmail(e)).catch(() => {});
    return () => clearInterval(tick.current);
  }, []);

  const startTimer = () => {
    setLeft(WAIT);
    clearInterval(tick.current);
    tick.current = setInterval(() => setLeft(s => { if (s <= 1) { clearInterval(tick.current); return 0; } return s - 1; }), 1000);
  };
  const run = async (what, fn) => {
    setErr(''); setBusy(what);
    try { await fn(); } catch (e) { setErr(String((e && e.message) || e)); } finally { setBusy(''); }
  };
  const finish = async () => { setBusy('Getting your shop data...'); await syncNow(); onDone(); };

  const digits = mobile.replace(/\D/g, '');
  const send = () => run('Sending OTP...', async () => {
    if (digits.length !== 10) throw new Error('Enter the 10-digit mobile number.');
    await sendOtp(digits);
    setOtp(''); setMode('otp'); startTimer();
  });
  const verify = () => run('Checking OTP...', async () => {
    if (!/^\d{6}$/.test(otp.trim())) throw new Error('Enter the 6-digit OTP from the SMS.');
    await verifyOtp(digits, otp);
    await finish();
  });
  const emailIn = () => run('Signing in...', async () => {
    if (!email.trim() || !pw) throw new Error('Enter the e-mail and password.');
    await signIn(email, pw);
    await finish();
  });

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={st.page} keyboardShouldPersistTaps="handled">
        <View style={st.card}>
          <View style={st.head}>
            <Text style={st.brand}>ShopBill</Text>
            <Text style={st.sub}>Billing, stock and GST invoices</Text>
          </View>
          <View style={{ padding: 18 }}>
            {mode === 'phone' && (
              <View>
                <Text style={st.title}>Login with mobile number</Text>
                <Text style={st.label}>Mobile number</Text>
                <View style={st.phoneRow}>
                  <View style={st.cc}><Text style={st.ccT}>+91</Text></View>
                  <TextInput value={mobile} onChangeText={t => setMobile(t.replace(/\D/g, '').slice(0, 10))} keyboardType="phone-pad"
                    maxLength={10} placeholder="10-digit mobile" placeholderTextColor="#9AA5A0" autoFocus
                    style={[ui.input, { flex: 1, fontSize: 18, letterSpacing: 1 }]} onSubmitEditing={send} />
                </View>
                <Btn title="Send OTP" onPress={send} disabled={!!busy} style={{ marginTop: 14 }} />
              </View>
            )}

            {mode === 'otp' && (
              <View>
                <Text style={st.title}>Enter the OTP</Text>
                <Text style={st.note}>Sent by SMS to +91 {digits}</Text>
                <Field label="6-digit OTP" value={otp} onChangeText={t => setOtp(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad"
                  maxLength={6} autoFocus placeholder="______" style={{ marginTop: 10 }} onSubmitEditing={verify}
                  textContentType="oneTimeCode" autoComplete="sms-otp" />
                <Btn title="Verify and login" onPress={verify} disabled={!!busy} />
                <View style={st.links}>
                  <TouchableOpacity onPress={() => { setMode('phone'); setErr(''); }}><Text style={st.link}>Change number</Text></TouchableOpacity>
                  {left > 0
                    ? <Text style={st.wait}>Resend OTP in {left} s</Text>
                    : <TouchableOpacity onPress={send} disabled={!!busy}><Text style={st.link}>Resend OTP</Text></TouchableOpacity>}
                </View>
              </View>
            )}

            {mode === 'email' && (
              <View>
                <Text style={st.title}>Sign in with e-mail</Text>
                <Field label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
                <Field label="Password" value={pw} onChangeText={setPw} secureTextEntry onSubmitEditing={emailIn} />
                <Btn title="Sign in" onPress={emailIn} disabled={!!busy} />
              </View>
            )}

            {!!busy && (
              <View style={st.busy}><ActivityIndicator color={C.btn} /><Text style={st.busyT}>{busy}</Text></View>
            )}
            {!!err && <Text style={st.err}>{err}</Text>}

            <TouchableOpacity onPress={() => { setMode(mode === 'email' ? 'phone' : 'email'); setErr(''); }} style={{ marginTop: 18, alignSelf: 'center' }}>
              <Text style={st.link}>{mode === 'email' ? 'Login with mobile number instead' : 'Sign in with e-mail instead'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 420, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: G.line, overflow: 'hidden' },
  head: { backgroundColor: G.head, paddingVertical: 22, alignItems: 'center' },
  brand: { fontSize: 26, fontWeight: '800', color: G.dark },
  sub: { fontSize: 13, color: G.mute, marginTop: 2 },
  title: { fontSize: 18, fontWeight: '800', color: G.ink, marginBottom: 10 },
  label: { fontSize: 12, color: C.mute, marginBottom: 4 },
  phoneRow: { flexDirection: 'row', alignItems: 'stretch' },
  cc: { borderWidth: 1, borderColor: C.line, borderRadius: 6, paddingHorizontal: 10, justifyContent: 'center', marginRight: 8, backgroundColor: G.soft },
  ccT: { fontSize: 16, fontWeight: '700', color: G.ink },
  note: { color: G.mute },
  links: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 },
  link: { color: C.btn, fontWeight: '700', fontSize: 15 },
  wait: { color: G.mute },
  busy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  busyT: { color: G.mute, marginLeft: 8 },
  err: { color: C.warn, marginTop: 12, textAlign: 'center' },
});
