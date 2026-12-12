import { AppState } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import { db } from './db';
import { kvGet, kvSet, pendingCount, syncOnce } from './syncCore';
import { DEFAULT_CLOUD_KEY, DEFAULT_CLOUD_URL } from './cloudDefaults';

// Cloud sync for the app: Supabase sign-in, automatic two-way sync, and invoice / transfer numbers from the cloud.
// Settings (project URL, anon key) and the sign-in session are kept in the local kv table, never in the code.
//  - kickSync(): sync soon (after a bill, supplier invoice, category, stock transfer ... is saved); several kicks = one sync
//  - startAutoSync(): on app start, when the app comes back to the screen, and every 5 minutes while open
//  - cloudNumber(key, min): the next number of a series, or null when cloud sync is not set up (local numbering)
let client = null, clientKey = '';
let member = null;          // { org_id, role, shop_uid }
let running = null, again = false, timer = null;
const listeners = new Set();
let status = { state: 'off', lastOk: null, error: '', pending: 0 };

const setStatus = p => { status = { ...status, ...p }; listeners.forEach(f => f(status)); };
export const onSyncStatus = f => { listeners.add(f); f(status); return () => listeners.delete(f); };
export const syncStatus = () => status;
export const currentMember = () => member;
export const isStaff = () => !!member && member.role === 'staff';
// on start: the membership saved at the last sign-in, so screens know owner / staff before the first sync
export async function restoreMember() {
  if (member) return member;
  try { const v = await kvGet(await db(), 'cloud_member'); if (v) member = JSON.parse(v); } catch (e) { /* none saved */ }
  return member;
}

// the session lives in SQLite (no extra storage library)
const storage = {
  getItem: async k => kvGet(await db(), `auth:${k}`),
  setItem: async (k, v) => kvSet(await db(), `auth:${k}`, v),
  removeItem: async k => kvSet(await db(), `auth:${k}`, null),
};

