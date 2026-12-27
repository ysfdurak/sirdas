// 27 Aralık 2026, rövanş: ad vermeden yapıştırılan iş belgeleri. Adların çoğu ad listesinde yoktur; hangi harfin kime ait olduğu üretirken bilinir.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
let s = 90210; const R = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, sec = l => l[Math.floor(R() * l.length)];
const YENI = 'Zerda Tibet Lorin Payidar Künter Ezgin Mavisel Boysan'.split(' '), BILINEN = 'Ayşe Murat Elif Hasan Zeynep Burak Selin Emre'.split(' '), SOY = 'Kutlugün Tosyalı Berkmen Varlık Sarıgül Evcil Onat Gökalp Uslu Teker'.split(' ');
const kisi = (yeni = R() < 0.4) => [sec(yeni ? YENI : BILINEN) + (R() < 0.25 ? ' ' + sec(BILINEN) : ''), sec(SOY)], duz = p => p.join(' '), ters = p => `${p[1]}, ${p[0]}`, buyuk = p => `${p[1].toLocaleUpperCase('tr')}, ${p[0]}`, benzersiz = n => { const o = []; while (o.length < n) { const p = kisi(); if (new Set(duz(p).split(' ')).size === duz(p).split(' ').length && !o.some(q => duz(q) === duz(p))) o.push(p); } return o; };
const maskele = (t, ek = {}) => { const k = S.newKey(), m = S.maskText(t, k, { lang: 'tr', auto: true, ...ek }), K = S.keyWith(k, m); return { ...m, K, geri: S.restoredToText(S.restoreText(m.masked, K, { lang: 'tr' }).parts) }; };
const dizi = x => String(x).toLocaleLowerCase('tr').split(/[\s,]+/).sort().join(' ');
const bas = t => t.replace(/_(?:ILK|SON|FIRST|LAST)(?:_\d+)?$/, '');

