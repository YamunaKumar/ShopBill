// Browser (PC / PWA): pick a supplier-invoice PDF and read the text straight from it with pdf.js.
// Same rows as the phone's ML Kit reading (src/pdfRead.js), so the same parser fills the invoice.
// Computer-made invoices (e-invoices, Tally, Reliance ...) carry their text; a scanned photo PDF does not.
import { readPdfTextRows } from './pdfTextRows';

// Opens the file chooser. Returns the chosen File, or null if the user cancelled.
export function pickPdf() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.style.display = 'none';
    let done = false;
    const finish = v => { if (!done) { done = true; input.remove(); resolve(v); } };
    input.addEventListener('change', () => finish(input.files && input.files[0] ? input.files[0] : null));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

let pdfjsReady = null;
const loadPdfjs = () => (pdfjsReady = pdfjsReady || (async () => {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
})());

export async function readPdfRows(file) {
  const pdfjs = await loadPdfjs();
  const rows = await readPdfTextRows(pdfjs, new Uint8Array(await file.arrayBuffer()));
  if (!rows.length) {
    throw new Error('This PDF has no text in it (it looks like a scanned photo). Import it with the phone app, which reads photos, or add the items by hand.');
  }
  return rows;
}
