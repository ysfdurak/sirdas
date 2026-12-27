// 16 Aralık 2026, düzeltmelerin bağımsız denetimi (N1–N20). Her test o listedeki bir yeniden üretimdir; eski çekirdekte kırmızıdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');
const { STR, singular } = require('../src/i18n.js');

const OPT = { numbers: true, dates: true, lang: 'tr' };
function mask(rows, cols, { factor = 2.4731, shift = 147, lang = 'tr' } = {}) {
  const key = S.newKey(); key.factor = factor; key.dayShift = shift;
  const r = S.maskBook({ sheets: [S.makeSheet('T', rows.split(' / ').map(x => x.split('|')))] }, key, { sheets: [{ hdr: true, cols: Object.fromEntries(Object.entries(cols).map(([c, a]) => [c, { action: a }])) }], propagate: true, lang });
  S.commit(key, r); return { key, r, out: S.toAOA(r.sheets[0]) };
}
const open = (text, key, o = {}) => { const r = S.restoreText(text, key, { ...OPT, ...o }); return { ...r, text: S.restoredToText(r.parts), maybe: r.unsure.map(u => u.from + (u.on ? '+' : '-')) }; };
const K = () => mask('Operasyon|Tutar|Adet / Mavi Köprü|120000|14 / Demir Yol|80000|250 / Kuzey|12500|9', { 0: 'tag', 1: 'scale' }).key;
const green = r => r.leaks.total === 0 && r.near.total === 0;
/** Gizlenen değerin notta başka yazılışı: { out: maskeli not, near: ['metin:neden'] } */
const note = (head, value, action, text, other = 'Sabit Değer') => { const m = mask(`${head}|Not / ${value}|${text} / ${other}|z`, { 0: action }); return { ...m, out: m.out[1][1], near: m.r.near.list.map(x => x.value + ':' + x.kind), back: open(m.out[1][1], m.key).text }; };

test('N1: virgülle ayrılmış yanıtta tutar ve tarih de açılır; başlıksız satır, liste ve toplam dahil', () => {
  const k = K();
  for (const [a, b] of [['Operasyon,Tutar,Adet\n[OPERASYON_1],296772,14\n[OPERASYON_2],197848,250', 'Operasyon,Tutar,Adet\nMavi Köprü,120000,14\nDemir Yol,80000,250'], ['[OPERASYON_1],296772,14', 'Mavi Köprü,120000,14'], ['Adet,Tutar\n14,296772\n250,197848', 'Adet,Tutar\n14,120000\n250,80000'],
    ['Operasyon,Tutar\n[OPERASYON_1],296772\nToplam,525533.75', 'Operasyon,Tutar\nMavi Köprü,120000\nToplam,212500'], ['296772,197848,30914', '120000,80000,12500']]) { const r = open(a, k); assert.equal(r.text, b); assert.deepEqual(r.maybe, []); }
  assert.match(open('Toplam 296.772,50 TL, yani 1,5 katı', k).text, /^Toplam 120\.000,\d+ TL, yani 1,5 katı$/, 'Türkçe ondalık virgül hücre ayırıcı sayılmaz');
  const d = mask('Müşteri|Tutar|Tarih / Öztürk, Mehmet|1250,50|02.03.2026 / Demir Yol|80000|16.03.2026', { 0: 'tag', 1: 'scale', 2: 'date' }).key;
  assert.equal(open('Müşteri,Tutar,Tarih\n[MUSTERI_1],3092.61,27.07.2026\n[MUSTERI_2],197848,10.08.2026', d).text, 'Müşteri,Tutar,Tarih\n"Öztürk, Mehmet",1250.50,02.03.2026\nDemir Yol,80000,16.03.2026', 'virgüllü ad tırnağa alınır, ondalık nokta kalır');
});

