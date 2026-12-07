// Two "devices" (phone + PC) with their own SQLite databases sync through a fake cloud that behaves like
// Supabase's sync_rows table (newest change wins, server time for pulling). Run: node scripts/test-sync.mjs
import { DatabaseSync } from 'node:sqlite';
import { installSync, syncOnce, pendingCount } from '../src/syncCore.js';

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};

// the app's db wrapper, on node:sqlite
const wrap = raw => ({
  // split on ";" like the app's op-sqlite wrapper (src/db.js), so SQL that breaks there breaks here too
  execAsync: async sql => { for (const q of sql.split(';').map(x => x.trim()).filter(Boolean)) raw.exec(q); },
  getAllAsync: async (sql, p = []) => raw.prepare(sql).all(...p),
  getFirstAsync: async (sql, p = []) => raw.prepare(sql).get(...p) ?? null,
  runAsync: async (sql, p = []) => { const r = raw.prepare(sql).run(...p); return { lastInsertRowId: Number(r.lastInsertRowid), changes: r.changes }; },
  withTransactionAsync: async fn => { raw.exec('BEGIN'); try { await fn(); raw.exec('COMMIT'); } catch (e) { raw.exec('ROLLBACK'); throw e; } },
});

async function device() {
  const d = wrap(new DatabaseSync(':memory:'));
  await d.execAsync(`
    CREATE TABLE shops(id INTEGER PRIMARY KEY, name TEXT, gstin TEXT, prefix TEXT, last_seq INTEGER DEFAULT 0, active INTEGER DEFAULT 0);
    CREATE TABLE customers(id INTEGER PRIMARY KEY, name TEXT, mobile TEXT UNIQUE);
    CREATE TABLE brands(id INTEGER PRIMARY KEY, brand TEXT UNIQUE, manufacturer TEXT);
    CREATE TABLE products(id INTEGER PRIMARY KEY, ean TEXT, model TEXT, hsn TEXT);
    CREATE TABLE inventory(id INTEGER PRIMARY KEY, name TEXT, imei TEXT, qty INTEGER, status TEXT, shop_id INTEGER, product_id INTEGER);
    CREATE UNIQUE INDEX ux_imei ON inventory(imei) WHERE imei IS NOT NULL AND imei <> '';
    CREATE TABLE invoices(id INTEGER PRIMARY KEY, number TEXT, shop_id INTEGER, customer_id INTEGER, total REAL);
    CREATE TABLE invoice_lines(id INTEGER PRIMARY KEY, invoice_id INTEGER, inventory_id INTEGER, qty INTEGER);
    CREATE TABLE purchases(id INTEGER PRIMARY KEY, shop_id INTEGER, invoice_no TEXT);
    CREATE TABLE transfers(id INTEGER PRIMARY KEY, number TEXT, from_shop INTEGER, to_shop INTEGER, reverses_id INTEGER)`);
  // the starting lists every device creates on its own
  await d.runAsync("INSERT INTO brands(brand, manufacturer) VALUES('Samsung','Samsung Electronics'),('Oppo','Oppo')");
  await installSync(d);
  return d;
}

// fake Supabase: sync_rows with "newest updated_at wins" and a server clock
function cloud() {
  const rows = new Map();
  let clock = Date.parse('2026-12-07T00:00:00Z');
  return {
    rows,
    remote: {
      pushRows: async list => {
        for (const r of list) {
          const k = `${r.tbl}|${r.uid}`, old = rows.get(k);
          if (old && old.updated_at > r.updated_at) continue;
          rows.set(k, { ...r, data: JSON.parse(JSON.stringify(r.data)), server_at: new Date(clock += 10).toISOString() });
        }
      },
      pullRows: async (since, limit) => [...rows.values()].filter(r => r.server_at > since).sort((a, b) => (a.server_at < b.server_at ? -1 : 1)).slice(0, limit),
    },
  };
}
const tick = () => new Promise(r => setTimeout(r, 5)); // distinct updated_at times

const c = cloud();
const A = await device(), B = await device();

// device A: a shop, a customer, a phone in stock, a bill for it
await A.runAsync("INSERT INTO shops(name, gstin, prefix, last_seq, active) VALUES('Sree Velan Mobiles','33BZOPB2536E2ZP','INV',1,1)");
await A.runAsync("INSERT INTO customers(name, mobile) VALUES('Ravi','9876543210')");
await A.runAsync("INSERT INTO inventory(name, imei, qty, status, shop_id) VALUES('OPPO F35','869862081222351',1,'sold',1)");
await A.runAsync("INSERT INTO invoices(number, shop_id, customer_id, total) VALUES('INV/26-27/0001',1,1,37499)");
await A.runAsync('INSERT INTO invoice_lines(invoice_id, inventory_id, qty) VALUES(1,1,1)');
eq('A: every new row waits to be sent (+2 starting brands)', await pendingCount(A), 7);

