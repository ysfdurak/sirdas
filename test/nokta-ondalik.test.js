// Noktayla yazılan ondalık (1 Ocak 2027): "0.500" 500 sayılıyor, ölçeklenen sütunda 0.500 → 450 iken 12.5 → 11.25 oluyordu; geri açınca da 500 dönüyordu.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

const OPT = { numbers: true, dates: true };
const n = (v, dil) => { const p = S.parseNumber(v, dil); return p && p.n; };
function gidisDonus(degerler, factor, lang = 'tr') {
  const key = Object.assign(S.newKey(), { factor, dayShift: 147 }), rows = [['Ürün', 'Ağırlık'], ...degerler.map((x, i) => ['Mal ' + i, x])];
  const r = S.maskBook({ sheets: [S.makeSheet('T', rows)] }, key, { sheets: [{ hdr: true, cols: { 1: { action: 'scale' } } }], propagate: true, lang });
  S.commit(key, r);
  const sutun = t => t.split('\n').slice(1).map(x => x.split('\t')[1]), giden = S.toTSV(r.sheets[0], lang, rows);
  return { giden: sutun(giden), donen: sutun(S.restoredToText(S.restoreText(giden, key, { ...OPT, lang }).parts)) };
}

test('sıfırla başlayan sayı binlik değildir; Türkçe yazım değişmedi', () => {
  assert.deepEqual(['0.500', '0.050', '-0.125', '(0.250)', '0,500', '0.5'].map(x => n(x)), [0.5, 0.05, -0.125, -0.25, 0.5, 0.5]);
  assert.equal(n('0,500', 'en'), 0.5);
  assert.deepEqual(['1.234', '2.000', '412.000 TL', '1.234,5', '1.250.000', '12,5', '750', '0'].map(x => n(x)), [1234, 2000, 412000, 1234.5, 1250000, 12.5, 750, 0]);
});
test('ölçeklenen sütunda oran korunur, geri açınca ilk yazılış döner', () => {
  assert.deepEqual(gidisDonus(['0.500', '0.250', '12.5'], 0.9).giden, ['0.450', '0.225', '11.25']);
  for (const f of [0.9, 2.4731, 0.7312, 0.4127]) for (const v of [['0.500', '0.250', '12.5'], ['1.250', '0.900', '2.000'], ['1.250', '12.5'], ['1.234,5', '2.000', '0,5'], ['1.250', '2.400']]) {
    const { giden, donen } = gidisDonus(v, f); assert.deepEqual(donen, v, v + ' × ' + f);
    const nokta = v.some(x => /^0\.|^\d\d\.\d$/.test(x)), oku = x => (nokta ? Number(x) : n(x));
    giden.forEach((g, i) => assert.ok(Math.abs(oku(g) / oku(v[i]) - f) < f * 0.02, `${v[i]} → ${g} (× ${f})`));
  }
});
test('JSON alanında da sütunun yazımı geçerli', () => {
  const key = Object.assign(S.newKey(), { factor: 0.7312, dayShift: 1 }), src = JSON.stringify(['1.250', '0.900', '12.5'].map(a => ({ a })));
  const m = S.maskStruct(src, 'json', key, { rules: { '[].a': { action: 'scale' } }, propagate: true }); S.commit(key, m);
  assert.deepEqual(JSON.parse(m.masked).map(x => x.a), ['0.914', '0.65808', '9.14']);
  assert.equal(S.restoreStruct(m.masked, 'json', key, { ...OPT, lang: 'tr' }).text, src);
});
test('çok noktalı binlik Türkçe yazımdır: çelişen sütun arayüz diline göre okunur, aralık bozulmaz', () => {
  const aralik = (degerler, lang = 'tr') => { const r = S.maskBook({ sheets: [S.makeSheet('T', [['Ürün', 'Tutar'], ...degerler.map((x, i) => ['Mal ' + i, x])])] }, S.newKey(), { sheets: [{ hdr: true, cols: { 1: { action: 'bucket' } } }], propagate: true, lang }); return S.toAOA(r.sheets[0]).slice(1).map(x => x[1]); };
  assert.equal(aralik(['1.250.000', '850.000', '12.5'])[1], aralik(['1.250.000', '850.000', '12,5'])[1], '850.000, 850 okunup en alt aralığa düşüyordu');
  assert.notEqual(aralik(['1.250.000', '850.000', '12.5'])[1], aralik(['1.250.000', '850.000', '12.5'])[2]);
  assert.equal(aralik(['1,250,000', '850,000', '12,5'], 'en')[1], aralik(['1,250,000', '850,000', '12.5'], 'en')[1]);
});
