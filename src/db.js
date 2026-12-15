import { HSN_SEED, BRAND_SEED } from './seed';
import { open } from '@op-engineering/op-sqlite';
import { calc } from './invoice';
import { isUnit, isUnitItem } from './catalog';
import { installSync } from './syncCore';
import { cloudConfig, cloudNumber, kickSync, syncNow } from './sync';

// Immediate sync (Yamuna, 2026-12-12): every change to the shop data (insert / update / delete) starts a sync
// 0.3 s later (one bill with all its lines = one sync). Device-only tables (kv, sync bookkeeping) do not count.
// The sync's own writes use `d.quiet`, so a sync never starts another one by itself.
const WRITE = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;
const LOCAL_ONLY = /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+(kv|sync_ctl|sync_deleted|sync_fkfix)\b/i;
const isDataChange = sql => WRITE.test(sql) && !LOCAL_ONLY.test(sql);

// Thin wrapper over op-sqlite so the rest of the app can use simple async helpers.
// changed(): called after a write to the shop data (null = quiet, for the sync itself)
const wrap = (raw, changed) => {
  const note = sql => { if (changed && isDataChange(sql)) changed(); };
  return {
    execAsync: async sql => { for (const q of sql.split(';').map(x => x.trim()).filter(Boolean)) { await raw.execute(q); note(q); } },
    getAllAsync: async (sql, p = []) => (await raw.execute(sql, p)).rows,
    getFirstAsync: async (sql, p = []) => (await raw.execute(sql, p)).rows[0] ?? null,
    runAsync: async (sql, p = []) => { const r = await raw.execute(sql, p); note(sql); return { lastInsertRowId: r.insertId, changes: r.rowsAffected }; },
    withTransactionAsync: fn => raw.transaction(async () => { await fn(); }),
  };
};

let _ready;
export const db = () => (_ready = _ready || init());

