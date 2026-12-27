// 27 Aralık 2026, dördüncü kapanış yarışı: bölünen kişi, tabanda kırık, "T.C. No" ve sessiz bağ. Beklenen değerler elle yazılmıştır.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const calis = (t, G = [], auto = true, lang = 'tr') => { const k = S.newKey(), m = S.maskText(t, k, { lang, auto, manual: G.map(term => ({ term, label: 'AD' })) }); return { ...m, geri: S.restoredToText(S.restoreText(m.masked, S.keyWith(k, m), { lang }).parts) }; };
const tablo = (rows, cols = {}) => { const r = S.maskBook({ sheets: [S.makeSheet('S', rows)] }, S.newKey(), { auto: true, propagate: true, lang: 'tr', sheets: [{ hdr: true, include: true, cols, cells: [], holes: [] }] }); return { ...r, aoa: S.toAOA(r.sheets[0]) }; };
const SOZ = 'Hasta Doktor Hemşire Öğretmen Usta Stajyer Forkliftçi Güvenlik Temizlik Paketleme Kabul Mutfak Resepsiyon Vezne Danışma Nöbetçi Yedek Kilit Anahtar Terazi Kumanda Telsiz Bakım Nöbet Cuma'.split(' ');
const KISI = [['Gülşen Akbulut', 'Tarık Demirel'], ['Ayşe Kaya', 'Mehmet Yılmaz'], ['Elif Nur Koç', 'Ömer İncekara']];

