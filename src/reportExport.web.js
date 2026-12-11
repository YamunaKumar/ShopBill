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