// 1.3.11'in gizlediği sözcük artık hiçbir hâlde açılmaz (test/taban.test.js); onun fazladan gizledikleri ("Bursa Depo", ad arkasındaki "Devralan") bu yüzden gizli kalabilir.
const tabanda = t => { const g = new Uint8Array(t.length); for (const c of S.tabanAdlari(t, [], () => [], () => [])) g.fill(1, c.a, c.b); return g; };
const BELGE = {
  tutanak: ([a, b, c]) => `KARGO TESLİM TUTANAĞI\nTeslim alan: ${duz(a)}\nTeslim eden: ${buyuk(b)}\nŞahit: ${duz(c)}\n\nKutu ezik geldi, bant sağlamdı.`,
  isg: ([a, b, c]) => `KAZA BİLDİRİM FORMU\nKazazede: ${duz(a)}\nBölüm: Rampa\nBildiren: ${duz(b)}\nİSG Uzmanı: ${duz(c)}\nTermin: 12.05.2026`,
  form: ([a, b, c]) => `Ad Soyad: ${duz(a)}\nSicil/Ad: 1204 / ${duz(b)}\nHazırlayan: ${duz(b)}\nOnaylayan: ${duz(c)}\nİmza: ${duz(c)}`.replace(/Sicil\/Ad: 1204 \/ /, 'Sicil/Ad: '),
  sohbet: ([a, b, c]) => `[12.05.2026 08:14] ${duz(a)}: Kapı 3 dolu\n[12.05.2026 08:15] ${duz(b)}: Geliyorum\n12.05.2026 09:01 - ${duz(c)}: Sayım bitti\n12.05.2026, 09:02 - ${duz(a)}: Tamam`,
  yoklama: ([a, b, c]) => `YOKLAMA\n1. ${ters(a)} - geldi\n2. ${ters(b)} - gelmedi\n3. ${ters(c)} - geldi`,
  puantaj: ([a, b, c]) => `Personel\tPzt\tSal\tToplam\n${duz(a)}\t8\t9\t17\n${duz(b)}\t7\t8\t15\n${duz(c)}\t9\t9\t18`,
  devir: ([a, b, c]) => `Devreden: ${duz(a)}  Devralan: ${duz(b)}\n- Hat 2 sesli çalışıyor.\nVardiya Amiri: ${duz(c)}`,
  liste: ([a, b, c]) => `Katılanlar: ${duz(a)}, ${duz(b)} ve ${duz(c)}\nKonu: Raf düzeni`
};
test('etiketli alan, sohbet dökümü, yoklama ve puantaj: listede olmayan ad da gizlenir, belgenin sözleri açık kalır (480 belge)', () => {
  for (const tur in BELGE) { let acik = 0; const orn = [];
    for (let n = 0; n < 60; n++) { const P = benzersiz(3); if (['yoklama'].includes(tur) && !P.some(p => BILINEN.includes(p[0].split(' ')[0]))) continue; const t = BELGE[tur](P), x = maskele(t), kalan = x.parts.filter(p => typeof p === 'string').join('');
      assert.equal(x.geri, t); for (const p of P) for (const w of duz(p).split(' ')) for (const v of [w, w.toLocaleUpperCase('tr')]) if (new RegExp(`(?<!\\p{L})${v}(?!\\p{L})`, 'u').test(kalan)) { acik++; orn.push(x.masked); }
      const g = tabanda(t), acikT = [...t.matchAll(/\p{L}+/gu)].filter(m => !g[m.index]), soz = t.replace(/\p{L}+/gu, (w, i) => (acikT.some(m => m.index === i) ? w : ' ')).replace(new RegExp(P.flatMap(p => duz(p).split(' ')).flatMap(w => [w, w.toLocaleUpperCase('tr')]).map(w => `(?<!\\p{L})${w}(?!\\p{L})`).join('|'), 'gu'), '').match(/\p{L}+/gu); assert.deepEqual(kalan.match(/\p{L}+/gu), soz, 'belge sözü gizlendi: ' + x.masked); }
    assert.equal(acik, 0, tur + ': ' + orn.slice(0, 3).join('\n---\n')); }
});
test('ad sütunundaki kısa soyadı açık kalmaz: "Er, Ömer Efe"', () => {
  for (const d of [';', '\t', '|']) { const t = `Ad Soyad${d}Saat\nSu, Özge${d}5\nEr, Ömer Efe${d}8\nTosyalı, Zerda${d}9`, x = maskele(t); assert.ok(!/Su|Er,|Ömer|Tosyalı|Zerda/.test(x.masked), x.masked); assert.equal(x.geri, t); }
});
test('etiketin değeri kişi değilse gizlenmez (30 satır)', () => {
  let n = 0;
  for (const t of ['Gönderici: Yıldız Lojistik', 'Alıcı: Bursa Depo', 'Alıcı: Ankara', 'Teslim alan: Kalite Kontrol Birimi', 'Sorumlu: Bakım Ekibi', 'Sorumlu: Satın Alma', 'Hazırlayan: Muhasebe', 'Onaylayan: Depo Müdürlüğü', 'Kime: Tüm Personel', 'Müşteri: Kervan Market', 'Müşteri: Kervan Tekstil', 'Kurye: Hızlı Kargo', 'Bilgi: Rampa', 'Konu: Raf Etiketi', 'Durum: Teslim Edildi', 'Termin: Mayıs', 'Bölge: Marmara', 'Ürün: Ahşap Raf', '[12.05.2026 08:14] Depo Grubu: ileti', '1. Raf Etiketi - tamam\n2. Bant Stoğu - eksik\n3. Palet Sayımı - tamam', '- Kapı Bakımı\n- Rampa Temizliği', 'Ürün\tAdet\nAhşap Raf\t4\nMetal Dolap\t5\nCam Sehpa\t6\nPlastik Kasa\t2', 'Sipariş No: 1204', 'Sender: Acme Logistics Inc', 'Recipient: Leeds Office', 'Prepared by: Finance Department', 'Owner: Quality Team', 'Tutanak No: 12', 'Yetkili: Servis Birimi', 'İmza: ............'])
    { const g = tabanda(t), x = maskele(t); if (!g.includes(1)) { assert.equal(x.masked, t); n++; } else { let at = 0; for (const p of x.parts) { const v = typeof p === 'string' ? p : p.v; if (typeof p !== 'string') assert.ok(g.subarray(at, at + v.length).every(Boolean), x.masked); at += v.length; } } }
  assert.ok(n >= 24, String(n));
});
// Karar (27 Aralık 2026): ilk ad ya da soyadı + hitap ("Sezgin Bey", "Sayın Arslan"), onu taşıyan tek gizli kişinindir. Metin adaşın soyadını hiçbir yerde göstermiyorsa ayırt edecek bilgi yoktur; o anma sayılmaz.
test('iki ayrı kişi hiçbir zaman aynı numarayı almaz: aynı adlı, aynı soyadlı, akraba (3.000 liste × 2 yol)', () => {
  const Y = [duz, ters, buyuk, p => duz(p).toLocaleUpperCase('tr'), p => `${p[0]} Hanım`, p => `Sayın ${p[1]}`, p => `${p[0]} Bey (${p[1]})`, p => `Diğer ${p[0]}`], N = +process.env.SIRDAS_FUZZ || 3000;
  for (let n = 0; n < N; n++) {
    const [a, b, c] = benzersiz(3), P = [a, [a[0], b[1]], [b[0], a[1]], c, [c[0], a[1]]].filter((p, i, l) => !p[0].split(' ').includes(p[1]) && l.findIndex(q => duz(q) === duz(p)) === i), gizli = P.filter(() => R() < 0.5), ayrac = sec(['\n', '; ', ', ', '\t', ' geldi. ', ' ve ', '\n- ', ',']);
    const satir = Array.from({ length: 3 + Math.floor(R() * 5) }, () => { const i = Math.floor(R() * P.length); return [i, sec(Y)(P[i])]; }), t = satir.map(x => x[1]).join(ayrac);
    for (const auto of [true, false]) {
      const x = maskele(t, { auto, manual: gizli.map(p => ({ term: duz(p), label: 'AD' })) }), E = new Map(Object.values(x.K.entries).map(e => [e.token, e])); let at = 0; const yer = []; let q = 0; for (const [i, y] of satir) { yer.push([q, q + y.length, i, y]); q += y.length + ayrac.length; }
      // Numara → o numarayla etiketlenen kişiler. Etiketin açıldığı ad bu belgedeki bir kişinin tam adıysa numara yalnız onun geçtiği yerde durabilir.
      const bildirilen = new Set(x.maybe.filter(m => m.ayni).map(m => m.index)); // tanınmayan sözden sonra gelen ad kişiye bağlanır ama bildirilir
      const no = new Map(); for (const p of x.parts) { const v = typeof p === 'string' ? p : p.v; if (typeof p !== 'string' && !bildirilen.has(at)) { const b = bas(p.t), e = E.get(b) || E.get(p.t), adi = dizi(e.value), k = no.get(b) || no.set(b, { e, adi, kim: new Set() }).get(b); if (P.some(r => dizi(duz(r)) === adi)) for (const [u, w, i, y] of yer) if (u < at + v.length && w > at && !((y === `${P[i][0]} Hanım` || y === `Sayın ${P[i][1]}`) && !satir.some(([j, z]) => j === i && z !== y && !/^(?:Diğer|Sayın) | Hanım$/.test(z)))) k.kim.add(i); } at += v.length; }
      for (const [b, k] of no) { const kisi = P.findIndex(r => dizi(duz(r)) === k.adi); assert.ok(k.kim.size < 2 && (!k.kim.size || k.kim.has(kisi) || !k.e.key.startsWith('V|')), `${b} ${k.e.value}: ${JSON.stringify(t)} → ${x.masked} gizli: ${gizli.map(duz)}`); }
    }
  }
});
test('ad + unvan ya da hitap aynı kişidir; adaş belliyse ayrı numara alır ve bildirilir (90 cümle)', () => {
  const K = [['Bahar Nur', 'Ekşioğlu'], ['Mehmet Can', 'Tosunoğlu'], ['Elif Ece', 'Berkmen'], ['Ali Kaan', 'Sezgin'], ['Tuğçe Su', 'Varol'], ['Hasan Efe', 'Uslu']], dene = (p, t) => maskele(t, { manual: [{ term: duz(p), label: 'AD' }] }), no = (x, ad) => bas(x.parts.filter(q => q.t && q.v === ad).pop().t);
  for (const p of K) {
    for (const t of [`${duz(p)} yazdı. ${p[0]} Bey onayladı.`, `Merhaba ${p[0]} Hanım,\n\n${duz(p)} formu eksik.`, `${duz(p)} geldi. Sn. ${p[0]} imzaladı.`, `${duz(p)} geldi. Dr. ${p[0]} baktı.`, `${duz(p)} geldi. ${p[0]} Usta baktı.`, `${duz(p)} geldi. ${p[0]} Abi'ye sorun.`, `${duz(p)} geldi. ${p[0]} Hoca'nın notu var.`, `Mr ${p[0]} wrote. ${duz(p)} left.`, `${duz(p)} geldi. ${p[0]} Bey (${p[1]}) imzaladı.`]) { const x = dene(p, t); assert.equal(no(x, p[0]), 'AD_1', x.masked); assert.equal(new Set(x.parts.filter(q => q.t && !/^(?:Usta|Abi|Hoca)$/.test(q.v) && q.v !== p[1]).map(q => bas(q.t))).size, 1, x.masked); assert.deepEqual(x.maybe, []); assert.equal(x.geri, t); }
    for (const t of [`${duz(p)} yazdı. Muhasebeden ${p[0]} Hanım onayladı.`, `${duz(p)} yazdı. ${p[0]} Bey (Duman) onayladı.`, `${duz(p)} yazdı. Diğer ${p[0]} Bey izinli.`, `${duz(p)} yazdı. ${p[0]} Duman yok. ${p[0]} Bey aradı.`, `Kaydı alan: ${duz(p)}\nMüşteri: ${p[0]} Bey, Duman Ticaret sahibi.`, `${duz(p)} yazdı. ${p[0].split(' ')[0]} Hanım aradı.`]) { const x = dene(p, t), E = Object.values(x.K.entries).find(e => e.key.startsWith('V|')).token; for (const q of x.parts) if (q.t && bas(q.t) === E) assert.equal(q.v, duz(p), x.masked); assert.ok(x.maybe.length, 'bildirilmedi: ' + x.masked); assert.equal(x.geri, t); }
  }
});
test('kullanıcı hiç ad vermediyse yalnız otomatik bulunanların gizlendiği bilinir', () => {
  assert.equal(S.onlyAuto(S.newKey(), []), true); assert.equal(S.onlyAuto(S.newKey(), [{ term: ' ' }]), true); assert.equal(S.onlyAuto(S.newKey(), [{ term: 'Ayşe Uslu' }]), false);
  const k = S.newKey(); S.commit(k, S.maskText('Ayşe Uslu', k, { auto: true })); assert.equal(S.onlyAuto(k, []), true); S.commit(k, S.maskText('Raf', k, { manual: [{ term: 'Raf' }] })); assert.equal(S.onlyAuto(k, []), false);
});
