// Checks the box-label merge rules (barcode + text). Run: node scripts/test-label.mjs
import { mergeLabel, valuesOf } from '../src/labelMerge.js';
let bad = 0;
const ok = (name, cond, got) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : `  -> ${JSON.stringify(got)}`}`); if (!cond) bad += 1; };
const cat = { brands: ['Vivo', 'Oppo', 'Samsung'], products: [{ model: 'Vivo Y28', brand: 'Vivo', ean: '6935117812345' }],
  names: [{ name: 'Oppo F35 5G', brand: 'Oppo' }], serials: new Set(['SN123456789']) };
const text = 'vivo\nModel: Vivo Y28 5G\nColour: Crystal Purple\n8GB RAM 128GB ROM\nIMEI 1: 869862081222351\nIMEI 2: 869862081222369\nS/N: SN123456789\nMRP Rs. 14,999.00 (Incl. of all taxes)';

let r = mergeLabel(['869862081222351', '869862081222369', 'SN123456789'], text, cat);
ok('IMEI 1 from barcode + text agree', r.imei.value === '869862081222351' && r.imei.src === 'both' && !r.imei.check, r.imei);
ok('IMEI 2 agree', r.imei2.value === '869862081222369' && r.imei2.src === 'both', r.imei2);
ok('serial agree + already in stock note', r.serial.value === 'SN123456789' && r.serial.src === 'both' && r.serial.note === 'Already in stock', r.serial);
ok('brand matched', r.brand.value === 'Vivo' && r.brand.src === 'catalogue', r.brand);
ok('model matched to Products', r.model.value === 'Vivo Y28' && r.model.src === 'catalogue', r.model);
ok('price number', r.mrp.value === '14999', r.mrp);

r = mergeLabel(['869862081222377'], text.replace('IMEI 2: 869862081222369\n', ''), cat);
ok('barcode IMEI differs from text -> check', r.imei.check && r.imei.value === '869862081222377', r.imei);

r = mergeLabel([], text, cat);
ok('no barcode -> text IMEI', r.imei.value === '869862081222351' && r.imei.src === 'text' && !r.imei.check, r.imei);

r = mergeLabel(['869862081222352'], 'no numbers here', cat);
ok('bad Luhn barcode is not an IMEI', r.imei.value === '', r.imei);

r = mergeLabel(['6935117812345'], 'some box', cat);
ok('EAN gives model + brand from Products', r.model.value === 'Vivo Y28' && r.brand.value === 'Vivo', valuesOf(r));
ok('EAN is not a serial', r.serial.value === '', r.serial);

r = mergeLabel(['869862081222369', '869862081222351'], text, cat);
ok('barcodes in the other order: text labels decide', r.imei.value === '869862081222351' && r.imei2.value === '869862081222369', valuesOf(r));
console.log(bad ? `\n${bad} failed` : '\nAll label tests passed');
process.exit(bad ? 1 : 0);
