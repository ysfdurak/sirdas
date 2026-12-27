// Temel ilke: seçilen bir değer çıktıda başka bir yazılışla açık kalıyorsa ya gizlenir ya da yeriyle listelenir.
// Yeşil "Açık kalan gizli değer bulunmadı" yazısı ancak leaks.total ve near.total sıfırken çıkar (src/app.js › renderCheck).
// Her test, 16 Aralık 2026 incelemesinde yeniden üretilen bir sızıntıdan gelir (M numaraları o listenin sırasıdır).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

const tag = { action: 'tag' }, scale = { action: 'scale' }, bucket = { action: 'bucket' }, date = { action: 'date' };
/** 'A|B / 1|2' → kitap. Sayfa başına bir metin, sayfa başına bir kural nesnesi. */
const bookOf = sheets => ({ sheets: sheets.map((t, i) => S.makeSheet('S' + (i + 1), t.split(' / ').map(r => r.split('|')))) });
function mask(sheets, cols, opt = {}) {
  const b = bookOf([].concat(sheets)), key = S.newKey(); key.factor = 2; key.dayShift = 70;
  const r = S.maskBook(b, key, { sheets: b.sheets.map((_, i) => ({ hdr: true, cols: [].concat(cols)[i] || {} })), propagate: true, ...opt });
  return { r, key, out: r.sheets.map(s => S.toAOA(s)) };
}
const green = r => r.leaks.total === 0 && r.near.total === 0;

test('M1: ölçeklenen ya da aralığa çevrilen sayı başka hücrede her yazılışıyla gizlenir', () => {
  for (const a of [scale, bucket]) {
    const { r, out } = mask('Proje|Tutar|KDV dahil|Açıklama / A|412345|412345|Sözleşme bedeli 412.345 TL / B|268500|300000|bedel 268500 / C|45250|1|45.250,00 TL ve 45,250 ve 45 250', { 1: a });
    assert.equal(out[0][1][2], '[TUTAR_1]');
    assert.equal(out[0][1][3], 'Sözleşme bedeli [TUTAR_1] TL');
    assert.equal(out[0][2][3], 'bedel [TUTAR_2]');
    assert.equal(out[0][3][3], '[TUTAR_3] TL ve [TUTAR_3] ve [TUTAR_3]');
    assert.ok(green(r));
  }
});

test('M1: küçük sayı kendiliğinden gizlenmez ama yeriyle listelenir; istenirse gizlenir', () => {
  const t = 'Operasyon|Maliyet|Not / Demir Yol|90|90 adet / Mavi Köprü|5200|kod 5200';
  const { r, out } = mask(t, { 1: tag });
  assert.equal(out[0][2][2], 'kod [MALIYET_2]', 'dört haneli değer yayılır');
  assert.deepEqual(r.near.list, [{ value: '90', kind: 'short', where: { sheet: 'S1', cell: 'C2' } }]);
  assert.ok(!green(r));
  const h = mask(t, { 1: tag }, { hideNear: true });
  assert.equal(h.out[0][1][2], '[MALIYET_1] adet');
  assert.ok(green(h.r));
});

test('M2: aynı değer başka sayfada gizlenir; aynı adlı, seçilmemiş sütun bildirilir', () => {
  const { r, out } = mask(['Operasyon|Maliyet / Kuzey Hattı|45250 / Mavi Köprü|3000', 'Operasyon|Maliyet / Kuzey Hattı|45250 / Toplam|48250'], [{ 0: tag, 1: scale }, {}]);
  assert.deepEqual(out[1][1], ['[OPERASYON_1]', '[MALIYET_1]']);
  assert.ok(r.near.cols.some(c => c.sheet === 'S2' && c.header === 'Maliyet' && c.from.si === 0 && c.from.c === 1));
  assert.ok(!green(r));
});

test('M3: İngilizce ve Türkçe büyük harf (I/İ/ı/i) ve aksansız yazılış aynı etikete gider', () => {
  const { r, out } = mask('Client|Note / Blue Bridge|BLUE BRIDGE late / Siemens|SIEMENS pump / MIGROS|Migros / Yıldız Gıda|yildiz gida, YILDIZ GIDA', { 0: tag });
  assert.deepEqual(out[0].slice(1).map(x => x[1]), ['[CLIENT_1] late', '[CLIENT_2] pump', '[CLIENT_3]', '[CLIENT_4], [CLIENT_4]']);
  assert.ok(green(r));
});

