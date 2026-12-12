// Date and time helpers. Dates are typed as "YYYY-MM-DD HH:mm" (24 hour) and stored as ISO text.
const p2 = n => String(n).padStart(2, '0');
export const fmtInput = (d = new Date()) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
export function parseInput(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec((v || '').trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const dt = new Date(y, mo - 1, d, h, mi);
  if (dt.getMonth() !== mo - 1 || dt.getDate() !== d || h > 23 || mi > 59) return null;
  return dt.toISOString();
}
// date only (purchase dates, Yamuna 2026-12-13): typed "YYYY-MM-DD", stored as the start of that day (ISO)
export const fmtDate = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export function parseDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v || '').trim());
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const dt = new Date(y, mo - 1, d);
  return dt.getMonth() !== mo - 1 || dt.getDate() !== d ? null : dt.toISOString();
}
export const fmtShowDate = iso => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : `${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()}`;
};
export const fmtShow = iso => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : `${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
};
