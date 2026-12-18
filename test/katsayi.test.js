// Katsayıyı elle verme ve yeniden üretme (Aralık 2026). Kural çekirdekte (S.checkFactor, S.setFactor); site ve Excel eklentisi aynı kuralı kullanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const S = require('../src/core.js');
const kok = path.join(__dirname, '..');

test('checkFactor: geçersizleri reddeder, yuvarlakları uyarır', () => {
  assert.deepEqual(S.checkFactor('abc'), { ok: false, code: 'nan' });
  assert.equal(S.checkFactor(0.01).code, 'range');
  assert.equal(S.checkFactor(60).code, 'range');
  for (const f of [1, 0.95, '1,05']) assert.equal(S.checkFactor(f).code, 'near1', String(f));
  for (const f of [3, '3,2', 0.4, 2.5]) assert.deepEqual([S.checkFactor(f).ok, S.checkFactor(f).code], [true, 'round'], String(f));
  assert.deepEqual(S.checkFactor('2,4731'), { ok: true, code: 'ok', factor: 2.4731 });
  assert.equal(S.checkFactor(1.234567).factor, 1.2346, 'dört ondalığa yuvarlanır');
});

test('rastgele katsayı her zaman geçerli ve 1’den uzak', () => {
  for (let i = 0; i < 500; i++) { const f = S.randomFactor(); assert.ok(S.checkFactor(f).ok, String(f)); assert.equal(S.checkFactor(f).code === 'near1', false); }
});

test('setFactor: elle verilen katsayıyla maskeler ve geri açar', () => {
  const key = S.newKey();
  S.setFactor(key, '2,4731');
  const book = { sheets: [{ name: 'Satış', rows: [['Bölüm', 'Tutar'], ['Depo', '1250'], ['Satış', '980']] }] };
  const res = S.maskBook(book, key, { lang: 'tr', sheets: [{ hdr: true, include: true, cols: { 1: { action: 'scale' } }, cells: [], holes: [] }] });
  S.commit(key, res);
  const out = S.toTSV(res.sheets[0], 'tr').split('\n').map(r => r.split('\t')[1]);
  assert.equal(out[1], '3091,38', '10.000 altında iki hane daha yazılır (M63): 1250 × 2,4731 = 3091,375');
  const geri = S.restoreText(`Depo tutarı ${out[1]}`, key, { numbers: true, lang: 'tr' });
  assert.equal(S.restoredToText(geri.parts), 'Depo tutarı 1250');
});

test('setFactor: sayı ölçeklendikten sonra değiştirilemez, yeni oturumda değiştirilir', () => {
  const key = S.newKey(); key.scaled.headers.push('tutar');
  const once = key.factor;
  assert.throws(() => S.setFactor(key, 2.4731), /factor_in_use/);
  assert.throws(() => S.setFactor(key), /factor_in_use/);
  assert.equal(key.factor, once);
  const yeni = S.newKey();
  assert.throws(() => S.setFactor(yeni, 1), /factor_near1/);
  const r = S.setFactor(yeni); assert.ok(r.ok && yeni.factor !== 1);
});

test('site ve eklenti: katsayı denetimi iki dilde ve aynı adlarla', () => {
  const { STR } = require('../src/i18n.js');
  const js = readFileSync(path.join(kok, 'eklenti', 'eklenti.js'), 'utf8');
  for (const k of ['factor', 'factorSet', 'factorNew', 'factorDone', 'factorRound', 'factor_nan', 'factor_range', 'factor_near1', 'factor_in_use']) {
    for (const l of ['tr', 'en']) assert.ok(STR[l][k], `site ${l}.${k}`);
    assert.equal((js.match(new RegExp(`\\b${k}: '(?!${k}')`, 'g')) || []).length, 2, `eklenti ${k} (tr+en)`);
  }
  for (const f of ['index.html', 'en/index.html', 'eklenti/gorev.html']) {
    const h = readFileSync(path.join(kok, f), 'utf8');
    for (const id of ['factorIn', 'factorSet', 'factorNew', 'factorStatus']) assert.ok(h.includes(`id="${id}"`), `${f} #${id}`);
  }
});
