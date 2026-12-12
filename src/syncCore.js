// Two-way sync between the local SQLite database and Supabase (table sync_rows), without React Native imports so it
// can be tested on the PC (scripts/test-sync.mjs) and reused by the PWA.
//
// Local side:
//  - every synced table has uid (global id), updated_at (ISO time of the last change) and dirty (1 = not sent yet);
//  - triggers fill them on every insert / update and record deletes in sync_deleted, so no screen has to do anything;
//  - while sync itself writes (sync_ctl.applying = 1) the triggers stay quiet.
// Cloud side: one row per local row: { tbl, uid, data (the row as JSON, links as uids), shop_uid, updated_at, deleted }.
// The newest change wins (updated_at). Links between tables (shop_id, invoice_id ...) travel as uids and are turned
// back into local ids on each device.
//
// d: { execAsync, getAllAsync, getFirstAsync, runAsync, withTransactionAsync }
// remote: { pushRows(rows), pullRows(sinceIso, limit) -> rows with server_at }

// table -> { link column: linked table }. Parents before children.
export const SYNC_TABLES = [
  ['shops', {}], ['customers', {}], ['suppliers', {}], ['products', {}], ['categories', {}], ['subcats', {}], ['fees', {}],
  ['brands', {}], ['hsn_master', {}],
  ['inventory', { shop_id: 'shops', product_id: 'products' }],
  ['invoices', { shop_id: 'shops', customer_id: 'customers' }],
  ['invoice_lines', { invoice_id: 'invoices', inventory_id: 'inventory' }],
  ['purchases', { shop_id: 'shops', supplier_id: 'suppliers' }],
  ['purchase_lines', { purchase_id: 'purchases', inventory_id: 'inventory' }],
  ['transfers', { from_shop: 'shops', to_shop: 'shops', reverses_id: 'transfers' }],
  ['transfer_lines', { transfer_id: 'transfers', from_inv_id: 'inventory', to_inv_id: 'inventory', product_id: 'products' }],
  ['activity_log', {}], // who did what (activityLog.js); staff may add lines (shop_uid null)
];
const FK = Object.fromEntries(SYNC_TABLES);
const ORDER = SYNC_TABLES.map(([t]) => t);
// columns that belong to this device only (never sent)
const LOCAL_ONLY = { shops: ['active', 'last_seq'] };
const SKIP = ['id', 'uid', 'updated_at', 'dirty'];
// natural keys: the same thing entered on two devices (or the starting Brand / HSN lists) becomes one row
const NATURAL = {
  customers: ['mobile'], suppliers: ['gstin'], brands: ['brand'], hsn_master: ['item_type'], categories: ['name'], subcats: ['name'],
  products: ['hsn', 'ean'], inventory: ['imei'],
};
// which shop a row belongs to (for the staff rules in Supabase): its own shop column, or its parent's
const SHOP_OF = {
  shops: { self: true }, inventory: { col: 'shop_id' }, invoices: { col: 'shop_id' }, purchases: { col: 'shop_id' }, transfers: { col: 'from_shop' },
  invoice_lines: { parent: ['invoice_id', 'invoices'] }, purchase_lines: { parent: ['purchase_id', 'purchases'] }, transfer_lines: { parent: ['transfer_id', 'transfers'] },
};
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const APPLYING = '(SELECT applying FROM sync_ctl WHERE id=1)';

