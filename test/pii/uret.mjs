// Türkçe kişisel veri ölçüm setini üretir: node test/pii/uret.mjs  →  test/pii/tr-pii.jsonl
//
// Neden kendi setimiz: açık Türkçe setler (BTX24/turkish-privacy-pii-ner, CC BY 4.0) Hugging Face'te; bu set her PR'da
// ağsız çalışsın diye depoda, sabit tohumla üretilir. Değerler uydurmadır (geçerli sağlama haneli TCKN, VKN, IBAN, kart),
// adlar ve adresler gerçek kişilere ait değildir. Dış seti ölçmek için: node tools/pii-olcum.mjs --set <dosya.jsonl>.
//
// Her satır: { id, metin, etiketler: [{ tur, a, b, deger }], zor, not }
// "zor": kuralın bilinçli olarak kaçırabileceği biçimler (küçük harfli ad, listede olmayan ad, etiketsiz VKN, numaralı
// sokak). "saha": kurala bakılmadan, insanların yazdığı gibi yazılmış biçimler. Ölçüm kolay, zor ve saha için ayrı yazılır;
// test eşikleri kolay satırlarda sıkıdır. Sahayı anlatan sayı "saha" grubununkidir (SIR-03).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../../src/core.js');

let tohum = 20261214;
const rnd = () => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return tohum / 2147483648; };
const sec = a => a[Math.floor(rnd() * a.length)];
const hane = n => Array.from({ length: n }, () => Math.floor(rnd() * 10)).join('');

function tckn() { for (;;) { const s = String(1 + Math.floor(rnd() * 9)) + hane(10); if (S.validTCKN(s)) return s; } }
function vkn() { for (;;) { const s = hane(10); if (S.validVKN(s)) return s; } }
function kart() {
  for (;;) { const s = '4' + hane(15); if (S.luhn(s)) return s.replace(/(\d{4})(?=\d)/g, '$1 '); }
}
function iban(gruplu = true) {
  const govde = hane(5) + '0' + hane(16);
  const sayi = govde + '2927' + '00'; // TR = 29 27
  let m = 0; for (const c of sayi) m = (m * 10 + +c) % 97;
  const s = 'TR' + String(98 - m).padStart(2, '0') + govde;
  return gruplu ? s.replace(/(.{4})(?=.)/g, '$1 ') : s;
}

const ILK = ['Ayşe', 'Mehmet', 'Zeynep', 'Mustafa', 'Elif', 'Hakan', 'Selin', 'Burak', 'Gamze', 'Kerem', 'Esra', 'Murat'];
const SEYREK = ['Doruk', 'Nehir', 'İlkay', 'Tunç', 'Defne', 'Atlas', 'Mira', 'Koray'];
const SOY = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Aydın', 'Öztürk', 'Arslan', 'Doğan', 'Kılıç', 'Aksoy', 'Erdem'];
const MAH = ['Atatürk', 'Cumhuriyet', 'Fevzi Çakmak', 'Yenişehir', 'Barbaros', 'Kazım Karabekir'];
const SOK = ['Gül', 'Lale', 'Menekşe', 'Çınar', 'Papatya', 'Ihlamur'];
const ILCE = ['Kadıköy/İstanbul', 'Çankaya/Ankara', 'Bornova/İzmir', 'Nilüfer/Bursa', 'Tepebaşı/Eskişehir'];
const FIRMA_AD = ['Yıldız Lojistik', 'Kuzey Yapı', 'Mavi Deniz Gıda', 'Anadolu Makine', 'Ege Tekstil', 'Atlas Enerji'];

