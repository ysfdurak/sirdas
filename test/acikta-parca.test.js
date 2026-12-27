// 27 Aralık 2026, zor veri turu (sirdas-tesvik-01): "Demir, Ayşe Demir" → "[AD_1] Demir" çıkıyordu: gizli kişinin soyadı açıkta, uyarı yok.
// Bu dosya üç şeyi korur: (1) kök neden: değerin kendi yazılışı, onunla çakışan ters sıra eşleşmesinden önce gelir;
// (2) son güvence: gizlenen adın tek başına açıkta kalan her sözcüğü sayısıyla ve yeriyle bildirilir; (3) tohumlu rastgele ad listeleri.
// Rastgele koşu CI'da 200 örnektir; tamamı için: SIRDAS_FUZZ=2000 node --test test/acikta-parca.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

const CFG = { sheets: [{ hdr: true, include: true, cols: { 0: { action: 'tag' } }, cells: [], holes: [] }], propagate: true, lang: 'tr' };
/** Ad sütunu etiketlenir, Not sütunu açık gider. Dönüş: maskeli not, hücrenin parçaları, uyarılar, geri açılmış not. */
function tablo(gizli, not) {
  const rows = [['Ad', 'Not'], ...gizli.map((g, i) => [g, i === 0 ? not : 'z'])], key = S.newKey();
  const r = S.maskBook({ sheets: [S.makeSheet('S', rows)] }, key, CFG); S.commit(key, r);
  const v = r.sheets[0].rows[1][1], out = S.toAOA(r.sheets[0])[1][1];
  const geri = S.restoreValue(out, key, { numbers: true, dates: true, sheet: 'S', idx: 1, at: 'B2' }, 'Not').value;
  return { out, parts: v && v.p ? v.p : [String(v)], near: r.near.list.filter(x => x.where && x.where.cell === 'B2'), leaks: r.leaks.total, toplam: r.near.total, geri, key };
}
/** Önce tabloyla anahtara yazılır, sonra serbest metin o anahtarla maskelenir ("bilinen değer" yolu). */
function metin(gizli, not) {
  const key = S.newKey(), r0 = S.maskBook({ sheets: [S.makeSheet('S', [['Ad'], ...gizli.map(g => [g])])] }, key, CFG); S.commit(key, r0);
  const m = S.maskText(not, key, { lang: 'tr' }), k2 = S.keyWith(key, m), g = S.restoreText(m.masked, k2, { numbers: true, dates: true, lang: 'tr' });
  return { out: m.masked, parts: m.parts, near: m.near.map(x => ({ value: x.word || x.text, kind: x.kind, n: x.n })), geri: S.restoredToText(g.parts) };
}

test('sirdas-tesvik-01: aynı soyadlı biri hemen önde yazılınca gizli kişinin soyadı açıkta kalmaz', () => {
  for (const [not, beklenen] of [
    ['Demir, Ayşe Demir', 'Demir, [AD_1]'], ['Fatma Demir, Ayşe Demir', 'Fatma Demir, [AD_1]'], ['Demir\nAyşe Demir', 'Demir\n[AD_1]'],
    ['Demir\tAyşe Demir', 'Demir\t[AD_1]'], ['Ali Demir Ayşe Demir', 'Ali Demir [AD_1]'], ['Aile: Fatma Demir, Ayşe Demir, Ali Demir', 'Aile: Fatma Demir, [AD_1], Ali Demir']]) {
    for (const yol of [tablo, metin]) { const x = yol(['Ayşe Demir'], not); assert.equal(x.out, beklenen, yol.name + ': ' + JSON.stringify(not)); assert.equal(x.geri, not, 'geri açınca aynı: ' + JSON.stringify(not)); }
  }
  // Aynı bulucuyu kullanan öteki yollar: elle eklenen ifade (serbest metin) ve Word/PowerPoint paragrafları.
  const elle = { manual: [{ term: 'Ayşe Demir', label: 'AD' }], lang: 'tr' };
  assert.equal(S.maskText('Demir, Ayşe Demir', S.newKey(), elle).masked, 'Demir, [AD_1]');
  const b = S.maskTexts(['Fatma Demir, Ayşe Demir', 'Demir\tAyşe Demir'], S.newKey(), elle);
  assert.deepEqual(b.parts.map(ps => ps.map(p => (typeof p === 'string' ? p : '[' + p.t + ']')).join('')), ['Fatma Demir, [AD_1]', 'Demir\t[AD_1]']);
  assert.deepEqual(b.near.map(n => [n.i, n.value, n.kind]), [[0, 'Demir', 'piece'], [1, 'Demir', 'piece']]);
  // Ters sıra kuralı yerinde: tek başına "Demir, Ayşe" yine aynı kişidir.
  assert.equal(tablo(['Ayşe Demir'], 'Demir, Ayşe geldi').out, '[AD_1_SON], [AD_1_ILK] geldi');
  assert.equal(tablo(['Ayşe Demir'], 'Demir, Ayşe geldi').geri, 'Demir, Ayşe geldi');
});

