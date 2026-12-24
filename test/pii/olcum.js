// Kişisel veri tespitini etiketli sete karşı ölçer (test/pii-olcum.test.js ve tools/pii-olcum.mjs kullanır).
//
// Eşleşme: tahmin edilen parça aynı türde ve altın parçanın en az %80'ini kaplıyorsa "bulundu". Bir tahmin, aynı türde bir
// altın parçayla çakışıyorsa "doğru"; hiçbiriyle çakışmıyorsa yanlış alarm. Çakışan ama türü farklı tahmin ayrıca sayılır
// (ör. firma adındaki kişi adı), kesinliği düşürür.
'use strict';
const S = require('../../src/core.js');

/** Sırdaş'ın otomatik tespitiyle metindeki parçaları döndürür: [{ tur, a, b, deger }] */
function sirdasTahmin(metin) {
  const r = S.maskText(metin, S.newKey(), { auto: true });
  const out = []; let pos = 0;
  for (const p of r.parts) {
    if (typeof p === 'string') { pos += p.length; continue; }
    out.push({ tur: p.t.replace(/_\d+(?:_[A-Z]+)?$/, ''), a: pos, b: pos + p.v.length, deger: p.v });
    pos += p.v.length;
  }
  return out;
}

const kesisim = (x, y) => Math.max(0, Math.min(x.b, y.b) - Math.max(x.a, y.a));

/**
 * satirlar: set satırları; tahminEt(metin) → parçalar (ya da satır id'sine göre hazır tahminler: Map id → parçalar)
 * Dönen: { turler: { TUR: { altin, bulunan, tahmin, dogru } }, kacanlar: [...], yanlislar: [...] } kolay/zor/saha ayrı
 */
function olc(satirlar, tahminEt = sirdasTahmin) {
  const bos = () => ({ turler: {}, kacanlar: [], yanlislar: [] });
  const sonuc = { kolay: bos(), zor: bos(), saha: bos() };
  const tur = (g, t) => (g.turler[t] ||= { altin: 0, bulunan: 0, tahmin: 0, dogru: 0 });
  for (const s of satirlar) {
    const g = s.saha ? sonuc.saha : s.zor ? sonuc.zor : sonuc.kolay;
    const tahmin = typeof tahminEt === 'function' ? tahminEt(s.metin) : (tahminEt.get(s.id) || []);
    for (const e of s.etiketler) {
      tur(g, e.tur).altin++;
      const bul = tahmin.some(t => t.tur === e.tur && kesisim(t, e) >= 0.8 * (e.b - e.a));
      if (bul) tur(g, e.tur).bulunan++; else g.kacanlar.push({ id: s.id, tur: e.tur, deger: e.deger, not: s.not });
    }
    for (const t of tahmin) {
      tur(g, t.tur).tahmin++;
      if (s.etiketler.some(e => e.tur === t.tur && kesisim(t, e) > 0)) tur(g, t.tur).dogru++;
      else g.yanlislar.push({ id: s.id, tur: t.tur, deger: t.deger, not: s.not });
    }
  }
  return sonuc;
}

const oran = (a, b) => (b ? a / b : null);
function ozet(g) {
  let altin = 0, bulunan = 0, tahmin = 0, dogru = 0;
  for (const t of Object.values(g.turler)) { altin += t.altin; bulunan += t.bulunan; tahmin += t.tahmin; dogru += t.dogru; }
  return { recall: oran(bulunan, altin), kesinlik: oran(dogru, tahmin), altin, tahmin };
}

function tablo(g) {
  const yuzde = x => (x === null ? '–' : Math.round(x * 100) + '%');
  const satir = Object.entries(g.turler).sort().map(([t, v]) => `| ${t} | ${v.altin} | ${yuzde(oran(v.bulunan, v.altin))} | ${v.tahmin} | ${yuzde(oran(v.dogru, v.tahmin))} |`);
  const o = ozet(g);
  return ['| Tür | Etiket | Recall | Tahmin | Kesinlik |', '| --- | --- | --- | --- | --- |', ...satir, `| **Toplam** | ${o.altin} | ${yuzde(o.recall)} | ${o.tahmin} | ${yuzde(o.kesinlik)} |`].join('\n');
}

module.exports = { sirdasTahmin, olc, ozet, tablo, oran };
