// Ofis katmanı testleri: biçimli Excel, Word, PowerPoint, PDF (Node'da, ExcelJS + JSZip + pdf.js ile).
import './konsol.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const S = require('../src/core.js'), O = require('../src/ofis.js'), XLSX = require('../lib/xlsx.full.min.js'), JSZip = require('jszip');
O.init({ ExcelJS: require('exceljs'), JSZip, pdfjsLib: await import('pdfjs-dist/legacy/build/pdf.mjs') });
const ornek = f => readFileSync(path.join(import.meta.dirname, '..', 'test', 'ornek', f));
const allText = async bytes => { const z = await JSZip.loadAsync(bytes); return (await Promise.all(Object.keys(z.files).filter(n => !z.files[n].dir && !/\.(png|jpe?g|emf|bin)$/.test(n)).map(n => z.file(n).async('string')))).join('\n'); };
const terms = [{ term: 'Proje Atlas', label: 'OPERASYON' }, { term: 'Kuzey Hattı', label: 'OPERASYON' }];

test('Excel biçimi korunur; formül, not, açılır liste, gizli sayfa ve yazar temizlenir', async () => {
  const bytes = ornek('tablo.xlsx');
  const book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true }), 'tr');
  assert.deepEqual(book.sheets.map(s => s.hidden), [false, true]);
  assert.deepEqual(book.sheets[0].pos.r, [0, 1, 2, 4]);
  const key = S.newKey();
  const res = S.maskBook(book, key, { sheets: [{ hdr: true, cols: { 0: { action: 'tag' }, 1: { action: 'date' }, 2: { action: 'scale' } } }, { hdr: true, include: false }], propagate: true, hideSheetNames: true });
  S.commit(key, res);
  const out = await O.excelMaskPreserve(bytes, book, res, { hideSheetNames: true });
  assert.deepEqual([out.report.formulas, out.report.notes, out.report.validations, out.report.sheetsRemoved], [1, 1, 1, 1]);
  const txt = await allText(out.bytes);
  for (const s of ['Proje Atlas', 'Kuzey', 'Selin', 'Yusuf', 'ALFA', 'ACME', 'SUM(']) assert.ok(!txt.includes(s), 'sızdı: ' + s);
  const w = XLSX.read(out.bytes, { cellStyles: true, cellNF: true }), s0 = w.Sheets[w.SheetNames[0]];
  assert.deepEqual(w.SheetNames, ['Sayfa 1']);
  assert.equal(s0.A1.s.fgColor.rgb, '14222B');
  assert.equal(s0.C2.z, '#,##0 "TL"');
  const back = await O.excelRestore(out.bytes, key, { numbers: true, dates: true });
  const r = XLSX.read(back.bytes, { cellDates: true }), r0 = r.Sheets['Müşteri ACME'];
  assert.equal(r0.A2.v, 'Proje Atlas'); assert.equal(r0.C2.v, 412000); assert.equal(r0.B2.v.getDate(), 2); assert.equal(r0.D2.v, 'Kuzey Hattı ile');
});

test('Word biçimiyle maskelenir ve geri açılır; belge özellikleri temizlenir', async () => {
  const key = S.newKey();
  const m = await O.docMask(ornek('rapor.docx'), key, { manual: terms, auto: true });
  S.commit(key, m.result);
  assert.match(m.preview, /^\[OPERASYON_1\] haftalık rapor\nBu hafta \[OPERASYON_1\] ile \[OPERASYON_2\] birlikte ilerledi\. Sorumlu \[AD_1\]\./);
  const txt = await allText(m.bytes);
  for (const s of ['Proje Atlas', 'Kuzey Hatt', 'Selin', 'Yusuf']) assert.ok(!txt.includes(s), 'sızdı: ' + s);
  assert.ok(txt.includes('<w:b/>'), 'kalın biçim kalmalı');
  const back = await O.docRestore(m.bytes, key);
  assert.match((await O.docInfo(back.bytes)).text, /Bu hafta Proje Atlas ile Kuzey Hattı birlikte ilerledi\. Sorumlu Selin Aksoy\./);
});

test('PowerPoint: slayt, konuşmacı notu ve grafik etiketleri gizlenir; grafik verisi boşaltılır', async () => {
  const key = S.newKey();
  const m = await O.docMask(ornek('sunum.pptx'), key, { manual: terms, auto: true });
  assert.equal(m.report.embedded, 1);
  const txt = await allText(m.bytes);
  for (const s of ['Proje Atlas', 'Kuzey Hatt', 'Selin', 'Kerem Tan', 'Yusuf']) assert.ok(!txt.includes(s), 'sızdı: ' + s);
});

test('PDF metni sayfa sayfa çıkarılır', async () => {
  const r = await O.pdfText(new Uint8Array(ornek('belge.pdf')));
  assert.equal(r.pages, 2);
  assert.match(r.text, /^Proje Atlas raporu: Selin Aksoy \(T\.C\. 10000000146\)\nToplam 412\.000 TL/);
});

// G3 · Dosya boyutu ve bellek: zip içeriği açılmadan ölçülür, PDF'te sayfa sınırı sayfalar dolaşılmadan uygulanır.
test('dosya sınırları: zip açılmadan ölçülür, sınırı aşan dosya kodlu hatayla reddedilir', async () => {
  const docx = new Uint8Array(ornek('rapor.docx'));
  const z = S.zipInflated(docx);
  assert.ok(z.entries > 3 && z.total > docx.length, 'açılmış boyut ve parça sayısı okunur');
  assert.equal(S.zipInflated(new TextEncoder().encode('düz metin')), null, 'zip olmayan dosya');
  const small = { ...S.LIMITS, inflated: 1000 };
  assert.throws(() => S.checkZip(docx, small), e => e.code === 'too_big_inflated' && e.total === z.total);
  // Gerçek bir "zip bombası": 300 MB sıfır ~300 KB'a sıkışır; sınır parçaları açmadan yakalar.
  const bomb = new JSZip(); bomb.file('[Content_Types].xml', '<Types/>'); bomb.file('xl/worksheets/sheet1.xml', new Uint8Array(300 * 1024 * 1024));
  const bombBytes = await bomb.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  assert.ok(bombBytes.length < 2 * 1024 * 1024);
  assert.throws(() => S.checkZip(bombBytes), e => e.code === 'too_big_inflated');
  await assert.rejects(O.excelRestore(bombBytes, S.newKey()), e => e.code === 'too_big_inflated');
  await assert.rejects(O.docInfo(bombBytes), e => e.code === 'too_big_inflated');
  await assert.rejects(O.pdfText(new Uint8Array(ornek('belge.pdf')), { maxPages: 0 }), e => e.code === 'too_many_pages' && e.pages >= 1);
  assert.equal(S.fileLimit('xlsx'), S.LIMITS.file.sheet);
  assert.equal(S.fileLimit('pptx'), S.LIMITS.file.office);
  assert.equal(S.fileLimit('pdf'), S.LIMITS.file.pdf);
  assert.equal(S.fileLimit('csv'), S.LIMITS.file.text);
});

