// ShopBill in the browser (PWA): the same App.js as the phone, drawn with react-native-web.
import './polyfills';
import { AppRegistry } from 'react-native';
import App from '../App';
import { oneTab } from './shims/opsqlite';

// Only one tab may use the shop's data at a time (two would overwrite each other's changes).
oneTab().then(ok => {
  const root = document.getElementById('root');
  if (!ok) {
    root.innerHTML = '<div style="margin:auto;max-width:420px;padding:24px;text-align:center;color:#14213D"><h2>ShopBill is already open</h2>' +
      '<p>It is open in another tab or window. Use that one, or close it and reload this page.</p>' +
      '<button onclick="location.reload()" style="background:#0A8F78;color:#fff;border:0;border-radius:8px;padding:10px 22px;font-size:16px;font-weight:700;cursor:pointer">Reload</button></div>';
    return;
  }
  AppRegistry.registerComponent('ShopBill', () => App);
  AppRegistry.runApplication('ShopBill', { rootTag: root });
});

// offline start (not in "npm run web", only in the built app)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
