// İkinci düzeltme turu (27 Aralık 2026). Beklenen değerler kodun çıktısından değil, girdinin nasıl kurulduğundan gelir (her satırın yanında yazar).
const test = require('node:test'), assert = require('node:assert');
const S = require('../src/core.js');
const CFG = { sheets: [{ hdr: true, include: true, cols: { 0: { action: 'tag' } }, cells: [], holes: [] }], propagate: true, lang: 'tr' };
const kitap = rows => { const key = S.newKey(), r = S.maskBook({ sheets: [S.makeSheet('S', rows)] }, key, CFG); return { r, out: S.toAOA(r.sheets[0]), key }; };
const gidisDonus = (t, once) => { const key = S.newKey(), el = { lang: 'tr', manual: [{ term: 'Ali Yılmaz', label: 'AD' }, { term: 'Ayşe Demir', label: 'AD' }] }; if (once) S.commit(key, S.maskText(once, key, el)); const m = S.maskText(t, key, el); return { m, geri: S.restoredToText(S.restoreText(m.masked, S.keyWith(key, m), { lang: 'tr' }).parts) }; };

test('sirdas-tesvik-2-01: ad parçası uyarısı yalnız sahibi aynı satırda gizliyken sayılır; ötekiler sözcük başına tek özet; liste kesilmez', () => {
  // 260 müşteri, hepsi ayrı soyadlı (Soyad000…): 250 satırın notunda KENDİ soyadı ("Soyadaaa Hanım aradı"), 10 satırın notunda bir SONRAKİ müşterinin soyadı.
  // Açık temsilci sütununda ilk müşterinin soyadı ("Selin Soyadaaa"; ilk satırda ikinci müşterininki). Elle sayım: haklı 250 (sınır 200 + 50); başka satırda 11 sözcük.
  const ad = i => 'Soyad' + String.fromCharCode(97 + Math.floor(i / 26)).repeat(2) + String.fromCharCode(97 + i % 26);
  const rows = [['Müşteri', 'Temsilci', 'Not']]; for (let i = 0; i < 260; i++) rows.push(['Zeynep ' + ad(i), 'Selin ' + ad(i ? 0 : 1), `${ad(i < 250 ? i : (i + 1) % 260)} Hanım aradı.`]);
  const { r } = kitap(rows), L = r.near.list, hakli = L.filter(x => x.kind === 'piece'), ozet = L.filter(x => x.kind === 'pieceSum');
  assert.equal(hakli.length, 250, 'haklı 250 uyarının hepsi listede (200 sınırı yok)');
  assert.deepEqual(L.slice(0, 250).map(x => x.kind), Array(250).fill('piece'), 'haklı olanlar önce gelir');
  assert.equal(r.near.total, 250, 'toplam yalnız haklıları sayar'); assert.equal(r.near.piece.rows, 250);
  assert.equal(new Set(hakli.map(x => x.where.cell)).size, 250); assert.ok(hakli.every(x => /^C/.test(x.where.cell)), 'temsilci sütunu (B) tek tek uyarı üretmez');
  const ilk = ozet.find(x => x.value === ad(0)); assert.equal(ozet.length, 11, 'başka satırda geçen 11 soyadı (notlarda 10, ilk satırın temsilcisi 1): sözcük başına bir satır');
  assert.equal(ilk.n, 259 + 1, 'temsilci sütununda 259 satır (kendi satırı hariç) + son müşterinin notu'); assert.equal(ilk.owners, 1);
  // Temiz liste: soyadları yalnız BAŞKA satırlarda geçiyor (temsilci, mahalle, sıradan sözcük) → sayılan uyarı 0, yeşil yazı engellenmez.
  const temiz = kitap([['Müşteri', 'Temsilci', 'Not'], ['Ayşe Demir', 'Selin Kaya', 'Kaya Mahallesi şubesi, Aydın'], ['Ali Kaya', 'Onur Demir', 'Demir kapı siparişi']]).r;
  assert.equal(temiz.near.total, 0); assert.deepEqual(temiz.near.list.map(x => [x.value, x.kind, x.n]), [['Kaya', 'pieceSum', 2], ['Demir', 'pieceSum', 2]]);
});

test('sirdas-tesvik-2-02: girdide zaten duran köşesiz AD_1 / {AD_1} geri açmada kişiye çevrilmez', () => {
  for (const t of ["SELECT AD_1, AD_2, TEL_1 FROM MUSTERI WHERE AD_1 = 'Ali Yılmaz' OR AD_2 = 'Ayşe Demir';", "df.rename(columns={'musteri':'AD_1'}) # {AD_1}, <AD_2>: Ali Yılmaz ve Ayşe Demir"]) {
    const x = gidisDonus(t); assert.equal(x.geri, t); assert.ok(!x.m.masked.includes('Ali Yılmaz') && !/\[AD_[12]\]/.test(x.m.masked), 'yeni etiket girdideki adı almaz: ' + x.m.masked);
  }
  // Anahtarda AD_1 önceden verilmişse (ad değişemez): girdideki köşesiz AD_1 yine yerinde kalır, köşeli [AD_1] açılır.
  const t = 'Sütun AD_1 boş, Ali Yılmaz aradı.', y = gidisDonus(t, 'Ali Yılmaz geldi'); assert.equal(y.m.masked, 'Sütun AD_1 boş, [AD_1] aradı.'); assert.equal(y.geri, t);
  // Yapay zekânın köşesini düşürdüğü etiket (girdide yoktu) eskisi gibi açılır.
  const key = S.newKey(), m = S.maskText('Ali Yılmaz aradı', key, { lang: 'tr', manual: [{ term: 'Ali Yılmaz', label: 'AD' }] }), k = S.keyWith(key, m), ac = s => S.restoredToText(S.restoreText(s, k, { lang: 'tr' }).parts);
  assert.equal(ac('AD_1 aradı, {AD_1}'), 'Ali Yılmaz aradı, {Ali Yılmaz}'); assert.equal(ac('\\[AD_1\\] aradı'), 'Ali Yılmaz aradı');
});

test('sirdas-tesvik-2-03: etiketin önündeki ters eğik çizgi (dosya yolu, ETKİALANI\\kullanıcı) geri açmada silinmez', () => {
  for (const t of ['Dosya C:\\Users\\Ali Yılmaz\\Belgeler\\sozlesme.docx içinde.', 'Oturum HOLDING\\Ayşe Demir ile açıldı', '\\\\dosya01\\ortak\\Ali Yılmaz\\2026']) assert.equal(gidisDonus(t).geri, t);
});

test('sirdas-tesvik-2-05: iki harfli ad sözcüğü (Su, Er) açıkta kalınca uyarı listesinde', () => {
  assert.deepEqual(kitap([['Ad', 'Not'], ['Su Tan', 'Aile: Su, Ece. SU TAN geldi.']]).r.near.list.map(x => [x.value, x.kind]), [['Su', 'piece']]);
  assert.deepEqual(kitap([['Ad', 'Not'], ['Efe Er', 'Er Bey aradı.']]).r.near.list.map(x => [x.value, x.kind]), [['Er', 'piece']]);
  assert.equal(kitap([['Ad', 'Not'], ['Efe Er', 'Erken geldi, su istedi. Erin notu.']]).r.near.list.length, 0, 'ekli ve küçük harfli iki harf uyarı değildir');
});