// G4 · Görseller maskelenmez: kullanıcı kendi dosyasında hangi slayta, paragrafa bakacağını görür.
test('görsel yerleri: PowerPoint slaytı, Word paragrafı ve yanındaki metin, üst bilgi, şablon', async () => {
  const blip = '<a:blip r:embed="rId9"/>';
  const ppt = new JSZip();
  ppt.file('ppt/presentation.xml', '<p:presentation/>');
  ppt.file('ppt/slides/slide1.xml', '<p:sld><a:t>Kapak</a:t></p:sld>');
  ppt.file('ppt/slides/slide2.xml', `<p:sld><a:p><a:r><a:t>Müşteri ekranı</a:t></a:r></a:p><p:pic>${blip}</p:pic><p:pic>${blip}</p:pic></p:sld>`);
  ppt.file('ppt/slides/slide10.xml', `<p:sld><p:pic>${blip}</p:pic></p:sld>`);
  ppt.file('ppt/slideMasters/slideMaster1.xml', `<p:sldMaster>${blip}</p:sldMaster>`);
  const pi = await O.docInfo(await ppt.generateAsync({ type: 'uint8array' }));
  assert.equal(pi.images.total, 4);
  assert.deepEqual(pi.images.places, [{ where: 'slide', n: 2, count: 2, near: 'Müşteri ekranı' }, { where: 'slide', n: 10, count: 1, near: '' }, { where: 'template', count: 1 }]);

  const doc = new JSZip();
  doc.file('word/document.xml', '<w:document><w:body>'
    + '<w:p><w:r><w:t>Giriş</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>Aşağıda Kuzey Lojistik sipariş ekranı var:</w:t></w:r></w:p>'
    + `<w:p><w:r><w:drawing><wp:inline>${blip}</wp:inline></w:drawing></w:r></w:p>`
    + '<w:p><w:r><w:drawing><c:chart r:id="rId3"/></w:drawing></w:r></w:p>'
    + '</w:body></w:document>');
  doc.file('word/header1.xml', `<w:hdr><w:drawing>${blip}</w:drawing></w:hdr>`);
  const di = await O.docInfo(await doc.generateAsync({ type: 'uint8array' }));
  assert.equal(di.images.total, 2, 'grafik resim sayılmaz');
  assert.equal(di.images.places[0].where, 'para');
  assert.equal(di.images.places[0].n, 3);
  assert.match(di.images.places[0].near, /sipariş ekranı var:$/);
  assert.deepEqual(di.images.places[1], { where: 'header', count: 1 });
  // Maskeleme görseli değiştirmez: aynı yer ve sayı maskeli dosyada da durur.
  const out = await O.docMask(await doc.generateAsync({ type: 'uint8array' }), S.newKey(), { manual: [{ term: 'Kuzey Lojistik', label: 'FIRMA' }] });
  const after = await O.docInfo(out.bytes);
  assert.equal(after.images.total, 2);
  assert.ok(!after.text.includes('Kuzey Lojistik'));
});

// Dış inceleme (G3 devamı): zip dizinindeki boyut beyanına güvenilmez; parçalar açılırken gerçek bayt sayılır.
test('yanlış beyanlı zip: dizin küçük der, açılan veri büyük; açılırken durdurulur', async () => {
  const z = new JSZip(); z.file('[Content_Types].xml', '<Types/>'); z.file('word/document.xml', new Uint8Array(300 * 1024 * 1024));
  const bytes = await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Yerel başlıklarda ve merkezi dizinde açılmış boyutu 1000 bayt diye yaz.
  for (let o = 0; o + 46 <= bytes.length; o++) {
    const sig = dv.getUint32(o, true);
    if (sig === 0x04034b50 && dv.getUint32(o + 22, true) > 1000) dv.setUint32(o + 22, 1000, true);
    if (sig === 0x02014b50 && dv.getUint32(o + 24, true) > 1000) dv.setUint32(o + 24, 1000, true);
  }
  assert.ok(S.zipInflated(bytes).total < 5000, 'dizin küçük beyan ediyor');
  S.checkZip(bytes); // beyana bakan ön kontrol geçer
  const t0 = Date.now();
  await assert.rejects(O.checkInflate(bytes), e => e.code === 'too_big_inflated' && e.measured && e.total > S.LIMITS.inflated);
  assert.ok(Date.now() - t0 < 20000, 'makul sürede durur');
  await assert.rejects(O.docInfo(bytes), e => e.code === 'too_big_inflated');
  await assert.rejects(O.excelRestore(bytes, S.newKey()), e => e.code === 'too_big_inflated');
  assert.ok(await O.checkInflate(new Uint8Array(ornek('rapor.docx'))), 'normal dosya geçer');
  assert.equal(await O.checkInflate(new TextEncoder().encode('zip değil')), null);
});

// 16 Aralık 2026 incelemesi: gizlenen değer bitmiş dosyada açık kalmasın, kalıyorsa yeşil yazı çıkmasın (M5–M66).
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const P = t => `<w:p>${t}</w:p>`, R = t => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
const word = async (body, extra = {}) => { const z = new JSZip(); z.file('word/document.xml', `<w:document ${W}><w:body>${body}</w:body></w:document>`); for (const k in extra) z.file(k, extra[k]); return z.generateAsync({ type: 'uint8array' }); };
const secret = [{ term: 'Zümrüt Konak', label: 'PROJE' }];
const clean = m => { assert.deepEqual([m.leaks.total, m.near.total], [0, 0], JSON.stringify([m.leaks, m.near])); };
const xlsxMask = async (wb, cols, opt = {}) => {
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer()), book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true }), 'tr'), key = S.newKey(); key.factor = 2;
  const res = S.maskBook(book, key, { sheets: book.sheets.map((_, i) => (i ? {} : { hdr: true, cols })), propagate: true, ...opt }); S.commit(key, res);
  return { bytes, book, key, res, out: await O.excelMaskPreserve(bytes, book, res, {}) };
};

