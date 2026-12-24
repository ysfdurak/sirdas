// Kişisel veri tespiti: Türkçe ölçüm seti (test/pii/tr-pii.jsonl) üzerinde recall ve kesinlik eşikleri.
// Set: node test/pii/uret.mjs ile sabit tohumdan üretilir. Tablo: node tools/pii-olcum.mjs (docs/PII_OLCUM.md).
// Eşik düşerse kural bozulmuştur; kural iyileşip sonuç yükselirse eşiği ve docs/PII_OLCUM.md tablosunu güncelle.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { olc, ozet, oran } = require('./pii/olcum.js');

const satirlar = fs.readFileSync(path.join(__dirname, 'pii', 'tr-pii.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const sonuc = olc(satirlar);

test('ölçüm seti dolu, üç grupta da satır var', () => {
  assert.ok(satirlar.length >= 100);
  assert.ok(satirlar.some(s => s.zor) && satirlar.some(s => !s.zor));
  assert.ok(satirlar.filter(s => s.saha).length >= 80);
});

test('kolay biçimler: her türde recall ≥ %95, toplam kesinlik ≥ %98', () => {
  for (const [tur, v] of Object.entries(sonuc.kolay.turler)) {
    if (!v.altin) continue;
    assert.ok(oran(v.bulunan, v.altin) >= 0.95, `${tur}: ${v.bulunan}/${v.altin} bulundu; kaçanlar: ${JSON.stringify(sonuc.kolay.kacanlar.filter(k => k.tur === tur))}`);
  }
  assert.ok(ozet(sonuc.kolay).kesinlik >= 0.98, 'yanlış alarmlar: ' + JSON.stringify(sonuc.kolay.yanlislar));
});

test('zor biçimler: toplam recall ≥ %85, kesinlik ≥ %95 (bilinen sınırlar docs/PII_OLCUM.md)', () => {
  const o = ozet(sonuc.zor);
  assert.ok(o.recall >= 0.85, `zor recall ${o.recall}; kaçanlar: ${JSON.stringify(sonuc.zor.kacanlar)}`);
  assert.ok(o.kesinlik >= 0.95, 'yanlış alarmlar: ' + JSON.stringify(sonuc.zor.yanlislar));
});

// SIR-03: "kalıplı biçimlerin hepsini yakalar" sayısı kuralın tanıdığı biçimlerden geliyordu. Saha ayrı ölçülür ve README'de yazar.
test('saha yazılışları: toplam recall ≥ %84, kesinlik ≥ %95', () => {
  const o = ozet(sonuc.saha);
  assert.ok(o.recall >= 0.84, `saha recall ${o.recall}; kaçanlar: ${JSON.stringify(sonuc.saha.kacanlar)}`);
  assert.ok(o.kesinlik >= 0.95, 'yanlış alarmlar: ' + JSON.stringify(sonuc.saha.yanlislar));
});

test('README ve PII_OLCUM.md üç oranı ölçüldüğü gibi yazar; "hepsini yakalar" demez', () => {
  const kok = path.join(__dirname, '..'), readme = fs.readFileSync(path.join(kok, 'README.md'), 'utf8'), belge = fs.readFileSync(path.join(kok, 'docs', 'PII_OLCUM.md'), 'utf8');
  const y = g => Math.round(ozet(sonuc[g]).recall * 100);
  assert.ok(readme.includes(`hedeflediği biçimler %${y('kolay')}, zor biçimler %${y('zor')}, insanların formda ve mesajda yazdığı gibi yazılmış biçimler %${y('saha')}.`), `ölçülen: ${y('kolay')}/${y('zor')}/${y('saha')}`);
  assert.doesNotMatch(readme, /biçimlerin hepsini/);
  const son = belge.slice(belge.indexOf('## Sonuç ('), belge.indexOf('## Önceki sonuç'));
  for (const [ad, g] of [['Kolay', 'kolay'], ['Zor', 'zor'], ['Saha', 'saha']]) assert.match(son, new RegExp(`\\| ${ad} \\| ${ozet(sonuc[g]).altin} \\| %${y(g)} \\|`), ad);
});

test('kişisel veri olmayan satırlarda hiçbir şey işaretlenmez', () => {
  const olumsuz = new Set(satirlar.filter(s => !s.etiketler.length).map(s => s.id));
  assert.ok(olumsuz.size >= 10);
  const yanlis = [...sonuc.kolay.yanlislar, ...sonuc.zor.yanlislar, ...sonuc.saha.yanlislar].filter(y => olumsuz.has(y.id));
  assert.deepEqual(yanlis, []);
});
