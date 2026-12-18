// Geri açma ve anahtar (16 Aralık 2026 incelemesi, M13–M64): yalnız bu oturumda maskelenmiş olana bağlanabilen sayı ve tarih
// çevrilir; açık gönderilen aynen kalır; emin olunamayan listelenir ve seçim kullanıcıya bırakılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

const OPT = { numbers: true, dates: true, lang: 'tr' };
/** rows: 'a|b / c|d' · cols: { sütun: işlem } */
function mask(rows, cols, { factor = 2, shift, lang = 'tr', hide = false, sheets } = {}) {
  const key = S.newKey(); key.factor = factor; if (shift) key.dayShift = shift;
  const list = sheets || [['T', rows, cols]], book = { sheets: list.map(([n, r]) => S.makeSheet(n, typeof r === 'string' ? r.split(' / ').map(x => x.split('|')) : r.map(x => x.map(String)), typeof r === 'string' ? null : r)) };
  const res = S.maskBook(book, key, { sheets: list.map(([, , c]) => ({ hdr: true, cols: Object.fromEntries(Object.entries(c || {}).map(([k, a]) => [k, typeof a === 'string' ? { action: a } : a])) })), propagate: true, hideSheetNames: hide, lang });
  S.commit(key, res);
  return { key, res, book, sent: S.toTSV(res.sheets[0], lang) };
}
const open = (text, key, o = {}) => { const r = S.restoreText(text, key, { ...OPT, ...o }); return { ...r, text: S.restoredToText(r.parts), maybe: r.unsure.map(u => u.from + (u.on ? '+' : '-')) }; };
const A = () => mask('Operasyon|Tutar / Mavi Köprü|850000 / Demir Yol|1250000', { 0: 'tag', 1: 'scale' }).key;

test('M13: dokunulmamış özet sayfası aynı başlığı taşısa da bölünmez', () => {
  const { key } = mask(0, 0, { hide: true, factor: 2.547, sheets: [['Maliyet', [['Operasyon', 'Maliyet'], ['Mavi', 45000], ['Demir', 900]], { 0: 'tag', 1: 'scale' }], ['Özet', [['Operasyon', 'Maliyet'], ['x', 45250], ['y', 50250]], {}]] });
  const v = (n, sheet) => S.restoreValue(n, key, { ...OPT, sheet }, 'Maliyet').value;
  assert.deepEqual([v(45250, 'Sayfa 2'), v(50250, 'Sayfa 2')], [45250, 50250]);
  assert.equal(v(114615, 'Sayfa 1'), 45000);
  assert.equal(v(95500, 'Sayfa 2'), 95500, 'açık sütuna eklenen toplam da açıktır');
  assert.equal(v(45250, null), 45250, 'sayfa adı bilinmese de açık gönderilen sayı kalır');
  assert.equal(Math.round(v(200000, 'Sayfa 1')), Math.round(200000 / 2.547), 'ölçekli sütuna eklenen satır çevrilir');
});

test('M14: JSON ve XML’de aynı adlı ama seçilmemiş alan bölünmez', () => {
  const j = '{"k":[{"tutar":412000,"ad":"Mavi Köprü"}],"iade":{"tutar":1},"musteri":{"maas":45000.5,"para":"1.250.000,50 TL"}}';
  const key = S.newKey(); key.factor = 2.5;
  const m = S.maskStruct(j, 'json', key, { rules: { 'k[].tutar': { action: 'scale' }, 'k[].ad': { action: 'tag' } } }); S.commit(key, m);
  assert.equal(S.restoreStruct(m.masked, 'json', key, OPT).text, j);
  assert.equal(open(m.masked, key).text, j, 'metin olarak yapıştırılınca da');
  const x = '<a><s tutar="900"/><i tutar="900"/></a>', k2 = S.newKey(), mx = S.maskStruct(x, 'xml', k2, { propagate: false, rules: { 'a/s/@tutar': { action: 'scale' } } }); S.commit(k2, mx);
  assert.equal(S.restoreStruct(mx.masked, 'xml', k2, OPT).text, x);
});

