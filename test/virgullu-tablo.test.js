// 27 Aralık 2026 (sirdas-5-01, 5-05): metin olarak yapıştırılmış virgüllü tabloda "Koç,Elif Su,Depo" → "[AD_1],Depo" oluyor, sütun kayıyordu.
// Beklenen: maskeli ve geri açılmış metinde satır başına virgül girdidekiyle aynı, geri açılan metin girdinin kendisi. Karşılaştırma girdiyle yapılır, kodun çıktısından alınmaz.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const CFG = { sheets: [{ hdr: true, include: true, cols: { 0: { action: 'tag' } }, cells: [], holes: [] }], propagate: true, lang: 'tr' };
const elle = G => G.map(term => ({ term, label: 'AD' }));
function metin(G, t, ek = {}, key = S.newKey()) {
  const m = S.maskText(t, key, { lang: 'tr', auto: false, manual: elle(G), ...ek }), k = S.keyWith(key, m);
  return { out: m.masked, k, near: m.near.map(x => [x.word || x.text, x.kind]), geri: S.restoredToText(S.restoreText(m.masked, k, { lang: 'tr' }).parts) };
}
function hucre(G, t) {
  const k = S.newKey(), r = S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Not'], ...G.map((g, i) => [g, i ? 'z' : t])])] }, k, CFG); S.commit(k, r);
  const out = S.toAOA(r.sheets[0])[1][1]; return { out, k, geri: String(S.restoreValue(out, k, { sheet: 'S', idx: 1, at: 'B2' }, 'Not').value) };
}
const ayrac = (t, c) => t.split('\n').map(l => l.split(c).length).join();

test('sirdas-5-01: ayrı Soyad ve Ad sütunu olan virgüllü metinde sütun kaymaz, yazılış aynen döner', () => {
  assert.equal(metin(['Elif Su Koç'], 'Soyad,Ad,Birim\nKoç,Elif Su,Depo\nKara,Ali,Ofis').out, 'Soyad,Ad,Birim\n[AD_1_SON],[AD_1_ILK],Depo\nKara,Ali,Ofis');
  assert.equal(metin(['Elif Demir'], 'Elif Demir geldi. Demir, Elif gitti.').out, '[AD_1] geldi. [AD_1_SON], [AD_1_ILK] gitti.');
  for (const ad of ['Elif Su Koç', 'Elif Demir', 'Ferhat Er', "Sean O'Brien", 'Ayşe Nur Kaya Demir', 'Kerem Koç-Demir']) {
    const w = ad.split(' '), n = ad === 'Ayşe Nur Kaya Demir' ? 2 : 1, soy = w.slice(-n).join(' '), ilk = w.slice(0, -n).join(' '), B = x => x.toLocaleUpperCase('tr');
    for (const c of [',', ', ', '\t']) for (const [s, i] of [[soy, ilk], [B(soy), ilk], [B(soy), B(ilk)], [soy.replaceAll("'", '’'), ilk]]) {
      const t = `Soyad${c}Ad${c}Birim\n${s}${c}${i}${c}Depo\n${soy}${c}${ilk}${c}Ofis\nKara${c}Ali${c}Ofis`;
      for (const [x, oto] of [[metin([ad], t)], [metin([ad], t, { auto: true }), 1], [hucre([ad], t)]]) {
        assert.equal(ayrac(x.out, c[0]), ayrac(t, c[0]), `maskeli metinde sütun kaydı: ${JSON.stringify(x.out)}`);
        // Tabloda otomatik bulunan tek ad ("KOÇ", "Koç") öteden beri ilk yazılışıyla döner: yalnız orada büyük küçük harf farkı sayılmaz.
        const f = v => (oto ? v.toLocaleLowerCase('tr') : v); assert.equal(f(x.geri), f(t), `yazılış dönmedi: ${JSON.stringify(x.out)}`);
      }
    }
  }
  // Satır sonunu aşan eşleşme tablo satırlarını birleştirmez; düz yazıda alt satıra geçen ad tek etikettir.
  const t = 'Birim,Ad\nDepo,Elif\nDemir,Ofis'; assert.equal(ayrac(metin(['Elif Demir'], t).out, ','), ayrac(t, ',')); assert.equal(metin(['Elif Demir'], t).geri, t);
  assert.equal(metin(['Elif Demir'], 'Bugün Elif\nDemir geldi').out, 'Bugün [AD_1] geldi');
});

