// Phone: print a report (Android print screen: choose the printer or "Save as PDF"), and share the Excel (CSV) file.
import RNPrint from 'react-native-print';
import Share from 'react-native-share';

export async function printReport(html, title) {
  await RNPrint.print({ html, jobName: title });
}

// UTF-8 text -> base64 (no library needed)
function base64(text) {
  const bytes = unescape(encodeURIComponent(text)); // eslint-disable-line no-restricted-globals
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes.charCodeAt(i), b = bytes.charCodeAt(i + 1), c = bytes.charCodeAt(i + 2);
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += abc[(n >> 18) & 63] + abc[(n >> 12) & 63] + (i + 1 < bytes.length ? abc[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? abc[n & 63] : '=');
  }
  return out;
}

// the CSV goes to the share sheet (WhatsApp, Gmail, Drive, Files ...); Excel opens it
export async function saveCsv(csv, name) {
  await Share.open({ url: `data:text/csv;base64,${base64(`﻿${csv}`)}`, filename: name, type: 'text/csv', failOnCancel: false });
}

// a plain text file (the activity log) to the share sheet: WhatsApp, Gmail, Drive, Files ...
export async function shareText(text, name) {
  await Share.open({ url: `data:text/plain;base64,${base64(text)}`, filename: name, type: 'text/plain', failOnCancel: false });
}