const satirlar = [];
// parcalar: düz metin ya da [tur, deger]; ofsetler birleştirirken hesaplanır.
function ekle(parcalar, { zor = false, saha = false, not = '' } = {}) {
  let metin = ''; const etiketler = [];
  for (const p of parcalar) {
    if (typeof p === 'string') { metin += p; continue; }
    const [tur, deger] = p; etiketler.push({ tur, a: metin.length, b: metin.length + deger.length, deger }); metin += deger;
  }
  satirlar.push({ id: 'tr-' + String(satirlar.length + 1).padStart(3, '0'), metin, etiketler, zor, ...(saha ? { saha } : {}), not });
}
const ad = () => sec(ILK) + ' ' + sec(SOY);
const tel = () => sec([
  () => `0${sec(['532', '505', '544', '555'])} ${hane(3)} ${hane(2)} ${hane(2)}`,
  () => `+90 (${sec(['532', '542', '507'])}) ${hane(3)}-${hane(2)}-${hane(2)}`,
  () => `0${sec(['212', '312', '232'])} ${hane(3)} ${hane(2)} ${hane(2)}`,
  () => `5${sec(['32', '05', '44'])}${hane(7)}`
])();
const adres = () => `${sec(MAH)} Mah. ${sec(SOK)} Sok. No:${1 + Math.floor(rnd() * 90)} D:${1 + Math.floor(rnd() * 12)} ${sec(ILCE)}`;
const eposta = (a) => a.toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(' ', '.') + '@' + sec(['ornek.com.tr', 'firma.com', 'posta.net']);
// Plaka biçimi: 1 harf → 4–5 hane, 2 harf → 3–4 hane, 3 harf → 2–3 hane.
const plaka = () => { const h = sec(['T', 'KM', 'YZ', 'ABC', 'DRS']); return `${sec(['34', '06', '35', '16', '26'])} ${h} ${hane(sec({ 1: [4, 5], 2: [3, 4], 3: [2, 3] }[h.length]))}`; };
const ip = () => `${10 + Math.floor(rnd() * 180)}.${Math.floor(rnd() * 255)}.${Math.floor(rnd() * 255)}.${1 + Math.floor(rnd() * 250)}`;
const firma = () => `${sec(FIRMA_AD)} ${sec(['A.Ş.', 'Ltd. Şti.', 'Anonim Şirketi'])}`;

for (let i = 0; i < 6; i++) {
  // Kolay: kalıplar ve etiketli alanlar
  const k = ad();
  ekle(['Sayın ', ['AD', k], ', başvurunuz alındı. T.C. kimlik no: ', ['TCKN', tckn()], '.']);
  ekle(['Müşteri: ', ['AD', ad()], ' | Tel: ', ['TEL', tel()], ' | E-posta: ', ['EPOSTA', eposta(k)]]);
  ekle(['Ödemeyi ', ['IBAN', iban(true)], ' hesabına yapın; alıcı ', ['AD', ad()], '.']);
  ekle(['Teslimat adresi: ', ['ADRES', adres()], '.']);
  ekle(['Fatura ', ['FIRMA', firma()], ' adına, Vergi No: ', ['VKN', vkn()], ' olarak kesilsin.']);
  ekle(['Araç ', ['PLAKA', plaka()], ' rampaya 14:30\'da yanaştı, sürücü ', ['AD', ad()], '.']);
  ekle(['Kart ', ['KART', kart()], ' ile ödeme reddedildi.']);
  ekle(['Sunucuya ', ['IP', ip()], ' adresinden giriş denendi.']);
  ekle(['Yetkili: ', ['AD', ad()], ', cep ', ['TEL', tel()], '.']);
  ekle(['IBAN: ', ['IBAN', iban(false)], ' (', ['FIRMA', firma()], ')']);
  // Zor: sahada sık görülen ama kuralın tutması güç biçimler
  const s = ad();
  ekle([['AD', s], '\'ın izin talebi onaylandı, ', ['AD', s.split(' ')[0]], ' Hanım pazartesi dönüyor.'], { zor: true, not: 'ekli ad ve tek ad' });
  ekle(['Görüşme ', ['AD', sec(SEYREK) + ' ' + sec(SOY)], ' ile yapıldı.'], { zor: true, not: 'ad listesinde olmayan ilk ad' });
  ekle(['not: ', ['AD', ad().toLocaleLowerCase('tr')], ' yarın arayacak, numarası ', ['TEL', `0${sec(['532', '544'])}-${hane(3)}-${hane(4)}`]], { zor: true, not: 'küçük harfli ad, 3-4 gruplu telefon' });
  ekle(['Adres ', ['ADRES', `${sec(MAH)} Mahallesi ${1000 + Math.floor(rnd() * 900)}. Sokak No ${1 + Math.floor(rnd() * 40)}`], ' olarak güncellendi.'], { zor: true, not: 'numaralı sokak, "No" iki noktasız' });
  ekle(['tedarikçi vkn ', ['VKN', vkn()], ', ', ['FIRMA', `${sec(FIRMA_AD)} San. ve Tic. A.Ş.`]], { zor: true, not: 'küçük harf vkn etiketi, San. ve Tic.' });
  ekle(['MÜŞTERİ ', ['AD', ad().toLocaleUpperCase('tr')], ' ŞİKÂYETİNİ YİNELEDİ.'], { zor: true, not: 'tamamı büyük harf' });
  // Olumsuz: kişisel veri yok; yanlış alarm burada ölçülür
  ekle([`Sipariş ${hane(11)} için ${10 + Math.floor(rnd() * 90)} adet palet hazırlandı.`], { not: 'olumsuz: geçersiz 11 hane' });
  ekle([`Proje TR-${2026 + i} kapsamında ${hane(2)} TL bütçe ayrıldı, toplantı 12.01.2027'de.`], { not: 'olumsuz: TR ön eki ve tarih' });
  ekle([`Depo ${sec(['A', 'B', 'C'])}${hane(2)} rafındaki ${hane(4)} kodlu ürün sayıldı; Ankara deposuna 34 koli gitti.`], { not: 'olumsuz: raf ve ürün kodu, şehir adı' });
}