test('parçalar doğru kişiye bağlanır, başka kişinin soyadını gizletmez', () => {
  // Aynı soyadlı ve aynı sözcükleri taşıyan kişiler: her etiket anahtarda kendi yazısına ve kendi kişisine döner.
  const G = ['Ali Koç', 'Elif Su Koç', 'Su Elif Koç', 'Koç Ali'], t = 'Koç,Elif Su,1\nKoç,Su Elif,2\nKoç, Ali;\nKOÇ,Elif Su,3', x = metin(G.slice(0, 3), t);
  assert.equal(x.geri, t);
  const E = Object.values(x.k.entries), kisi = tok => { const e = E.find(q => q.token === tok); return E.find(q => q.key === e.parent).value; }, L = x.out.split('\n').map(l => [...l.matchAll(/\[([A-Z_]+_\d+(?:_[A-Z]+(?:_\d+)?)?)\]/g)].map(m => kisi(m[1])));
  assert.deepEqual(L, [['Elif Su Koç', 'Elif Su Koç'], ['Su Elif Koç', 'Su Elif Koç'], ['Ali Koç', 'Ali Koç'], ['Elif Su Koç', 'Elif Su Koç']]);
  assert.equal(new Set(E.map(e => e.token)).size, E.length, 'aynı etiket iki değere verilmez');
  // Aynı ad iki ayrı yerden bölünmüş: "Kaya" ile "Nur Kaya" aynı _SON etiketini paylaşamaz.
  const b = metin(['Ayşe Nur Kaya'], 'Kaya, Ayşe Nur;\nNur Kaya, Ayşe;'); assert.equal(b.geri, 'Kaya, Ayşe Nur;\nNur Kaya, Ayşe;'); assert.equal(new Set(b.out.match(/\[[A-Z]+_\d+(?:_[A-Z]+(?:_\d+)?)?\]/g)).size, 4, b.out);
  // Aynı anahtarla sonraki metin: "Koç" parçası gizli değer sayılmaz, aynı kişi aynı etiketleri alır.
  const k = metin(['Elif Su Koç'], 'Koç, Elif Su').k, y = metin([], 'Mehmet Koç aradı\nKoç, Elif Su geldi', {}, k);
  assert.equal(y.out, 'Mehmet Koç aradı\n[AD_1_SON], [AD_1_ILK] geldi');
  // İngilizce sayfada da aynı biçim.
  assert.equal(S.maskText('Koç,Elif Su,Depo', S.newKey(), { lang: 'en', auto: false, manual: elle(['Elif Su Koç']) }).masked, '[NAME_1_LAST],[NAME_1_FIRST],Depo');
});

test('sirdas-5-05: telefonlu metin, JSON uyarısı, açık bırakılan sütun, küçük harfli sözcük', () => {
  // Metinde telefon ya da kimlik numarası varken de ters yazılış aranır.
  assert.equal(metin(['Elif Su Koç'], 'Koç, Elif Su 0532 123 45 67', { auto: true }).out, '[AD_1_SON], [AD_1_ILK] [TEL_1]');
  // JSON ve XML alanında beş birimli adın açıkta kalan her sözcüğü bildirilir.
  const ad = 'Mehmet Ali Can Kaya Demir', not = 'Kaya Demir Mehmet Ali Can geldi';
  for (const [tur, src, kural] of [['json', JSON.stringify([{ ad, not }]), '[].ad'], ['xml', `<l><k><ad>${ad}</ad><not>${not}</not></k></l>`, 'l/k/ad']])
    assert.deepEqual(S.maskStruct(src, tur, S.newKey(), { rules: { [kural]: { action: 'tag' } }, propagate: true, lang: 'tr' }).near.list.map(x => x.value).sort(), ['Ali', 'Can', 'Demir', 'Kaya', 'Mehmet'], tur);
  // Kullanıcının bilerek açık bıraktığı sütuna dokunulmaz.
  const r = S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Not'], ['Elif Su Koç', 'Koç, Elif Su izinli']])] }, S.newKey(), { ...CFG, sheets: [{ ...CFG.sheets[0], open: [1] }] });
  assert.deepEqual(S.toAOA(r.sheets[0])[1], ['[AD_1]', 'Koç, Elif Su izinli']);
  // "su" küçük harfliyse ad değildir: gizlenmez, sessiz de kalınmaz.
  const x = metin(['Elif Su Koç'], 'Koç, Elif su içti'); assert.equal(x.out, 'Koç, Elif su içti'); assert.ok(x.near.length);
});

