// 27 Aralık 2026, dördüncü kapanış yarışı: bölünen kişi, tabanda kırık, "T.C. No" ve sessiz bağ. Beklenen değerler elle yazılmıştır.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const AD_SOZU = /^(?:hacı|kuzey|çağrı|evrim|doruk|nimet|şahin|eser|bayram|rıza|umut|sevgi|demir|galip|erdem|engin|muzaffer)$/; // rastgele isimlerden hem günlük sözcük hem ad ya da soyadı olanlar
const calis = (t, G = [], auto = true, lang = 'tr') => { const k = S.newKey(), m = S.maskText(t, k, { lang, auto, manual: G.map(term => ({ term, label: 'AD' })) }); return { ...m, geri: S.restoredToText(S.restoreText(m.masked, S.keyWith(k, m), { lang }).parts) }; };
const tablo = (rows, cols = {}) => { const r = S.maskBook({ sheets: [S.makeSheet('S', rows)] }, S.newKey(), { auto: true, propagate: true, lang: 'tr', sheets: [{ hdr: true, include: true, cols, cells: [], holes: [] }] }); return { ...r, aoa: S.toAOA(r.sheets[0]) }; };
const SOZ = 'Hasta Doktor Hemşire Öğretmen Usta Stajyer Forkliftçi Güvenlik Temizlik Paketleme Kabul Mutfak Resepsiyon Vezne Danışma Nöbetçi Yedek Kilit Anahtar Terazi Kumanda Telsiz Bakım Nöbet Cuma'.split(' ');
const KISI = [['Gülşen Akbulut', 'Tarık Demirel'], ['Ayşe Kaya', 'Mehmet Yılmaz'], ['Elif Nur Koç', 'Ömer İncekara']];

