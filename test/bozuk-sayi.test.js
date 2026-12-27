// 27 Aralık 2026: karışık ayraçlı sayı ("22 123’555", boşluğu dar boşluk) okunamayınca bütün maskeleme çöküyordu.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const BOS = [' ', '\u00a0', '\u2009', '\u202f'], KES = ["'", '’'];
const CFG = cols => ({ auto: true, propagate: true, lang: 'tr', sheets: [{ hdr: true, include: true, cols, cells: [], holes: [] }] });
/** Metin, Word, tablo (etiket ve katsayı), JSON ve geri açma: hepsi hatasız döner, geri açılan metin girdiyle aynıdır. */
function kos(t, lang = 'tr', rnd = 0) {
  const k = S.newKey(), m = S.maskText(t, k, { lang, auto: true, cats: rnd % 2 ? ['AD', 'TUTAR', 'TARIH', 'TEL', 'IBAN'] : undefined, manual: rnd % 3 ? [] : [{ term: 'Ayşe Kaya', label: 'AD' }] });
  assert.equal(m.parts.map(p => (typeof p === 'string' ? p : p.v)).join(''), t); S.restoreText(m.masked, S.keyWith(k, m), { lang, numbers: true, dates: true });
  if (rnd % 5 === 0) { S.maskTexts([t, 'Ayşe Kaya'], S.newKey(), { lang, auto: true }); const k2 = S.newKey(), r = S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Tutar', 'Not'], ['Ayşe Kaya', t, t]])] }, k2, CFG({ 0: { action: 'tag' }, 1: { action: ['scale', 'bucket', 'date', 'tag'][rnd % 4] } })); S.commit(k2, r); const a = S.toAOA(r.sheets[0]); S.restoreText(a[1].join('\t'), k2, { lang, numbers: true, dates: true });
    S.maskStruct(JSON.stringify([{ ad: 'Ayşe Kaya', tutar: t, not: t }]), 'json', S.newKey(), { auto: true, propagate: true, lang, rules: { '[].ad': { action: 'tag' }, '[].tutar': { action: rnd % 2 ? 'scale' : 'bucket' } } }); }
  return m;
}
test('karışık ayraçlı sayı maskelemeyi çökertmez', () => {
  for (const b of BOS) for (const c of BOS) for (const q of [...KES, ...BOS]) for (const son of ['', ' TL', ' kg', '%', '.', ',5']) for (const t of [`22${b}123${q}555${son}`, `Ayşe Kaya 1${c}234${b}567${q}890${son} ödedi`]) kos(t);
});
test('karışık ayraçlı tutar, tutar gizleme açıkken açık kalmaz', () => {
  for (const b of BOS) for (const q of KES) { const m = S.maskText(`Ödeme 22${b}123${q}555 TL yapıldı`, S.newKey(), { lang: 'tr', auto: true, cats: ['TUTAR'] }); assert.doesNotMatch(m.masked, /22|123|555/, JSON.stringify(m.masked)); }
});
test('20.000 rastgele sayı, ayraç ve kesme işaretli metinde çökme yok', () => {
  let z = 20261227; const R = () => { z = (z + 0x6D2B79F5) | 0; let q = Math.imul(z ^ z >>> 15, 1 | z); q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; }, sec = l => l[Math.floor(R() * l.length)];
  const AY = [...BOS, ...BOS, ...KES, ...KES, '.', ',', '.', ',', '-', '–', '/', ':', '%', '‘', '`', '´', '\u200b', '\u00ad', '\t', '\n', '+', '(', ')', '_', '·', '٫', '٬'], SOZ = ['TL', '₺', '$', '€', 'USD', 'bin', 'milyon', 'M', 'k', 'kg', 'Ayşe Kaya', 'No', 'E', 'e5', '[AD_1]', 'Mart', '٣', '½', '１２', '∞'];
  for (let n = 0; n < 20000; n++) { let t = ''; for (let i = 0, u = 2 + Math.floor(R() * 9); i < u; i++) t += (R() < .8 ? String(Math.floor(R() * 10 ** Math.ceil(R() * 5))).slice(0, 5) : sec(SOZ)) + sec(AY); try { kos(t, n % 4 ? 'tr' : 'en', n); } catch (e) { assert.fail(`${JSON.stringify(t)}: ${e.stack.split('\n').slice(0, 3).join(' ')}`); } }
});
test('bir parça hata verirse yalnız o parça bütünüyle gizlenir, metnin geri kalanı maskelenir', () => {
  const asil = String.prototype.matchAll, bozuk = (fn, uyar = x => x.includes('PATLA')) => { String.prototype.matchAll = function (r) { if (uyar(String(this))) throw new Error('deneme'); return asil.call(this, r); }; try { return fn(); } finally { String.prototype.matchAll = asil; } }, man = [{ term: 'Oya Bozkurt', label: 'AD' }];
  const t = 'Oya Bozkurt geldi.\n  PATLA  gizli kalmalı 42\nDün Oya Bozkurt aradı.', k = S.newKey(), m = bozuk(() => S.maskText(t, k, { lang: 'tr', auto: true, manual: man }));
  assert.match(m.masked, /^\[AD_\d+\] geldi\.\n\s*\[[A-Z]+_\d+\]\s*\nDün \[AD_\d+\] aradı\.$/); assert.equal(S.restoredToText(S.restoreText(m.masked, S.keyWith(k, m), { lang: 'tr' }).parts), t);
  const w = bozuk(() => S.maskTexts(t.split('\n'), S.newKey(), { lang: 'tr', auto: true, manual: man })).parts.map(S.partsToText); assert.doesNotMatch(w.join('\n'), /PATLA|42|Bozkurt/); assert.match(w[2], /^Dün \[AD_\d+\] aradı\.$/);
  const a = S.toAOA(bozuk(() => S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Not'], ['Oya Bozkurt', 'PATLA 42'], ['Can Uslu', 'Oya Bozkurt aradı']])] }, S.newKey(), CFG({ 0: { action: 'tag' } }))).sheets[0]); assert.doesNotMatch(JSON.stringify(a), /PATLA|42|Bozkurt/); assert.match(a[2][1], /\] aradı$/);
  const j = bozuk(() => S.maskStruct(JSON.stringify([{ ad: 'Oya Bozkurt', not: 'PATLA 42' }, { ad: 'Can Uslu', not: 'Oya Bozkurt aradı' }]), 'json', S.newKey(), { auto: true, propagate: true, lang: 'tr', rules: { '[].ad': { action: 'tag' } } }), x => x === 'PATLA 42').masked; assert.doesNotMatch(j, /PATLA|42|Bozkurt/); assert.match(j, /\] aradı"/);
});