/** Çıktıdaki kişi numaraları, satır satır: "[AD_1_SON_2], [AD_1_ILK]" → "AD_1". */
const numaralar = out => out.split('\n').map(l => [...new Set([...l.matchAll(/\[([A-Z]+_\d+)(?:_(?:SON|ILK)(?:_\d+)?)?\]/g)].map(m => m[1]))].join('+'));

test('sirdas-6-01: aynı kişinin bütün yazılışları aynı kişi numarasını taşır, yazılış aynen döner', () => {
  const t = 'DEMİR, ELİF; 5 koli\nElif Demir; 3 koli\nYILMAZ, KEREM; 4 koli\nDEMİR, Elif; 2 koli\nDemir, Elif; 1 koli', G = ['Elif Demir', 'Kerem Yılmaz'], x = metin(G, t);
  assert.equal(x.out, '[AD_1_SON_2], [AD_1_ILK_2]; 5 koli\n[AD_1]; 3 koli\n[AD_2_SON_2], [AD_2_ILK_2]; 4 koli\n[AD_1_SON_2], [AD_1_ILK]; 2 koli\n[AD_1_SON], [AD_1_ILK]; 1 koli'); assert.equal(x.geri, t);
  // 300 kişi, dört yazılış karışık: satırdaki numara sayısı üreticideki kişi sayısına eşittir, iki kişi aynı numarayı almaz.
  const AD = 'Elif Kerem Ali Suna Işıl İrem Can Ayşe Ömer Şule'.split(' '), SOY = "Demir Yılmaz Koç Er Kıl Kil O'Brien Kaya Şahin Öz Ilgaz İnce Taş Ak Yurt Çelik Ünlü Dağ Şen Toprak Uzun Aydın Güneş Işık Bulut Sarı Kurt Polat Avcı Tekin".split(' '), B = v => v.toLocaleUpperCase('tr');
  const K = SOY.flatMap(s => AD.map(a => [a, s])), yaz = [([a, s]) => `${B(s)}, ${a}`, ([a, s]) => `${B(s)}, ${B(a)}`, ([a, s]) => `${s}, ${a}`, ([a, s]) => `${a} ${s}`];
  const L = [0, 1, 2, 3].flatMap(j => K.map((k, i) => ({ i, t: yaz[(i + j) % 4](k) }))), y = metin(K.map(k => k.join(' ')), L.map(q => q.t + ';').join('\n')), no = numaralar(y.out), kim = new Map();
  assert.equal(y.geri, L.map(q => q.t + ';').join('\n'));
  L.forEach((q, n) => { if (!kim.has(q.i)) kim.set(q.i, no[n]); assert.equal(no[n], kim.get(q.i), `${q.t}: kişi iki numara aldı`); assert.match(no[n], /^AD_\d+$/); });
  assert.equal(new Set(kim.values()).size, 300, 'iki kişi aynı numarayı aldı');
});

