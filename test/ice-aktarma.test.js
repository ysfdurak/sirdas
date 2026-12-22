// Ortak içe aktarma paketine geçiş (ysfdurak.com/sablonlar/ice-aktarma, paket 1). Her test eski koddaki bir hatadan gelir:
//  - normHeader yalnız tr küçültmesi yapıyordu: "EMAIL" → "emaıl", "IBAN" → "ıban", "ID" → "ıd". Büyük harfli kişisel veri
//    sütunu tanınmıyor, maskelenmesi önerilmiyordu (maskeleme aracında kişisel veri açık gidebilir).
//  - parseTable her " işaretinde tırnak durumunu değiştiriyordu: hücre ortasındaki '12" boru' satırları birleştiriyordu.
//  - decodeText kendi kodlama çözücüsüydü; artık paketin metinCoz'u (BOM, katı UTF-8, olmazsa windows-1254).
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const S = require('../src/core.js');

const cp1254 = s => Uint8Array.from([...s].map(c => ({ 'Ş': 0xde, 'ş': 0xfe, 'İ': 0xdd, 'ı': 0xfd, 'Ğ': 0xd0, 'ğ': 0xf0, 'Ü': 0xdc, 'ü': 0xfc, 'Ö': 0xd6, 'ö': 0xf6, 'Ç': 0xc7, 'ç': 0xe7 }[c] ?? c.charCodeAt(0))));

test('büyük harfli EMAIL, IBAN, TC KIMLIK başlıkları kişisel veri sütunu olarak önerilir; ID kod sütunudur', () => {
  const head = ['EMAIL', 'IBAN', 'TC KIMLIK', 'AD SOYAD', 'ID', 'TUTAR'];
  assert.deepEqual(S.suggestColumns(head), { 0: 'EPOSTA', 1: 'IBAN', 2: 'TCKN', 3: 'AD' });
  // Küçük harfli ve Türkçe yazılışlar eskisi gibi tanınır
  assert.deepEqual(S.suggestColumns(['E-posta', 'Iban No', 'Tc Kimlik No', 'Adı Soyadı', 'İSİM']), { 0: 'EPOSTA', 1: 'IBAN', 2: 'TCKN', 3: 'AD', 4: 'AD' });
  // Kimlik sütunu ölçeklenmez, etiketlenir (ölçeklenen kimlik numarası katsayıyı ele verir)
  assert.equal(S.identityColumn('TC KIMLIK', ['12345678901']), true);
  assert.equal(S.suggestAction('TC KIMLIK', ['10000000146', '10000000278', '20000000046'], null), 'tag');
  // "ID" başlıklı tam sayı sütunu kod sayılır: etiketlenir, ölçeklenmez
  assert.equal(S.suggestAction('ID', ['1001', '1005', '1003'], null), 'tag');
  assert.equal(S.suggestAction('MÜŞTERİ NO', ['17', '4', '9'], null), 'tag');
});

test('büyük harfli başlıklı tabloda e-posta sütunu maskelenir ve değer başka hücrede de gizlenir', () => {
  const book = { sheets: [S.makeSheet('S1', S.parseTable('ID;EMAIL;NOT\n1;ali@ornek.com;ali@ornek.com yazdı'))] };
  const cols = Object.fromEntries(Object.entries(S.suggestColumns(book.sheets[0].rows[0])).map(([c, label]) => [c, { action: 'tag', label }]));
  const key = S.newKey(), r = S.maskBook(book, key, { sheets: [{ hdr: true, cols }], propagate: true });
  const out = S.toAOA(r.sheets[0]);
  assert.ok(!JSON.stringify(out).includes('ali@ornek.com'), JSON.stringify(out));
});

test('Türkçe Excel CSV kaydı (windows-1254): "Ayşe Işık" bozulmadan okunur, kodlama bildirilir', () => {
  const r = S.decodeText(cp1254('Ad Soyad;Şehir\nAyşe Işık;İzmir\n'));
  assert.equal(r.enc, 'windows-1254');
  assert.deepEqual(S.parseTable(r.text), [['Ad Soyad', 'Şehir'], ['Ayşe Işık', 'İzmir']]);
});