// Saha yazılışları (23 Aralık 2026): kuralın hedeflediği biçimden değil, insanların formda ve mesajda yazdığı biçimden.
const grupla = (v, ...g) => { let i = 0; return g.map(n => v.slice(i, i += n)); };
const ascii = s => s.replace(/[çğıöşüÇĞİÖŞÜ]/g, c => 'cgiosuCGIOSU'['çğıöşüÇĞİÖŞÜ'.indexOf(c)]);
for (let i = 0; i < 4; i++) {
  const Z = not => ({ saha: true, not });
  ekle(['TC si ', ['TCKN', grupla(tckn(), 3, 3, 3, 2).join(sec([' ', '-']))], ' olan sürücü geldi.'], Z('ayraçlı kimlik no'));
  ekle(['Hesap ', ['IBAN', iban(true).toLowerCase()], ' olacak.'], Z('küçük harfli IBAN'));
  ekle(['iban ', ['IBAN', iban(true).replace(/ /g, '-')], ' dekont ektedir'], Z('tireli IBAN'));
  ekle(['IBAN no: ', ['IBAN', iban(true).slice(2)], ' alıcıya iletildi.'], Z('ülke kodu yazılmamış IBAN'));
  ekle(['Ara ', ['TEL', `05${sec(['32', '44', '55'])}/${hane(3)} ${hane(2)} ${hane(2)}`], ' numarasını.'], Z('eğik çizgili telefon'));
  ekle([['AD', ascii(ad())], ' vardiyaya gelmedi.'], Z('Türkçe harfsiz ad'));
  ekle([['AD', ascii(ad()).toUpperCase()], ' vardiyaya gelmedi.'], Z('Türkçe harfsiz büyük ad'));
  ekle(['Sevk: ', ['ADRES', `${sec(MAH)} Mah. ${sec(SOK)} Cad. No:${1 + i}`.toLocaleUpperCase('tr')], ' .'], Z('büyük harfli adres'));
  ekle(['Çekici ', ['PLAKA', plaka().replace(/ /g, '-')], ' kapıda.'], Z('tireli plaka'));
  ekle(['plaka ', ['PLAKA', plaka().toLowerCase()], ' kapıda'], Z('küçük harfli plaka'));
}