test('M15: açık gönderilen sayı ve tarih yanıtta aynen kalır', () => {
  const { key, sent } = mask('Operasyon|Tutar|Tarih|Not / Demir Yol|1500|16.03.2026|850 TL harcadı, 02.03.2026 başlangıç', { 0: 'tag', 1: 'scale', 2: 'date' });
  const r = open(sent, key);
  assert.equal(r.text, 'Operasyon\tTutar\tTarih\tNot\nDemir Yol\t1500\t16.03.2026\t850 TL harcadı, 02.03.2026 başlangıç');
  assert.deepEqual(r.maybe, []);
});

test('M17: 1900–2099 arası tutar yıl sanılmaz; yıl da tutar sanılmaz', () => {
  const { key } = mask('Operasyon|Tutar / Mavi Köprü|1000 / Demir Yol|45', { 0: 'tag', 1: 'scale' });
  assert.equal(open('[OPERASYON_1] 2000 TL, 2050 TL, ₺2000, 2000,00 TL', key).text, 'Mavi Köprü 1000 TL, 1025 TL, ₺1000, 1000 TL');
  const r = open('2026 yılında planlanan', key); assert.deepEqual([r.text, r.maybe], ['2026 yılında planlanan', []]);
  assert.ok(r.parts.some(p => p.num && !p.on), 'yıl da tıklanabilir kalır');
});

test('M18: 100’ün altındaki ölçekli sayı tabloda sütunuyla, metinde para birimiyle tanınır', () => {
  const { key, sent } = mask('Operasyon|Tutar / Demir Yol|45 / Mavi Köprü|850', { 0: 'tag', 1: 'scale' });
  assert.equal(open(sent, key).text, 'Operasyon\tTutar\nDemir Yol\t45\nMavi Köprü\t850');
  assert.equal(open('| Operasyon | Tutar |\n|---|---|\n| [OPERASYON_1] | 90 |', key).text, '| Operasyon | Tutar |\n|---|---|\n| Demir Yol | 45 |');
  assert.equal(open('[OPERASYON_1] 90,00 TL', key).text, 'Demir Yol 45 TL');
  const r = open('[OPERASYON_1] için 90 gün', key); assert.equal(r.text, 'Demir Yol için 90 gün'); assert.deepEqual(r.maybe, ['90-'], 'çevrilmeyen listelenir');
  assert.equal(open('[OPERASYON_1] için 90 gün', key, { numState: { 0: true } }).text, 'Demir Yol için 45 gün', 'kullanıcı seçebilir');
});

test('M19 + M42 + M43: milyon, bin, K, M, virgüllü binlik, boşluk grubu, bitişik para birimi', () => {
  const key = A();
  for (const [a, b] of [['Toplam 4,2 milyon TL', 'Toplam 2,1 milyon TL'], ['4.2M TL', '2.1M TL'], ['26813 TL', '13406,5 TL'], ['26,813 TL', '13,406.5 TL'], ['26.8K', '13.4K'], ['26.8 bin TL', '13.4 bin TL'], ['1,2 milyon TL', '0,6 milyon TL'],
    ['1 700 000 TL', '850 000 TL'], ['1 700 000 TL', '850 000 TL'], ['1.700.000TL ve TL1.700.000', '850.000TL ve TL850.000'], ['-1.700.000 TL', '-850.000 TL'], ['(1.700.000 TL)', '(850.000 TL)']]) assert.equal(open(a, key).text, b, a);
});