test('N2: para biriminden sonraki satırın ya da sözcüğün sayısı tutar sayılmaz', () => {
  assert.equal(open('Tutar: 296772 2400 1500 150 4050', K()).text.slice(0, 14), 'Tutar: 120000 '); assert.ok(open('Tutar: 296772 150 4050', K()).unsure.every(u => !/150 405/.test(u.from)), '150 ve 4050 iki ayrı sayıdır');
  for (const factor of [2.4731, 0.7312, 1.15, 2.6]) {
    const { key, out } = mask('Operasyon|Tutar / Mavi Köprü|120000 / Demir Yol|80000 / Kuzey|12500', { 0: 'tag', 1: 'scale' }, { factor }), v = out.slice(1).map(r => r[1]);
    const r = open(`1. [OPERASYON_1]: ${v[0]} TL\n2. [OPERASYON_2]: ${v[1]} TL\n3. [OPERASYON_3]: ${v[2]} TL\n4. Diğer`, key);
    assert.equal(r.text, '1. Mavi Köprü: 120000 TL\n2. Demir Yol: 80000 TL\n3. Kuzey: 12500 TL\n4. Diğer'); assert.deepEqual(r.maybe, []);
    for (const t of ['\n2026 yılında', '\n2 ay sonra', ' 2 müşteri', ' 14 adet', '\n\n2. madde']) assert.equal(open(`Toplam ${v[0]} TL${t}`, key).text, `Toplam 120000 TL${t}`, t);
    assert.equal(open(`${v[0]} USD\n3 items; $${v[0]}; TL ${v[0]}`, key).text, '120000 USD\n3 items; $120000; TL 120000');
  }
});

test('N3: yanıta eklenen KDV ve birim tutar sütunu açılır; pay, adet ve kod sütunu çevrilmez', () => {
  const k = K(), r = open('Operasyon\tTutar\tKDV\tPay\tAdet\tBirim\tVergi No\n[OPERASYON_1]\t296772\t59354,4\t0,565\t14\t21198\t1234567890\n[OPERASYON_2]\t197848\t39569,6\t0,376\t250\t791,39\t1234567891\n[OPERASYON_3]\t30914\t6182,8\t0,059\t9\t3434,89\t1234567892', k);
  assert.deepEqual(r.text.split('\n').slice(1).map(l => l.split('\t').filter((_, i) => i !== 5)), [['Mavi Köprü', '120000', '24000', '0,565', '14', '1234567890'], ['Demir Yol', '80000', '16000', '0,376', '250', '1234567891'], ['Kuzey', '12500', '2500', '0,059', '9', '1234567892']]);
  assert.ok(r.text.includes('\t320\t')); assert.deepEqual(r.maybe, []);
  const one = open('| Operasyon | Tutar | KDV |\n|---|---|---|\n| [OPERASYON_1] | 296772 | 59354,4 |', k); assert.match(one.text, /\| 24000 \|/); assert.deepEqual(one.maybe, ['59354,4+'], 'tek satırda kanıt yok: çevrilir ve listelenir');
  const j = JSON.parse(S.restoreStruct('[{"op":"[OPERASYON_1]","Tutar":296772,"Adet":14,"pay":0.565,"ek":59354.4},{"op":"[OPERASYON_2]","Tutar":197848,"Adet":250,"pay":0.376,"ek":39569.6}]', 'json', k, OPT).text);
  assert.deepEqual(j.map(x => [x.Tutar, x.Adet, x.pay, x.ek]), [[120000, 14, 0.565, 24000], [80000, 250, 0.376, 16000]]);
  const sira = open('Operasyon\tSıra\tTutar\n[OPERASYON_1]\t3\t296772\n[OPERASYON_2]\t2\t197848', k).text; assert.match(sira, /\t3\t120000\n.*\t2\t80000/, 'küçük tam sayı kanıt sayılmaz');
});