// the project saved on this device, else the shop's project built into the app (src/cloudDefaults.js)
export async function cloudConfig() {
  const d = await db();
  return { url: (await kvGet(d, 'cloud_url')) || DEFAULT_CLOUD_URL, key: (await kvGet(d, 'cloud_key')) || DEFAULT_CLOUD_KEY };
}
// the e-mail last used to sign in on this device (filled in on the sign-in form)
export async function lastEmail() { return (await kvGet(await db(), 'cloud_email')) || ''; }
// Keep only https://<project>.supabase.co : a pasted ".../rest/v1/" or the dashboard link
// (supabase.com/dashboard/project/<ref>) gives "invalid path specified in request url".
export function cleanProjectUrl(url) {
  const u = String(url || '').trim();
  const dash = u.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dash) return `https://${dash[1]}.supabase.co`;
  const m = u.match(/^https?:\/\/[^/\s?#]+/i);
  return m ? m[0] : u;
}
export async function saveCloudConfig(url, key) {
  const d = await db();
  await kvSet(d, 'cloud_url', cleanProjectUrl(url));
  await kvSet(d, 'cloud_key', key.trim());
  client = null; member = null;
}

export async function getClient() {
  const { url, key } = await cloudConfig();
  if (!url || !key) return null;
  if (!client || clientKey !== url + key) {
    client = createClient(url, key, { auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    clientKey = url + key;
  }
  return client;
}

// signed in and a member of a shop account (the first sign-in creates the owner's account or joins as invited staff)
async function ready() {
  const c = await getClient();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  if (!data || !data.session) return null;
  if (!member) {
    const r = await c.rpc('ensure_member');
    if (r.error) throw new Error(r.error.message);
    member = (r.data && r.data[0]) || null;
    if (member) {
      const d = (await db()).quiet;
      // the data on this device belongs to one cloud account (data_org). Another account signs in here: clear the
      // device first, so it neither shows nor uploads the other account's shops, stock and bills (2026-12-11).
      const had = await kvGet(d, 'data_org');
      if (had && had !== member.org_id) await wipeLocal(d);
      if (had !== member.org_id) await kvSet(d, 'data_org', member.org_id);
      await kvSet(d, 'cloud_member', JSON.stringify(member));
    }
  }
  return c;
}
export const isCloudOn = async () => !!(await ready().catch(() => null));

export async function signIn(email, password) {
  const c = await getClient();
  if (!c) throw new Error('Enter the Supabase project URL and anon key first.');
  const r = await c.auth.signInWithPassword({ email: email.trim(), password });
  if (r.error) throw new Error(r.error.message);
  await kvSet(await db(), 'cloud_email', email.trim());
  member = null;
  await ready();
  kickSync(0);
  return member;
}
// ---- mobile number + OTP login ----
// 10-digit Indian mobile -> +91XXXXXXXXXX (Supabase's phone format)
export function toE164(mobile) {
  const d = String(mobile || '').replace(/\D/g, '');
  if (d.length === 10) return `+91${d}`;
  if (d.length === 12 && d.startsWith('91')) return `+${d}`;
  return null;
}
const needPhone = mobile => {
  const p = toE164(mobile);
  if (!p) throw new Error('Enter the 10-digit mobile number.');
  return p;
};
const otpError = e => {
  const m = String((e && e.message) || e);
  if (/phone.*(provider|disabled|not enabled)|unsupported phone provider/i.test(m)) {
    return new Error('Mobile login is not switched on in Supabase yet (Authentication > Sign In / Providers > Phone).');
  }
  if (/expired|invalid/i.test(m) && /otp|token/i.test(m)) return new Error('The OTP is wrong or has expired. Check it, or tap Resend OTP.');
  return new Error(m);
};
// send the OTP by SMS (Supabase test numbers: no SMS, the fixed OTP set in Supabase works)
export async function sendOtp(mobile) {
  const c = await getClient();
  const r = await c.auth.signInWithOtp({ phone: needPhone(mobile) });
  if (r.error) throw otpError(r.error);
}
export async function verifyOtp(mobile, code) {
  const c = await getClient();
  const phone = needPhone(mobile);
  const r = await c.auth.verifyOtp({ phone, token: String(code).trim(), type: 'sms' });
  if (r.error) throw otpError(r.error);
  await kvSet(await db(), 'cloud_phone', phone.slice(3));
  member = null;
  await ready();
  return member;
}
// an e-mail account adds a mobile number (then it can log in with OTP too): OTP to the new number, then confirm
export async function linkPhone(mobile) {
  const c = await ready();
  if (!c) throw new Error('Sign in first.');
  const r = await c.auth.updateUser({ phone: needPhone(mobile) });
  if (r.error) throw otpError(r.error);
}
export async function verifyLinkPhone(mobile, code) {
  const c = await getClient();
  const r = await c.auth.verifyOtp({ phone: needPhone(mobile), token: String(code).trim(), type: 'phone_change' });
  if (r.error) throw otpError(r.error);
  member = null;
  await ready();
  return member;
}
export async function lastPhone() { return (await kvGet(await db(), 'cloud_phone')) || ''; }
// signed in on this device? (works offline: the saved session is enough)
export async function hasSession() {
  const c = await getClient();
  if (!c) return false;
  const { data } = await c.auth.getSession();
  return !!(data && data.session);
}
// who is signed in: { email, phone } (phone as 10 digits)
export async function signedInUser() {
  const c = await getClient();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  const u = data && data.session && data.session.user;
  return u ? { email: u.email || '', phone: String(u.phone || '').replace(/^91/, '') } : null;
}

// GSTIN details from the GST lookup service (Supabase Edge Function "gst-lookup", which holds the API key)
export async function gstLookup(gstin) {
  const c = await ready();
  if (!c) throw new Error('Sign in first.');
  const r = await c.functions.invoke('gst-lookup', { body: { gstin } });
  if (r.error) {
    let msg = r.error.message;
    try { const j = await r.error.context.json(); if (j && j.error) msg = j.error; } catch (e) {}
    if (/not found|404/i.test(msg) && /function/i.test(msg)) msg = 'GST lookup is not set up in Supabase yet (Edge Function "gst-lookup").';
    throw new Error(msg);
  }
  return r.data;
}

// owner: add staff by mobile number (they log in with OTP)
// role: 'staff' (one shop) or 'owner' (a second owner: all shops, full rights; shopUid not used)
export async function inviteStaffPhone(mobile, shopUid, role = 'staff') {
  const c = await ready();
  if (!c) throw new Error('Sign in first.');
  const r = await c.rpc('invite_staff_phone', { p_phone: needPhone(mobile), p_shop_uid: role === 'owner' ? null : shopUid, p_role: role });
  if (r.error) throw new Error(r.error.message);
}

export async function signUp(email, password) {
  const c = await getClient();
  if (!c) throw new Error('Enter the Supabase project URL and anon key first.');
  const r = await c.auth.signUp({ email: email.trim(), password });
  if (r.error) throw new Error(r.error.message);
  return !!r.data.session; // false: Supabase sent a confirmation e-mail first
}
// Fresh start on this device: delete the shop's data (shops, stock, bills, buyers, supplier invoices, transfers,
// own categories) WITHOUT telling the cloud (the sync triggers are quiet meanwhile), forget the sync position and
// log out. The built-in brand and HSN lists stay. The cloud itself is cleared separately (SQL in Supabase).
const ERASE_TABLES = ['invoice_lines', 'invoices', 'transfer_lines', 'transfers', 'purchase_lines', 'purchases', 'suppliers',
  'inventory', 'products', 'customers', 'subcats', 'categories', 'fees', 'activity_log', 'shops', 'sync_deleted', 'sync_fkfix'];
const KEEP_TABLES = ['brands', 'hsn_master']; // starting lists: sent to the cloud again at the next sync
export async function eraseThisDevice() {
  await wipeLocal((await db()).quiet);
  await signOut();
}
// delete the shop data on this device without telling the cloud (see eraseThisDevice)
async function wipeLocal(d) {
  const have = (await d.getAllAsync("SELECT name FROM sqlite_master WHERE type='table'")).map(r => r.name);
  await d.runAsync('UPDATE sync_ctl SET applying=1 WHERE id=1');
  try {
    for (const t of ERASE_TABLES) if (have.includes(t)) await d.runAsync(`DELETE FROM ${t}`);
    for (const t of KEEP_TABLES) if (have.includes(t)) await d.runAsync(`UPDATE ${t} SET dirty=1`).catch(() => {});
    await d.runAsync("DELETE FROM kv WHERE k LIKE 'sync_%' OR k = 'cloud_member' OR k = 'data_org'");
  } finally {
    await d.runAsync('UPDATE sync_ctl SET applying=0 WHERE id=1');
  }
}

const outListeners = new Set();
// App.js: back to the login screen after "Log out"
export const onSignedOut = f => { outListeners.add(f); return () => outListeners.delete(f); };
export async function signOut() {
  const c = await getClient();
  if (c) await c.auth.signOut({ scope: 'local' }).catch(() => {}); // works offline too
  member = null;
  await kvSet(await db(), 'cloud_member', null);
  setStatus({ state: 'off' });
  outListeners.forEach(f => f());
}
export async function signedInEmail() {
  const c = await getClient();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  return data && data.session ? data.session.user.email : null;
}

// owner: let a staff member join for one shop (they sign up with this e-mail in their app)
export async function inviteStaff(email, shopUid, role = 'staff') {
  const c = await ready();
  if (!c) throw new Error('Sign in first.');
  const r = await c.rpc('invite_staff', { p_email: email.trim(), p_shop_uid: role === 'owner' ? null : shopUid, p_role: role });
  if (r.error) throw new Error(r.error.message);
}
export async function staffList() {
  const c = await ready();
  if (!c) return [];
  const m = await c.from('members').select('email,phone,role,shop_uid').eq('org_id', member && member.org_id);
  const i = await c.from('invites').select('*').eq('org_id', member && member.org_id);
  const p = await c.from('phone_invites').select('*').eq('org_id', member && member.org_id);
  // who: the e-mail, else the mobile as 10 digits
  const who = x => x.email || (x.phone ? String(x.phone).replace(/^91/, '') : '');
  return [...(m.data || []), ...(i.data || []).map(x => ({ ...x, role: 'invited', as: x.role || 'staff' })), ...(p.data || []).map(x => ({ ...x, role: 'invited', as: x.role || 'staff' }))]
    .map(x => ({ ...x, who: who(x) }));
}

const remoteOf = c => ({
  pushRows: async rows => {
    const r = await c.rpc('push_rows', { rows });
    if (r.error) throw new Error(r.error.message);
  },
  pullRows: async (since, limit) => {
    // only this account's rows: the cloud's row rules do this too, but never rely on them alone (2026-12-11)
    if (!member || !member.org_id) throw new Error('Not a member of a shop account');
    const r = await c.from('sync_rows').select('tbl,uid,data,updated_at,deleted,server_at')
      .eq('org_id', member.org_id).gt('server_at', since).order('server_at').limit(limit);
    if (r.error) throw new Error(r.error.message);
    return r.data || [];
  },
});

// one sync now (waits for a sync already running, then runs once more)
export async function syncNow() {
  if (running) { again = true; return running; }
  running = (async () => {
    const d = (await db()).quiet; // the sync's own writes do not start another sync
    try {
      const c = await ready();
      if (!c) { setStatus({ state: 'off', pending: await pendingCount(d) }); return null; }
      setStatus({ state: 'syncing', error: '' });
      const res = await syncOnce(d, remoteOf(c));
      setStatus({ state: 'ok', lastOk: new Date().toISOString(), pending: await pendingCount(d), error: '' });
      return res;
    } catch (e) {
      setStatus({ state: 'error', error: String((e && e.message) || e), pending: await pendingCount(d).catch(() => 0) });
      return null;
    } finally {
      running = null;
      if (again) { again = false; kickSync(0); }
    }
  })();
  return running;
}

// sync soon; several saves close together make one sync
export function kickSync(delay = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => { syncNow(); }, delay);
}

let started = false;
export function startAutoSync() {
  if (started) return;
  started = true;
  kickSync(2000);
  AppState.addEventListener('change', s => { if (s === 'active') kickSync(500); });
  setInterval(() => { if (AppState.currentState === 'active') kickSync(0); }, 5 * 60 * 1000);
}

// The next number of a series from the cloud. null = cloud sync not set up (the device numbers on its own).
// Set up but offline / signed out: an error, because the same number could otherwise be used twice.
export async function cloudNumber(key, min = 0) {
  const { url, key: k } = await cloudConfig();
  if (!url || !k) return null;
  let c;
  try { c = await ready(); } catch (e) { c = null; }
  if (!c) throw new Error('Cloud sync is set up, so the number comes from the cloud. Check the internet connection and that you are signed in (menu > Cloud sync).');
  const r = await c.rpc('next_number', { p_key: key, p_min: min });
  if (r.error) throw new Error(`Could not get the number from the cloud: ${r.error.message}. Check the internet connection.`);
  return r.data;
}
