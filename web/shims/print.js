// Browser stand-ins for printing and PDF files (react-native-print, react-native-html-to-pdf, react-native-share,
// @react-native-documents/picker). On the PC the A4 invoice opens in the browser's print window: choose the
// A4 printer to print, or "Save as PDF" to keep a PDF (the file name is the invoice number).

export function printHtml(html, title = 'Invoice') {
  return new Promise(resolve => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    f.srcdoc = html.replace(/<title>[^<]*<\/title>/i, '').replace('<head>', `<head><title>${title}</title>`);
    f.onload = () => {
      const w = f.contentWindow;
      const oldTitle = document.title;
      document.title = title; // Chrome / Edge use this as the PDF file name
      const done = () => { document.title = oldTitle; setTimeout(() => f.remove(), 500); resolve(true); };
      w.addEventListener('afterprint', done, { once: true });
      w.focus();
      w.print();
      setTimeout(done, 60000); // in case afterprint never comes
    };
    document.body.appendChild(f);
  });
}

// react-native-print
export const RNPrint = { print: ({ html, jobName }) => printHtml(html, jobName) };

// react-native-html-to-pdf: keep the HTML; Share / Save print it
const pdfs = new Map();
export async function generatePDF({ html, fileName }) {
  const filePath = `/web-pdf/${fileName}.pdf`;
  pdfs.set(`file://${filePath}`, { html, name: fileName });
  pdfs.set(filePath, { html, name: fileName });
  return { filePath };
}
const fromUrl = url => pdfs.get(url) || { html: '<p>Not found</p>', name: 'Invoice' };

// react-native-share
export const Share = {
  open: async ({ url }) => { const p = fromUrl(url); await printHtml(p.html, p.name); return { success: true }; },
};

// @react-native-documents/picker
export const errorCodes = { OPERATION_CANCELED: 'OPERATION_CANCELED' };
export const isErrorWithCode = e => !!(e && e.code);
export const types = { pdf: 'application/pdf', allFiles: '*/*' };
export async function saveDocuments({ sourceUris }) {
  const p = fromUrl(sourceUris[0]);
  await printHtml(p.html, p.name);
  return [{}];
}
export async function pick() {
  throw new Error('Reading a supplier PDF works in the phone app. On the PC, add the items by hand.');
}
