// 27 Aralık 2026, kapanış yarışı: "main gizliyordu, dal açıyor" her turda yeni bir yazımda çıktı. Taban kuralı (1.3.11) dondu; gizlenen = yeni ∪ taban.
// Beklenen değerler elle yazılmıştır.
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const S = require('../src/core.js');
const calis = (t, G = [], auto = true) => { const k = S.newKey(), m = S.maskText(t, k, { lang: 'tr', auto, manual: G.map(term => ({ term, label: 'AD' })) }), K = S.keyWith(k, m); return { ...m, K, belki: m.maybe.map(x => x.text), geri: S.restoredToText(S.restoreText(m.masked, K, { lang: 'tr' }).parts) }; };
const no = o => (o.match(/\[AD_\d+/g) || []).map(x => x.slice(4));

test('taban kuralı ve listeleri değişmedi', () => {
  // Bu özet değişiyorsa taban kuralına dokunulmuştur. Yeni ad ya da kural NAMES, AMBIG ve findCandidates'e yazılır, buraya değil.
  const src = fs.readFileSync(path.join(__dirname, '../src/core.js'), 'utf8').replace(/\r\n/g, '\n'), al = (a, b) => { const i = src.indexOf(a); assert.ok(i > 0, a); return src.slice(i, src.indexOf(b, i)); };
  const ozet = crypto.createHash('sha256').update(al('const TABAN_NAMES = ', 'const NAMES = ') + al('const TABAN_AMBIG = ', 'const AMBIG = ') + al('const TABAN_LISTE = ', 'const KISALTMA = ')).digest('hex').slice(0, 16);
  assert.equal(ozet, '950e79f8d01655dd');
});

test("1.3.11'in gizlediği yazılışlar gizli kalır (elle)", () => {
  for (const [t, acik] of [['Müşteri: Gökhan  Kılıç', /Gökhan|Kılıç/], ['Müşteri: Gökhan   Kılıç', /Gökhan|Kılıç/], ['Müşteri: Gökhan\tKılıç', /Gökhan|Kılıç/], ['Emine Yaman Usta geldi.', /Emine|Yaman|Usta/], ['Dün Dilek Usta aradı.', /Dilek|Usta/],
    ['Halil Hoca geldi. Hoca, Halil imzaladı.', /Halil|Hoca/], ['Halil Tezcan\tYork\t4', /Halil|Tezcan|York/], ['Sayın Oya Tezcan Rapor', /Oya|Tezcan|Rapor/], ['Sinem Koray İSG sınavı', /Sinem|Koray|İSG/]]) { const x = calis(t); assert.doesNotMatch(x.masked, acik, t); assert.equal(x.geri.replace(/\s+/g, ' '), t.replace(/\s+/g, ' ')); }
});

// Tek istisna: kullanıcının onayladığı 13 iş sözcüğü (27 Aralık 2026). Liste burada elle yazılıdır; koddaki liste büyürse aşağıdaki test kırmızı olur.
const ONUC = 'nakliye ofis depo aş raf sevkiyat kat kalite rampa paket öğle belediye hasarlı'.split(' ');
const istisna = (t, i) => { let a = i, b = i; while (a && /\p{L}/u.test(t[a - 1])) a--; while (b < t.length && /\p{L}/u.test(t[b])) b++; return ONUC.includes(t.slice(a, b).toLocaleLowerCase('tr')); };
test('istisna listesi yalnız 13 sözcüktür', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/core.js'), 'utf8'); assert.deepEqual(src.match(/const ACIK_SOZ = new Set\('([^']+)'\.split/)[1].split(' '), ONUC);
});
const buyuk = x => x.toLocaleUpperCase('tr'), bas = x => (x === 'aş' ? 'AŞ' : x[0].toLocaleUpperCase('tr') + x.slice(1));
test('13 iş sözcüğü tek başına kişi sanılınca açılır: etikette, sütunda ve büyük harfle (13 sözcük)', () => {
  for (const x of ONUC) for (const w of new Set([bas(x), buyuk(x)])) for (const [t, b] of [[`Ali Çelikel\t${w}\t4\nOya Tezcan\t${w}\t5`, `#\t${w}\t4\n#\t${w}\t5`], [`Sorumlu: ${w}\nTel yok`, `Sorumlu: ${w}\nTel yok`], [`Ali Yılmaz geldi. Teslim alan: ${w}`, `# geldi. Teslim alan: ${w}`]]) {
    if (x === 'aş' && t.includes('\t')) continue; // "Ali Çelikel⇥AŞ" şirket adı olarak gizlenir
    const y = calis(t); assert.equal(y.masked.replace(/\[AD_\d+\]/g, '#'), b, t); assert.equal(y.geri, t); }
});
test('bir adın hemen ardındaki iş sözcüğü açılmaz, aynı belgedeki öteki geçişleri de: metin, Word, tablo (12 sözcük × 10 ad × 7 yazılış; "Ayşe AŞ" şirket adıdır)', () => {
  const ACIK = (S_, w) => new RegExp(`(?<!\\p{L})${w}(?!\\p{L})`, 'iu').test(S_), KISILER = ['Ayşe', 'Ayşe Nur', 'Mehmet Ali', 'Hakan', 'Kemal', 'Zeynep', 'Fatma Zehra', 'Sinem', 'Deniz', 'Elif Su'];
  for (const x of ONUC) if (x !== 'aş') for (const ad of KISILER) for (const w of [bas(x), buyuk(x)]) { const a = w === bas(x) ? ad : buyuk(ad);
    for (const t of [`${a} ${w} geldi.`, `${a} ${w}`, `${a} ${w}'in notu var.`, `Dün ${a}  ${w} aradı.`, `${a} ${w} geldi. ${w}'in notu var.`, `Sorumlu: ${w}\n${a} ${w} geldi.`, `${a} ${w} geldi. Dün ${w} imzaladı. Müşteri: ${w}`]) {
      const tablo = S.maskBook({ sheets: [S.makeSheet('S', [['Kod', 'Not'], ['a', t], ['b', `Sorumlu: ${w}`]])] }, S.newKey(), { auto: true, propagate: true, lang: 'tr', sheets: [{ hdr: true, include: true, cols: {}, cells: [], holes: [] }] });
      const cikti = [calis(t).masked, S.partsToText(S.maskTexts([t], S.newKey(), { auto: true }).parts[0]), ...S.toAOA(tablo.sheets[0]).slice(1).map(r => String(r[1]))];
      // "Dün Depo imzaladı" gibi yerler taban kuralının da açık bıraktığı yerlerdir: yalnız adın ardındaki, ekli ve etiketli geçişe bakılır.
      for (const c of cikti) assert.ok(!ACIK(c.replace(new RegExp(`Dün ${w} `, 'gu'), ''), w), `${JSON.stringify(t)} → ${c}`); } }
});
test('sözcük kişi adıysa gizli kalır: listeye yazılmış, tam adın parçası, unvanlı, soyadı sütununda (13 sözcük)', () => {
  for (const x of ONUC) { const w = bas(x), W = buyuk(x);
    for (const [t, G] of [[`${w} Demir geldi. Dün Ali Yılmaz ${w} için aradı.`, [`${w} Demir`]], [`Ali Yılmaz ${w} geldi.`, [w]], [`Hakan ${w} geldi.`, []], [`Hakan ${W} imzaladı.`, []], [`Hakan\t${w}\t5`, []], [`Ayşe ${w} geldi. Müşteri: Ayşe ${w}`, [`Ayşe ${w}`]], [`Sayın ${w}, iyi günler`, []], [`Soyad;Ad\n${w};Ali\n${W};Oya`, []]]) { const y = calis(t, G); assert.doesNotMatch(y.masked, new RegExp(`(?<!\\p{L})(?:${w}|${W})(?!\\p{L})`, 'u'), `${t} → ${y.masked}`); assert.equal(y.geri.toLocaleLowerCase('tr'), t.toLocaleLowerCase('tr')); } }
  for (const w of ['Paket', 'Kat', 'Rampa', 'Nakliye']) assert.doesNotMatch(calis(`Hakan ${w} geldi. ${w} imzaladı.`).masked, new RegExp(w)); // belgede bulunan kişinin soyadı tek başına da gizli
  const k = S.newKey(), r = S.maskBook({ sheets: [S.makeSheet('S', [['Müşteri', 'Not'], ['Kat Demir', 'x'], ['Oya Tezcan', 'Ali Yılmaz Kat aldı']])] }, k, { auto: true, propagate: true, lang: 'tr', sheets: [{ hdr: true, include: true, cols: { 0: { action: 'tag' } }, cells: [], holes: [] }] }); assert.doesNotMatch(JSON.stringify(S.toAOA(r.sheets[0])), /Kat/);
});
test('listede olmayan iş sözcüğü ve ad olabilen sözcük gizli kalır', () => { for (const w of ['Usta', 'Kaya', 'Sabah', 'Kumaşçı', 'York', 'Vezne', 'Hangar', 'Katya', 'Rafet', 'Depocu']) assert.doesNotMatch(calis(`Ali Çelikel ${w} geldi`).masked, new RegExp(w), w); });

