// Ortak içe aktarma paketinin (src/ice-aktarma.mjs) klasik betik eşini üretir: src/ice-aktarma.js.
//
// Neden: Paket ES modülüdür (export). Sırdaş'ın çekirdeği ise klasik betiktir ve beş yerde eşzamanlı yüklenir: sayfada
// <script src>, Worker'da importScripts, Excel eklentisinde <script src>, claude.ai sayfasında gömülü <script>, Node'da
// require. Bunların hiçbiri modülü doğrudan yükleyemez (klasik Worker ve gömülü sayfa hiç, sayfa ancak ertelenmiş olarak).
// Bu yüzden paketin kopyası olduğu gibi kalır (esitle.sh, haftalık taramanın kopya-sapma kuralı onu kaynakla karşılaştırır)
// ve bu betik yalnız "export " sözcüklerini kaldırıp gövdeyi core.js ile aynı UMD sarmalına alır; kod satırı değişmez.
// test/ice-aktarma.test.js üretilen dosyanın kopyayla eşit olduğunu denetler; build.mjs her derlemede yeniden üretir.
//
// Kullanım: node tools/ice-aktarma-uret.mjs   (paketi güncelledikten sonra: esitle.sh … src/ice-aktarma.mjs, sonra bu)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url).pathname;
export const KAYNAK = 'src/ice-aktarma.mjs', HEDEF = 'src/ice-aktarma.js';

/** Modül metninden klasik betik (tarayıcıda `IceAktarma`, Node'da `require('./ice-aktarma.js')`). */
export function uret(mjs) {
  const adlar = [...mjs.matchAll(/^export (?:const|function|class) ([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
  if (!adlar.length) throw new Error('ice-aktarma.mjs içinde export bulunamadı');
  const govde = mjs.replace(/^export (const|function|class) /gm, '$1 ');
  if (/^\s*export\b/m.test(govde) || /^\s*import\b/m.test(govde)) throw new Error('ice-aktarma.mjs beklenmeyen export/import biçimi içeriyor; üreticiyi güncelle');
  return `/* ÜRETİLMİŞ DOSYA, elle değiştirme. ${KAYNAK} (ortak içe aktarma paketinin kopyası) → node tools/ice-aktarma-uret.mjs
 * Tarayıcıda \`IceAktarma\`, Node'da \`require('./ice-aktarma.js')\`. Kod satırları kopyayla aynıdır; yalnız "export" kaldırıldı. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.IceAktarma = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';
${govde.trimEnd()}

return { ${adlar.join(', ')} };
});
`;
}

export function yaz() {
  const cikti = uret(readFileSync(root + KAYNAK, 'utf8'));
  writeFileSync(root + HEDEF, cikti);
  return cikti;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) { yaz(); console.log(`${HEDEF} üretildi (${KAYNAK}).`); }