// Denetimin elle yazdığı liste (22 Aralık 2026, SIR-01): kural yazılırken bakılmadı. Kuralın bugün kaçırdığı yazılışlar
// bilerek içeride; kaçan bir satır buradan silinmez, kural iyileşince kendiliğinden bulunur. [not, önce, tür, değer, sonra]
const T1 = '48273916550', I1 = '0006 1005 1978 6457 8413 26', I = 'TR33 ' + I1;
const EL = [
  ['düz kimlik no', 'Kimlik ', 'TCKN', T1, ' kayıtlı'], ['harfe bitişik kimlik no', 'TCKN', 'TCKN', T1, ''], ['yazım hatalı kimlik no', 'TC kimlik no: ', 'TCKN', '48273916511', ''],
  ['bitişik IBAN', '', 'IBAN', I.replace(/ /g, ''), ''], ['noktalı IBAN', '', 'IBAN', I.replace(/ /g, '.'), ''], ['çift boşluklu IBAN', '', 'IBAN', I.replace(/ /g, '  '), ''], ['satıra bölünmüş IBAN', '', 'IBAN', 'TR33 0006 1005 1978\n6457 8413 26', ''],
  ['0(532)', '', 'TEL', '0(532) 123 45 67', ''], ['0 532', '', 'TEL', '0 532 123 45 67', ''], ['+90 (532)', '', 'TEL', '+90 (532) 123 45 67', ''], ['532 1234567', '', 'TEL', '532 1234567', ''],
  ['0532 123 4567', '', 'TEL', '0532 123 4567', ''], ['0532-1234567', '', 'TEL', '0532-1234567', ''], ['444 numarası', '', 'TEL', '444 0 123', ' dahili'], ['0850 numarası', '', 'TEL', '0850 222 33 44', ''], ['sıfırsız sabit telefon', 'Tel: ', 'TEL', '216 555 11 22', ''],
  ['[at] ile e-posta', '', 'EPOSTA', 'ali.veli [at] sirket.com', ''], ['artılı e-posta', '', 'EPOSTA', 'a.b+c@x.co', ''],
  ['küçük harfli ad', '', 'AD', 'ahmet yılmaz', ' rampada'], ['çift soyadı', '', 'AD', 'Elif Kaya-Demir', ' geldi'], ['yabancı ad', '', 'AD', 'John Smith', ' approved'],
  ['üç adlı', '', 'AD', 'Mehmet Ali Can Yıldırım', ' geldi'], ['nadir ad', '', 'AD', 'Berfin Tekdal', ' geldi'], ['listede olmayan ad', '', 'AD', 'Şilan Aktürkoğlu', ' geldi'], ['Suriyeli ad', '', 'AD', 'Muhammed El Hüseyin', ' geldi'], ['Hn. kısaltması', '', 'AD', 'Fatma', ' Hn. aradı'],
  ['bitişik plaka', '', 'PLAKA', '34ABC123', ' geldi'], ['küçük harfli plaka, söz yok', '', 'PLAKA', '34 abc 123', ' geldi'], ['beş haneli plaka', '', 'PLAKA', '34 A 12345', ' geldi'],
  ['Mh. kısaltması', '', 'ADRES', 'Cumhuriyet Mh. Atatürk Cd. No:5 Avcılar', ''], ['kapı/daire eğik çizgili', '', 'ADRES', 'Bağdat Cad. No 120/4 Kadıköy', ''], ['Kat ile adres', '', 'ADRES', 'İstiklal Caddesi No: 12 Kat 3 Beyoğlu', ''], ['No yazılmamış sokak', '', 'ADRES', 'Gül Sk. 5/2 Çankaya Ankara', ''],
  ['bulvar', '', 'ADRES', 'Atatürk Bulvarı 45 Ankara', ''], ['köy adresi', '', 'ADRES', 'Yeşilköy Köyü No 3 Bolu', ''], ['OSB adresi', '', 'ADRES', 'Dudullu OSB 2. Cadde No 7', ''], ['site adresi', '', 'ADRES', 'Mavi Şehir Sitesi B Blok D:12 Çiğli', ''], ['küçük harfli adres', '', 'ADRES', 'cumhuriyet mah. atatürk cad. no:5', ''],
  ['sağlaması tutmayan kart', '', 'KART', '4543 1234 5678 9010', ' ->'], ['VD ile vergi no', 'Marmara VD ', 'VKN', '6208910364', ''], ['V.No', 'V.No: ', 'VKN', '6208910364', ''],
  ['LTD.ŞTİ. bitişik', '', 'FIRMA', 'YILDIZ TEKSTİL LTD.ŞTİ.', ' ile'], ['noktasız AŞ', '', 'FIRMA', 'Yıldız Lojistik AŞ', ' ile'], ['San. ve Tic. Ltd. Şti.', '', 'FIRMA', 'Yıldız Tekstil San. ve Tic. Ltd. Şti.', ''],
  ['IPv6', '', 'IP', '2001:0db8:85a3::8a2e:0370:7334', '']
];
if (!S.validTCKN(T1)) throw new Error('T1 sağlaması tutmuyor');
for (const [not, once, tur, deger, sonra] of EL) ekle([once, [tur, deger], sonra], { saha: true, not });
ekle([['AD', 'Yılmaz'], ', ', ['AD', 'Ahmet']], { saha: true, not: 'soyadı önce' });

writeFileSync(new URL('./tr-pii.jsonl', import.meta.url), satirlar.map(s => JSON.stringify(s)).join('\n') + '\n');
console.log(`${satirlar.length} satır, ${satirlar.reduce((n, s) => n + s.etiketler.length, 0)} etiket yazıldı.`);
