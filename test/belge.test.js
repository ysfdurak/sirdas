'use strict';
// Portföy denetimi SIR-05 (24 Aralık 2026): README "çekirdek (23), ofis (6)" diyordu, 200'den çok test vardı; proje 1.3.9 iken
// mcp/package.json 1.3.5'te kalmıştı. Sayı belgede tutulmaz, sürüm her yerde aynıdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const oku = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('sürüm her dosyada aynı: core.js, iki package.json, kilit dosyası, DURUM.md, sw.js', () => {
  const surum = JSON.parse(oku('package.json')).version, kilit = JSON.parse(oku('mcp/package-lock.json'));
  assert.deepEqual({
    cekirdek: oku('src/core.js').match(/const VERSION = '([\d.]+)'/)[1],
    mcp: JSON.parse(oku('mcp/package.json')).version,
    kilit: kilit.version, kilitKok: kilit.packages[''].version,
    durum: oku('DURUM.md').match(/\*\*Sürüm\*\* \| ([\d.]+)/)[1],
    onbellek: oku('sw.js').match(/CACHE = 'sirdas-([\d.]+)-/)[1],
  }, { cekirdek: surum, mcp: surum, kilit: surum, kilitKok: surum, durum: surum, onbellek: surum });
});

test('README test sayısı yazmaz (elle yazılan sayı eskir)', () => {
  assert.equal(oku('README.md').match(/(?:çekirdek|ofis|MCP) \(\d+\)|\d+ (?:birim |otomatik )?test\b/), null);
});

test('test klasörleri siteye yüklenmez (.assetsignore)', () => {
  const satir = oku('.assetsignore').split('\n');
  for (const k of fs.readdirSync(path.join(__dirname, '..')).filter((x) => /^tests?$/.test(x))) assert.ok(satir.includes(k), k);
});