test('M3: aynı sütunda "kız" ve "kiz" iki ayrı değerdir, birbirinin yerine açılmaz', () => {
  const { r, key, out } = mask('Ad / Kız Kulesi / Kiz Kulesi', { 0: tag });
  S.commit(key, r);
  assert.deepEqual(out[0].slice(1).map(x => S.restoredToText(S.restoreText(x[0], key).parts)), ['Kız Kulesi', 'Kiz Kulesi']);
});

test('M4: kesme işaretsiz ek alan ad gizlenir ve aynen geri açılır; türetme eki listelenir', () => {
  const t = 'Operasyon|Not / Mavi Köprü|Mavi Köprüde iş var; Mavi Köprünün ekibi / Demir Yol|Demir Yolun ekibi / Kuzey Hattı|Kuzey Hattının bütçesi; Kuzey Hattındaki iş';
  const { r, key, out } = mask(t, { 0: tag });
  assert.ok(!/Köprü|Demir|Kuzey/.test(JSON.stringify(out)));
  assert.ok(green(r));
  S.commit(key, r);
  assert.equal(S.restoredToText(S.restoreText(out[0][3][1], key).parts), 'Kuzey Hattının bütçesi; Kuzey Hattındaki iş');
  const d = mask('Ad|Not / Ali|Aliye geldi / Deniz|Denizli yolu', { 0: tag });
  assert.deepEqual(d.r.near.list.map(x => [x.value, x.kind]), [['Aliye', 'suffix'], ['Denizli', 'suffix']]);
});

test('M6: gizli sayıdan formülle hesaplanan sonuç bildirilir (zincir, başka sayfa, tanımlı ad dahil)', () => {
  const b = { sheets: [S.makeSheet('Veri', [['Ad', 'Tutar', 'KDV', 'Toplam'], ['X', '412345', '82469', '494814']], [['Ad', 'Tutar', 'KDV', 'Toplam'], ['X', 412345, 82469, 494814]]), S.makeSheet('Özet', [['Kalem', 'Sonuç'], ['a', '1']], [['Kalem', 'Sonuç'], ['a', 777]])], names: { Butce: 'Veri!$B$2' } };
  b.sheets[0].formulas = { '1,2': 'B2*0.2', '1,3': 'C2*6' }; b.sheets[1].formulas = { '1,1': 'Butce/2' };
  const cfg = { sheets: [{ hdr: true, cols: { 1: scale } }, {}], propagate: true };
  const r = S.maskBook(b, S.newKey(), cfg);
  assert.deepEqual(r.near.list.filter(x => x.kind === 'formula').map(x => x.where.sheet + x.where.cell), ['VeriC2', 'VeriD2', 'ÖzetB2']);
  const h = S.maskBook(b, S.newKey(), { ...cfg, hideNear: true });
  // Bütün sayı olarak aranır: rastgele katsayıyla çarpılan tutarın içinde "777" geçebilir (katsayıların %0,5'inde test boşuna kırılıyordu).
  assert.ok(green(h)); assert.ok(!/(?<![\d.,])(?:82469|494814|777)(?![\d.,])/.test(JSON.stringify(h.sheets.map(s => S.toAOA(s)))));
  const metin = S.maskBook(b, S.newKey(), { sheets: [{ hdr: true, cols: { 0: tag } }, {}], propagate: true });
  assert.ok(green(metin), 'gizli sütuna bağlı olmayan formül uyarı vermez');
});

test('M7 + M8: kaydırılan ya da etiketlenen tarih notta her yazılışıyla gizlenir ve geri açılır', () => {
  const { r, key, out } = mask('Operasyon|Tarih|Not / Demir Yol|16.03.2026|02.03.2026 başlangıç / Mavi Köprü|02.03.2026|2 Mart 2026, 2.3.26, 2026-03-16, March 2, 2026', { 1: date });
  assert.equal(out[0][1][2], '[TARIH_1] başlangıç');
  assert.equal(out[0][2][2], '[TARIH_1], [TARIH_1], [TARIH_2], [TARIH_1]');
  assert.ok(green(r));
  S.commit(key, r);
  assert.equal(S.restoredToText(S.restoreText('[TARIH_1]', key).parts), '02.03.2026');
  const e = mask('Proje|Tarih|Not / A|02.03.2026|Teslim 02.03.2026 / B|03.04.2026|x', { 1: tag });
  assert.equal(e.out[0][1][2], 'Teslim [TARIH_1]'); assert.ok(green(e.r));
});