test('tam adı metinde geçen kişiyi öndeki rol sözcüğü bölmez: satır ve madde sonu, cümle içi; ad verilmiş, verilmemiş, otomatik kapalı (25 söz)', () => {
  for (const w of SOZ) for (const [A, B] of KISI) for (const t of [`Devralan: ${A}\n${w} ${A}`, `Devralan: ${A}\n- Rampa ${B}\n- ${w} ${A}`, `${w} ${A}\nDevralan: ${A}`, `* ${w} ${A}\n* ${w} ${B}\n* ${w} ${A}`, `Devralan: ${A}\n${w} ${A} ile görüştü.`]) for (const [G, auto] of [[[A], true], [[], true], [[A], false]]) {
    const x = calis(t, G, auto), a = x.parts.filter(p => p.t && p.v.includes(A.split(' ')[0])).map(p => p.t); assert.ok(a.length >= 1 && new Set(a).size === 1, x.masked); assert.equal(x.geri, t);
    if (/^Devralan/.test(t)) assert.equal(a.length, 2, x.masked); }
});
test('tablo hücresinde de bölünmez (25 söz, sütun seçilmiş ve seçilmemiş)', () => {
  for (const w of SOZ) for (const [A, B] of KISI) for (const cols of [{ 0: { action: 'tag', label: 'AD' } }, {}]) { const a = tablo([['Devralan', 'Not'], [A, `${w} ${A}`], [B, 'yok']], cols).aoa; assert.equal(a[1][1], `${w} ${a[1][0]}`, JSON.stringify(a)); }
});
// Rastgele 500 Türkçe isim (İngilizce Atölyesi sözlüğünün isim türündeki tek sözcüklü karşılıklarından tohumla çekildi); kodda listeleri yoktur.
const ISIM = `fragman imparator kiraz aylak hacı koleksiyon övünme rol eziyet kızıl mahrumiyet hırka ahududu palyaço şüpheli profesör kayma elektrot çözünürlük içecek
tırmanıcı ceket döküm kesinti kuzey üzüntü elitist boy oda vuruş kırlent sıva mürekkep tanıştırma metanet pelerin aksama ortalama usta kulp
uyuşukluk dinçlik hasım kanca uyuşturucu havan eşdeğer orijinal değişken kapsam yelpaze kiriş gösteriş poz çöp şevk denizci canlandırma titreme gelenek
yangın diseksiyon bahçıvan çağlayan atardamar çekişme ekonomi barınma bağırsak yarışma öbek saçılma koleksiyoncu formül şato meyve cüzdan takılma nadirlik yıkım
ilişki deste kalkınma hüner ritüel casus format çatlak ahır kibir canlanma minder masa çağrı çalıştay ayrılış kahverengi aktivist dize evcilleştirme
felsefe panzehir sınır adrenalin imalat evrim karantina tsunami simülasyon talimat şube balayı özsu ışıltı bandaj süperstar doruk seviye direksiyon nöbet
çorba gövde adres atış sanayi verim arsa bronz görgü sorgu buğday hissedar kemancı sığınak veznedar dedektif karmaşa kuğu bukle serseri
hesap galon fıkra biyografi perspektif protesto macera yemin iğne komedi iplik sonraki sipariş mayın ağırlık insanlar askılık ormancılık fıskiye avlu
kano fırsat yönetim raket nimet broşür kabul plastik fırkateyn maaş beklenti pedikür düğüm uydu nine ruh çiçek isim dolaşma seçim
iltihap taşınma şahin rüzgâr gerilim akademi eser yemek topografya karton ribaunt standart cet ustalık sıvı pire palet konuşlanma testere nem
adına arayan şef parlamento balta kitapçık dümen rıhtım avcılık irade hapşırık şeffaflık rafineri fok palmiye soygun büyükelçilik bitiş hazırlık sinirlilik
karga dünya tekme büyü emanet müteahhit fıçı soykırım modem mükemmellik tanımlama bilimkurgu yüzey hırs link çiftçi kodaman eğitimci yaratım cırcırböceği
susuzluk tasarımcı kriterler düzenleme takıntı kongre tarım tırabzan ısıtma işbirlikçi gerçekleşme müsadere mektup mutabakat sokak tören bölge gergedan toplam fayans
öfke güç hasılat seyir ilkbahar koyun konsey ebeveyn kask hap demirci terörist temmuz trompet oryantasyon salıncak kıdemli ego kehanet judo
cüppe koca kasa bağlam reçine delege buluş tırmık nostalji organ madenci bağırsaklar unvan leğen özgüven alışveriş bayram netlik malzeme ütü
poster savurganlık kuzu suçlu milis hata kamu arena çıkış özgeçmiş ihtilaf kondüktör mantık çarpı eşgüdüm gelgit ziyafet sığlık bezginlik sihir
kas alkol hastalık aroma zanaat canlılık yün radar gençler kir tel fantezi mikrometre motosiklet mutluluk matematikçi tava baraka hayat köprü
düşüş kulübe merak başarı havale bilardo imleç rıza staj tahmin mutsuzluk saçmalık analoji antrenör açı öğretmenlik şart yazık jilet önem
platform basınçlandırma elektron şişirme ifadesizlik dizi şerit hobi işkence boyut tayın biyoloji rektör kasvet kadran sarımsak cila baston proje tüketici
romancı marangozluk çekiliş zorunluluk haz kolaylık bağımsızlık jöle mineral kulüp kâhya batı panik başsağlığı umut teyze varsayım yeti hatıra eksiklik
nişan yudum kart kereste yüzme dondurucu diktatör römorkör lütuf sapak savcı meydan yöntem sene arz mezun albüm düşman yükseliş taraf
danışman denge davul kovuşturma ehil kıvılcım telefon tifo büyük yoğurt kazanç sevgi toyluk vakum kalıntı yavru hoşlanma yararlanma kırmızı fiil
teneffüs talip görünürlük girdi sigorta sırıtma başvurma kabine belgelendirme sıcaklık kelebek madencilik balık karaciğer kesilme kaydırak döl sayfa program sprey
işveren hak gökdelen kanguru gerçeküstücü single teknik durgunluk fuar parazit jüri yetim dosya getto radyo taşıyıcı basketbol kazanan prens kat
mesele bela rakam parça dağınıklık tiranlık kombinasyon mum mutfak kolaylaştırıcı şapka demir pırasa gürleme cinsiyet eylemci iniş tütün abi subay`.split(/\s+/);
test('ilke: kendi başına geçen ad soyad, önündeki söz ne olursa olsun aynı numarayı alır (500 rastgele isim × madde, numara, satır, cümle içi, hücre × ad verilmiş, verilmemiş)', () => {
  let ayri = 0; for (const x of ISIM) { const w = x[0].toLocaleUpperCase('tr') + x.slice(1), A = 'Ayşe Kaya', B = 'Mehmet Yılmaz';
    const olc = (m, t, G) => { const a = m.parts.filter(p => p.t && p.v.includes('Kaya')), n = new Set(a.map(p => p.t)); if (n.size > 1) { assert.ok(m.maybe.some(q => !q.ayni), `sessiz bölündü: ${m.masked} ${G}`); return 1; } return 0; };
    let b = 0; for (const t of [`- ${w} ${A}\n- Yemek ${B}\nTakip: ${A}`, `1. ${w} ${A}\n2. Yemek ${B}\n3. ${A}`, `Devralan: ${A}\n${w} ${A}`, `Sabah ${A} geldi, bugün ${w} ${A} aradı.`]) for (const G of [[], [A]]) b += olc(calis(t, G), t, G);
    for (const cols of [{ 0: { action: 'tag', label: 'AD' } }, {}]) { const a = tablo([['Devralan', 'Not'], [A, `${w} ${A}`], [B, 'yok']], cols).aoa; if (!a[1][1].endsWith(a[1][0])) b++; }
    if (b) { ayri++; assert.match(x, AD_SOZU, `${x}: ${b} yerde bölündü`); } }
  assert.ok(ayri < 15, String(ayri));
});
test('öndeki söz ad ya da soyadıysa bütünü gizlenir, ayrı numara verilir ve bildirilir', () => {
  for (const w of ['Boysan', 'Mavisel', 'Payidar', 'Fatma', 'Hasan', 'Çelebioğlu']) for (const G of [[], ['Ayşe Kaya']]) for (const t of [`Devralan: Ayşe Kaya\n${w} Ayşe Kaya`, `Ayşe Kaya geldi; dün ${w} Ayşe Kaya da imzaladı.`, `- ${w} Ayşe Kaya\n- Ayşe Kaya`]) { const x = calis(t, G), tek = x.parts.filter(p => p.t && p.v === 'Ayşe Kaya'); assert.ok(!x.masked.includes(w), x.masked); assert.doesNotMatch(x.masked, /Ayşe|Kaya/); assert.ok(new Set(x.parts.filter(p => p.t && p.v.endsWith('Ayşe Kaya')).map(p => p.t)).size === 2, x.masked); assert.ok(tek.length && x.maybe.some(m => !m.ayni), 'bildirilmedi ' + x.masked); assert.equal(x.geri, t); }
});
test('önündeki sözcük bilinen bir adsa ayrı kişidir', () => { for (const o of ['Hasan', 'Zeynep', 'Murat']) { const x = calis(`Devralan: Ayşe Kaya\n${o} Ayşe Kaya`, ['Ayşe Kaya']); assert.ok(!x.masked.split('\n')[1].includes('[AD_1]'), x.masked); } });
test('Türkçe harfsiz yazılan aynı ad tek numara alır; ikisi de verilmiş iki kişi almaz', () => {
  for (const [a, b] of [['Gamze Aydin', 'Gamze Aydın'], ['Sultan Yildiz', 'Sultan Yıldız'], ['Alperen Incekara', 'Alperen İncekara'], ['Ozlem Isik', 'Özlem Işık'], ['Tugba Yildiz', 'Tuğba Yıldız']]) for (const G of [[], [b]]) for (const [p, q] of [[a, b], [b, a]]) { const x = calis(`${p} toplantıya gelmedi. ${q} izinliymiş.`, G), n = x.parts.filter(z => z.t).map(z => z.t); assert.equal(n.length, 2, x.masked); assert.equal(n[0], n[1], x.masked); }
  const x = calis('Ali Kıl geldi. Ali Kil gitti.', ['Ali Kıl', 'Ali Kil']), n = x.parts.filter(z => z.t).map(z => z.t); assert.notEqual(n[0], n[1], x.masked);
});
test('taban: harfsiz ya da bitişik ikinci yazılışta eskinin gizlediği açılmaz', () => {
  assert.doesNotMatch(calis('Osman\tYeşilyurt kübra ığdır - HiOsman\tYeşilyurt\n* ').masked, /Osman|Yeşilyurt/);
  for (const t of ['Fatih\u00a0Çörekçi\n* Kaya KayaFatihÇörekçi\u200b', 'KayaFatihÇörekçi, Fatih\u00a0Çörekçi']) assert.doesNotMatch(JSON.stringify(tablo([['Kişi', 'Not'], ['Özlem Güneş', t], ['Fatih Çörekçi', 'yok']]).aoa), /Çörekçi|Fatih/);
  assert.doesNotMatch(calis('James Koç-a@b.test geldi', ['James Koç']).masked, /a@b/); assert.doesNotMatch(calis('yazan: ayşe kaya-a@b.test', ['Ayşe Kaya']).masked, /a@b/);
  assert.doesNotMatch(S.maskTexts(['James Koç-a@b.test/James', 'Koç’James KOÇ'], S.newKey(), { lang: 'tr', auto: true, manual: [] }).parts.map(S.partsToText).join('\n'), /a@b/);
  assert.doesNotMatch(calis('Not: İsmail Yeşilyurt geldi. İsmail\tYeşilyurt'.replace('Yeşilyurt geldi', 'Yeşilyurt'.normalize('NFD') + ' geldi')).masked, /smail|ilyurt/);
  for (const [t, acik] of [['Incekara Elif\tİncekara', /[Iİ]ncekara|Elif/], ['Yesilyurt İsmail\tYeşilyurt', /Ye[sş]ilyurt|İsmail/], ['Yaman SuYamanSu', /Yaman|Su/], ["Rapor Demir'Hüseyin\tDemir", /Demir|Hüseyin/], ['Karahan Yesilyurt yok. İsmail\tYeşilyurt', /İsmail|Yeşilyurt/]]) assert.doesNotMatch(calis(t).masked, acik, t);
});
test('addan sonraki "T.C. No" ve İngilizce iyelik "s" gizlenmez', () => {
  for (const b of [' ', '  ', '   ']) for (const c of ['T.C. No: 12', 'T.C No: 12', 'T.C. Kimlik No: 12', 'T. C. No: 12']) for (const G of [[], ['Ayşe Kaya']]) assert.equal(calis(`Sürücü: Ayşe Kaya${b}${c}`, G).masked, `Sürücü: [AD_1]${b}${c}`);
  assert.equal(calis('James Browns report went to Ann. James Brown called.', ['James Brown'], true, 'en').masked, '[NAME_1]s report went to Ann. [NAME_1] called.'); assert.equal(calis("Prepared by: Emily Carter's team", [], true, 'en').masked, "Prepared by: [NAME_1]'s team");
});
test('"Yeni başlayan X Bey", "Müşteri: X Bey" listedeki tek X\'e bağlanır ama bildirilir; aynı kişi olduğu belli olan yerde bildirilmez', () => {
  for (const [i, s] of [['Sezgin', 'Arslan'], ['Tahsin', 'Keskin'], ['Nermin', 'Topçu'], ['Fikret', 'Bektaş']]) { const G = [`${i} ${s}`];
    for (const t of [`${i} ${s} formu imzaladı. Yeni başlayan ${i} Bey henüz kart almadı.`, `${i} ${s} izinli.\nMüşteri: ${i} Bey`, `${i} ${s} izinli.\nMüşteri: ${s} Hanım`, `Kapıda ${i} Bey bekliyor.`, `${i} ${s} geldi. Kapıya gelen ${i} Hanım adres sordu.`]) { const x = calis(t, G), p = x.parts.filter(z => z.t).pop(); assert.ok(p.t.startsWith('AD_1_') , x.masked); assert.deepEqual(x.maybe.map(m => [m.text, m.ayni]), [[p.v, true]], x.masked); assert.equal(x.geri, t); }
    for (const t of [`${i} ${s} geldi. ${i} Bey aradı.`, `Merhaba ${i} Bey,\n${i} ${s} adına kayıt açtık.`, `Amir: ${i} ${s}\nNot: ${i} Bey imzayı yarın atacak.`, `Sayın ${s}, bekleriz. ${i} ${s} geldi.`]) assert.deepEqual(calis(t, G).maybe, [], t);
  }
  const r = tablo([['Ad', 'Not'], ['Sezgin Arslan', 'Müşteri: Sezgin Bey'], ['Oya Bozkurt', 'yeni gelen Oya Hanım']], { 0: { action: 'tag', label: 'AD' } }); assert.deepEqual(r.maybe.map(m => [m.text, m.ayni]), [['Sezgin', true], ['Oya', true]]);
});
