// MCP sunucusunu gerçek bir istemciyle uçtan uca dener: yapay zekâya giden yanıtlarda gerçek değer olmamalı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
const require = createRequire(import.meta.url);
const XLSX = require('../lib/xlsx.full.min.js');
const S = require('../src/core.js');

const SECRETS = ['Proje Atlas', 'Kuzey Hattı', 'Selin Aksoy', 'Kerem Tan', 'ACME Müşteri', '10000000146', '412000', '268500'];

test('MCP: maskele, AI yanıtını kaydet, dosyayı geri aç; gerçek değer AI tarafına hiç gitmez', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'sirdas-'));
  const dir = path.join(tmp, 'raporlar'), home = path.join(tmp, 'ev');
  mkdirSync(dir); mkdirSync(path.join(home, 'sablonlar'), { recursive: true });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Operasyon', 'Sorumlu', 'Başlangıç', 'Maliyet', 'Not'],
    ['Proje Atlas', 'Selin Aksoy', new Date(2026, 2, 2), 412000, 'Kuzey Hattı ile aynı ekip'],
    ['Kuzey Hattı', 'Kerem Tan', new Date(2026, 2, 16), 268500, 'gecikme']
  ], { cellDates: true }), 'ACME Müşteri');
  const file = path.join(dir, 'haftalik.xlsx'); writeFileSync(file, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellDates: true }));
  writeFileSync(path.join(home, 'sablonlar', 'haftalik.json'), JSON.stringify({ format: 'sirdas-sablon', v: 1, name: 'Haftalık', columns: [{ header: 'Operasyon', action: 'tag' }, { header: 'Maliyet', action: 'scale' }], options: { propagate: true, hideSheetNames: true }, terms: [] }));

  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, 'sunucu.mjs'), dir], env: { ...process.env, SIRDAS_DIZIN: home, SIRDAS_PAROLA: 'parola12345' }, stderr: 'pipe' });
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(transport);
  const seen = [];
  try {
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); const txt = r.content.map(c => c.text).join(''); seen.push(txt); if (r.isError) throw new Error(txt); return JSON.parse(txt); };

  const tools = (await client.listTools()).tools.map(t => t.name).sort();
  assert.deepEqual(tools, ['anahtar_ozeti', 'basliklari_goster', 'geri_ac_dosya', 'maskele_dosya', 'sablonlari_listele', 'yaniti_kaydet']);

  const h = await call('basliklari_goster', { dosya: file });
  assert.deepEqual(h.sayfalar[0].sutunlar.map(c => c.tur), ['metin', 'metin', 'tarih', 'sayı', 'metin']);
  assert.deepEqual((await call('sablonlari_listele', {})).sablonlar.map(s => s.ad), ['Haftalık']);

  const m = await call('maskele_dosya', { dosya: file, sablon: 'Haftalık', sutunlar: [{ baslik: 'Sorumlu', islem: 'tag' }, { baslik: 'Başlangıç', islem: 'date' }] });
  assert.match(m.onizleme, /\[OPERASYON_1\]\t\[SORUMLU_1\]/);
  assert.match(m.onizleme, /\[OPERASYON_2\] ile aynı ekip/);
  assert.ok(existsSync(m.cikti));
  const masked = XLSX.read(readFileSync(m.cikti), { cellDates: true });
  assert.deepEqual(masked.SheetNames, ['Sayfa 1']);
  const cost = XLSX.utils.sheet_to_json(masked.Sheets['Sayfa 1'], { header: 1, raw: true })[1][3];
  assert.notEqual(cost, 412000);

  const y = await call('yaniti_kaydet', { metin: `[OPERASYON_1] en pahalısı: ${cost} TL. Sorumlusu [SORUMLU_1].`, cikti: path.join(dir, 'yanit.md') });
  assert.equal(y.geri_acilan_etiket, 2);
  assert.match(readFileSync(path.join(dir, 'yanit.md'), 'utf8'), /^Proje Atlas en pahalısı: 412000 TL\. Sorumlusu Selin Aksoy\.$/);

  // Emin olunamayan tutar adetle bildirilir, gerçek karşılığı AI tarafına yazılmaz; seçim parametreyle yapılır.
  const belirsiz = n => `Hedef ${n} TL, bölüm 1.234 kayıt`, y2 = await call('yaniti_kaydet', { metin: belirsiz('777.777'), cikti: path.join(dir, 'y2.md') });
  assert.deepEqual([y2.emin_olunamayan.adet, y2.emin_olunamayan.cevrilen], [1, 1]); assert.ok(!/Hedef 777\.777/.test(readFileSync(path.join(dir, 'y2.md'), 'utf8')));
  await call('yaniti_kaydet', { metin: belirsiz('777.777'), cikti: path.join(dir, 'y3.md'), emin_olunamayan: 'birak' }); assert.equal(readFileSync(path.join(dir, 'y3.md'), 'utf8'), belirsiz('777.777'));

  // Yapay zekânın eklediği, bağlanamayan sayı hücre adresiyle bildirilir; gerçek sayfa adı yazılmaz (sondaki sızıntı taraması da bakar).
  const aiWb = XLSX.read(readFileSync(m.cikti), { cellDates: true }); aiWb.Sheets['Sayfa 1'].E4 = { t: 's', v: 'Hedef 777.777 TL' }; aiWb.Sheets['Sayfa 1']['!ref'] = 'A1:E4';
  for (const ext of ['xlsx', 'ods']) {
    const ai = path.join(dir, 'ai.' + ext); writeFileSync(ai, XLSX.write(aiWb, { type: 'buffer', bookType: ext, cellDates: true }));
    assert.deepEqual((await call('geri_ac_dosya', { dosya: ai })).emin_olunamayan.yerler, ['Sayfa 1!E4'], ext);
  }

  const g = await call('geri_ac_dosya', { dosya: m.cikti });
  const back = XLSX.read(readFileSync(g.cikti), { cellDates: true });
  assert.deepEqual(back.SheetNames, ['ACME Müşteri']);
  const rows = XLSX.utils.sheet_to_json(back.Sheets['ACME Müşteri'], { header: 1, raw: true });
  assert.equal(rows[1][0], 'Proje Atlas'); assert.equal(rows[1][3], 412000); assert.equal(rows[1][2].getDate(), 2);
  // D06: Excel'in sakladığı değer de tam gün olmalı (saat dilimine göre kesir eklenmemeli, gün kaymamalı).
  const seri = ws => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, cellDates: false });
  const gun = (y, m, d) => Date.UTC(y, m, d) / 864e5 + 25569;
  const serial = seri(XLSX.read(readFileSync(g.cikti)).Sheets['ACME Müşteri']);
  assert.equal(serial[1][2], gun(2026, 2, 2)); assert.equal(serial[2][2], gun(2026, 2, 16));
  const mSerial = seri(XLSX.read(readFileSync(m.cikti)).Sheets['Sayfa 1']);
  assert.ok(Number.isInteger(mSerial[1][2]) && Number.isInteger(mSerial[2][2]), 'maskeli tarih tam gün');

  // D14: CSV çıktısında ayırıcı içeren değer tırnaklanır; dosya yeniden okununca sütunlar kaymaz.
  const csv = path.join(dir, 'raf.csv');
  writeFileSync(csv, 'Sorumlu;Not;Adet\nSelin Aksoy;"Raf A; Raf B";4\nKerem Tan;"çok ""acil""\nikinci satır";7\n');
  const mc = await call('maskele_dosya', { dosya: csv, sutunlar: [{ baslik: 'Sorumlu', islem: 'tag' }] });
  const back2 = S.parseTable(readFileSync(mc.cikti, 'utf8'));
  assert.deepEqual(back2[1].slice(1), ['Raf A; Raf B', '4']);
  assert.equal(back2[0].length, 3); assert.equal(back2.length, 3); assert.equal(back2[2][1], 'çok "acil"\nikinci satır');

  const k = await call('anahtar_ozeti', {});
  assert.equal(k.sifreli, true);
  assert.ok(!readFileSync(path.join(home, 'anahtar.json'), 'utf8').includes('Proje Atlas'));

  // Word, PowerPoint, JSON, PDF: aynı anahtar, biçim korunur, gerçek değer AI tarafına gitmez
  const ornek = path.join(import.meta.dirname, '..', 'test', 'ornek');
  for (const f of ['rapor.docx', 'sunum.pptx', 'belge.pdf']) writeFileSync(path.join(dir, f), readFileSync(path.join(ornek, f)));
  writeFileSync(path.join(dir, 'kayit.json'), JSON.stringify({ kayitlar: [{ operasyon: 'Proje Atlas', tutar: 412000 }, { operasyon: 'Kuzey Hattı', tutar: 268500 }] }, null, 2));
  const w = await call('maskele_dosya', { dosya: path.join(dir, 'rapor.docx'), terimler: ['Proje Atlas', 'Kuzey Hattı'] });
  assert.match(w.onizleme, /\[OPERASYON_1\] haftalık rapor/, 'bilinen değer aynı etiketi almalı');
  assert.ok(w.ozet.temizlenen.properties > 0);
  const wr = await call('geri_ac_dosya', { dosya: w.cikti });
  assert.ok(wr.geri_acilan > 0 && existsSync(wr.cikti));
  const pp = await call('maskele_dosya', { dosya: path.join(dir, 'sunum.pptx') });
  assert.match(pp.onizleme, /\[OPERASYON_1\] durumu/);
  const fl = await call('basliklari_goster', { dosya: path.join(dir, 'kayit.json') });
  assert.deepEqual(fl.alanlar.map(a => a.yol), ['kayitlar[].operasyon', 'kayitlar[].tutar']);
  const js = await call('maskele_dosya', { dosya: path.join(dir, 'kayit.json'), alanlar: [{ yol: 'kayitlar[].tutar', islem: 'scale' }] });
  assert.match(js.onizleme, /"operasyon": "\[OPERASYON_1\]"/);
  const jr = await call('geri_ac_dosya', { dosya: js.cikti });
  assert.deepEqual(JSON.parse(readFileSync(jr.cikti, 'utf8')).kayitlar.map(k => k.tutar), [412000, 268500]);
  const pd = await call('maskele_dosya', { dosya: path.join(dir, 'belge.pdf') });
  assert.match(pd.onizleme, /\[OPERASYON_1\] raporu: \[SORUMLU_1\] \(T\.C\. \[TCKN_1\]\)/);
  assert.match(pd.cikti, /\.maskeli\.txt$/);

  await assert.rejects(() => call('basliklari_goster', { dosya: path.join(tmp, 'disarida.xlsx') }), /izin yok/);
  } finally { await client.close(); }

  const all = seen.join('\n');
  for (const s of SECRETS) assert.ok(!all.includes(s), `AI tarafına sızdı: ${s}`);
});

