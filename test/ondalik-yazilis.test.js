// Kaydı tutulmayan sayı da asıl yazılışıyla döner (1 Ocak 2027). Anahtar en çok 40.000 ölçekli sayıyı tek tek yazar; 50.000 satırlık CSV'de kalanların
// sondaki sıfırı düşüyordu: 4.718,20 → 4.718,2. Artık sütunun biçimi anahtarda durur (rec.fmts).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

const yaz = (n, d = 2) => n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
function gidisDonus(tutarlar, hazirla = () => {}) {
  const key = S.newKey(); S.setFactor(key, '2,4731');
  const r = S.maskBook({ sheets: [S.makeSheet('Satış', [['Kod', 'Tutar'], ...tutarlar.map((t, i) => ['K' + i, t])])] }, key, { lang: 'tr', propagate: true, sheets: [{ hdr: true, include: true, cells: [], holes: [], cols: { 1: { action: 'scale' } } }] });
  S.commit(key, r); hazirla(key);
  const M = S.toTSV(r.sheets[0], 'tr').split('\n').map(l => l.split('\t')), cols = S.answerColumns(key, 'Satış', M[0], M.slice(1), 'tr');
  return M.slice(1).map(l => S.restoreValue(l[1], key, { numbers: true, dates: true, lang: 'tr', sheet: 'Satış', idx: 1, col: cols[1] }, 'Tutar').value);
}
const kaydiSil = key => { key.rec.nums = {}; key.rec.sums = {}; key.rec.more = true; }; // 40.000 sınırını aşmış sayı: kayıtta yok
const TUTAR = Array.from({ length: 400 }, (_, i) => yaz(4718.2 + i * 137.1)); // hepsi tek anlamlı ondalıklı: "…,20"

test('kaydı tutulmayan tutar iki ondalığıyla döner', () => {
  assert.equal(TUTAR[0], '4.718,20');
  assert.deepEqual(gidisDonus(TUTAR, kaydiSil), TUTAR);
});
test('kaydı duran tutar değişmez', () => assert.deepEqual(gidisDonus(TUTAR), TUTAR));
test('ondalığı ayrışan sütunda hane uydurulmaz; eski anahtar da açılır', () => {
  const karisik = ['4718,2', '5310,25', '612', '7000,5'];
  assert.deepEqual(gidisDonus(karisik, kaydiSil).map(x => Number(x.replace(/\./g, '').replace(',', '.'))), [4718.2, 5310.25, 612, 7000.5]);
  assert.deepEqual(gidisDonus(TUTAR.slice(0, 5), k => { kaydiSil(k); delete k.rec.fmts; }).map(x => x.replace(/,(\d)$/, ',$10')), TUTAR.slice(0, 5));
});
test('yapay zekânın yuvarladığı sayıya olmayan kuruş eklenmez', () => {
  const key = S.newKey(); S.setFactor(key, '2,4731');
  const r = S.maskBook({ sheets: [S.makeSheet('Satış', [['Kod', 'Tutar'], ['a', '4.718,20'], ['b', '9.500,40']])] }, key, { lang: 'tr', propagate: true, sheets: [{ hdr: true, include: true, cells: [], holes: [], cols: { 1: { action: 'scale' } } }] });
  S.commit(key, r); kaydiSil(key);
  assert.doesNotMatch(String(S.restoreValue('11.669', key, { numbers: true, dates: true, lang: 'tr', sheet: 'Satış', idx: 1 }, 'Tutar').value), /,\d\d/);
});