// ---- local schema: sync columns, triggers, bookkeeping tables (safe to run on every start) ----
export async function installSync(d) {
  await d.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_ctl(id INTEGER PRIMARY KEY, applying INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sync_deleted(id INTEGER PRIMARY KEY, tbl TEXT, uid TEXT, at TEXT);
    CREATE TABLE IF NOT EXISTS sync_fkfix(id INTEGER PRIMARY KEY, tbl TEXT, uid TEXT, col TEXT, ref_uid TEXT);
    CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)`);
  await d.runAsync('INSERT OR IGNORE INTO sync_ctl(id, applying) VALUES(1, 0)');
  await d.runAsync('UPDATE sync_ctl SET applying=0 WHERE id=1'); // left at 1 by a crash: track changes again
  for (const t of ORDER) {
    const have = (await d.getAllAsync(`PRAGMA table_info(${t})`)).map(c => c.name);
    if (!have.length) continue;
    if (!have.includes('uid')) await d.execAsync(`ALTER TABLE ${t} ADD COLUMN uid TEXT`);
    if (!have.includes('updated_at')) await d.execAsync(`ALTER TABLE ${t} ADD COLUMN updated_at TEXT`);
    if (!have.includes('dirty')) await d.execAsync(`ALTER TABLE ${t} ADD COLUMN dirty INTEGER DEFAULT 1`);
    await d.runAsync(`UPDATE ${t} SET uid=lower(hex(randomblob(16))), updated_at=COALESCE(updated_at, ${NOW}), dirty=1 WHERE uid IS NULL`);
    await d.runAsync(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${t}_uid ON ${t}(uid)`);
    await d.runAsync(`CREATE TRIGGER IF NOT EXISTS sy_${t}_ins AFTER INSERT ON ${t} WHEN ${APPLYING}=0 BEGIN
      UPDATE ${t} SET uid=COALESCE(NEW.uid, lower(hex(randomblob(16)))), updated_at=${NOW}, dirty=1 WHERE id=NEW.id; END`);
    await d.runAsync(`CREATE TRIGGER IF NOT EXISTS sy_${t}_upd AFTER UPDATE ON ${t} WHEN ${APPLYING}=0 AND NEW.updated_at IS OLD.updated_at BEGIN
      UPDATE ${t} SET updated_at=${NOW}, dirty=1 WHERE id=NEW.id; END`);
    await d.runAsync(`CREATE TRIGGER IF NOT EXISTS sy_${t}_del AFTER DELETE ON ${t} WHEN ${APPLYING}=0 AND OLD.uid IS NOT NULL BEGIN
      INSERT INTO sync_deleted(tbl, uid, at) VALUES('${t}', OLD.uid, ${NOW}); END`);
  }
}

// run fn with the triggers quiet (sync's own writes are not changes to send back)
async function applying(d, fn) {
  let out;
  await d.withTransactionAsync(async () => {
    await d.runAsync('UPDATE sync_ctl SET applying=1 WHERE id=1');
    try { out = await fn(); } finally { await d.runAsync('UPDATE sync_ctl SET applying=0 WHERE id=1'); }
  });
  return out;
}

export const kvGet = async (d, k) => (await d.getFirstAsync('SELECT v FROM kv WHERE k=?', [k]))?.v ?? null;
export const kvSet = (d, k, v) => (v === null || v === undefined
  ? d.runAsync('DELETE FROM kv WHERE k=?', [k]) : d.runAsync('INSERT OR REPLACE INTO kv(k, v) VALUES(?, ?)', [k, String(v)]));

const colsOf = async (d, t) => (await d.getAllAsync(`PRAGMA table_info(${t})`)).map(c => c.name);
const uidOf = async (d, t, id) => (id == null ? null : (await d.getFirstAsync(`SELECT uid FROM ${t} WHERE id=?`, [id]))?.uid ?? null);
const idOf = async (d, t, uid) => (uid == null ? null : (await d.getFirstAsync(`SELECT id FROM ${t} WHERE uid=?`, [uid]))?.id ?? null);

async function shopUidOf(d, t, row) {
  const r = SHOP_OF[t];
  if (!r) return null;
  if (r.self) return row.uid;
  if (r.col) return uidOf(d, 'shops', row[r.col]);
  const [col, ptab] = r.parent;
  const p = await d.getFirstAsync(`SELECT * FROM ${ptab} WHERE id=?`, [row[col]]);
  return p ? shopUidOf(d, ptab, p) : null;
}