test('M9: üst/alt bilgi, yorum, konuşmacı notu ve grafik metni ekranda gösterilir', async () => {
  const b = await word(P(R('Gövde')), { 'word/header1.xml': `<w:hdr ${W}>${P(R('gizli 987654'))}</w:hdr>`, 'word/footer1.xml': `<w:ftr ${W}>${P(R('Baltacı özel'))}</w:ftr>`, 'word/comments.xml': `<w:comments ${W}><w:comment w:id="0" w:author="x">${P(R('kod ALFA-7'))}</w:comment></w:comments>` });
  const i = await O.docInfo(b);
  assert.equal(i.body, 'Gövde'); assert.equal(i.text, 'Gövde\n\n── üst bilgi ──\ngizli 987654\n\n── alt bilgi ──\nBaltacı özel\n\n── yorumlar ──\nkod ALFA-7');
  assert.match((await O.docInfo(b, 'en')).text, /── header ──\ngizli 987654/);
  assert.match((await O.docInfo(ornek('sunum.pptx'))).text, /── konuşmacı notu, slayt \d+ ──\n/);
});

test('M10: satır sonu ve sekmeyle bölünen ad Word ve PowerPoint’te gizlenir', async () => {
  const b = await word(P('<w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>' + '<w:r><w:t>Zümrüt</w:t><w:br/><w:t>Konak satır</w:t></w:r>') + P('<w:r><w:t>Zümrüt</w:t><w:tab/><w:t>Konak sekme</w:t></w:r>'));
  const m = await O.docMask(b, S.newKey(), { manual: secret });
  assert.equal(m.preview, '[PROJE_1] satır\n[PROJE_1] sekme'); assert.ok(!/Zümrüt|Konak/.test(await allText(m.bytes))); clean(m);
  const z = new JSZip(); z.file('ppt/presentation.xml', '<p:presentation/>'); z.file('ppt/slides/slide1.xml', '<p:sld><p:cSld name="Zümrüt Konak"><a:p><a:r><a:t>Zümrüt</a:t></a:r><a:br/><a:r><a:t>Konak satır</a:t></a:r></a:p></p:cSld></p:sld>');
  const s = await O.docMask(await z.generateAsync({ type: 'uint8array' }), S.newKey(), { manual: secret });
  assert.equal(s.preview, '[PROJE_1] satır'); assert.ok(!/Zümrüt|Konak/.test(await allText(s.bytes)), 'slayt adı da (M36)'); clean(s);
});

test('M11: izlenen silmenin hemen ardından eklenen ad gizlenir; ikiye bölünen ad bildirilir', async () => {
  const b = await word(P(R('Müşteri: ') + '<w:del w:id="1"><w:r><w:delText>Eski Firma</w:delText></w:r></w:del><w:ins w:id="2">' + R('Zümrüt Konak') + '</w:ins>'));
  const m = await O.docMask(b, S.newKey(), { manual: secret });
  assert.equal(m.preview, 'Müşteri: [PROJE_1]'); assert.ok(!/Zümrüt/.test(await allText(m.bytes))); clean(m);
  const c = await O.docMask(await word(P(R('Zümrüt ') + '<w:del w:id="1"><w:r><w:delText>Konak</w:delText></w:r></w:del>')), S.newKey(), { manual: secret });
  assert.ok(c.leaks.total + c.near.total > 0, 'değişiklik reddedilince okunacak ad');
});

test('M24: bağlantı adresleri nötrlenir, geri açınca asıl adres döner', async () => {
  const urls = ['https://ornek.local/Zumrut%20Konak?x=1', 'mailto:zumrut@konak.com'];
  const b = await word(P(R('metin') + '<w:r><w:instrText xml:space="preserve"> HYPERLINK "https://crm.local/Zumrut-Konak" </w:instrText></w:r>'), { 'word/_rels/document.xml.rels': `<Relationships>${urls.map((u, i) => `<Relationship Id="r${i}" Type="t/hyperlink" ${i ? `TargetMode="External" Target="${u}"` : `Target="${u}" TargetMode="External"`}/>`).join('')}</Relationships>` });
  const key = S.newKey(), m = await O.docMask(b, key, { manual: secret }); S.commit(key, m.result);
  assert.ok(!/zumrut|konak/i.test(await allText(m.bytes))); assert.equal(m.report.links, 3); clean(m);
  const back = await allText((await O.docRestore(m.bytes, key)).bytes);
  for (const u of [...urls, 'https://crm.local/Zumrut-Konak']) assert.ok(back.includes(u), u);
});

test('M36: içerik denetimi adı, yer imi ve ona giden alan kodu değeri taşımaz', async () => {
  const b = await word(P('<w:sdt><w:sdtPr><w:alias w:val="Zümrüt Konak alanı"/><w:tag w:val="Zümrüt Konak"/></w:sdtPr><w:sdtContent>' + R('denetim') + '</w:sdtContent></w:sdt><w:bookmarkStart w:id="0" w:name="Zumrut_Konak"/><w:bookmarkEnd w:id="0"/><w:bookmarkStart w:id="1" w:name="_Toc1"/>' + '<w:r><w:instrText> REF Zumrut_Konak \\h </w:instrText></w:r><w:hyperlink w:anchor="Zumrut_Konak">' + R('git') + '</w:hyperlink>'));
  const m = await O.docMask(b, S.newKey(), { manual: secret }), t = await allText(m.bytes);
  assert.ok(!/z[uü]mr[uü]t/i.test(t), t); assert.match(t, /w:name="Yer_1"/); assert.match(t, /w:anchor="Yer_1"/); assert.match(t, / REF Yer_1 /); assert.match(t, /w:name="_Toc1"/); clean(m);
});