let z = 271226; const R = () => { z = (z + 0x6D2B79F5) | 0; let q = Math.imul(z ^ z >>> 15, 1 | z); q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; }, sec = l => l[Math.floor(R() * l.length)];
const AD = 'Ayşe Mehmet Zeynep Hasan Dilek Deniz Su Can Emre Jean Kaya Umut SELİN ŞEN Ozgur Zorbey Tiana Nurcan'.split(' '), SOY = "Demir Kılıç Usta Hoca Bey Öz Er Kaya Yıldız-Can O'Brien ÇELİK Toprak York Şahin Tosun Ay".split(' '), ARA = [' ', ' ', '  ', '\t', '\u00a0', ', ', ',', '\n', '; ', ' - ', "'"],
  SOZ = 'Anahtar Depo Raf Kapıda Müşteri: Teslim alan: Sayın * - • 1. Bey Hanım Usta geldi aradı ile İK Ankara 12 formu Soyad Ad Not (İade) yarın'.split(' ');
test('tabanın gizlediği her harf metin, Word paragrafı ve tablo hücresinde gizlidir (2.400 rastgele girdi)', () => {
  let harf = 0;
  for (let n = 0; n < 2400; n++) {
    const G = [`${sec(AD)} ${sec(SOY)}`]; let t = ''; for (let i = 0, u = 3 + Math.floor(R() * 12); i < u; i++) t += (R() < .25 ? G[0].replace(' ', sec(ARA)) : R() < .5 ? sec(AD) : R() < .5 ? sec(SOY) : sec(SOZ)) + sec(ARA);
    const yerler = f => { const o = []; for (const m of t.matchAll(/[\p{L}\p{N}]+/gu)) if (m[0] === f) o.push(m.index); return o; }, ver = n % 2 ? G : [];
    const T = S.tabanAdlari(t, [], yerler, l => S.makeFinder(l.map(v => ({ v, label: 'AD', key: 'AD|' + v }))).find(t).kesin || []);
    const bak = (parts, yol) => { const g = new Uint8Array(t.length); let at = 0; for (const p of parts) { const v = typeof p === 'string' ? p : String(p.v); if (typeof p !== 'string') g.fill(1, at, at + v.length); at += v.length; } assert.equal(at, t.length, yol);
      for (const c of T) for (let i = c.a; i < c.b; i++) if (/[\p{L}\p{N}]/u.test(t[i]) && (g[i] || !istisna(t, i))) { harf++; assert.ok(g[i], `${yol}: ${JSON.stringify(t)} içinde "${c.value}" açık → ${S.partsToText(parts)}`); } };
    bak(calis(t, ver).parts, 'metin'); bak(S.maskTexts([t], S.newKey(), { auto: true, manual: ver.map(term => ({ term, label: 'AD' })) }).parts[0], 'word');
    if (!ver.length) { const r = S.maskBook({ sheets: [S.makeSheet('S', [['Kod', 'Not'], ['a', t]])] }, S.newKey(), { auto: true, lang: 'tr', sheets: [{ hdr: true, include: true, cols: {}, cells: [], holes: [] }] }).sheets[0].rows[1][1]; bak(r && r.p ? r.p : [String(r)], 'tablo'); }
  }
  assert.ok(harf > 60000, String(harf));
});

