// 28 Aralık 2026, sürüm denemesi: "Onayladı, O'Brien, Emily" yazımında gizli kişinin soyadı açık gidiyordu; virgülden önceki büyük harfli iş sözü kişi adı sanılıyordu.
// Beklenenler elle yazılmıştır.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const calis = (t, G = [], auto = true) => { const k = S.newKey(), m = S.maskText(t, k, { lang: 'tr', auto, manual: G.map(term => ({ term, label: 'AD' })) }); return { m: m.masked.replace(/\[AD_(\d+)(_SON|_ILK)?(?:_\d+)?\]/g, (_, n, u) => '#' + n + (u ? u[1] : '')), geri: S.restoredToText(S.restoreText(m.masked, S.keyWith(k, m), { lang: 'tr' }).parts) }; };
const SOZ = ['Onayladı', 'onayladı', 'ONAYLADI', 'Hazırlayan', 'Kontrol eden', 'Kontrol Eden', 'Teslim Alan', 'İmzaladı', 'Reviewed by', 'Approved', 'Checked', 'Onay', 'Bölge Müdürü'];

test('iş sözünden sonra ters yazılmış kesmeli ve tireli ad bütünüyle gizlenir (13 söz × 5 ad × 5 devam × otomatik açık, kapalı)', () => {
  for (const s of SOZ) for (const [soy, ad] of [["O'Brien", 'Emily'], ['D’Arcy', 'Emily'], ['Smith-Jones', 'Emily'], ['Öz-Kaya', 'Elif Su'], ["O'Neill-Kaya", 'Rachel']]) for (const son of ['', '.', ' imzaladı', ', 45', ', Depo']) for (const auto of [true, false]) {
    const t = `${s}, ${soy}, ${ad}${son}`, x = calis(t, [`${ad} ${soy}`], auto); assert.equal(x.m, `${s}, #1S, #1I${son}`, t); assert.equal(x.geri, t); }
});
test('ad verilmeden de O\' ve D\' ile başlayan soyadı açık kalmaz; virgül ve iki nokta (13 söz × 3 ad)', () => {
  for (const s of SOZ) for (const y of ["O'Brien, Emily", 'D’Arcy, Elif Su', "O'Neill-Kaya, Rachel"]) for (const a of [', ', ': ']) { const t = `${s}${a}${y} geldi`, x = calis(t); assert.equal(x.m, `${s}${a}#1S, #1I geldi`, t); assert.equal(x.geri, t); }
});
// 28 Aralık 2026, yeniden deneme: #74'ün ilk hâlinde 12 söz açık kalıyordu. Gizlenen kişi için söz listesine bakılmaz; tanınmayan söz de sayılır.
const KALAN = ['Reddetti', 'Açan', 'Kapatan', 'Kaydeden', 'İmzalı', 'Teslim Alındı', 'Boşaltan', 'Paraf', 'Released', 'Dispatched', 'Cc', 'Attn'], LISTEDE_YOK = ['Zımba', 'Gereği', 'Vekili', 'Kutu', 'Fwrd', 'Depo', 'Bursa', 'Sipariş', 'Escalation', 'Xyz'];
test('gizlenen kişi: virgülden önceki söz ne olursa olsun kesmeli ve tireli soyadı gizlenir (22 söz × 4 ad × 5 devam × otomatik açık, kapalı)', () => {
  for (const s of [...KALAN, ...LISTEDE_YOK]) for (const [soy, ad] of [["O'Brien", 'Emily'], ['D’Arcy', 'Su'], ['Öz-Kaya', 'Elif Su'], ["O'Neill-Kaya", 'Rachel']]) for (const son of ['', '.', ' geldi', ', 45', ', Depo']) for (const auto of [true, false]) {
    const t = `${s}, ${soy}, ${ad}${son}`, x = calis(t, [`${ad} ${soy}`], auto); assert.equal(x.m, `${s}, #1S, #1I${son}`, t); assert.equal(x.geri, t); }
});
test('ad verilmemişse: iş sözü çekiminden tanınır (12 söz ve listede tek tek yazılı olmayan çekimler)', () => {
  for (const s of [...KALAN, 'Reddeden', 'Reddedildi', 'Taşıyan', 'Yükledi', 'Kapatıldı', 'Paketlendi', 'Sevk Eden', 'Okuttu', 'Voided', 'Escalated', 'Bcc']) for (const a of [', ', ': ']) assert.equal(calis(`${s}${a}O'Brien, Emily geldi`).m, `${s}${a}#1S, #1I geldi`, s);
});
test('fazladan gizleme yok: eşya, yer, başlık sözünden sonra marka; firma adı', () => {
  for (const s of ['Kartı', 'Hattı', 'Ürün', 'Marka', 'Depo', 'Ankara', 'Raf', 'Zaman', 'Vatan', 'Düzen', 'Orman', 'Kazan', 'Çıktı', 'Bağlantı', 'Batı', 'Speed', 'Shed', 'Seed', 'Limited', 'Screen']) for (const a of [', ', ': ']) assert.match(calis(`${s}${a}O'Neill, Elif geldi`).m, /O'Neill/, s);
  for (const f of ["O'Hara Shipping", "O'Hara Ltd", "D'Angelo Foods"]) for (const s of ['Onayladı', 'Teslim aldı', 'Released']) for (const a of [', ', ': ']) assert.ok(calis(`${s}${a}${f}, Barış`).m.includes(f), `${s}${a}${f}`);
});
test('virgülden önce bilinen bir ad varsa soyadı onun olabilir: gizlenmez; kişi olmayan söz gizlenmez', () => {
  for (const b of ['Ali Demir', 'Sean', 'Elif Su', 'Aylin Batur']) { const t = `${b}, O'Brien, Emily geldi`; assert.equal(calis(t, ["Emily O'Brien"], false).m, t); }
  assert.equal(calis("Ahmet Reddetti, O'Brien, Emily", ["Emily O'Brien"], false).m, 'Ahmet Reddetti, #1S, #1I');
  for (const t of ["Onayladı, L'Oreal, Emily", 'Kontrol, Ar-Ge, Ali']) assert.match(calis(t).m, /L'Oreal|Ar-Ge/); assert.equal(calis("Reddetti, O'Brien, Emily", ['Kemal Tosun'], false).m, "Reddetti, O'Brien, Emily");
});
test('"Kontrol Eden, Soyad, Ad" satırı tablo başlığı sayılmaz: alttaki satırların ilk sözü gizlenmez', () => {
  assert.equal(calis('Kontrol Eden, Weber-Klein, Hannah\nTel yok', ['Hannah Weber-Klein']).m, 'Kontrol Eden, #1S, #1I\nTel yok');
  assert.equal(calis("Kontrol Eden, D'Amico, Luca geldi.\nSonra, Koli 4, Rampa.", ["Luca D'Amico"]).m, 'Kontrol Eden, #1S, #1I geldi.\nSonra, Koli 4, Rampa.');
  assert.doesNotMatch(calis('Kontrol Eden, Koli, Raf\nOya Tezcan, 4, A1\nEmre Uysal, 5, B2').m, /Tezcan|Uysal/);
});