test('M36: gizlenemeyen bir köşede kalan değer bitmiş dosyada yakalanır', async () => {
  const m = await O.docMask(await word(P(R('metin') + '<w:ozel w:x="Zümrüt Konak"/>')), S.newKey(), { manual: secret, dry: true });
  assert.equal(m.bytes, null); assert.equal(m.leaks.total, 1); assert.equal(m.leaks.list[0].value, 'Zümrüt Konak');
});

test('M52: grafiğin sayı verisine etiket yazılmaz; gizlenen nokta çıkarılır ve sayılır', async () => {
  const z = new JSZip(); z.file('ppt/presentation.xml', '<p:presentation/>'); z.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>bütçe 412.345 TL</a:t></a:r></a:p></p:sld>');
  z.file('ppt/charts/chart1.xml', '<c:chart><c:val><c:numRef><c:numCache><c:ptCount val="2"/><c:pt idx="0"><c:v>412345</c:v></c:pt><c:pt idx="1"><c:v>268500</c:v></c:pt></c:numCache></c:numRef></c:val></c:chart>');
  const m = await O.docMask(await z.generateAsync({ type: 'uint8array' }), S.newKey(), { manual: [{ term: '412345', label: 'TUTAR' }] });
  const x = await (await JSZip.loadAsync(m.bytes)).file('ppt/charts/chart1.xml').async('string');
  assert.equal(x, '<c:chart><c:val><c:numRef><c:numCache><c:ptCount val="2"/><c:pt idx="1"><c:v>268500</c:v></c:pt></c:numCache></c:numRef></c:val></c:chart>');
  assert.equal(m.report.chartPoints, 1); assert.equal(m.preview, 'bütçe [TUTAR_1] TL'); clean(m);
});

const ExcelJS = require('exceljs');
test('M5 + M51: Excel görselinin baytları dosyada kalmaz; grafik, metin kutusu ve görsel indirmeden önce ve sonra sayılır', async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('S'); ws.addRows([['Ad', 'Tutar'], ['Zümrüt Konak', 5]]);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  ws.addImage(wb.addImage({ buffer: png, extension: 'png' }), 'D1:E2');
  const z = await JSZip.loadAsync(await wb.xlsx.writeBuffer()), d = 'xl/drawings/drawing1.xml';
  z.file(d, (await z.file(d).async('string')).replace('</xdr:wsDr>', '<xdr:twoCellAnchor><xdr:sp><xdr:txBody><a:p><a:r><a:t>Zümrüt Konak kutu</a:t></a:r></a:p></xdr:txBody></xdr:sp></xdr:twoCellAnchor><xdr:twoCellAnchor><xdr:graphicFrame><c:chart r:id="rId9"/></xdr:graphicFrame></xdr:twoCellAnchor></xdr:wsDr>'));
  z.file('xl/charts/chart1.xml', '<c:chart><a:t>Zümrüt Konak grafik</a:t></c:chart>');
  const bytes = await z.generateAsync({ type: 'uint8array' });
  assert.deepEqual(await O.excelExtras(bytes), { charts: 1, shapes: 1, images: 1, pivots: 0, noResult: 0 });
  const book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true }), 'tr'), res = S.maskBook(book, S.newKey(), { sheets: [{ hdr: true, cols: { 0: { action: 'tag' } } }], propagate: true });
  const out = await O.excelMaskPreserve(bytes, book, res, {}), o = await JSZip.loadAsync(out.bytes);
  assert.deepEqual(Object.keys(o.files).filter(n => /media|drawing|chart/.test(n)), []);
  assert.deepEqual([out.report.images, out.report.charts, out.report.shapes], [1, 1, 1]);
  assert.ok(!/Zümrüt/.test(await allText(out.bytes)));
});

test('M6: formül sonucu kitaptan okunur ve bildirilir', async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('S'); ws.addRows([['Ad', 'Tutar', 'KDV'], ['x', 412345, { formula: 'B2*0.2', result: 82469 }]]);
  const { res } = await xlsxMask(wb, { 1: { action: 'scale' } });
  assert.deepEqual(res.near.list.map(x => [x.kind, x.where.cell]), [['formula', 'C2']]);
});

test('M22 + M66: süre hücresi 24 saat kaymaz, tarih sayılmaz; saatli tarih saatini korur', async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('S'); ws.addRows([['Ad', 'Süre', 'Saat'], ['x', 1.25, new Date(Date.UTC(2026, 2, 14, 9, 30))], ['y', 0.34375, new Date(Date.UTC(2026, 2, 15))], ['z', 2.5, null]]);
  ws.getColumn(2).numFmt = '[h]:mm'; ws.getColumn(3).numFmt = 'dd.mm.yyyy hh:mm';
  const seri = (b, a) => XLSX.read(b, {}).Sheets.S[a].v;
  const { book, res, out, key } = await xlsxMask(wb, { 0: { action: 'tag' } });
  assert.deepEqual(book.sheets[0].rows.slice(1).map(r => r[1]), ['30:00', '8:15', '60:00']);
  assert.deepEqual(['B2', 'B3', 'B4'].map(a => seri(out.bytes, a)), [1.25, 0.34375, 2.5]);
  assert.match(S.toTSV(res.sheets[0], 'tr'), /\t14\.03\.2026 09:30\n.*\t15\.03\.2026\n/);
  const plain = O.plainWorkbook(XLSX, book, res, 'tr').Sheets.S; assert.deepEqual([plain.B2.t, plain.B2.v, plain.B2.z], ['n', 1.25, '[h]:mm']); assert.match(plain.C2.z, /hh:mm$/); assert.ok(!/hh/.test(plain.C3.z));
  const t = await xlsxMask(wb, { 1: { action: 'tag' } });
  assert.equal(seri((await O.excelRestore(t.out.bytes, t.key, {})).bytes, 'B2'), 1.25, 'etiketlenen süre geri açınca yine süredir');
});

