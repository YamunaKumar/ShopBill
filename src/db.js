import { open } from '@op-engineering/op-sqlite';
import { calc } from './invoice';

// Thin wrapper over op-sqlite so the rest of the app can use simple async helpers.
const wrap = raw => ({
  execAsync: async sql => { for (const q of sql.split(';').map(x => x.trim()).filter(Boolean)) await raw.execute(q); },
  getAllAsync: async (sql, p = []) => (await raw.execute(sql, p)).rows,
  getFirstAsync: async (sql, p = []) => (await raw.execute(sql, p)).rows[0] ?? null,
  runAsync: async (sql, p = []) => { const r = await raw.execute(sql, p); return { lastInsertRowId: r.insertId, changes: r.rowsAffected }; },
  withTransactionAsync: fn => raw.transaction(async () => { await fn(); }),
});

let _ready;
export const db = () => (_ready = _ready || init());

async function init() {
  const d = wrap(open({ name: 'shopbill.db' }));
  await d.execAsync(`
    CREATE TABLE IF NOT EXISTS shops(id INTEGER PRIMARY KEY, name TEXT, address TEXT, phone TEXT, gstin TEXT,
      state_code TEXT, prefix TEXT, terms TEXT, last_seq INTEGER DEFAULT 0, active INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS inventory(id INTEGER PRIMARY KEY, name TEXT, hsn TEXT, gst_rate REAL, imei TEXT,
      serial TEXT, cost REAL, price REAL, qty INTEGER, status TEXT DEFAULT 'in_stock', added_on TEXT,
      brand TEXT, color TEXT, exp_date TEXT, mrp REAL, imei2 TEXT, shop_id INTEGER, ram TEXT, storage TEXT, category TEXT DEFAULT 'phone', subcategory TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_imei ON inventory(imei) WHERE imei IS NOT NULL AND imei <> '';
    CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, name TEXT, mobile TEXT UNIQUE, address TEXT, gstin TEXT);
    CREATE TABLE IF NOT EXISTS invoices(id INTEGER PRIMARY KEY, number TEXT, date TEXT, shop_id INTEGER, customer_id INTEGER,
      gross REAL, discount REAL, taxable REAL, cgst REAL, sgst REAL, igst REAL, round_off REAL, total REAL,
      pay_mode TEXT, inter_state INTEGER, shop_json TEXT, customer_json TEXT);
    CREATE TABLE IF NOT EXISTS invoice_lines(id INTEGER PRIMARY KEY, invoice_id INTEGER, inventory_id INTEGER, name TEXT,
      imei TEXT, serial TEXT, hsn TEXT, gst_rate REAL, qty INTEGER, price REAL, imei2 TEXT);
  `);
  const n = await d.getFirstAsync('SELECT COUNT(*) c FROM shops');
  if (!n.c) await d.runAsync(
    "INSERT INTO shops(name,address,phone,gstin,state_code,prefix,terms,active) VALUES('My Mobile Shop','','','','33','INV','Goods once sold will not be taken back. Warranty as per manufacturer terms.',1)");
  // Upgrade older databases (columns added in later versions), then backfill and index.
  const addCols = async (table, wanted) => {
    const have = (await d.getAllAsync(`PRAGMA table_info(${table})`)).map(c => c.name);
    for (const [name, type] of wanted) if (!have.includes(name)) await d.execAsync(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  };
  await addCols('inventory', [['brand', 'TEXT'], ['color', 'TEXT'], ['exp_date', 'TEXT'], ['mrp', 'REAL'], ['imei2', 'TEXT'], ['shop_id', 'INTEGER'], ['ram', 'TEXT'], ['storage', 'TEXT'], ['category', 'TEXT'], ['subcategory', 'TEXT']]);
  await addCols('invoice_lines', [['imei2', 'TEXT']]);
  await d.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS ux_imei2 ON inventory(imei2) WHERE imei2 IS NOT NULL AND imei2 <> ''");
  // stock added before categories existed is phones
  await d.runAsync("UPDATE inventory SET category='phone' WHERE category IS NULL OR category=''");
  // stock added before shops were recorded belongs to the default shop
  await d.runAsync(
    'UPDATE inventory SET shop_id=COALESCE((SELECT id FROM shops WHERE active=1 ORDER BY id LIMIT 1),(SELECT MIN(id) FROM shops)) WHERE shop_id IS NULL');
  return d;
}

// The shop used for billing is the one marked "Use this shop for billing".
// If none is marked, the first shop that was added becomes the billing shop.
export async function ensureActiveShop() {
  const d = await db();
  const a = await d.getFirstAsync('SELECT id FROM shops WHERE active=1');
  if (!a) await d.runAsync('UPDATE shops SET active=1 WHERE id=(SELECT MIN(id) FROM shops)');
}
export const activeShop = async () => {
  await ensureActiveShop();
  return (await db()).getFirstAsync('SELECT * FROM shops WHERE active=1 ORDER BY id LIMIT 1');
};
export const allShops = async () => {
  await ensureActiveShop();
  return (await db()).getAllAsync('SELECT * FROM shops ORDER BY id');
};

export function fyOf(d = new Date()) {
  const y = d.getFullYear() % 100, m = d.getMonth();
  const a = m >= 3 ? y : y - 1;
  return `${String(a).padStart(2, '0')}-${String(a + 1).padStart(2, '0')}`;
}

// lines: [{inv, qty, price}]; customer: {name,mobile,address,gstin}
export async function createInvoice({ shop: shopArg, customer, lines, discountType, discountVal, interState, payMode }) {
  const d = await db();
  let id;
  await d.withTransactionAsync(async () => {
    const shop = await d.getFirstAsync('SELECT * FROM shops WHERE id=?', [shopArg.id]);
    // stock re-check inside the transaction
    for (const l of lines) {
      const row = await d.getFirstAsync('SELECT qty,status FROM inventory WHERE id=?', [l.inv.id]);
      if (!row || row.status !== 'in_stock' || row.qty < l.qty) throw new Error(`${l.inv.name} is no longer in stock`);
    }
    const c = await d.getFirstAsync('SELECT id FROM customers WHERE mobile=?', [customer.mobile]);
    let cid;
    if (c) {
      cid = c.id;
      await d.runAsync('UPDATE customers SET name=?,address=?,gstin=? WHERE id=?', [customer.name, customer.address, customer.gstin, cid]);
    } else {
      const r = await d.runAsync('INSERT INTO customers(name,mobile,address,gstin) VALUES(?,?,?,?)',
        [customer.name, customer.mobile, customer.address, customer.gstin]);
      cid = r.lastInsertRowId;
    }
    const t = calc(lines.map(l => ({ ...l.inv, qty: l.qty, price: l.price, gst_rate: l.inv.gst_rate })), discountType, discountVal, interState);
    const seq = shop.last_seq + 1;
    await d.runAsync('UPDATE shops SET last_seq=? WHERE id=?', [seq, shop.id]);
    const number = `${shop.prefix || 'INV'}/${fyOf()}/${String(seq).padStart(4, '0')}`;
    const r = await d.runAsync(
      `INSERT INTO invoices(number,date,shop_id,customer_id,gross,discount,taxable,cgst,sgst,igst,round_off,total,pay_mode,inter_state,shop_json,customer_json)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [number, new Date().toISOString(), shop.id, cid, t.gross, t.disc, t.taxable, t.cgst, t.sgst, t.igst, t.roundOff, t.total,
       payMode, interState ? 1 : 0, JSON.stringify(shop), JSON.stringify(customer)]);
    id = r.lastInsertRowId;
    for (const l of lines) {
      await d.runAsync(
        'INSERT INTO invoice_lines(invoice_id,inventory_id,name,imei,serial,hsn,gst_rate,qty,price,imei2) VALUES(?,?,?,?,?,?,?,?,?,?)',
        [id, l.inv.id, l.inv.name, l.inv.imei, l.inv.serial, l.inv.hsn, l.inv.gst_rate, l.qty, l.price, l.inv.imei2 ?? null]);
      await d.runAsync(
        "UPDATE inventory SET qty=qty-?, status=CASE WHEN qty-?<=0 THEN 'sold' ELSE 'in_stock' END WHERE id=?", [l.qty, l.qty, l.inv.id]);
    }
  });
  return id;
}