test('N4: yapıştırılan JSON geçerli JSON kalır; oran bölünmez, tırnaklı ad kaçışlı yazılır', () => {
  const key = mask('Operasyon|Tutar / Mavi "K" Köprü|120000 / Demir Yol|80000', { 0: 'tag', 1: 'scale' }).key;
  for (const t of ['{"tutar":296772,"pay":0.565}', '[{"ad":"[OPERASYON_1]","tutar":296772,"pay":0.376,"not":"toplam 296.772 TL\\n2 kişi"}]', '{"a":[296772,14],"ic":{"Tutar":197848,"adet":2400,"boş":null,"var":true}}']) {
    const r = open(t, key), o = JSON.parse(r.text), src = JSON.parse(t); assert.deepEqual(r.maybe, [], t);
    if (src.pay) assert.deepEqual(o, { tutar: 120000, pay: 0.565 }); else if (src.a) assert.deepEqual(o, { a: [120000, 14], ic: { Tutar: 80000, adet: 2400, 'boş': null, var: true } });
    else assert.deepEqual(o, [{ ad: 'Mavi "K" Köprü', tutar: 120000, pay: 0.376, not: 'toplam 120.000 TL\n2 kişi' }]);
  }
  assert.equal(open('Sonuç:\n```json\n{"tutar":296772,"pay":0.565}\n```\nToplam 296.772 TL', key).text, 'Sonuç:\n```json\n{"tutar":120000,"pay":0.565}\n```\nToplam 120.000 TL');
  const r = open('{"KDV":59354.4}', key, { numState: { 0: false } }); assert.equal(r.text, '{"KDV":59354.4}'); assert.equal(r.unsure.length, 1, 'seçim JSON içinde de çalışır');
});

test('N5: rakama, koda ya da büyük harfle başlayan sözcüğe bitişik ad gizlenir; küçük harfle bitişik olan listelenir', () => {
  for (const [t, m] of [['2026Zümrüt Konak raporu', '2026[PROJE_1] raporu'], ['Zümrüt Konak2026', '[PROJE_1]2026'], ['ProjeZümrüt Konak', 'Proje[PROJE_1]'], ['Zümrüt Konak2', '[PROJE_1]2']]) { const x = note('Proje', 'Zümrüt Konak', 'tag', t); assert.equal(x.out, m); assert.ok(green(x.r)); assert.equal(x.back, t); }
  assert.deepEqual(note('Proje', 'Zümrüt Konak', 'tag', 'projezümrüt konak').near, ['projezümrüt konak:glue']);
  for (const t of ['kalite', 'masaüstü', 'Aliağa']) assert.ok(green(note('Ad', 'Ali', 'tag', t).r), t);
});

test('N6: ters sıralı, tırnaklı, bölü işaretli ve e-postadaki ad gizlenir; araya ad giren ve virgüllü liste bildirilir', () => {
  for (const [v, t] of [['Mehmet Öztürk', 'Öztürk, Mehmet'], ['Mehmet Öztürk', 'ÖZTÜRK Mehmet'], ['Mavi Köprü', 'Köprü, Mavi'], ['Mavi Köprü', 'Mavi/Köprü'], ['Mavi Köprü', 'Mavi (Köprü)'], ['Mehmet Öztürk', 'mehmet.ozturk@x.com'], ['Ayşe Nur Kaya', 'Kaya, Ayşe Nur']]) {
    const x = note('Ad', v, 'tag', t + ' geldi'); assert.match(x.out, t.includes(',') ? /^\[AD_(\d)_SON\], \[AD_\1_ILK\] geldi$/ : /^\[AD_\d\](@x\.com)? geldi$/, t); assert.ok(green(x.r), t); if (/[@,]/.test(t)) assert.equal(x.back, t + ' geldi');
  }
  assert.equal(note('Proje', 'Zümrüt Konak', 'tag', 'Zümrüt “Konak” projesi').out, '[PROJE_1] projesi');
  assert.equal(note('Proje', 'Zümrüt Konak', 'tag', '"Zümrüt" Konak projesi').out, '[PROJE_1] projesi');
  for (const [v, t, n] of [['Mehmet Öztürk', 'Mehmet Can Öztürk', 'name'], ['Mavi Köprü', 'Mavi, Köprü', 'spell'], ['Mavi Köprü', 'köprü mavi', 'order']]) assert.deepEqual(note('Ad', v, 'tag', t).near, [t + ':' + n]);
});