test('MCP: Türkçe Excel CSV\'si (Windows-1254) adı tanır; metin olmayan ".csv" anlaşılır iletiyle reddedilir (ana dal 1.2.8 + 1.3.0 birleşimi)', async () => {
  const I = await import('./islemler.mjs');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sirdas-kod-'));
  const cfg = I.ayarlar({ SIRDAS_KLASOR: dir, SIRDAS_DIZIN: path.join(dir, '.s') }, []);
  const tr = { ş: 0xfe, ı: 0xfd, ğ: 0xf0, Ş: 0xde, Ğ: 0xd0, İ: 0xdd, ç: 0xe7, Ç: 0xc7, ü: 0xfc, ö: 0xf6 };
  const enc = s => Uint8Array.from([...s].map(c => tr[c] ?? c.charCodeAt(0)));
  writeFileSync(path.join(dir, 'tr.csv'), enc('Sorumlu;Tutar\nAyşe Çağlar;45250\nŞükrü Işık;1200\n'));
  const r = await I.maskeleDosya(cfg, { dosya: path.join(dir, 'tr.csv'), sutunlar: [{ baslik: 'Sorumlu', islem: 'tag' }] });
  const out = readFileSync(r.cikti, 'utf8');
  for (const s of ['Ayşe', 'Çağlar', 'Şükrü', 'Işık']) assert.ok(!out.includes(s) && !r.onizleme.includes(s), `açık kaldı: ${s}`);
  writeFileSync(path.join(dir, 'program.csv'), Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0xff]));
  await assert.rejects(I.maskeleDosya(cfg, { dosya: path.join(dir, 'program.csv'), sutunlar: [{ baslik: 'Sorumlu', islem: 'tag' }] }), /metin dosyası değil ya da bozuk/);
});