test('tek istisna: listede olmayan kişinin soyadı açık kalır, gizli kişinin adı bölünmez', () => {
  for (const [a, b] of [['Fatma', 'Ayşe'], ['Zorbey', 'Ayşe'], ['Hakan', 'Sinem'], ['Leyla', 'Kemal']]) assert.equal(calis(`${a} Demir, ${b} Demir geldi`, [`${b} Demir`], false).masked, `${a} Demir, [AD_1] geldi`);
});
test('kullanıcının açık bıraktığı adı taban yeniden gizlemez', () => {
  for (const t of ['Müşteri: Gökhan Kılıç\nDün Emine Tosun aradı.', 'Alıcı: Bursa Depo', 'Halil Tezcan\tYork\t4']) { const k = S.newKey(), m = S.maskText(t, k, { auto: true }); for (const e of Object.values(m.added)) k.excluded.push(e.key);
  assert.notEqual(m.masked, t); assert.equal(S.maskText(t, k, { auto: true }).masked, t); }
});

const KISI = ['Oya Bozkurt', 'Tahsin Keskin', 'Nermin Topçu', 'Kubilay Ergin', 'Sibel Uysal', 'Jale Balcı'];
test('verilen adın önündeki sıradan sözcük ada katılmaz: madde, hücre ve satır başı, otomatik açık ve kapalı (180 girdi)', () => {
  for (const ad of KISI) for (const s of ['Anahtar', 'Forklift', 'Terazi', 'Etiket', 'Malzeme']) for (const auto of [true, false]) for (const [t, b] of [[`Veren: ${ad}\n* ${s} ${ad}'la gitti.`, `Veren: #\n* ${s} #'la gitti.`], [`- ${s} ${ad} ile`, `- ${s} # ile`], [`Ad;Not\n${ad};${s} ${ad} ile`, `Ad;Not\n#;${s} # ile`]]) {
    const x = calis(t, [ad], auto); assert.equal(x.masked.replaceAll('[AD_1]', '#'), b, x.masked); assert.equal(x.geri, t); }
});
test('ad verilmeden de öndeki sözcük ada katılmaz (24 girdi)', () => {
  for (const ad of KISI) for (const t of [`${ad} geldi; Anahtar ${ad}'de.`, `Tutanak: Koliyi ${ad} getirdi.`, `Dün ${ad} aradı. Forklift ${ad} üzerinde.`, `Ad Soyad;Not\n${ad};Anahtar ${ad} ile`]) { const x = calis(t); assert.equal(new Set(no(x.masked)).size, 1, x.masked); assert.equal(x.geri, t); }
});
test('önünde listede bilinen başka bir ad duran verilen ad ayrı kişidir (12 girdi)', () => {
  for (const ad of KISI) for (const o of ['Hasan', 'Zeynep']) { const x = calis(`${ad} yazdı. Dün ${o} ${ad} aradı.`, [ad]), [, ikinci] = x.masked.split('yazdı.'); assert.ok(!ikinci.includes('[AD_1]') && !ikinci.includes('[AD_1_'), x.masked); assert.doesNotMatch(x.masked, new RegExp(ad.split(' ')[1])); }
});
test('etiketten sonra çok boşluk, bölünmez boşluk ve sekme: tek kişi, tek numara (40 girdi)', () => {
  for (const ad of [...KISI, 'Gökhan Kılıç', 'Pınar Şentürk']) for (const b of ['  ', '   ', '\u00a0', ' \u00a0', '\t']) { const t = `Müşteri: ${ad.replace(' ', b)}\nTel yok`, x = calis(t); assert.match(x.masked, /^Müşteri: (?:\[AD_1\]|\[AD_1_ILK\]\t\[AD_1_SON\])\nTel yok$/, JSON.stringify([t, x.masked])); if (b === '\t') { assert.match(x.masked, /_ILK\]\t\[AD_1_SON\]/); assert.equal(x.geri, t); } }
});
test('soyadı unvana benzeyen kişi tek numara alır; adı unvansız da geçen kişide unvan ada katılmaz (36 girdi)', () => {
  for (const ad of ['Halime', 'Sevda', 'Orhan', 'Emine Yaman', 'Tayfun', 'Jale']) for (const u of ['Usta', 'Hoca']) {
    for (const t of [`${ad} ${u} geldi. Sonra ${ad} ${u} gitti.`, `${ad} ${u} geldi. ${u}, ${ad} imzaladı.`]) { const x = calis(t); assert.equal(new Set(no(x.masked)).size, 1, x.masked); assert.equal(x.geri, t); }
    { const x = calis(`${ad.toUpperCase()} TOSUN geldi. ${ad} ${u} gitti.`, [`${ad} Tosun`]), n = no(x.masked); if (ad.includes(' ')) assert.equal(n[0], n[1], x.masked); }
    const y = calis(`${ad} ${u} geldi. ${ad} Hanım sordu.`, [`${ad} ${u}`]); assert.equal(no(y.masked)[0], no(y.masked)[1], y.masked);
  }
  for (const u of ['Usta', 'Hoca']) { const x = calis(`Kemal Tosun geldi. Kemal Tosun ${u} gitti.`), n = no(x.masked); assert.equal(n[0], n[1], x.masked); }
});
test('"Arslan Bey" ve "Sezgin Bey": tek kişi varsa onundur; birden çoksa, başka biri belliyse ayrı numara ve bildirim (60 girdi)', () => {
  for (const [i, s] of [['Sezgin', 'Arslan'], ['Tahsin', 'Keskin'], ['Nermin', 'Topçu'], ['Oktay', 'Şahin'], ['Sibel', 'Yıldız-Kaya']]) { const ad = `${i} ${s}`;
    for (const t of [`${ad} geldi. ${s} Bey aradı.`, `${ad} geldi. ${i} Bey aradı.`, `Sayın ${s}, bekleriz. ${ad} geldi.`, `${ad} geldi. ${s} Hanım'ın notu var.`, `Mr ${s} wrote. ${ad} left.`, `${i} Hanım aradı. Kayıt ${ad} adına.`]) { const x = calis(t, [ad]); assert.equal(new Set(no(x.masked)).size, 1, x.masked); assert.deepEqual(x.belki, []); assert.equal(x.geri, t); }
    for (const [t, G] of [[`${ad} geldi. Kemal ${s} geldi. ${s} Bey aradı.`, [ad, `Kemal ${s}`]], [`${ad} geldi. ${i} Duman geldi. ${i} Bey aradı.`, [ad, `${i} Duman`]], [`${ad} geldi. Kemal ${s} yok. ${s} Bey aradı.`, [ad]], [`${ad} geldi. Muhasebeden ${i} Bey aradı.`, [ad]], [`${ad} geldi. ${i} Bey (Duman) aradı.`, [ad]], [`Sayın ${s}, ${i} Hanım sizi arayacak. ${ad} toplantıda.`, [ad]]]) {
      const x = calis(t, G), tam = x.masked.match(/\[AD_\d+\](?= (?:geldi|toplantıda))/g), y = x.parts.filter(p => p.t && (p.v === i || p.v === s)); assert.ok(y.length && y.every(p => !tam.some(q => p.t === q.slice(1, -1) || p.t.startsWith(q.slice(1, -1) + '_'))), x.masked); if (!t.startsWith('Sayın')) assert.ok(x.belki.length, 'bildirilmedi: ' + x.masked); assert.equal(x.geri, t); }
  }
});
test('tablo hücresinde de "Sezgin Bey" seçilen sütundaki tek kişiye bağlanır', () => {
  const k = S.newKey(), r = S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Not'], ['Sezgin Arslan', 'x'], ['Oya Bozkurt', 'Sezgin Bey aradı'], ['Kemal Tosun', 'Arslan Bey aradı']])] }, k, { auto: true, propagate: true, lang: 'tr', sheets: [{ hdr: true, include: true, cols: { 0: { action: 'tag' } }, cells: [], holes: [] }] }), a = S.toAOA(r.sheets[0]);
  assert.match(a[2][1], /^\[AD_1_ILK\] Bey/); assert.match(a[3][1], /^\[AD_1_SON\] Bey/);
});