test('N7 + N11: 20260302 ve "2026 Mart 2" gizlenir; yılı yazılmamış gün listelenir', () => {
  for (const t of ['20260302', '2026 Mart 2', 'IMG_20260302_1']) { const x = note('Tarih', '02.03.2026', 'date', t, '14.11.2031'); assert.match(x.out, /\[TARIH_1\]/, t); assert.ok(green(x.r), t); if (!/Mart/.test(t)) assert.equal(x.back, t); }
  for (const t of ['2 Mart', 'March 2', '02.03', '2 Martta']) assert.deepEqual(note('Tarih', '02.03.2026', 'date', t, '14.11.2031').near, [t + ':day']);
  for (const t of ['2 Mart 2025', '02.03 kg', '02.03 USD', '2.03', '%02.03', '3 Mart', '20260303']) assert.ok(green(note('Tarih', '02.03.2026', 'date', t, '14.11.2031').r), t);
  const b = { sheets: [S.makeSheet('T', [['Tarih', 'Kod'], ['02.03.2026', '20260302']], [['Tarih', 'Kod'], ['02.03.2026', 20260302]])] }, key = S.newKey(), r = S.maskBook(b, key, { sheets: [{ hdr: true, cols: { 0: { action: 'date' } } }], propagate: true }); S.commit(key, r);
  const o = S.toAOA(r.sheets[0])[1][1]; assert.match(o, /^\[TARIH_\d\]$/); assert.strictEqual(S.restoreValue(o, key, { typed: true }, 'Kod').value, 20260302);
});

test('N8: sayı biçimindeki ad gizlenir; hücre ekranda etiketle görünür, biçimi koruyan çıktı sayıyı saklar', () => {
  const b = { sheets: [S.makeSheet('T', [['Proje', 'Adet'], ['Zümrüt Konak', '12 Zümrüt Konak'], ['Kuzey Hattı', '7 kg']], [['Proje', 'Adet'], ['Zümrüt Konak', 12], ['Kuzey Hattı', 7]])], formats: ['0" Zümrüt Konak"', '0" kg"'] };
  const r = S.maskBook(b, S.newKey(), { sheets: [{ hdr: true, cols: { 0: { action: 'tag' } } }], propagate: true });
  assert.equal(S.toTSV(r.sheets[0], 'tr', b.sheets[0].rows), 'Proje\tAdet\n[PROJE_1]\t12 [PROJE_1]\n[PROJE_2]\t7 kg'); assert.equal(r.sheets[0].rows[1][1].raw, 12);
  assert.deepEqual(r.formats, { '0" Zümrüt Konak"': '0" [PROJE_1]"' }); assert.ok(green(r));
  const k = S.maskBook(b, S.newKey(), { sheets: [{ hdr: true, cols: { 0: { action: 'tag' } } }], propagate: false }); assert.equal(k.leaks.total, 2, 'yayma kapalıyken sızıntı sayılır');
});

test('N9: bağlantıda yüzde kodlu yazılan ad gizlenir ve bağlantı aynen geri gelir', () => {
  for (const u of ['https://x.com/?m=Mavi%20K%C3%B6pr%C3%BC&s=1', 'https://x.com/Mavi+K%C3%B6pr%C3%BC', 'https://x.com/Mavi%20K%F6pr%FC']) { const x = note('Ad', 'Mavi Köprü', 'tag', u); assert.ok(!/Mavi|K%/.test(x.out), x.out); assert.ok(green(x.r)); assert.equal(x.back, u); }
  for (const t of ['%20 indirim', 'KDV %20 5000', '100%25 pamuk']) assert.equal(note('Ad', 'Mavi Köprü', 'tag', t).out, t);
});

