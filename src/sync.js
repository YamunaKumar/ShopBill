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
    if (member) await kvSet(await db(), 'cloud_member', JSON.stringify(member));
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
export async function signUp(email, password) {
  const c = await getClient();
  if (!c) throw new Error('Enter the Supabase project URL and anon key first.');
  const r = await c.auth.signUp({ email: email.trim(), password });
  if (r.error) throw new Error(r.error.message);
  return !!r.data.session; // false: Supabase sent a confirmation e-mail first
}
export async function signOut() {
  const c = await getClient();
  if (c) await c.auth.signOut();
  member = null;
  await kvSet(await db(), 'cloud_member', null);
  setStatus({ state: 'off' });
}
export async function signedInEmail() {
  const c = await getClient();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  return data && data.session ? data.session.user.email : null;
}

// owner: let a staff member join for one shop (they sign up with this e-mail in their app)
export async function inviteStaff(email, shopUid) {
  const c = await ready();
  if (!c) throw new Error('Sign in first.');
  const r = await c.rpc('invite_staff', { p_email: email.trim(), p_shop_uid: shopUid });
  if (r.error) throw new Error(r.error.message);
}
export async function staffList() {
  const c = await ready();
  if (!c) return [];
  const m = await c.from('members').select('email,role,shop_uid');
  const i = await c.from('invites').select('email,shop_uid');
  return [...(m.data || []), ...(i.data || []).map(x => ({ ...x, role: 'invited' }))];
}

const remoteOf = c => ({
  pushRows: async rows => {
    const r = await c.rpc('push_rows', { rows });
    if (r.error) throw new Error(r.error.message);
  },
  pullRows: async (since, limit) => {
    const r = await c.from('sync_rows').select('tbl,uid,data,updated_at,deleted,server_at').gt('server_at', since).order('server_at').limit(limit);
    if (r.error) throw new Error(r.error.message);
    return r.data || [];
  },
});

// one sync now (waits for a sync already running, then runs once more)
export async function syncNow() {
  if (running) { again = true; return running; }
  running = (async () => {
    const d = await db();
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