test('tam adı metinde geçen kişiyi öndeki rol sözcüğü bölmez: satır ve madde sonu, cümle içi; ad verilmiş, verilmemiş, otomatik kapalı (25 söz)', () => {
  for (const w of SOZ) for (const [A, B] of KISI) for (const t of [`Devralan: ${A}\n${w} ${A}`, `Devralan: ${A}\n- Rampa ${B}\n- ${w} ${A}`, `${w} ${A}\nDevralan: ${A}`, `* ${w} ${A}\n* ${w} ${B}\n* ${w} ${A}`, `Devralan: ${A}\n${w} ${A} ile görüştü.`]) for (const [G, auto] of [[[A], true], [[], true], [[A], false]]) {
    const x = calis(t, G, auto), a = x.parts.filter(p => p.t && p.v.includes(A.split(' ')[0])).map(p => p.t); assert.ok(a.length >= 1 && new Set(a).size === 1, x.masked); assert.equal(x.geri, t);
    if (/^Devralan/.test(t)) assert.equal(a.length, 2, x.masked); }
});
test('tablo hücresinde de bölünmez (25 söz, sütun seçilmiş ve seçilmemiş)', () => {
  for (const w of SOZ) for (const [A, B] of KISI) for (const cols of [{ 0: { action: 'tag', label: 'AD' } }, {}]) { const a = tablo([['Devralan', 'Not'], [A, `${w} ${A}`], [B, 'yok']], cols).aoa; assert.equal(a[1][1], `${w} ${a[1][0]}`, JSON.stringify(a)); }
});
test('bölmeyen sözcük tanınmıyorsa bağ bildirilir, tanınan rol sözcüğünde bildirilmez', () => {
  for (const w of ['Mavisel', 'Boysan', 'Payidar']) { const x = calis(`Devralan: Ayşe Kaya\n${w} Ayşe Kaya`, ['Ayşe Kaya']); assert.deepEqual(x.maybe.map(m => m.text), ['Ayşe Kaya'], x.masked); }
  for (const w of ['Hasta', 'Kilit', 'Bakım']) assert.deepEqual(calis(`Devralan: Ayşe Kaya\n${w} Ayşe Kaya`, ['Ayşe Kaya']).maybe, []);
});
test('önündeki sözcük bilinen bir adsa ayrı kişidir', () => { for (const o of ['Hasan', 'Zeynep', 'Murat']) { const x = calis(`Devralan: Ayşe Kaya\n${o} Ayşe Kaya`, ['Ayşe Kaya']); assert.ok(!x.masked.split('\n')[1].includes('[AD_1]'), x.masked); } });
test('Türkçe harfsiz yazılan aynı ad tek numara alır; ikisi de verilmiş iki kişi almaz', () => {
  for (const [a, b] of [['Gamze Aydin', 'Gamze Aydın'], ['Sultan Yildiz', 'Sultan Yıldız'], ['Alperen Incekara', 'Alperen İncekara'], ['Ozlem Isik', 'Özlem Işık'], ['Tugba Yildiz', 'Tuğba Yıldız']]) for (const G of [[], [b]]) for (const [p, q] of [[a, b], [b, a]]) { const x = calis(`${p} toplantıya gelmedi. ${q} izinliymiş.`, G), n = x.parts.filter(z => z.t).map(z => z.t); assert.equal(n.length, 2, x.masked); assert.equal(n[0], n[1], x.masked); }
  const x = calis('Ali Kıl geldi. Ali Kil gitti.', ['Ali Kıl', 'Ali Kil']), n = x.parts.filter(z => z.t).map(z => z.t); assert.notEqual(n[0], n[1], x.masked);
});
test('taban: harfsiz ya da bitişik ikinci yazılışta eskinin gizlediği açılmaz', () => {
  assert.doesNotMatch(calis('James Koç-a@b.test geldi', ['James Koç']).masked, /a@b/); assert.doesNotMatch(calis('yazan: ayşe kaya-a@b.test', ['Ayşe Kaya']).masked, /a@b/);
  assert.doesNotMatch(S.maskTexts(['James Koç-a@b.test/James', 'Koç’James KOÇ'], S.newKey(), { lang: 'tr', auto: true, manual: [] }).parts.map(S.partsToText).join('\n'), /a@b/);
  assert.doesNotMatch(calis('Not: İsmail Yeşilyurt geldi. İsmail\tYeşilyurt'.replace('Yeşilyurt geldi', 'Yeşilyurt'.normalize('NFD') + ' geldi')).masked, /smail|ilyurt/);
  for (const [t, acik] of [['Incekara Elif\tİncekara', /[Iİ]ncekara|Elif/], ['Yesilyurt İsmail\tYeşilyurt', /Ye[sş]ilyurt|İsmail/], ['Yaman SuYamanSu', /Yaman|Su/], ["Rapor Demir'Hüseyin\tDemir", /Demir|Hüseyin/], ['Karahan Yesilyurt yok. İsmail\tYeşilyurt', /İsmail|Yeşilyurt/]]) assert.doesNotMatch(calis(t).masked, acik, t);
});
test('addan sonraki "T.C. No" ve İngilizce iyelik "s" gizlenmez', () => {
  for (const b of [' ', '  ', '   ']) for (const c of ['T.C. No: 12', 'T.C No: 12', 'T.C. Kimlik No: 12', 'T. C. No: 12']) for (const G of [[], ['Ayşe Kaya']]) assert.equal(calis(`Sürücü: Ayşe Kaya${b}${c}`, G).masked, `Sürücü: [AD_1]${b}${c}`);
  assert.equal(calis('James Browns report went to Ann. James Brown called.', ['James Brown'], true, 'en').masked, '[NAME_1]s report went to Ann. [NAME_1] called.'); assert.equal(calis("Prepared by: Emily Carter's team", [], true, 'en').masked, "Prepared by: [NAME_1]'s team");
});
test('"Yeni başlayan X Bey", "Müşteri: X Bey" listedeki tek X\'e bağlanır ama bildirilir; aynı kişi olduğu belli olan yerde bildirilmez', () => {
  for (const [i, s] of [['Sezgin', 'Arslan'], ['Tahsin', 'Keskin'], ['Nermin', 'Topçu'], ['Fikret', 'Bektaş']]) { const G = [`${i} ${s}`];
    for (const t of [`${i} ${s} formu imzaladı. Yeni başlayan ${i} Bey henüz kart almadı.`, `${i} ${s} izinli.\nMüşteri: ${i} Bey`, `${i} ${s} izinli.\nMüşteri: ${s} Hanım`, `Kapıda ${i} Bey bekliyor.`, `${i} ${s} geldi. Kapıya gelen ${i} Hanım adres sordu.`]) { const x = calis(t, G), p = x.parts.filter(z => z.t).pop(); assert.ok(p.t.startsWith('AD_1_') , x.masked); assert.deepEqual(x.maybe.map(m => [m.text, m.ayni]), [[p.v, true]], x.masked); assert.equal(x.geri, t); }
    for (const t of [`${i} ${s} geldi. ${i} Bey aradı.`, `Merhaba ${i} Bey,\n${i} ${s} adına kayıt açtık.`, `Amir: ${i} ${s}\nNot: ${i} Bey imzayı yarın atacak.`, `Sayın ${s}, bekleriz. ${i} ${s} geldi.`]) assert.deepEqual(calis(t, G).maybe, [], t);
  }
  const r = tablo([['Ad', 'Not'], ['Sezgin Arslan', 'Müşteri: Sezgin Bey'], ['Oya Bozkurt', 'yeni gelen Oya Hanım']], { 0: { action: 'tag', label: 'AD' } }); assert.deepEqual(r.maybe.map(m => [m.text, m.ayni]), [['Sezgin', true], ['Oya', true]]);
});