test('hücre ortasındaki tırnak düz metindir; hücre başındaki tırnak içinde ayraç ve satır sonu kalır', () => {
  assert.deepEqual(S.parseTable('Ürün;Adet;Not\n12" boru;4;depo\nVana;2;"a;b\nc"\n1/2" dirsek;1;x'),
    [['Ürün', 'Adet', 'Not'], ['12" boru', '4', 'depo'], ['Vana', '2', 'a;b\nc'], ['1/2" dirsek', '1', 'x']]);
  // Excel'den yapıştırılan sekmeli metin
  assert.deepEqual(S.parseTable('Ad\tBoy\r\nAli\t5" 2\r\n'), [['Ad', 'Boy'], ['Ali', '5" 2']]);
  // Tek sütunluk ondalık virgüllü sayı ayraç sanılmaz
  assert.deepEqual(S.parseTable('1,5\n2,5'), [['1,5'], ['2,5']]);
});

test('BOM: UTF-8 BOM\'lu dosyada ilk başlık temiz okunur ve tanınır; UTF-16 BOM da çözülür', () => {
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('EMAIL;Ad\nx@y.com;Ali\n')]);
  const r = S.decodeText(bom), rows = S.parseTable(r.text);
  assert.equal(rows[0][0], 'EMAIL');
  assert.deepEqual(S.suggestColumns(rows[0]), { 0: 'EPOSTA', 1: 'AD' });
  assert.equal(S.parseTable('\uFEFFIBAN;Ad\nTR1;Ali')[0][0], 'IBAN');
  assert.equal(S.decodeText(Buffer.from('\ufeffAyşe Işık', 'utf16le')).text, 'Ayşe Işık');
  // Zip (xlsx) "CSV" diye verilirse metin sayılmaz; boş dosya boş metindir
  assert.throws(() => S.decodeText(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14])), { code: 'not_text' });
  assert.deepEqual(S.decodeText(new Uint8Array(0)), { text: '', enc: 'utf-8' });
});

test('eski anahtarın başlıkları yeni anahtar biçimine çevrilir: geri açmada ölçekli sütun yine bulunur', () => {
  const k = S.upgradeKey({ entries: {}, excluded: [], scaled: { headers: ['birim fiyat', 'maaş'] }, dated: { headers: ['teslim tarihi'] },
    rec: { cols: { 'S1\u0001birim fiyat': 's', 'S1\u0001emaıl': 't', 'S1\u0001#3': 'o', '\u0001/a.b': 's' } } });
  assert.deepEqual(k.scaled.headers, ['birim_fiyat', 'maas']);
  assert.deepEqual(k.dated.headers, ['teslim_tarihi']);
  assert.deepEqual(k.rec.cols, { 'S1\u0001birim_fiyat': 's', 'S1\u0001email': 't', 'S1\u0001#3': 'o', '\u0001/a.b': 's' });
  assert.deepEqual(S.upgradeKey(JSON.parse(JSON.stringify(k))).rec.cols, k.rec.cols); // iki kez çevirmek zararsız
});

test('src/ice-aktarma.js, paket kopyasından (src/ice-aktarma.mjs) üretilmiş haliyle aynı', async () => {
  const { uret } = await import('../tools/ice-aktarma-uret.mjs');
  const kok = path.join(__dirname, '..');
  assert.equal(readFileSync(path.join(kok, 'src/ice-aktarma.js'), 'utf8'), uret(readFileSync(path.join(kok, 'src/ice-aktarma.mjs'), 'utf8')),
    'src/ice-aktarma.js güncel değil: node tools/ice-aktarma-uret.mjs');
  const mod = await import('../src/ice-aktarma.mjs');
  assert.equal(S.iceAktarma.SURUM, mod.SURUM);
  assert.deepEqual(Object.keys(S.iceAktarma).sort(), Object.keys(mod).sort());
});
