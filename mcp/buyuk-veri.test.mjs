// Büyük tabloda sapma (23 Aralık 2026): 84.711 satırlık gerçek satış verisinde bütün sütunlar maskelenince çıkan farklar, uydurma veriyle.
// Beklenen değerler maskelemeden bağımsız hesaplanır.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), S = require('../src/core.js'), O = require('../src/ofis.js'), XLSX = require('../lib/xlsx.full.min.js'), ExcelJS = require('exceljs');
O.init({ ExcelJS, JSZip: require('jszip') });
const RO = { numbers: true, dates: true }, N = 12000, H = ['Fatura', 'Stok', 'Açıklama', 'Miktar', 'Tarih', 'Fiyat', 'Müşteri', 'Tutar'];
const ROWS = [H]; let x = 7; const rnd = n => (x = (x * 48271) % 2147483647) % n;
for (let i = 0; i < N; i++) {
  const q = 1 + rnd(48), p = (10 + rnd(990)) / 100, c = rnd(300);
  ROWS.push([String(573000 + (i >> 3)), c === 7 ? '15034' : c % 9 ? '8' + (4000 + c) + (i % 11 ? 'G' : 'g') : '0' + c, c % 5 ? `ÜRÜN ${c} ` : `RED  BOX ${c} `, q, new Date(Date.UTC(2011, 10, 1 + (i % 28), 9, i % 60)), p, c % 13 ? 14000 + c : 15034, Math.round(q * p * 100) / 100]);
}
const kitap = async rows => { const w = new ExcelJS.Workbook(), s = w.addWorksheet('Satış'); s.addRows(rows); s.getColumn(5).numFmt = 'dd.mm.yyyy hh:mm'; return new Uint8Array(await w.xlsx.writeBuffer()); };
const oku = async b => { const w = new ExcelJS.Workbook(); await w.xlsx.load(b); return w; }, satir = ws => { const o = []; ws.eachRow(r => o.push(r.values.slice(1))); return o; };
const bytes = await kitap(ROWS), key = S.newKey(); S.setFactor(key, 0.7868);
const book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true, cellStyles: true }), 'tr');
const res = S.maskBook(book, key, { sheets: [{ hdr: true, include: true, cells: [], holes: [], cols: Object.fromEntries(['tag', 'tag', 'tag', 'scale', 'date', 'scale', 'tag', 'scale'].map((action, c) => [c, { action }])) }], propagate: true, hideSheetNames: true, lang: 'tr' });
const mask = await O.excelMaskPreserve(bytes, book, res, { hideSheetNames: true }); S.commit(key, res);
const M = satir((await oku(mask.bytes)).worksheets[0]);
const ayni = (a, b) => (a instanceof Date ? b instanceof Date && Math.abs(a - b) < 1 : typeof a === typeof b && (typeof a === 'number' ? Math.abs(a - b) < 1e-9 : a === b));

test('bütün sütunlar: her hücre değeri, türü, boşluğu ve saatiyle geri döner', async () => {
  const g = satir((await oku((await O.excelRestore(mask.bytes, key, RO)).bytes)).worksheets[0]), fark = [];
  assert.equal(g.length, ROWS.length);
  ROWS.forEach((r, i) => r.forEach((v, c) => { if (!ayni(v, g[i][c])) fark.push([i + 1, H[c], v, g[i][c]]); }));
  assert.deepEqual(fark.slice(0, 5), [], fark.length + ' fark');
});
test('maskeli dosyada saat dakikası kaymaz', () => { const s = M.slice(1).filter((r, i) => r[4].getUTCMinutes() !== ROWS[i + 1][4].getUTCMinutes()); assert.equal(s.length, 0); });
test('özet tablo: toplamlar birikmiş yuvarlama taşımaz, eklenen kayıt sayısı değişmez', async () => {
  const ozet = rows => { const m = new Map(); for (const r of rows.slice(1)) { const o = m.get(r[1]) || [r[1], 0, 0, 0]; o[1] += r[3]; o[2] += r[7]; o[3]++; m.set(r[1], o); } return [...m.values()]; };
  const w = new ExcelJS.Workbook(), s = w.addWorksheet('Özet'); s.addRow(['Stok', 'Miktar', 'Tutar', 'Kayıt']); s.addRows(ozet(M)); s.addRow(['Toplam', ...[3, 7].map(c => M.slice(1).reduce((a, r) => a + r[c], 0)), N]);
  const g = satir((await oku((await O.excelRestore(new Uint8Array(await w.xlsx.writeBuffer()), key, RO)).bytes)).worksheets[0]).slice(1), top = g.pop();
  const buyuk = r => [String(r[0]).toUpperCase(), ...r.slice(1)], dogru = new Map(ozet(ROWS.map((r, i) => (i ? [r[0], r[1].toUpperCase(), ...r.slice(2)] : r))).map(r => [r[0], r]));
  assert.equal(g.length, dogru.size);
  for (const r of g.map(buyuk)) { const d = dogru.get(r[0]); assert.ok(Math.abs(d[1] - r[1]) < 0.005 && Math.abs(d[2] - r[2]) < 0.005, `${d} | ${r}`); assert.equal(r[3], d[3]); }
  assert.ok(Math.abs(top[1] - ROWS.slice(1).reduce((a, r) => a + r[3], 0)) < 0.005); assert.ok(Math.abs(top[2] - ROWS.slice(1).reduce((a, r) => a + r[7], 0)) < 0.005);
});
test('eklenen tam sayı sütunundaki rastlantı eşleşme çevrilmez, listelenir', () => {
  const k = S.newKey(); S.setFactor(k, 0.5);
  S.commit(k, S.maskBook({ sheets: [{ name: 'S', rows: [['Ad', 'Tutar'], ['a1', '2296'], ['b1', '777,5']] }] }, k, { sheets: [{ hdr: true, include: true, cells: [], holes: [], cols: { 1: { action: 'scale' } } }], propagate: true, lang: 'tr' }));
  const rows = [['x', 1148], ['y', 903], ['z', 12], ['w', 77]], col = S.answerColumns(k, 'Yeni', ['Ülke', 'Kayit'], rows, 'tr')[1], r = S.restoreValue(1148, k, { numbers: true, dates: true, typed: true, sheet: 'Yeni', idx: 1, col }, 'Kayit');
  assert.equal(r.value, 1148); assert.equal(r.unsure.length, 1);
});
test('satırlar yer değiştirse de yazılış başlığa göre seçilir, tür korunur', async () => {
  const w = new ExcelJS.Workbook(), s = w.addWorksheet('Ters'); s.addRow(M[0]); s.addRows(M.slice(1).reverse());
  const g = satir((await oku((await O.excelRestore(new Uint8Array(await w.xlsx.writeBuffer()), key, RO)).bytes)).worksheets[0]).slice(1).reverse();
  assert.equal(g.filter((r, i) => typeof r[1] !== 'string' || typeof r[6] !== 'number' || r[1].toUpperCase() !== ROWS[i + 1][1].toUpperCase() || r[6] !== ROWS[i + 1][6]).length, 0);
});
test('çok büyük tablo çökmeden, sayısıyla reddedilir', () => {
  const ws = { '!ref': 'A1:A1' }; for (let i = 1; i <= S.LIMITS.cells + 1; i++) ws['A' + i] = 1;
  assert.throws(() => O.bookFromSheetJS(XLSX, { SheetNames: ['S'], Sheets: { S: ws } }, 'tr'), e => e.code === 'too_many_cells' && e.cells === S.LIMITS.cells + 1);
});
