// Yalnız Mahalle gizlenince, adı mahalle olarak da geçen ilçeler İlçe sütununda etiketleniyor, ötekiler açık kalıyordu (23 Aralık 2026).
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const ROWS = [['İlçe', 'Mahalle', 'Tutar'], ['KARABAĞLAR', 'YEŞİLLİK', '100'], ['KARŞIYAKA', 'BOSTANLI', '200'], ['BUCA', 'ŞİRİNYER', '300'], ['KONAK', 'KARABAĞLAR', '50'], ['BUCA', 'KARŞIYAKA', '60']];
const run = (sc, rows = ROWS, key = S.newKey()) => { const r = S.maskBook({ sheets: [{ name: 'S', rows }] }, key, { sheets: [{ hdr: true, include: true, cells: [], holes: [], ...sc }], propagate: true, lang: 'tr' }); return { r, key, aoa: S.toAOA(r.sheets[0]) }; };
const M = { 1: { action: 'tag' } };

test('yarı gizli kalan sütun bildirilir, temiz sayılmaz', () => {
  const { r } = run({ cols: M });
  assert.deepEqual(r.near.half, [{ si: 0, c: 0, header: 'İlçe', sheet: 'S', hidden: 2, open: 3 }]);
  assert.equal(r.near.total, 1); assert.equal(r.leaks.total, 0);
});
test('tamamı açık: sütun olduğu gibi kalır, öteki sütun gizli, geri açma aynı', () => {
  const { r, key, aoa } = run({ cols: M, open: [0] });
  assert.deepEqual(aoa.map(x => x[0]), ROWS.map(x => x[0]));
  assert.ok(aoa.slice(1).every(x => /^\[MAHALLE_\d+\]$/.test(x[1])));
  assert.equal(r.near.total + r.leaks.total, 0);
  S.commit(key, r);
  assert.equal(S.restoredToText(S.restoreText(S.toTSV(r.sheets[0], 'tr'), key, {}).parts).trim(), ROWS.map(x => x.join('\t')).join('\n'));
});
test('tamamı gizli: iki sütunda açık ad kalmaz, uyarı kalkar', () => {
  const { r, aoa } = run({ cols: { ...M, 0: { action: 'tag' } } });
  assert.ok(aoa.slice(1).every(x => /^\[/.test(x[0]) && /^\[/.test(x[1])));
  assert.equal(r.near.total + r.leaks.total, 0);
});
test('açık bırakma yalnız o sütunu etkiler; seçili sütunda geçersizdir', () => {
  const rows = ROWS.map((x, i) => [...x, i ? 'KARABAĞLAR için not' : 'Not']);
  const { aoa } = run({ cols: M, open: [0, 1] }, rows);
  assert.ok(!aoa.slice(1).some(x => /KARABAĞLAR/.test(x[1] + x[3])));
});
test('gereksiz uyarı yok: metin içinde geçen ad ve bütünü etiketlenen sütun', () => {
  assert.equal(run({ cols: M }, ROWS.map((x, i) => ['n' + i, x[1], i ? x[1] + ' için not' : 'Not'])).r.near.half.length, 0);
  assert.equal(run({ cols: M }, [['A', 'B'], ['X1Y', 'X1Y'], ['Z2T', 'Z2T'], ['Toplam', 'Toplam']]).r.near.half.length, 0);
});
test('rastlantı olarak aynı çıkan tutar ve tarih yarı gizli sayılmaz', () => {
  const { r } = run({ cols: { 0: { action: 'tag' } } }, [['Tutar', 'KDV dahil'], ['412345', '412345'], ['268500', '300000']]);
  assert.equal(r.near.half.length, 0);
});
test('büyük sütunda birkaç rastlantı yarı gizli sayılmaz', () => {
  const rows = [['Açıklama', 'Kod'], ...Array.from({ length: 600 }, (_, i) => [i === 5 ? 'KOD7' : 'ürün ' + 'abcdefgh'[i % 8] + i, 'KOD' + (i % 9)])];
  assert.equal(run({ cols: M }, rows).r.near.half.length, 0);
});