// 16 Aralık 2026: yanıt dosyasını geri açma (M13, M16, M46, M47) ve dosya okuma (M29, M55, M67, M68).
const RO = { numbers: true, dates: true, lang: 'tr' };
const bytesOf = async wb => new Uint8Array(await wb.xlsx.writeBuffer());
const iki = async () => {
  const wb = new ExcelJS.Workbook(); wb.addWorksheet('Maliyet').addRows([['Operasyon', 'Tutar', 'Tarih'], ['Mavi Köprü', 850000, new Date(Date.UTC(2026, 2, 2))], ['Demir Yol', 1045, new Date(Date.UTC(2026, 2, 16))]]);
  wb.addWorksheet('Özet').addRows([['Operasyon', 'Tutar', 'Tarih'], ['Genel', 45250, new Date(Date.UTC(2026, 0, 5))]]);
  const bytes = await bytesOf(wb), book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true }), 'tr'), key = S.newKey(); key.factor = 2; key.dayShift = -259;
  const res = S.maskBook(book, key, { sheets: [{ hdr: true, cols: { 0: { action: 'tag' }, 1: { action: 'scale' }, 2: { action: 'date' } } }, {}], propagate: true, hideSheetNames: true }); S.commit(key, res);
  return { key, out: await O.excelMaskPreserve(bytes, book, res, { hideSheetNames: true }) };
};

test('M13 + M16 + M46 + M47: AI’ın yeni sayfası, hücreleri ve formülleri döner; dokunulmamış sayfa değişmez', async () => {
  const { key, out } = await iki();
  const ai = new ExcelJS.Workbook(); await ai.xlsx.load(out.bytes);
  const y = ai.addWorksheet('Analiz'); y.addRows([['Kalem', 'Değer', 'Tarih'], ['Toplam tutar', 1702090, '2025-06-16'], ['[OPERASYON_1] en yüksek: 1.700.000 TL', 'x', new Date(Date.UTC(2025, 5, 16))], ['Satır sayısı', 1234], ['Oran', 0.5], ['Plan', 777777]]);
  y.getCell('B5').numFmt = '0%'; y.getCell('B6').numFmt = '#,##0 "TL"';
  y.getCell('A9').value = { formula: 'IF(\'Sayfa 1\'!A2="[OPERASYON_1]",1700000,0)', result: 1700000 }; y.getCell('A10').value = { formula: "SUM('Sayfa 1'!B2:B3)", result: 1702090 };
  y.getCell('D2').value = { formula: "'Sayfa 1'!B2*2", result: 3400000, shareType: 'shared', ref: 'D2:D3' }; y.getCell('D3').value = { sharedFormula: 'D2', result: 4180 };
  y.getCell('E2').dataValidation = { type: 'list', formulae: ['"[OPERASYON_1],[OPERASYON_2]"'] }; ai.definedNames.add("'Sayfa 1'!$B$2", 'enbuyuk');
  const r = await O.excelRestore(await bytesOf(ai), key, RO), w = new ExcelJS.Workbook(); await w.xlsx.load(r.bytes);
  assert.deepEqual(w.worksheets.map(s => s.name), ['Maliyet', 'Özet', 'Analiz']);
  const [m, o, a] = w.worksheets; assert.deepEqual([m.getCell('A2').value, m.getCell('B2').value, m.getCell('B3').value], ['Mavi Köprü', 850000, 1045]);
  assert.deepEqual([o.getCell('B2').value, o.getCell('C2').value.toISOString().slice(0, 10)], [45250, '2026-01-05']);
  assert.deepEqual(['B2', 'C2', 'A3', 'B4', 'B5', 'B6'].map(c => a.getCell(c).value), [851045, '2026-03-02', 'Mavi Köprü en yüksek: 850.000 TL', 1234, 0.5, 388888.5]);
  assert.equal(a.getCell('C3').value.toISOString().slice(0, 10), '2026-03-02');
  assert.deepEqual([a.getCell('A9').formula, a.getCell('A9').result], ['IF(Maliyet!A2="Mavi Köprü",850000,0)', 850000]); assert.equal(a.getCell('A10').formula, 'SUM(Maliyet!B2:B3)');
  assert.deepEqual([a.getCell('D2').formula, a.getCell('D3').formula], ['Maliyet!B2*2', 'Maliyet!B3*2'], 'paylaşılan formül');
  assert.deepEqual(a.getCell('E2').dataValidation.formulae, ['"Mavi Köprü,Demir Yol"']); assert.match(JSON.stringify(w.definedNames.model), /Maliyet'?!\$B\$2/);
  assert.deepEqual(r.unsure.map(u => [u.where, u.on]), [['Analiz!B4', false], ['Analiz!B6', true]], 'emin olunamayan yeriyle listelenir');
  const off = await O.excelRestore(await bytesOf(ai), key, { ...RO, unsure: 'off' }); const w2 = new ExcelJS.Workbook(); await w2.xlsx.load(off.bytes); assert.equal(w2.getWorksheet('Analiz').getCell('B6').value, 777777);
});

test('M16: Word yanıtındaki tutar, toplam ve tarih de döner; emin olunamayan bildirilir', async () => {
  const { key } = await iki();
  const r = await O.docRestore(await word(P(R('[OPERASYON_1] toplam ') + R('1.700') + R('.000 TL')) + P(R('İkisi 1.702.090 TL, 16–30 Haziran 2025, 12 kişi, hedef 5.000.000 TL'))), key, RO);
  assert.equal((await O.docInfo(r.bytes)).body, 'Mavi Köprü toplam 850.000 TL\nİkisi 851.045 TL, 2–16 Mart 2026, 12 kişi, hedef 2.500.000 TL');
  assert.deepEqual(r.unsure.map(u => [u.from, u.on, u.where]), [['5.000.000 TL', true, 'gövde']]);
});

test('.xls ve .ods yanıtı aynı kurallarla açılır', async () => {
  const { key, out } = await iki(), wb = XLSX.read(out.bytes, { cellDates: true, cellNF: true }); wb.Sheets['Sayfa 1'].D2 = { t: 'n', v: 1, f: 'IF(\'Sayfa 1\'!A2="[OPERASYON_1]",1,0)' }; wb.Sheets['Sayfa 1']['!ref'] = 'A1:D3';
  O.sheetjsRestore(XLSX, wb, key, RO);
  assert.deepEqual([wb.SheetNames, wb.Sheets.Maliyet.B2.v, wb.Sheets['Özet'].B2.v, wb.Sheets.Maliyet.D2.f], [['Maliyet', 'Özet'], 850000, 45250, 'IF(Maliyet!A2="Mavi Köprü",1,0)']);
});

test('M55: CSV’den gelen sayı ve tarih Excel’e sayı ve tarih olarak yazılır, kod metin kalır', () => {
  const book = { sheets: [S.makeSheet('t', S.parseTable('Ad;Maliyet;Tarih;VKN;Tutar;Not;Oran\nMavi;45250;02.03.2026;0012345678;1.250,50 TL;3000 TL ödendi;%12,5\nDemir;3.000;16.03.2026;1234567890;(90);-;8%'))] }, key = S.newKey(); key.factor = 2;
  const res = S.maskBook(book, key, { sheets: [{ hdr: true, cols: { 0: { action: 'tag' }, 1: { action: 'scale' } } }], lang: 'tr' }), ws = O.plainWorkbook(XLSX, book, res, 'tr').Sheets.t;
  assert.deepEqual(['B2', 'B3', 'E2', 'E3', 'G2', 'G3'].map(c => [ws[c].t, ws[c].v]), [['n', 90500], ['n', 6000], ['n', 1250.5], ['n', -90], ['n', 0.125], ['n', 0.08]]);
  assert.deepEqual([ws.C2.t, ws.C2.z, ws.D2.t, ws.D3.t, ws.F2.t, ws.A2.v, ws.E2.z], ['d', 'dd\\.mm\\.yyyy', 's', 's', 's', '[AD_1]', '#,##0.00" TL"']);
});

test('M29 + M67 + M68: gizli satır ve sütun, Türkçe ayırıcılı sayı, sonucu olmayan formül okunurken bilinir', async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('S'); ws.addRows([['Ad', 'Maliyet', 'Tutar', 'Oran'], ['x', 1250.75, 12507.5, 0.1], ['y', 5, 6, 0.185]]);
  ws.getColumn(2).hidden = true; ws.getRow(3).hidden = true; ws.getColumn(3).numFmt = '#,##0.00 "₺"'; ws.getColumn(4).numFmt = '0.0%'; ws.getCell('E2').value = { formula: 'B2*2' };
  const bytes = await bytesOf(wb), book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true, cellStyles: true }), 'tr'), sh = book.sheets[0];
  assert.deepEqual([sh.hiddenCols, sh.hiddenRows], [[1], [2]]); assert.equal((await O.excelExtras(bytes)).noResult, 1);
  const key = S.newKey(); key.factor = 0.7176; const res = S.maskBook(book, key, { sheets: [{ hdr: true, cols: { 1: { action: 'scale' } } }], lang: 'tr' });
  assert.equal(S.toTSV(res.sheets[0], 'tr', sh.rows).split('\n')[1].split('\t').slice(0, 4).join('|'), 'x|897,5382|12.507,50 ₺|10,0%');
  assert.equal(O.bookFromSheetJS(XLSX, XLSX.read(bytes, {}), 'en').sheets[0].rows[1][2], '12,507.50 ₺');
});