async function init() {
  const raw = open({ name: 'shopbill.db' });
  const d = wrap(raw, () => kickSync(300));
  d.quiet = wrap(raw, null);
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
    CREATE TABLE IF NOT EXISTS hsn_master(id INTEGER PRIMARY KEY, item_type TEXT UNIQUE, category TEXT, hsn4 TEXT, hsn_detail TEXT, gst_rate REAL, notes TEXT);
    CREATE TABLE IF NOT EXISTS brands(id INTEGER PRIMARY KEY, brand TEXT UNIQUE, manufacturer TEXT, country TEXT, category TEXT);
    CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, ean TEXT, article_no TEXT, model TEXT, category TEXT, subcategory TEXT, brand TEXT,
      manufacturer TEXT, hsn TEXT, gst_rate REAL, ram TEXT, storage TEXT, color TEXT, created_on TEXT);
    CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY, name TEXT, gstin TEXT UNIQUE, address TEXT, phone TEXT, state_code TEXT);
    CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, shop_id INTEGER, supplier_id INTEGER, invoice_no TEXT, irn TEXT,
      purchase_date TEXT, gross REAL, taxable REAL, cgst REAL, sgst REAL, igst REAL, round_off REAL, total REAL, inter_state INTEGER,
      created_on TEXT, UNIQUE(supplier_id, invoice_no));
    CREATE TABLE IF NOT EXISTS purchase_lines(id INTEGER PRIMARY KEY, purchase_id INTEGER, inventory_id INTEGER, name TEXT, category TEXT,
      subcategory TEXT, hsn TEXT, gst_rate REAL, qty INTEGER, rate REAL, imei TEXT, imei2 TEXT);
    CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, fields TEXT, created_on TEXT);
    CREATE TABLE IF NOT EXISTS transfers(id INTEGER PRIMARY KEY, number TEXT UNIQUE, from_shop INTEGER, to_shop INTEGER, transfer_date TEXT,
      remarks TEXT, status TEXT, reverses_id INTEGER, created_on TEXT);
    CREATE TABLE IF NOT EXISTS transfer_lines(id INTEGER PRIMARY KEY, transfer_id INTEGER, from_inv_id INTEGER, to_inv_id INTEGER, product_id INTEGER,
      name TEXT, category TEXT, subcategory TEXT, qty INTEGER, cost REAL, imei TEXT, imei2 TEXT, serial TEXT);
    CREATE TABLE IF NOT EXISTS subcats(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, created_on TEXT);
    CREATE TABLE IF NOT EXISTS fees(id INTEGER PRIMARY KEY, name TEXT, hsn TEXT, match TEXT, created_on TEXT);
    CREATE TABLE IF NOT EXISTS activity_log(id INTEGER PRIMARY KEY, at TEXT, user TEXT, ui TEXT, action TEXT);
  `);
  const n = await d.getFirstAsync('SELECT COUNT(*) c FROM shops');
  if (!n.c) await d.runAsync(
    "INSERT INTO shops(name,address,phone,gstin,state_code,prefix,terms,active) VALUES('My Mobile Shop','','','','33','INV','Goods once sold will not be taken back. Warranty as per manufacturer terms.',1)");
  // Upgrade older databases (columns added in later versions), then backfill and index.
  const addCols = async (table, wanted) => {
    const have = (await d.getAllAsync(`PRAGMA table_info(${table})`)).map(c => c.name);
    for (const [name, type] of wanted) if (!have.includes(name)) await d.execAsync(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  };
  await addCols('inventory', [['brand', 'TEXT'], ['color', 'TEXT'], ['exp_date', 'TEXT'], ['mrp', 'REAL'], ['imei2', 'TEXT'], ['shop_id', 'INTEGER'], ['ram', 'TEXT'], ['storage', 'TEXT'], ['category', 'TEXT'], ['subcategory', 'TEXT'], ['purchase_date', 'TEXT'], ['product_id', 'INTEGER'], ['inch', 'TEXT']]);
  await addCols('invoice_lines', [['imei2', 'TEXT']]);
  await addCols('purchase_lines', [['disc', 'REAL']]);
  // A product is one HSN + one barcode (EAN / Article No.). Older databases had the barcode alone as the unique key:
  // rebuild that table once (same ids, so stock keeps its link to the product), then index HSN + EAN as unique.
  const pSql = (await d.getFirstAsync("SELECT sql FROM sqlite_master WHERE type='table' AND name='products'"))?.sql || '';
  if (/ean\s+TEXT\s+UNIQUE/i.test(pSql)) {
    await d.withTransactionAsync(async () => {
      await d.execAsync(`CREATE TABLE products_new(id INTEGER PRIMARY KEY, ean TEXT, article_no TEXT, model TEXT, category TEXT, subcategory TEXT,
        brand TEXT, manufacturer TEXT, hsn TEXT, gst_rate REAL, ram TEXT, storage TEXT, color TEXT, created_on TEXT)`);
      await d.execAsync(`INSERT INTO products_new(id,ean,model,category,subcategory,brand,manufacturer,hsn,gst_rate,ram,storage,color,created_on)
        SELECT id,ean,model,category,subcategory,brand,manufacturer,hsn,gst_rate,ram,storage,color,created_on FROM products`);
      await d.execAsync('DROP TABLE products');
      await d.execAsync('ALTER TABLE products_new RENAME TO products');
    });
  }
  // invoice_name: the model name as printed on the supplier invoice, when it was renamed (still matches next time)
  await addCols('products', [['article_no', 'TEXT'], ['extra', 'TEXT'], ['invoice_name', 'TEXT']]);
  await d.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS ux_product_hsn_ean ON products(hsn, ean) WHERE ean IS NOT NULL AND ean <> ''");
  // TVs were first saved as accessories of type "TV": they are their own category now
  await d.runAsync("UPDATE inventory SET category='tv', subcategory=NULL WHERE category='accessory' AND subcategory='TV'");
  await d.runAsync("UPDATE products SET category='tv', subcategory=NULL WHERE category='accessory' AND subcategory='TV'");
  await d.runAsync("UPDATE purchase_lines SET category='tv', subcategory=NULL WHERE category='accessory' AND subcategory='TV'");
  await d.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS ux_imei2 ON inventory(imei2) WHERE imei2 IS NOT NULL AND imei2 <> ''");
  // stock added before categories existed is phones
  await d.runAsync("UPDATE inventory SET category='phone' WHERE category IS NULL OR category=''");
  // starting HSN and Brand lists, loaded once
  if (!(await d.getFirstAsync('SELECT COUNT(*) c FROM hsn_master')).c) {
    for (const r of HSN_SEED) await d.runAsync('INSERT INTO hsn_master(item_type,category,hsn4,hsn_detail,gst_rate,notes) VALUES(?,?,?,?,?,?)', r);
  }
  if (!(await d.getFirstAsync('SELECT COUNT(*) c FROM brands')).c) {
    for (const r of BRAND_SEED) await d.runAsync('INSERT INTO brands(brand,manufacturer,country,category) VALUES(?,?,?,?)', r);
  }
  await d.runAsync('UPDATE inventory SET purchase_date=added_on WHERE purchase_date IS NULL');
  // stock added before shops were recorded belongs to the default shop
  await d.runAsync(
    'UPDATE inventory SET shop_id=COALESCE((SELECT id FROM shops WHERE active=1 ORDER BY id LIMIT 1),(SELECT MIN(id) FROM shops)) WHERE shop_id IS NULL');
  // cloud sync: global ids, change tracking triggers (src/syncCore.js)
  await installSync(d);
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
// The highest number of a series already on this device ("INV/26-27/0007" -> 7)
async function localMax(d, sql, params, head) {
  let max = 0;
  for (const r of await d.getAllAsync(sql, params)) {
    const n = parseInt(String(r.number || '').slice(head.length), 10);
    if (n > max) max = n;
  }
  return max;
}

export async function createInvoice({ shop: shopArg, customer, lines, discountType, discountVal, interState, payMode, billDate }) {
  const d = await db();
  // the bill date (Yamuna, 2026-12-15: editable on New bill): that day with the time now; the number's FY follows it
  const when = new Date();
  if (billDate) { const p = new Date(billDate); if (!Number.isNaN(p.getTime())) when.setFullYear(p.getFullYear(), p.getMonth(), p.getDate()); }
  const fy = fyOf(when);
  let id;
  // With cloud sync: first get the other devices' latest sales (a phone sold on the PC is not sold twice), then the
  // number from the cloud series of this shop. Without cloud sync: the shop's own counter on this device.
  let cloudSeq = null;
  if ((await cloudConfig()).url) {
    await syncNow();
    const sh = await d.getFirstAsync('SELECT * FROM shops WHERE id=?', [shopArg.id]);
    const head = `${sh.prefix || 'INV'}/${fy}/`;
    const min = Math.max(sh.last_seq || 0, await localMax(d, 'SELECT number FROM invoices WHERE shop_id=? AND number LIKE ?', [sh.id, `${head}%`], head));
    cloudSeq = await cloudNumber(`INV|${sh.uid}|${sh.prefix || 'INV'}|${fy}`, min);
  }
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
    const seq = cloudSeq ?? shop.last_seq + 1;
    await d.runAsync('UPDATE shops SET last_seq=? WHERE id=?', [Math.max(seq, shop.last_seq || 0), shop.id]);
    const number = `${shop.prefix || 'INV'}/${fy}/${String(seq).padStart(4, '0')}`;
    const r = await d.runAsync(
      `INSERT INTO invoices(number,date,shop_id,customer_id,gross,discount,taxable,cgst,sgst,igst,round_off,total,pay_mode,inter_state,shop_json,customer_json)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [number, when.toISOString(), shop.id, cid, t.gross, t.disc, t.taxable, t.cgst, t.sgst, t.igst, t.roundOff, t.total,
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
  kickSync();
  return id;
}

