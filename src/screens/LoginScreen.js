import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { lastEmail, lastPhone, sendOtp, signIn, signUp, syncNow, verifyOtp } from '../sync';
import { titleCase } from '../ui';

// Login page, Yamuna's design (2026-12-13, "shopbill-login"): teal / mint two-tone background, a white card with a
// teal header (ShopBill, tagline, "Powered by Maya AI" badge), rounded fields, a teal button, and in the browser a
// round corner button that opens "Get the Android app". The card tilts with the mouse on a computer.
// Sign-in works as before: e-mail + password (first), mobile number + SMS OTP, create account.
// After signing in, the shop's data comes down from the cloud before the app opens (onDone).
const WAIT = 30; // seconds before "Resend OTP"

// colours of the design (its oklch values as hex)
const K = {
  bg: '#ECF6F1', ink: '#071F20', card: '#FFFFFF', primary: '#04896A', onPrimary: '#F6FEFA', deep: '#00503C',
  glow: '#3FBE90', soft: '#D6EFE3', mute: '#566768', border: '#D3E2DB', input: '#CEDBD8', warn: '#C0392B',
};
const web = Platform.OS === 'web';
// a gradient in the browser; the phone shows the first colour (solid)
const grad = (deg, a, b) => (web ? { backgroundImage: `linear-gradient(${deg}, ${a}, ${b})` } : { backgroundColor: a });