// Yanlış yazılan alan sessizce yok sayılırsa araç başka bir işi yapıp başarılı görünür (MCP turu, 24 Aralık 2026).
test('MCP: her araç tanınmayan alanı reddeder ve geçerli alanları söyler', async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, 'sunucu.mjs'), mkdtempSync(path.join(os.tmpdir(), 'sirdas-alan-'))], env: { ...process.env, SIRDAS_DIZIN: mkdtempSync(path.join(os.tmpdir(), 'sirdas-ev-')), SIRDAS_PAROLA: 'deneme-parola-123' } }));
  try {
    for (const { name } of (await client.listTools()).tools) {
      const r = await client.callTool({ name, arguments: { boyle_bir_alan_yok: 1 } });
      assert.ok(r.isError && /boyle_bir_alan_yok/.test(r.content[0].text) && /Geçerli alanlar/.test(r.content[0].text), name + ': ' + r.content[0].text.slice(0, 200));
    }
  } finally { await client.close(); }
});

// Üçüncü tur (27 Aralık 2026, sirdas-3-02 ve 3-03): Word özetinde "undefined kez" yazıyor, düz metinde ad parçası hiç söylenmiyordu.
test('MCP: gizlenen adın açıkta kalan parçası Word’de ve düz metinde sayısıyla söylenir', async () => {
  const JSZip = require('jszip'), tmp = mkdtempSync(path.join(os.tmpdir(), 'sirdas-')), dir = path.join(tmp, 'd'), home = path.join(tmp, 'ev'); mkdirSync(dir); mkdirSync(home);
  const T = ['Ayşe Demir ile görüşüldü.', 'Demirin kapısı değişti.', 'Demirin faturası kesildi.'], z = new JSZip(); // "Demirin" 2 kez, sahibi başka satırda
  z.file('word/document.xml', '<w:document><w:body>' + T.map(t => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('') + '</w:body></w:document>');
  writeFileSync(path.join(dir, 'b.docx'), await z.generateAsync({ type: 'uint8array' })); writeFileSync(path.join(dir, 'n.txt'), T.join('\n'));
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, 'sunucu.mjs'), dir], env: { ...process.env, SIRDAS_DIZIN: home }, stderr: 'pipe' }));
  try {
    for (const f of ['b.docx', 'n.txt']) {
      const r = await client.callTool({ name: 'maskele_dosya', arguments: { dosya: path.join(dir, f), terimler: ['Ayşe Demir'], kisisel_veri: false } }), txt = r.content.map(c => c.text).join('');
      assert.ok(!r.isError, txt); assert.ok(!/undefined|NaN/.test(txt), f + ': ' + txt);
      assert.deepEqual(JSON.parse(txt).ozet.bakilacak.ad_parcasi.baska_satirlarda, ['Demir: gizlenen 1 adın parçası, başka satırlarda 2 kez'], f);
    }
  } finally { await client.close(); }
});