test('çekirdek söz: yapay zekânın yaptığı hesap geri çevrilir; bağlanamayan belirsiz diye listelenir', () => {
  const { key } = mask('Operasyon|Bölge|Tutar / A1|Ege|1000,50 / B2|Ege|2000 / C3|İç|5000 / D4|İç|9000', { 0: 'tag', 2: 'scale' }, { factor: 0.7176 });
  const f = n => S.formatNumber(n * 0.7176, 2, { pre: '', sign: '-', grp: '.', dec: ',', suf: '' });
  for (const [n, t] of [[17000.5, '17.000,5'], [4250.13, '4.250,13'], [3000.5, '3.000,5'], [4000, '4.000'], [7000, '7.000']]) { const r = open(`Toplamı ${f(n)} TL`, key); assert.equal(r.text, `Toplamı ${t} TL`); assert.deepEqual(r.maybe, [], String(n)); }
  const r = open(`Bütçe ${f(123456)} TL`, key); assert.match(r.text, /123\.456 TL/); assert.equal(r.maybe.length, 1);
  assert.equal(open(`Bütçe ${f(123456)} TL`, key, { unsure: 'off' }).text, `Bütçe ${f(123456)} TL`);
  const s = open('sonuç 88.888 çıktı', key); assert.deepEqual([s.text, s.maybe], ['sonuç 88.888 çıktı', ['88.888-']]);
  assert.equal(open('sonuç 88.888 çıktı', key, { unsure: 'on' }).text.includes('88.888'), false);
});

test('açık sütunun toplamı ve ortalaması açıktır; gerçek değerin aynısı çevrilmez, sorulur', () => {
  const { key } = mask('Operasyon|Tutar|Km / Mavi Köprü|850000|320000 / Demir Yol|1000|150000 / Kuzey|45|99000', { 0: 'tag', 1: 'scale' });
  const r = open('Ortalama km 189.667, toplam km 569.000, tutar toplamı 1.702.090', key); assert.equal(r.text, 'Ortalama km 189.667, toplam km 569.000, tutar toplamı 851.045'); assert.deepEqual(r.maybe, []);
  assert.deepEqual(open('Bütçe 850000 TL', key).maybe, ['850000 TL-']);
  const k2 = mask('Operasyon|Maliyet / A1|45250 / B2|3000 / C3|2000', { 0: 'tag', 1: 'scale' }, { factor: 0.5557 }).key;
  assert.equal(open('ikisinin toplamı 26.812 TL', k2).text, 'ikisinin toplamı 48.250 TL', 'yuvarlanmış ikili toplam');
});

test('M20: üretilen aralık yazısı bölünmez', () => {
  const { key, sent } = mask('Ad|Maaş|Puan / Ali|45250|7 / Efe|1250000|100', { 1: 'bucket', 2: 'scale' });
  assert.match(sent, /0–200 bin/);
  assert.equal(open(sent, key).text, sent.replace('14', '7').replace('200\n', 'x').replace(/\t200$/, '\t100'));
  assert.equal(open('Maaşı 0 - 200 bin TL arası, 200 bin üstü yok', key).text, 'Maaşı 0 - 200 bin TL arası, 200 bin üstü yok');
});

test('M21: ABD biçimi, yıl başta ve ay adı başta yazılan tarihler geri kayar', () => {
  const { key } = mask('Operation|Date / Blue Bridge|2026-03-02', { 0: 'tag', 1: 'date' }, { shift: -259, lang: 'en' }); // 16 Haziran 2025
  const r = open('starts June 16, 2025; 06/16/2025; 2025/06/16; 16 June 2025; Jun 16, 2025; JUNE 16 2025; 16 Haziran 2025; June 16', key, { lang: 'en' });
  assert.equal(r.text, 'starts March 2, 2026; 03/02/2026; 2026/03/02; 2 March 2026; Mar 2, 2026; MARCH 2 2026; 2 Mart 2026; March 2'); assert.deepEqual(r.maybe, []);
  const b = open('June 2025', key, { lang: 'en' }); assert.equal(b.text, 'June 2025'); assert.ok(b.unsure[0].stuck, 'günsüz ay çevrilemez ama söylenir');
  assert.deepEqual(open('in August 2025 and 10/10/2030', key, { lang: 'en' }).maybe, ['10/10/2030+']);
});

