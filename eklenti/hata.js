/*
 * Sırdaş Excel eklentisi: Excel'in verdiği hataları kullanıcının anlayacağı duruma çevirir.
 * Tarayıcıda `SirdasEklentiHata`, Node'da (test) `require('./hata.js')`.
 *
 * Neden ayrı dosya: Excel'in web sürümü maskeli kopyayı (Excel.createWorkbook) yeni pencerede açar. Tarayıcı açılır
 * pencereyi engellerse Office.js kendi içinde "Cannot read properties of undefined (reading 'location')" gibi
 * anlamsız bir hatayla düşer. Kullanıcıya bu ham metni göstermek yerine ne yapacağını söylüyoruz (Aralık 2026).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SirdasEklentiHata = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const metin = e => String((e && (e.message || e.code)) || e || '');
  /** Yeni pencere (açılır pencere) tarayıcı tarafından engellendi mi? */
  function pencereEngellendi(e) {
    const m = metin(e);
    return /reading ['"]location['"]/i.test(m) || /pop-?up/i.test(m) || /window\.open/i.test(m) || /PopupBlocked/i.test(m);
  }
  return { pencereEngellendi, metin };
});
