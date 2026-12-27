// 27 Aralık 2026, güçlendirme turu: iki sürümün de yanlış yaptığı girdilerin kök nedenleri. Beklenen değerler elle yazılmıştır, kodun çıktısından alınmaz.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const metin = (G, t, auto = true, lang = 'tr') => { const k = S.newKey(), m = S.maskText(t, k, { lang, auto, manual: G.map(term => ({ term, label: 'AD' })) }); return { out: m.masked, near: m.near.map(x => x.text), sor: m.suggestions.map(x => x.value), not: S.textNear(m.near, t, []), geri: S.restoredToText(S.restoreText(m.masked, S.keyWith(k, m), { lang }).parts) }; };
const acik = o => o.replace(/\[[A-Z_]+_\d+(?:_(?:SON|ILK|FIRST|LAST)(?:_\d+)?)?\]/g, '#'), kisiler = o => new Set((o.match(/\[[A-Z]+_\d+/g) || []));

const KESME = [['Nora', "O'Connor"], ['Paolo', "D'Angelo"], ['Awa', "M'Baye"], ['Claire', "L'Estrange"], ['Finn', "O'Sullivan"], ['Gina', "D'Amico"]];
test('kesmeli soyadı önde yazılınca tek harfi bile açık kalmaz: cümle içi, virgüllü ve sekmeli satır, kıvrık kesme (72 girdi)', () => {
  let n = 0; for (const [ad, soy] of KESME) for (const s of [soy, soy.replaceAll("'", '’')]) for (const auto of [true, false]) for (const [t, b] of [
    [`Formu gördü, ${s}, ${ad} imzaladı.`, 'Formu gördü, #, # imzaladı.'], [`Soyadı,Adı,Birim\n${s},${ad},İade`, 'Soyadı,Adı,Birim\n#,#,İade'], [`Soyadı\tAdı\tBirim\n${s}\t${ad}\tİade`, 'Soyadı\tAdı\tBirim\n#\t#\tİade']]) {
    const x = metin([`${ad} ${soy}`], t, auto); assert.equal(acik(x.out), b, t); assert.equal(kisiler(x.out).size, 1); assert.equal(x.geri, t); assert.deepEqual(x.near, []); n++;
  }
  assert.equal(n, 72);
});
test('kesmeli soyadı başkasının olabiliyorsa gizlenmez, "O\'Connor" bütün olarak bildirilir (36 girdi)', () => {
  for (const [ad, soy] of KESME) for (const auto of [true, false]) for (const t of [`${soy} izinli.`, `Aylin ${soy} ile görüştü.`, `Aylin Batur, ${soy}, ${ad}`]) {
    const x = metin([`${ad} ${soy}`], t, auto); if (auto && t.includes('görüştü')) { assert.equal(x.out, '[AD_1] ile görüştü.'); continue; } // "Aylin O'Connor" ayrı kişi olarak bütünüyle bulunur
    assert.ok(x.out.includes(soy), x.out); assert.ok(x.near.includes(soy), `${t}: ${x.near}`);
  }
});

const UC = [['Bahar Nur', 'Ekşioğlu'], ['Mehmet Can', 'Tosunoğlu'], ['Ilgaz Naz', 'Berker'], ['Elif Ece', 'Çınaroğlu'], ['Ali Kaan', 'Sezgin'], ['Tuğçe Su', 'Varol']];
test('gizli kişinin tek başına geçen ilk adları gizlenir ama kendi numarasını alır: başka biri de olabilir (54 girdi)', () => {
  for (const [ad, soy] of UC) for (const t of [`Merhaba ${ad} Bey, ${ad} ${soy} formu imzaladı.`, `İade formu ${ad} ${soy} adına.\nDün ${ad} ile konuştuk.`, `Kayıt;Not\n${ad} ${soy};bekliyor\n12;${ad} Hanım aradı`,
    `${ad} ${soy} formu doldurdu. Komşu depodan ${ad} Hanım da (Duman) imzaladı.`, `${ad} ${soy} geldi. Diğer ${ad} izinliydi.`, `Kaydı alan: ${ad} ${soy}\nMüşteri: ${ad} Bey, Polat Ticaret sahibi.`, `${ad} ${soy} geldi. ${soy} Bey yarın yok.`, `Sayın ${soy}, ${ad} Hanım sizi arayacak. ${ad} ${soy} toplantıda.`, `Ekip: Pınar ${soy}, ${ad} Keskinel, ${ad} ${soy}.`]) {
    const k = S.newKey(), m = S.maskText(t, k, { lang: 'tr', auto: true, manual: [{ term: `${ad} ${soy}`, label: 'AD' }] }), K = S.keyWith(k, m), tam = [...Object.values(K.entries)].find(e => e.key.startsWith('V|')).token; let at = 0, n = 0;
    for (const p of m.parts) { const v = typeof p === 'string' ? p : p.v; if (typeof p !== 'string' && p.t.startsWith(tam) && !/^\d/.test(p.t.slice(tam.length))) { n++; assert.equal(v, `${ad} ${soy}`, `${t} → ${m.masked}`); } at += v.length; }
    assert.equal(at, t.length); assert.equal(n, 1, m.masked); assert.equal(S.restoredToText(S.restoreText(m.masked, K, { lang: 'tr' }).parts), t);
  }
});
test('ilk adı paylaşan, yanında başka soyadı olan ya da yan hücrede duran ad başka kişiye bağlanmaz (36 girdi)', () => {
  for (const [ad, soy] of UC) for (const [G, t] of [
    [[`${ad} ${soy}`, `${ad} Demir`], `Merhaba ${ad} Bey, ${ad} ${soy} ve ${ad} Demir geldi.`], [[`${ad} ${soy}`], `${ad} Yılmaz aradı, ${ad} ${soy} yok.`], [[`${ad} ${soy}`], `Merhaba ${ad} Bey, ${ad} Yılmaz aradı. ${ad} ${soy} yok.`],
    [[`${ad} ${soy}`], `Soyadı,Adı\nKoç,${ad}\n${soy},Ali\n\n${ad} ${soy} yok.`], [[`${ad} ${soy}`], `Sayın Koç, ${ad} Hanım arayacak. ${ad} ${soy} yok.`], [[`${ad} ${soy}`], `Yılmaz, ${ad} geldi; ${ad} ${soy} yok.`]]) {
    // Ad Soyad'ın tam geçtiği yerin numarası, başka kişinin satırında ya da hitabında geçmez.
    const x = metin(G, t), son = Math.max(x.out.lastIndexOf('] yok'), x.out.lastIndexOf('] ve [')), no = x.out.slice(x.out.lastIndexOf('[', son) + 1, son), oncesi = x.out.slice(0, x.out.lastIndexOf('[', son)).split('\n').filter(l => !/Ali$|,\[AD_\d+(?:_ILK)?\]$/.test(l) || t.includes(`Koç,${ad}`) && l.startsWith('Koç')).join('\n');
    assert.ok(G.length > 1 || !oncesi.includes(no + ']') && !oncesi.includes(no + '_ILK'), `${t} → ${x.out}`); if (G.length > 1) assert.ok(!/Merhaba \[AD_\d+_ILK\]/.test(x.out), x.out); assert.equal(x.geri, t);
  }
});

test('tireli soyadının parçası gizli kişiye bağlanmaz', () => {
  for (const soy of ['Tosun', 'Berker', 'Sezgin']) { const t = `Ayşe ${soy} geldi. ${soy}-Kaya ailesi aradı.`, x = metin([`Ayşe ${soy}`], t); assert.ok(!x.out.split('.')[1].includes(x.out.match(/^\[(AD_\d+)\]/)[1] + '_'), x.out); assert.equal(x.geri, t); }
});

const SOR = t => metin([], t).sor;
test('sütun başlığı ve unvan "bu ad olabilir" diye sorulmaz (36 girdi)', () => {
  for (const t of ['Satın Alma Uzmanı', 'Kalite Kontrol Şefi', 'Bölge Satış Müdürü', 'Vardiya Amiri Yardımcısı', 'İnsan Kaynakları Temsilcisi', 'Üretim Planlama Sorumlusu', 'Depo Vardiya Amiri', 'Bakım Onarım Teknisyeni', 'Forklift Operatörü', 'Lojistik Operasyon Müdürü', 'Teslim Alan', 'Kontrol Eden', 'Warehouse Shift Supervisor', 'Quality Control Manager', 'Regional Sales Director', 'Senior Logistics Coordinator', 'Human Resources Specialist', 'Inventory Planning Analyst Assistant'])
    assert.deepEqual(SOR(`İyi çalışmalar.\n${t}\n`), [], t);
  for (const d of ['\t', ';', ',']) for (const h of [['Ürün Kodu', 'Raf Yeri', 'Stok Miktarı'], ['Sipariş No', 'Teslim Tarihi', 'Toplam Tutar'], ['Başlangıç Saati', 'Bitiş Saati', 'Mola Süresi'], ['İade Nedeni', 'Kayıt Tarihi', 'Onay Durumu'], ['Order Number', 'Delivery Date', 'Total Weight'], ['Görev Adı', 'Bitiş Tarihi', 'Öncelik Sırası']])
    assert.deepEqual(SOR(h.join(d) + '\n' + ['a1', 'b', '3'].join(d) + '\n' + ['a2', 'c', '4'].join(d)), [], h.join(d));
});
test('listede olmayan gerçek ad yine sorulur: başlığın altında, unvanın yanında, kişi adı taşıyan başlıkta (32 girdi)', () => {
  for (const ad of ['Zorbey Karatepe', 'Ilgaz Tuncel', 'Marlon Vance', 'Tiana Osei']) for (const t of [`Dün ${ad} aradı.`, `Ürün Kodu\tSorumlu Kişi\na1\t${ad}\na2\tx`, `${ad}\nSatın Alma Uzmanı`, `Bölge\t${ad}\nEge\t4\nMarmara\t5`, `Kayıt;Not\n1;${ad} bekliyor`, `Sipariş ${ad} adına.`, `${ad}, Depo Müdürü`, `Imzalayan: ${ad}`])
    assert.ok(metin([], t).sor.some(x => ad.split(' ').every(w => x.includes(w))) || !metin([], t).out.includes(ad), t);
});
test('soyadı gizlenen satırda önündeki bilinmeyen ad sessiz kalmaz', () => {
  for (const ad of ['Ilgaz', 'Zorbey', 'Tunay', 'Berfu']) { const t = `Ayşe Tosun ile ${ad} Tosun kardeş.`, x = metin(['Ayşe Tosun'], t); assert.ok(!x.out.includes(ad) || x.sor.includes(ad), x.out + x.sor); }
});

test('kişiyi tanıtan sözün arkasındaki "ER, İBRAHİM" gizlenir; "Bölge", "Marka" arkasında bildirilir', () => {
  for (const [ad, soy] of [['İbrahim', 'Er'], ['Nazan', 'Öz'], ['Sefa', 'Ak']]) for (const auto of [true, false]) {
    for (const on of ['TESLİM ALAN', 'Dün', 'Sorumlu', 'Kontrol Eden', 'Vardiya Amiri']) { const t = `${on} ${soy.toLocaleUpperCase('tr')}, ${ad} yazıldı.`, x = metin([`${ad} ${soy}`], t, auto); assert.equal(acik(x.out), `${on} #, # yazıldı.`); assert.equal(x.geri, t); }
    for (const on of ['Bölge', 'Marka', 'Fatma']) { const x = metin([`${ad} ${soy}`], `${on} ${soy}, ${ad} yazıldı.`, auto); assert.ok(x.out.includes(`${on} ${soy},`) && x.near.some(q => q.includes(soy)) || !x.out.includes(soy), x.out); }
  }
});

test('iki ilk adlı, iki soyadlı kişi bütünüyle gizlenir; üç sözcüklü okuyuşun soyadı da aranmaya devam eder', () => {
  for (const [ad, s1, s2] of [['Burak Deniz', 'Aktaş', 'Doğan'], ['Mehmet Ali', 'Tosun', 'Demir'], ['Ayşe Su', 'Berker', 'Kaya']]) { const t = `${ad} ${s1} ${s2} geldi. ${s1} Bey ve ${s2} Bey aradı.`, x = metin([], t); assert.ok(!x.out.includes(s1) && !x.out.includes(s2), x.out); assert.equal(x.geri, t); }
  assert.match(metin([], 'Mehmet Ali Berker Depo sorumlusu').out, / Depo sorumlusu$/); // dördüncü sözcük ad değilse açık kalır
});

test('aynı açık parça bir kez sayılır; "ER Seda" tek kişiye bağlı iki etikettir ve aynen döner', () => {
  for (const [ad, soy] of [['Seda', 'Er'], ['Merve', 'Ak'], ['Kemal', 'Öz'], ['Hale', 'Su']]) for (const auto of [true, false]) {
    const B = soy.toLocaleUpperCase('tr'); let t = `${B} ${ad} geldi.`, x = metin([`${ad} ${soy}`], t, auto); assert.match(x.out, /^\[AD_1_SON_2\] \[AD_1_ILK\] geldi\.$/); assert.equal(x.geri, t);
    t = `Fatma ${B} geldi. ${ad} ${soy} yok.`; x = metin([`${ad} ${soy}`], t, auto); if (x.out.includes(B)) assert.equal(x.not.list.filter(q => q.value === B).reduce((a, q) => a + (q.n || 1), 0), 1, x.out + JSON.stringify(x.not));
    t = `${ad}, ${B} ${ad}, ${soy}`; x = metin([`${ad} ${soy}`], t, auto); for (const q of x.not.list) assert.ok(q.kind === 'piece' || q.n <= 2); assert.equal(x.geri, t);
  }
  for (const [G, t, w] of [['Seda Er', 'ER ve Seda, Seda Er', 'ER'], ['Seda Er', 'Depo Er; Seda Hanım; Seda Er', 'Er'], ['Ali Can Su', 'SU ve Ali Can, Ali Can Su', 'SU']]) assert.deepEqual(metin([G], t).not.list.map(q => [q.value, q.kind]), [[w, 'piece']], t);
  const x = metin(['Elif Su Koç'], 'KOÇ Elif Su geldi.'); assert.equal(x.not.list.filter(q => q.value === 'KOÇ').length, 1);
});

test('hızlı yollar aynı sonucu verir: düz tam sayı hücresi, Türkçe harfsiz metin', () => {
  const rows = [['Ad', 'Adet', 'Not'], ...['7', '12', '305', '1200', '45000', '999999', '012', '1234567', '12.500', '3,5'].map((n, i) => ['Kişi ' + 'ABCDEFGHIJ'[i], n, 'IRMAK Isı ilk ' + n])], k = S.newKey(), r = S.maskBook({ sheets: [S.makeSheet('S', rows)] }, k, { sheets: [{ hdr: true, include: true, cols: { 0: { action: 'tag' } }, cells: [], holes: [] }], propagate: true, lang: 'tr' }); S.commit(k, r);
  for (const n of ['7', '12', '305', '1200', '45000', '999999', '1234567', '12500', '3.5']) assert.ok(k.rec.open[n], n + ' açık sayı olarak yazılmadı');
  assert.ok(!k.rec.open['0']);
  for (const n of ['7', '305', '999999']) assert.deepEqual(S.maskText(n, S.newKey(), { lang: 'tr' }).keyUpdates.rec.open, { [n]: 1 });
  for (const [t, v] of [['ISPARTA', 'ısparta'], ['WILL', 'wıll'], ['İzmir', 'izmir'], ['Depo 3', 'depo 3']]) assert.equal(S.clean(t), v);
  for (const [t, v] of [['ISPARTA ve Isparta', 'Isparta'], ['WILLIAM ve William', 'William'], ['İZMİRLİ, izmirli', 'İzmirli']]) assert.equal(acik(metin([v], t, false).out).replace(/[^#]/g, '').length, 2, t);
});