test('M44: gün aralığının iki ucu da kayar', () => {
  const { key } = mask('Operasyon|Tarih / Mavi Köprü|02.03.2026', { 0: 'tag', 1: 'date' }, { shift: -259 });
  for (const [a, b] of [['16–30 Haziran 2025', '2–16 Mart 2026'], ['16 Haziran – 30 Temmuz 2025', '2 Mart – 15 Nisan 2026'], ['June 16–30, 2025', 'March 2–16, 2026'], ['30 Haziran-20 Temmuz 2025', '16 Mart - 5 Nisan 2026'], ['16.06.2025–30.06.2025', '02.03.2026–16.03.2026']]) assert.equal(open(a, key).text, b, a);
});

test('M23: kod sütunu etiketlenir; ölçeklense bile iki ayrı değer aynı sayıya düşmez', () => {
  const v = ['1001', '1002', '1003', '1004'];
  assert.equal(S.suggestAction('Müşteri No', v), 'tag'); assert.equal(S.suggestAction('Sipariş Kodu', ['1', '2', '3']), 'tag'); assert.equal(S.suggestAction('ID', v), 'tag');
  assert.equal(S.suggestAction('Kalem', v), 'tag', 'ardışık numara'); assert.equal(S.suggestAction('Tutar', ['5000', '6000', '7000', '8000']), 'scale'); assert.equal(S.suggestAction('Kodlama maliyeti', ['5.000', '7.000']), 'scale');
  for (const base of [1000, 100000]) {
    const rows = 'Müşteri No|Tutar / ' + [1, 2, 3, 4].map(i => `${base + i}|${i}000`).join(' / '), { key, sent } = mask(rows, { 0: 'scale', 1: 'scale' }, { factor: 0.7176 });
    assert.equal(new Set(sent.split('\n').map(l => l.split('\t')[0])).size, 5); assert.equal(open(sent, key).text, rows.replace(/ \/ /g, '\n').replace(/\|/g, '\t'));
  }
});

test('M41: telefon, IBAN, satır no ve adet bölünmez', () => {
  const r = open('Tel 0532 123 45 67 · IBAN TR33 0006 1005 · satır 1200 · 10.000 adet · 1.250 kişi · 1.200 m kablo · saat 14:30 · %125 · U12345678 · 2026/145', A());
  assert.equal(r.text, 'Tel 0532 123 45 67 · IBAN TR33 0006 1005 · satır 1200 · 10.000 adet · 1.250 kişi · 1.200 m kablo · saat 14:30 · %125 · U12345678 · 2026/145'); assert.deepEqual(r.maybe, []);
  const { key } = mask('Müşteri No|Tutar / 1001|5000 / 1002|6000', { 1: 'scale' }, { factor: 0.7176 });
  assert.equal(open('1001 ve 1002', key).text, '1001 ve 1002', 'açık gönderilen kodlar');
});

test('M63: ölçeklenen sayı yuvarlanınca kaybolmaz; gerçek değer birebir döner', () => {
  const { key, sent } = mask('Müşteri No|Tutar / 1001|5000 / 1002|6000 / 1003|1,5 milyon / 1004|412.000,00 / 1005|(2.300,00) / 1006|12,5%', { 1: 'scale' }, { factor: 0.7176 });
  assert.match(sent, /4305,6/); assert.match(sent, /1,076 milyon/); assert.match(sent, /\(1\.650,48\)/);
  assert.equal(open(sent, key).text, 'Müşteri No\tTutar\n1001\t5000\n1002\t6000\n1003\t1,5 milyon\n1004\t412.000,00\n1005\t(2.300,00)\n1006\t12,5%'.replace('12,5%', sent.split('\t').pop()));
  assert.equal(open('[x] 4306 TL', key).text, '[x] 6000 TL', 'yapay zekâ yuvarlasa da');
});

test('M64 + M65: saatli, iki haneli yıllı ve yalnız günlü tarihler kayar, saat korunur', () => {
  const rows = 'Proje|Tarih / A|2026-03-02T10:00 / B|31.12.2025 14:30 / C|15.03.26 / D|2026-04-01', { key, sent } = mask(rows, { 1: 'date' }, { shift: -70 });
  assert.equal(sent.split('\n').map(l => l.split('\t')[1]).join(), 'Tarih,2025-12-22T10:00,22.10.2025 14:30,04.01.26,2026-01-21');
  assert.equal(open(sent, key).text, rows.replace(/ \/ /g, '\n').replace(/\|/g, '\t'));
});