export async function pendingCount(d) {
  let n = (await d.getFirstAsync('SELECT COUNT(*) n FROM sync_deleted')).n;
  for (const t of ORDER) {
    if (!(await colsOf(d, t)).includes('dirty')) continue;
    n += (await d.getFirstAsync(`SELECT COUNT(*) n FROM ${t} WHERE dirty=1`)).n;
  }
  return n;
}

// ---- push: every changed row (parents first) and every delete ----
export async function push(d, remote, batch = 200) {
  let sent = 0;
  for (const t of ORDER) {
    const cols = await colsOf(d, t);
    if (!cols.includes('dirty')) continue;
    const rows = await d.getAllAsync(`SELECT * FROM ${t} WHERE dirty=1 ORDER BY id`);
    for (let i = 0; i < rows.length; i += batch) {
      const part = rows.slice(i, i + batch), out = [];
      for (const r of part) {
        const data = {};
        for (const c of cols) if (!SKIP.includes(c) && !(LOCAL_ONLY[t] || []).includes(c)) data[c] = r[c];
        for (const [c, pt] of Object.entries(FK[t])) if (c in data) data[c] = await uidOf(d, pt, r[c]);
        out.push({ tbl: t, uid: r.uid, data, shop_uid: await shopUidOf(d, t, r), updated_at: r.updated_at, deleted: false });
      }
      await remote.pushRows(out);
      // sent: clean, unless it changed again meanwhile
      await applying(d, async () => {
        for (const r of part) await d.runAsync(`UPDATE ${t} SET dirty=0 WHERE uid=? AND updated_at=?`, [r.uid, r.updated_at]);
      });
      sent += part.length;
    }
  }
  const dels = await d.getAllAsync('SELECT * FROM sync_deleted ORDER BY id');
  for (let i = 0; i < dels.length; i += batch) {
    const part = dels.slice(i, i + batch);
    await remote.pushRows(part.map(x => ({ tbl: x.tbl, uid: x.uid, data: {}, shop_uid: null, updated_at: x.at, deleted: true })));
    for (const x of part) await d.runAsync('DELETE FROM sync_deleted WHERE id=?', [x.id]);
    sent += part.length;
  }
  return sent;
}

// one row from the cloud into the local table
async function applyRow(d, r) {
  const t = r.tbl;
  if (!FK[t]) return;
  const local = await d.getFirstAsync(`SELECT * FROM ${t} WHERE uid=?`, [r.uid]);
  if (r.deleted) {
    if (local) await d.runAsync(`DELETE FROM ${t} WHERE id=?`, [local.id]);
    return;
  }
  if (local && local.updated_at === r.updated_at) return; // already have it
  if (local && local.dirty && local.updated_at > r.updated_at) return; // this device changed it later: ours is sent next
  const have = await colsOf(d, t);
  const vals = {};
  for (const [c, v] of Object.entries(r.data || {})) if (have.includes(c) && !SKIP.includes(c) && !(LOCAL_ONLY[t] || []).includes(c)) vals[c] = v;
  const fixes = [];
  for (const [c, pt] of Object.entries(FK[t])) {
    if (!(c in vals)) continue;
    const ref = vals[c];
    vals[c] = await idOf(d, pt, ref);
    if (ref && vals[c] == null) fixes.push([c, ref]); // parent not here yet: linked later
  }
  const cols = Object.keys(vals);
  const update = async id => d.runAsync(`UPDATE ${t} SET ${[...cols.map(c => `${c}=?`), 'uid=?', 'updated_at=?', 'dirty=0'].join(',')} WHERE id=?`,
    [...cols.map(c => vals[c]), r.uid, r.updated_at, id]);
  if (local) await update(local.id);
  else {
    // the same thing already here under another uid (starting lists, a customer added on two devices): take the cloud's uid
    const nk = NATURAL[t];
    const twin = nk && nk.every(c => vals[c] != null && vals[c] !== '')
      ? await d.getFirstAsync(`SELECT id FROM ${t} WHERE ${nk.map(c => `${c}=?`).join(' AND ')}`, nk.map(c => vals[c])) : null;
    if (twin) await update(twin.id);
    else {
      await d.runAsync(`INSERT INTO ${t}(${[...cols, 'uid', 'updated_at', 'dirty'].join(',')}) VALUES(${[...cols, 1, 2, 3].map(() => '?').join(',')})`,
        [...cols.map(c => vals[c]), r.uid, r.updated_at, 0]);
    }
  }
  for (const [c, ref] of fixes) await d.runAsync('INSERT INTO sync_fkfix(tbl, uid, col, ref_uid) VALUES(?,?,?,?)', [t, r.uid, c, ref]);
}