test('aynı soyadlı kişilerin alt alta listesinde soyadı ve ad aynı satırdaki kişiye bağlanır', () => {
  // "Su⏎DEMİR" düz yazılmış ad gibi görünür; bir satırdaki bu kayma bütün listeye yayılıp soyadını önceki, adı sonraki kişiye bağlıyordu.
  const G = ['Elif Demir', 'Su Demir', 'Kerem Demir', 'Ali Güneş', 'Su Güneş', 'Can Güneş'], B = v => v.toLocaleUpperCase('tr');
  for (const yaz of [(a, s) => `${B(s)}, ${a}`, (a, s) => `${B(s)}, ${B(a)}`, (a, s) => `${s}, ${a}`]) for (const auto of [false, true]) {
    const t = G.map(g => yaz(...g.split(' '))).join('\n'), x = metin(G, t, { auto });
    assert.deepEqual(numaralar(x.out), ['AD_1', 'AD_2', 'AD_3', 'AD_4', 'AD_5', 'AD_6'], x.out); assert.equal(x.geri, t);
  }
  // Ters yazılışın kestiği satır aşan parça açılmaz, kendi kişisinin gizli kalır; tek başına duran "Su" başka biri de olabilir, kendi numarasını alır.
  const y = metin(['Elif Demir', 'Su Yurt', 'Can Yurt'], 'Not: Su\nYurt, Can'); assert.equal(y.out, 'Not: [AD_2]\n[AD_3_SON], [AD_3_ILK]');
});

test('yalnız ı/i farkı olan iki kişi hiçbir yazılışta aynı numarayı almaz', () => {
  const beklenen = ['KİL, Ali', 'KIL, Ali', 'Ali KIL', 'Ali KİL', 'Kil, Ali', 'Kıl, Ali'];
  for (const G of [['Ali Kıl', 'Ali Kil'], ['Ali KIL', 'Ali KİL']]) for (const S1 of [G, G.slice().reverse()]) {
    const x = metin(S1, beklenen.map(b => b + ';').join('\n')), n = numaralar(x.out); assert.equal(n[0], n[3]); assert.equal(n[0], n[4]); assert.equal(n[1], n[2]); assert.equal(n[1], n[5]); assert.notEqual(n[0], n[1]);
  }
  // "ALI KIL" ikisi de olabilir: birinin numarası verilmez.
  const y = numaralar(metin(['Ali Kıl', 'Ali Kil'], 'Ali Kıl;\nAli Kil;\nALI KIL;\nKIL, ALI;').out); assert.equal(new Set(y).size, 3); assert.equal(y[2], y[3]);
});

test('sirdas-6-02: yazılış eki kısaltılmış ya da bozulmuş etiket açılır, açılamayan bildirilir', () => {
  const { k } = metin(['Elif Demir'], 'DEMİR, ELİF geldi'), ac = t => { const r = S.restoreText(t, k, { lang: 'tr' }); return [S.restoredToText(r.parts), r.unknown]; };
  for (const [t, b] of [['[AD_1]', 'Elif Demir'], ['[AD_1_SON]', 'Demir'], ['[AD_1_ILK]', 'Elif'], ['[AD_1_SON_2]', 'DEMİR'], ['[AD_1_SON_7]', 'Demir'], ['[AD_1_SOYAD]', 'Demir'], ['[AD_1_SOYADI]', 'Demir'], ['[AD_1_AD]', 'Elif'], ['[AD_1_LAST]', 'Demir'],
    ['[ad_1_son_2]', 'DEMİR'], ['AD_1_SON_2', 'DEMİR'], ['[AD_1_ILK AD_1_SON]', 'Elif Demir'], ['[ AD_1_SON ]', 'Demir'], ["[AD_1_SON_2]'in", "DEMİR'in"]]) assert.deepEqual(ac(t), [b, []], t);
  for (const t of ['[AD_1_XYZ]', '[AD_1 ile görüşüldü]', '[AD_7_SOYAD]']) { const [m, u] = ac(t); assert.equal(m, t); if (t !== '[AD_7_SOYAD]') assert.equal(u.length, 1, t + ' sessiz kaldı'); }
  assert.deepEqual(ac('[bir not] ve [2026]'), ['[bir not] ve [2026]', []]);
});

test('sirdas-6-03: çakışan anahtarlar birleşince bir kişinin parçası ötekinin numarasıyla karışmaz', () => {
  const a = metin(['Ali Can Taş'], 'Taş, Ali Can').k, b = metin(['Elif Su Koç'], 'KOÇ, Elif Su').k, cakisan = S.keyClashes(a, b), k = S.mergeKeys(a, b);
  assert.ok(cakisan.includes('AD_1_SON_2')); assert.ok(!Object.values(k.entries).some(e => /KOÇ|Elif/.test(e.value)));
});