test('M57: ay önce yazılmış sütun tanınır; belirsiz sıra bildirilir, seçim iki yönde de geçerlidir', () => {
  const { key, sent } = mask('Client|Start / A|03/04/2026 / B|12/31/2026', { 1: 'date' }, { lang: 'en', shift: 7 });
  assert.match(sent, /03\/11\/2026\nB\t01\/07\/2027/); assert.match(open(sent, key, { lang: 'en' }).text, /03\/04\/2026\nB\t12\/31\/2026/);
  assert.equal(S.dateOrder(['05/04/2026', '01/02/2026']), null); assert.equal(S.dateOrder(['05.04.2026']), undefined); assert.equal(S.dateOrder(['25/04/2026']), 'dmy');
  const m = mask('Client|Start / A|05/04/2026', { 1: { action: 'date', order: 'mdy' } }, { lang: 'en', shift: 7 }); assert.match(m.sent, /05\/11\/2026/); assert.match(open(m.sent, m.key, { lang: 'en' }).text, /05\/04\/2026/);
});

test('M45: yapay zekânın bozduğu etiket yazılışları ve listeler çözülür; çözülemeyen bildirilir', () => {
  const { key } = mask('Operasyon|Müşteri / Mavi Köprü|Ali Bey / Demir Yol|Can Bey', { 0: 'tag', 1: 'tag' });
  for (const [a, b] of [['[OPERASYON 1]', 'Mavi Köprü'], ['[OPERASYON-1]', 'Mavi Köprü'], ['[OPERASYON1]', 'Mavi Köprü'], ['[OPERASYON_1, OPERASYON_2]', 'Mavi Köprü, Demir Yol'], ['[OPERASYON_1/2]', 'Mavi Köprü/Demir Yol'], ['[OPERASYON_1 ve OPERASYON_2] gitti', 'Mavi Köprü ve Demir Yol gitti'],
    ['[MUSTERİ_2] ve [Müşteri_2] ve [MUSTERI 2]', 'Can Bey ve Can Bey ve Can Bey'], ['[1] kaynak, [Tablo 1], [bkz. 3]', '[1] kaynak, [Tablo 1], [bkz. 3]']]) { const r = open(a, key); assert.equal(r.text, b); assert.deepEqual(r.unknown, [], a); }
  assert.deepEqual(open('[MUSTERI_99] [operasyon 7]', key).unknown, ['MUSTERI_99', 'OPERASYON_7']);
  const p = open('[OPERASYON_1, OPERASYON_9]', key); assert.deepEqual([p.text, p.unknown], ['[Mavi Köprü, OPERASYON_9]', ['OPERASYON_9']]);
});

test('M46 + M47: formüldeki etiket, sayfa adı ve maskeli sabit geri döner', () => {
  const { key } = mask(0, 0, { hide: true, sheets: [['Mali İşler', [['Operasyon', 'Tutar'], ['Mavi "K" Köprü', 850000], ['Demir Yol', 1000]], { 0: 'tag', 1: 'scale' }]] });
  const f = x => S.restoreFormula(x, key, OPT).formula;
  assert.equal(f('IF(\'Sayfa 1\'!A2="[OPERASYON_1]",1700000,0)'), 'IF(\'Mali İşler\'!A2="Mavi ""K"" Köprü",850000,0)');
  assert.equal(f("SUM('Sayfa 1'!B2:B4)*1.2+A1700000"), "SUM('Mali İşler'!B2:B4)*1.2+A1700000");
  const u = S.restoreFormula('B2*54321', key, OPT); assert.equal(u.formula, 'B2*54321'); assert.equal(u.unsure.length, 1);
});

