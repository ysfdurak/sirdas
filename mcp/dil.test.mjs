// SIR-04 (24 Aralık 2026): SIRDAS_DIL=en iken MCP'nin yapay zekâya yazdığı hiçbir ileti Türkçe çıkmaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const TURKCE = /[çğıöşüÇĞİÖŞÜ]|\b(zaten|yazmak|okunamıyor)\b/;
const sade = s => s.replace(/Sırdaş/g, 'Sirdas').replace(/“[^”]*”/g, '“”'); // ürün adı ve tırnak içindeki alan/başlık adları

async function sunucu(env, is) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'sirdas-dil-')), dir = path.join(tmp, 'd'), ev = path.join(tmp, 'ev'); mkdirSync(dir); mkdirSync(ev);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, 'sunucu.mjs'), dir], env: { ...process.env, SIRDAS_DIZIN: ev, ...env }, stderr: 'pipe' }));
  const cagir = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { hata: !!r.isError, metin: r.content.map(c => c.text).join('') }; };
  try { return await is({ client, cagir, dir, ev, tmp }); } finally { await client.close(); }
}

// Aynı işler iki dilde: hata yolları ve özetteki uyarılar
async function gez({ client, cagir, dir, tmp }) {
  const yaz = (ad, icerik) => { const f = path.join(dir, ad); writeFileSync(f, icerik); return f; };
  const kisi = yaz('people.csv', 'Region;Phone;Amount\nNorth;0532 123 45 67;10\nSouth;0533 234 56 78;20\nEast;0535 345 67 89;30\n');
  const satis = yaz('sales.csv', 'Region;Amount;Note\nNorth;1200;North team\nSouth;900;late\n');
  const o = { talimat: client.getInstructions() };
  o.izin = await cagir('basliklari_goster', { dosya: path.join(tmp, 'outside.csv') });
  o.tablo = await cagir('basliklari_goster', { dosya: yaz('a.bin', 'x') });
  o.bozuk = await cagir('basliklari_goster', { dosya: yaz('b.csv', Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0, 255])) });
  o.baslik = await cagir('basliklari_goster', { dosya: satis });
  o.sutunYok = await cagir('maskele_dosya', { dosya: satis });
  o.sablonYok = await cagir('maskele_dosya', { dosya: satis, sablon: 'Weekly' });
  o.kisisel = await cagir('maskele_dosya', { dosya: kisi, sutunlar: [{ baslik: 'Region' }] });
  o.kimlik = await cagir('maskele_dosya', { dosya: kisi, sutunlar: [{ baslik: 'Phone', islem: 'scale' }] });
  o.kaynak = await cagir('maskele_dosya', { dosya: satis, sutunlar: [{ baslik: 'Region' }], cikti: satis });
  o.tamam = await cagir('maskele_dosya', { dosya: satis, sutunlar: [{ baslik: 'Region' }, { baslik: 'Amount', islem: 'scale' }] });
  o.alanYok = await cagir('maskele_dosya', { dosya: yaz('k.json', '{"a":[{"b":1}]}') });
  o.acik = await cagir('yaniti_kaydet', { metin: 'Target 777,777 USD', cikti: path.join(dir, 'answer.md') });
  o.varOlan = await cagir('yaniti_kaydet', { metin: 'x', cikti: path.join(dir, 'answer.md') });
  o.acilmis = await cagir('maskele_dosya', { dosya: path.join(dir, 'answer.md') });
  return o;
}
const HATALI = ['izin', 'tablo', 'bozuk', 'sutunYok', 'sablonYok', 'kisisel', 'kimlik', 'kaynak', 'alanYok', 'varOlan', 'acilmis'];

test('İngilizce ayarda talimat, hata, tür adı ve uyarılar İngilizce; Türkçe ayarda Türkçe', async () => {
  const en = await sunucu({ SIRDAS_DIL: 'en' }, gez), tr = await sunucu({ SIRDAS_DIL: 'tr' }, gez);
  for (const k of HATALI) { assert.ok(en[k].hata, `${k}: hata beklenirdi: ${en[k].metin}`); assert.ok(tr[k].hata, k); }
  for (const [k, v] of Object.entries(en)) assert.doesNotMatch(sade(typeof v === 'string' ? v : v.metin), TURKCE, k);
  for (const k of HATALI) assert.match(sade(tr[k].metin), TURKCE, `${k} Türkçe kalmalı: ${tr[k].metin}`);
  assert.deepEqual(JSON.parse(en.baslik.metin).sayfalar[0].sutunlar.map(c => c.tur), ['text', 'number', 'text']);
  assert.match(en.tamam.metin, /\(3 rows\)/); assert.match(tr.tamam.metin, /\(3 satır\)/);
  assert.match(en.kisisel.metin, /“Phone” \(phone\)/);
});

test('şifreli anahtar: yanlış ve kısa parola anlaşılır iletiyle söylenir (iki dilde)', async () => {
  for (const [dil, kisa, yanlis] of [['en', /at least 8 characters/, /could not be opened with this password/], ['tr', /en az 8 karakter/, /bu parolayla açılamadı/]]) {
    const ev = mkdtempSync(path.join(os.tmpdir(), 'sirdas-anahtar-'));
    const calis = parola => sunucu({ SIRDAS_DIL: dil, SIRDAS_PAROLA: parola, SIRDAS_DIZIN: ev }, ({ cagir, dir }) => { const f = path.join(dir, 's.csv'); writeFileSync(f, 'Region;Amount\nNorth;1\nSouth;2\n'); return cagir('maskele_dosya', { dosya: f, sutunlar: [{ baslik: 'Region' }] }); });
    const k = await calis('kisa'); assert.ok(k.hata); assert.match(k.metin, kisa);
    assert.ok(!(await calis('dogru-parola')).hata);
    const y = await calis('baska-parola'); assert.ok(y.hata); assert.match(y.metin, yanlis);
  }
});

test('metin sözlüğü: iki dilde aynı anahtarlar; İngilizcede Türkçe yok; işlem kodunda düz Türkçe ileti kalmadı', async () => {
  const { METIN } = await import('./metin.mjs');
  const yol = (o, on = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' ? yol(v, on + k + '.') : [on + k]);
  assert.deepEqual(yol(METIN.en).sort(), yol(METIN.tr).sort());
  const duz = o => Object.entries(o).filter(([k]) => k !== 'tanimsizAlan').flatMap(([, v]) => typeof v === 'object' ? duz(v) : [typeof v === 'function' ? v('a', 'b', 'c') : v]);
  for (const v of duz(METIN.en)) assert.doesNotMatch(sade(v), TURKCE, v);
  const kod = readFileSync(new URL('./islemler.mjs', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, '');
  const kalan = (kod.match(/'[^'\n]*'|`[^`]*`/g) || []).filter(x => /[çğışöüÇĞİŞÖÜ]/.test(x));
  assert.deepEqual(kalan, [], 'ileti metin.mjs\'e yazılır');
});
