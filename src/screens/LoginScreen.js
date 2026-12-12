import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { G } from '../InvoiceUI';
import { Btn, Field, s as ui, C } from '../ui';
import { lastEmail, lastPhone, sendOtp, signIn, signUp, syncNow, verifyOtp } from '../sync';

// Login: mobile number -> OTP (SMS) -> signed in. "Sign in with e-mail" stays as a backup.
// After signing in, the shop's data comes down from the cloud before the app opens (onDone).
const WAIT = 30; // seconds before "Resend OTP"

export default function LoginScreen({ onDone }) {
  const [mode, setMode] = useState('phone'); // phone | otp | email | signup
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');      // Create account: the password again
  const [info, setInfo] = useState('');    // a note in green (e.g. "check your e-mail")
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
    setErr(''); setInfo(''); setBusy(what);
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
  // Create account (2026-12-11): staff register themselves with the e-mail the owner added under Cloud sync ->
  // Owners and staff; on the first sign-in the invite makes them staff of that shop. Without an invite the new
  // login becomes the owner of a new, empty shop account.
  const create = () => run('Creating your account...', async () => {
    const e = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(e)) throw new Error('Enter a valid e-mail.');
    if (pw.length < 6) throw new Error('The password needs at least 6 characters.');
    if (pw !== pw2) throw new Error('The two passwords are not the same.');
    const signedIn = await signUp(e, pw);
    if (!signedIn) { // Supabase "Confirm email" is on: they open the link in the e-mail first
      setMode('email'); setPw2('');
      setInfo(`Account created. Open the link in the e-mail sent to ${e}, then come back and tap Sign in.`);
      return;
    }
    await signIn(e, pw);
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
                <TouchableOpacity onPress={() => { setMode('signup'); setErr(''); setInfo(''); setPw2(''); }} style={{ marginTop: 14, alignSelf: 'center' }}>
                  <Text style={st.link}>New here? Create account</Text>
                </TouchableOpacity>
              </View>
            )}

            {mode === 'signup' && (
              <View>
                <Text style={st.title}>Create account</Text>
                <Text style={[st.note, { marginBottom: 10 }]}>Staff: use the e-mail your shop owner added for you. You then sign in to that shop.</Text>
                <Field label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
                <Field label="Password (at least 6 characters)" value={pw} onChangeText={setPw} secureTextEntry />
                <Field label="Password again" value={pw2} onChangeText={setPw2} secureTextEntry onSubmitEditing={create} />
                <Btn title="Create account" onPress={create} disabled={!!busy} />
                <TouchableOpacity onPress={() => { setMode('email'); setErr(''); setInfo(''); }} style={{ marginTop: 14, alignSelf: 'center' }}>
                  <Text style={st.link}>I already have an account: Sign in</Text>
                </TouchableOpacity>
              </View>
            )}

            {!!busy && (
              <View style={st.busy}><ActivityIndicator color={C.btn} /><Text style={st.busyT}>{busy}</Text></View>
            )}
            {!!err && <Text style={st.err}>{err}</Text>}
            {!!info && <Text style={st.info}>{info}</Text>}

            <TouchableOpacity onPress={() => { setMode(mode === 'email' || mode === 'signup' ? 'phone' : 'email'); setErr(''); setInfo(''); }} style={{ marginTop: 18, alignSelf: 'center' }}>
              <Text style={st.link}>{mode === 'email' || mode === 'signup' ? 'Login with mobile number instead' : 'Sign in with e-mail instead'}</Text>
            </TouchableOpacity>
          </View>
        </View>
        <GetAndroidApp />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// "Get the Android app" (Yamuna, 2026-12-12): only in the browser on an Android phone (not in the app itself,
// not on a PC or iPhone). The link always gives the newest APK that GitHub built (see .github/workflows/build-apk.yml).
export const APK_URL = 'https://github.com/YamunaKumar/ShopBill/releases/latest/download/ShopBill.apk';
const onAndroidBrowser = () => Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
function GetAndroidApp() {
  if (!onAndroidBrowser()) return null;
  return (
    <View style={st.apk}>
      <Text style={st.apkT}>Faster box-label scanning in the Android app</Text>
      <TouchableOpacity onPress={() => Linking.openURL(APK_URL)} style={st.apkBtn} accessibilityRole="button">
        <Text style={st.apkBtnT}>Get the Android app</Text>
      </TouchableOpacity>
      <Text style={st.apkNote}>After the download, tap the file and Install. The first time, allow installs from Chrome.</Text>
    </View>
  );
}

const st = StyleSheet.create({
  apk: { width: '100%', maxWidth: 420, marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: '#E6F4EA', alignItems: 'center' },
  apkT: { fontSize: 14, fontWeight: '700', color: '#14213D', textAlign: 'center' },
  apkBtn: { marginTop: 10, backgroundColor: C.btn, borderRadius: 8, paddingVertical: 11, paddingHorizontal: 22 },
  apkBtnT: { color: '#fff', fontWeight: '800', fontSize: 15 },
  apkNote: { fontSize: 12, color: G.mute, marginTop: 8, textAlign: 'center' },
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
  info: { color: G.green, backgroundColor: '#E6F4EA', borderRadius: 8, padding: 10, marginTop: 12, textAlign: 'center' },
});
