// 19 Aralık 2026 kararı: otomatik tespitin ad listesi sık Türkçe ilk adlarla genişletildi (ön test: "Şükrü" kaçıyordu).
// Sözcük anlamı da olan adlar (Umut, Yağmur, Defne…) yalnız arkasından büyük harfli bir soyadı gelince ad sayılır.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/core.js');

const adlar = metin => S.maskText(metin, S.newKey(), { auto: true }).parts.filter(p => typeof p !== 'string' && /^AD_/.test(p.t)).map(p => p.v);

test('listede yoktu, artık bulunuyor: sık ilk adlar ad + soyad olarak', () => {
  for (const ad of ['Şükrü Işık', 'Havva Koç', 'Muhammed Er', 'Ayşegül Tan', 'Hacer Öz', 'Ümit Kılınç', 'Yağmur Ekin', 'Defne Şahin', 'Nehir Aksoy', 'Hilal Çelik'])
    assert.deepStrictEqual(adlar(`Bugün ${ad} aradı.`), [ad], ad);
});

test('sık ilk ad tek başına büyük harfle geçince bulunur', () => {
  for (const ad of ['Şükrü', 'Havva', 'Fadime', 'Muhammed', 'Cüneyt']) assert.deepStrictEqual(adlar(`Toplantıya ${ad} gelmedi.`), [ad], ad);
});

test('sözcük anlamı olan ad tek başına, cümle başında ya da tarihte ad sayılmaz', () => {
  for (const metin of ['Umut verici bir sonuç.', 'Dilek ve şikâyet kutusu dolu.', 'Yağmur yüzünden sevkiyat gecikti.', 'Emin değilim, yarın bakarız.',
    'Teslim 15 Kasım Pazartesi.', 'Cuma günü sayım var.', 'Eylül ayında kapanış.', 'Güven ortamı önemli.', 'Özgür yazılım kullanıyoruz.'])
    assert.deepStrictEqual(adlar(metin), [], metin);
});