// 16 Aralık 2026, düzeltmelerin bağımsız denetimi (N3, N5, N8, N19): dosya yolları.
test('N8: ad taşıyan Excel sayı biçimi çıkan dosyada kalmaz; hücre sayı kalır, geri açınca biçim döner', async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('S'); ws.addRows([['Proje', 'Adet', 'Tutar'], ['Zümrüt Konak', 12, 100], ['Kuzey', 7, 200]]); ws.getCell('B2').numFmt = '0" Zümrüt Konak"'; ws.getCell('C2').numFmt = '0" Zümrüt Konak"'; ws.getCell('B3').numFmt = '0" kg"';
  const bytes = await bytesOf(wb), book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true, cellStyles: true }), 'tr'), key = S.newKey(); key.factor = 2;
  const res = S.maskBook(book, key, { sheets: [{ hdr: true, cols: { 0: { action: 'tag' }, 2: { action: 'scale' } } }], propagate: true, lang: 'tr' }); S.commit(key, res); assert.equal(res.leaks.total + res.near.total, 0);
  const out = await O.excelMaskPreserve(bytes, book, res, {}); assert.ok(!/Zümrüt/.test(await allText(out.bytes)));
  const w = new ExcelJS.Workbook(); await w.xlsx.load(out.bytes); assert.deepEqual(['B2', 'C2'].map(c => [w.worksheets[0].getCell(c).value, w.worksheets[0].getCell(c).numFmt]), [[12, '0" [PROJE_1]"'], [200, '0" [PROJE_1]"']]); assert.equal(w.worksheets[0].getCell('B3').numFmt, '0" kg"');
  const duz = XLSX.write(O.plainWorkbook(XLSX, book, res, 'tr'), { type: 'buffer', bookType: 'xlsx' }); assert.ok(!/Zümrüt/.test(await allText(duz)), 'biçimsiz çıktıya da son okunan dosyanın biçimleri girmez');
  const b = new ExcelJS.Workbook(); await b.xlsx.load((await O.excelRestore(out.bytes, key, RO)).bytes); assert.deepEqual(['B2', 'C2'].map(c => [b.worksheets[0].getCell(c).value, b.worksheets[0].getCell(c).numFmt]), [[12, '0" Zümrüt Konak"'], [100, '0" Zümrüt Konak"']]);
});

test('N3: Excel ve Word yanıtına eklenen KDV sütunu da açılır, pay sütunu aynen kalır', async () => {
  const { key } = await iki(), rows = [['Operasyon', 'Tutar', 'Ek', 'Pay'], ['[OPERASYON_1]', 1700000, 340000, 0.9988], ['[OPERASYON_2]', 2090, 418, 0.0012], ['Toplam', 1702090, 340418, 1]];
  const ai = new ExcelJS.Workbook(); ai.addWorksheet('Analiz').addRows(rows); const bytes = await bytesOf(ai), r = await O.excelRestore(bytes, key, RO), w = new ExcelJS.Workbook(); await w.xlsx.load(r.bytes);
  const beklenen = [['Mavi Köprü', 850000, 170000, 0.9988], ['Demir Yol', 1045, 209, 0.0012], ['Toplam', 851045, 170209, 1]]; assert.deepEqual([2, 3, 4].map(n => w.worksheets[0].getRow(n).values.slice(1)), beklenen); assert.deepEqual(r.unsure.map(u => u.from), [2090], 'yalnız yıla benzeyen sayı sorulur');
  const x = XLSX.read(bytes, { cellNF: true }), t = O.sheetjsRestore(XLSX, x, key, RO); assert.deepEqual(XLSX.utils.sheet_to_json(x.Sheets.Analiz, { header: 1 }).slice(1), beklenen); assert.equal(t.unsure.length, 1);
  const tc = v => '<w:tc>' + P(R(typeof v === 'number' ? v.toLocaleString('tr-TR', { maximumFractionDigits: 4 }) : v)) + '</w:tc>', d = await O.docRestore(await word('<w:tbl>' + rows.map(q => '<w:tr>' + q.map(tc).join('') + '</w:tr>').join('') + '</w:tbl>' + P(R('son'))), key, RO);
  assert.equal((await O.docInfo(d.bytes)).body, ['Operasyon', 'Tutar', 'Ek', 'Pay', 'Mavi Köprü', '850.000', '170.000', '0,9988', 'Demir Yol', '1.045', '209', '0,0012', 'Toplam', '851.045', '170.209', '1', 'son'].join('\n'));
});