test('N10: yuvarlanmış tutar listelenir; alakasız ve çok değere uyan tutar listelenmez', () => {
  for (const t of ['412 bin TL', '412,3 bin TL', '412K', '0,41 milyon', '412.300 TL']) assert.equal(note('Tutar', '412345', 'scale', t, '777777').near.length, 1, t);
  for (const t of ['413 bin TL', '412 bin adet', '400.000 TL', '0,4 milyon']) assert.ok(green(note('Tutar', '412345', 'scale', t, '777777').r), t);
  const cok = mask('Tutar|Not / ' + Array.from({ length: 9 }, (_, i) => `${412100 + i * 31}|bütçe 412 bin TL`).join(' / '), { 0: 'scale' }); assert.ok(green(cok.r));
});

test('N12: gizlenen sütun açık iki sütunun çarpımıysa bir kez uyarılır; biri de gizlenince uyarı kalkar', () => {
  const t = 'Ad|Adet|Birim Fiyat|Tutar / A|5|250|1.250,00 / B|10|125,5|1.255,00 / C|25|99,9|2.497,50';
  assert.deepEqual(mask(t, { 3: 'scale' }).r.near.calc.map(c => [c.header, c.by, c.op]), [['Tutar', ['Adet', 'Birim Fiyat'], '×']]);
  assert.deepEqual(mask(t, { 2: 'scale', 3: 'scale' }).r.near.calc, []);
  assert.deepEqual(mask('Ad|X|Y|Tutar / A|5|250|900 / B|10|125|700', { 3: 'scale' }).r.near.calc, []);
});

test('N13: telefon parantezi ve artı işaretiyle bütün gizlenir', () => {
  const x = note('Telefon', '0532 123 45 67', 'tag', 'Ara: +90 532 123 45 67 ya da (0532) 1234567.', '0533 000 00 00');
  assert.equal(x.out, 'Ara: [TELEFON_1] ya da [TELEFON_1].'); assert.equal(x.back, 'Ara: +90 532 123 45 67 ya da (0532) 1234567.', 'etiket tek, yazılış yerinden geri gelir');
});

test('N14 + N15: JSON türü ve cümledeki yazılış, XML öğe adı ve DOCTYPE geri açınca aynen kalır', () => {
  const j = '{"tutar":412345.5,"liste":["412345.5",412345.5],"not":"412.345,50 TL borç, 2 Mart 2026","ic":"{\\"t\\":412345.5}","an":"2026-03-02T10:00:00Z","gun":"2026-03-02"}', key = S.newKey(), m = S.maskStruct(j, 'json', key, { rules: { tutar: { action: 'scale' }, gun: { action: 'tag' } } }); S.commit(key, m);
  assert.ok(!/412/.test(m.masked)); assert.equal(S.restoreStruct(m.masked, 'json', key, OPT).text, j); assert.equal(open(m.masked, key).text, j, 'yapıştırılınca da');
  const x = '<!DOCTYPE k [<!ENTITY m "Mavi Köprü">]>\n<k><ad>Mavi Köprü</ad><Mavi_Köprü>1</Mavi_Köprü></k>', k2 = S.newKey(), y = S.maskStruct(x, 'xml', k2, { rules: { 'k/ad': { action: 'tag' } } }); S.commit(k2, y);
  assert.match(y.masked, /<Mavi_Köprü>1<\/Mavi_Köprü>/); assert.ok(y.leaks.list.some(l => l.where.path === 'k/Mavi_Köprü'), 'gizlenemeyen öğe adı bildirilir'); assert.equal(S.restoreStruct(y.masked, 'xml', k2, OPT).text, x);
});

