import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { allShops } from '../db';
import { fmtShow } from '../dt';
import { GSection, G } from '../InvoiceUI';
import FontIcon from '../FontIcon';
import { fm } from '../FormUI';
import { P } from '../StockItemPopup';
import { Btn, Dropdown, Field, Segmented, s, C } from '../ui';
import {
  currentMember, eraseThisDevice, lastEmail, inviteStaff, inviteStaffPhone, linkPhone, onSyncStatus, signIn, signOut, signUp,
  signedInUser, staffList, syncNow, verifyLinkPhone,
} from '../sync';

// Cloud sync settings (the Supabase project is built in, src/cloudDefaults.js; its section removed 2026-12-16): sign-in, the sync status with "Sync now", and (owner)
// adding staff for a shop. One-time setup in Supabase: run supabase/schema.sql in its SQL Editor.
const STATE = { off: 'Signed out: sign in below to sync', syncing: 'Syncing...', ok: 'Up to date', error: 'Last sync failed' };

export default function CloudScreen() {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [me, setMe] = useState(null);       // signed in: { email, phone }
  const [linkMobile, setLinkMobile] = useState('');
  const [linkOtp, setLinkOtp] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [st, setSt] = useState({});
  const [busy, setBusy] = useState(false);
  const [shops, setShops] = useState([]);
  const [staffEmail, setStaffEmail] = useState('');
  const [staffShop, setStaffShop] = useState(null);
  const [staffRole, setStaffRole] = useState('staff'); // add as 'staff' or 'owner'
  const [staff, setStaff] = useState([]);

  const [showMore, setShowMore] = useState(false); // signed in: only the sync status, the rest behind "Account and settings"

  const refresh = useCallback(async () => {
    const last = await lastEmail();
    setEmail(e => e || last);
    setMe(await signedInUser().catch(() => null));
    setShops(await allShops());
    if (currentMember() && currentMember().role === 'owner') setStaff(await staffList().catch(() => []));
  }, []);
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  useEffect(() => onSyncStatus(setSt), []);

  const run = async (fn, okMsg) => {
    setBusy(true);
    try { const r = await fn(); if (okMsg) Alert.alert('Cloud sync', typeof okMsg === 'function' ? okMsg(r) : okMsg); await refresh(); }
    catch (e) { Alert.alert('Cloud sync', String((e && e.message) || e)); }
    finally { setBusy(false); }
  };


  const member = currentMember();
  const shopName = uid => (shops.find(x => x.uid === uid) || {}).name || 'a shop';

  return (
    <ScrollView style={s.screen} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 30, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
      {/* Stock page look (Yamuna, 2026-12-16): caption + white card for the sync status, the rest in folding sections */}
      <Text style={fm.section}>SYNC STATUS</Text>
      <View style={[fm.card, { gap: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={[st2.icon, st.state === 'error' && { backgroundColor: '#FBEAE7' }]}>
            <FontIcon name="cloud-arrow-up" size={22} color={st.state === 'error' ? P.danger : P.dark} center />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[st2.big, st.state === 'ok' && { color: P.dark }, st.state === 'error' && { color: P.danger }]}>{STATE[st.state] || STATE.off}</Text>
            {!!me && <Text style={st2.who} numberOfLines={1}>{me.phone ? `+91 ${me.phone}` : me.email}</Text>}
          </View>
        </View>
        <View style={fm.two}>
          <View style={st2.tile}><Text style={st2.tileK}>Last Sync</Text><Text style={st2.tileV} numberOfLines={1}>{st.lastOk ? fmtShow(st.lastOk) : '-'}</Text></View>
          <View style={st2.tile}><Text style={st2.tileK}>Waiting To Send</Text><Text style={st2.tileV}>{st.pending ?? '-'}</Text></View>
        </View>
        {!!st.error && <Text style={{ color: P.danger }}>{st.error}</Text>}
        <Text style={[s.mute, { fontSize: 12 }]}>Syncs by itself after every bill, supplier invoice, category and stock transfer, when the app opens, and every 5 minutes.</Text>
        <Btn title="Sync now" onPress={() => run(syncNow, r => (r ? `Sent ${r.pushed}, received ${r.pulled} change(s).` : 'Not synced: set up the project and sign in first.'))}
          disabled={busy} />
        {!!me && (
          <Btn title={showMore ? 'Hide account and settings' : 'Account and settings'} kind="ghost" onPress={() => setShowMore(v => !v)} />
        )}
      </View>

      {(!me || showMore) && (<>
      <GSection title="Account" startOpen={!me}>
        <View style={{ padding: 12 }}>
          {me ? (
            <View>
              {!!me.phone && <Text style={st2.big}>+91 {me.phone}</Text>}
              {!!me.email && <Text style={me.phone ? s.mute : st2.big}>{me.email}</Text>}
              <Text style={s.mute}>{member ? (member.role === 'owner' ? 'Owner: all shops' : `Staff: ${shopName(member.shop_uid)}`) : ''}</Text>
              <Btn title="Sign out" kind="ghost" onPress={() => Alert.alert('Sign out', 'Stop syncing on this device? The data stays on the phone.', [
                { text: 'No', style: 'cancel' }, { text: 'Yes', style: 'destructive', onPress: () => run(signOut) }])} style={{ marginTop: 10 }} />
              <Btn title="Erase data on this device" kind="danger" disabled={busy} style={{ marginTop: 10 }}
                onPress={() => Alert.alert('Erase data on this device?',
                  'All shops, stock, bills, buyers, supplier invoices and transfers on this device are deleted, and you are logged out. The cloud is NOT changed by this. Use it for a fresh start, after clearing the cloud in Supabase.',
                  [{ text: 'No', style: 'cancel' }, { text: 'Yes, erase', style: 'destructive', onPress: () => Alert.alert('Are you sure?', 'This cannot be undone.', [
                    { text: 'No', style: 'cancel' }, { text: 'Erase now', style: 'destructive', onPress: () => run(eraseThisDevice) }]) }])} />
              {!me.phone && (
                <View style={{ marginTop: 14 }}>
                  <Text style={st2.big}>Add your mobile number</Text>
                  <Text style={[s.mute, { marginBottom: 6 }]}>Then you can log in with an OTP on any phone or PC. Your data stays the same.</Text>
                  <Field label="Mobile number (10 digits)" value={linkMobile} keyboardType="phone-pad" maxLength={10}
                    onChangeText={t => { setLinkMobile(t.replace(/\D/g, '').slice(0, 10)); setLinkSent(false); }} />
                  {linkSent && (
                    <Field label="OTP from the SMS" value={linkOtp} keyboardType="number-pad" maxLength={6}
                      onChangeText={t => setLinkOtp(t.replace(/\D/g, '').slice(0, 6))} />
                  )}
                  {!linkSent ? (
                    <Btn title="Send OTP" disabled={busy} onPress={() => run(async () => { await linkPhone(linkMobile); setLinkOtp(''); setLinkSent(true); })} />
                  ) : (
                    <Btn title="Verify and add number" disabled={busy}
                      onPress={() => run(async () => { await verifyLinkPhone(linkMobile, linkOtp); setLinkSent(false); }, 'Mobile number added. You can now log in with OTP.')} />
                  )}
                </View>
              )}
            </View>
          ) : (
            <View>
              <Field label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
              <Field label="Password" value={pw} onChangeText={setPw} secureTextEntry />
              <View style={s.row}>
                <Btn title="Sign in" onPress={() => run(() => signIn(email, pw), 'Signed in. Syncing now.')} disabled={busy} style={{ flex: 1, marginRight: 8 }} />
                <Btn title="Create account" kind="ghost" disabled={busy} style={{ flex: 1 }}
                  onPress={() => run(() => signUp(email, pw), ok => (ok ? 'Account created. Tap Sign in.' : 'Check your e-mail and open the confirmation link, then tap Sign in.'))} />
              </View>
              <Text style={[s.mute, { fontSize: 12, marginTop: 6 }]}>The first account becomes the owner. Staff: the owner adds your e-mail first, then you create your account here.</Text>
            </View>
          )}
        </View>
      </GSection>

      {member && member.role === 'owner' && (
        <GSection title="Owners and staff" startOpen={false}>
          <View style={{ padding: 12 }}>
            {staff.map(x => (
              <Text key={x.who + x.role} style={{ color: C.ink, marginBottom: 4 }}>{x.who} {'•'} {
                x.role === 'owner' ? 'Owner'
                  : x.role === 'invited' ? (x.as === 'owner' ? 'Invited as owner' : `Invited as staff: ${shopName(x.shop_uid)}`)
                    : `Staff: ${shopName(x.shop_uid)}`}</Text>
            ))}
            <Text style={s.label}>Add As</Text>
            <Segmented value={staffRole} onSelect={setStaffRole} gap={6}
              options={[{ id: 'staff', label: 'Staff (one shop)' }, { id: 'owner', label: 'Owner (full rights)' }]} />
            <Field label="Mobile number (or e-mail)" value={staffEmail} onChangeText={setStaffEmail} autoCapitalize="none" />
            {staffRole === 'staff' && (
              <Dropdown label="Their shop" value={staffShop} options={shops.map(x => ({ id: x.uid, label: x.name }))} onSelect={setStaffShop} />
            )}
            <Btn title={staffRole === 'owner' ? 'Add owner' : 'Add staff'} disabled={busy} onPress={() => {
              const v = staffEmail.trim(), isMail = v.includes('@');
              if (isMail ? !/^\S+@\S+\.\S+$/.test(v) : v.replace(/\D/g, '').length !== 10) return Alert.alert('Enter the mobile number (10 digits) or e-mail');
              if (staffRole === 'staff' && !staffShop) return Alert.alert('Choose their shop');
              const ok = staffRole === 'owner' ? ' as an owner (all shops, full rights)' : '';
              if (isMail) run(() => inviteStaff(v, staffShop, staffRole), `Added${ok}. They can now create their account in their app with this e-mail.`);
              else run(() => inviteStaffPhone(v, staffShop, staffRole), `Added${ok}. They can now log in with OTP on this mobile number.`);
            }} />
            <Text style={[s.mute, { fontSize: 12, marginTop: 6 }]}>
              {staffRole === 'owner'
                ? 'An owner sees and changes everything: all shops, supplier invoices, deletes, and can add people. Add them here BEFORE they sign in for the first time.'
                : 'Staff bill and add stock only for their shop, cannot delete, and do not see supplier invoices.'}
            </Text>
          </View>
        </GSection>
      )}

      </>)}
    </ScrollView>
  );
}

const st2 = StyleSheet.create({
  big: { fontSize: 16, fontWeight: '800', color: G.ink },
  who: { fontSize: 13, color: P.muted, marginTop: 2 },
  icon: { width: 46, height: 46, borderRadius: 13, backgroundColor: P.soft, alignItems: 'center', justifyContent: 'center' },
  tile: { flex: 1, borderRadius: 12, backgroundColor: P.soft, paddingVertical: 10, paddingHorizontal: 12 },
  tileK: { fontSize: 11, fontWeight: '700', color: P.dark },
  tileV: { fontSize: 15, fontWeight: '800', color: P.ink, marginTop: 3 },
});
