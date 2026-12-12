// Activity log (Yamuna, 2026-12-13): every successful create, edit and delete is written as one line
//   [user][date time][page][action]
// in the table activity_log. It syncs with the cloud like the other tables, so the owner sees what every phone
// and browser did. The Log page (Home top bar) lists the lines and shares them as a .txt file.
import { db } from './db';
import { signedInUser } from './sync';

// the signed-in user: e-mail, or +91 mobile (read each time, so a new login is never mixed up with the last one)
async function userName() {
  const u = await signedInUser().catch(() => null);
  return (u && (u.email || (u.phone ? `+91 ${u.phone}` : ''))) || 'Not signed in';
}

const two = n => String(n).padStart(2, '0');
// local time as YYYY-MM-DD HH:MM:SS (the shop's own clock)
export function logTime(d = new Date()) {
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

const clean = v => String(v == null ? '' : v).replace(/[[\]\r\n]+/g, ' ').trim();
const join = parts => parts.map(clean).filter(Boolean).join(', ');

// one stock item, by its kind:
//  Phone: model and IMEI 1 · TV: model, inch and brand · Accessory: type, brand, item name, colour, qty
export function itemText(r) {
  if (!r) return '';
  const cat = r.category || 'phone';
  if (cat === 'tv') return `TV ${join([r.name, r.inch ? `${r.inch} inch` : '', r.brand && `brand ${r.brand}`, r.serial && `S/N ${r.serial}`])}`;
  if (cat === 'accessory') return `Accessory ${join([r.subcategory, r.brand, r.name, r.color, r.qty != null && `qty ${r.qty}`])}`;
  return `Phone ${join([r.name, r.imei ? `IMEI 1 ${r.imei}` : 'no IMEI 1'])}`;
}

// write one line; never stops the save it belongs to
export async function logAct(ui, action) {
  try {
    const d = await db();
    await d.runAsync('INSERT INTO activity_log(at, user, ui, action) VALUES(?,?,?,?)', [logTime(), await userName(), clean(ui), clean(action)]);
  } catch (e) { /* the log must never break the work */ }
}

export const logLine = r => `[${r.user}][${r.at}][${r.ui}][${r.action}]`;
