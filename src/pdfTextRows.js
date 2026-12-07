// Rows of a text PDF, read with pdf.js (browser version of the supplier-invoice import; no camera / OCR needed).
// Gives the same shape as the phone's ML Kit reading (src/pdfImport.js toRows):
//   [{ page, y, cells: [{ text, x, w }] }]  with x, y, w as fractions of the page width / height.
// pdf.js gives words or short runs; runs close together on one line are joined into one cell, like ML Kit's lines.

const MAX_PAGES = 10;

// one page's text items -> rows
export function textItemsToRows(items, page, W, H) {
  const runs = items
    .filter(it => it.str && it.str.trim())
    .map(it => {
      const fh = Math.abs(it.height || it.transform[3]) || 8; // font height in PDF units
      const x0 = it.transform[4], base = it.transform[5];
      return { text: it.str, x0, x1: x0 + it.width, top: H - base - fh, fh, cy: H - base - fh / 2 };
    })
    .sort((a, b) => a.cy - b.cy || a.x0 - b.x0);

  // same printed line: vertical centres close together
  const lines = [];
  for (const r of runs) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(r.cy - last.cy) < 0.35 * Math.min(r.fh, last.fh)) last.runs.push(r);
    else lines.push({ cy: r.cy, fh: r.fh, runs: [r] });
  }

  return lines.map(l => {
    const sorted = l.runs.sort((a, b) => a.x0 - b.x0);
    const cells = [];
    for (const r of sorted) {
      const c = cells[cells.length - 1];
      const gap = c ? r.x0 - c.x1 : Infinity;
      // a gap under about one character joins the runs (a space between words); a wider gap is a new column
      if (c && gap < 0.9 * Math.max(r.fh, c.fh)) {
        c.text += (gap > 0.15 * r.fh && !c.text.endsWith(' ') && !r.text.startsWith(' ') ? ' ' : '') + r.text;
        c.x1 = Math.max(c.x1, r.x1);
      } else cells.push({ text: r.text, x0: r.x0, x1: r.x1 });
    }
    return {
      page,
      y: l.cy / H,
      cells: cells.map(c => ({ text: c.text.replace(/\s+/g, ' ').trim(), x: c.x0 / W, w: (c.x1 - c.x0) / W })).filter(c => c.text),
    };
  }).filter(r => r.cells.length);
}

// all pages of a PDF (data: ArrayBuffer / Uint8Array) -> rows. pdfjs: the pdf.js module.
export async function readPdfTextRows(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const rows = [];
  for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGES); p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    rows.push(...textItemsToRows(tc.items, p, vp.width, vp.height));
  }
  await (doc.destroy ? doc.destroy() : doc.loadingTask?.destroy?.());
  return rows;
}
