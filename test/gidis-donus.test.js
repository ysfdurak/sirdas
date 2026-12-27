// Gidiş dönüş: maskeli çıktı hiç değiştirilmeden geri konunca kaynağın aynısı çıkmalıdır (CSV, yapıştırılan tablo, JSON; Excel ve Word: mcp/ofis.test.mjs).
// İkinci bölüm yapay zekâ yanıtı matrisi: açılmış bir adın yanında hâlâ ölçekli duran hiçbir tutar listelenmeden kalamaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');

const OPT = { numbers: true, dates: true, lang: 'tr' }, FACTORS = [2.4731, 0.7312, 3.17, 0.4127];
const newKey = (factor, shift = 147) => Object.assign(S.newKey(), { factor, dayShift: shift });
const rulesOf = o => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, { action: a }]));
function maskRows(rows, cols, factor, lang = 'tr', opt = {}) {
  const key = newKey(factor), r = S.maskBook({ sheets: [S.makeSheet('T', rows)] }, key, { sheets: [{ hdr: true, cols: rulesOf(cols) }], propagate: true, lang, ...opt });
  S.commit(key, r); assert.equal(r.leaks.total, 0); return { key, r, out: S.toAOA(r.sheets[0]) };
}
const open = (text, key, o) => { const r = S.restoreText(text, key, { ...OPT, ...o }); return { ...r, text: S.restoredToText(r.parts) }; };
const csv = rows => rows.map(r => r.map(c => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');

// Virgüllü CSV'de tek başına duran sayının yazımı ("1,200.50" ya da 1200.50) değil değeri karşılaştırılır; metin harfi harfine.
const hucre = (t, lang) => S.parseTable(t).map(r => r.map(c => { const p = /^[^\p{L}]*$/u.test(c) && !/^0\d|\d{2}\.\d{2}\.\d{4}|\d-\d/.test(c) && S.parseNumber(c, lang); return p ? p.n : c; }));

const FIRMA = [
  ['Müşteri', 'Telefon', 'Tutar', 'Vade', 'Adet', 'Not'],
  ['Selin Arıkan', '0544 765 43 21', '96.400,50', '17.11.2025', '12', 'Arıkan, Selin 96.400,50 TL ödeyecek; 0090 544 765 43 21'],
  ['Öz Gıda A.Ş.', '0212 555 01 02', '(51.300,00)', '01.12.2025', '230', '17 Kasım 2025 sonrası, ilk 3 ay; ÖZ GIDA'],
  ['Kaan Uslu', '0533 000 11 22', '₺7.750', '15.12.2025', '7', '2026 yılı, 3. kat "köşe"'],
  ['Derya Çınar Öz', '0535 222 33 44', '1.250.000', '05.01.2026', '40', '1,25 milyon TL'],
  ['Toplam', '', '1.302.850,50', '', '289', '']
];
const TABLOLAR = {
  'tablo 1: ad, tutar, tarih, notta başka yazılışlar': [FIRMA, { 0: 'tag', 1: 'tag', 2: 'scale', 3: 'date' }],
  'tablo 2: etiketlenen tutar ve IBAN': [[['IBAN', 'Bedel', 'Açıklama'], ['TR330006100519786457841326', '412.345,50 TL', '330006100519786457841326 no’lu hesap, 412.345,50'], ['TR470006200000100006299999', '3.500 TL', 'TR47 0006 2000 0010 0006 2999 99 için 3500 TL']], { 0: 'tag', 1: 'tag' }],
  'tablo 3: İngilizce, ondalık nokta, tarih': [[['Client', 'Amount', 'Due', 'Note'], ['Blue Bridge', '1,200.50', '2026-03-02', 'March 2, 2026 for BLUE BRIDGE, first 3 months'], ['Iron "X" Road', '88.25', '2026-04-18', 'paid 88.25 USD; 2 items']], { 0: 'tag', 1: 'scale', 2: 'date' }, 'en'],
  'tablo 4: boş hücre, virgüllü ad, tırnak': [[['Ad', 'Tutar', 'Not'], ['Öztürk, Mehmet', '12500', ''], ['', '80000', 'Öztürk, Mehmet ile "ortak"'], ['Ay "K" Yapı', '', 'Ay "K" Yapı, 12500 TL']], { 0: 'tag', 1: 'scale' }]
};
for (const [ad, [rows, cols, lang = 'tr']] of Object.entries(TABLOLAR)) test('gidiş dönüş, ' + ad + ' (yapıştırma, ; ve virgüllü CSV)', () => {
  for (const f of FACTORS) {
    const { key, out, r } = maskRows(rows, cols, f, lang), o = { lang };
    assert.equal(open(S.toTSV(r.sheets[0], lang, rows), key, o).text, rows.map(x => x.join('\t')).join('\n'), 'yapıştırma ' + f);
    assert.deepEqual(hucre(open(csv(out), key, o).text, lang), hucre(csv(rows), lang), 'virgüllü ' + f);
    const b = S.parseTable(open(S.toCSV(r.sheets[0], lang), key, o).text); assert.deepEqual(b.map(x => x.map(c => c.trim())), rows, 'noktalı virgüllü ' + f);
  }
});

const JSONLAR = {
  'json 1: null, true, false, iç içe': [{ siparisler: [{ musteri: 'Selin Arıkan', tutar: 96400.5, tarih: '2025-11-17', aktif: true, not: null, adres: { il: 'İzmir', kat: 3 } }, { musteri: 'Öz Gıda', tutar: 51300, tarih: '2025-12-01', aktif: false, not: 'Selin Arıkan 96.400,50 TL', adres: null }], toplam: 147700.5, bitti: false }, { 'siparisler[].musteri': 'tag', 'siparisler[].tutar': 'scale', 'siparisler[].tarih': 'date', toplam: 'scale' }],
  'json 2: boş dizi, boş nesne, boş metin': [{ ad: 'Mavi Köprü', liste: [], ic: {}, bos: '', dizi: [null, true, 'Mavi Köprü', 0, 12.5, ['Mavi Köprü', null]], tutar: 0 }, { ad: 'tag', tutar: 'scale' }],
  'json 3: kökte dizi, kaçışlı ad': [[{ ad: 'Ay "K" \\ Yapı', v: 1.1, ok: null }, { ad: 'Demir\tYol', v: -7750.25, ok: true }, null, 5], { '[].ad': 'tag', '[].v': 'scale' }]
};
for (const [ad, [veri, rules]] of Object.entries(JSONLAR)) test('gidiş dönüş, ' + ad + ' (dosya ve yapıştırma)', () => {
  for (const f of FACTORS) for (const indent of [0, 2]) {
    const src = JSON.stringify(veri, null, indent), key = newKey(f), m = S.maskStruct(src, 'json', key, { rules: rulesOf(rules), propagate: true }); S.commit(key, m);
    assert.equal(m.leaks.total, 0); assert.ok(m.stats.hidden > 0); for (const x of ['Arıkan', 'Köprü', 'Yapı', '96400.5', '51300']) assert.ok(!m.masked.includes(x), x);
    assert.equal(S.restoreStruct(m.masked, 'json', key, OPT).text, src, 'dosya ' + f); assert.equal(open(m.masked, key).text, src, 'yapıştırma ' + f);
  }
});

test('P1: JSON’da tek bir true, false ya da null maskelemeyi durdurmaz (her konumda, jsonl dahil)', () => {
  for (const v of ['true', 'false', 'null']) for (const t of [`{"ad":"Selin Arıkan","x":${v}}`, `{"ad":"Selin Arıkan","a":{"b":[${v},{"c":${v}}]}}`, `{"x":[${v}],"ad":"Selin Arıkan"}`]) {
    const key = S.newKey(), m = S.maskStruct(t, 'json', key, { rules: { ad: { action: 'tag' } } }); assert.equal(m.masked, t.replace('Selin Arıkan', '[AD_1]'));
  }
  assert.equal(S.maskStruct('{"ad":"A B","x":null}\n{"ad":"C D","x":true}\n', 'jsonl', S.newKey(), { rules: { '[].ad': { action: 'tag' } } }).masked, '{"ad":"[AD_1]","x":null}\n{"ad":"[AD_2]","x":true}\n');
});

test('gidiş dönüş, düz metin: aynı telefonun üç yazılışı tek etiket alır, her biri kendi haliyle döner', () => {
  const t = 'Ara: 0532 123 45 67. Yurt dışından +90 532 123 45 67 ya da 0090 532 123 45 67 çevir. Mehmet Öztürk, 10 Mart 2026.', key = S.newKey(), m = S.maskText(t, key, { auto: true }); S.commit(key, m);
  assert.equal((m.masked.match(/\[TEL_1\]/g) || []).length, 3); assert.equal(open(m.masked, key).text, t);
  assert.equal(open('Numara [TEL_1]', key).text, 'Numara 0532 123 45 67', 'cümle değişmişse değerin kendisi');
});

/* ---------- yapay zekâ yanıtı matrisi ---------- */
const PROJE = [['Proje', 'Tutar', 'Adet'], ['Yeşil Vadi', '96400', '12'], ['Ak Tepe', '51300', '230'], ['Ova', '7750', '7'], ['Kuzey Hattı', '128900', '40']];
const HEADS = ['KDV', 'KDV %20', '%20 KDV', 'Yüzde 20 KDV', 'Artış %10', 'İndirim %5 sonrası', 'Pay', 'Pay (TL)', 'Payı', 'Pay Tutarı', 'Oran Farkı', 'Marj', 'Adet Başına', 'Kişi Başı', 'Gün Başına', 'Hedef', 'Sıra Tutarı', 'X', '', 'Share (USD)', '+10%', 'Per unit', 'Katkı', 'Yıl Sonu', '2027'];
// Gerçek değerlerden hesap: yapay zekâ bunu maskeli tutarla yapar, doğru sonuç gerçek tutarla olandır.
const HESAP = { 'oran 0,2': t => t * 0.2, 'oran 0,0317': t => t * 0.0317, 'adede bölünmüş': (t, a) => t / a, '1/12': t => t / 12, 'sabit eklenmiş': t => t * 1.2 + 5000, 'düzensiz': (t, a, i) => t * [0.31, 0.07, 0.55, 0.12][i] };
const trn = n => String(Math.round(n * 100) / 100).replace('.', ',');
const BICIM = {
  markdown: (h, b) => [h, h.map(() => '---'), ...b].map(r => '| ' + r.map(c => (typeof c === 'number' ? trn(c) : c)).join(' | ') + ' |').join('\n'),
  sekme: (h, b) => [h, ...b].map(r => r.map(c => (typeof c === 'number' ? trn(c) : c)).join('\t')).join('\n'),
  csv: (h, b) => [h, ...b].map(r => r.map(c => (typeof c === 'number' ? String(Math.round(c * 100) / 100) : c)).join(',')).join('\n'),
  'csv + not': (h, b) => [[...h, 'Not'], ...b.map((r, i) => [...r, ['ilk 3 ay', '2. faz; sonra', '[PROJE_1] ile', '"3, 4 ve 5"'][i % 4]])].map(r => r.map(c => (typeof c === 'number' ? String(Math.round(c * 100) / 100) : c)).join(',')).join('\n'),
  json: (h, b) => JSON.stringify(b.map(r => Object.fromEntries(h.map((x, i) => [x || 'ek', typeof r[i] === 'number' ? Math.round(r[i] * 100) / 100 : r[i]]))))
};
/** Yanıttaki eklenen değerlerin sonucu: [{ gönderilen, gerçek, çıkan, listeli }] */
function matris(rowsN, adet, P = PROJE) {
  const sorun = []; let n = 0, cevrilen = 0;
  for (const f of FACTORS) {
    const { key, out } = maskRows(P, { 0: 'tag', 1: 'scale' }, f), m = out.slice(1, 1 + rowsN).map(r => [r[0], Number(r[1].replace(',', '.')), Number(r[2])]), g = P.slice(1, 1 + rowsN).map(r => [Number(r[1]), Number(r[2])]);
    for (const h of HEADS) for (const [hn, fn] of Object.entries(HESAP)) for (const [bn, yaz] of Object.entries(BICIM)) {
      const ek = m.map((r, i) => fn(r[1], r[2], i)), gercek = g.map((r, i) => fn(r[0], r[1], i)), text = yaz(['Proje', 'Tutar', ...(adet ? ['Adet'] : []), h], m.map((r, i) => [r[0], r[1], ...(adet ? [r[2]] : []), ek[i]])), r = open(text, key);
      const list = new Set(r.unsure.map(u => Number(String(u.from).replace(',', '.'))));
      ek.forEach((x, i) => {
        const x2 = Math.round(x * 100) / 100; n++;
        const part = r.parts.filter(p => typeof p !== 'string' && p.num && Math.abs(Number(p.from.replace(',', '.')) - x2) < 1e-6), conv = part.some(p => p.on && Math.abs(Number(p.to.replace(',', '.')) - gercek[i]) <= Math.max(0.02, Math.abs(gercek[i]) * 2e-3));
        if (conv) cevrilen++; else if (!list.has(x2) && !(P !== PROJE && (x2 <= 1 || (x2 < 100 && Number.isInteger(x2))))) sorun.push(`${f} · ${h || '(boş)'} · ${hn} · ${bn}: ${x2}`);
      });
      for (let i = 0; i < rowsN; i++) assert.ok(r.text.includes(P[i + 1][0]) && r.text.includes(P[i + 1][1]), `ad ve tutar açılır: ${h} ${hn} ${bn}\n${r.text}`);
      assert.ok(r.text.includes(h === '2027' ? '2027' : 'Proje'), 'başlık değişmez: ' + r.text);
    }
  }
  return { sorun, n, cevrilen };
}
test('yanıt matrisi: eklenen sütun hangi başlıkla, hesapla ve biçimde gelirse gelsin ya çevrilir ya listelenir', () => {
  for (const [rowsN, adet] of [[4, true], [4, false], [2, true], [1, true]]) { const { sorun, n, cevrilen } = matris(rowsN, adet); assert.deepEqual(sorun.slice(0, 20), [], `${sorun.length}/${n}`); if (rowsN === 4 && adet) assert.ok(cevrilen >= n * 0.6, `kanıt varken (altı hesabın dördü satırlardan bulunur) çoğu çevrilir: ${cevrilen}/${n}`); }
  // Küçük tutarlar: 100'den küçük tam sayı (sıra, gün sayısı) ve 1'den küçük oran bilerek sorulmaz.
  for (const n of [4, 1]) assert.deepEqual(matris(n, true, [['Proje', 'Tutar', 'Adet'], ['Yeşil Vadi', '377', '154'], ['Ak Tepe', '1018', '87'], ['Ova', '778', '45'], ['Kuzey Hattı', '1044', '190']]).sorun.slice(0, 20), []);
});

test('yanıt matrisi: düz metinde açılan adın yanındaki tutar ya çevrilir ya listelenir', () => {
  for (const f of FACTORS) {
    const { key, out } = maskRows(PROJE, { 0: 'tag', 1: 'scale' }, f), v = out.slice(1).map(r => Number(r[1].replace(',', '.')));
    for (const x of [v[0] * 0.2, v[1] / 3, v[0] + v[3], 2047, 2031, v[2] / 7]) for (const t of [n => `[PROJE_1]: ${n}`, n => `[PROJE_1] = ${n} TL`, n => `- [PROJE_2] için KDV ${n}`, n => `[PROJE_3] → ${n}`, n => `[PROJE_1]: ${n} adet başına`, n => `[PROJE_1] toplam ${n} TL (2 kişi)`]) {
      const s = trn(x), r = open(t(s), key), p = r.parts.find(q => typeof q !== 'string' && q.num && q.from === s); assert.ok(p && (p.on || p.unsure), `${f}: ${t(s)} → ${r.text}`);
    }
  }
});

test('yanıt matrisi, yanlış alarm: pay, sıra, yıl, adet, gün, kod ve yüzde sütunu ne çevrilir ne listelenir', () => {
  for (const f of FACTORS) for (const yaz of Object.values(BICIM)) {
    const { key, out } = maskRows(PROJE, { 0: 'tag', 1: 'scale' }, f), v = out.slice(1).map(r => Number(r[1].replace(',', '.'))), T = v.reduce((a, b) => a + b, 0);
    for (const [h, l] of [['Pay', v.map(x => Math.round(x / T * 1e4) / 1e4)], ['Pay (%)', v.map(x => Math.round(x / T * 1e3) / 10)], ['Pay', v.map(x => Math.round(x / T * 1e3) / 10)], ['Sıra', [2, 3, 4, 1]], ['Yıl', [2024, 2025, 2026, 2026]], ['Adet', [12, 230, 7, 40]], ['Gün', [120, 95, 14, 210]], ['Fatura No', [10245, 10246, 10247, 10248]], ['Marj %', [12.5, 18.25, 7, 33]], ['Endeks', v.map(x => Math.round(x / v[2] * 1e3) / 10)]]) {
      const r = open(yaz(['Proje', 'Tutar', h], out.slice(1).map((x, i) => [x[0], v[i], l[i]])), key);
      assert.deepEqual(r.unsure.map(u => u.from), [], `${f} ${h}`); assert.equal(r.parts.filter(p => typeof p !== 'string' && p.num && p.on).length, 4, `${f} ${h}`);
    }
  }
});

test('N6, N7, P2: üç sözcüklü adın her sırası, bitişik yazılmış tarih ve ülke kodsuz IBAN gizlenir ya da listelenir', () => {
  const bak = (v, t, action = 'tag', other = 'Sabit Değer') => maskRows([['Alan', 'Not'], [v, t], [other, 'z']], { 0: action }, 2), hid = x => !/^x .* y$/.test(x.out[1][1].replace(/\[[A-Z_]+_\d+\]/, '#').replace('#', '')) || /\[/.test(x.out[1][1]);
  for (const t of ['Çınar Öz Derya', 'Derya Öz', 'Derya Ç. Öz', 'Derya Ç Öz', 'Öz, Derya Çınar', 'Öz Çınar Derya']) { const m = bak('Derya Çınar Öz', `x ${t} y`); assert.ok(hid(m) || m.r.near.total === 1, t); }
  for (const t of ['17112025', '251117', '171125', '20251117', '2025 Kasım 17', '11172025']) { const m = bak('17.11.2025', `x ${t} y`, 'date', '04.04.2028'); assert.ok(hid(m) || m.r.near.total === 1, t); if (hid(m)) assert.equal(open(m.out[1][1], m.key).text, `x ${t} y`); }
  for (const t of ['330006100519786457841326', '33 0006 1005 1978 6457 8413 26']) { const m = bak('TR330006100519786457841326', `x ${t} y`); assert.match(m.out[1][1], /^x \[ALAN_1\] y$/); assert.equal(open(m.out[1][1], m.key).text, `x ${t} y`); }
  for (const t of ['251118 nolu', '251117 TL', 'kod 17112026']) { assert.equal(bak('Derya Çınar Öz', t).r.near.total, 0, t); assert.equal(bak('17.11.2025', t, 'date', '04.04.2028').r.near.total, 0, t); }
  // 27 Aralık 2026 (sirdas-tesvik-01): gizlenen adın tek sözcüğü açıkta kalıyorsa artık sessiz geçilmez, "adın bir parçası" diye yeriyle bildirilir; gizlenmez.
  for (const t of ['Derya geldi', 'Çınar ağacı', 'derya öz']) { const m = bak('Derya Çınar Öz', t); assert.equal(m.out[1][1], t, t); assert.deepEqual(m.r.near.list.map(x => x.kind), ['piece'], t); assert.equal(bak('17.11.2025', t, 'date', '04.04.2028').r.near.total, 0, t); }
});

test('yazılış kaydı: aynı yerde iki ayrı yazılış görülürse tahmin edilmez; anahtarla taşınır', async () => {
  const { key, out } = maskRows([['Tarih', 'Not'], ['17.11.2025', '17 Kasım 2025'], ['04.04.2028', '17/11/2025'], ['05.05.2028', 'son: 17 Kasım 2025 günü']], { 0: 'tag' }, 2);
  const k2 = await S.decryptKey(JSON.parse(JSON.stringify(await S.encryptKey(key, 'parola12345'))), 'parola12345');
  assert.deepEqual(out.slice(1).map(r => r[1]), ['[TARIH_1]', '[TARIH_1]', 'son: [TARIH_1] günü']);
  assert.deepEqual(out.slice(1).map(r => open(r[1], k2).text), ['17.11.2025', '17.11.2025', 'son: 17 Kasım 2025 günü']);
  assert.ok(Object.values(key.entries).every(e => e.token !== 'TARIH_1' || e.value === '17.11.2025'));
});

test('20.000 satırlık yanıt tablosu eklenen sütunla birlikte makul sürede açılır', () => {
  const rows = [['Ad', 'Tutar', 'KDV %20']]; for (let i = 0; i < 20000; i++) rows.push([`Firma ${i} A.Ş.`, String(1000 + i * 37), '']);
  const { key, out } = maskRows(rows, { 0: 'tag', 1: 'scale' }, 2.4731), t = out.map((r, i) => [r[0], r[1], i ? trn(Number(r[1].replace(',', '.')) * 0.2) : r[2]].join('\t')).join('\n'), t0 = Date.now(), r = open(t, key);
  assert.ok(Date.now() - t0 < 20000); assert.match(r.text.split('\n')[101], /^Firma 100 A\.Ş\.\t4700\t940(?:,0\d)?$/); assert.equal(r.unsure.length, 0);
});