// ---- Change a saved customer invoice (Yamuna, 2026-12-11): each line's quantity and rate, removed lines, the GST.
// lines: [{ id, qty, price (GST-included unit price), gst_rate }] = the lines kept (a line not listed is removed).
// Stock follows in ONE transaction: a removed line or a lower qty goes back into stock, a higher qty is taken
// from stock (refused when that much is not in stock). The number, date, customer and discount stay the same.
// customer (optional): { name, mobile, address, gstin } = the buyer on this bill, changed. The buyer record is found
// by mobile (or added) and updated like on a new bill; the bill keeps its own copy (customer_json) for printing.
export async function updateInvoice(id, { lines, interState, customer }) {
  const d = await db();
  if (!lines.length) throw new Error('An invoice needs at least one item.');
  await d.withTransactionAsync(async () => {
    const inv = await d.getFirstAsync('SELECT * FROM invoices WHERE id=?', [id]);
    if (!inv) throw new Error('This invoice was not found.');
    if (customer) {
      const c = { name: String(customer.name || '').trim(), mobile: String(customer.mobile || '').trim(),
        address: String(customer.address || '').trim(), gstin: String(customer.gstin || '').trim().toUpperCase() };
      const ex = await d.getFirstAsync('SELECT id FROM customers WHERE mobile=?', [c.mobile]);
      let cid;
      if (ex) {
        cid = ex.id;
        await d.runAsync('UPDATE customers SET name=?,address=?,gstin=? WHERE id=?', [c.name, c.address, c.gstin, cid]);
      } else {
        cid = (await d.runAsync('INSERT INTO customers(name,mobile,address,gstin) VALUES(?,?,?,?)', [c.name, c.mobile, c.address, c.gstin])).lastInsertRowId;
      }
      const old = JSON.parse(inv.customer_json || '{}');
      await d.runAsync('UPDATE invoices SET customer_id=?, customer_json=? WHERE id=?', [cid, JSON.stringify({ ...old, ...c }), id]);
    }
    const old = await d.getAllAsync('SELECT * FROM invoice_lines WHERE invoice_id=?', [id]);
    const keep = new Map(lines.map(l => [l.id, l]));
    for (const o of old) {
      const n = keep.get(o.id);
      const delta = (n ? Math.max(1, parseInt(n.qty, 10) || 1) : 0) - (o.qty || 0); // + more sold, - back to stock
      if (!delta || !o.inventory_id) continue;
      const st = await d.getFirstAsync('SELECT qty, status, name FROM inventory WHERE id=?', [o.inventory_id]);
      if (!st) continue; // the stock item was deleted: only the bill changes
      if (delta > 0 && (st.status !== 'in_stock' || (st.qty || 0) < delta)) {
        throw new Error(`Only ${st.status === 'in_stock' ? st.qty || 0 : 0} more of "${st.name}" in stock.`);
      }
      const left = (st.status === 'in_stock' ? st.qty || 0 : 0) - delta;
      await d.runAsync("UPDATE inventory SET qty=?, status=CASE WHEN ?<=0 THEN 'sold' ELSE 'in_stock' END WHERE id=?", [Math.max(0, left), left, o.inventory_id]);
    }
    for (const o of old) {
      const n = keep.get(o.id);
      if (!n) await d.runAsync('DELETE FROM invoice_lines WHERE id=?', [o.id]);
      else await d.runAsync('UPDATE invoice_lines SET qty=?, price=?, gst_rate=? WHERE id=?',
        [Math.max(1, parseInt(n.qty, 10) || 1), Number(n.price) || 0, Number(n.gst_rate) || 0, o.id]);
    }
    // totals again, with the bill's discount (kept as the same amount, at most the new gross)
    const now = await d.getAllAsync('SELECT * FROM invoice_lines WHERE invoice_id=?', [id]);
    const t = calc(now.map(l => ({ ...l, qty: l.qty, price: l.price, gst_rate: l.gst_rate })), 'Rs', inv.discount || 0, interState);
    await d.runAsync('UPDATE invoices SET gross=?,discount=?,taxable=?,cgst=?,sgst=?,igst=?,round_off=?,total=?,inter_state=? WHERE id=?',
      [t.gross, t.disc, t.taxable, t.cgst, t.sgst, t.igst, t.roundOff, t.total, interState ? 1 : 0, id]);
  });
  kickSync();
}

// ---- Delete a whole customer invoice (Yamuna, 2026-12-11): its lines go back into stock, then the bill and its
// lines are removed, in ONE transaction. Its number is not given out again (a gap in the series).
export async function deleteInvoice(id) {
  const d = await db();
  await d.withTransactionAsync(async () => {
    const lines = await d.getAllAsync('SELECT inventory_id, qty FROM invoice_lines WHERE invoice_id=?', [id]);
    for (const l of lines) {
      if (!l.inventory_id) continue;
      const st = await d.getFirstAsync('SELECT qty, status FROM inventory WHERE id=?', [l.inventory_id]);
      if (!st) continue; // the stock item was deleted
      const left = (st.status === 'in_stock' ? st.qty || 0 : 0) + (l.qty || 0);
      await d.runAsync("UPDATE inventory SET qty=?, status='in_stock' WHERE id=?", [left, l.inventory_id]);
    }
    await d.runAsync('DELETE FROM invoice_lines WHERE invoice_id=?', [id]);
    await d.runAsync('DELETE FROM invoices WHERE id=?', [id]);
  });
  kickSync();
}

// ---- IMEI 1 is unique: one phone = one IMEI. The model name is not unique (many phones share it). ----
// The phone already saved with any of these IMEIs (IMEI 1 or 2), with its shop; null when none. exceptId: the item being edited.
export async function findPhoneByImei(ids, exceptId = 0) {
  const list = (ids || []).map(x => String(x || '').trim()).filter(Boolean);
  if (!list.length) return null;
  const ph = list.map(() => '?').join(',');
  return (await db()).getFirstAsync(
    `SELECT i.name, i.imei, i.imei2, i.status, s.name AS shop_name FROM inventory i LEFT JOIN shops s ON s.id=i.shop_id
     WHERE (i.imei IN (${ph}) OR i.imei2 IN (${ph})) AND i.id <> ?`, [...list, ...list, exceptId || 0]);
}
// "Phone already added" message: model name, IMEI 1 (and 2), and where it is
export function phoneAddedText(x) {
  return [`This phone is already added${x.status === 'sold' ? ' (already sold)' : x.shop_name ? ` (in stock at ${x.shop_name})` : ''}.`, '',
    `Model: ${x.name || '-'}`, `IMEI 1: ${x.imei || '-'}`, ...(x.imei2 ? [`IMEI 2: ${x.imei2}`] : [])].join('\n');
}

