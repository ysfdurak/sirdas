// Ölçekli sayı, hangi sütundan geldiği bilinerek geri açılır (1 Ocak 2027). Maskeli "83,370" hem 83.370 (Tutar) hem 83,370 (Ağırlık) okunabiliyor;
// kayıtta ilk bulunan okuma alınıyordu: 33,019 kg sessizce 33.019,13 oluyordu. Ölçeklenen yüzde sütunu da geri dönmüyor, bu söylenmiyordu.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

const yaz = (n, d, l) => n.toLocaleString(l === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const rasgele = tohum => () => (tohum = (tohum * 16807) % 2147483647) / 2147483647;
const BASLIK = ['Kod', 'Tutar', 'Ağırlık', 'Pay', 'Adet', 'Birim Fiyat', 'Ciro'];
function tablo(n, l, r = rasgele(11)) {
  return Array.from({ length: n }, (_, i) => { const p = yaz(r() * 100, 2, l), c = yaz(r() * 9e5, 2, l);
    return ['K' + i, yaz(r() * 60000 - 5000, 2, l), yaz(r() * 50, 3, l), l === 'tr' ? '%' + p : p + '%', yaz(Math.floor(r() * 9000), 0, l), yaz(r() * 40, 4, l), l === 'tr' ? c + ' TL' : '$' + c]; });
}
function maskele(key, ad, baslik, satir, l) {
  const cols = {}; baslik.forEach((h, c) => { if (c) cols[c] = { action: 'scale' }; });
  const r = S.maskBook({ sheets: [S.makeSheet(ad, [baslik, ...satir])] }, key, { lang: l, propagate: true, sheets: [{ hdr: true, include: true, cells: [], holes: [], cols }] }); S.commit(key, r);
  return S.toTSV(r.sheets[0], l).split('\n').map(x => x.split('\t'));
}
/** Hücre hücre açar. Dönüş: { fark: [[sütun, asıl, maskeli, açılan]], bildirilen } */
function ac(key, sayfa, M, asil, l) {
  const cols = S.answerColumns(key, sayfa, M[0], M.slice(1), l), fark = []; let bildirilen = 0;
  M.slice(1).forEach((s, i) => s.forEach((x, c) => { if (!c) return; const q = S.restoreValue(x, key, { numbers: true, dates: true, lang: l, sheet: sayfa, idx: c, col: cols[c] }, M[0][c]); if (q.unsure.length) bildirilen++; if (q.value !== asil[i][c]) fark.push([M[0][c], asil[i][c], x, q.value, q.unsure.length]); }));
  return { fark, bildirilen };
}

for (const [l, f] of [['tr', '2,5249'], ['en', '1.55'], ['tr', '0,7176'], ['en', '0.3517']]) test(`15.000 satır, altı ölçekli sütun: her hücre yazıldığı gibi döner (${l}, ${f})`, () => {
  const R = tablo(15000, l), key = S.newKey(); S.setFactor(key, f); const M = maskele(key, 'S', BASLIK, R, l), r = ac(key, 'S', M, R, l);
  assert.deepEqual([r.fark.slice(0, 5), r.fark.length], [[], 0]); assert.ok(r.bildirilen <= 2, `bildirilen: ${r.bildirilen}`);
  const M2 = M.slice(0, 1501), t = S.restoreText(M2.map(x => x.join('\t')).join('\n'), key, { numbers: true, dates: true, lang: l });
  assert.deepEqual(S.restoredToText(t.parts).split('\n').slice(1).map(x => x.split('\t')), R.slice(0, 1500));
});
test('eski sürümün anahtarı (sütun biçimi yazılmamış): değer farkı sessiz kalmaz', () => {
  const R = tablo(15000, 'tr'), key = S.newKey(); S.setFactor(key, '2,5249'); const M = maskele(key, 'S', BASLIK, R, 'tr'); delete key.rec.fmts;
  assert.deepEqual(ac(S.upgradeKey(JSON.parse(JSON.stringify(key))), 'S', M, R, 'tr').fark.filter(x => !x[4]), []);
});
test('aynı başlık iki dosyada farklı haneyle: sütun hücrelerinden hangi dosya olduğu anlaşılır', () => {
  const key = S.newKey(), r = rasgele(5); S.setFactor(key, '2,5249'); const H = ['Kod', 'Miktar'];
  const T = Array.from({ length: 3000 }, (_, i) => ['A' + i, yaz(r() * 60000, 2, 'tr')]), K = Array.from({ length: 3000 }, (_, i) => ['B' + i, yaz(r() * 50, 3, 'tr')]);
  const MT = maskele(key, 'tutar', H, T, 'tr'), MK = maskele(key, 'kg', H, K, 'tr');
  for (const [M, R] of [[MT, T], [MK, K]]) assert.deepEqual(ac(key, null, M, R, 'tr').fark, []);
});
test('ondalığı ayrışan sütun ve yüzdesiz sütundaki yüzde: uydurulmaz', () => {
  const key = S.newKey(); S.setFactor(key, '0,7176'); const R = ['12', '12,5', '0,125', '1.250', '48000,75'].map((x, i) => ['K' + i, x]), M = maskele(key, 'S', ['Kod', 'Tutar'], R, 'tr');
  assert.deepEqual(ac(key, 'S', M, R, 'tr').fark, []);
  const q = S.restoreValue('%12,40', key, { numbers: true, dates: true, lang: 'tr', sheet: 'S', idx: 1 }, 'Tutar'); assert.equal(q.value, '%12,40'); assert.equal(q.unsure.length, 1, 'yanıtın hesapladığı yüzdeye dokunulmaz, söylenir');
});
test('kaydı sınırı aşan dosyada toplam satırı gerçek toplamla açılır', () => {
  const R = tablo(15000, 'tr'), key = S.newKey(); S.setFactor(key, '2,5249'); const M = maskele(key, 'S', BASLIK, R, 'tr'); assert.equal(key.rec.more, true);
  const say = x => Number(x.replace(/[^\d,-]/g, '').replace(',', '.')), m = M.slice(1).reduce((t, x) => t + Math.round(say(x[6]) * 100), 0) / 100, g = R.reduce((t, x) => t + Math.round(say(x[6]) * 100), 0) / 100;
  const q = S.restoreValue(yaz(m, 2, 'tr') + ' TL', key, { numbers: true, dates: true, lang: 'tr', sheet: 'S', idx: 6 }, 'Ciro'); assert.equal(q.value, yaz(g, 2, 'tr') + ' TL');
});
