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
  const E = Object.values(x.k.entries), kisi = tok => { const e = E.find(q => q.token === tok); return E.find(q => q.key === e.parent).value; }, L = x.out.split('\n').map(l => [...l.matchAll(/\[([A-Z_]+_\d+(?:_[A-Z]+)?)\]/g)].map(m => kisi(m[1])));
  assert.deepEqual(L, [['Elif Su Koç', 'Elif Su Koç'], ['Su Elif Koç', 'Su Elif Koç'], ['Ali Koç', 'Ali Koç'], ['Elif Su Koç', 'Elif Su Koç']]);
  assert.equal(new Set(E.map(e => e.token)).size, E.length, 'aynı etiket iki değere verilmez');
  // Aynı ad iki ayrı yerden bölünmüş: "Kaya" ile "Nur Kaya" aynı _SON etiketini paylaşamaz.
  const b = metin(['Ayşe Nur Kaya'], 'Kaya, Ayşe Nur;\nNur Kaya, Ayşe;'); assert.equal(b.geri, 'Kaya, Ayşe Nur;\nNur Kaya, Ayşe;'); assert.equal(new Set(b.out.match(/\[[A-Z]+_\d+(?:_[A-Z]+)?\]/g)).size, 4, b.out);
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
