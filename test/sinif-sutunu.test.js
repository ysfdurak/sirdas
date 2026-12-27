// 27 Aralık 2026: vardiya, yıl, ay gibi sınıf ve takvim sütunları seçilince "katsayıyla ölçekle" öneriliyordu (vardiya 2 → 1,62; yıl 2025 → 1640,25).
// Beklenenler elle yazılmıştır. Öneri yalnız başlığa değil değere de bakar; gerçek ölçü (adet, tutar, süre) ölçeklenir.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const L = s => s.split(' ').map(x => x.replace(/_/g, ' '));

const SINIF = [
  ['Vardiya', '1 2 3 1 2'], ['VARDİYA', '2 1 2 1'], ['Vardiya No', '1 2 3'], ['Shift', '1 2 3 1'], ['Gece Vardiyası', '3 3 4 3'],
  ['Yıl', '2024 2025 2026 2025'], ['YIL', '2025 2025'], ['Üretim Yılı', '1998 2004 2011'], ['Mali Yıl', '2025 2026'], ['Year', '2024 2026'], ['Fiscal Year', '2025 2024'], ['Yıl', '2.025 2.026'], ['Yıl', '2025'],
  ['Ay', '1 2 3 1'], ['Sipariş Ayı', '11 12 1'], ['Month', '3 4 12'], ['Ay', '202601 202602 202512'], ['Ay (1-12)', '4 5 9'],
  ['Hafta', '51 52 1'], ['Yılın Haftası', '7 9 12'], ['Week', '40 41 43'], ['Week of Year', '40 41 43'], ['Gün', '1 15 31 7'], ['Day', '3 9 28'], ['Haftanın Günü', '1 7 3'], ['Day of Week', '1 7 3'],
  ['Saat', '8 14 23 0'], ['Sevk Saati', '9 9 17'], ['Hour', '8 14 22'], ['Çeyrek', '1 4 2'], ['Quarter', '1 2 4 4'], ['Dönem', '2024 2025'], ['Dönem', '202601 202602'],
  ['Sıra', '1 2 5 9'], ['Sıra No', '4 2 9'], ['Kat', '0 1 2 -1'], ['Raf Katı', '1 3 5'], ['Floor', '1 3 2'], ['Hat', '1 2 4 2'], ['Üretim Hattı', '3 1 3'], ['Line', '1 2 1'], ['Production Line', '4 2 4'],
  ['Koridor', '12 14 3'], ['Aisle', '12 14 3'], ['Raf', '7 3 12'], ['Rampa', '4 2 4'], ['Grup', '1 2 2']
];
const OLCU = [
  ['Adet', '1 2 3 1 2'], ['Adet', '2024 2025 1998'], ['Koli', '12 30 7'], ['Tutar', '1950 2000 2050'], ['Tutar', '1 2 2'], ['Süre', '1 2 3 2'], ['Süre (saat)', '1 2 8'], ['Süre (gün)', '3 5 12'], ['Bekleme (ay)', '1 3 2'],
  ['Vardiya Süresi', '8 7 8'], ['Vardiya Sayısı', '1 2 3 2'], ['Vardiya 1', '120 95 130'], ['Vardiya Adedi', '1 3 2'], ['Vardiya', '412 388 401'], ['Vardiya', '7,5 8 7,5'],
  ['Yıl Toplamı', '1950 2010'], ['Kıdem Yılı', '3 12 7'], ['Kıdem (yıl)', '3 12 7'], ['Yıl', '3 12 7'], ['Yıl', '1,5 2,25'], ['Ay Sonu Stok', '4 9 12'], ['Aylık Ciro', '4 9 12'], ['Ay', '14 27 90'], ['Ay', '1,5 2'],
  ['İzin Günü', '3 5 14'], ['Gecikme Günü', '1 2 9'], ['Çalışma Günü', '20 22 21'], ['Gün Sayısı', '3 5 9'], ['Vade Günü', '30 15 7'], ['Gün', '45 60 30'], ['Teslim Günü', '3 5 2'], ['Raf Ömrü (gün)', '10 20 30'],
  ['Fazla Mesai Saati', '2 4 3'], ['Çalışma Saati', '8 9 7'], ['İşçilik Saat', '3 6 4'], ['Saat', '7,5 8'], ['Saat', '45 160 38'], ['Hours', '8 9 7'], ['Days', '3 5 2'], ['Lead Time Days', '3 5 2'], ['Overtime Hour', '3 5 2'],
  ['Hat Verimi', '80 75 92'], ['Hat Hızı', '12 14 9'], ['Kat', '1,5 2'], ['Kat Sayısı', '3 5 9'], ['Kat Maliyeti', '3 5 9'], ['Raf Kapasitesi', '40 60 40'], ['Raf Sayısı', '4 6 9'], ['Sıra Uzunluğu', '4 9 6'], ['Grup Toplamı', '3 5 9'], ['Line Total', '12 40 9'], ['Line Amount', '12 40 9'], ['Shift Length', '8 9 8'], ['Stok', '1 2 2'], ['Ağırlık', '1950 2010 1998'], ['', '4 9 2'], ['Sipariş Adedi', '1 2 1']
];
test('sınıf ve takvim sütununda ölçekleme önerilmez (TR/EN)', () => { for (const [h, v] of SINIF) assert.equal(S.suggestAction(h, L(v)), 'tag', `${h}: ${v}`); });
test('gerçek ölçü ölçeklenir: başlıkta ya da değerde ölçü olduğu belliyse sınıf sayılmaz (TR/EN)', () => { for (const [h, v] of OLCU) assert.equal(S.suggestAction(h, L(v)), 'scale', `${h}: ${v}`); });
test('Excel sayı hücresi (ham değer) ve toplam satırı aynı sonucu verir; büyük sütunda da', () => {
  assert.equal(S.suggestAction('Vardiya', ['1', '2', '3', 'Toplam'], [1, 2, 3, 'Toplam']), 'tag');
  assert.equal(S.suggestAction('Yıl', ['2.025', '2.026'], [2025, 2026]), 'tag');
  const n = 20000, v = Array.from({ length: n }, (_, i) => String(1 + (i * 7) % 3)), a = Array.from({ length: n }, (_, i) => String(1 + (i * 7919) % 480));
  assert.equal(S.suggestAction('Vardiya', v), 'tag'); assert.equal(S.suggestAction('Vardiya', a), 'scale'); assert.equal(S.suggestAction('Adet', v), 'scale');
});
test('çok sütunlu tabloda öneri uygulanınca vardiya ve yıl çarpılmaz, adet ve tutar çarpılır, geri açılır', () => {
  const rows = [['Tarih', 'Vardiya', 'Yıl', 'Hat', 'Operatör', 'Adet', 'Tutar']];
  for (let i = 0; i < 300; i++) rows.push([`${String(1 + i % 28).padStart(2, '0')}.03.2026`, String(1 + i % 3), String(2024 + i % 3), String(1 + i % 4), ['Oya Bozkurt', 'Tahsin Keskin', 'Kubilay Ergin'][i % 3], String(40 + i * 3), String(1500 + i * 17)]);
  const cols = {}; rows[0].forEach((h, c) => { cols[c] = { action: S.suggestAction(h, rows.slice(1).map(r => r[c])), label: '' }; });
  assert.deepEqual(Object.values(cols).map(x => x.action), ['date', 'tag', 'tag', 'tag', 'tag', 'scale', 'scale']);
  const k = S.newKey(); k.factor = 0.81; const r = S.maskBook({ sheets: [S.makeSheet('S', rows)] }, k, { propagate: true, lang: 'tr', sheets: [{ hdr: true, include: true, cols, cells: [], holes: [] }] }), a = S.toAOA(r.sheets[0]);
  assert.match(a[2][1], /^\[VARDIYA_\d\]$/); assert.match(a[2][2], /^\[YIL_\d\]$/); assert.equal(Number(String(a[1][5]).replace(',', '.')), 32.4);
  const K = S.keyWith(k, r); assert.equal(S.restoredToText(S.restoreText(`${a[2][1]} ${a[2][2]}`, K, { lang: 'tr' }).parts), '2 2025');
});
test('JSON alanında da aynı öneri', () => {
  const f = S.structFields(JSON.stringify([{ vardiya: 1, year: 2025, adet: 4 }, { vardiya: 2, year: 2026, adet: 9 }]), 'json');
  assert.deepEqual(f.map(x => S.suggestAction(x.name, x.samples)), ['tag', 'tag', 'scale']);
});
test('sınıf sütunu not için ayırt edilir, kod sütunu sınıf sayılmaz', () => {
  assert.equal(S.classColumn('Vardiya', ['1', '2']), true); assert.equal(S.classColumn('Müşteri No', ['17', '4']), false); assert.equal(S.classColumn('Adet', ['1', '2']), false);
});