test('N16 + N17: adet sütunundaki aynı sayı etiketlenmez, listelenir; kısmi tabloda da bölünmez', () => {
  const { r, out, key } = mask('Ad|Tutar|Adet / A|1000|2000 / B|2000|1000', { 1: 'scale' }, { factor: 2 });
  assert.deepEqual(out.slice(1).map(x => x[2]), ['2000', '1000']); assert.deepEqual(r.near.list.map(x => x.kind), ['qty', 'qty']); assert.equal(r.leaks.total, 0);
  assert.equal(open('| Ad | Tutar | Adet |\n|---|---|---|\n| A | 2000 | 2000 |', key).text, '| Ad | Tutar | Adet |\n|---|---|---|\n| A | 1000 | 2000 |');
  assert.equal(note('Tutar', '2026', 'scale', '2026 yılı bütçesi', '1500').out, '2026 yılı bütçesi'); assert.equal(note('Tutar', '2026', 'scale', '2026 TL', '1500').out, '[TUTAR_1] TL');
});

test('N18: para aralığının iki ucu da çevrilir', () => {
  const k = K(); for (const [a, b] of [['247.310–494.620 TL', '100.000–200.000 TL'], ['₺247.310 - 494.620', '₺100.000 - 200.000'], ['296.772-197.848 TL arası', '120.000-80.000 TL arası']]) assert.equal(open(a, k).text, b);
});

test('N20: "12.500" gizliyken "12,5%" uyarı vermez', () => { assert.ok(green(note('Puan', '7', 'scale', '7,5 kg, saat 07:45', '850').r)); for (const t of ['12,5%', '%12,5', '12,5 kg']) assert.ok(green(note('Tutar', '12.500 TL', 'scale', t, '80.000').r), t); });

test('M74: kaynaştırma harfi eksik, fazla ve kesmesiz yazılmış ekler listelenir', () => {
  assert.deepEqual(open("[OPERASYON_1]'e geldi, [OPERASYON_1]un yolu, [OPERASYON_1]'nün, [OPERASYON_1]'ye, [OPERASYON_2]'a, [OPERASYON_2]'ya, [OPERASYON_1]deki", K()).harmony, ["Mavi Köprü'e", 'Mavi Köprüun', "Demir Yol'ya"]);
});

test('M82 + M83: İngilizce sayfada etiket adı ve tekil sayı İngilizcedir', () => {
  const key = S.newKey(), m = S.maskText('Dr. Maria García, john@acme.com, card 4111 1111 1111 1111. García wrote', key, { auto: true, lang: 'en' }); S.commit(key, m);
  assert.equal(m.masked, 'Dr. [NAME_1], [EMAIL_1], card [CARD_1]. [NAME_1_LAST] wrote'); assert.equal(open(m.masked, key).text, 'Dr. Maria García, john@acme.com, card 4111 1111 1111 1111. García wrote');
  assert.equal(S.maskText('ali@x.com', S.newKey(), { auto: true }).masked, '[EPOSTA_1]');
  const b = mask('Name / Blue Bridge', { 0: 'tag' }, { lang: 'en' }).key; assert.equal(S.maskText('Dr. Maria García', b, { auto: true, lang: 'en' }).masked, 'Dr. [NAME_2]', 'başlıktan gelen NAME ile çakışmaz');
  assert.equal(singular('{s} sheets · {r} rows', { s: 1, r: 6 }), '{s} sheet · {r} rows'); assert.equal(singular(STR.en.ck_nearLeft, { n: '1' }), STR.en.ck_nearLeft.replace('matches', 'match'));
  assert.match(singular(STR.en.unsureH, { n: '4', a: '3', b: '1' }), /\{b\} left as they were/);
  for (const [k, s] of Object.entries(STR.en)) if (/\{n\} (?:[a-z]+ ){0,2}[a-z]+s\b/.test(s) && !/\{n\} of /.test(s)) assert.notEqual(singular(s, { n: 1 }), s, k + ': ' + s);
});
