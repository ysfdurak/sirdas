/*
 * Sırdaş ofis katmanı: Excel, Word ve PowerPoint dosyalarını biçimini koruyarak maskeler ve geri açar; PDF'ten metin çıkarır.
 * Tarayıcıda ve Node'da (MCP) aynı kod çalışır. Kütüphaneler dışarıdan verilir: SirdasOfis.init({ ExcelJS, JSZip, pdfjsLib }).
 *
 * İlke: biçim (renk, yazı tipi, sütun genişliği, sayı biçimi, paragraf düzeni) kalır; değeri sızdırabilecek her şey
 * temizlenir: formüller değere çevrilir, notlar, veri doğrulama listeleri, koşullu biçim kuralları, tablolar, tanımlı adlar,
 * görseller (Excel), belge özellikleri (yazar, şirket), yorum yazarları, küçük resim ve gömülü nesneler.
 */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./core.js') : root.Sirdas);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SirdasOfis = api;
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';
  const lib = {};
  const init = deps => Object.assign(lib, deps);
  const need = n => { if (!lib[n]) throw new Error('missing_lib_' + n); return lib[n]; };

  /* ================= Excel (biçimi koruyarak) ================= */
  /**
   * bytes: özgün .xlsx; book: Sirdas.makeSheet ile okunmuş kitap (pos bilgisiyle); res: maskBook tam sonucu (keepRows 0).
   * Dönüş: { bytes, report }
   */
  /**
   * Notları (yorumları) ExcelJS'e vermeden önce dosyadan söker: hem değer sızdırırlar hem de bazı programların
   * ürettiği not biçimleri ExcelJS'te okunamaz. Dönüş: { bytes, notes }
   */
  /**
   * Office/Excel dosyasını gerçekten açarak içerik boyutunu sayar ve sınırı aşınca durur.
   * Zip dizinindeki boyut dosyanın kendi beyanıdır; yanlış beyanlı bir dosya S.checkZip'i geçebilir. Burada
   * her parça akışla açılır, açılan bayt sayılır; sınır geçilince akış durdurulur, bellek şişmeden hata verilir.
   * Dönüş: yüklenmiş JSZip nesnesi (tekrar yüklemeye gerek yok).
   */
  async function checkInflate(bytes, limits = S.LIMITS) {
    if (!S.checkZip(bytes, limits)) return null; // zip değil (ör. eski .xls): ölçülecek parça yok
    const zip = await need('JSZip').loadAsync(bytes);
    const files = Object.values(zip.files).filter(f => !f.dir);
    let total = 0;
    for (const f of files) {
      await new Promise((ok, no) => {
        const st = f.internalStream('uint8array');
        let stopped = false;
        st.on('data', d => {
          if (stopped) return;
          total += d.length;
          if (total > limits.inflated) {
            stopped = true;
            st.pause();
            no(S.limitError('too_big_inflated', { total, entries: files.length, measured: true }));
          }
        }).on('error', e => { if (!stopped) no(e); }).on('end', () => { if (!stopped) ok(); }).resume();
      });
    }
    return zip;
  }
  // Sonucu kaydedilmemiş formül (başka bir programın yazdığı, Excel'de hiç açılmamış dosya): hücre boş okunur.
  const NO_RESULT = /<c\b(?![^>]*\bt="str")[^>]*>\s*<f\b[^>]*(?:\/>|>[^<]*<\/f>)\s*(?:<v\s*\/>|<v>\s*<\/v>)?\s*<\/c>/g;
  /** Excel dosyasında biçimli çıktıya girmeyecek öğeler: { charts, shapes, images, pivots, noResult }. Kullanıcı indirmeden önce görür. */
  async function excelExtras(zip) {
    const x = { charts: 0, shapes: 0, images: 0, pivots: 0, noResult: 0 };
    if (zip instanceof Uint8Array) zip = await checkInflate(zip);
    if (!zip) return x;
    for (const n of Object.keys(zip.files)) {
      if (/^xl\/pivotTables\/[^/]+\.xml$/.test(n)) x.pivots++;
      if (/^xl\/chartsheets\/[^/]+\.xml$/.test(n)) x.charts++;
      if (/^xl\/worksheets\/[^/]+\.xml$/.test(n)) { const w = await zip.file(n).async('string'); if (/<picture\b/.test(w.slice(-20000))) x.images++; x.noResult += (w.match(NO_RESULT) || []).length; }
      if (!/^xl\/drawings\/[^/]+\.xml$/.test(n)) continue;
      const d = await zip.file(n).async('string');
      x.charts += (d.match(/<(?:c|cx):chart\b/g) || []).length; x.images += (d.match(/<xdr:pic\b/g) || []).length; x.shapes += (d.match(/<xdr:(?:sp|cxnSp)\b/g) || []).length;
    }
    return x;
  }
  /**
   * Biçimli çıktıya girmeyecek parçaları ExcelJS'e vermeden dosyadan söker: notlar, çizimler (grafik, görsel, metin kutusu),
   * resim dosyaları ve tablo tanımları. Hem değer sızdırırlar (görselin asıl baytları dosyada kalıyordu) hem de bazı
   * programların yazdığı biçimleri ExcelJS okuyamaz. Dönüş: { bytes, notes, tables, extras }
   */
  async function stripNotes(bytes) {
    const zip = await checkInflate(bytes), extras = await excelExtras(zip);
    let notes = 0, tables = 0;
    for (const n of Object.keys(zip.files)) {
      if (/^xl\/tables\//.test(n)) tables++;
      if (/^xl\/(comments[^/]*\.xml|(comments|threadedComments|persons|drawings|charts|media|tables)\/.*)$/.test(n)) {
        if (/comment[^/]*\.xml$/.test(n) && !/threaded/.test(n)) notes += ((await zip.file(n).async('string')).match(/<(?:\w+:)?comment\b/g) || []).length;
        zip.remove(n);
      }
    }
    for (const n of Object.keys(zip.files)) {
      if (/^xl\/worksheets\/_rels\/.*\.rels$/.test(n)) {
        const x = await zip.file(n).async('string');
        zip.file(n, x.replace(/<Relationship\b[^>]*Type="[^"]*\/(comments|vmlDrawing|threadedComment|drawing|image|table)"[^>]*?(\/>|><\/Relationship>)/g, ''));
      } else if (/^xl\/worksheets\/[^/]+\.xml$/.test(n)) {
        const x = await zip.file(n).async('string');
        zip.file(n, x.replace(/<(?:legacyDrawing|legacyDrawingHF|drawing|picture)\b[^>]*?(?:\/>|><\/(?:legacyDrawing|legacyDrawingHF|drawing|picture)>)/g, '').replace(/<tableParts\b[^>]*\/>|<tableParts\b[\s\S]*?<\/tableParts>/g, ''));
      } else if (n === '[Content_Types].xml') {
        const x = await zip.file(n).async('string');
        zip.file(n, x.replace(/<Override\b[^>]*PartName="\/xl\/(comments|threadedComments\/|persons\/|drawings\/|charts\/|tables\/)[^"]*"[^>]*\/>/g, ''));
      }
    }
    return { bytes: await zip.generateAsync({ type: 'uint8array' }), notes, tables, extras };
  }
  // Saat dilimi köprüsü: SheetJS tarihleri yerel saatle ("2 Mart 00:00 bu bilgisayarda"), ExcelJS ise UTC ile
  // okur/yazar. Dönüştürmeden yazınca İstanbul'da 2 Mart 1 Mart'a dönüyor, New York'ta hücreye saat kesri ekleniyordu.
  // Excel'in kendisi saat dilimi tutmaz; ekranda görünen gün ve saat iki yönde de aynı kalmalı.
  // Excel 1900'ü artık yıl sayar: 1 Mart 1900'den önceki seri numaralarında (süre, yalnız saat) SheetJS ile ExcelJS bir gün ayrı düşer.
  const eski = d => (d.getTime() < Date.UTC(1900, 2, 1) ? 864e5 : 0);
  const toExcelDate = d => { const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds())); return new Date(x.getTime() - eski(x)); };
  const fromExcelDate = d0 => { const d = new Date(d0.getTime() + eski(d0)); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()); };
  async function excelMaskPreserve(bytes, book, res, cfg = {}) {
    const ExcelJS = need('ExcelJS');
    const wb = new ExcelJS.Workbook();
    const pre = await stripNotes(bytes);
    await wb.xlsx.load(pre.bytes);
    const rep = { formulas: 0, notes: pre.notes, charts: pre.extras.charts, shapes: pre.extras.shapes, pivots: pre.extras.pivots, images: pre.extras.images, tables: pre.tables, validations: 0, conditional: 0, links: 0, definedNames: 0, sheetsRemoved: 0, columnsRemoved: 0, headerFooter: 0 };
    const FORMULA = ExcelJS.ValueType.Formula;
    // Önce tüm sayfaları adıyla eşle (ad değiştirme sırasında çakışma olmasın).
    const pairs = res.sheets.map(so => ({ so, sh: book.sheets[so.index], ws: wb.getWorksheet(book.sheets[so.index].name) }));
    for (const ws of wb.worksheets.slice()) if (!pairs.some(p => p.ws === ws)) { wb.removeWorksheet(ws.id); rep.sheetsRemoved++; }
    for (const { so, sh, ws } of pairs) {
      if (!ws) continue;
      if (!so.include) { wb.removeWorksheet(ws.id); rep.sheetsRemoved++; continue; }
      const r0 = r => (sh.pos ? sh.pos.r[r] : r) + 1, c0 = c => (sh.pos ? sh.pos.c0 : 0) + c + 1;
      so.rows.forEach((row, r) => row.forEach((v, c) => {
        const cell = ws.getCell(r0(r), c0(c));
        if (cell.isMerged && cell.master !== cell) return;
        const val = S.cellValue(v);
        const had = cell.value;
        if ((val === '' || val == null) && (had == null || had === '')) return;
        if (v && v.raw !== undefined && cell.type !== FORMULA && typeof had === 'number') return; // ad sayı biçiminde: hücre sayı kalır, biçim aşağıda temizlenir
        const changed = !!(v && v.p), formula = cell.type === FORMULA, link = !!cell.hyperlink;
        if (formula) rep.formulas++;
        if (link) rep.links++;
        // Değişmeyen hücreye dokunulmaz: yeniden yazmak süreleri 24 saat kaydırıyor (30:00 → 54:00), biçimli metni düzleştiriyordu.
        if (!changed && val !== '' && val != null && !link) {
          if (!formula) return;
          const res0 = cell.result; if (typeof res0 === 'number' || res0 instanceof Date) { cell.value = res0; return; }
        }
        cell.value = val === '' ? null : val instanceof Date ? toExcelDate(val) : val;
      }));
      ws.eachRow({ includeEmpty: false }, row => row.eachCell({ includeEmpty: false }, cell => {
        if (cell.type === FORMULA) { cell.value = null; rep.formulas++; }
        if (cell._comment) { cell._comment = undefined; rep.notes++; }
      }));
      for (const n of Object.keys(ws.tables || {})) { ws.removeTable(n); rep.tables++; }
      const dv = ws.dataValidations && ws.dataValidations.model ? Object.keys(ws.dataValidations.model).length : 0;
      if (dv) { rep.validations += dv; ws.dataValidations.model = {}; }
      if (ws.conditionalFormattings && ws.conditionalFormattings.length) { rep.conditional += ws.conditionalFormattings.length; ws.conditionalFormattings = []; }
      ws._media = [];
      const hf = ws.headerFooter || {};
      for (const k of ['oddHeader', 'oddFooter', 'evenHeader', 'evenFooter', 'firstHeader', 'firstFooter']) if (hf[k]) { hf[k] = null; rep.headerFooter++; }
      for (const c of so.dropped.slice().sort((a, b) => b - a)) { ws.spliceColumns(c0(c), 1); rep.columnsRemoved++; }
    }
    wb.media = [];
    if (cfg.hideSheetNames) {
      let i = 0; const tmp = [];
      for (const { so, ws } of pairs) if (ws && so.include && wb.getWorksheet(ws.id)) { ws.name = '__s' + (i++); tmp.push([ws, so.outName]); }
      for (const [ws, n] of tmp) ws.name = n.slice(0, 31);
    }
    try { rep.definedNames = (wb.definedNames.model || []).length; wb.definedNames.model = []; } catch { /* eski sürüm */ }
    for (const k of ['company', 'manager', 'title', 'subject', 'keywords', 'category', 'description']) wb[k] = '';
    wb.creator = wb.lastModifiedBy = 'Sırdaş';
    let out = new Uint8Array(await wb.xlsx.writeBuffer());
    if (Object.keys(res.formats || {}).length) out = await mapFormats(out, z => res.formats[z] || z);
    return { bytes: out, report: rep };
  }
  /** Sayı biçimlerindeki yazıyı değiştirir: 0" Zümrüt Konak" → 0" [PROJE_1]" (hücreler sayı kalır). */
  async function mapFormats(bytes, fn) {
    const zip = await need('JSZip').loadAsync(bytes), n = 'xl/styles.xml', f = zip.file(n); if (!f) return bytes;
    const x = await f.async('string'), y = x.replace(/(<numFmt\b[^>]*?\bformatCode=")([^"]*)"/g, (m, a, z) => { const o = S.decodeXml(z), q = fn(o); return q === o ? m : a + S.encodeXml(q, true) + '"'; });
    if (y === x) return bytes; zip.file(n, y); return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }
  const openFormat = key => z => (/\[[^\]]*\d\]/.test(z) ? S.restoredToText(S.restoreText(z, key, { numbers: false, dates: false }).parts) : z);
  /** .ods'ta gizli sayfa: SheetJS okumaz (tablo biçiminde table:display="false"). Kitaba .xlsx'teki gibi işlenir. */
  async function markHiddenSheets(zip, wb) {
    const f = zip && zip.file && zip.file('content.xml'); if (!f) return;
    const x = await f.async('string'), off = new Set(); for (const m of x.matchAll(/<style:style\b([^>]*)>((?:(?!<\/style:style>)[\s\S])*?)<\/style:style>/g)) if (/style:family="table"/.test(m[1]) && /table:display="false"/.test(m[2])) off.add((m[1].match(/style:name="([^"]*)"/) || [])[1]);
    const names = new Set(); if (off.size) for (const m of x.matchAll(/<table:table\b([^>]*)>/g)) if (off.has((m[1].match(/table:style-name="([^"]*)"/) || [])[1])) names.add(S.decodeXml((m[1].match(/table:name="([^"]*)"/) || [, ''])[1]));
    if (!names.size) return;
    wb.Workbook = wb.Workbook || {}; wb.Workbook.Sheets = wb.SheetNames.map((n, i) => ({ ...((wb.Workbook.Sheets || [])[i] || {}), name: n, Hidden: names.has(n) ? 1 : 0 }));
  }

  /** Geri açmada adı değişecek sayfalar: { maskeliAd: gerçekAd } (aynı adlı sayfa zaten varsa değişmez) */
  function sheetRenames(names, key) {
    const used = new Set(names), map = {};
    for (const n of names) { const real = (key.sheetNames[n] || '').slice(0, 31); if (real && !used.has(real)) { map[n] = real; used.add(real); } }
    return map;
  }
  const fmtHint = z => { const f = String(z || ''); return { pct: /%/.test(f.replace(/"[^"]*"/g, '')), cur: /[₺$€£]|\b(?:TL|TRY|USD|EUR|GBP)\b/.test(f) }; };
  /** Dosya genelinde sayaç: kaç yer açıldı, hangi etiketler bilinmiyor, hangi sayı ve tarihlerden emin olunamadı (yeriyle). */
  function tally() {
    const unknown = new Set(), T = { done: 0, blocked: 0, unsure: [], add(r, where) { T.done += +r.changed || 0; T.blocked += +r.blocked || 0; (r.unknown || []).forEach(u => unknown.add(u)); for (const u of r.unsure || []) T.unsure.push({ ...u, where }); return r; }, end: x => ({ ...x, done: T.done, blocked: T.blocked, unknown: [...unknown], unsure: T.unsure }) };
    return T;
  }
  /**
   * Yapay zekânın döndürdüğü Excel'i biçimini koruyarak geri açar. Başlık satırı: ilk dolu satır.
   * Sütun, gönderildiği sayfa ve başlıkla tanınır; yeni sayfa ve hücrelerdeki sayılar değeriyle. Formüllerdeki etiket, sayfa adı ve
   * maskeli sabitler de döner. Dönüş: { bytes, done, unknown, unsure:[{ from, to, on, where }], lost (dosyada kalamayan grafik, şekil, özet tablo) }
   * opts.maskedPlaces: yer bildiriminde gerçek sayfa adı yazılmaz (MCP: yapay zekâya gider)
   */
  async function excelRestore(bytes, key, opts = {}) {
    opts = { T: S.tokenIndex(key), ...opts };
    const ExcelJS = need('ExcelJS');
    const wb = new ExcelJS.Workbook();
    const lost = await excelExtras(await checkInflate(bytes));
    try { await wb.xlsx.load(bytes); } catch { await wb.xlsx.load((await stripNotes(bytes)).bytes); }
    const T = tally(), FORMULA = ExcelJS.ValueType.Formula, ren = sheetRenames(wb.worksheets.map(w => w.name), key);
    const textOf = v => v && typeof v === 'object' && !(v instanceof Date) ? (v.richText ? v.richText.map(x => x.text).join('') : v.text != null ? String(v.text) : null) : v;
    const fx = (f, where) => { const r = S.restoreFormula(f, key, opts, ren); T.add({ ...r, changed: r.changed ? 1 : 0 }, where); return r.formula; };
    let formulas = 0;
    for (const ws of wb.worksheets) {
      let headRow = 0; const heads = {}, fs = [], name = (!opts.maskedPlaces && ren[ws.name]) || ws.name;
      ws.eachRow({ includeEmpty: false }, (row, n) => { if (headRow) return; headRow = n; row.eachCell((c, ci) => { heads[ci] = c.isMerged && c.master !== c ? null : textOf(c.value); }); }); // birleşik başlığın öteki hücreleri boştur; ExcelJS onlarda da ilk hücrenin yazısını verir
      const first = Math.min(...Object.keys(heads).filter(k => heads[k] != null && String(heads[k]).trim()).map(Number)) - S.headAt(key, ws.name), body = [];
      ws.eachRow({ includeEmpty: false }, (row, n) => { if (n <= headRow) return; const a = []; row.eachCell({ includeEmpty: false }, (c, ci) => { const v = c.type === FORMULA ? c.result : textOf(c.value); if (typeof v === 'number' || typeof v === 'string') a[ci - first] = v; }); body.push(a); });
      const hs = []; for (const ci in heads) hs[ci - first] = heads[ci]; const cols = S.answerColumns(key, ws.name, Array.from(hs, h => h ?? ''), body, opts.lang);
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        let label = ''; row.eachCell({ includeEmpty: false }, c => { const v = textOf(c.value); if (!label && typeof v === 'string' && !(c.type === FORMULA)) label = v; });
        row.eachCell({ includeEmpty: false }, (cell, ci) => {
          if (cell.isMerged && cell.master !== cell) return;
          const o = Object.assign({ typed: true }, opts, { sheet: ws.name, idx: ci - first, label, at: cell.address, ...fmtHint(cell.numFmt) }), head = n > headRow && heads[ci] != null ? String(heads[ci]) : n > headRow ? '' : null; if (n > headRow && cols[ci - first]) o.col = cols[ci - first];
          if (cell.type === FORMULA) { fs.push({ cell, f: cell.formula, v: cell.value, res: cell.result, o, head }); return; }
          let v = textOf(cell.value); if (v == null) return;
          if (v instanceof Date) v = fromExcelDate(v);
          if (n === headRow && S.sentHead(key, ws.name, v)) { o.numbers = false; o.dates = false; }
          const r = T.add(S.restoreValue(v, key, o, head), `${name}!${cell.address}`);
          if (r.changed) cell.value = r.value instanceof Date ? toExcelDate(r.value) : r.value;
        });
      });
      // Paylaşılan formüller birbirine bağlıdır: önce hepsi okunur, sonra her hücreye kendi formülü yazılır.
      for (const { cell, f, v, res, o, head } of fs) {
        formulas++;
        // Dışarı istek atan formül yazıya çevrilir: gerçek değerli bir hücreyi adrese gönderemez (core.js › riskyFormula).
        if (S.riskyFormula(f)) { T.add({ changed: 0, blocked: 1 }); cell.value = '=' + String(f).replace(/^=/, ''); continue; }
        const out = { formula: fx(f, `${name}!${cell.address}`) };
        if (v.shareType === 'array') { out.shareType = 'array'; out.ref = v.ref; }
        if (res != null && (typeof res !== 'object' || res instanceof Date)) { const r = S.restoreValue(res instanceof Date ? fromExcelDate(res) : res, key, o, head); out.result = r.value instanceof Date ? toExcelDate(r.value) : r.value; }
        cell.value = out;
      }
      const list = x => Array.isArray(x) && x.forEach((f, i) => { if (typeof f === 'string') x[i] = fx(f, `${name}`); });
      const dv = ws.dataValidations && ws.dataValidations.model; for (const k in dv || {}) if (dv[k]) list(dv[k].formulae);
      for (const c of ws.conditionalFormattings || []) for (const rule of c.rules || []) list(rule.formulae);
    }
    if (formulas) wb.calcProperties = { ...wb.calcProperties, fullCalcOnLoad: true };
    try { const m = wb.definedNames.model; if (m && m.length) wb.definedNames.model = m.map(d => ({ ...d, ranges: d.ranges.map(x => S.restoreFormula(x, key, { numbers: false }, ren).formula) })); } catch { /* okunamayan tanımlı ad olduğu gibi kalır */ }
    const left = new Map(wb.worksheets.filter(w => ren[w.name]).map(w => [w, ren[w.name]])); let i = 0;
    for (const w of left.keys()) w.name = '__g' + i++;
    for (const [w, n] of left) w.name = n;
    return T.end({ bytes: await mapFormats(new Uint8Array(await wb.xlsx.writeBuffer()), openFormat(key)), lost: { charts: lost.charts, shapes: lost.shapes, pivots: lost.pivots } });
  }
  /** .xls ve .ods: SheetJS kitabını yerinde geri açar (web ve MCP ortak). Dönüş: { done, unknown, unsure } */
  function sheetjsRestore(XLSX, wb, key, opts = {}) {
    opts = { T: S.tokenIndex(key), ...opts };
    const T = tally(), ren = sheetRenames(wb.SheetNames, key);
    for (const n of wb.SheetNames) {
      const ws = wb.Sheets[n]; if (!ws || !ws['!ref']) continue;
      const rg = XLSX.utils.decode_range(ws['!ref']), at = (r, c) => ws[XLSX.utils.encode_cell({ r, c })], labels = {}, heads = [], body = [];
      for (let c = rg.s.c; c <= rg.e.c; c++) { const h = at(rg.s.r, c); heads.push(h ? String(h.v) : ''); }
      for (let r = rg.s.r + 1; r <= rg.e.r; r++) body.push(heads.map((_, i) => { const x = at(r, rg.s.c + i); return x && (x.t === 'n' || x.t === 's') ? x.v : null; }));
      // Başta boş kalan sütun dosyada kırpılmışsa sıra numaraları maskelerkenki yerine oturtulur
      const ek = heads.some(h => h.trim()) ? Math.max(0, S.headAt(key, n) - heads.findIndex(h => h.trim())) : 0; for (let k = 0; k < ek; k++) { heads.unshift(''); for (const b of body) b.unshift(null); }
      const cols = S.answerColumns(key, n, heads, body, opts.lang);
      for (const addr of Object.keys(ws)) {
        if (addr[0] === '!') continue;
        const cell = ws[addr], pos = XLSX.utils.decode_cell(addr), where = `${(!opts.maskedPlaces && ren[n]) || n}!${addr}`;
        if (cell.f && S.riskyFormula(cell.f)) { T.add({ changed: 0, blocked: 1 }); cell.v = '=' + String(cell.f).replace(/^=/, ''); cell.t = 's'; delete cell.f; delete cell.F; delete cell.w; continue; }
        if (cell.f) { const r = S.restoreFormula(cell.f, key, opts, ren); T.add({ ...r, changed: r.changed ? 1 : 0 }, where); cell.f = r.formula; }
        const val = ['d', 'n'].includes(cell.t) ? cell.v : cell.t === 's' ? String(cell.v) : null; if (val == null) continue;
        if (labels[pos.r] === undefined) { labels[pos.r] = ''; for (let c = rg.s.c; c <= rg.e.c; c++) { const x = at(pos.r, c); if (x && x.t === 's') { labels[pos.r] = String(x.v); break; } } }
        const h = at(rg.s.r, pos.c), sent = pos.r === rg.s.r && S.sentHead(key, n, val), r = S.restoreValue(val, key, Object.assign({ typed: true }, opts, sent ? { numbers: false, dates: false } : {}, { sheet: n, idx: pos.c - rg.s.c + ek, label: labels[pos.r], at: addr, ...fmtHint(cell.z), ...(pos.r > rg.s.r ? { col: cols[pos.c - rg.s.c + ek] } : {}) }), pos.r > rg.s.r ? (h ? String(h.v) : '') : null);
        if (!cell.f) T.add(r, where);
        if (cell.z) cell.z = openFormat(key)(cell.z);
        if (r.changed) { cell.v = r.value; cell.t = r.value instanceof Date ? 'd' : typeof r.value === 'number' ? 'n' : typeof r.value === 'boolean' ? 'b' : 's'; delete cell.w; delete cell.h; delete cell.r; }
      }
    }
    const sheets = {}; wb.SheetNames = wb.SheetNames.map(n => { sheets[ren[n] || n] = wb.Sheets[n]; return ren[n] || n; }); wb.Sheets = sheets;
    for (const d of (wb.Workbook && wb.Workbook.Names) || []) if (d.Ref) d.Ref = S.restoreFormula(d.Ref, key, { numbers: false }, ren).formula;
    return T.end({});
  }

  /* ================= Word ve PowerPoint ================= */
  const SKIP = /(^|\/)(styles|stylesWithEffects|theme\d*|fontTable|settings|webSettings|numbering|presProps|viewProps|tableStyles|fonts|glossary\/styles)\.xml$/;
  const TEXT_TAGS = ['w:t', 'w:delText', 'w:instrText', 'a:t', 'm:t', 'c:v', 'cx:pt', 'cx:v', 'p:text']; // p:text: eski PowerPoint yorumları
  const BREAKS = { 'w:br': '\n', 'w:cr': '\n', 'w:tab': '\t', 'w:ptab': '\t', 'a:br': '\n', 'w:noBreakHyphen': '-', 'w:softHyphen': '\u00ad', 'w:sym': ' ' }; // w:sym: simge yazı tipinden işaret (ok, onay); okunmazsa iki yanındaki sözcükler yapışık görünür
  const PARA_TAGS = ['w:p', 'a:p', 'c:pt', 'c:tx'];
  function kindOf(zip) { return zip.file('word/document.xml') ? 'docx' : zip.file('ppt/presentation.xml') ? 'pptx' : null; }
  const num = n => +(n.match(/(\d+)\.xml$/) || [0, 0])[1];
  /** İşlenecek XML parçaları, okuma sırasıyla: belge gövdesi / slaytlar önce. */
  function textParts(zip, kind) {
    const all = Object.keys(zip.files).filter(n => !zip.files[n].dir && (n.endsWith('.xml') || SVG.test(n)) && !SKIP.test(n));
    const main = kind === 'docx'
      ? ['word/document.xml']
      : all.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
    const rest = all.filter(n => !main.includes(n) && (n.startsWith(kind === 'docx' ? 'word/' : 'ppt/') || /^customXml\/item\d+\.xml$/.test(n) || n === 'docProps/app.xml'));
    return { main, rest };
  }
  // Office'in SVG görselleri (simge, yapıştırılan çizim) XML'dir ve <text> içinde düz yazı taşır: gövde gibi maskelenir.
  const SVG = /^(word|ppt)\/media\/[^/]+\.svg$/i, SVG_TAGS = ['text', 'tspan', 'textPath', 'title', 'desc', 'svg:text', 'svg:tspan', 'svg:textPath', 'svg:title', 'svg:desc'];
  function scanPart(name, xml, main) {
    const opt = SVG.test(name) ? { textTags: SVG_TAGS, paraTags: ['text', 'svg:text', 'title', 'desc'] } : name === 'docProps/app.xml' ? { textTags: ['vt:lpstr'] } : /^customXml\//.test(name) ? {} : { textTags: TEXT_TAGS, paraTags: PARA_TAGS, breaks: BREAKS };
    return { name, xml, nodes: S.xmlScan(xml, opt), main };
  }
  async function loadParts(bytes, before) {
    const zip = await checkInflate(bytes);
    const kind = kindOf(zip); if (!kind) throw new Error('not_office');
    if (before) await before(zip);
    const { main, rest } = textParts(zip, kind);
    const parts = [];
    for (const name of main.concat(rest)) parts.push(scanPart(name, await zip.file(name).async('string'), main.includes(name)));
    return { zip, kind, parts };
  }
  /**
   * Metin grupları: [{ part, nodes, view }]. Bir paragrafta görünen metin, izlenen silme ve alan kodu ayrı okunur:
   * "Müşteri: <silinen>Proje Atlas</silinen><eklenen>Zümrüt Projesi</eklenen>" birleşik okunursa iki ad birbirine yapışır ve bulunamaz.
   */
  const viewOf = n => (n.tag === 'w:instrText' ? 'field' : n.tag === 'w:delText' || /(^|\/)(del|moveFrom)(\/|$)/.test(n.path) ? 'del' : 'main');
  function groupsOf(parts) {
    const gs = [];
    for (const p of parts) {
      const m = new Map();
      for (const n of p.nodes) { if (n.kind !== 'text') continue; const view = viewOf(n), id = n.group + view; let g = m.get(id); if (!g) { g = { part: p, nodes: [], view, para: n.group }; m.set(id, g); gs.push(g); } g.nodes.push(n); }
    }
    return gs.filter(g => g.nodes.some(n => !n.brk));
  }
  const joinNodes = g => g.nodes.map(n => n.value).join('');
  /** Grubun belgede durduğu yer: { where, n }. Gövde dışındaki metin de dosyayla gider, bu yüzden ayrı bölüm olarak gösterilir. */
  function placeOf(g, slideOf) {
    const n = g.part.name;
    if (g.view === 'del') return { where: 'deleted' };
    if (g.view === 'field') return { where: 'field' };
    if (g.part.main) return { where: 'body' };
    for (const [re, where] of [[/^word\/header/, 'header'], [/^word\/footer/, 'footer'], [/comments?[^/]*\.xml$/i, 'comment'], [/^word\/footnotes/, 'footnote'], [/^word\/endnotes/, 'endnote'], [/\/charts\//, 'chart'], [/^ppt\/(slideLayouts|slideMasters|notesMasters|handoutMasters)\//, 'template']]) if (re.test(n)) return { where };
    if (/^ppt\/notesSlides\//.test(n)) return { where: 'notes', n: slideOf[n] || num(n) };
    return { where: 'other' };
  }
  const HEADS = {
    tr: { header: 'üst bilgi', footer: 'alt bilgi', comment: 'yorumlar', footnote: 'dipnotlar', endnote: 'sonnotlar', notes: 'konuşmacı notu, slayt {n}', chart: 'grafik', template: 'slayt şablonu', deleted: 'izlenen silmeler', field: 'alan kodları', other: 'belgenin diğer yerleri', body: 'gövde', attr: 'özellik ya da ad', link: 'bağlantı' },
    en: { header: 'header', footer: 'footer', comment: 'comments', footnote: 'footnotes', endnote: 'endnotes', notes: 'speaker notes, slide {n}', chart: 'chart', template: 'slide template', deleted: 'tracked deletions', field: 'field codes', other: 'other parts of the file', body: 'body', attr: 'property or name', link: 'link' }
  };
  const STOCK = /^(Click (to edit|icon to)|(Second|Third|Fourth|Fifth) level$|Asıl .*(tıklat|düzenle)|(İkinci|Üçüncü|Dördüncü|Beşinci) düzey$|[\d./-]+$|‹#›$)/i;
  const placeName = (p, lang) => (HEADS[lang === 'en' ? 'en' : 'tr'][p.where] || p.where).replace('{n}', p.n || '');
  async function notesMap(zip) {
    const o = {};
    for (const n of Object.keys(zip.files)) { const m = n.match(/^ppt\/notesSlides\/_rels\/(.+\.xml)\.rels$/); if (m) { const t = (await zip.file(n).async('string')).match(/slides\/slide(\d+)\.xml/); if (t) o['ppt/notesSlides/' + m[1]] = +t[1]; } }
    return o;
  }
  /** Gövde metni ve ardından "── üst bilgi ──" başlıklı bölümler. texts[i]: i. grubun metni (asıl ya da maskeli). */
  function fullText(groups, texts, slideOf, lang) {
    const body = [], sec = new Map(), seen = new Set();
    groups.forEach((g, i) => {
      const t = texts[i], p = placeOf(g, slideOf);
      if (g.part.name === 'docProps/app.xml' || (p.where === 'template' && STOCK.test(t.trim()))) return; // Office'in kendi yazıları
      if (p.where === 'body') { body.push(t); if (t.trim()) seen.add(t.trim()); return; }
      if (!/[\p{L}\p{N}]/u.test(t) || (p.where === 'field' && /^\s*(PAGE|NUMPAGES|TOC|PAGEREF|REF|SEQ|DATE|TIME)\b/i.test(t) && !/"/.test(t))) return;
      const h = placeName(p, lang); if (!sec.has(h)) sec.set(h, { where: p.where, lines: [] });
      const s = sec.get(h), one = t.replace(/\s*\n\s*/g, '\n').trim();
      if (['chart', 'template', 'other'].includes(p.where) && (s.lines.includes(one) || (p.where === 'other' && seen.has(one)))) return;
      s.lines.push(one);
    });
    const order = ['header', 'footer', 'footnote', 'endnote', 'comment', 'deleted', 'notes', 'chart', 'field', 'template', 'other'];
    const list = [...sec].sort((a, b) => order.indexOf(a[1].where) - order.indexOf(b[1].where));
    return { body: body.join('\n'), text: body.join('\n') + list.map(([h, s]) => `\n\n── ${h} ──\n${s.lines.join('\n')}`).join(''), sections: list.map(([h, s]) => ({ where: s.where, title: h, lines: s.lines.length })), count: body.length };
  }
  /**
   * Görseller maskelenmez (resimdeki yazı metin değildir). Kullanıcının kendi dosyasında neye bakacağını bilmesi için
   * görsellerin yerini listeler: PowerPoint'te slayt numarası, Word'de paragraf sırası ve yanındaki metin,
   * üst/alt bilgi ve slayt şablonları ayrıca. Hiçbir şey değiştirmez.
   */
  const BLIP = /<a:blip\b[^>]*\br:(?:embed|link)=/g;
  const plain = xml => S.decodeXml(xml.replace(/<w:tab\/>/g, ' ').replace(/<\/(?:w|a):p>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  async function imagesIn(zip, kind) {
    const places = [];
    const count = xml => (xml.match(BLIP) || []).length + (xml.match(/<v:imagedata\b/g) || []).length;
    const files = Object.keys(zip.files).filter(n => n.endsWith('.xml'));
    if (kind === 'pptx') {
      for (const n of files.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b))) {
        const x = await zip.file(n).async('string'), c = count(x);
        if (!c) continue;
        // Slaydın ilk metinli paragrafı: arayüz bu metni bulup slaydı gösterir.
        const first = [...x.matchAll(/<a:p\b[\s\S]*?<\/a:p>/g)].map(m => plain(m[0])).find(Boolean) || '';
        places.push({ where: 'slide', n: num(n), count: c, near: first.slice(0, 60) });
      }
      let tpl = 0;
      for (const n of files.filter(n => /^ppt\/(slideLayouts|slideMasters)\/[^/]+\.xml$/.test(n))) tpl += count(await zip.file(n).async('string'));
      if (tpl) places.push({ where: 'template', count: tpl });
    } else {
      const xml = await zip.file('word/document.xml').async('string');
      const re = /<w:drawing\b[\s\S]*?<\/w:drawing>|<v:imagedata\b[^>]*>/g;
      for (const m of xml.matchAll(re)) {
        if (m[0].startsWith('<w:drawing') && !BLIP.test(m[0])) { BLIP.lastIndex = 0; continue; } // grafik veya şekil, resim değil
        BLIP.lastIndex = 0;
        const before = xml.slice(0, m.index);
        const para = (before.match(/<w:p[ >]/g) || []).length;
        const prev = plain(before.slice(-4000)), next = plain(xml.slice(m.index + m[0].length, m.index + m[0].length + 4000));
        const near = prev ? '…' + prev.slice(-60) : next ? next.slice(0, 60) + '…' : '';
        const last = places[places.length - 1];
        if (last && last.n === para) last.count++; else places.push({ where: 'para', n: para, near, count: 1 });
      }
      for (const [re2, where] of [[/^word\/header\d*\.xml$/, 'header'], [/^word\/footer\d*\.xml$/, 'footer']]) {
        let c = 0;
        for (const n of files.filter(n => re2.test(n))) c += count(await zip.file(n).async('string'));
        if (c) places.push({ where, count: c });
      }
    }
    return { total: places.reduce((a, p) => a + p.count, 0), places: places.slice(0, 60), more: Math.max(0, places.length - 60) };
  }
  /** Ekranda gösterilecek düz metin: gövde ya da slaytlar, ardından belgeyle giden diğer bölümler (üst bilgi, yorum, not, grafik…). */
  async function docInfo(bytes, lang) {
    const { zip, kind, parts } = await loadParts(bytes);
    const groups = groupsOf(parts), f = fullText(groups, groups.map(joinNodes), await notesMap(zip), lang);
    const slides = kind === 'pptx' ? parts.filter(p => p.main).length : 0;
    return { kind, text: f.text, body: f.body, sections: f.sections, paragraphs: f.count, slides, images: await imagesIn(zip, kind) };
  }
  function editsFor(groups, outs) {
    const per = new Map();
    const add = (part, e) => { let l = per.get(part); if (!l) { l = []; per.set(part, l); } l.push(e); };
    groups.forEach((g, gi) => g.nodes.forEach((n, i) => {
      const t = outs[gi][i]; if (n.brk || t === n.value) return;
      add(g.part, { start: n.start, end: n.end, text: S.encodeXml(t) });
      if (/^w:(t|delText|instrText)$/.test(n.tag) && /^\s|\s$/.test(t) && n.openStart != null) {
        const open = g.part.xml.slice(n.openStart, n.openEnd);
        if (!/xml:space=/.test(open)) add(g.part, { start: n.openStart, end: n.openEnd, text: open.replace(/^<[\w:]+/, m => m + ' xml:space="preserve"') });
      }
    }));
    return per;
  }
  async function blankXlsx() { const ExcelJS = need('ExcelJS'); const wb = new ExcelJS.Workbook(); wb.addWorksheet('Sayfa1'); wb.creator = 'Sırdaş'; return new Uint8Array(await wb.xlsx.writeBuffer()); }
  /** Belge özellikleri, yorum yazarları, küçük resim, gömülü nesneler. */
  async function scrub(zip, kind, rep, lang) {
    const author = lang === 'en' ? 'Author' : 'Yazar';
    const core = zip.file('docProps/core.xml');
    if (core) {
      let x = await core.async('string');
      x = x.replace(/<((?:dc|cp):(?:creator|lastModifiedBy|title|subject|keywords|description|category|contentStatus))(\s[^>]*)?>[\s\S]*?<\/\1>/g, (m, t, a) => { rep.properties++; return `<${t}${a || ''}></${t}>`; });
      zip.file('docProps/core.xml', x);
    }
    // HeadingPairs ve TitlesOfParts slayt başlıklarının kopyasıdır; Office yeniden üretir.
    const app = zip.file('docProps/app.xml');
    if (app) { let x = await app.async('string'); x = x.replace(/<(Company|Manager|HyperlinkBase)>[\s\S]*?<\/\1>/g, (m, t) => { rep.properties++; return `<${t}></${t}>`; }).replace(/<(HeadingPairs|TitlesOfParts)>[\s\S]*?<\/\1>/g, ''); zip.file('docProps/app.xml', x); }
    const custom = zip.file('docProps/custom.xml');
    if (custom) {
      let x = await custom.async('string'), i = 0;
      x = x.replace(/(<vt:(?:lpwstr|lpstr|bstr|i4|r8|filetime|bool)>)[^<]*(<\/vt:)/g, (m, a, b) => { rep.properties++; return a + b; });
      // Özel özelliğin ADI da değer taşıyabilir (ör. name="ACME sözleşmesi"): sıra numarasıyla değiştirilir (GH-017).
      x = x.replace(/(<property\b[^>]*?\bname=")[^"]*(")/g, (m, a, b) => `${a}${lang === 'en' ? 'Property' : 'Özellik'} ${++i}${b}`);
      zip.file('docProps/custom.xml', x);
    }
    // Word belge değişkenleri (settings.xml → w:docVars) ve iliştirilmiş şablon yolu (C:\\Users\\ad\\...): silinir (GH-017).
    const settings = zip.file('word/settings.xml');
    if (settings) {
      let x = await settings.async('string'), n0 = x;
      x = x.replace(/<w:docVars>[\s\S]*?<\/w:docVars>/g, () => { rep.docVars++; return ''; });
      if (x !== n0) zip.file('word/settings.xml', x);
    }
    const setRels = zip.file('word/_rels/settings.xml.rels');
    if (setRels) {
      let x = await setRels.async('string'), n0 = x;
      x = x.replace(/(<Relationship\b[^>]*?attachedTemplate[^>]*?\bTarget=")[^"]*(")/g, (m, a, b) => { rep.docVars++; return `${a}${b}`; });
      if (x !== n0) zip.file('word/_rels/settings.xml.rels', x);
    }
    await dropUnknown(zip, rep);
    for (const name of Object.keys(zip.files)) {
      if (zip.files[name].dir) continue;
      if (/\.(xml|vml|svg)$/i.test(name)) {
        // XML yorumu (<!-- … -->) ekranda görünmez ama dosyayla gider; Office yazmaz, elle ya da araçla eklenmiş olur: silinir.
        const x0 = await zip.file(name).async('string'), x1 = x0.replace(/<!--[\s\S]*?-->/g, () => { rep.removed++; return ''; });
        if (x1 !== x0) zip.file(name, x1);
      }
      if (/\.xml$/.test(name) && (name.startsWith('word/') || name.startsWith('ppt/'))) {
        let x = await zip.file(name).async('string'), n0 = x;
        x = x.replace(/\b(w:author|w15:author|w:initials|w15:userId|w15:providerId)="[^"]*"/g, (m, a) => `${a}="${/initials/.test(a) ? author[0] : /userId|providerId/.test(a) ? '' : author}"`);
        if (/commentAuthors\.xml$|authors\.xml$/.test(name)) x = x.replace(/\b(name|initials|userId|providerId)="[^"]*"/g, (m, a) => `${a}="${a === 'name' ? author : a === 'initials' ? author[0] : ''}"`);
        // Şekil/resim adı, alternatif metin ve başlığı (wp:docPr, p:cNvPr, pic:cNvPr…) metin değil, öznitelik:
        // maskelemeye girmez, bu yüzden boşaltılır; ad "Nesne <id>" olur (GH-017).
        x = x.replace(/<((?:wp|p|pic|wps|wpg|a|xdr|dgm|cdr|p14):(?:docPr|cNvPr))\b([^>]*?)(\/?)>/g, (m, tag, attrs, sl) => {
          const id = (attrs.match(/\bid="(\d+)"/) || [0, '0'])[1];
          const yeni = attrs.replace(/\bname="[^"]*"/, `name="${lang === 'en' ? 'Object' : 'Nesne'} ${id}"`).replace(/\s(descr|title)="[^"]*"/g, '');
          if (yeni !== attrs) rep.altText++;
          return `<${tag}${yeni}${sl}>`;
        });
        // İçerik denetiminin başlığı ve kodu (w:alias, w:tag), slayt adı (p:cSld name) ekranda görünmez ama ad taşır: silinir.
        x = x.replace(/<w:(?:alias|tag)\b[^>]*?(?:\/>|><\/w:(?:alias|tag)>)/g, () => { rep.names++; return ''; });
        if (/^ppt\/(slides|notesSlides)\//.test(name)) x = x.replace(/(<p:cSld\b[^>]*?)\sname="[^"]*"/g, (m, a) => { rep.names++; return a; });
        // Basit alan kodunun talimatı öznitelikte durur (w:fldSimple w:instr="..."): boşaltılır, alanın görünen sonucu kalır.
        x = x.replace(/(<w:fldSimple\b[^>]*?\bw:instr=")[^"]*(")/g, (m, a, b) => { rep.fields++; return `${a} ${b}`; });
        if (x !== n0) { rep.authors++; zip.file(name, x); }
      }
      if (/^docProps\/thumbnail\./.test(name)) { zip.remove(name); rep.thumbnail++; }
      if (/^(word|ppt)\/embeddings\//.test(name)) { zip.file(name, /\.xlsx$/.test(name) ? await blankXlsx() : new Uint8Array(0)); rep.embedded++; }
      if (/^(word|ppt)\/media\//.test(name)) rep.media++;
    }
    const rels = zip.file('_rels/.rels');
    if (rels && rep.thumbnail) { let x = await rels.async('string'); x = x.replace(/<Relationship\b[^>]*Target="[^"]*thumbnail[^"]*"[^>]*\/>/g, ''); zip.file('_rels/.rels', x); }
  }
  /**
   * Word/PowerPoint paketinde Office'in tanımadığı ya da metin taşıyıp maskelenemeyen parçalar (kök dizine eklenmiş .txt,
   * eski Office'in [trash] klasörü, makro projesi vbaProject.bin, yazıcı ayarı .bin, .json, .bak…) okunmadan dosyayla
   * gidiyordu. İzin listesi dışındaki her parça silinir; ona giden ilişki ve içerik türü kaydı da kaldırılır.
   */
  const MEDIA = /\.(png|jpe?g|jfif|gif|bmp|tiff?|emf|wmf|emz|wmz|svg|wdp|hdp|ico|mp4|m4v|mov|avi|wmv|mpe?g|mp3|m4a|wav|wma|aac|ogg)$/i;
  const keepPart = n => n === '[Content_Types].xml' || n === '_rels/.rels' || /^docProps\/(core|app|custom)\.xml$/.test(n) || /^docProps\/thumbnail\./.test(n) ||
    /^customXml\/(_rels\/)?[^/]+\.(xml|rels)$/.test(n) ||
    (/^(word|ppt)\//.test(n) && (/\.(xml|rels|vml)$/i.test(n) || /^(word|ppt)\/embeddings\//.test(n) || (/\/media\//.test(n) && MEDIA.test(n)) || /^(word|ppt)\/printerSettings\/[^/]+\.bin$/.test(n) || /\.(odttf|fntdata|ttf|otf)$/i.test(n)));
  async function dropUnknown(zip, rep) {
    // Klasör kayıtları OOXML'de gerekmez ve adları değer taşıyabilir ("Zümrüt Konak/"): yalnız kayıt silinir, içindekiler değil.
    for (const n of Object.keys(zip.files)) if (zip.files[n].dir) delete zip.files[n];
    const gone = Object.keys(zip.files).filter(n => !keepPart(n));
    if (!gone.length) return;
    const set = new Set(gone);
    for (const n of gone) zip.remove(n);
    rep.removed += gone.length;
    const resolve = (rels, t) => { if (/^\//.test(t)) return t.slice(1); const base = rels.replace(/_rels\/[^/]+\.rels$/, '').split('/').filter(Boolean); for (const p of t.split('/')) { if (p === '..') base.pop(); else if (p && p !== '.') base.push(p); } return base.join('/'); };
    for (const n of Object.keys(zip.files)) {
      if (zip.files[n].dir || !/\.rels$/.test(n)) continue;
      const x = await zip.file(n).async('string'), y = x.replace(/<Relationship\b[^>]*>/g, m => { if (/TargetMode="External"/.test(m)) return m; const t = m.match(/\bTarget="([^"]*)"/); return t && set.has(resolve(n, S.decodeXml(t[1]))) ? '' : m; });
      if (y !== x) zip.file(n, y);
    }
    const ct = zip.file('[Content_Types].xml');
    if (ct) { const x = await ct.async('string'), y = x.replace(/<Override\b[^>]*\bPartName="\/?([^"]*)"[^>]*\/>/g, (m, p) => (set.has(S.decodeXml(p)) ? '' : m)); if (y !== x) zip.file('[Content_Types].xml', y); }
  }
  /** Harici bağlantı hedefleri (köprü, bağlı resim, bağlı dosya): [{ name, start, end, value }] */
  async function relTargets(zip) {
    const out = [];
    for (const name of Object.keys(zip.files)) {
      if (!/_rels\/[^/]+\.rels$/.test(name) || !/^(word|ppt)\//.test(name) || /settings\.xml\.rels$/.test(name)) continue;
      const xml = await zip.file(name).async('string');
      for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
        if (!/TargetMode="External"/.test(m[0])) continue;
        const t = m[0].match(/\bTarget="([^"]*)"/); if (!t || !t[1]) continue;
        const i = m.index + t.index + 8; out.push({ name, xml, start: i, end: i + t[1].length, value: S.decodeXml(t[1]) });
      }
    }
    return out;
  }
  /**
   * Bağlantı adresi adın başka yazılışını taşır (…/Zumrut-Konak, %20'li yol, müşteri klasörü): her harici adres nötr bir adrese
   * çevrilir, gerçeği anahtarda [BAGLANTI_1] olarak kalır ve geri açınca yerine konur. Anahtar "L|" ile başlar, metinde aranmaz.
   */
  const NEUTRAL = 'https://baglanti.invalid/', NEUTRAL_RE = /https:\/\/baglanti\.invalid\/([A-Z]+_\d+)/g;
  function linkBook(key, lang) {
    const cat = lang === 'en' ? 'LINK' : 'BAGLANTI', fresh = {}, counts = {}, off = new Set(key.excluded);
    let n = Object.values(key.entries).filter(e => e.cat === cat).reduce((a, e) => Math.max(a, e.num), 0);
    return {
      fresh, counts,
      to(url) {
        if (!url || url.startsWith(NEUTRAL) || /^#/.test(url)) return url;
        const k = 'L|' + url; if (off.has(k)) return url;
        const e = key.entries[k] || fresh[k] || (fresh[k] = { key: k, cat, value: url, num: ++n, token: `${cat}_${n}` });
        counts[k] = (counts[k] || 0) + 1; return NEUTRAL + e.token;
      }
    };
  }
  /** Yer imi adları (w:bookmarkStart) görünmez ama ad taşır: "Yer_1" olur; onlara giden iç bağlantı ve alan kodları birlikte değişir. */
  async function renameBookmarks(zip, rep) {
    const names = new Map(), files = Object.keys(zip.files).filter(n => /^word\/[^/]+\.xml$/.test(n));
    for (const f of files) for (const m of (await zip.file(f).async('string')).matchAll(/<w:bookmarkStart\b[^>]*?\bw:name="([^"]*)"/g)) if (m[1] && !/^_(Toc|Ref|Hlk|GoBack)/.test(m[1]) && !/^(Yer|Bookmark)_\d+$/.test(m[1]) && !names.has(m[1])) names.set(m[1], 'Yer_' + (names.size + 1));
    if (!names.size) return;
    rep.names += names.size;
    for (const f of files) {
      const x = await zip.file(f).async('string');
      const y = x.replace(/(<w:bookmarkStart\b[^>]*?\bw:name="|<w:hyperlink\b[^>]*?\bw:anchor=")([^"]*)"/g, (m, a, n) => a + (names.get(n) || n) + '"')
        .replace(/(<w:instrText\b[^>]*>)([^<]*)/g, (m, a, t) => a + t.replace(/[^\s"\\]+/g, w => names.get(w) || w));
      if (y !== x) zip.file(f, y);
    }
  }
  // Metin taşıyan öznitelikler: gizlenen değer buralarda da aranır ve etiketlenir (açıklama balonu, açılır liste öğesi, WordArt yazısı…).
  const TEXT_ATTRS = new Set(['descr', 'title', 'alt', 'tooltip', 'string', 'displayText', 'description', 'caption']);
  const VAL_ELEMS = new Set(['tblCaption', 'tblDescription', 'default', 'listEntry', 'helpText', 'statusText', 'docPartGallery', 'docPartCategory', 'sdtPlaceholder']);
  const isTextAttr = a => { const l = S.localName(a.name), e = S.localName(a.element); return TEXT_ATTRS.has(l) || (l === 'val' && VAL_ELEMS.has(e)) || (l === 'value' && e === 'listItem') || (l === 'name' && ['cSld', 'custShow', 'section', 'tag', 'fldChar', 'chart'].includes(e)) || (l === 'xpath') || (l === 'val' && e === 'tag' && a.element.startsWith('p:')); };
  const attrsOf = xml => S.xmlScan(xml, { attrs: true, textTags: ['-'] }).filter(n => n.kind === 'attr');
  const decodeUrl = u => { try { return decodeURIComponent(u); } catch { return u; } };
  /** Bitmiş dosyanın kendisinde gizli değer arar: metin, izlenen silme, alan kodu, öznitelik, bağlantı. Dönüş: [{ value, sure, kind, where, n }] */
  async function scanOut(zip, finder, slideOf, excluded) {
    const found = [];
    if (!finder.size) return found;
    const judge = (str, place, only) => { for (const m of finder.find(str)) { if (excluded.has('V|' + S.clean(m.text)) || excluded.has(m.item.key)) continue; if (only && !only(m)) continue; found.push({ value: m.word || m.text, sure: m.sure, kind: m.kind, piece: m.piece ? S.foldText(m.text) : '', ...place }); } };
    for (const name of Object.keys(zip.files)) {
      if (zip.files[name].dir) continue;
      judge(decodeUrl(name), { where: 'other' }, m => m.sure); // parça adı da dosyayla gider (word/media/<ad>.png)
      if (!/\.(xml|rels|vml|svg)$/i.test(name) || !/^(word|ppt|customXml|docProps)\//.test(name)) {
        // Metin olarak okunmayan parça (görsel, gömülü nesne…): baytlarında gizlenen değer var mı (EXIF'teki yazar adı gibi).
        const b = await zip.file(name).async('uint8array'), head = b.subarray(0, 1 << 20);
        judge(new TextDecoder('utf-8').decode(head) + '\n' + new TextDecoder('utf-16le').decode(head.subarray(0, head.length & ~1)), { where: 'other' }, m => m.sure);
        continue;
      }
      const xml = await zip.file(name).async('string');
      if (/\.rels$/.test(name)) { for (const m of xml.matchAll(/\bTarget="([^"]*)"/g)) judge(decodeUrl(S.decodeXml(m[1])), { where: 'link' }, m2 => m2.sure); continue; }
      if (!SKIP.test(name)) {
        const part = scanPart(name, xml, /^word\/document\.xml$|^ppt\/slides\/slide\d+\.xml$/.test(name)), gs = groupsOf([part]);
        for (const g of gs) judge(joinNodes(g), placeOf(g, slideOf));
        // Değişiklikler reddedilirse okunacak metin: değer görünen metin ile silinen metne bölünmüş olabilir.
        const dels = new Set(gs.filter(g => g.view === 'del').map(g => g.para));
        for (const id of dels) judge(part.nodes.filter(n => n.group === id && n.tag !== 'w:instrText' && !/(^|\/)(ins|moveTo)(\/|$)/.test(n.path)).map(n => n.value).join(''), { where: 'deleted' });
      }
      // Metin öğesi sayılmayan öğenin içindeki yazı (bilinmeyen öğe, yorum, CDATA): maskelenmez, ama açık kalan olarak söylenir.
      if (!/\.rels$/.test(name)) {
        const tt = new Set(SVG.test(name) ? SVG_TAGS : TEXT_TAGS.concat('vt:lpstr'));
        for (const n of S.xmlScan(xml, { extras: true })) if ((n.kind === 'text' && !tt.has(n.tag)) || n.kind === 'comment' || n.kind === 'pi') judge(n.value, { where: 'other' }, m => m.sure);
      }
      const seen = new Set();
      for (const a of attrsOf(xml)) {
        const id = a.name + '\u0001' + a.value; if (a.value.length < 2 || seen.has(id)) continue; seen.add(id);
        const texty = isTextAttr(a); judge(decodeUrl(a.value), { where: 'attr' }, m => texty || (m.sure && /\p{L}/u.test(m.text) && /[\s_-]/.test(m.text.trim())));
      }
    }
    return found;
  }
  /**
   * Word ya da PowerPoint'i biçimiyle maskeler. opts: { auto, cats, manual, lang, dry }  (dry: dosya üretmeden yalnız denetler)
   * Dönüş: { bytes, kind, result:{added,counts,hidden}, report, preview, leaks, near }
   * leaks: bitmiş dosyada hâlâ açık duran gizli değerler · near: belirsiz eşleşmeler; ikisi de { total, list:[{value,kind,where:{place}}] }
   */
  async function docMask(bytes, key, opts = {}) {
    const rep = { properties: 0, authors: 0, thumbnail: 0, embedded: 0, media: 0, links: 0, altText: 0, fields: 0, docVars: 0, names: 0, chartPoints: 0, removed: 0 };
    const { zip, kind, parts } = await loadParts(bytes, z => renameBookmarks(z, rep));
    const links = linkBook(key, opts.lang), slideOf = await notesMap(zip), groups = groupsOf(parts);
    // Alan kodundaki adres: HYPERLINK "https://…"
    const vals = groups.map(g => {
      const v = g.nodes.map(n => n.value), txt = v.join(''), m = g.view === 'field' && txt.match(/\b(?:HYPERLINK|INCLUDEPICTURE|INCLUDETEXT|LINK)\s+(?:\\\w\s+)*"([^"]+)"/i);
      if (!m || /\\l\s+"$/.test(txt.slice(0, m.index + m[0].length - m[1].length - 1) + '"')) return v;
      const at = m.index + m[0].length - 1 - m[1].length, to = links.to(m[1]); if (to === m[1]) return v;
      rep.links++; return S.redistribute(v, [txt.slice(0, at), { v: m[1] }, txt.slice(at + m[1].length)].filter(p => p !== ''), () => to);
    });
    const attrs = parts.flatMap(p => attrsOf(p.xml).filter(isTextAttr).filter(a => /[\p{L}\p{N}]/u.test(a.value)).map(a => ({ p, a })));
    const work = Object.keys(links.fresh).length ? { ...key, entries: { ...key.entries, ...links.fresh } } : key;
    const texts = vals.map(v => v.join('')).concat(attrs.map(x => x.a.value));
    const res = S.maskTexts(texts, work, opts);
    const outs = groups.map((g, gi) => S.redistribute(vals[gi], res.parts[gi], p => `[${p.t}]`));
    const per = editsFor(groups, outs), put = (part, e) => { if (!per.has(part)) per.set(part, []); per.get(part).push(e); };
    attrs.forEach(({ p, a }, i) => { const t = S.partsToText(res.parts[groups.length + i]); if (t !== a.value) put(p, { start: a.start, end: a.end, text: S.encodeXml(t, true) }); });
    // Grafiğin sayı verisine etiket yazılamaz (çubuk değersiz kalır): gizlenen sayının veri noktası çıkarılır ve raporda söylenir.
    groups.forEach((g, gi) => g.nodes.forEach((n, i) => {
      const tag = n.tag.startsWith('cx:') ? 'cx:pt' : 'c:pt';
      if (!/(^|\/)(numCache|numLit|numDim)(\/|$)/.test(n.path) || outs[gi][i] === n.value) return;
      const x = g.part.xml, from = x.lastIndexOf('<' + tag, n.start), to = x.indexOf(`</${tag}>`, n.end);
      if (from < 0 || to < 0) return;
      per.set(g.part, per.get(g.part).filter(e => e.end <= from || e.start >= to).concat({ start: from, end: to + tag.length + 3, text: '' })); rep.chartPoints++;
    }));
    for (const [part, edits] of per) zip.file(part.name, S.xmlApply(part.xml, edits));
    const relEdits = new Map();
    for (const l of await relTargets(zip)) {
      const t = links.to(l.value); if (t === l.value) continue;
      const e = relEdits.get(l.name) || { xml: l.xml, edits: [] }; e.edits.push({ start: l.start, end: l.end, text: S.encodeXml(t, true) }); relEdits.set(l.name, e); rep.links++;
    }
    for (const [name, e] of relEdits) zip.file(name, S.xmlApply(e.xml, e.edits));
    await scrub(zip, kind, rep, opts.lang);
    const leaks = { total: 0, list: [] }, near = { total: 0, list: [] }, seen = new Set();
    const add = (o, x) => { o.total++; if (o.list.length < 50) o.list.push(x); };
    // Ad parçası (piece, pieceSum) belirsiz listesine tek tek girmez: aşağıda, tablodakiyle aynı biçimde (n, owners, near.piece) ayrı eklenir.
    const isPiece = m => m.kind === 'piece' || m.kind === 'pieceSum', pcs = res.near.filter(isPiece), known = pcs.map(m => S.foldText(m.value)), extra = new Map();
    for (const f of await scanOut(zip, res.finder, slideOf, new Set(key.excluded))) {
      if (f.piece && !f.sure) { // yalnız dosyanın kendisinde görünen parça (silinmiş metin): sözcük başına özet
        if (!known.some(w => w.startsWith(f.piece))) { const e = extra.get(f.piece) || extra.set(f.piece, { value: f.value, kind: 'pieceSum', n: 0, owners: 1, where: { place: placeName(f, opts.lang) } }).get(f.piece); e.n++; }
        continue;
      }
      const place = placeName(f, opts.lang), id = place + '\u0001' + S.clean(f.value); if (!f.sure && seen.has(id)) continue; seen.add(id);
      add(f.sure ? leaks : near, { value: f.value, kind: f.kind, where: { place } });
    }
    const ign = new Set(opts.ignored || []);
    const placeAt = i => placeName(groups[i] ? placeOf(groups[i], slideOf) : { where: 'attr' }, opts.lang);
    for (const m of res.near) { if (isPiece(m)) continue; const place = placeAt(m.i), id = place + '\u0001' + S.clean(m.value); if (seen.has(id)) continue; seen.add(id); add(near, { value: m.value, kind: m.kind, where: { place } }); }
    near.list = near.list.filter(x => !ign.has(S.clean(x.value)) || (near.total--, false));
    const allP = pcs.map(m => (m.kind === 'piece' ? { value: m.value, kind: 'piece', where: { place: placeAt(m.i) }, i: m.i } : { value: m.value, kind: 'pieceSum', n: m.n, owners: m.owners, where: { place: placeAt(m.i) } })).concat([...extra.values()]);
    const openP = allP.filter(x => !ign.has(S.clean(x.value))), own = openP.filter(x => x.kind === 'piece'), sums = openP.filter(x => x.kind === 'pieceSum');
    if (openP.length) near.piece = { rows: new Set(own.map(x => x.i)).size, n: own.length, words: sums.length, rest: sums.reduce((a, x) => a + x.n, 0) };
    near.left = allP.filter(x => !openP.includes(x)).reduce((a, x) => a + (x.n || 1), 0);
    near.list = own.map(({ i, ...x }) => x).concat(sums, near.list); near.total += own.length;
    const f = fullText(groups, groups.map((g, gi) => outs[gi].join('')), slideOf, opts.lang);
    const out = opts.dry ? null : await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    return { bytes: out, kind, result: { keyUpdates: res.keyUpdates, added: { ...links.fresh, ...res.added }, counts: { ...links.counts, ...res.counts }, hidden: res.hidden, parts: groups.map((g, gi) => g.part.main ? res.parts[gi] : null).filter(Boolean) }, report: rep, preview: f.body, sections: f.sections, leaks, near };
  }
  /** Tablolardaki hücreler: konum → { table, row, col } (iç içe tabloda en içteki). */
  function tableCells(xml) {
    const cells = [], st = []; let id = 0;
    for (const m of xml.matchAll(/<(\/?)(?:w|a):(tbl|tr|tc)(?=[\s/>])[^>]*?(\/?)>/g)) {
      const t = st[st.length - 1]; if (m[2] === 'tbl') { if (m[1]) st.pop(); else if (!m[3]) st.push({ id: id++, row: -1, col: -1 }); continue; }
      if (!t || m[3]) continue;
      if (m[2] === 'tr') { if (!m[1]) { t.row++; t.col = -1; } } else if (!m[1]) { t.col++; t.open = { table: t.id, row: t.row, col: t.col, a: m.index }; } else if (t.open) { cells.push({ ...t.open, b: m.index }); t.open = null; }
    }
    return p => { let best = null; for (const c of cells) if (p >= c.a && p < c.b && (!best || c.a > best.a)) best = c; return best; };
  }
  /** Word/PowerPoint tablosundaki her paragrafın sütunu (başlık: ilk satır). Dönüş: grup → restoreText place bilgisi */
  function tablePlaces(groups, key, lang) {
    const out = new Map(), tables = new Map(), finders = new Map();
    for (const g of groups) {
      if (g.view !== 'main' || !/<(?:w|a):tbl[\s>]/.test(g.part.xml)) continue;
      if (!finders.has(g.part)) finders.set(g.part, tableCells(g.part.xml)); const c = finders.get(g.part)((g.nodes.find(n => !n.brk) || g.nodes[0]).start); if (!c) continue;
      const id = g.part.name + '|' + c.table; if (!tables.has(id)) tables.set(id, { rows: [], at: [] }); const t = tables.get(id), row = t.rows[c.row] = t.rows[c.row] || [];
      row[c.col] = row[c.col] == null ? joinNodes(g) : row[c.col] + ' ' + joinNodes(g); t.at.push([g, c]);
    }
    for (const t of tables.values()) {
      const rows = Array.from(t.rows, r => r || []), heads = Array.from(rows[0] || [], h => (h || '').trim()); if (rows.length < 2 || heads.length < 2) continue;
      const cols = S.answerColumns(key, undefined, heads, rows.slice(1), lang);
      for (const [g, c] of t.at) if (c.row > 0 && cols[c.col]) { const v = joinNodes(g); out.set(g, { ...cols[c.col], whole: !!S.parseNumber(v, lang) || !!S.parseDate(v) }); }
    }
    return out;
  }
  /** Etiketli Word ya da PowerPoint dosyasını gerçek değerlerle yazar. opts: restoreText seçenekleri */
  async function docRestore(bytes, key, opts = {}) {
    opts = { T: S.tokenIndex(key), ...opts };
    let links = 0; const T = tally(), byToken = new Map(Object.values(key.entries).map(e => [e.token, e]));
    const { zip, kind, parts } = await loadParts(bytes, async z => {
      for (const n of Object.keys(z.files)) {
        if (z.files[n].dir || !/^(word|ppt)\/.*\.(rels|xml)$/.test(n)) continue;
        const x = await z.file(n).async('string'); if (!x.includes(NEUTRAL)) continue;
        z.file(n, x.replace(NEUTRAL_RE, (m, t) => { const e = byToken.get(t); if (!e) return m; links++; return S.encodeXml(e.value, true); }));
      }
    });
    const groups = groupsOf(parts), slideOf = await notesMap(zip); T.done = links;
    const places = tablePlaces(groups, key, opts.lang);
    const outs = groups.map(g => {
      const txt = joinNodes(g);
      if (!/\d/.test(txt)) return g.nodes.map(n => n.value);
      // Adres alan kodu (INCLUDEPICTURE "https://…?q=[AD_1]"): Word adresi kendisi açar; etiket gerçek değerle açılmaz (Tur 2).
      if (g.view === 'field' && /\b(?:INCLUDEPICTURE|INCLUDETEXT|HYPERLINK|LINK|DDE|DDEAUTO|IMPORT)\b/i.test(txt) && /\[[^\]\n]{1,80}\]/.test(txt)) { T.add({ changed: 0, blocked: 1 }); return g.nodes.map(n => n.value); }
      const r = S.restoreText(txt, key, places.has(g) ? { ...opts, place: places.get(g) } : opts), sl = g.part.main && kind === 'pptx' ? (opts.lang === 'en' ? 'slide ' : 'slayt ') + num(g.part.name) : ''; T.add({ ...r, changed: r.done + r.dates + r.nums }, sl || placeName(placeOf(g, slideOf), opts.lang));
      return S.redistribute(g.nodes.map(n => n.value), r.parts, p => p.t ? p.v : p.on ? p.to : p.from);
    });
    const per = editsFor(groups, outs);
    for (const p of parts) for (const a of attrsOf(p.xml).filter(isTextAttr)) if (/\d/.test(a.value)) { const r = S.restoreText(a.value, key, { ...opts, numbers: false, dates: false }); r.unknown.forEach(u => T.add({ unknown: [u] })); if (r.done) { T.done += r.done; if (!per.has(p)) per.set(p, []); per.get(p).push({ start: a.start, end: a.end, text: S.encodeXml(S.restoredToText(r.parts), true) }); } }
    for (const [part, edits] of per) zip.file(part.name, S.xmlApply(part.xml, edits));
    return T.end({ bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), kind });
  }

  /* ================= PDF (yalnızca metin) ================= */
  /** PDF'in metnini sayfa sayfa çıkarır. Taranmış (görüntü) PDF'te metin boş gelir. */
  async function pdfText(bytes, opts = {}) {
    const pdfjs = need('pdfjsLib');
    const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
    // Sayfaları dolaşmadan önce sayfa sınırı: çok sayfalı PDF sekmeyi kilitlemesin.
    const max = opts.maxPages ?? S.LIMITS.pdfPages;
    if (doc.numPages > max) { await doc.destroy?.(); throw S.limitError('too_many_pages', { pages: doc.numPages, max }); }
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      let s = ''; for (const it of tc.items) { s += it.str; if (it.hasEOL) s += '\n'; else if (it.str && !/\s$/.test(it.str)) s += ' '; }
      pages.push(s.replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').trim());
    }
    return { text: pages.join('\n\n'), pages: doc.numPages, empty: !pages.join('').trim() };
  }

  /**
   * SheetJS çalışma kitabını Sırdaş kitabına çevirir. Her satırın Excel'deki gerçek satır numarası tutulur
   * (boş satırlar atlanır ama biçimli çıktı hücreyi asıl yerine yazabilir). Gizli sayfalar işaretlenir.
   */
  /** SheetJS 09:14:00'ı 09:13:59,999 diye verebiliyor (kesirli gün yuvarlaması): maskeli dosyada saat bir dakika geri görünüyordu. */
  const tamSaniye = d => { const t = d.getTime(), s = Math.round(t / 1000) * 1000; return t !== s && Math.abs(t - s) <= 2 ? new Date(s) : d; };
  function bookFromSheetJS(XLSX, wb, lang) {
    const dnf = lang === 'en' ? 'yyyy-mm-dd' : 'dd\\.mm\\.yyyy';
    const cells = wb.SheetNames.reduce((a, n) => { const ws = wb.Sheets[n]; let k = 0; for (const x in ws) if (x[0] !== '!') k++; return a + k; }, 0);
    if (cells > S.LIMITS.cells) throw S.limitError('too_many_cells', { cells, max: S.LIMITS.cells });
    const sheets = [];
    wb.SheetNames.forEach((n, i) => {
      const ws = wb.Sheets[n]; if (!ws || !ws['!ref']) return;
      const rg = XLSX.utils.decode_range(ws['!ref']);
      const shownAll = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true, dateNF: dnf });
      const rawAll = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
      const keep = [];
      shownAll.forEach((r, k) => { if (r.some(v => String(v).trim() !== '')) keep.push(k); });
      if (!keep.length) return;
      const hidden = !!((wb.Workbook && wb.Workbook.Sheets && wb.Workbook.Sheets[i]) || {}).Hidden;
      const rows = keep.map(k => shownAll[k]), raw = keep.map(k => rawAll[k] || []), formulas = {}, times = {};
      keep.forEach((k, r) => {
        for (let c = 0; c < rows[r].length; c++) {
          const cell = ws[XLSX.utils.encode_cell({ r: rg.s.r + k, c: rg.s.c + c })]; if (!cell) continue;
          if (cell.f) formulas[`${r},${c}`] = cell.f;
          // Tarih biçimli hücredeki yazı ("CONFIDENTIAL", "1018MayComments") SheetJS'ten geçersiz tarih olarak döner; sayı sanılıp maskeli dosyada açık kalıyordu.
          if (cell.t === 's' && typeof raw[r][c] !== 'string') raw[r][c] = String(cell.v);
          if (cell.t === 'n' && rows[r][c]) rows[r][c] = localNum(String(rows[r][c]), cell.v, lang);
          if (!(raw[r][c] instanceof Date) || !(cell.v instanceof Date)) continue;
          raw[r][c] = tamSaniye(raw[r][c]);
          const time = timeOnly(cell);
          if (time) { times[`${r},${c}`] = time; rows[r][c] = raw[r][c] = time.w; } else rows[r][c] = S.fmtLocal(raw[r][c], lang);
        }
      });
      const sh = S.makeSheet(n, rows, raw, { r: keep.map(k => rg.s.r + k), c0: rg.s.c }, hidden);
      // Excel'de gizlenmiş satır ve sütunlar da dosyayla gider; kullanıcıya söylenir (okurken cellStyles: true gerekir).
      const hc = (ws['!cols'] || []).flatMap((x, c) => (x && x.hidden && c >= rg.s.c && c <= rg.e.c && rows.some(r => String(r[c - rg.s.c]).trim()) ? [c - rg.s.c] : [])), hr = keep.flatMap((k, r) => ((ws['!rows'] || [])[rg.s.r + k] || {}).hidden ? [r] : []);
      if (hc.length) sh.hiddenCols = hc; if (hr.length) sh.hiddenRows = hr;
      if (Object.keys(formulas).length) sh.formulas = formulas;
      if (Object.keys(times).length) sh.times = times;
      sheets.push(sh);
    });
    const book = { sheets }, names = {};
    for (const d of (wb.Workbook && wb.Workbook.Names) || []) if (d.Name && d.Ref && !/^_xlnm/.test(d.Name)) names[d.Name] = d.Ref;
    if (Object.keys(names).length) book.names = names;
    const fmts = Object.entries(wb.SSF || {}).filter(([i, z]) => +i > 80 && typeof z === 'string' && (z.match(/"[^"]*"/g) || []).some(q => /\p{L}{2}/u.test(q))).map(([, z]) => z); if (fmts.length) book.formats = [...new Set(fmts)];
    return book;
  }
  /** SheetJS sayıyı İngilizce ayırıcıyla yazar ("12,507.50 ₺"); Türkçede "12.507,50 ₺" gösterilir. Çok büyük ve üslü sayı olduğu gibi yazılır. */
  const localNum = (w, n, lang) => (/\dE[+-]?\d/i.test(w) ? String(n) : w).replace(/\d[\d.,]*/g, x => (lang === 'en' ? x : x.replace(/[.,]/g, ch => (ch === '.' ? ',' : '.'))));
  /**
   * Süre ya da saat hücresi mi ([h]:mm, ss:dd)? SheetJS bunları 1899/1900 tarihi olarak verir; tarih sanılırsa 30:00
   * "01.01.1900" görünür ve tarih kaydırmaya girer. Dönüş: { n: Excel seri sayısı, w: görünen metin } ya da null.
   */
  function timeOnly(cell) {
    const ms = cell.v.getTime(), n = Math.round((ms / 864e5 + (ms < Date.UTC(1900, 1, 28) + 864e5 ? 25568 : 25569)) * 1e9) / 1e9;
    if (cell.v.getUTCFullYear() > 1901) return null;
    if (cell.w && !/^-?\d+:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:\s?[AP]M)?$/i.test(cell.w)) return null;
    if (!cell.w && n >= 1) return null;
    const min = Math.round(n * 1440);
    return { n, w: cell.w || `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` };
  }
  /** CSV'den ya da yapıştırmadan gelen metin hücre: sayı ve tarih Excel'de sayı ve tarih olarak yazılır, yoksa karşı tarafta toplanamaz. Kodlar metin kalır. */
  function typedCell(v, lang, order) {
    if (typeof v !== 'string' || S.isCodeLike(v)) return null;
    const p = S.parseNumber(v, lang);
    if (p) {
      const st = p.style, cur = (st.pre + st.suf).replace(/[()\s%]/g, ''), pct = /%/.test(st.pre + st.suf); if (cur && !/^(?:TL|TRY|USD|EUR|GBP|[₺$€£])$/.test(cur)) return null;
      const q = cur ? `"${/^\s|\s$/.test(st.suf.trimEnd()) || st.suf.trim() ? ' ' : ''}${cur}"` : '', body = (st.grp ? '#,##0' : '0') + (p.decimals ? '.' + '0'.repeat(p.decimals) : '') + (pct ? '%' : '');
      return { t: 'n', v: pct ? Number((p.n / 100).toPrecision(15)) : p.n, z: st.suf.trim().replace(/[)%]/g, '') || !cur ? body + q : q + body };
    }
    const d = S.parseDate(v, order); if (!d || d.rest || d.fmt.yy) return null;
    return { t: 'd', v: new Date(d.d.getUTCFullYear(), d.d.getUTCMonth(), d.d.getUTCDate()), z: d.fmt.type === 'iso' ? 'yyyy-mm-dd' : d.fmt.mdy ? 'mm/dd/yyyy' : 'dd\\.mm\\.yyyy' };
  }
  /** Biçimsiz Excel çıktısı (web ve MCP ortak): sayı, tarih ve süre hücreleri türüyle yazılır. Dönüş: SheetJS kitabı. */
  function plainWorkbook(XLSX, book, res, lang) {
    const wb = XLSX.utils.book_new(), dnf = lang === 'en' ? 'yyyy-mm-dd' : 'dd\\.mm\\.yyyy';
    for (const so of res.sheets) if (so.include) {
      const ws = XLSX.utils.aoa_to_sheet(S.toAOA(so), { cellDates: true, dateNF: dnf }), times = book.sheets[so.index].times || {};
      if (!book.sheets[so.index].raw) for (const k of Object.keys(ws)) if (k[0] !== '!' && ws[k].t === 's' && XLSX.utils.decode_cell(k).r > 0) { const x = typedCell(ws[k].v, lang, ((res.keyUpdates || {}).rec || {}).order); if (x) ws[k] = x; }
      for (const k of Object.keys(ws)) if (k[0] !== '!' && ws[k].t === 'd' && !(ws[k].z && !book.sheets[so.index].raw && ws[k].z !== dnf)) ws[k].z = dnf + (ws[k].v instanceof Date && (ws[k].v.getTime() % 864e5) && (ws[k].v.getHours() || ws[k].v.getMinutes()) ? ' hh:mm' : '');
      for (const k in times) {
        const [r, c] = k.split(',').map(Number), v = so.rows[r] && so.rows[r][c]; if (v !== times[k].w || so.dropped.includes(c)) continue;
        ws[XLSX.utils.encode_cell({ r, c: c - so.dropped.filter(d => d < c).length })] = { t: 'n', v: times[k].n, z: /:\d{2}:\d{2}/.test(times[k].w) ? '[h]:mm:ss' : '[h]:mm' };
      }
      XLSX.utils.book_append_sheet(wb, ws, so.outName.slice(0, 31));
    }
    wb.SSF = { 0: 'General' }; // SheetJS son okunan dosyanın sayı biçimlerini (0" Zümrüt Konak") her çıktıya yazar; yalnız hücrelerin kendi biçimi girsin
    return wb;
  }

  return { init, markHiddenSheets, excelExtras, plainWorkbook, checkInflate, bookFromSheetJS, stripNotes, excelMaskPreserve, excelRestore, sheetjsRestore, docInfo, docMask, docRestore, pdfText };
});
