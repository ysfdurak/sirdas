// Gerçek hayatta yazıldığı gibi kişisel veri (23 Aralık 2026 denetimi). Ölçüm seti kuralın zaten tanıdığı biçimlerden üretildiği
// için %100 görünüyordu; "482 739 165 86", küçük harfli IBAN ve BÜYÜK HARF adres açık kalıyordu. Ayrıca hiç seçilmeyen
// "Telefon" sütunu yeşil yazıyla gidiyordu (openPersonal).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

const maske = t => { const k = S.newKey(), r = S.maskText(t, k, { auto: true }); S.commit(k, r); return { r, k }; };
const T = '48273916550', ib = '330006100519786457841326';
assert.ok(S.validTCKN(T) && S.validIBAN('TR' + ib));

const GIZLI = [
  ['TC: 482 739 165 50 kayıtlı', '739'], ['TC 482-739-165-50', '739'], ['numara 482.739.165.50', '739'], ['TC kimlik no: 48273916511', '48273916511'],
  ['tr33 0006 1005 1978 6457 8413 26', '1005'], ['TR33-0006-1005-1978-6457-8413-26', '1005'], ['IBAN: 33 0006 1005 1978 6457 8413 26', '1005'], ['TR33 0006 1005 1978\n6457 8413 26', '1005'],
  ['ara 0532/123 45 67', '123 45'], ['0 (532) 123 45 67', '123 45'], ['Tel: 216 555 11 22', '555'],
  ['SUKRU CELIK geldi', 'CELIK'], ['Ozgur Ozturk geldi', 'Ozturk'], ['Mehmet Ali Can Yıldırım geldi', 'Yıldırım'], ['Fatma Hn. aradı', 'Fatma'],
  ['34-ABC-123 geldi', 'ABC'], ['34 A 12345 geldi', '12345'], ['34abc123 geldi', 'abc'], ['plaka 34 abc 123', 'abc'],
  ['CUMHURİYET MAH. ATATÜRK CAD. NO:5 AVCILAR/İSTANBUL', 'ATATÜRK'], ['Cumhuriyet Mh. Atatürk Cd. No:5', 'Atatürk'], ['cumhuriyet mah. atatürk cad. no:5', 'atatürk'],
  ['V.No: 6208910364', '6208910364'], ['YILDIZ TEKSTİL LTD.ŞTİ. ile', 'TEKSTİL'], ['ali.veli [at] sirket.com', 'veli']
];
test('sahadaki yazılışlar gizlenir ve geri açınca harfi harfine döner', () => {
  for (const [t, parca] of GIZLI) {
    const { r, k } = maske(t);
    assert.ok(!r.masked.includes(parca), `${t} → ${r.masked}`);
    assert.equal(S.restoredToText(S.restoreText(r.masked, k, {}).parts), t);
  }
});

test('aynı numaranın ayrı yazılışları tek etikettir', () => {
  assert.match(maske(`${T} ve 482 739 165 50`).r.masked, /^\[TCKN_1\] ve \[TCKN_1\]$/);
  assert.match(maske(`TR${ib} ve tr33 0006 1005 1978 6457 8413 26`).r.masked, /^\[IBAN_1\] ve \[IBAN_1\]$/);
});

test('benzeyen ama kişisel olmayan metne dokunulmaz', () => {
  for (const t of ['USD CAD 1250 kuru', 'EUR CAD paritesi 1,45', '10 ay 2024 sonunda', '15 cm 200 adet', '20 de 150 koli', '12 345 678 901 adet', '12.345.678.901 birim', 'Stok kodu 34-AB-12', 'Raf 12-B-0345',
    '100 200 300 400', '12-03-1985 14:30', 'GELEN SIPARIS LISTESI', 'DEPO MÜDÜRÜ SATIŞ RAPORU', 'sevk adresi mah. bilgisi eksik', 'müzik CD. 5 adet', 'Sen Türkiye için']) assert.equal(maske(t).r.masked, t);
});

