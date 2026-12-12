// Browser: print a report (the print window: choose the A4 printer or "Save as PDF"), and download the Excel (CSV) file.
import RNPrint from 'react-native-print';

export async function printReport(html, title) {
  await RNPrint.print({ html, jobName: title });
}

export async function saveCsv(csv, name) {
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }); // the mark lets Excel read ₹ and Tamil names
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// a plain text file (the activity log): shared with the browser's share sheet where it has one, else downloaded
export async function shareText(text, name) {
  const file = typeof File !== 'undefined' ? new File([text], `${name}.txt`, { type: 'text/plain' }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  a.download = `${name}.txt`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