test('sirdas-6-04: önceden duran etiket, açık bırakılan parça, yarı gizli sütun', () => {
  // Girdide "[AD_1_SON]" zaten duruyorsa AD_1 numarası verilmez; duran söz olduğu gibi döner.
  for (const t of ['[AD_1_SON] kolonu; Demir, Elif;', '[AD_1_SON_2] kolonu; DEMİR, Elif;']) { const x = metin(['Elif Demir'], t); assert.ok(!/\[AD_1[\]_]/.test(x.out.slice(x.out.indexOf(';'))), x.out); assert.equal(x.geri, t); }
  // Kişinin numarası önceki metinde verilmişken aynı söz gelirse yazılış eki farklı olur, iki söz karışmaz.
  const k0 = metin(['Elif Demir'], 'Elif Demir').k, z = metin([], '[AD_1_SON] kolonu; Demir, Elif;', {}, k0); assert.equal(z.geri, '[AD_1_SON] kolonu; Demir, Elif;'); assert.match(z.out, /; \[AD_1_SON_2\], /);
  // Kullanıcının açık bıraktığı parça bir daha gizlenmez, kişinin öteki parçası gizli kalır.
  const k1 = metin(['Elif Demir'], 'Demir, Elif').k; k1.excluded = [Object.values(k1.entries).find(e => e.token === 'AD_1_SON').key];
  assert.equal(metin([], 'Demir, Elif geldi', {}, k1).out, 'Demir, [AD_1_ILK] geldi');
  // Seçilmemiş sütunun yarısı "Demir, Elif" diye gizlendi, yarısı açık: sütun yarı gizli diye bildirilir.
  const r = S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Sorumlu'], ['Elif Demir', 'Demir, Elif'], ['Kerem Yılmaz', 'Yılmaz, Kerem'], ['z', 'Kaya, Ali'], ['z', 'Taş, Can']])] }, S.newKey(), CFG);
  assert.deepEqual(r.near.half.map(h => [h.header, h.hidden, h.open]), [['Sorumlu', 2, 2]]);
});

test('sirdas-7-01: sütun adından gelen etiket yanıtta boşlukla yazılsa da açılır, açılamayan bildirilir', () => {
  const B = ['Müşteri Adı', 'Satış Temsilcisi', 'Hat', 'Hat 2 Adı', 'Hat1 Son', 'Fiyat-Adet', 'Ürün.Kod', 'Ad ve Soyad', 'First Name'], D = ['Elif Demir', 'Mavi Vana', 'Kır Boru'], deger = (i, j) => `${D[i]} ${'KLMNPRSTV'[j]}${'QWX'[i]}`;
  const k = S.newKey(), r = S.maskBook({ sheets: [S.makeSheet('S', [B, ...D.map((_, i) => B.map((_b, j) => deger(i, j)))])] }, k, { ...CFG, sheets: [{ hdr: true, include: true, cols: Object.fromEntries(B.map((_, j) => [j, { action: 'tag' }])), cells: [], holes: [] }] }); S.commit(k, r);
  const o = S.toAOA(r.sheets[0]), ac = t => { const x = S.restoreText(t, k, { lang: 'tr' }); return [S.restoredToText(x.parts), x.unknown]; };
  B.forEach((h, j) => D.forEach((_, i) => {
    const tok = o[i + 1][j].slice(1, -1), v = deger(i, j), ayrik = tok.replace(/_(?!\d+$)/g, ' '), komsu = o[i + 1][(j + 1) % B.length].slice(1, -1), kv = deger(i, (j + 1) % B.length);
    for (const x of [tok, ayrik, ayrik.toLowerCase(), h.replace(/[-.]/g, ' ') + '_' + (i + 1), ayrik.replace(/_(\d+)$/, ' $1'), ' ' + tok + ' ', tok.replace('_', ' ')]) {
      assert.deepEqual(ac(`[${x}] aradı`), [v + ' aradı', []], x); assert.equal(S.restoreValue(`[${x}]`, k, {}, h).value, v, 'hücre: ' + x);
    }
    assert.deepEqual(ac(`[${ayrik}, ${komsu}]`), [`${v}, ${kv}`, []]); assert.deepEqual(ac(`[${tok} ${komsu}]`), [`${v} ${kv}`, []]);
    for (const x of [`${ayrik} aradı`, `${h}_${i + 1} aradı`, ayrik.replace(/\d+$/, '9')]) { const [m, u] = ac(`[${x}]`); assert.equal(m, `[${x}]`); assert.equal(u.length, 1, x + ' sessiz kaldı'); }
  }));
  for (const x of ['[Hat 2 notu]', '[bakım: 3 gün]', '[2026_plan]']) assert.deepEqual(ac(x), [x, []], x);
});

