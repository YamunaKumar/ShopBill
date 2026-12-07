// Browser fixes. Alert.alert for the browser (react-native-web's Alert does nothing): a small dialog with the same title,
// message and buttons as on the phone. Button colours follow CLAUDE.md section 11.
import { Alert, BackHandler } from 'react-native';

const BTN = '#0A8F78', INK = '#14213D', RED = '#C62828';

function show(title, message, buttons) {
  const list = buttons && buttons.length ? buttons : [{ text: 'OK' }];
  const back = document.createElement('div');
  back.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;z-index:100000;padding:16px;font-family:system-ui,Segoe UI,Roboto,sans-serif';
  const box = document.createElement('div');
  box.setAttribute('role', 'alertdialog');
  box.style.cssText = 'background:#fff;border-radius:12px;padding:20px;max-width:440px;width:100%;box-shadow:0 8px 30px rgba(0,0,0,.25)';
  const h = document.createElement('div');
  h.textContent = title || '';
  h.style.cssText = `font-size:18px;font-weight:800;color:${INK};margin-bottom:8px`;
  box.appendChild(h);
  if (message) {
    const p = document.createElement('div');
    p.textContent = message;
    p.style.cssText = 'font-size:15px;color:#3C4A46;white-space:pre-wrap;margin-bottom:16px';
    box.appendChild(p);
  }
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap';
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); };
  const cancelBtn = list.find(b => b.style === 'cancel');
  list.forEach((b, i) => {
    const el = document.createElement('button');
    el.textContent = b.text || 'OK';
    const main = i === list.length - 1 && b.style !== 'cancel';
    const color = b.style === 'destructive' ? RED : BTN;
    el.style.cssText = `cursor:pointer;font-size:15px;font-weight:700;border-radius:8px;padding:9px 18px;border:1.5px solid ${color};` +
      (main ? `background:${color};color:#fff` : `background:#fff;color:${color}`);
    el.onclick = () => { close(); if (b.onPress) b.onPress(); };
    row.appendChild(el);
    if (main) setTimeout(() => el.focus(), 0);
  });
  // Esc = the Cancel / No button
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); if (cancelBtn && cancelBtn.onPress) cancelBtn.onPress(); } };
  document.addEventListener('keydown', onKey, true);
  box.appendChild(row);
  back.appendChild(box);
  document.body.appendChild(back);
}

Alert.alert = (title, message, buttons) => show(title, message, buttons);

// The phone's back button does not exist in a browser (react-native-web only logs an error): do nothing quietly.
BackHandler.addEventListener = () => ({ remove() {} });
BackHandler.removeEventListener = () => {};