test('M12: hiçbir şey ölçeklenmemiş anahtar sayılara ve tarihlere dokunmaz', () => {
  const key = S.newKey(), m = S.maskText('Mehmet Öztürk 14.03.2026 tarihinde 1.250.000 TL ödedi.', key, { auto: true }); S.commit(key, m);
  assert.equal(open('[AD_1] 14.03.2026 tarihinde 1.250.000 TL ödedi, 2.400 adet aldı.', key).text, 'Mehmet Öztürk 14.03.2026 tarihinde 1.250.000 TL ödedi, 2.400 adet aldı.');
});

test('eski anahtar: gönderim kaydı olmayan anahtar yüklenir, çevrilen sayılar belirsiz diye listelenir', async () => {
  const old = { format: 'sirdas-anahtar-icerik', v: 1, created: '2026-11-01', factor: 2, dayShift: 70, entries: { 'V|mavi köprü': { key: 'V|mavi köprü', cat: 'OPERASYON', value: 'Mavi Köprü', num: 1, token: 'OPERASYON_1' }, 'TEL|05321234567': { key: 'TEL|05321234567', cat: 'TEL', value: '0532 123 45 67', num: 1, token: 'TEL_1' } }, excluded: [], scaled: { headers: ['tutar'] }, dated: { headers: ['tarih'] }, sheetNames: {} };
  const key = await S.decryptKey(JSON.parse(JSON.stringify(await S.encryptKey(old, 'parola12345'))), 'parola12345');
  const r = open('[OPERASYON_1] 1700 ve 1.700.000 TL', key); assert.equal(r.text, 'Mavi Köprü 850 ve 850.000 TL'); assert.equal(r.maybe.length, 2);
  assert.equal(S.restoreValue(1700, key, OPT, 'Tutar').value, 850);
  assert.equal(S.restoreValue(new Date(2026, 4, 11), key, OPT, 'Tarih').value.getTime(), new Date(2026, 2, 2).getTime());
  assert.equal(S.maskText('Ara: +90 532 123 45 67', key, { auto: true }).masked, 'Ara: [TEL_1]', 'M73: eski girdi yeni yazılışla bulunur');
  S.commit(key, S.maskBook({ sheets: [S.makeSheet('S', [['Ad'], ['x 500']])] }, key, { sheets: [{ hdr: true, cols: {} }] }));
  assert.ok(key.rec.partial, 'eski kayıtsız bölüm unutulmaz');
});

test('anahtar birleştirme: kullanılmamış oturum yüklenenin katsayısını alır, kullanılmışsa ikisinin kayıtlı değerleri de döner', () => {
  const a = A(), b = mask('Müşteri|Gelir / Ay A.Ş.|4000', { 0: 'tag', 1: 'scale' }, { factor: 0.5 }).key;
  const bos = S.newKey(); S.mergeKeys(bos, a); assert.equal(bos.factor, 2); assert.equal(open('1.700.000 TL', bos).text, '850.000 TL');
  S.mergeKeys(a, b); assert.equal(a.factor, 2); assert.equal(open('2.000 TL ve 1.700.000 TL', a).text, '4.000 TL ve 850.000 TL');
  const c = mask('Operasyon / Başka', { 0: 'tag' }).key; assert.deepEqual(S.keyClashes(a, c), ['OPERASYON_1']);
});

test('M73: aynı telefonun farklı yazılışları tek etiket alır', () => {
  assert.equal(S.maskText('0532 123 45 67, +90 532 123 45 67, 532.123.45.67', S.newKey(), { auto: true }).masked, '[TEL_1], [TEL_1], [TEL_1]');
});

test('M69: muhasebe parantezi ve öndeki yüzde sayıdır', () => {
  assert.deepEqual([S.parseNumber('(2.300,00)').n, S.parseNumber('%8').n, S.parseNumber('₺(1.500)').n, S.parseNumber('12507,5').n], [-2300, 8, -1500, 12507.5]);
  assert.equal(S.parseNumber('(a)'), null); assert.equal(S.parseNumber('%8 TL'), null);
  const { sent } = mask('Kâr|x / (2.300,00)|1 / %8|1', { 0: 'scale' }); assert.equal(sent, 'Kâr\tx\n(4.600,00)\t1\n%16\t1');
});