const ra = await syncOnce(A, c.remote);
eq('A: first sync sent 7 rows', ra.pushed, 7);
eq('A: nothing left to send', await pendingCount(A), 0);

// device B (new): its starting shop and its own copy of the starting brands
await B.runAsync("INSERT INTO shops(name, gstin, prefix, active) VALUES('My Mobile Shop','','INV',1)");
await installSync(B);
const rb = await syncOnce(B, c.remote);
eq('B: got the cloud rows', rb.pulled >= 7, true);
eq('B: starting shop dropped, the real shop kept', (await B.getAllAsync('SELECT name FROM shops')).map(r => r.name), ['Sree Velan Mobiles']);
eq('B: billing shop set on this device', (await B.getFirstAsync('SELECT active FROM shops')).active, 1);
eq('B: brands not doubled', (await B.getFirstAsync('SELECT COUNT(*) n FROM brands')).n, 2);
eq('B: brand uids match A', (await B.getFirstAsync("SELECT uid FROM brands WHERE brand='Samsung'")).uid, (await A.getFirstAsync("SELECT uid FROM brands WHERE brand='Samsung'")).uid);
const inv = await B.getFirstAsync('SELECT i.number, s.name AS shop, c.name AS cust FROM invoices i JOIN shops s ON s.id=i.shop_id JOIN customers c ON c.id=i.customer_id');
eq('B: the bill points to the right shop and customer', inv, { number: 'INV/26-27/0001', shop: 'Sree Velan Mobiles', cust: 'Ravi' });
const line = await B.getFirstAsync('SELECT inv.imei FROM invoice_lines l JOIN inventory inv ON inv.id=l.inventory_id');
eq('B: the bill line points to the sold phone', line && line.imei, '869862081222351');
eq('B: local-only column not taken from the cloud (last_seq)', (await B.getFirstAsync('SELECT last_seq FROM shops')).last_seq, 0);
eq('B: nothing to send back', await pendingCount(B), 0);

// B adds stock; A gets it
await tick();
await B.runAsync("INSERT INTO inventory(name, imei, qty, status, shop_id) VALUES('Moto G37','358750989398019',1,'in_stock',(SELECT id FROM shops))");
await syncOnce(B, c.remote); await syncOnce(A, c.remote);
eq('A: stock added on B arrives', (await A.getFirstAsync("SELECT status FROM inventory WHERE imei='358750989398019'"))?.status, 'in_stock');

// both change the same customer: the later change wins on both
await tick(); await A.runAsync("UPDATE customers SET name='Ravi K' WHERE mobile='9876543210'");
await tick(); await B.runAsync("UPDATE customers SET name='Ravi Kumar' WHERE mobile='9876543210'");
await syncOnce(A, c.remote); await syncOnce(B, c.remote); await syncOnce(A, c.remote);
eq('later change wins on A', (await A.getFirstAsync('SELECT name FROM customers')).name, 'Ravi Kumar');
eq('later change wins on B', (await B.getFirstAsync('SELECT name FROM customers')).name, 'Ravi Kumar');

// a delete travels
await tick(); await A.runAsync("DELETE FROM inventory WHERE imei='358750989398019'");
await syncOnce(A, c.remote); await syncOnce(B, c.remote);
eq('delete on A removes it on B', (await B.getFirstAsync("SELECT COUNT(*) n FROM inventory WHERE imei='358750989398019'")).n, 0);

// a reversal that arrives in the same batch as the transfer it undoes keeps its link
await tick();
await A.runAsync("INSERT INTO transfers(number, from_shop, to_shop) VALUES('ST/26-27/0001',1,1)");
await A.runAsync("INSERT INTO transfers(number, from_shop, to_shop, reverses_id) VALUES('ST/26-27/0002',1,1,1)");
await syncOnce(A, c.remote); await syncOnce(B, c.remote);
const rev = await B.getFirstAsync("SELECT o.number FROM transfers t JOIN transfers o ON o.id=t.reverses_id WHERE t.number='ST/26-27/0002'");
eq('reversal link kept on B', rev && rev.number, 'ST/26-27/0001');

console.log(fails ? `\n${fails} test(s) FAILED` : '\nAll sync tests passed');
process.exit(fails ? 1 : 0);
