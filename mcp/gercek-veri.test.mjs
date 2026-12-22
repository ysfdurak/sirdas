// Gerçek dosyalarla sınamada bulunanlar (22 Aralık 2026). İnternetten indirilen 600'ü aşkın Excel dosyasının bütün sütunları
// maskelenip geri açıldı ve kaynakla karşılaştırıldı. Dosyalar depoda yok; düzenleri uydurma değerlerle kuruldu.
import './konsol.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../src/core.js'), O = require('../src/ofis.js'), XLSX = require('../lib/xlsx.full.min.js'), JSZip = require('jszip'), ExcelJS = require('exceljs');
O.init({ ExcelJS, JSZip });
const RO = { numbers: true, dates: true, typed: true };
async function tur(kur, cols) {
  const wb = new ExcelJS.Workbook(); kur(wb); const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  const book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true, cellStyles: true }), 'tr'), key = S.newKey();
  const res = S.maskBook(book, key, { propagate: true, hideSheetNames: false, sheets: book.sheets.map((_, i) => ({ hdr: true, cols: Object.fromEntries(Object.entries(cols[i] || {}).map(([c, a]) => [c, { action: a }])) })) });
  S.commit(key, res);
  const m = await O.excelMaskPreserve(bytes, book, res, {}), z = await JSZip.loadAsync(m.bytes);
  const metin = (await Promise.all(Object.keys(z.files).filter(n => /\.(xml|rels)$/.test(n)).map(n => z.file(n).async('string')))).join('\n');
  const geri = new ExcelJS.Workbook(); await geri.xlsx.load((await O.excelRestore(m.bytes, key, RO)).bytes);
  return { res, metin, geri, maskeli: XLSX.read(m.bytes) };
}

test('tarih biçimli hücredeki yazı, başka sütunda gizlenince maskeli dosyada açık kalmaz', async () => {
  const { metin, geri } = await tur(wb => {
    const a = wb.addWorksheet('Liste'); a.addRow(['Firma', 'Not']); a.addRow(['Mavi Köprü Lojistik', 'x']);
    const b = wb.addWorksheet('Sözleşme'); b.addRow(['Bitiş', 'Durum']); b.addRow(['Mavi Köprü Lojistik', 'açık']); b.getCell('A2').numFmt = 'm/d/yy';
  }, [{ 0: 'tag' }]);
  assert.ok(!metin.includes('Mavi Köprü'), 'değer maskeli dosyada açık kaldı');
  assert.equal(geri.getWorksheet('Sözleşme').getCell('A2').value, 'Mavi Köprü Lojistik');
});

test('bilimsel yazımlı çok küçük sayı ölçeklenince 0 olmaz, geri açınca aynısı döner', async () => {
  const v = [1.1615372032e-9, 4.023e-7, 9.5866758872e-7, 0.25];
  const { geri, maskeli } = await tur(wb => { const a = wb.addWorksheet('E'); a.addRow(['Kalem', 'Etki tutarı']); v.forEach((x, i) => a.addRow(['k' + i, x])); }, [{ 1: 'scale' }]);
  v.forEach((x, i) => { assert.ok(maskeli.Sheets.E['B' + (i + 2)].v > 0); const g = geri.getWorksheet('E').getCell('B' + (i + 2)).value; assert.ok(Math.abs(g - x) <= x * 1e-9, `${g} ≠ ${x}`); });
});

test('ekranda aynı görünen iki ayrı sayı ayrı etiket alır; biri ötekinin değerine dönmez', async () => {
  const v = [0.04, 0.396, 117.367, 117.443, 117.367];
  const { geri, res } = await tur(wb => { const a = wb.addWorksheet('E'); a.addRow(['Oran', 'Not']); v.forEach(x => { a.addRow([x, 'n']).getCell(1).numFmt = '0'; }); }, [{ 0: 'tag' }]);
  assert.deepEqual(v.map((_, i) => geri.getWorksheet('E').getCell('A' + (i + 2)).value), v);
  assert.equal(new Set(Object.values(res.added).map(e => e.token)).size, 4);
});

test('satır başı girintisi (kalem düzeyi) maskelemede ve geri açmada korunur', async () => {
  const v = ['Gelirler', '   Tarım', '      Hububat', 'Diğer '];
  const { geri, metin, maskeli } = await tur(wb => { const a = wb.addWorksheet('E'); a.addRow(['Kalem', 'Tutar']); v.forEach((x, i) => a.addRow([x, i + 1])); }, [{ 0: 'tag' }]);
  assert.ok(!metin.includes('Hububat')); assert.match(maskeli.Sheets.E.A4.v, /^ {6}\[KALEM_\d\]$/);
  assert.deepEqual(v.map((_, i) => geri.getWorksheet('E').getCell('A' + (i + 2)).value), v);
});