test('alt alta listede iki ilk ad gibi okunan "DEMİR, SU" satırı da gizlenir; tek başına duruyorsa bildirilir', () => {
  const G = ['Su Demir', 'Ali Kaya'];
  for (const t of ['DEMİR, SU\nKAYA, ALİ', '1. DEMİR, SU; 5 koli\n2. KAYA, ALİ; 3 koli', '- Demir, Su\n- Kaya, Ali']) { const x = metin(G, t); assert.deepEqual(numaralar(x.out), ['AD_1', 'AD_2'], x.out); assert.ok(!/DEM|SU|Su|KAYA|Kaya/.test(x.out), x.out); assert.equal(x.geri, t); }
  for (const t of ['DEMİR, SU', 'DEMİR, SU\nToplantı saat ikide']) { const x = metin(G, t); assert.equal(x.out, t); assert.ok(x.near.length); }
});

test('sirdas-5-02: soyadının önünde başka birinin adı varsa ("ali Koç, Elif Su") açık kişi bozulmaz, bildirilir; belirsiz yazılış gizli kalır', () => {
  for (const t of ['ali Koç, Elif Su geldi', 'dün ayşe Koç, Elif Su ile görüştü', 'Av. Fatma "Fato" Koç, Elif Su', 'mehmet (muhasebe) Koç, Elif Su']) { const x = metin(['Elif Su Koç'], t); assert.equal(x.out, t); assert.ok(x.near.length, t + ' sessiz kaldı'); }
  for (const [G, t] of [['Su Koç', 'Koç, Su içti.'], ['Elif Su Koç', 'bugün Koç, Elif Su geldi'], ['Elif Su Koç', 'Sayın Koç, Elif Su bugün izinli'], ['Elif Su Koç', 'depo sorumlusu Koç, Elif Su'], ['Elif Su Koç', 'deniz Koç, Elif Su']]) { const x = metin([G], t); assert.match(x.out, /\[AD_1_SON\], \[AD_1_ILK\]/, t); }
});

test('köşeli parantezdeki sıradan not etiket sanılmaz, bozuk etiket bildirilir', () => {
  const k = S.newKey(), r = S.maskBook({ sheets: [S.makeSheet('S', [['Müşteri Adı'], ['Elif Demir'], ['Mavi Vana'], ['Kır Boru']])] }, k, CFG); S.commit(k, r);
  const bil = t => S.restoreText(t, k, { lang: 'tr' }).unknown.length;
  for (const t of ['[Müşteri adı 2 kez geçti]', '[Müşteri adı 2 kere yazılmış]', '[Müşteri adı 3 satırda boş]', '[Müşteri adı 2. sütunda]', '[Müşteri adı 2-3 arası]', '[Müşteri adı 40 karakterden uzun]']) assert.equal(bil(t), 0, t);
  for (const t of ['[Müşteri Adı 1 aradı]', '[Müşteri Adı_1 aradı]', '[Müşteri Adı_2 kez]', '[Müşteri Adı_9 geldi]', '[MUSTERI_ADI_1_XYZ]', '[Müşteri Adı 9]', '[MüşteriAdı_1 geldi]']) assert.equal(bil(t), 1, t + ' sessiz kaldı');
});