test('son güvence: gizlenen adın açıkta kalan her sözcüğü sayısıyla ve yeriyle bildirilir, sessiz geçilmez', () => {
  const x = tablo(['Ayşe Demir'], "Fatma Demir, Ayşe Demir, Ali Demir'in ve DEMİR ailesi; Demirin evi");
  assert.equal(x.out, "Fatma Demir, [AD_1], Ali Demir'in ve DEMİR ailesi; Demirin evi", 'başkasının soyadı kendiliğinden gizlenmez');
  assert.deepEqual(x.near.map(n => [n.value, n.kind, n.where.cell]), [['Demir', 'piece', 'B2'], ['Demir', 'piece', 'B2'], ['DEMİR', 'piece', 'B2'], ['Demirin', 'piece', 'B2']]);
  assert.equal(x.toplam, 4, 'yeşil yazı çıkmaz: 4 yer bakılacak'); assert.equal(x.leaks, 0);
  // Türkçe I/İ/ı/i: büyük harfle yazılan soyadı da yakalanır.
  for (const [ad, not, deger] of [['Işıl Irmak', 'IRMAK geldi', 'IRMAK'], ['İpek İnce', 'ince hanım, INCE ve İNCE', 'INCE'], ['Ali Yılmaz', 'YILMAZ ailesi', 'YILMAZ']]) assert.ok(tablo([ad], not).near.some(n => n.value === deger), ad + ' → ' + not);
  // Küçük harfli yaygın sözcük (demir kapı) ad parçası sayılmaz; yaygın olmayan küçük harfli soyadı sayılır.
  assert.equal(tablo(['Ayşe Demir'], 'demir kapı ve kaya').toplam, 0);
  assert.deepEqual(tablo(['Ali Öztürk'], 'öztürk aradı').near.map(n => n.value), ['öztürk']);
  // Serbest metinde, anahtardaki bilinen değerle de aynı uyarı çıkar.
  assert.deepEqual(metin(['Ayşe Demir'], 'Fatma Demir, Ayşe Demir').near.map(n => [n.value, n.kind]), [['Demir', 'piece']]);
  // Hiç parça kalmadıysa uyarı da yoktur.
  assert.equal(tablo(['Ayşe Demir', 'Fatma Demir'], 'Fatma Demir, Ayşe Demir').toplam, 0);
});

