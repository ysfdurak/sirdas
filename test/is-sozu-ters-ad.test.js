// 28 Aralık 2026, sürüm denemesi: "Onayladı, O'Brien, Emily" yazımında gizli kişinin soyadı açık gidiyordu; virgülden önceki büyük harfli iş sözü kişi adı sanılıyordu.
// Beklenenler elle yazılmıştır.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const calis = (t, G = [], auto = true) => { const k = S.newKey(), m = S.maskText(t, k, { lang: 'tr', auto, manual: G.map(term => ({ term, label: 'AD' })) }); return { m: m.masked.replace(/\[AD_(\d+)(_SON|_ILK)?(?:_\d+)?\]/g, (_, n, u) => '#' + n + (u ? u[1] : '')), geri: S.restoredToText(S.restoreText(m.masked, S.keyWith(k, m), { lang: 'tr' }).parts) }; };
const SOZ = ['Onayladı', 'onayladı', 'ONAYLADI', 'Hazırlayan', 'Kontrol eden', 'Kontrol Eden', 'Teslim Alan', 'İmzaladı', 'Reviewed by', 'Approved', 'Checked', 'Onay', 'Bölge Müdürü'];

test('iş sözünden sonra ters yazılmış kesmeli ve tireli ad bütünüyle gizlenir (13 söz × 5 ad × 5 devam × otomatik açık, kapalı)', () => {
  for (const s of SOZ) for (const [soy, ad] of [["O'Brien", 'Emily'], ['D’Arcy', 'Emily'], ['Smith-Jones', 'Emily'], ['Öz-Kaya', 'Elif Su'], ["O'Neill-Kaya", 'Rachel']]) for (const son of ['', '.', ' imzaladı', ', 45', ', Depo']) for (const auto of [true, false]) {
    const t = `${s}, ${soy}, ${ad}${son}`, x = calis(t, [`${ad} ${soy}`], auto); assert.equal(x.m, `${s}, #1S, #1I${son}`, t); assert.equal(x.geri, t); }
});
test('ad verilmeden de O\' ve D\' ile başlayan soyadı açık kalmaz; virgül ve iki nokta (13 söz × 3 ad)', () => {
  for (const s of SOZ) for (const y of ["O'Brien, Emily", 'D’Arcy, Elif Su', "O'Neill-Kaya, Rachel"]) for (const a of [', ', ': ']) { const t = `${s}${a}${y} geldi`, x = calis(t); assert.equal(x.m, `${s}${a}#1S, #1I geldi`, t); assert.equal(x.geri, t); }
});
test('virgülden önce başka bir kişi varsa onun adı bölünmez, meslek adı da soyadı olabilir; iş sözü ve kişi olmayan söz gizlenmez', () => {
  for (const b of ['Ali Demir', 'Koç', 'Kaptan', 'Terzi', 'Taylan', 'Conti', 'Kocabıyık', 'Conrad']) { const t = `${b}, O'Brien, Emily geldi`; assert.equal(calis(t, ["Emily O'Brien"], false).m, t); }
  for (const t of ["Onayladı, L'Oreal, Emily", 'Kontrol, Ar-Ge, Ali']) assert.match(calis(t).m, /L'Oreal|Ar-Ge/); assert.equal(calis("Onayladı, O'Brien, Emily", ['Kemal Tosun'], false).m, "Onayladı, O'Brien, Emily");
});