test('N5: Word simgesinin (w:sym) ve rakamın hemen ardından gelen ad da gizlenir', async () => {
  const m = await O.docMask(await word(P(R('Proje') + '<w:r><w:sym w:font="Wingdings" w:char="F0E0"/></w:r>' + R('Zümrüt Konak')) + P(R('2026') + R('Zümrüt Konak'))), S.newKey(), { manual: secret });
  const t = await allText(m.bytes); assert.ok(!/Zümrüt|Konak/.test(t)); assert.match(t, /w:char="F0E0"/); clean(m);
});

test('N19: .ods dosyasının gizli sayfası okunurken bilinir', async () => {
  const wb = XLSX.utils.book_new(); for (const n of ['Açık', 'Gizli']) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Ad'], ['x']]), n);
  const z = await JSZip.loadAsync(XLSX.write(wb, { type: 'buffer', bookType: 'ods' })); let x = await z.file('content.xml').async('string');
  x = x.replace(/<table:table table:name="Gizli"[^>]*>/, '<table:table table:name="Gizli" table:style-name="gz">').replace('<office:automatic-styles>', '<office:automatic-styles><style:style style:name="gz" style:family="table"><style:table-properties table:display="false"/></style:style>'); z.file('content.xml', x); const bytes = await z.generateAsync({ type: 'uint8array' });
  const k = XLSX.read(bytes, { cellDates: true }); await O.markHiddenSheets(await O.checkInflate(bytes), k); assert.deepEqual(O.bookFromSheetJS(XLSX, k, 'tr').sheets.map(s => [s.name, s.hidden]), [['Açık', false], ['Gizli', true]]);
});

// Gidiş dönüş (CSV, JSON ve yapıştırma: test/gidis-donus.test.js): maskeli dosya hiç değiştirilmeden geri açılınca her hücre kaynakla aynı değerde ve türdedir.
const hucreler = wb => wb.worksheets.map(w => { const o = {}; w.eachRow(r => r.eachCell(c => { o[c.address] = c.value instanceof Date ? c.value.toISOString() : c.value; })); return [w.name, o]; });
const gun = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const XL = {
  'tablo, notta başka yazılışlar, ikinci sayfa': [[['Veri', [['Müşteri', 'Telefon', 'Tutar', 'Tarih', 'Not'], ['Selin Arıkan', '0544 765 43 21', 96400.5, gun(2025, 11, 17), 'Arıkan, Selin 96.400,50 TL; 0090 544 765 43 21'], ['Öz Gıda A.Ş.', '0212 555 01 02', -51300, gun(2025, 12, 1), '17 Kasım 2025 sonrası, 45 bin TL'], ['Kaan Uslu', '0533 000 11 22', 1250000, gun(2026, 1, 5), '1,25 milyon TL, 2. kat'], ['Toplam', null, 1295100.5]]], ['Özet', [['Ad', 'Değer'], ['Selin Arıkan', 96400.5], ['Kaan Uslu’ya', 7]]]], { 0: 'tag', 1: 'tag', 2: 'tag', 3: 'tag' }, '#,##0.00 "TL"'],
  'ölçekli tutar, kaydırılan tarih, doğru/yanlış ve boş hücre': [[['S1', [['Proje', 'Aktif', 'Tutar', 'Vade', 'Oran'], ['Mavi Köprü', true, 412345.67, gun(2026, 3, 2), 0.125], ['Demir "X" Yol', false, 0, gun(2026, 3, 16), 0.5], [null, true, 88.2, null, null], ['Kuzey', null, 2026, gun(2024, 2, 29), 1]]]], { 0: 'tag', 1: 'tag', 2: 'scale', 3: 'date' }, '#,##0.00']
};
for (const [ad, [sheets, cols, fmt]] of Object.entries(XL)) test('gidiş dönüş, Excel: ' + ad, async () => {
  const wb = new ExcelJS.Workbook(); for (const [n, rows] of sheets) { const w = wb.addWorksheet(n); w.addRows(rows); w.eachRow((r, i) => { if (i > 1) r.eachCell(c => { if (c.value instanceof Date) c.numFmt = 'dd.mm.yyyy'; else if (typeof c.value === 'number' && c.col === 3) c.numFmt = fmt; }); }); }
  const bytes = await bytesOf(wb);
  for (const factor of [2.4731, 0.7312, 0.4127]) {
    const book = O.bookFromSheetJS(XLSX, XLSX.read(bytes, { cellDates: true, cellStyles: true }), 'tr'), key = S.newKey(); key.factor = factor; key.dayShift = 147;
    const res = S.maskBook(book, key, { sheets: book.sheets.map((_, i) => ({ hdr: true, cols: i ? {} : Object.fromEntries(Object.entries(cols).map(([c, a]) => [c, { action: a }])) })), propagate: true, lang: 'tr' }); S.commit(key, res); assert.equal(res.leaks.total, 0);
    const out = await O.excelMaskPreserve(bytes, book, res, {}), t = await allText(out.bytes); for (const s of ['Arıkan', 'Köprü', '96400.5', '412345', '765 43 21']) assert.ok(!t.includes(s), s);
    const back = new ExcelJS.Workbook(); await back.xlsx.load((await O.excelRestore(out.bytes, key, RO)).bytes); const src = new ExcelJS.Workbook(); await src.xlsx.load(bytes);
    assert.deepEqual(hucreler(back), hucreler(src), 'katsayı ' + factor);
  }
});

