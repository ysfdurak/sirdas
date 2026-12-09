// Excel eklentisi: tarayıcı maskeli kopyanın yeni penceresini engellediğinde kullanıcı ham Office.js hatası değil, ne yapacağını görür.
// Bulunduğu yer: Excel web'de deneme, 9 Aralık 2026 (hata defteri: "Excel web'de engellenen yeni pencere anlamsız hata verdi").
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const H = require('../eklenti/hata.js');
const kok = path.join(__dirname, '..');

test('engellenen pencere tanınır (Office.js gerçek hata metni dahil)', () => {
  assert.ok(H.pencereEngellendi(new TypeError("Cannot read properties of undefined (reading 'location')")));
  assert.ok(H.pencereEngellendi({ code: 'PopupBlocked' }));
  assert.ok(H.pencereEngellendi('Pop-up blocked'));
});

test('başka hatalar pencere engeli sanılmaz', () => {
  for (const e of [new Error('GeneralException'), { code: 'InvalidArgument' }, null, undefined, "Cannot read properties of undefined (reading 'values')"]) {
    assert.equal(H.pencereEngellendi(e), false, String(e && (e.message || e.code)));
  }
});

test('görev bölmesi hata.js\'i eklenti.js\'ten önce yükler, iki dilde ileti var', () => {
  const html = readFileSync(path.join(kok, 'eklenti', 'gorev.html'), 'utf8');
  const a = html.indexOf('src="hata.js"'), b = html.indexOf('src="eklenti.js"');
  assert.ok(a > 0 && a < b, 'hata.js eklenti.js\'ten önce yüklenmeli');
  const js = readFileSync(path.join(kok, 'eklenti', 'eklenti.js'), 'utf8');
  assert.equal((js.match(/\bpopup: '/g) || []).length, 2, 'tr ve en popup iletisi');
  assert.equal((js.match(/\bpopupCopied: '/g) || []).length, 2);
  assert.match(js, /H\.pencereEngellendi\(e\)/);
});