/* ---------------- Tohumlu rastgele ad listeleri ---------------- */
const rastgele = tohum => () => { tohum |= 0; tohum = tohum + 0x6D2B79F5 | 0; let t = Math.imul(tohum ^ tohum >>> 15, 1 | tohum); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const ADLAR = 'Ayşe Ali Fatma Işıl İsmail Ilgın İpek Çağrı Şule Ömer Zeynep Irmak Mehmet Elif Gökhan Ümit Özge Hüseyin Iraz İlker'.split(' ');
const SOYADLAR = 'Demir Kaya Yılmaz Işık İnce Çelik Şahin Öztürk Aydın Yıldız Ilıcak İnal Güneş Kılıç Özışık Irmak Şimşek Ünal Çınar Aksoy'.split(' ');
const DIGER = [['Depo 45', ['Depo 45']], ['0532 123 45 67', ['0532 123 45 67', '05321234567', '+90 532 123 45 67', '(0532) 123-45-67']], ['a.demir7@ornek.com', ['a.demir7@ornek.com']],
  ['684512', ['684512', '684.512', '684.512,00']], ["Sean O'Brien", ["Sean O'Brien", 'Sean O’Brien', "O'Brien, Sean", 'O’Brien, Sean']], ['MK-0071/B', ['MK-0071/B']]];
const AYRAC = [', ', ',', '\n', '\t', ' ', '; ', ' ve ', '. ', ' / ', ', \n'], EK = ["'in", "'e", "'den", "'ın", "'i", "'ye"];
const kucuk = s => s.toLocaleLowerCase('tr').replace(/ı/g, 'i'), duz = s => kucuk(String(s).normalize('NFC'));
/** Bir örnek: gizli kişiler, aynı soyadlı açık kişiler ve bunlardan kurulan not. yerler: gizli tam adın nottaki [baş, son) konumları. */
function ornek(R) {
  const sec = l => l[Math.floor(R() * l.length)], kisi = () => { let a, s; do { a = sec(ADLAR); s = sec(SOYADLAR); } while (duz(a) === duz(s)); return a + ' ' + s; };
  const gizli = []; while (gizli.length < 2 + Math.floor(R() * 3)) { const k = kisi(); if (!gizli.some(g => duz(g) === duz(k))) gizli.push(k); }
  const acik = []; for (let i = 0, n = 1 + Math.floor(R() * 3); i < n; i++) { const k = (R() < 0.8 ? sec(ADLAR) + ' ' + sec(gizli).split(' ')[1] : kisi()); if (!gizli.some(g => duz(g) === duz(k)) && k.split(' ')[0] !== k.split(' ')[1]) acik.push(k); }
  let not = R() < 0.3 ? 'Aile: ' : '', buyuk = false; const yerler = [];
  for (let i = 0, n = 3 + Math.floor(R() * 5); i < n; i++) {
    if (i) not += sec(AYRAC);
    const z = R();
    if (z < 0.5) { let g = sec(gizli); if (R() < 0.2) { g = g.toLocaleUpperCase('tr'); buyuk = true; } yerler.push([not.length, not.length + g.length]); not += g; if (R() < 0.3) not += sec(EK); }
    else if (z < 0.85 && acik.length) { not += sec(acik); if (R() < 0.2) not += sec(EK); }
    else not += sec(gizli).split(' ')[1]; // yalnız soyadı: başka biri de olabilir
  }
  return { gizli, diger: [], not, yerler, buyuk, baska: false };
}
/** Aynı örnek, sonuna ad dışındaki gizli değerlerle: rakam, @, telefon, kesme, tire. Konum metin kurulurken yazılır; koddan alınmaz.
 *  baska: numaranın başka yazılışı da gizlenir ama geri açınca seçilen yazılışla döner; onlarda yalnız konum denetlenir. */
function digerli(o, R) {
  const sec = l => l[Math.floor(R() * l.length)], y2 = o.yerler.slice(), diger = []; let not = o.not, baska = false;
  for (const [deger, yazilislar] of DIGER) if (R() < 0.35) { const y = R() < 0.5 ? deger : sec(yazilislar); if (y !== deger) baska = true; diger.push(deger); not += '; '; for (const p of y.split(', ')) { const a = not.length + y.indexOf(p); y2.push([a, a + p.length]); } not += y; } // "O'Brien, Sean": virgül yerinde kalır, iki yanı gizlidir
  return { ...o, diger, not, yerler: y2, baska };
}
/** Parçalardan özgün metni ve açık kalan konumları kurar. */
function acikKonumlar(parts) { let ozgun = ''; const acik = []; for (const p of parts) { const t = typeof p === 'string' ? p : p.v; if (typeof p === 'string') acik.push([ozgun.length, ozgun.length + t.length]); ozgun += t; } return { ozgun, acik }; }

test('rastgele ad listeleri: gizli ad çıktıda geçmez, açıkta kalan parçası bildirilir, maskele → geri aç bayt bayt aynıdır', () => {
  const N = +process.env.SIRDAS_FUZZ || 200, R = rastgele(20261227), R2 = rastgele(41); let uyari = 0, gecis = 0, bayt = 0;
  for (let n = 0; n < N; n++) {
    const o1 = ornek(R);
    for (const [yol, o] of [[tablo, o1], [metin, o1], ...[digerli(o1, R2)].flatMap(d => [[tablo, d], [metin, d]])]) {
      const x = yol(o.gizli.concat(o.diger), o.not), ne = `örnek ${n} (${yol.name}) gizli=${JSON.stringify(o.gizli)} not=${JSON.stringify(o.not)} çıktı=${JSON.stringify(x.out)}`;
      // Büyük harfle yazılmış gizli ad ("AYŞE DEMİR") aynı etiketi alır ve geri açınca anahtardaki yazılışla ("Ayşe Demir") döner: bilinen, ayrı konu.
      // O örneklerde yalnız harf büyüklüğü dışında aynı olduğu, ötekilerde bayt bayt aynı olduğu denetlenir.
      if (o.baska) assert.ok(x.geri.length); else if (o.buyuk) assert.equal(duz(x.geri), duz(o.not), 'geri açınca (harf büyüklüğü dışında) aynı değil: ' + ne); else { bayt++; assert.equal(x.geri, o.not, 'geri açınca aynı değil: ' + ne); }
      for (const g of o.gizli) assert.ok(!duz(x.out).includes(duz(g)), 'gizli ad çıktıda düz aramayla bulundu: ' + ne);
      const { ozgun, acik } = acikKonumlar(x.parts); assert.equal(ozgun, o.not, 'parçalar özgün metni vermiyor: ' + ne);
      // Karakter bazında (harf, rakam, @, kesme, tire): gizli değerin hiçbir karakteri açıkta kalmaz. Yalnız boşluk sayılmaz: "[AD_1] [AD_1]" arasındaki boşluk ad değildir.
      for (const [a, b] of o.yerler) { gecis++; assert.ok(!acik.some(([p, q]) => p < b && q > a && /\S/.test(o.not.slice(Math.max(p, a), Math.min(q, b)))), `gizli adın ${a}-${b} arası açıkta: ` + ne); }
      // Açıkta kalan ad parçaları: çıktıda sözcük olarak geçen her biri uyarı listesinde karşılık bulur.
      const parcalar = new Set(o.gizli.flatMap(g => g.split(' ').map(duz))), cikti = x.out.replace(/\[[A-Z_]+_\d+\]/g, ' ');
      const kalan = (cikti.match(/\p{L}+/gu) || []).filter(w => /\p{Lu}/u.test(w[0]) && parcalar.has(duz(w)));
      const bildirilen = x.near.flatMap(m => Array(m.n || 1).fill(m)).flatMap(m => (String(m.value).match(/\p{L}+/gu) || []).map(duz)).filter(w => parcalar.has(w));
      uyari += kalan.length;
      assert.ok(bildirilen.length >= kalan.length, `açıkta ${kalan.length} ad parçası var (${kalan.join(', ')}), bildirilen ${bildirilen.length}: ` + ne);
      for (const w of kalan) assert.ok(bildirilen.includes(duz(w)), `"${w}" açıkta ama uyarı listesinde yok: ` + ne);
    }
  }
  console.log(`# rastgele: ${N} örnek × 2 yol, ad dışı değerlerle ve onlarsız, gizli ad geçişi ${gecis}, açıkta kalıp bildirilen ad parçası ${uyari}, bayt bayt geri açılan ${bayt}/${N * 4}`);
});