test('gidiş dönüş, Word: paragraf, bölünmüş ad, tablo ve aynı değerin başka yazılışları', async () => {
  const tc = v => '<w:tc>' + P(R(v)) + '</w:tc>', src = await word(P(R('Selin Arıkan ile 17.11.2025 tarihli sözleşme; imza 17 Kasım 2025 günü.')) + P(R('Bedel 96.400,50 TL, kalan 48.200 TL. Tel: 0532 123 45 67 ya da +90 532 123 45 67')) + '<w:tbl>' + [['Ad', 'Tutar'], ['Selin Arıkan', '96.400,50'], ['Öz Gıda', '1.250']].map(r => '<w:tr>' + r.map(tc).join('') + '</w:tr>').join('') + '</w:tbl>' + P(R('Arı') + R('kan, Se') + R('lin imzaladı; SELİN ARIKAN')));
  const key = S.newKey(), m = await O.docMask(src, key, { manual: [{ term: 'Selin Arıkan', label: 'AD' }, { term: '17.11.2025', label: 'TARIH' }, { term: '96.400,50', label: 'TUTAR' }, { term: '0532 123 45 67', label: 'TEL' }], lang: 'tr' }); S.commit(key, m.result); clean(m);
  const t = await allText(m.bytes); for (const s of ['Arıkan', '17 Kasım', '96.400', '123 45']) assert.ok(!t.includes(s), s);
  const back = await O.docRestore(m.bytes, key, RO); assert.equal((await O.docInfo(back.bytes)).body, (await O.docInfo(src)).body); assert.deepEqual(back.unsure, []);
});

test('yanıt dosyası: Excel ve Word’e hangi başlıkla eklenirse eklensin, türetilen sütun ya çevrilir ya listelenir', async () => {
  const { key } = await iki(), T = [1700000, 2090, 96000], ad = ['[OPERASYON_1]', '[OPERASYON_2]', 'Yeni'];
  for (const h of ['KDV %20', '%20 KDV', 'Artış %10', 'Pay (TL)', 'Share (USD)', 'Adet Başına', '', 'Yıl Sonu']) for (const fn of [x => x * 0.2, x => x / 12, (x, i) => x * [0.31, 0.07, 0.55][i]]) for (const n of [3, 1]) {
    const ek = T.slice(0, n).map((x, i) => Math.round(fn(x, i) * 100) / 100), rows = [['Operasyon', 'Tutar', h], ...ek.map((e, i) => [ad[i], T[i], e])];
    const bak = (geri, r, yer) => ek.forEach((e, i) => assert.ok(Math.abs(geri[i] - e / 2) < 0.011 || r.unsure.some(u => Math.abs(Number(String(u.from).replace(/\./g, yer === 'word' ? '' : '.').replace(',', '.')) - e) < 1e-6), `${yer} · "${h}" · ${n} satır · ${e} → ${geri[i]}`));
    const ai = new ExcelJS.Workbook(); ai.addWorksheet('Analiz').addRows(rows); const bytes = await bytesOf(ai), r = await O.excelRestore(bytes, key, RO), w = new ExcelJS.Workbook(); await w.xlsx.load(r.bytes);
    bak(ek.map((_, i) => w.worksheets[0].getCell(i + 2, 3).value), r, 'excel'); assert.equal(w.worksheets[0].getCell('B2').value, 850000);
    const x = XLSX.read(bytes, { cellNF: true }), y = O.sheetjsRestore(XLSX, x, key, RO); bak(ek.map((_, i) => x.Sheets.Analiz['C' + (i + 2)].v), y, 'sheetjs');
    const tc = v => '<w:tc>' + P(R(typeof v === 'number' ? v.toLocaleString('tr-TR') : v)) + '</w:tc>', d = await O.docRestore(await word('<w:tbl>' + rows.map(q => '<w:tr>' + q.map(tc).join('') + '</w:tr>').join('') + '</w:tbl>' + P(R('son'))), key, RO), hc = (await O.docInfo(d.bytes)).body.split('\n');
    bak(ek.map((_, i) => Number(hc[(i + 1) * 3 + 2].replace(/\./g, '').replace(',', '.'))), d, 'word');
  }
});

// Üçüncü tur (27 Aralık 2026, sirdas-3-02): özet satırı n ve owners olmadan aktarılınca kontrol paneli hata verip boş kalıyordu.
test('Word: ad parçası özeti sayısıyla gelir; aynı biçim tabloda ve metinde de vardır', async () => {
  // Elle sayım: 2. paragrafta "Demirin", 4. paragrafta "Demirin" ve "Ayşenin"; sahibi (1. paragraf) başka paragrafta. 5. paragrafta sahibi aynı yerde: "Demir ailesi".
  const T = ['Ayşe Demir ile görüşüldü.', 'Demirin kapısı değişti.', 'Toplam 3 kapı.', 'Demirin faturası kesildi, Ayşenin onayı bekleniyor.', 'Ayşe Demir geldi, Demir ailesi bekliyor.'], opt = { manual: [{ term: 'Ayşe Demir', label: 'AD' }], auto: false, lang: 'tr' };
  const m = await O.docMask(await word(T.map(t => P(R(t))).join('')), S.newKey(), opt), near = m.near;
  assert.equal(m.leaks.total, 0); assert.equal(near.total, 1, 'yalnız sahibi aynı paragrafta olan sayılır');
  assert.deepEqual(near.list.map(x => [x.value, x.kind, x.n, x.owners]), [['Demir', 'piece', undefined, undefined], ['Demir', 'pieceSum', 2, 1], ['Ayşe', 'pieceSum', 1, 1]]);
  assert.ok(near.list.every(x => x.where && x.where.place), 'yer her satırda var'); assert.deepEqual(near.piece, { rows: 1, n: 1, words: 2, rest: 3 });
  // Kullanıcının "açık kalsın" dediği sözcük listeden düşer, sayısı left'te kalır; toplam eksiye inmez.
  const y = (await O.docMask(await word(T.map(t => P(R(t))).join('')), S.newKey(), { ...opt, ignored: ['demir', 'ayşe'], dry: true })).near;
  assert.deepEqual([y.total, y.list.length, y.left], [0, 0, 4]);
});
