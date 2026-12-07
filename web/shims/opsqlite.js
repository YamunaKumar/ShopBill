// Browser stand-in for @op-engineering/op-sqlite: the same SQLite (sql.js, WebAssembly) kept in the browser's
// IndexedDB. src/db.js uses it unchanged: open({name}) -> { execute(sql, params), transaction(fn) }.
// The whole database is saved shortly after every change and when the page is hidden or closed.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';

const IDB = 'shopbill', STORE = 'files';

const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open(IDB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const idbGet = async key => {
  const d = await idb();
  return new Promise((res, rej) => {
    const r = d.transaction(STORE).objectStore(STORE).get(key);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
};
const idbPut = async (key, val) => {
  const d = await idb();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put(val, key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
};

// Only one tab may use the database (two tabs would overwrite each other's changes).
let tab = null;
export const oneTab = () => tab || (tab = new Promise(res => {
  if (!navigator.locks) return res(true);
  navigator.locks.request('shopbill-db', { ifAvailable: true }, lock => {
    res(!!lock);
    return lock ? new Promise(() => {}) : null; // keep the lock while the page is open
  });
}));

const clean = p => (p || []).map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const WRITE = /^\s*(insert|update|delete|replace|create|drop|alter|begin|commit|rollback|pragma\s+\w+\s*=)/i;

export function open({ name }) {
  let sql = null, timer = null, inTx = 0, txQueue = Promise.resolve();

  const save = () => idbPut(name, sql.export()).catch(e => console.error('ShopBill: saving failed', e));
  const saveSoon = () => { clearTimeout(timer); timer = setTimeout(() => { if (!inTx) save(); else saveSoon(); }, 400); };

  const ready = (async () => {
    if (!(await oneTab())) throw new Error('ShopBill is already open in another tab or window. Close this one and use the other.');
    const SQL = await initSqlJs({ locateFile: () => wasmUrl });
    const bytes = await idbGet(name);
    sql = bytes ? new SQL.Database(new Uint8Array(bytes)) : new SQL.Database();
    sql.exec('PRAGMA foreign_keys = OFF');
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // ask the browser not to clear it
    const flush = () => { if (timer) { clearTimeout(timer); timer = null; save(); } };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    window.addEventListener('pagehide', flush);
  })();

  const run = (q, params) => {
    const st = sql.prepare(q);
    const rows = [];
    try {
      st.bind(clean(params));
      while (st.step()) rows.push(st.getAsObject());
    } finally { st.free(); }
    const changes = sql.getRowsModified();
    let insertId;
    if (/^\s*(insert|replace)/i.test(q)) insertId = sql.exec('SELECT last_insert_rowid()')[0].values[0][0];
    if (WRITE.test(q)) saveSoon();
    return { rows, insertId, rowsAffected: changes };
  };

  return {
    execute: async (q, params) => { await ready; return run(q, params); },
    // one transaction at a time; a failure undoes everything in it
    transaction: fn => {
      const job = txQueue.then(async () => {
        await ready;
        inTx++;
        run('BEGIN');
        try { await fn({ execute: async (q, p) => run(q, p) }); run('COMMIT'); }
        catch (e) { try { run('ROLLBACK'); } catch (_) {} throw e; }
        finally { inTx--; saveSoon(); }
      });
      txQueue = job.catch(() => {});
      return job;
    },
    close: () => {},
  };
}
