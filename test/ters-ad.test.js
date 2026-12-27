// 27 Aralık 2026, denetimden kalanlar (sirdas-4-01, 4-02, 4-05). "Koç, Elif Su geldi." otomatik bulma açıkken "Koç, [AD_1] geldi." çıkıyor, ekran yeşil yazıyordu.
// Beklenen değerler elle yazılmıştır: "<...>" o yazının yerine tek etiket geçtiğini gösterir; kodun çıktısından alınmaz.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const CFG = { sheets: [{ hdr: true, include: true, cols: { 0: { action: 'tag' } }, cells: [], holes: [] }], propagate: true, lang: 'tr' };
const elle = G => G.map(term => ({ term, label: 'AD' })), uyari = l => l.map(x => [x.word || x.value || x.text, x.kind]);
const metinYolu = auto => (G, t) => { const m = S.maskText(t, S.newKey(), { lang: 'tr', auto, manual: elle(G) }); return { p: m.parts, near: uyari(m.near) }; };
const hucreYolu = ek => (G, t) => { const r = S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Not'], ...G.map((g, i) => [g, i ? 'z' : t])])] }, S.newKey(), { ...CFG, ...ek }), v = r.sheets[0].rows[1][1]; assert.equal(r.leaks.total, 0); return { p: v && v.p ? v.p : [String(v)], near: uyari(r.near.list) }; };
/** Parçaları olmayan yollar (JSON, XML): etiket, anahtardaki adla yazılır; "<Elif Su Koç>" gibi. */
const alan = (kind, yaz, oku, kural) => (G, t) => { const k = S.newKey(), r = S.maskStruct(yaz(G, t), kind, k, { rules: { [kural]: { action: 'tag' } }, propagate: true, lang: 'tr' }); S.commit(k, r); return { duz: oku(r.masked), geri: oku(S.restoreStruct(r.masked, kind, k, { lang: 'tr' }).text), near: uyari(r.near.list) }; };
const YOL = {
  metin: metinYolu(true), metinKapali: metinYolu(false), hucre: hucreYolu({}), hucreOtomatik: hucreYolu({ auto: true }), hucreBelirsizGizli: hucreYolu({ hideNear: true }),
  word: (G, t) => { const m = S.maskTexts([t], S.newKey(), { lang: 'tr', auto: false, manual: elle(G) }); return { p: m.parts[0], near: uyari(m.near) }; },
  bilinen: (G, t) => { const k = S.newKey(); S.commit(k, S.maskBook({ sheets: [S.makeSheet('S', [['Ad'], ...G.map(g => [g])])] }, k, CFG)); const m = S.maskText(t, k, { lang: 'tr' }); return { p: m.parts, near: uyari(m.near) }; }
};
const ALAN = {
  json: alan('json', (G, t) => JSON.stringify([{ ad: G[0], not: t }]), x => JSON.parse(x)[0].not, '[].ad'),
  xml: alan('xml', (G, t) => `<l><k><ad>${G[0]}</ad><not>${t}</not></k></l>`, x => x.match(/<not>([\s\S]*)<\/not>/)[1], 'l/k/ad')
};
/** Etiketleri kişi adıyla yazar ("<Şahin, Mehmet>"). Aynı kişinin virgülle ayrılmış iki parçası (soyadı, ad) tek kişi sayılır; ayrı kişilerinki birleşmez. */
const goster = parts => {
  const o = []; for (let i = 0; i < parts.length; i++) { const p = parts[i], q = parts[i + 1], r = parts[i + 2]; if (typeof p === 'string') { o.push(p); continue; }
    if (r && r.t && typeof q === 'string' && /^\s?,\s*$/.test(q) && /^(.*)_SON(?:_\d+)?$/.test(p.t) && r.t.replace(/_ILK(?:_\d+)?$/, '') === p.t.replace(/_SON(?:_\d+)?$/, '')) { o.push(`<${p.v}${q}${r.v}>`); i += 2; } else o.push(`<${p.v}>`); }
  return o.join('');
};
/** Yalnız açıkta kalan metin. */
const acikMetin = p => p.filter(q => typeof q === 'string').join(' ');

test('sirdas-4-01, 4-02: tam "Soyad, Ad" yazılışı bütün yollarda tek etiket olur', () => {
  // "<Koç, Elif Su>": soyadı ve ad aynı kişiye bağlı iki etikettir. Yazılışı addakinden farklı parça ("ER-YURT") aynı numarayı yazılış ekiyle taşır (_SON_2).
  for (const [ad, t, b] of [
    ['Elif Su Koç', 'Koç, Elif Su geldi.', '<Koç, Elif Su> geldi.'],
    ['Ferhat Er', 'Er, Ferhat (Müdür)', '<Er, Ferhat> (Müdür)'],
    ['Ferhat Er', '1. Er, Ferhat\n2. Er, Ferhat', '1. <Er, Ferhat>\n2. <Er, Ferhat>'],
    ['Ferhat Er', '  Er, Ferhat \n  12 palet', '  <Er, Ferhat> \n  12 palet'], // baştaki boşluk hücrede de korunur
    ['Elif Su Demir', 'Demir, Elif Su aradı', '<Demir, Elif Su> aradı'],
    ['Mehmet Ali Can Demir', 'Demir, Mehmet Ali Can geldi', '<Demir, Mehmet Ali Can> geldi'],
    ['Ayşe Nur Kaya Demir', 'Kaya Demir, Ayşe Nur geldi', '<Kaya Demir, Ayşe Nur> geldi'],
    ['Mehmet Ali Can Kaya Demir', 'Kaya Demir, Mehmet Ali Can geldi', '<Kaya Demir, Mehmet Ali Can> geldi'],
    ['İnci Songül Toprak-İpek', 'Toprak-İpek, İnci Songül geldi', '<Toprak-İpek, İnci Songül> geldi'],
    ['Mehmet Ali Can Er-Yurt', 'ER-YURT, Mehmet Ali Can', '<ER-YURT, Mehmet Ali Can>'],
    ["Sean O'Brien", "O'Brien, Sean geldi; Sean O'Brien aradı", "<O'Brien, Sean> geldi; <Sean O'Brien> aradı"],
    ["Sean O'Brien", 'O’Brien, Sean geldi; Sean O’Brien aradı', '<O’Brien, Sean> geldi; <Sean O’Brien> aradı'],
    ['Jean-Luc D’Arcy', "D'Arcy, Jean-Luc", "<D'Arcy, Jean-Luc>"]]) {
    for (const y in YOL) { const x = YOL[y]([ad], t); assert.equal(goster(x.p), b, `${y}: ${ad} | ${t}`); assert.deepEqual(x.near, [], `${y}: gizlenmiş ada uyarı çıkmaz: ${t}`); }
    for (const y in ALAN) { const x = ALAN[y]([ad], t); const acik = b.split('<').map((q, i) => (i ? q.slice(q.indexOf('>') + 1) : q)).join(' '), kalan = x.duz.replace(/\[AD_\d+(?:_(?:SON|ILK)(?:_\d+)?)?\]/g, ' ');
      assert.deepEqual(kalan.match(/\p{L}+/gu), acik.match(/\p{L}+/gu), `${y}: ${ad} | ${t}: ${x.duz}`); assert.equal(x.geri, t, y + ': yazılış geri döner'); assert.deepEqual(x.near, []); }
  }
});

test('kesin olmayan yerde açık kişinin adı bozulmaz, gizli adın açıkta kalan parçası bildirilir', () => {
  // Komşu sözcük başka bir ada ait olabilir: gizlemek açık kişinin adını bozardı. Sessiz de kalınmaz.
  for (const [ad, t] of [['Elif Su Koç', 'Fatma Koç, Elif Su geldi'], ['Ferhat Er', 'Ali Er, Ferhat Kaya'], ['Su Deniz', 'Elif, Deniz, Su, Ahmet'], ['Su Deniz', 'Deniz, Su aradı'], ['Ferhat Er', 'Er, Ferhat, Kaya, Ali'],
    ["Taylan Can O'Brien", "Elif Taylan, O'Brien, Taylan Can"], ['Elif Su Koç', 'KOÇ Elif Su geldi'], ['Mehmet Ali Can Kaya Demir', 'Kaya Demir Mehmet Ali Can geldi']])
    for (const y of ['metinKapali', 'hucre', 'word', 'bilinen']) { const x = YOL[y]([ad], t); assert.equal(goster(x.p), t, y + ': ' + t); assert.ok(x.near.length, `${y}: sessiz kaldı: ${t}`); }
  // Bir ucu otomatik gizlenince belirsiz eşleşme düşer; geride kalan soyadı tek tek bildirilir, yeşil yazı çıkmaz.
  const x = YOL.metin(['Elif Su Koç'], 'KOÇ Elif Su geldi'); assert.equal(goster(x.p), 'KOÇ <Elif Su> geldi'); assert.deepEqual(x.near, [['KOÇ', 'piece']]);
  const y = YOL.metin(['Mehmet Ali Can Kaya Demir'], 'Kaya Demir Mehmet Ali Can geldi'), acik = acikMetin(y.p).match(/Kaya|Demir|Mehmet|Ali|Can/g) || [];
  for (const w of acik) assert.ok(y.near.some(n => n[0] === w), w + ' açıkta, bildirilmedi');
});

test('değişmez kural: ters yazılış, öteki kuralların gizlediği parçayı bölmez', () => {
  // Sekmeyle ayrılmış listede otomatik bulma "Emre⇥MERT TOPRAK" yazısını tek ad sanıp gizler. "Er, Emre"yi almak MERT'i açardı: alınmaz, "Er" bildirilir.
  const x = YOL.metin(['Emre Er'], 'Er, Emre\tMERT TOPRAK aradı.'), out = acikMetin(x.p);
  assert.ok(!/MERT|TOPRAK|Emre/.test(out), out); assert.ok(!/Er/.test(out) || x.near.some(n => n[0] === 'Er'), 'Er açıkta, bildirilmedi: ' + out);
});

test('rastgele "Soyad, Ad" satırları: kısa, kesmeli, tireli, çok adlı kişiler; her satır tek etiket (1.500 liste × 7 yol)', () => {
  let s = 401; const R = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, sec = l => l[Math.floor(R() * l.length)];
  // Soyadlarının hiçbiri ilk ad değildir ("Deniz, Su" gibi iki okunuşlu yazılış yok): her satırın tek doğru okunuşu vardır.
  const AD = 'Elif Su Ali Efe Ayşe Nur Sean Jean Işıl Ece'.split(' '), SOY = "Koç Er Öz Taş Şeker Yurt O'Brien D’Arcy Er-Yurt Koç-Öz".split(' '), N = +process.env.SIRDAS_FUZZ || 1500; let kayit = 0;
  for (let n = 0; n < N; n++) {
    const G = []; for (let m = 1 + Math.floor(R() * 4); G.length < m;) { const ad = [...new Set(Array.from({ length: 1 + Math.floor(R() * 3) }, () => sec(AD)))].join(' '), k = [ad, sec(SOY)]; if (!G.some(g => g.join() === k.join())) G.push(k); }
    const L = Array.from({ length: 1 + Math.floor(R() * 5) }, () => { const [a, b] = sec(G); return b + ', ' + a; }), ayrac = sec(['\n', '\r\n', '; ', '\n- ', ' / ']), T = G.map(g => g.join(' ')), t = L.join(ayrac);
    for (const y in YOL) { if (y === 'metin' || y === 'hucreOtomatik') { if (!/\n/.test(ayrac)) continue; } kayit += L.length; assert.equal(goster(YOL[y](T, t).p), L.map(x => `<${x}>`).join(ayrac), `liste ${n}, ${y}, gizli=${JSON.stringify(T)}`); }
  }
  console.log(`# ${N} liste, ${kayit} kayıt, açıkta kalan 0`);
});

test('çakışan kesin eşleşmelerin seçimi: çok sözcük açan ya da başka kişinin adını bölen seçim yapılmaz', () => {
  const bul = (G, t) => goster(YOL.metinKapali(G, t).p);
  // Kayıp sınırı: "Kaya, Ayşe Mehmet" gizli bir kişinin tam ters yazılışıdır (3 sözcük). "Mehmet Kaya"yı almak yalnız Kaya'yı kapatıp iki sözcüğü açardı. Arkasında bir soyadı daha durduğu için yarılar ayrı numara alır.
  assert.equal(bul(['Mehmet Kaya', 'Mehmet Yıldız', 'Mehmet Kaya Ayşe'], 'Kaya, Ayşe Mehmet Kaya'), '<Kaya>, <Ayşe Mehmet> Kaya');
  // Başka eşleşmenin sözcüğü: "Ayşe Nur Kaya Mehmet"i almak iki yeni sözcük kapatır ama gizli "Mehmet Yurt"un Yurt'unu açar.
  assert.equal(bul(['Ayşe Demir', 'Ayşe Nur Kaya Mehmet', 'Mehmet Yurt'], 'Demir, Ayşe Nur Kaya Mehmet Yurt'), '<Demir>, <Ayşe> Nur Kaya <Mehmet Yurt>');
  // İki adım: önce aynı kişinin ters yazılışı elenir. Metindeki düz ve tam "Kaya Demir Ayşe" bölünmez, 7 sözcüğün 6'sı gizlenir (tek adımda 5).
  assert.equal(bul(['Kaya Demir Ayşe', 'Ayşe Demir'], 'Ayşe Kaya Demir Ayşe Demir Ayşe, Kaya'), 'Ayşe <Kaya Demir Ayşe> <Demir Ayşe>, <Kaya>');
});

test('JSON alanı: sahibi aynı alanda gizlenen parça tek tek, sahibi başka alanda olan özet olarak bildirilir', () => {
  const r = S.maskStruct(JSON.stringify([{ ad: 'Ayşe Demir', not: 'Ayşe Demir ile Demir Hanım' }, { ad: 'z', not: 'Demir ailesi' }]), 'json', S.newKey(), { rules: { '[].ad': { action: 'tag' } }, propagate: true, lang: 'tr' });
  assert.deepEqual(r.near.list.map(x => [x.value, x.kind, x.n]), [['Demir', 'piece', undefined], ['Demir', 'pieceSum', 1]]); assert.equal(r.near.total, 1);
});