test('MCP: ters yazılmış ad bütünüyle gizlenir; gizlenemeyen parça supheli ve bakilacak alanlarında söylenir (sirdas-4-01, 4-02)', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'sirdas-')), dir = path.join(tmp, 'd'), home = path.join(tmp, 'ev'); mkdirSync(dir); mkdirSync(home);
  writeFileSync(path.join(dir, 'a.txt'), "Koç, Elif Su geldi.\nO'Brien, Sean aradı."); writeFileSync(path.join(dir, 'b.txt'), 'KOÇ Elif Su geldi.'); writeFileSync(path.join(dir, 'c.txt'), 'Kapı 3 dolu.');
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, 'sunucu.mjs'), dir], env: { ...process.env, SIRDAS_DIZIN: home }, stderr: 'pipe' }));
  try {
    // Kullanıcı ad vermediyse özet "temiz" görünmez: yalnız otomatik bulunanların gizlendiği söylenir; ad verilince söylenmez.
    const ilk = await client.callTool({ name: 'maskele_dosya', arguments: { dosya: path.join(dir, 'c.txt') } }); assert.match(ilk.content[0].text, /Yalnız otomatik bulunanlar gizlendi; kişi adlarını kontrol edin\./);
    const cagir = async f => { const r = await client.callTool({ name: 'maskele_dosya', arguments: { dosya: path.join(dir, f), terimler: ['Elif Su Koç', "Sean O'Brien"] } }), t = r.content.map(c => c.text).join(''); assert.ok(!r.isError, t); return JSON.parse(t); };
    const a = await cagir('a.txt'); assert.match(a.onizleme, /^\[OZEL_1_SON\], \[OZEL_1_ILK\] geldi\.\n\[OZEL_2_SON\], \[OZEL_2_ILK\] aradı\.$/); assert.equal(a.ozet.supheli, 0); assert.equal(a.ozet.uyari, undefined);
    // "KOÇ Elif Su" kesin değil: "Elif Su" ayrı ad diye gizlenir, açıkta kalan KOÇ sessiz geçilmez.
    const b = await cagir('b.txt'); assert.match(b.onizleme, /^KOÇ \[OZEL_1_ILK\] geldi\.$/); assert.equal(b.ozet.supheli, 1); assert.match(JSON.stringify(b.ozet.bakilacak), /KOÇ/);
  } finally { await client.close(); }
});