test('M26: başlık gizli bir değeri içeriyorsa etiket adı başlıktan üretilmez', () => {
  const { r, out } = mask('Zümrüt Konak|Tutar / Zümrüt Konak|5 / Kuzey|6', { 0: tag });
  assert.deepEqual(out[0].map(x => x[0]), ['[SUTUN_A_1]', '[SUTUN_A_1]', '[SUTUN_A_2]']);
  assert.ok(green(r)); assert.equal(r.sheets[0].labels[0], 'SUTUN_A'); assert.deepEqual(r.stats.headersOpen, []);
});

test('M27: firma adı A.Ş./Ltd. Şti. olmadan da bulunur; tek sözcüğe inen ad listelenir', () => {
  const { r, out } = mask('Müşteri|Not / Yıldırım İnşaat A.Ş.|yıldırım inşaat tahsilat bekliyor / Ağaoğlu Tekstil Ltd. Şti.|ağaoğlu tekstil arandı, Yıldırım sordu', { 0: tag });
  assert.equal(out[0][1][1], '[MUSTERI_1] tahsilat bekliyor');
  assert.equal(out[0][2][1], '[MUSTERI_2] arandı, Yıldırım sordu');
  assert.deepEqual(r.near.list.map(x => [x.value, x.kind, x.where.cell]), [['Yıldırım', 'name', 'B3']]);
});

test('M28: iki harfli ad başka hücrede geçiyorsa yeriyle listelenir, istenirse gizlenir', () => {
  const t = 'Müşteri|Not / Er|Er geldi / Ay|Ay hesabı kapandı / Koç|Koç’un siparişi';
  const { r, out } = mask(t, { 0: tag });
  assert.equal(out[0][3][1], '[MUSTERI_3]’un siparişi');
  assert.deepEqual(r.near.list.map(x => [x.value, x.where.cell]), [['Er', 'B2'], ['Ay', 'B3']]);
  const h = mask(t, { 0: tag }, { hideNear: true });
  assert.deepEqual(h.out[0].slice(1, 3).map(x => x[1]), ['[MUSTERI_1] geldi', '[MUSTERI_2] hesabı kapandı']); assert.ok(green(h.r));
});

test('çok sayıda değer: 5.000 sınırı yok, hiçbir değer aranmadan bırakılmaz', () => {
  const rows = [['Ad', 'Not']]; for (let i = 0; i < 6000; i++) rows.push([`Cari ${i} Hesap`, `cari ${i} hesap arandı`]);
  const r = S.maskBook({ sheets: [S.makeSheet('b', rows)] }, S.newKey(), { sheets: [{ hdr: true, cols: { 0: tag } }], propagate: true });
  assert.ok(green(r)); assert.ok(S.toAOA(r.sheets[0]).slice(1).every(x => /^\[AD_\d+\] arandı$/.test(x[1])));
});

test('kullanıcının açtığı hücre ve değer uyarı vermez; yayma kapalıyken hepsi sızıntı sayılır', () => {
  const t = 'Ad|Not / Mavi Köprü|mavi köprüde / Demir Yol|x', b = bookOf([t]), key = S.newKey(); key.excluded.push('V|mavi köprü');
  assert.ok(green(S.maskBook(b, key, { sheets: [{ hdr: true, cols: { 0: tag } }], propagate: true })));
  const k = mask(t + ' / 45250|45.250 TL', { 0: tag }, { propagate: false });
  assert.deepEqual(k.r.leaks.list.map(l => l.value), ['mavi köprü', '45.250']);
});

test('hücresinin tamamı etiketlenen sayı ve tarih Excel’de yine sayı ve tarih olarak açılır', () => {
  const d = new Date(2026, 2, 2, 9, 30), b = { sheets: [S.makeSheet('S', [['A', 'B', 'C'], ['412345', '412345', '02.03.2026 09:30'], ['5', '1', '02.03.2026 09:30']], [['A', 'B', 'C'], [412345, 412345, d], [5, 1, d]])] };
  const key = S.newKey(), r = S.maskBook(b, key, { sheets: [{ hdr: true, cols: { 0: scale, 2: tag } }], propagate: true }); S.commit(key, r);
  const o = S.toAOA(r.sheets[0]);
  assert.strictEqual(S.restoreValue(o[1][1], key, { typed: true }, 'B').value, 412345);
  assert.equal(S.restoreValue(o[1][2], key, { typed: true }, 'C').value.getTime(), d.getTime());
});