export default function LoginScreen({ onDone }) {
  const [mode, setMode] = useState('email'); // email | signup | phone | otp
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');      // Create account: the password again
  const [info, setInfo] = useState('');    // a note in green (e.g. "check your e-mail")
  const [busy, setBusy] = useState('');     // what is happening now (shown with a spinner)
  const [err, setErr] = useState('');
  const [left, setLeft] = useState(0);      // seconds until Resend
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const tick = useRef(null);

  useEffect(() => {
    lastPhone().then(p => p && setMobile(p)).catch(() => {});
    lastEmail().then(e => e && setEmail(e)).catch(() => {});
    return () => clearInterval(tick.current);
  }, []);

  // the 3D tilt follows the mouse (computer only; phones and touch screens stay flat)
  useEffect(() => {
    if (!web || typeof window === 'undefined' || !window.matchMedia || !window.matchMedia('(hover: hover)').matches) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const move = e => {
      const px = e.clientX / window.innerWidth - 0.5, py = e.clientY / window.innerHeight - 0.5;
      setTilt({ x: -py * 10, y: px * 10 });
    };
    const leave = () => setTilt({ x: 0, y: 0 });
    window.addEventListener('pointermove', move);
    document.addEventListener('pointerleave', leave);
    return () => { window.removeEventListener('pointermove', move); document.removeEventListener('pointerleave', leave); };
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
  const go = m => { setMode(m); setErr(''); setInfo(''); };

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

  const heading = { email: 'Sign in', signup: 'Create your account', phone: 'Login with mobile number', otp: 'Enter the OTP' }[mode];
  const card3d = web ? { transform: [{ perspective: 1200 }, { rotateX: `${tilt.x}deg` }, { rotateY: `${tilt.y}deg` }], transitionDuration: '200ms' } : null;

  return (
    <View style={st.screen}>
      {/* two-tone background: deep teal on top, mint below, split on a slant */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={[st.slant, grad('160deg', K.deep, K.primary)]} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={st.page} keyboardShouldPersistTaps="handled">
          <View style={[st.cardWrap, card3d]}>
            <View style={st.card}>
              <View style={[st.head, grad('135deg', K.primary, K.deep)]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.brand}>ShopBill</Text>
                  <Text style={st.tagline}>Bills, stock &amp; GST — all in one place</Text>
                </View>
                <MayaBadge />
              </View>

              <View style={st.form}>
                <Text style={st.title}>{titleCase(heading)}</Text>

                {mode === 'email' && (
                  <View>
                    <Input label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
                    <Input label="Password" value={pw} onChangeText={setPw} secureTextEntry onSubmitEditing={emailIn} autoComplete="current-password" />
                    <Submit title="Sign in" onPress={emailIn} disabled={!!busy} />
                  </View>
                )}

                {mode === 'signup' && (
                  <View>
                    <Text style={[st.note, { marginBottom: 12 }]}>Staff: use the e-mail your shop owner added for you. You then sign in to that shop.</Text>
                    <Input label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
                    <Input label="Password (at least 6 characters)" value={pw} onChangeText={setPw} secureTextEntry autoComplete="new-password" />
                    <Input label="Password again" value={pw2} onChangeText={setPw2} secureTextEntry onSubmitEditing={create} autoComplete="new-password" />
                    <Submit title="Sign up" onPress={create} disabled={!!busy} />
                  </View>
                )}

                {mode === 'phone' && (
                  <View>
                    <Text style={st.label}>Mobile Number</Text>
                    <View style={st.phoneRow}>
                      <View style={st.cc}><Text style={st.ccT}>+91</Text></View>
                      <TextInput value={mobile} onChangeText={t => setMobile(t.replace(/\D/g, '').slice(0, 10))} keyboardType="phone-pad"
                        maxLength={10} placeholder="10-digit mobile" placeholderTextColor="#9AA5A0" autoFocus
                        style={[st.input, { flex: 1, marginTop: 0, fontSize: 18, letterSpacing: 1 }]} onSubmitEditing={send} />
                    </View>
                    <Submit title="Send OTP" onPress={send} disabled={!!busy} />
                  </View>
                )}

                {mode === 'otp' && (
                  <View>
                    <Text style={[st.note, { marginBottom: 10 }]}>Sent by SMS to +91 {digits}</Text>
                    <Input label="6-digit OTP" value={otp} onChangeText={t => setOtp(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad"
                      maxLength={6} autoFocus placeholder="______" onSubmitEditing={verify} textContentType="oneTimeCode" autoComplete="sms-otp" />
                    <Submit title="Verify and login" onPress={verify} disabled={!!busy} />
                    <View style={st.otpLinks}>
                      <TouchableOpacity onPress={() => go('phone')}><Text style={st.link}>Change number</Text></TouchableOpacity>
                      {left > 0
                        ? <Text style={st.note}>Resend OTP in {left} s</Text>
                        : <TouchableOpacity onPress={send} disabled={!!busy}><Text style={st.link}>Resend OTP</Text></TouchableOpacity>}
                    </View>
                  </View>
                )}

                {!!busy && (
                  <View style={st.busy}><ActivityIndicator color={K.primary} /><Text style={st.busyT}>{busy}</Text></View>
                )}
                {!!err && <Text style={st.err}>{err}</Text>}
                {!!info && <Text style={st.info}>{info}</Text>}

                <View style={st.links}>
                  {mode === 'email' && <LinkBtn title="New here? Create account" onPress={() => { setPw2(''); go('signup'); }} />}
                  {mode === 'signup' && <LinkBtn title="Already have an account? Sign in" onPress={() => go('email')} />}
                  {(mode === 'email' || mode === 'signup')
                    ? <LinkBtn title="Login with mobile number instead" onPress={() => go('phone')} />
                    : <LinkBtn title="Sign in with e-mail instead" onPress={() => go('email')} />}
                </View>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <AndroidCorner />
    </View>
  );
}

// a labelled rounded field
function Input({ label, style, ...rest }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={st.label}>{titleCase(label)}</Text>
      <TextInput placeholderTextColor="#9AA5A0" {...rest} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={[st.input, focus && st.inputFocus, style]} />
    </View>
  );
}
const Submit = ({ title, onPress, disabled }) => (
  <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="button" activeOpacity={0.85}
    style={[st.submit, grad('180deg', K.glow, K.primary), disabled && { opacity: 0.6 }]}>
    <Text style={st.submitT}>{title}</Text>
  </TouchableOpacity>
);
const LinkBtn = ({ title, onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityRole="button" style={{ paddingVertical: 4 }}>
    <Text style={st.link}>{title}</Text>
  </TouchableOpacity>
);

// "Powered by Maya AI" with a softly pulsing sparkle
function MayaBadge() {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.ease), useNativeDriver: !web }),
      Animated.timing(pulse, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.ease), useNativeDriver: !web }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const spark = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }),
    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.15] }) },
      { rotate: pulse.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '12deg'] }) }],
  };
  return (
    <View style={st.badge}>
      <Animated.Text style={[st.spark, spark]}>✦</Animated.Text>
      <View>
        <Text style={st.badgeSmall}>POWERED BY</Text>
        <Text style={st.badgeName}>Maya AI</Text>
      </View>
    </View>
  );
}