// links whose parent arrived later
async function resolveLinks(d) {
  for (const f of await d.getAllAsync('SELECT * FROM sync_fkfix')) {
    const id = await idOf(d, FK[f.tbl][f.col], f.ref_uid);
    if (id == null) continue;
    await d.runAsync(`UPDATE ${f.tbl} SET ${f.col}=? WHERE uid=?`, [id, f.uid]);
    await d.runAsync('DELETE FROM sync_fkfix WHERE id=?', [f.id]);
  }
}

// ---- pull: everything changed in the cloud since the last pull (2 minutes of overlap; applying twice is harmless) ----
export async function pull(d, remote, limit = 500) {
  let since = await kvGet(d, 'sync_last_pull');
  const from = since ? new Date(new Date(since).getTime() - 120000).toISOString() : '1970-01-01T00:00:00Z';
  let cursor = from, got = 0, max = since;
  for (;;) {
    const rows = await remote.pullRows(cursor, limit);
    if (!rows.length) break;
    // parents before children inside the batch
    const sorted = [...rows].sort((a, b) => ORDER.indexOf(a.tbl) - ORDER.indexOf(b.tbl));
    await applying(d, async () => {
      for (const r of sorted) {
        try { await applyRow(d, r); } catch (e) { await kvSet(d, 'sync_last_row_error', `${r.tbl} ${r.uid}: ${e.message || e}`); }
      }
      await resolveLinks(d);
    });
    got += rows.length;
    cursor = rows[rows.length - 1].server_at;
    if (!max || cursor > max) max = cursor;
    if (rows.length < limit) break;
  }
  if (max) await kvSet(d, 'sync_last_pull', max);
  return got;
}

// A new device whose only shop is the untouched starting shop ("My Mobile Shop", no GSTIN, nothing linked to it)
// drops it once the cloud's shops have arrived, so it is not sent as an extra shop.
async function dropStarterShop(d) {
  const shops = await d.getAllAsync('SELECT * FROM shops');
  const starter = shops.find(s => s.name === 'My Mobile Shop' && !s.gstin && s.dirty);
  if (!starter || shops.length < 2) return;
  const used = await d.getFirstAsync(
    'SELECT (SELECT COUNT(*) FROM inventory WHERE shop_id=?) + (SELECT COUNT(*) FROM invoices WHERE shop_id=?) + (SELECT COUNT(*) FROM purchases WHERE shop_id=?) n',
    [starter.id, starter.id, starter.id]);
  if (used.n) return;
  await applying(d, () => d.runAsync('DELETE FROM shops WHERE id=?', [starter.id]));
  if (starter.active) await d.runAsync('UPDATE shops SET active=1 WHERE id=(SELECT MIN(id) FROM shops)');
}

// One full sync. A device's first sync pulls first (so the starting lists and the cloud's rows are matched), then pushes.
export async function syncOnce(d, remote) {
  const first = !(await kvGet(d, 'sync_last_pull'));
  let pulled = 0, pushed = 0;
  if (first) { pulled += await pull(d, remote); await dropStarterShop(d); }
  pushed += await push(d, remote);
  pulled += await pull(d, remote);
  await kvSet(d, 'sync_last_ok', new Date().toISOString());
  return { pushed, pulled };
}