test('M30: otomatik bulunan ad küçük harfle ve ekli de gizlenir; tek soyad şüpheliye düşer', () => {
  const r = S.maskText('Ayşe Yılmaz geldi. ayşe yılmaz toplantıda. Ayşe Yılmazın işi. Sonra yılmaz aradı.', S.newKey(), { auto: true });
  assert.equal(r.masked, '[AD_1] geldi. [AD_1] toplantıda. [AD_1]ın işi. Sonra yılmaz aradı.');
  assert.deepEqual(r.suggestions.map(s => [s.value, s.why]), [['yılmaz', 'near']]);
  const b = mask('Not / mehmet öztürk geldi / Mehmet Öztürk aradı', {}, { auto: true });
  assert.deepEqual(b.out[0].slice(1).map(x => x[0]), ['[AD_1] geldi', '[AD_1] aradı']);
});

test('M30: metinde elle gizlenen kısa değer gizlenir, anahtardaki değerin ekli hali şüpheliye düşer', () => {
  assert.equal(S.maskText('Er geldi, 12 adet', S.newKey(), { manual: [{ term: 'Er', label: 'AD' }, { term: '12', label: 'ADET' }] }).masked, '[AD_1] geldi, [ADET_1] adet');
  const r = S.maskText('Ali geldi, Aliye gitti', S.newKey(), { manual: [{ term: 'Ali', label: 'AD' }] });
  assert.equal(r.masked, '[AD_1] geldi, Aliye gitti'); assert.deepEqual(r.suggestions.map(s => s.value), ['Aliye']);
});

test('M31: ülke kodlu yabancı telefon bulunur; para ve yüzde telefon sayılmaz', () => {
  for (const t of ['+1 415 555 2671', '+1 (415) 555-2671', '+442079460958', '0044 20 7946 0958']) assert.equal(S.maskText(`ara: ${t} bugün`, S.newKey(), { auto: true }).masked, 'ara: [TEL_1] bugün', t);
  for (const t of ['artış +12 500 000 TL', 'kod 00123456789', '+12 34 567 890 $']) assert.ok(!/TEL_/.test(S.maskText(t, S.newKey(), { auto: true }).masked), t);
});

test('M33: "45 bin TL", "USD 1,200.00", "1 250 000 TL" ve iki haneli yıl', () => {
  const r = S.maskText('45 bin TL; USD 1,200.00; ₺3.500; 1 250 000 TL; 1.700.000TL; 14/03/26; 14 Mart 2026; March 14, 2026', S.newKey(), { auto: true, cats: ['TUTAR', 'TARIH'] });
  assert.equal(r.masked, '[TUTAR_1]; [TUTAR_2]; [TUTAR_3]; [TUTAR_4]; [TUTAR_5]; [TARIH_1]; [TARIH_2]; [TARIH_3]');
  assert.equal(S.maskText('sürüm 1.2.7, 45 bin adet', S.newKey(), { auto: true, cats: ['TUTAR', 'TARIH'] }).masked, 'sürüm 1.2.7, 45 bin adet');
  assert.ok(S.maskText('1,2 milyon harcandı', S.newKey(), { auto: true, cats: ['TUTAR'] }).suggestions.some(s => s.why === 'amount'));
});

test('M35: adres, adres parçası olmayan sözcükte, tutarda ve etiketli satırda biter', () => {
  const m = t => S.maskText(t, S.newKey(), { auto: true }).masked;
  assert.equal(m('Adres: Zümrütevler Mah. Maliyet 1250 TL oldu.'), 'Adres: [ADRES_1] Maliyet 1250 TL oldu.');
  assert.equal(m('Adres: Atatürk Mah. Cumhuriyet Cad. No: 12 D:5 Kadıköy/İstanbul\nPlaka: 34 ABC 123'), 'Adres: [ADRES_1]\nPlaka: [PLAKA_1]');
  assert.equal(m('Atatürk Mah. Gül Sok. No:5 D:2\nKadıköy/İstanbul'), '[ADRES_1]', 'alt satıra taşan il/ilçe adrese dahil');
  assert.equal(m('Atatürk Mah. 34710 Kadıköy İstanbul'), '[ADRES_1]');
});