// "Get the Android app": a round corner button in the browser opens a small panel with the download (2026-12-13).
// Not shown inside the Android app itself. The link always gives the newest APK that GitHub built.
export const APK_URL = 'https://github.com/YamunaKumar/ShopBill/releases/latest/download/ShopBill.apk';
function AndroidCorner() {
  const [open, setOpen] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: open ? 1 : 0, duration: 300, easing: Easing.out(Easing.ease), useNativeDriver: !web }).start();
  }, [open, anim]);
  useEffect(() => {
    if (!open || !web) return undefined;
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  if (!web) return null;
  const panelAnim = {
    opacity: anim,
    transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
      { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) }],
  };
  return (
    <>
      <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[st.panel, panelAnim]} accessibilityLabel="Android app details">
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={st.panelIcon}><PhoneIcon color={K.primary} /></View>
          <View style={{ flex: 1, minWidth: 0, marginLeft: 12 }}>
            <Text style={st.panelTitle}>Scan Labels Faster On Android</Text>
            <Text style={st.panelCopy}>Download, tap, install. Done!</Text>
          </View>
          <TouchableOpacity onPress={() => setOpen(false)} accessibilityLabel="Close Android app details" style={{ padding: 6 }}>
            <Text style={{ color: K.mute, fontSize: 16 }}>✕</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity onPress={() => Linking.openURL(APK_URL)} accessibilityRole="button" style={st.panelCta}>
          <Text style={st.panelCtaT}>Get the Android app</Text>
        </TouchableOpacity>
        <Text style={st.panelNote}>After the download, tap the file and Install. The first time, allow installs from Chrome.</Text>
      </Animated.View>
      <TouchableOpacity onPress={() => setOpen(o => !o)} accessibilityRole="button"
        accessibilityLabel={open ? 'Hide Android app details' : 'Show Android app details'} style={[st.fab, grad('135deg', K.glow, K.primary)]}>
        {open ? <Text style={{ color: K.onPrimary, fontSize: 20, fontWeight: '700' }}>✕</Text> : <PhoneIcon color={K.onPrimary} />}
      </TouchableOpacity>
    </>
  );
}

// a smartphone outline drawn with views
const PhoneIcon = ({ color }) => (
  <View style={{ width: 16, height: 24, borderWidth: 2, borderColor: color, borderRadius: 3, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2 }}>
    <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: color }} />
  </View>
);