test('emin olunamayan açık kalmaz, öneri olarak sorulur', () => {
  for (const t of ['no 482 739 165 12 yazılmış', '34 abc 123 geldi', 'ahmet yılmaz rampada', '4543 1234 5678 9010']) assert.ok(maske(t).r.suggestions.length, t);
});

const kitap = rows => ({ sheets: [S.makeSheet('Liste', rows)] });
test('otomatik tespit açıkken yalnız numara yazan hücre de gizlenir (ayraçlı yazım)', () => {
  const b = kitap([['İletişim'], ['0532 123 45 67'], ['(0533) 765-43-21'], ['482 739 165 50']]), r = S.maskBook(b, S.newKey(), { sheets: [{ hdr: true, cols: {} }], auto: true });
  assert.ok(r.sheets[0].rows.slice(1).every(x => x[0].p), JSON.stringify(r.sheets[0].rows));
});
const denet = (rows, sc, ek) => { const b = kitap(rows), cfg = { sheets: [Object.assign({ hdr: true, cols: {} }, sc)], ...ek }; return S.openPersonal(b, cfg, S.maskBook(b, S.newKey(), cfg)); };
const TABLO = [['Ad Soyad', 'İletişim', 'Belge', 'Şehir', 'Maliyet'], ['Zeynep Kırmızıgül', '0532 123 45 67', T, 'İzmir', '1250,50'], ['Ali Demirtaş', '0533 765 43 21', '482 739 165 50', 'Bolu', '990']];
test('seçilmeyen kişisel veri sütunu başlığına değil değerlerine bakılarak bulunur', () => {
  assert.deepEqual(denet(TABLO, { cols: { 0: { action: 'tag' } } }).map(x => [x.header, x.cat, x.sure, x.open]), [['İletişim', 'TEL', true, 2], ['Belge', 'TCKN', true, 2]]);
});
test('bilerek açık bırakılan, çıkarılan ya da otomatik gizlenen sütun sorulmaz', () => {
  assert.deepEqual(denet(TABLO, { cols: { 0: { action: 'tag' }, 1: { action: 'drop' } }, open: [2] }), []);
  assert.deepEqual(denet(TABLO, { cols: { 0: { action: 'tag' } } }, { auto: true }), []);
});
test('firma adı taşıyan "Müşteri" sütunu kesin sayılmaz; iş sütunları hiç sorulmaz', () => {
  assert.deepEqual(denet([['Müşteri', 'Operasyon', 'Adet'], ['Kuzey Yapı A.Ş.', 'Rampa Yükleme', '12'], ['Ege Tekstil', 'Sayım', '40']], {}).map(x => [x.header, x.sure]), [['Müşteri', false]]);
});
test('JSON alanlarında da aynı denetim', () => {
  const j = JSON.stringify([{ ad: 'Zeynep Kırmızıgül', iletisim: '0532 123 45 67', sehir: 'İzmir' }]), rules = { '[].ad': { action: 'tag', label: '' } };
  const r = S.maskStruct(j, 'json', S.newKey(), { rules });
  assert.deepEqual(S.openPersonalFields(r.masked, 'json', rules).map(x => [x.path, x.cat]), [['[].iletisim', 'TEL']]);
});

test('gizlenen adet, IBAN içindeki dört haneyle aynıysa IBAN bölünmez', () => {
  const b = kitap([['Hesap', 'Adet'], ['tr33 0006 1005 1978 6457 8413 26', '1005'], ['TR33-0006-1005-1978-6457-8413-26', '1978']]);
  const r = S.maskBook(b, S.newKey(), { sheets: [{ hdr: true, cols: { 1: { action: 'tag' } } }], auto: true });
  assert.deepEqual(r.sheets[0].rows.slice(1).map(x => x[0].p.map(q => q.t)), [['IBAN_1'], ['IBAN_1']]);
  const k = S.newKey(); S.commit(k, S.maskBook(b, k, { sheets: [{ hdr: true, cols: { 1: { action: 'tag' } } }] }));
  assert.match(S.maskText('hesap tr33 0006 1005 1978 6457 8413 26', k, { auto: true }).masked, /^hesap \[IBAN_\d+\]$/);
});