test('M56: yüzde sütunu ölçeklenmez, yüzde aralığına çevrilir', () => {
  assert.equal(S.suggestAction('Marj', ['18,5%', '%20']), 'bucket');
  const b = { sheets: [S.makeSheet('S', [['Marj'], ['18,5%'], ['%42']], [['Marj'], [0.185], [0.42]])] }, r = S.maskBook(b, S.newKey(), { sheets: [{ hdr: true, cols: { 0: { action: 'bucket' } } }] });
  assert.equal(S.toTSV(r.sheets[0]), 'Marj\n%10–%20\n%40–%50');
});

test('M72: Toplam satırının adı etiketlenmez', () => {
  const { sent } = mask('Müşteri Kodu|Tutar / K-100|5 / Genel Toplam:|5 / TOPLAM|5', { 0: 'tag' }); assert.equal(sent, 'Müşteri Kodu\tTutar\n[MUSTERI_KODU_1]\t5\nGenel Toplam:\t5\nTOPLAM\t5');
});

test('M71: çıkarılan sütun açık giden başlıklarda sayılmaz', () => {
  assert.deepEqual(mask('Ad|Bölge / Ali|Ege', { 0: 'drop', 1: 'tag' }).res.stats.headersOpen, ['Bölge']);
});

test('M75: .jsonl satır satır okunur, aynı biçimde yazılır ve geri açılır', () => {
  const t = '{"ad":"Mavi Köprü","tutar":100}\n{"ad":"Demir Yol","tutar":12345678901234567890}\n', key = S.newKey(); key.factor = 2;
  assert.deepEqual(S.structFields(t, 'jsonl').map(f => f.path), ['[].ad', '[].tutar']);
  const m = S.maskStruct(t, 'jsonl', key, { rules: { '[].ad': { action: 'tag' } } }); S.commit(key, m);
  assert.equal(m.masked, '{"ad":"[AD_1]","tutar":100}\n{"ad":"[AD_2]","tutar":12345678901234567890}\n'); assert.equal(S.restoreStruct(m.masked, 'jsonl', key, OPT).text, t);
});

test('M32 + M34: kısa servis numarası, IPv6, doğum tarihi ve harfe bitişik uzun sayı şüpheli listesinde', () => {
  const s = (t, o = {}) => S.maskText(t, S.newKey(), { auto: true, ...o });
  assert.deepEqual(s('Doğum 14.03.1985, çağrı 444 0 333, IP 2001:db8::1.').suggestions.map(x => x.value), ['14.03.1985', '444 0 333', '2001:db8::1']);
  const u = s('Pasaport U12345678 aktif.').suggestions[0]; assert.equal(u.value, 'U12345678');
  assert.equal(s('Pasaport U12345678 aktif.', { manual: [{ term: u.value, label: u.label }] }).masked, 'Pasaport [KAYIT_NO_1] aktif.');
});

test('gidiş dönüş: rastgele tablolar her katsayıda kopyala-yapıştırla birebir döner', () => {
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let t = 0; t < 60; t++) {
    const rows = ['Operasyon|Tutar|Tarih|Adet|Not']; for (let i = 0; i < 12; i++) { const n = Math.floor(10 ** (rnd() * 6)), d = `${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}.${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}.2026`; rows.push(`Op${'abcdefghijkl'[i].repeat(3)}|${rnd() < 0.5 ? n : n.toLocaleString('tr-TR') + (rnd() < 0.5 ? ',50' : '')}|${d}|${Math.floor(rnd() * 900)}|${Math.floor(rnd() * 90000)} TL açık`); }
    const src = rows.join(' / '), { key, sent } = mask(src, { 0: 'tag', 1: 'scale', 2: 'date' }, { factor: S.randomFactor() }), back = open(sent, key).text.split('\n').map(l => l.split('\t'));
    back.forEach((r, i) => { const o = rows[i].split('|'); assert.deepEqual(r.slice(0, 4), o.slice(0, 4), `${key.factor} · ${sent.split('\n')[i]}`); });
  }
});
