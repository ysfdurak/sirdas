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

test('ölçüm seti dolu ve iki zorlukta da satır var', () => {
  assert.ok(satirlar.length >= 100);
  assert.ok(satirlar.some(s => s.zor) && satirlar.some(s => !s.zor));
});

test('kolay biçimler: her türde recall ≥ %95, toplam kesinlik ≥ %98', () => {
  for (const [tur, v] of Object.entries(sonuc.kolay.turler)) {
    if (!v.altin) continue;
    assert.ok(oran(v.bulunan, v.altin) >= 0.95, `${tur}: ${v.bulunan}/${v.altin} bulundu; kaçanlar: ${JSON.stringify(sonuc.kolay.kacanlar.filter(k => k.tur === tur))}`);
  }
  assert.ok(ozet(sonuc.kolay).kesinlik >= 0.98, 'yanlış alarmlar: ' + JSON.stringify(sonuc.kolay.yanlislar));
});

test('zor biçimler: toplam recall ≥ %75, kesinlik ≥ %95 (bilinen sınırlar docs/PII_OLCUM.md)', () => {
  const o = ozet(sonuc.zor);
  assert.ok(o.recall >= 0.75, `zor recall ${o.recall}; kaçanlar: ${JSON.stringify(sonuc.zor.kacanlar)}`);
  assert.ok(o.kesinlik >= 0.95, 'yanlış alarmlar: ' + JSON.stringify(sonuc.zor.yanlislar));
});

test('kişisel veri olmayan satırlarda hiçbir şey işaretlenmez', () => {
  const olumsuz = new Set(satirlar.filter(s => !s.etiketler.length).map(s => s.id));
  assert.ok(olumsuz.size >= 10);
  const yanlis = [...sonuc.kolay.yanlislar, ...sonuc.zor.yanlislar].filter(y => olumsuz.has(y.id));
  assert.deepEqual(yanlis, []);
});