// A supplier (purchase) invoice. lines: [{category, subcategory, name, brand, color, storage, ram, imei, imei2, serial, hsn, gst_rate, qty, rate, price}]
// rate is the supplier's rate including tax. Every line is added to stock under the shop, with the purchase date on the stock item.
export async function createPurchase({ shop: shopArg, supplier, invoiceNo, irn, purchaseDate, invoiceTotal, lines }) {
  const d = await db();
  let id, number;
  await d.withTransactionAsync(async () => {
    const shop = await d.getFirstAsync('SELECT * FROM shops WHERE id=?', [shopArg.id]);
    if (!shop || !shop.gstin) throw new Error('This shop has no GST number. Add it under Shop first.');
    // the supplier GSTIN is optional (invoice typed by hand): without it the supplier is found by name, saved with
    // no GSTIN, and the purchase counts as same-state (CGST + SGST)
    const g = String(supplier.gstin || '').toUpperCase().trim();
    if (g && g === shop.gstin) throw new Error('The supplier GSTIN is the same as your shop GSTIN.');
    const sc = g ? g.slice(0, 2) : String(shop.gstin).slice(0, 2);
    let sup = g ? await d.getFirstAsync('SELECT id FROM suppliers WHERE gstin=?', [g])
      : await d.getFirstAsync("SELECT id FROM suppliers WHERE COALESCE(gstin,'')='' AND LOWER(TRIM(name))=LOWER(TRIM(?))", [supplier.name]);
    if (sup) {
      await d.runAsync('UPDATE suppliers SET name=?,address=?,phone=?,state_code=? WHERE id=?', [supplier.name, supplier.address, supplier.phone, sc, sup.id]);
    } else {
      sup = { id: (await d.runAsync('INSERT INTO suppliers(name,gstin,address,phone,state_code) VALUES(?,?,?,?,?)', [supplier.name, g || null, supplier.address, supplier.phone, sc])).lastInsertRowId };
    }
    // the invoice number is optional (items typed by hand): an empty one is saved as NULL, which is never a duplicate
    invoiceNo = (invoiceNo || '').trim() || null;
    const dup = invoiceNo && await d.getFirstAsync('SELECT id FROM purchases WHERE supplier_id=? AND invoice_no=?', [sup.id, invoiceNo]);
    if (dup) throw new Error(`Invoice ${invoiceNo} from this supplier is already entered.`);
    const inter = sc !== String(shop.gstin).slice(0, 2);
    let gross = 0, taxable = 0;
    for (const l of lines) {
      const net = l.rate * l.qty - (l.disc || 0); gross += net; taxable += net / (1 + (l.gst_rate || 0) / 100);
    }
    const total = Math.round(gross), tax = gross - taxable;
    const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
    if (invoiceTotal && Math.abs(invoiceTotal - total) > 1) throw new Error(`The lines add up to ₹ ${total}, but the invoice total is ₹ ${invoiceTotal}. Check the rates and quantities.`);
    id = (await d.runAsync(
      `INSERT INTO purchases(shop_id,supplier_id,invoice_no,irn,purchase_date,gross,taxable,cgst,sgst,igst,round_off,total,inter_state,created_on)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [shop.id, sup.id, invoiceNo, irn || null, purchaseDate, r2(gross), r2(taxable), inter ? 0 : r2(tax / 2), inter ? 0 : r2(tax / 2), inter ? r2(tax) : 0,
       r2(total - gross), total, inter ? 1 : 0, new Date().toISOString()])).lastInsertRowId;
    await insertPurchaseLines(d, shop, id, purchaseDate, lines);
  });
  kickSync();
  return id;
}

// The stock rows and purchase_lines of supplier invoice lines (used by createPurchase and addPurchaseItems): a phone's
// IMEI or a serial already in stock is refused. Runs inside the caller's transaction.
async function insertPurchaseLines(d, shop, purchaseId, purchaseDate, lines) {
  for (const l of lines) {
    const phone = l.category === 'phone';
    if (phone) {
      const ids = [l.imei, l.imei2].filter(Boolean);
      if (ids.length) {
        const ph = ids.map(() => '?').join(',');
        const x = await d.getFirstAsync(
          `SELECT i.name, i.imei, i.imei2, i.status, s.name AS shop_name FROM inventory i LEFT JOIN shops s ON s.id=i.shop_id
           WHERE i.imei IN (${ph}) OR i.imei2 IN (${ph})`, [...ids, ...ids]);
        if (x) throw new Error(phoneAddedText(x));
      }
    }
    // a serial number already in stock (re-imported invoice, misread number) is refused
    if (l.serial) {
      const sx = await d.getFirstAsync('SELECT name FROM inventory WHERE serial=?', [l.serial]);
      if (sx) throw new Error(`Serial number ${l.serial} is already in stock ("${sx.name}").`);
    }
    const qty = phone || (l.category === 'tv' && l.serial) ? 1 : l.qty; // a TV without a serial number is counted by qty
    const acc = l.category === 'accessory';
    const pid = l.ean ? await upsertProduct(d, { ean: l.ean, article_no: l.article_no, model: l.name, category: l.category, subcategory: acc ? l.subcategory : null,
      brand: l.brand, manufacturer: l.manufacturer, hsn: l.hsn, gst_rate: l.gst_rate, ram: l.ram, storage: l.storage, color: l.color }) : null;
    const inv = await d.runAsync(
      `INSERT INTO inventory(name,hsn,gst_rate,imei,imei2,serial,cost,price,qty,added_on,purchase_date,brand,color,ram,storage,mrp,shop_id,category,subcategory,product_id,inch)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [l.name, l.hsn, l.gst_rate, phone ? (l.imei || null) : null, phone ? (l.imei2 || null) : null, l.serial || null,
       (l.rate * qty - (l.disc || 0)) / qty, l.price || 0, qty, purchaseDate, purchaseDate, l.brand || null, l.color || null, phone ? (l.ram || null) : null,
       phone ? (l.storage || null) : null, Number(l.mrp) || null, shop.id, l.category, acc ? l.subcategory : null, pid || l.product_id || null, l.category === 'tv' ? (l.inch || null) : null]);
    await d.runAsync(
      'INSERT INTO purchase_lines(purchase_id,inventory_id,name,category,subcategory,hsn,gst_rate,qty,rate,imei,imei2,disc) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      [purchaseId, inv.lastInsertRowId, l.name, l.category, phone ? null : l.subcategory, l.hsn, l.gst_rate, qty, l.rate, phone ? (l.imei || null) : null, phone ? (l.imei2 || null) : null, l.disc || 0]);
  }
}
// A supplier invoice's totals worked out again from its lines (rates include tax), the same way createPurchase does
async function recalcPurchase(d, purchaseId) {
  const pu = await d.getFirstAsync('SELECT inter_state FROM purchases WHERE id=?', [purchaseId]);
  const left = await d.getAllAsync('SELECT qty, rate, disc, gst_rate FROM purchase_lines WHERE purchase_id=?', [purchaseId]);
  let gross = 0, taxable = 0;
  for (const l of left) { const net = (l.rate || 0) * (l.qty || 0) - (l.disc || 0); gross += net; taxable += net / (1 + (l.gst_rate || 0) / 100); }
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const total = Math.round(gross), tax = gross - taxable, inter = !!(pu && pu.inter_state);
  await d.runAsync('UPDATE purchases SET gross=?,taxable=?,cgst=?,sgst=?,igst=?,round_off=?,total=? WHERE id=?',
    [r2(gross), r2(taxable), inter ? 0 : r2(tax / 2), inter ? 0 : r2(tax / 2), inter ? r2(tax) : 0, r2(total - gross), total, purchaseId]);
}
// Add items to a supplier invoice that is already saved (Yamuna, 2026-12-15: + on the saved invoice). The items go
// into stock at the invoice's shop with the invoice's purchase date, and its totals are worked out again; one transaction.
export async function addPurchaseItems(purchaseId, lines) {
  const d = await db();
  if (!(lines || []).length) throw new Error('Add at least one item.');
  await d.withTransactionAsync(async () => {
    const pu = await d.getFirstAsync('SELECT * FROM purchases WHERE id=?', [purchaseId]);
    if (!pu) throw new Error('This supplier invoice was not found. It may have been deleted.');
    const shop = await d.getFirstAsync('SELECT * FROM shops WHERE id=?', [pu.shop_id]);
    if (!shop) throw new Error('The shop of this supplier invoice was not found.');
    await insertPurchaseLines(d, shop, purchaseId, pu.purchase_date, lines);
    await recalcPurchase(d, purchaseId);
  });
  kickSync();
}

// Delete a saved supplier invoice and the stock it added. Refused when any of that stock was sold (or partly sold),
// because a customer invoice points to it.
export async function deletePurchase(id) {
  const d = await db();
  const lines = await d.getAllAsync(
    `SELECT pl.inventory_id, pl.qty AS bought, i.qty AS left, i.status, i.name,
       (SELECT COUNT(*) FROM invoice_lines il WHERE il.inventory_id=pl.inventory_id) AS billed
     FROM purchase_lines pl LEFT JOIN inventory i ON i.id=pl.inventory_id WHERE pl.purchase_id=?`, [id]);
  const sold = lines.find(l => l.billed > 0 || l.status === 'sold' || (l.left !== null && l.left < l.bought));
  if (sold) throw new Error(`"${sold.name}" from this invoice is already sold. An invoice whose stock was sold cannot be deleted.`);
  await d.withTransactionAsync(async () => {
    for (const l of lines) if (l.inventory_id) await d.runAsync('DELETE FROM inventory WHERE id=?', [l.inventory_id]);
    await d.runAsync('DELETE FROM purchase_lines WHERE purchase_id=?', [id]);
    await d.runAsync('DELETE FROM purchases WHERE id=?', [id]);
  });
  kickSync();
  return lines.length;
}

// Delete some products (purchase lines) from a saved supplier invoice (Yamuna, 2026-12-15): their stock goes and
// the invoice totals are worked out again from the lines left. Refused when any of it was sold (or partly sold /
// moved), and when they are all the lines of the invoice (then the whole invoice is deleted with deletePurchase).
export async function deletePurchaseItems(purchaseId, plIds) {
  const d = await db();
  const ids = (plIds || []).map(Number).filter(Boolean);
  if (!ids.length) throw new Error('No item was chosen.');
  const ph = ids.map(() => '?').join(',');
  const lines = await d.getAllAsync(
    `SELECT pl.id, pl.inventory_id, pl.qty AS bought, i.qty AS left, i.status, COALESCE(i.name, pl.name) AS name,
       (SELECT COUNT(*) FROM invoice_lines il WHERE il.inventory_id=pl.inventory_id) AS billed
     FROM purchase_lines pl LEFT JOIN inventory i ON i.id=pl.inventory_id WHERE pl.purchase_id=? AND pl.id IN (${ph})`, [purchaseId, ...ids]);
  if (!lines.length) throw new Error('These items were not found on the invoice.');
  const sold = lines.find(l => l.billed > 0 || l.status === 'sold' || (l.left !== null && l.left < l.bought));
  if (sold) throw new Error(`"${sold.name}" is already sold (or part of it was sold or moved). Sold stock cannot be deleted from the invoice.`);
  const all = (await d.getFirstAsync('SELECT COUNT(*) AS n FROM purchase_lines WHERE purchase_id=?', [purchaseId])).n;
  if (lines.length >= all) throw new Error('These are all the items of the invoice. Delete the whole invoice instead.');
  await d.withTransactionAsync(async () => {
    for (const l of lines) if (l.inventory_id) await d.runAsync('DELETE FROM inventory WHERE id=?', [l.inventory_id]);
    await d.runAsync(`DELETE FROM purchase_lines WHERE purchase_id=? AND id IN (${ph})`, [purchaseId, ...ids]);
    await recalcPurchase(d, purchaseId); // the totals again from the lines left
  });
  kickSync();
  return lines.length;
}

// ---- Product master: one row per HSN + barcode (EAN / Article No.): model, brand, manufacturer, category, GST ----
// By barcode alone (Stock / invoice scan): the most recently added product with that EAN.
export const findProductByEan = async ean => (await db()).getFirstAsync('SELECT * FROM products WHERE ean=? ORDER BY id DESC', [ean]);
export const allProducts = async () => (await db()).getAllAsync('SELECT * FROM products');

// Add a product from the supplier invoice page (an invoice line that is not in the Products list yet).
// Not added twice: the same HSN with the same EAN or Article No. (or, with no barcode, the same model) is the same product.
export async function addProduct(p) {
  const d = await db();
  const ean = (p.ean || '').trim(), art = (p.article_no || '').trim();
  const sub = p.category === 'accessory' ? (p.subcategory || null) : null;
  const extra = p.extra && Object.keys(p.extra).length ? JSON.stringify(p.extra) : null;
  const dup = await d.getFirstAsync(
    `SELECT id FROM products WHERE hsn=? AND ((?<>'' AND ean=?) OR (?<>'' AND article_no=?)
       OR (?='' AND ?='' AND COALESCE(ean,'')='' AND COALESCE(article_no,'')='' AND (model=? OR model=? OR invoice_name=?)))`,
    [p.hsn, ean, ean, art, art, ean, art, p.model, p.invoice_name || p.model, p.invoice_name || p.model]);
  if (dup) {
    await d.runAsync('UPDATE products SET model=?, invoice_name=COALESCE(invoice_name, ?), brand=?, category=?, subcategory=?, color=COALESCE(?, color), extra=COALESCE(?, extra) WHERE id=?',
      [p.model, p.invoice_name && p.invoice_name !== p.model ? p.invoice_name : null, p.brand || null, p.category, sub, p.color || null, extra, dup.id]);
    return dup.id;
  }
  const manufacturer = await findManufacturer(p.brand);
  return (await d.runAsync(
    'INSERT INTO products(ean,article_no,model,invoice_name,category,subcategory,brand,manufacturer,hsn,gst_rate,color,extra,created_on) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [ean || null, art || null, p.model, p.invoice_name && p.invoice_name !== p.model ? p.invoice_name : null, p.category, sub, p.brand || null, manufacturer,
     p.hsn, Number(p.gst_rate) || 0, p.color || null, extra, new Date().toISOString()])).lastInsertRowId;
}

// ---- Categories added by the shop (e.g. Smart Watch), beside Phone, TV and Accessories. Sold by quantity, like
// accessories. fields: the names of the extra details asked for this category (e.g. ["Strap", "Display"]).
export async function allCategories() {
  const rows = await (await db()).getAllAsync('SELECT * FROM categories ORDER BY name');
  return rows.map(r => ({ ...r, fields: r.fields ? JSON.parse(r.fields) : [] }));
}
export async function saveCategory(name, fields) {
  const d = await db();
  const n = name.trim();
  const old = await d.getFirstAsync('SELECT * FROM categories WHERE name=?', [n]);
  const list = [...new Set([...(old && old.fields ? JSON.parse(old.fields) : []), ...fields.map(f => f.trim()).filter(Boolean)])];
  if (old) await d.runAsync('UPDATE categories SET fields=? WHERE id=?', [JSON.stringify(list), old.id]);
  else await d.runAsync('INSERT INTO categories(name,fields,created_on) VALUES(?,?,?)', [n, JSON.stringify(list), new Date().toISOString()]);
  kickSync();
  return old ? old.name : n; // the spelling already saved wins ("smart watch" = "Smart Watch")
}

// ---- Stock transfers between shops. Number ST/FY/0001 (one series for all shops, FY April to March).
// items: [{ id: inventory id, qty }]. Everything happens in ONE transaction: a failure leaves both shops unchanged.
//  - a phone / TV (or all of an accessory line): the stock row itself moves to the other shop;
//  - part of an accessory line: the source qty goes down and the same item in the other shop goes up (or a copy is added).
// reverses: the id of the transfer this one undoes (that transfer becomes 'reversed'). A transfer is never deleted.
export async function createTransfer({ fromShop, toShop, date, remarks, items, reverses = null }) {
  if (!fromShop || !toShop || fromShop === toShop) throw new Error('Choose two different shops.');
  if (!items.length) throw new Error('Choose at least one item.');
  const d = await db();
  // a copied stock line gets its own sync id (uid, updated_at, dirty are filled by the sync triggers)
  const cols = (await d.getAllAsync('PRAGMA table_info(inventory)')).map(c => c.name)
    .filter(c => !['id', 'shop_id', 'qty', 'uid', 'updated_at', 'dirty'].includes(c));
  const fy = fyOf(new Date(date));
  const lastRow = await d.getFirstAsync("SELECT MAX(CAST(substr(number, length(?) + 1) AS INTEGER)) n FROM transfers WHERE number LIKE ? || '%'", [`ST/${fy}/`, `ST/${fy}/`]);
  const localLast = (lastRow && lastRow.n) || 0;
  // with cloud sync the number comes from the cloud series (and the latest stock of the other devices first)
  let cloudSeq = null;
  if ((await cloudConfig()).url) {
    await syncNow();
    cloudSeq = await cloudNumber(`ST|${fy}`, localLast);
  }
  let id, number;
  await d.withTransactionAsync(async () => {
    number = `ST/${fy}/${String(cloudSeq ?? localLast + 1).padStart(4, '0')}`;
    const lines = [];
    for (const it of items) {
      const n = parseInt(it.qty, 10) || 0;
      const r = await d.getFirstAsync('SELECT * FROM inventory WHERE id=?', [it.id]);
      // re-checked inside the transaction: a second tap or a sale in between cannot move stock twice
      if (!r || r.shop_id !== fromShop || r.status !== 'in_stock' || n < 1 || r.qty < n) {
        throw new Error(`${r ? r.name : 'An item'} is no longer available in the From shop (or not that many).`);
      }
      let toId = r.id;
      // the same item already in the other shop (accessories / own categories without IMEI or serial number)
      const loose = !isUnitItem(r) && !r.imei && !r.serial;
      const same = loose ? await d.getFirstAsync(
        `SELECT id FROM inventory WHERE shop_id=? AND status='in_stock' AND name=? AND COALESCE(category,'')=? AND COALESCE(subcategory,'')=?
           AND COALESCE(product_id,0)=? AND COALESCE(cost,0)=? AND COALESCE(price,0)=? AND COALESCE(serial,'')='' AND COALESCE(imei,'')=''`,
        [toShop, r.name, r.category || '', r.subcategory || '', r.product_id || 0, r.cost || 0, r.price || 0]) : null;
      // a line made by an earlier transfer (not on any supplier invoice or bill) goes back into that item instead of staying a second line
      const onlyTransfer = same && n === r.qty
        && !(await d.getFirstAsync('SELECT 1 FROM purchase_lines WHERE inventory_id=? UNION SELECT 1 FROM invoice_lines WHERE inventory_id=?', [r.id, r.id]));
      if (onlyTransfer) {
        await d.runAsync('UPDATE inventory SET qty=qty+? WHERE id=?', [n, same.id]);
        await d.runAsync('DELETE FROM inventory WHERE id=?', [r.id]);
        toId = same.id;
      } else if (n === r.qty) {
        await d.runAsync('UPDATE inventory SET shop_id=? WHERE id=?', [toShop, r.id]);
      } else {
        await d.runAsync('UPDATE inventory SET qty=qty-? WHERE id=?', [n, r.id]);
        if (same) {
          await d.runAsync('UPDATE inventory SET qty=qty+? WHERE id=?', [n, same.id]);
          toId = same.id;
        } else {
          toId = (await d.runAsync(`INSERT INTO inventory(${cols.join(',')},shop_id,qty) SELECT ${cols.join(',')},?,? FROM inventory WHERE id=?`,
            [toShop, n, r.id])).lastInsertRowId;
        }
      }
      lines.push([r.id, toId, r.product_id || null, r.name, r.category || null, r.subcategory || null, n, r.cost || 0, r.imei || null, r.imei2 || null, r.serial || null]);
    }
    id = (await d.runAsync('INSERT INTO transfers(number,from_shop,to_shop,transfer_date,remarks,status,reverses_id,created_on) VALUES(?,?,?,?,?,?,?,?)',
      [number, fromShop, toShop, date, (remarks || '').trim() || null, 'completed', reverses, new Date().toISOString()])).lastInsertRowId;
    for (const l of lines) {
      await d.runAsync('INSERT INTO transfer_lines(transfer_id,from_inv_id,to_inv_id,product_id,name,category,subcategory,qty,cost,imei,imei2,serial) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        [id, ...l]);
    }
    if (reverses) await d.runAsync("UPDATE transfers SET status='reversed' WHERE id=? AND status='completed'", [reverses]);
  });
  kickSync();
  return { id, number };
}

// Delete a shop (Yamuna, 2026-12-11; owner only). Only a shop with nothing in it: no stock, bills, supplier invoices
// or transfers (otherwise those would lose their shop; move the stock to another shop first). The last shop
// cannot go. If it was the billing shop, the first remaining shop with a GST number becomes the billing shop.
export async function deleteShop(id) {
  const d = await db();
  const n = async (sql, args) => (await d.getFirstAsync(sql, args)).n;
  if ((await n('SELECT COUNT(*) n FROM shops')) <= 1) throw new Error('This is your only shop, so it cannot be deleted.');
  const used = [
    [await n("SELECT COALESCE(SUM(qty), 0) n FROM inventory WHERE shop_id=? AND status='in_stock' AND qty > 0", [id]), 'item(s) in stock'],
    [await n('SELECT COUNT(*) n FROM invoices WHERE shop_id=?', [id]), 'customer bill(s)'],
    // its items sold on another shop's bill
    [await n('SELECT COUNT(*) n FROM inventory i WHERE i.shop_id=? AND EXISTS (SELECT 1 FROM invoice_lines l WHERE l.inventory_id = i.id)', [id]), 'sold item(s) on bills'],
    [await n('SELECT COUNT(*) n FROM purchases WHERE shop_id=?', [id]), 'supplier invoice(s)'],
    // stock transfers do NOT block (Yamuna, 2026-12-12): they stay in the history, shown as "Deleted shop",
    // and can no longer be reversed (reverseTransfer checks both shops)
  ].filter(([c]) => c > 0);
  if (used.length) {
    throw new Error(`This shop still has ${used.map(([c, w]) => `${c} ${w}`).join(', ')}. Only an empty shop can be deleted: move its stock to another shop with Stock transfer first.`);
  }
  const was = await d.getFirstAsync('SELECT active FROM shops WHERE id=?', [id]);
  await d.withTransactionAsync(async () => {
    await d.runAsync('DELETE FROM inventory WHERE shop_id=?', [id]); // only empty lines (qty 0, on no bill) can be left here
    await d.runAsync('DELETE FROM shops WHERE id=?', [id]);
    if (was && was.active) {
      const next = await d.getFirstAsync("SELECT id FROM shops WHERE COALESCE(gstin, '') <> '' ORDER BY id") || await d.getFirstAsync('SELECT id FROM shops ORDER BY id');
      if (next) await d.runAsync('UPDATE shops SET active=CASE WHEN id=? THEN 1 ELSE 0 END', [next.id]);
    }
  });
  kickSync();
}

// Clear the whole stock transfer history (Yamuna, 2026-12-11; owner only). Only the history goes: every item stays in
// the shop it is in now. Deletes sync to the cloud. The ST/FY/0001 numbers are not reused.
export async function clearTransfers() {
  const d = await db();
  await d.withTransactionAsync(async () => {
    await d.runAsync('DELETE FROM transfer_lines');
    await d.runAsync('DELETE FROM transfers');
  });
  kickSync();
}

// Undo a completed transfer: the same items go back, if they are still in stock in the shop they were sent to.
export async function reverseTransfer(tid) {
  const d = await db();
  const t = await d.getFirstAsync('SELECT * FROM transfers WHERE id=?', [tid]);
  if (!t || t.status !== 'completed') throw new Error('Only a completed transfer can be reversed.');
  if (t.reverses_id) throw new Error('This transfer is itself a reversal.');
  const shopsLeft = (await d.getFirstAsync('SELECT COUNT(*) n FROM shops WHERE id IN (?, ?)', [t.from_shop, t.to_shop])).n;
  if (shopsLeft < 2) throw new Error('One of the shops of this transfer was deleted, so it cannot be reversed.');
  const lines = await d.getAllAsync('SELECT * FROM transfer_lines WHERE transfer_id=?', [tid]);
  const need = {};
  for (const l of lines) need[l.to_inv_id] = (need[l.to_inv_id] || 0) + l.qty;
  return createTransfer({ fromShop: t.to_shop, toShop: t.from_shop, date: new Date().toISOString(), remarks: `Reversal of ${t.number}`,
    items: Object.entries(need).map(([id, qty]) => ({ id: Number(id), qty })), reverses: tid });
}

// ---- Accessory types added by the shop (e.g. Smart Watch), after the built-in ones (SUBCATS in catalog.js)
export const customSubcats = async () => (await (await db()).getAllAsync('SELECT name FROM subcats ORDER BY id')).map(r => r.name);
export async function addSubcat(name) {
  const d = await db();
  const n = name.trim();
  const old = await d.getFirstAsync('SELECT name FROM subcats WHERE name=?', [n]);
  if (!old) await d.runAsync('INSERT INTO subcats(name,created_on) VALUES(?,?)', [n, new Date().toISOString()]);
  kickSync();
  return old ? old.name : n; // the spelling already saved wins
}
// a new name for an added type: also on the stock, products and supplier invoice lines that use it
export async function renameSubcat(from, to) {
  const d = await db();
  const n = to.trim();
  await d.withTransactionAsync(async () => {
    await d.runAsync('UPDATE subcats SET name=? WHERE name=?', [n, from]);
    for (const tb of ['inventory', 'products', 'purchase_lines']) await d.runAsync(`UPDATE ${tb} SET subcategory=? WHERE subcategory=?`, [n, from]);
  });
  kickSync();
  return n;
}

// ---- Fees remembered from supplier invoices (delivery fee, packing...): never stock. A later invoice line with the
// same HSN and the same text (match) is shown as a service charge, like the convenience fee.
export const allFees = async () => (await db()).getAllAsync('SELECT * FROM fees');
export async function addFee(f) {
  const d = await db();
  const hsn = (f.hsn || '').trim(), match = (f.match || '').trim();
  const dup = await d.getFirstAsync("SELECT id FROM fees WHERE COALESCE(hsn,'')=? AND match=?", [hsn, match]);
  if (dup) return d.runAsync('UPDATE fees SET name=? WHERE id=?', [f.name.trim(), dup.id]);
  return d.runAsync('INSERT INTO fees(name,hsn,match,created_on) VALUES(?,?,?,?)', [f.name.trim(), hsn, match, new Date().toISOString()]);
}

// "Xiaomi / Redmi / POCO" matches Xiaomi, Redmi or POCO
export async function findManufacturer(brand) {
  const b = (brand || '').trim().toLowerCase();
  if (!b) return null;
  const rows = await (await db()).getAllAsync('SELECT brand, manufacturer FROM brands');
  const hit = rows.find(r => r.brand.toLowerCase().split('/').map(x => x.trim()).includes(b) || r.brand.toLowerCase() === b);
  return hit ? hit.manufacturer : null;
}

// HSN and GST % for an item type; the detailed HSN is used when the list has one
export async function hsnForType(itemType) {
  if (!itemType) return null;
  const r = await (await db()).getFirstAsync('SELECT * FROM hsn_master WHERE item_type=?', [itemType]);
  return r ? { hsn: r.hsn_detail || r.hsn4, gst_rate: r.gst_rate } : null;
}

// Create or update the product for an EAN and return its id. d is the open database (works inside a transaction).
export async function upsertProduct(d, p) {
  const bRows = await d.getAllAsync('SELECT brand, manufacturer FROM brands');
  const b = (p.brand || '').trim().toLowerCase();
  const hit = bRows.find(r => r.brand.toLowerCase().split('/').map(x => x.trim()).includes(b) || r.brand.toLowerCase() === b);
  // typed on the invoice (or read from the box label) first, else from the Brand list
  const manufacturer = (p.manufacturer || '').trim() || (hit ? hit.manufacturer : null);
  const vals = [p.model, p.category, p.subcategory || null, p.brand || null, manufacturer, p.hsn, Number(p.gst_rate) || 0, p.ram || null, p.storage || null, p.color || null];
  // the same HSN and the same barcode is the same product; a different HSN or barcode is another product
  const ex = await d.getFirstAsync('SELECT id, article_no FROM products WHERE hsn=? AND ean=?', [p.hsn, p.ean]);
  if (ex) {
    await d.runAsync('UPDATE products SET model=?,category=?,subcategory=?,brand=?,manufacturer=?,hsn=?,gst_rate=?,ram=?,storage=?,color=?,article_no=? WHERE id=?',
      [...vals, p.article_no || ex.article_no || null, ex.id]);
    return ex.id;
  }
  return (await d.runAsync('INSERT INTO products(model,category,subcategory,brand,manufacturer,hsn,gst_rate,ram,storage,color,ean,article_no,created_on) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [...vals, p.ean, p.article_no || null, new Date().toISOString()])).lastInsertRowId;
}