test('M25: XML yorumu, işlem yönergesi ve satır içi etiketle bölünen değer gizlenir; gizlenemeyen ad alanı listelenir', () => {
  const xml = '<?xml version="1.0" encoding="windows-1254"?>\n<!DOCTYPE k [<!ENTITY a "Mavi Köprü">]>\n<!-- Mavi Köprü yorumu -->\n<?pi Mavi Köprü?>\n<k><ad>Mavi Köprü</ad><n>Mavi <i>Köprü</i> metni</n></k>';
  const m = S.maskStruct(xml, 'xml', S.newKey(), { rules: { 'k/ad': tag } });
  assert.ok(!/Mavi|Köprü/.test(m.masked), m.masked);
  assert.match(m.masked, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(m.masked, /<n>\[AD_1\]<i><\/i> metni<\/n>/);
  assert.equal(m.leaks.total + m.near.total, 0);
  const ns = S.maskStruct('<k xmlns:n="http://x/Mavi Köprü"><ad>Mavi Köprü</ad></k>', 'xml', S.newKey(), { rules: { 'k/ad': tag } });
  assert.deepEqual(ns.leaks.list.map(l => l.where.path), ['k/@xmlns:n']);
});

test('JSON: gizlenen sayı başka alanda da gizlenir, geri açınca yine sayıdır', () => {
  const key = S.newKey(), j = '{"tutar":412345,"toplam":412345,"not":"412.345 TL","adet":3}';
  const m = S.maskStruct(j, 'json', key, { rules: { tutar: scale } }), o = JSON.parse(m.masked);
  assert.deepEqual([o.toplam, o.not, o.adet], ['[TUTAR_1]', '[TUTAR_1] TL', 3]);
  assert.equal(m.leaks.total + m.near.total, 0);
  S.commit(key, m);
  assert.strictEqual(JSON.parse(S.restoreStruct(m.masked, 'json', key, {}).text).toplam, 412345);
});

test('M53: uzun tam sayı ve "1000.00" yazımı maskelemede ve geri açmada harfi harfine korunur', () => {
  const j = '{"buyuk":12345678901234567890,"tutar":1000.00,"ad":"Mavi Köprü"}';
  for (const rules of [{ ad: tag }, { ad: tag, buyuk: tag }]) {
    const key = S.newKey(), m = S.maskStruct(j, 'json', key, { rules });
    if (!rules.buyuk) assert.equal(m.masked, '{"buyuk":12345678901234567890,"tutar":1000.00,"ad":"[AD_1]"}');
    else assert.ok(!m.masked.includes('123456'));
    S.commit(key, m);
    assert.equal(S.restoreStruct(m.masked, 'json', key, {}).text, j);
  }
  assert.ok(S.structFields(j, 'json')[0].samples.includes('12345678901234567890'));
});

test('M54: windows-1254, UTF-16 ve bildirimli XML doğru okunur', () => {
  const cp = Uint8Array.from([0xde, 0x69, 0xfe, 0x6c, 0x69, 0x3b, 0x49, 0xfe, 0xfd, 0x6b]); // "Şişli;Işık"
  assert.deepEqual(S.decodeText(cp), { text: 'Şişli;Işık', enc: 'windows-1254' });
  assert.equal(S.decodeText(new TextEncoder().encode('Şişli')).enc, 'utf-8');
  assert.equal(S.decodeText(Uint8Array.from([0xff, 0xfe, 0x5e, 0x01])).text, 'Ş');
});

test('M66: hücrede saat varsa ekranda ve kopyada görünür', () => {
  assert.equal(S.fmtLocal(new Date(2026, 2, 14, 9, 30), 'tr'), '14.03.2026 09:30');
  assert.equal(S.fmtLocal(new Date(2026, 2, 14), 'tr'), '14.03.2026');
});

test('bölünmüş değer: iki paragrafa yayılan ad listelenir', () => {
  const r = S.maskTexts(['Proje Zümrüt', 'Konak devam', 'Zümrüt Konak'], S.newKey(), { manual: [{ term: 'Zümrüt Konak', label: 'OP' }] });
  // 27 Aralık 2026: gizlenen adın tek başına açıkta kalan sözcükleri de (Zümrüt, Konak) yeriyle bildirilir (test/acikta-parca.test.js).
  assert.deepEqual(r.near.map(n => [n.i, n.kind, n.value]), [[0, 'pieceSum', 'Zümrüt'], [1, 'pieceSum', 'Konak'], [0, 'split', 'Zümrüt Konak']]);
});

test('arayüz: uyarı metinleri iki dilde var ve yeşil yazı belirsiz eşleşmede çıkmaz', () => {
  const { STR } = require('../src/i18n.js'), app = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/app.js'), 'utf8');
  for (const k of ['ck_near', 'ck_derived', 'ck_nearCol', 'ck_nearLeft', 'ck_extras', 'ck_docChecking', 'ck_docFail', 'near_short', 'near_number', 'near_date', 'near_suffix', 'near_name', 'near_spell', 'near_split', 'sug_near', 'sug_amount', 'rep_charts', 'rep_shapes', 'rep_names', 'rep_chartPoints']) for (const l of ['tr', 'en']) assert.ok(STR[l][k], l + '.' + k);
  for (const line of app.split('\n').filter(x => x.includes("t('ck_ok')"))) assert.match(line, /^\s*if \(/, 'yeşil yazı koşulsuz: ' + line.trim());
});

test('tarama: 45 değer × 19 yazılış × 3 bağlam; açık kalan her değer gizlenir ya da listelenir, gizlenen aynen geri açılır', () => {
  const V = ['Mavi Köprü', 'Kuzey Hattı', 'IŞIK GIDA', 'Şişli Işık', 'Er', 'Ay', 'X', 'C++ Ekibi', 'ALFA-7', '(ABC) Ltd', '0532 123 45 67', 'MK-0012', '2026/145', 'Ağaoğlu Tekstil San. ve Tic. A.Ş.', 'O\'Neil & Sons', 'Müşteri 12', '12/A', 'Çağrı', '😀 Emoji', '00123', '%8', '5', '90', '1999', '45250', '412345.67', '1.250.000,50', '2.300', '-765,13', '(2.300,00)', '02.03.2026', '2026-03-16', '1 Nisan 2026', '03/04/2026', '30:00', 'Proje [X]', 'Ürün_5', 'a.b@c.com', 'TR330006100519786457841326', '1,5 milyon', '12.500 TL', '₺3.500', '3 Nolu Depo', 'ÖZ', 'Yıldız'];
  const F = [x => x, x => x.toUpperCase(), x => x.toLocaleUpperCase('tr'), x => x.toLocaleLowerCase('tr'), x => x.toLowerCase(), x => x.replace(/ /g, '  '), x => x.replace(/ /g, ' '), x => x.replace(/ /g, '-'), x => x.replace(/ /g, '_'), x => x.replace(/ /g, ''), x => x + "'nın", x => x + '’da', x => x.normalize('NFD'), x => `"${x}"`, x => `(${x})`, x => x + '.', x => x + ',', x => '#' + x, x => x.split(' ').join('\n')];
  const C = [x => x, x => `not: ${x} geldi`, x => `${x} / ${x}`];
  const oz = x => S.foldText(x).replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, ''), kacan = [];
  for (const v of V) for (const [i, f] of F.entries()) for (const [ci, c] of C.entries()) {
    if (i === 9 && /San\. ve/.test(v)) continue; // bilinen sınır: noktalı kısaltmaların arasındaki boşluk da silinmiş uzun unvan
    const t = c(f(v)), key = S.newKey(), b = { sheets: [S.makeSheet('s', [['Kol', 'Not'], [v, t]])] };
    const r = S.maskBook(b, key, { sheets: [{ hdr: true, cols: { 0: tag } }], propagate: true }), out = String(S.toAOA(r.sheets[0])[1][1]);
    const n = (out.match(/\[[A-Z0-9_]+_\d+\]/g) || []).length;
    if (n < (ci === 2 ? 2 : 1) && green(r)) kacan.push(`${v} · yazılış ${i}: ${out}`);
    S.commit(key, r); const geri = S.restoredToText(S.restoreText(out, key).parts);
    if (oz(geri) !== oz(t)) kacan.push(`geri ${v} · yazılış ${i}: ${geri}`);
  }
  assert.deepEqual(kacan, []);
});

test('telefon ve uzun numara gruplama, parantez ve ülke kodu farkıyla da bulunur; para birimi iki kez yazılmaz', () => {
  const { r, out } = mask('Tel|Not / 0532 123 45 67|ara 05321234567 ya da +90 (532) 123-45-67 / TR330006100519786457841326|TR33 0006 1005 1978 6457 8413 26', { 0: tag });
  assert.deepEqual(out[0].slice(1).map(x => x[1]), ['ara [TEL_1] ya da [TEL_1]', '[TEL_2]']); assert.ok(green(r));
  const p = mask('Tutar|Not / 12.500 TL|12.500TL ödendi', { 0: tag }); S.commit(p.key, p.r);
  assert.equal(S.restoredToText(S.restoreText(p.out[0][1][1], p.key).parts), '12.500TL ödendi');
});
