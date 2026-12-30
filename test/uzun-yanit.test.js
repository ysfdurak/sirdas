// Uzun yanıtın arka planda açılan hali (restoreView), restoreText ile aynı sonucu verir; ekrana yalnız ilk parçalar gider.
const test = require('node:test'), assert = require('node:assert/strict'), S = require('../src/core.js');
const key = S.newKey();
S.commit(key, S.maskText('Ayşe Demir 12.03.2026 tarihinde 412.345,50 TL ödedi.', key, { auto: true, cats: {}, manual: [{ text: 'Ayşe Demir', cat: 'AD' }], lang: 'tr' }).result || {});
test('restoreView metnin tamamını ve sayıları restoreText ile aynı verir', () => {
  const metin = '[AD_1];12.03.2026;1.234,56;[YOK_9]\n'.repeat(500), opts = { numbers: true, dates: true, lang: 'tr' };
  const a = S.restoreText(metin, key, opts), b = S.restoreView(metin, key, opts, 1000);
  assert.equal(b.full, S.restoredToText(a.parts));
  for (const k of ['done', 'dates', 'nums', 'blocked']) assert.equal(b[k], a[k], k);
  assert.deepEqual(b.unknown, a.unknown);
  assert.equal(b.unsure.n, a.unsure.length);
  assert.equal(b.unsure.on, a.unsure.filter(u => u.on).length);
  assert.ok(b.unsure.show.length <= 12);
});
test('restoreView ekrana sınır kadar parça verir, kısa metni kesmez', () => {
  const uzun = S.restoreView('düz yazı '.repeat(1000), key, {}, 100), kisa = S.restoreView('düz yazı', key, {}, 100);
  assert.equal(uzun.cut, true); assert.ok(uzun.parts.join('').length <= 101); assert.equal(uzun.full.length, 9000);
  assert.equal(kisa.cut, false); assert.equal(kisa.parts.join(''), 'düz yazı');
});
