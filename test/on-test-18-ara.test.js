// Ön test (18 Aralık 2026): uzun yanıtın geri açılması satır sayısıyla doğrusal büyür.
// Hoyrat testinde 200.000 satırlık yanıt CSV'si sekmeyi 20 dakika kilitledi: tarih ve tutar aralığı denetimi her eşleşmede
// bütün listeyi dolaşıyordu (karesel). Süre eşiği yerine büyüme oranı denetlenir (CI makinesinde mutlak süre oynar).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

function anahtar() {
  const book = { sheets: [S.makeSheet('Op', [['Operasyon', 'Sorumlu', 'Başlangıç', 'Maliyet (TL)'], ['Atlas', 'Selin Aksoy', '02.03.2026', '412.000'], ['Kuzey', 'Kerem Tan', '16.03.2026', '268.500']])] };
  const key = S.newKey();
  S.commit(key, S.maskBook(book, key, { sheets: [{ hdr: true, cols: { 1: { action: 'tag' }, 2: { action: 'date' }, 3: { action: 'scale' } }, cells: [], holes: [] }], propagate: true }));
  return key;
}
const yanit = n => { let t = 'tarih;depo;no;tutar;adet;boş;not\n'; for (let i = 0; i < n; i++) t += `2026-01-${String(i % 28 + 1).padStart(2, '0')};Depo ${i % 9};${i};1.234,56;-5;;açıklama metni\n`; return t; };
function sure(key, n) { const t = yanit(n), t0 = process.hrtime.bigint(); const r = S.restoreText(t, key, { numbers: true, dates: true, off: [], lang: 'tr' }); return { ms: Number(process.hrtime.bigint() - t0) / 1e6, r }; }

test('uzun yanıt: 4 kat satır en çok ~4 kat süre (karesel değil); tarihler yine bulunur', () => {
  const key = anahtar();
  sure(key, 2000); // ısınma
  const a = sure(key, 6000), b = sure(key, 24000);
  assert.equal(b.r.dates, 24000);
  assert.ok(b.ms < a.ms * 8 + 300, `6.000 satır ${a.ms.toFixed(0)} ms, 24.000 satır ${b.ms.toFixed(0)} ms (karesel büyüme)`);
});