const shadow = (color, y, r, o) => (web ? { boxShadow: `0 ${y}px ${r}px ${color}${Math.round(o * 255).toString(16).padStart(2, '0')}` }
  : { elevation: Math.round(r / 4), shadowColor: color, shadowOffset: { width: 0, height: y }, shadowOpacity: o, shadowRadius: r / 2 });

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: K.bg, overflow: 'hidden' },
  // the teal part of the background: a wide band turned on a slant, its lower edge crossing the middle of the page
  slant: { position: 'absolute', left: '-50%', width: '200%', top: '-60%', height: '108%', transform: [{ rotate: '-8deg' }] },
  page: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 48 },
  cardWrap: { width: '100%', maxWidth: 448 },
  card: { backgroundColor: K.card, borderRadius: 24, borderWidth: 1, borderColor: K.border, overflow: 'hidden', ...shadow(K.primary, 25, 50, 0.25) },
  head: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 28, paddingHorizontal: 24 },
  brand: { fontSize: 32, fontWeight: '800', color: K.onPrimary, letterSpacing: -0.5 },
  tagline: { fontSize: 13, color: K.onPrimary, opacity: 0.85, marginTop: 4 },
  badge: { flexDirection: 'row', alignItems: 'center', marginLeft: 12, marginTop: 2, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999,
    borderWidth: 1, borderColor: 'rgba(246,254,250,0.25)', backgroundColor: 'rgba(246,254,250,0.12)' },
  spark: { color: K.glow, fontSize: 15, marginRight: 6 },
  badgeSmall: { fontSize: 9, fontWeight: '600', letterSpacing: 0.5, color: 'rgba(246,254,250,0.75)' },
  badgeName: { fontSize: 12, fontWeight: '800', color: K.onPrimary },
  form: { padding: 24 },
  title: { fontSize: 24, fontWeight: '700', color: K.ink, marginBottom: 16 },
  label: { fontSize: 14, color: K.mute },
  input: { marginTop: 6, paddingVertical: 12, paddingHorizontal: 16, fontSize: 16, color: K.ink, backgroundColor: K.card,
    borderWidth: 1, borderColor: K.input, borderRadius: 12 },
  inputFocus: { borderColor: K.primary, ...(web ? { boxShadow: '0 0 0 3px rgba(4,137,106,0.25)', outlineStyle: 'none' } : {}) },
  submit: { marginTop: 4, borderRadius: 12, paddingVertical: 14, alignItems: 'center', ...shadow(K.primary, 10, 15, 0.4) },
  submitT: { color: K.onPrimary, fontSize: 16, fontWeight: '700' },
  links: { marginTop: 18, alignItems: 'center', gap: 10 },
  link: { color: K.primary, fontWeight: '600', fontSize: 15, textAlign: 'center' },
  otpLinks: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 },
  phoneRow: { flexDirection: 'row', alignItems: 'stretch', marginTop: 6, marginBottom: 14 },
  cc: { borderWidth: 1, borderColor: K.input, borderRadius: 12, paddingHorizontal: 12, justifyContent: 'center', marginRight: 8, backgroundColor: K.soft },
  ccT: { fontSize: 16, fontWeight: '700', color: K.ink },
  note: { color: K.mute, fontSize: 14 },
  busy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  busyT: { color: K.mute, marginLeft: 8 },
  err: { color: K.warn, marginTop: 12, textAlign: 'center' },
  info: { color: K.deep, backgroundColor: K.soft, borderRadius: 10, padding: 10, marginTop: 12, textAlign: 'center' },
  // Android corner button + panel (browser only)
  fab: { position: web ? 'fixed' : 'absolute', right: 20, bottom: 20, zIndex: 50, width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(246,254,250,0.3)', ...shadow(K.primary, 20, 25, 0.35) },
  panel: { position: web ? 'fixed' : 'absolute', right: 20, bottom: 96, zIndex: 40, width: 360, maxWidth: '90%', padding: 20, borderRadius: 24,
    borderWidth: 1, borderColor: K.border, backgroundColor: K.card, ...shadow(K.primary, 25, 50, 0.25) },
  panelIcon: { padding: 12, borderRadius: 16, backgroundColor: K.soft },
  panelTitle: { fontSize: 16, fontWeight: '700', color: K.ink },
  panelCopy: { fontSize: 14, color: K.mute, marginTop: 4 },
  panelCta: { marginTop: 16, backgroundColor: K.primary, borderRadius: 12, paddingVertical: 12, alignItems: 'center', ...shadow(K.primary, 10, 15, 0.3) },
  panelCtaT: { color: K.onPrimary, fontWeight: '700', fontSize: 15 },
  panelNote: { fontSize: 12, color: K.mute, marginTop: 10, textAlign: 'center' },
});
