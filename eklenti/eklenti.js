/*
 * Sırdaş Excel eklentisi (görev bölmesi).
 * Maskeleme, sitedeki ve MCP'deki aynı çekirdekle yapılır (src/core.js, src/ofis.js). Bölme yalnızca şunları yapar:
 *  - Excel'deki seçimi kurala çevirir (sütun ya da hücre aralığı)
 *  - açık çalışma kitabının dosyasını alır (Office.context.document.getFileAsync), maskeler ve yeni kitap olarak açar
 *  - yapay zekânın döndürdüğü kitabı yerinde geri çevirir; emin olunamayan sayı ve tarihleri hücre adresiyle listeler
 */
(() => {
  'use strict';
  const S = window.Sirdas, O = window.SirdasOfis, H = window.SirdasEklentiHata;
  const $ = id => document.getElementById(id);
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };
  let LANG = 'tr';

  const STR = {
    tr: {
      title: '<span class="bar">[OPERASYON_1]</span> yapay zekâya gitmesin.', lede: 'Gizlenecek sütun ve hücreleri seç, maskeli kopyayı biçimiyle aç, yanıtı bu çalışma kitabında geri çevir. Veri bilgisayarından çıkmaz.',
      s1: 'Neyi gizleyeceğini seç', s1hint: "Excel'de bir sütunu, aralığı ya da hücreyi seç, sonra ekle. Tüm sütunu seçersen kural sütuna uygulanır.",
      addSel: 'Seçili aralığı ekle', showHeads: 'Başlıklardan seç', hideHeads: 'Başlık listesini kapat', prop: 'Seçtiğim değerler başka hücrede geçerse orada da gizle', sheets: 'Sayfa adlarını gizle', auto: 'Kişisel verileri de otomatik bul',
      tpl: 'Şablon', apply: 'Uygula', save: 'Kaydet', tplName: 'Şablon adı', tplNone: 'Kayıtlı şablon yok', tplGone: 'Seçtiğin şablon başka bir yerde silinmiş; liste yenilendi.', tplPick: 'Şablon seç',
      s2: 'Kontrol et ve maskeli kopyayı aç', mask: 'Maskeli kopya oluştur', maskAnyway: 'Yine de oluştur',
      s3: 'Yanıtı aç', s3hint: "Yapay zekânın döndürdüğü Excel'i aç ve bu düğmeye bas: etiketler, ölçeklenmiş sayılar ve kaydırılmış tarihler yerinde geri çevrilir. Formüllerin içindeki etiketler ve bu oturumda üretilen sayılar da döner.",
      restoreWb: 'Bu çalışma kitabını geri aç', reply: 'ya da metin yanıtını yapıştır', copy: 'Kopyala', copied: 'Kopyalandı',
      factor: 'Sayı katsayısı', factorhint: 'Katsayıyla ölçeklenen sayılar bununla çarpılır. Rastgele seçilir; istersen kendin yaz ya da yenisini üret. Bir dosya maskelendikten sonra değiştirilemez.',
      factorSet: 'Uygula', factorNew: 'Yeni katsayı üret', factorDone: 'Katsayı {f} oldu.',
      factorRound: 'Katsayı {f} oldu. Dikkat: yuvarlak katsayı maskeli sayılardan kolay tahmin edilir; 2,4731 gibi bir değer daha güvenli.',
      factor_nan: 'Bir sayı yaz (ör. 2,4731).', factor_range: 'Katsayı 0,05 ile 50 arasında olmalı.',
      factor_near1: '1’e çok yakın katsayı (0,9–1,1) gerçek değerleri ele verir; başka bir değer seç.',
      factor_in_use: 'Bu oturumda sayılar zaten bu katsayıyla maskelendi; eski dosyalar ancak bununla geri açılır. Değiştirmek için önce “Yeni oturum”a bas.',
      key: 'Anahtar', keyhint: 'Anahtar açık Sırdaş bölmeleri arasında kendiliğinden paylaşılır; hepsi kapanınca silinir. Parolayla bu bilgisayarda sakla ya da metin olarak al; sitedeki Sırdaş ile aynı biçimdir.',
      pass: 'Parola (en az 8 karakter)', keyStore: 'Bu bilgisayarda sakla', keyLoadLocal: 'Saklananı yükle', keyCopy: 'Metin olarak kopyala', keyLoadText: 'Metinden yükle', keyReset: 'Yeni oturum', foot: 'Apache-2.0 · sirdas.ysfdurak.com',
      act_tag: 'Etiketle', act_drop: 'Çıkar (gönderme)', act_scale: 'Katsayıyla ölçekle', act_bucket: 'Aralığa çevir', act_date: 'Tarihi kaydır', action: 'İşlem',
      noRules: 'Henüz kural yok. Excel’de bir sütun seçip “Seçili aralığı ekle”ye bas.', colRule: '{c} sütunu', cellRule: '{a} aralığı', remove: 'Kaldır', label: 'Etiket',
      needSel: 'Önce Excel’de bir hücre ya da aralık seç.', added: 'Eklendi: {w}.',
      ck_ready: '{n} kural hazır. Maskeli kopya yeni bir çalışma kitabı olarak açılır; bu kitaba dokunulmaz.', ck_none: 'Önce en az bir sütun ya da hücre seç.',
      working: 'Hazırlanıyor…', reading: 'Dosya okunuyor…', done: 'Maskeli kopya açıldı: {h} değer gizlendi, {s} sayı ölçeklendi, {d} tarih kaydırıldı. {r}',
      leaks: 'Gizlediğin değerlerden {n} tanesi kopyada açık kalacak: {l}', piece: '{r} satırda gizlediğin adın bir parçası açık kalacak ({n} yer)', pieceRest: 'Gizlediğin adlarla aynı {n} sözcük başka satırlarda geçiyor (uyarı sayılmaz)', pieceSum: '{w}: gizlediğin {k} adın parçası, başka satırlarda {n} kez', fixProp: 'Başka hücrelerde de gizle', near: 'Gizlediğin değerlerle eşleşebilecek {n} yer açık kalacak: {l}. Emin olamadığım için dokunmadım.', nearCol: 'aynı adlı sütun {h}', pers: '{h} sütununu seçmedin; {n} hücrede kimlik, telefon, hesap, e-posta, ad ya da adres açık gidecek.', persMaybe: '{h} sütununu seçmedin; {n} hücrede ad olabilir.', half: '{h} sütunu yarı gizli: başka sütunda gizlediğin değerler burada da geçtiği için {n} hücre etiketlenecek, {a} hücre açık kalacak.', halfHide: '{h}: tamamını gizle', halfOpen: '{h}: tamamını açık bırak', tooBig: 'Bu kitap eklenti için çok büyük (sınır {m} dolu hücre). Satırları parçalara bölüp ayrı kitaplarda, aynı Sırdaş oturumunda maskele.', openLeft: '{h}: bütünüyle açık gidecek.', openUndo: 'Geri al', fixNear: 'Bunları da gizle', maybeName: 'Aynı adı taşıyan başka biri olabilir, ayrı numara verildi: {l}.', maybeSame: 'Aynı adı taşıyan başka biri de olabilir, listedeki kişinin numarası verildi: {l}.', hiddenSheets: 'Gizli sayfalar kopyaya alınmadı: {s}.',
      popup: 'Tarayıcı maskeli kopyanın açılacağı yeni pencereyi engelledi. Bu site için açılır pencerelere izin verip tekrar dene.', popupCopied: 'Bu sırada maskeli sayfa panoya kopyalandı; yeni bir kitaba yapıştırabilirsin.',
      noCreate: 'Bu Excel sürümü yeni kitap açamıyor. Maskeli sayfa panoya kopyalandı; yeni bir kitaba yapıştırabilirsin.', fail: 'Olmadı: {e}',
      restored: '{n} hücre geri açıldı.', restoredNone: 'Bu kitapta anahtarla eşleşen etiket, sayı ya da tarih bulunamadı.', noKey: 'Bu bölmede anahtar yok. Maskelediğin kitabı ve Sırdaş bölmesini açıp yeniden dene ya da aşağıdaki Anahtar bölümünden sakladığın anahtarı yükle.', keyShared: 'Anahtar, açık olan öteki Sırdaş bölmesinden alındı.', unknown: ' Anahtarda olmayan etiketler: {u}.',
      unsure: '{n} sayı ya da tarihten emin olamadım, {a} tanesini çevirdim (→ çevrildi, ≠ bırakıldı): {l}', unsureAll: 'Hepsini çevir', unsureNone: 'Hiçbirini çevirme', classScale: ' Bu sütun vardiya, yıl, ay ya da kat gibi bir sınıfa benziyor: ölçeklenince anlamsız bir sayı olur (vardiya 2 yerine 1,62 gibi); Etiketle ya da açık bırak.', codeScale: ' Bu sütun kod ya da numaraya benziyor: ölçeklenen kod başka bir gerçek koda dönüşebilir; Etiketle daha güvenli.', hiddenCols: 'Excel’de gizli olan satır ve sütunlar da kopyaya alındı: {s}.', keyClash: ' Şu etiketler bu oturumda başka değere verilmişti, bu oturumdaki değer kaldı: {l}.',
      passShort: 'Parola en az 8 karakter olmalı.', keyStored: 'Saklandı. Aynı parolayla yükleyebilirsin.', keyLoaded: '{n} anahtar yüklendi.', keyBad: 'Açılamadı. Parolayı ve metni kontrol et.', keyNone: 'Bu bilgisayarda saklanan anahtar yok.', keyCopied: 'Kopyalandı. Parolayı ayrı bir yerde tut.', keyResetDone: 'Yeni oturum başladı.',
      tplApplied: '“{n}” uygulandı: {m} sütun eşleşti.', tplSaved: '“{n}” kaydedildi.', tplNeedName: 'Şablona bir ad ver.', tplNeedCols: 'Şablon yalnızca sütun kurallarını saklar; önce bir sütun ekle.',
      fmt_formulas: '{n} formül değere çevrildi', fmt_notes: '{n} not', fmt_validations: '{n} açılır liste', fmt_conditional: '{n} koşullu biçim kuralı', fmt_tables: '{n} tablo tanımı', fmt_images: '{n} görsel', fmt_charts: '{n} grafik', fmt_shapes: '{n} metin kutusu ya da şekil', fmt_pivots: '{n} özet tablo', fmt_sheetsRemoved: '{n} sayfa', fmt_cleaned: 'Temizlenenler: {l}.'
    },
    en: {
      title: '<span class="bar">[OPERATION_1]</span> never reaches the AI.', lede: 'Pick the columns and cells to hide, open a masked copy with its formatting, and unmask the answer in this workbook. Data stays on your computer.',
      s1: 'Choose what to hide', s1hint: 'Select a column, range or cell in Excel, then add it. If you select a whole column the rule applies to the column.',
      addSel: 'Add selected range', showHeads: 'Pick from headers', hideHeads: 'Close header list', prop: 'If a value I hid appears in other cells, hide it there too', sheets: 'Hide sheet names', auto: 'Also find personal data automatically',
      tpl: 'Template', apply: 'Apply', save: 'Save', tplName: 'Template name', tplNone: 'No saved templates', tplGone: 'The template you chose was deleted elsewhere; the list has been refreshed.', tplPick: 'Choose a template',
      s2: 'Check and open the masked copy', mask: 'Create masked copy', maskAnyway: 'Create anyway',
      s3: 'Unmask the answer', s3hint: 'Open the workbook the AI returned and press this button: labels, scaled numbers and shifted dates are converted back in place. Labels inside formulas and numbers made in this session are converted too.',
      restoreWb: 'Unmask this workbook', reply: 'or paste a text answer', copy: 'Copy', copied: 'Copied',
      factor: 'Number factor', factorhint: 'Numbers you scale are multiplied by this. It is picked at random; you can type your own or generate a new one. It cannot be changed after a file has been masked.',
      factorSet: 'Apply', factorNew: 'Generate new factor', factorDone: 'The factor is now {f}.',
      factorRound: 'The factor is now {f}. Note: a round factor is easy to guess from the masked numbers; a value like 2.4731 is safer.',
      factor_nan: 'Type a number (e.g. 2.4731).', factor_range: 'The factor must be between 0.05 and 50.',
      factor_near1: 'A factor close to 1 (0.9–1.1) gives the real values away; pick another value.',
      factor_in_use: 'Numbers in this session were already masked with this factor, and old files can only be unmasked with it. Press “New session” first to change it.',
      key: 'Key', keyhint: 'Open Sırdaş panes share the key by themselves; it is cleared when they are all closed. Keep it on this computer with a password, or take it as text; it uses the same format as Sırdaş on the web.',
      pass: 'Password (at least 8 characters)', keyStore: 'Keep on this computer', keyLoadLocal: 'Load saved key', keyCopy: 'Copy as text', keyLoadText: 'Load from text', keyReset: 'New session', foot: 'Apache-2.0 · sirdas.ysfdurak.com',
      act_tag: 'Tag', act_drop: 'Remove (don’t send)', act_scale: 'Scale by factor', act_bucket: 'Convert to range', act_date: 'Shift dates', action: 'Action',
      noRules: 'No rules yet. Select a column in Excel and press “Add selected range”.', colRule: 'Column {c}', cellRule: 'Range {a}', remove: 'Remove', label: 'Label',
      needSel: 'Select a cell or range in Excel first.', added: 'Added: {w}.',
      ck_ready: '{n} rules ready. The masked copy opens as a new workbook; this one is not changed.', ck_none: 'Pick at least one column or cell first.',
      working: 'Working…', reading: 'Reading the file…', done: 'Masked copy opened: {h} values hidden, {s} numbers scaled, {d} dates shifted. {r}',
      leaks: '{n} of the values you hid would stay visible in the copy: {l}', piece: 'Part of a name you hid would stay visible in {r} rows ({n} places)', pieceRest: '{n} words that also occur in names you hid appear in other rows (not counted)', pieceSum: '{w}: part of {k} names you hid, {n} times in other rows', fixProp: 'Hide in other cells too', near: '{n} places that may match a value you hid would stay visible: {l}. I was not sure, so I left them.', nearCol: 'same-named column {h}', pers: 'You did not pick column {h}; {n} cells with ID, phone, account, e-mail, name or address data will go out visible.', persMaybe: 'You did not pick column {h}; {n} cells may hold names.', half: 'Column {h} is half hidden: values you hid in another column also appear here, so {n} cells will be tagged and {a} will stay visible.', halfHide: '{h}: hide all', halfOpen: '{h}: leave all visible', tooBig: 'This workbook is too big for the add-in (limit: {m} filled cells). Split the rows into separate workbooks and mask them in the same Sırdaş session.', openLeft: '{h}: will go out fully visible.', openUndo: 'Undo', fixNear: 'Hide these too', maybeName: 'Someone else may share this name, so it got its own number: {l}.', maybeSame: 'This could also be someone else with the same name, but it got the listed person’s number: {l}.', hiddenSheets: 'Hidden sheets were left out of the copy: {s}.',
      popup: 'The browser blocked the new window the masked copy opens in. Allow pop-ups for this site and try again.', popupCopied: 'Meanwhile the masked sheet was copied to the clipboard; you can paste it into a new workbook.',
      noCreate: 'This version of Excel cannot open a new workbook. The masked sheet was copied to the clipboard; paste it into a new workbook.', fail: 'That did not work: {e}',
      restored: '{n} cells unmasked.', restoredNone: 'No label, number or date in this workbook matched the key.', noKey: 'This pane has no key. Open the workbook you masked with its Sırdaş pane and try again, or load your saved key from the Key section below.', keyShared: 'The key came from the other open Sırdaş pane.', unknown: ' Labels not in the key: {u}.',
      unsure: 'I was not sure about {n} numbers or dates and converted {a} of them (→ converted, ≠ left): {l}', unsureAll: 'Convert all', unsureNone: 'Convert none', classScale: ' This column looks like a class such as shift, year, month or floor: scaling makes a meaningless number (shift 2 would become 1.62); use Tag or leave it open.', codeScale: ' This column looks like codes or numbers: a scaled code can turn into another real code; Tag is safer.', hiddenCols: 'Rows and columns hidden in Excel were copied too: {s}.', keyClash: ' These labels already stood for another value in this session, and that value was kept: {l}.',
      passShort: 'The password must be at least 8 characters.', keyStored: 'Saved. Load it with the same password.', keyLoaded: '{n} keys loaded.', keyBad: 'Could not open it. Check the password and the text.', keyNone: 'No key is saved on this computer.', keyCopied: 'Copied. Keep the password somewhere else.', keyResetDone: 'New session started.',
      tplApplied: '“{n}” applied: {m} columns matched.', tplSaved: '“{n}” saved.', tplNeedName: 'Give the template a name.', tplNeedCols: 'Templates keep column rules only; add a column first.',
      fmt_formulas: '{n} formulas turned into values', fmt_notes: '{n} notes', fmt_validations: '{n} drop-down lists', fmt_conditional: '{n} conditional formatting rules', fmt_tables: '{n} table definitions', fmt_images: '{n} images', fmt_charts: '{n} charts', fmt_shapes: '{n} text boxes or shapes', fmt_pivots: '{n} pivot tables', fmt_sheetsRemoved: '{n} sheets', fmt_cleaned: 'Removed: {l}.'
    }
  };
  const t = (k, v) => { let s = STR[LANG][k] ?? STR.tr[k] ?? k; if (v) s = s.replace(/\{(\w+)\}/g, (_, n) => v[n] ?? ''); return s; };
  const nf = n => Number(n).toLocaleString(LANG === 'en' ? 'en-GB' : 'tr-TR');
  const ACTS = ['tag', 'drop', 'scale', 'bucket', 'date'];

  /* ---------- durum ---------- */
  const st = { key: S.newKey(), rules: [], heads: null, armed: false, hideNear: false, open: new Map() }; // open: bütünüyle açık bırakılan sütunlar (sayfa|sütun → başlık)
  // kural: { kind:'col', sheet, col (Excel'de 0'dan sütun), header, action, label } | { kind:'cells', sheet, r0, c0, r1, c1, address, action:'tag' }

  /* ---------- anahtarın bölmeler arasında paylaşılması ---------- */
  // Excel her çalışma kitabına ayrı bir bölme açar: maskeleyen bölmenin anahtarı, yanıt kitabının bölmesinde yoktu ve
  // "Bu çalışma kitabını geri aç" hiçbir şey bulamıyordu (gerçek Excel denemesi, 23 Aralık 2026). Bölmeler aynı
  // bilgisayarda, aynı adresten açılır; anahtar aralarında BroadcastChannel ile bellekten geçer, diske yazılmaz.
  const kanal = typeof BroadcastChannel === 'function' ? new BroadcastChannel('sirdas-anahtar') : null;
  const dolu = k => Object.keys(k.entries).length + k.scaled.headers.length + k.dated.headers.length > 0;
  const yolla = () => { if (kanal && dolu(st.key)) kanal.postMessage({ tur: 'anahtar', key: st.key }); };
  let yeniOturum = false;   // "Yeni oturum"a basan kullanıcıya eski anahtar kendiliğinden geri gelmez
  if (kanal) kanal.onmessage = ({ data }) => {
    if (!data) return;
    if (data.tur === 'iste') return yolla();
    if (data.tur !== 'anahtar' || !data.key || data.key.format !== st.key.format) return;
    // Kendi anahtarı kullanılmış bölme başka oturumun anahtarını sessizce karıştırmaz; aynı oturumun yenisini alır.
    if (dolu(st.key) && (st.key.created !== data.key.created || Object.keys(data.key.entries).length < Object.keys(st.key.entries).length)) return;
    st.key = data.key; renderKey(); $('keyStatus').textContent = t('keyShared');
  };
  /** Bölmede anahtar yoksa öteki bölmelerden ister, kısa süre bekler. */
  async function anahtarIste() {
    if (!kanal || yeniOturum || dolu(st.key)) return;
    kanal.postMessage({ tur: 'iste' });
    for (let i = 0; i < 20 && !dolu(st.key); i++) await new Promise(r => setTimeout(r, 50));
  }

  /* ---------- Excel yardımcıları ---------- */
  const colLetter = c => S.colName(c);
  async function selection() {
    return Excel.run(async ctx => {
      const r = ctx.workbook.getSelectedRange(); r.load('address, rowIndex, columnIndex, rowCount, columnCount');
      const ws = r.worksheet; ws.load('name');
      const used = ws.getUsedRangeOrNullObject(true); used.load('rowIndex, rowCount, columnIndex');
      await ctx.sync();
      const head = used.isNullObject ? null : ws.getRangeByIndexes(used.rowIndex, r.columnIndex, 1, Math.min(r.columnCount, 200));
      const govde = head && used.rowCount > 1 && r.rowCount > 1 ? ws.getRangeByIndexes(used.rowIndex + 1, r.columnIndex, Math.min(used.rowCount - 1, 200), Math.min(r.columnCount, 200)) : null; // sınıf sütunu değerlerinden de anlaşılır
      if (head) { head.load('text'); if (govde) govde.load('text'); await ctx.sync(); }
      return { address: r.address, sheet: ws.name, r0: r.rowIndex, c0: r.columnIndex, rows: r.rowCount, cols: r.columnCount, usedTop: used.isNullObject ? 0 : used.rowIndex, usedRows: used.isNullObject ? 0 : used.rowCount, head: head ? head.text[0] : [], govde: govde ? govde.text : [] };
    });
  }
  /** Tüm sayfaların başlık satırı (kullanılan alanın ilk satırı). */
  async function allHeaders() {
    return Excel.run(async ctx => {
      const sheets = ctx.workbook.worksheets; sheets.load('items/name'); await ctx.sync();
      const out = [];
      for (const ws of sheets.items) { const u = ws.getUsedRangeOrNullObject(true); u.load('rowIndex, columnIndex, columnCount'); out.push({ ws, u }); }
      await ctx.sync();
      const rows = [];
      for (const { ws, u } of out) { if (u.isNullObject) continue; const h = ws.getRangeByIndexes(u.rowIndex, u.columnIndex, 1, u.columnCount); h.load('text'); rows.push({ name: ws.name, c0: u.columnIndex, h }); }
      await ctx.sync();
      return rows.map(x => ({ sheet: x.name, cols: x.h.text[0].map((v, i) => ({ col: x.c0 + i, header: String(v).trim() })).filter(c => c.header) }));
    });
  }
  /** Açık kitabın dosyası, dilimler halinde. */
  function fileBytes() {
    return new Promise((ok, no) => Office.context.document.getFileAsync(Office.FileType.Compressed, { sliceSize: 4194304 }, res => {
      if (res.status !== Office.AsyncResultStatus.Succeeded) return no(res.error);
      const f = res.value, n = f.sliceCount, parts = [];
      const next = i => f.getSliceAsync(i, s => {
        if (s.status !== Office.AsyncResultStatus.Succeeded) { f.closeAsync(); return no(s.error); }
        parts[i] = s.value.data;
        if (i + 1 < n) return next(i + 1);
        f.closeAsync();
        const len = parts.reduce((a, p) => a + p.length, 0), all = new Uint8Array(len); let o = 0;
        for (const p of parts) { all.set(p, o); o += p.length; }
        ok(all);
      });
      next(0);
    }));
  }
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
  async function needOfis() {
    if (!window.JSZip) await loadScript('../lib/jszip.min.js');
    if (!window.ExcelJS) await loadScript('../lib/exceljs.min.js');
    O.init({ ExcelJS: window.ExcelJS, JSZip: window.JSZip });
  }

  /* ---------- kurallar ---------- */
  function guessAction(values) {
    let n = 0, num = 0;
    for (const v of values) { if (v === '' || v == null) continue; n++; if (typeof v === 'number' || S.parseNumber(String(v), LANG)) num++; }
    return n && num / n >= 0.7 ? 'scale' : 'tag';
  }
  async function addSelection() {
    const sEl = $('maskStatus');
    let sel; try { sel = await selection(); } catch { sEl.textContent = t('needSel'); return; }
    const wholeCol = sel.rows >= 1048576 || (sel.usedRows && sel.r0 <= sel.usedTop && sel.r0 + sel.rows >= sel.usedTop + sel.usedRows);
    if (wholeCol) {
      for (let i = 0; i < sel.cols; i++) {
        const col = sel.c0 + i;
        if (st.rules.some(r => r.kind === 'col' && r.sheet === sel.sheet && r.col === col)) continue;
        st.rules.push({ kind: 'col', sheet: sel.sheet, col, header: String(sel.head[i] || '').trim(), action: $('newAct').value, label: '' });
      }
    } else {
      st.rules.push({ kind: 'cells', sheet: sel.sheet, r0: sel.r0, c0: sel.c0, r1: sel.r0 + sel.rows - 1, c1: sel.c0 + sel.cols - 1, address: sel.address.replace(/^.*!/, ''), action: 'tag' });
    }
    const last = st.rules[st.rules.length - 1], olcek = wholeCol && last && last.action === 'scale', sinif = olcek && S.classColumn(last.header, sel.govde.map(x => x[last.col - sel.c0])),
      code = olcek && !sinif && !S.classColumn(last.header, ['1', '3']) && S.suggestAction(last.header, ['1', '3']) === 'tag';
    sEl.textContent = t('added', { w: sel.address }) + (sinif ? t('classScale') : code ? t('codeScale') : '');
    st.armed = false; render();
  }
  async function toggleHeads() {
    const box = $('heads');
    if (!box.hidden) { box.hidden = true; $('showHeads').textContent = t('showHeads'); return; }
    st.heads = await allHeaders();
    box.textContent = '';
    for (const sh of st.heads) for (const c of sh.cols) {
      const l = document.createElement('label'); l.className = 'check';
      const i = document.createElement('input'); i.type = 'checkbox';
      i.checked = st.rules.some(r => r.kind === 'col' && r.sheet === sh.sheet && r.col === c.col);
      i.onchange = () => {
        if (i.checked) st.rules.push({ kind: 'col', sheet: sh.sheet, col: c.col, header: c.header, action: /tarih|date/i.test(c.header) ? 'date' : 'tag', label: '' });
        else st.rules = st.rules.filter(r => !(r.kind === 'col' && r.sheet === sh.sheet && r.col === c.col));
        st.armed = false; render();
      };
      const sp = document.createElement('span'); sp.textContent = (st.heads.length > 1 ? sh.sheet + ' · ' : '') + c.header + ' (' + colLetter(c.col) + ')';
      l.append(i, sp); box.append(l);
    }
    box.hidden = false; $('showHeads').textContent = t('hideHeads');
  }

  /* ---------- kitap + ayar ---------- */
  /** Dosyayı okur, kuralları Sırdaş ayarına çevirir. */
  function buildCfg(book) {
    const sheets = book.sheets.map(sh => ({ hdr: true, include: !sh.hidden, cols: {}, cells: [], holes: [], open: [...st.open.keys()].filter(x => x.startsWith(sh.name + '|')).map(x => +x.slice(sh.name.length + 1) - (sh.pos ? sh.pos.c0 : 0)) }));
    for (const r of st.rules) {
      const si = book.sheets.findIndex(sh => sh.name === r.sheet); if (si < 0) continue;
      const sh = book.sheets[si], sc = sheets[si], c0 = sh.pos ? sh.pos.c0 : 0;
      if (r.kind === 'col') { const c = r.col - c0; if (c >= 0 && c < sh.w) sc.cols[c] = { action: r.action, label: r.label }; }
      else sh.pos.r.forEach((abs, ri) => { if (abs < r.r0 || abs > r.r1) return; for (let c = r.c0; c <= r.c1; c++) { const ci = c - c0; if (ci >= 0 && ci < sh.w) sc.cells.push(`${ri},${ci}`); } });
    }
    return { sheets, propagate: $('optProp').checked, auto: $('optAuto').checked, hideSheetNames: $('optSheets').checked, hideNear: st.hideNear, lang: LANG, manual: [], keepRows: 0 };
  }
  async function doMask() {
    const sEl = $('maskStatus'), box = $('check');
    if (!st.rules.length) { sEl.textContent = t('ck_none'); return; }
    try {
      sEl.textContent = t('reading');
      const bytes = await fileBytes(); S.checkZip(bytes);
      sEl.textContent = t('working');
      const wb = XLSX.read(bytes, { type: 'array', cellDates: true, cellStyles: true });
      const book = O.bookFromSheetJS(XLSX, wb, LANG);
      const cfg = buildCfg(book);
      const res = S.maskBook(book, st.key, cfg);
      box.textContent = '';
      const pers = S.openPersonal(book, cfg, res);
      if ((res.leaks.total || res.near.total || pers.length) && !st.armed) {
        const at = l => `${l.value} (${l.where.cell ? l.where.sheet + ' · ' + l.where.cell : l.where.label || l.where.sheet || l.where.format})`;
        const n = document.createElement('div'); n.className = 'notice';
        const line = x => { const p = document.createElement('div'); p.textContent = x; n.append(p); };
        if (res.leaks.total) line(t('leaks', { n: nf(res.leaks.total), l: res.leaks.list.slice(0, 8).map(at).join(', ') }));
        const half = res.near.half || [], pcs = res.near.list.filter(x => x.kind === 'piece'), sums = res.near.list.filter(x => x.kind === 'pieceSum'), other = res.near.total - half.length - pcs.length, rest = res.near.list.filter(x => x.kind !== 'piece' && x.kind !== 'pieceSum');
        for (const h of half) line(t('half', { h: h.sheet + ' · ' + h.header, n: nf(h.hidden), a: nf(h.open) }));
        for (const h of pers) line(t(h.sure ? 'pers' : 'persMaybe', { h: h.sheet + ' · ' + h.header, n: nf(h.open) }));
        if (pcs.length || sums.length) { // tek satır; ayrıntı kapalı, açılınca hepsi
          const d = document.createElement('details'), sm = document.createElement('summary'); sm.textContent = pcs.length ? t('piece', { r: nf((res.near.piece || {}).rows || pcs.length), n: nf(pcs.length) }) : t('pieceRest', { n: nf(sums.length) }); d.append(sm);
          const by = new Map(); for (const x of pcs) { const k = x.value.toLocaleLowerCase(LANG); if (!by.has(k)) by.set(k, { v: x.value, at: [] }); by.get(k).at.push(x.where.cell ? x.where.sheet + ' · ' + x.where.cell : x.where.sheet || ''); }
          for (const g of by.values()) { const p = document.createElement('div'); p.textContent = `${g.v} (${nf(g.at.length)}): ${g.at.join(', ')}`; d.append(p); }
          for (const x of sums) { const p = document.createElement('div'); p.textContent = t('pieceSum', { w: x.value, k: nf(x.owners), n: nf(x.n) }); d.append(p); }
          n.append(d);
        }
        if (other) line(t('near', { n: nf(other), l: rest.slice(0, 8).map(at).concat(res.near.cols.slice(0, 4).map(c => t('nearCol', { h: c.sheet + ' · ' + c.header })), (res.near.calc || []).map(c => `${c.header} = ${c.by.join(' ' + c.op + ' ')}`)).join(', ') }));
        const row = document.createElement('div'); row.className = 'row';
        const abs = h => { const sh = book.sheets[h.si]; return h.c + (sh.pos ? sh.pos.c0 : 0); };
        for (const h of pers) if (!half.some(x => x.si === h.si && x.c === h.c)) row.append(
          btn(t('halfHide', { h: h.header }), () => { st.rules.push({ kind: 'col', sheet: h.sheet, col: abs(h), header: h.header, action: 'tag', label: h.cat }); st.armed = false; render(); doMask(); }),
          btn(t('halfOpen', { h: h.header }), () => { st.open.set(h.sheet + '|' + abs(h), h.header); render(); doMask(); }));
        for (const h of half) row.append(
          btn(t('halfHide', { h: h.header }), () => { st.rules.push({ kind: 'col', sheet: h.sheet, col: abs(h), header: h.header, action: 'tag', label: '' }); st.armed = false; render(); doMask(); }),
          btn(t('halfOpen', { h: h.header }), () => { st.open.set(h.sheet + '|' + abs(h), h.header); render(); doMask(); }));
        if (cfg.propagate && rest.length && !st.hideNear) row.append(btn(t('fixNear'), () => { st.hideNear = true; doMask(); }));
        if (!cfg.propagate) row.append(btn(t('fixProp'), () => { $('optProp').checked = true; st.armed = false; doMask(); }));
        row.append(btn(t('maskAnyway'), () => { st.armed = true; doMask(); }));
        n.append(row); box.append(n); sEl.textContent = ''; return;
      }
      for (const [k, ayni] of [['maybeName', false], ['maybeSame', true]]) { const ad = [...new Set((res.maybe || []).filter(x => !!x.ayni === ayni).map(x => x.text))]; if (ad.length) box.append(notice('info', t(k, { l: ad.slice(0, 5).join(', ') + (ad.length > 5 ? ' +' + nf(ad.length - 5) : '') }))); }
      const hid = book.sheets.filter(s => s.hidden).map(s => s.name);
      if (hid.length) box.append(notice('info', t('hiddenSheets', { s: hid.join(', ') })));
      const hc = book.sheets.filter(s => !s.hidden).flatMap(s => (s.hiddenCols || []).map(c => s.name + ' · ' + colLetter((s.pos ? s.pos.c0 : 0) + c)).concat((s.hiddenRows || []).map(r => s.name + ' · ' + ((s.pos ? s.pos.r[r] : r) + 1))));
      if (hc.length) box.append(notice('', t('hiddenCols', { s: hc.slice(0, 12).join(', ') })));
      await needOfis();
      const out = await O.excelMaskPreserve(bytes, book, res, { hideSheetNames: cfg.hideSheetNames });
      S.commit(st.key, res); yolla();
      const items = []; for (const k of ['formulas', 'notes', 'validations', 'conditional', 'tables', 'charts', 'shapes', 'pivots', 'images', 'sheetsRemoved']) if (out.report[k]) items.push(t('fmt_' + k, { n: nf(out.report[k]) }));
      const s = res.stats, msg = t('done', { h: nf(s.hidden + s.spread + s.auto), s: nf(s.scaled), d: nf(s.dated), r: items.length ? t('fmt_cleaned', { l: items.join(', ') }) : '' });
      if (window.Excel && Excel.createWorkbook) {
        try { await Excel.createWorkbook(b64(out.bytes)); sEl.textContent = msg; }
        catch (e) {
          if (!H.pencereEngellendi(e)) throw e;
          // Excel web maskeli kopyayı yeni pencerede açar; tarayıcı engellerse sayfayı panoya koy ve ne yapılacağını söyle.
          const so = res.sheets.find(x => x.include); let kopya = false;
          try { await navigator.clipboard.writeText(S.toTSV(so, LANG, book.sheets[so.index].rows)); kopya = true; } catch { /* pano izni yoksa yalnız uyar */ }
          sEl.textContent = t('popup') + (kopya ? ' ' + t('popupCopied') : '');
        }
      }
      else {
        const so = res.sheets.find(x => x.include); await navigator.clipboard.writeText(S.toTSV(so, LANG, book.sheets[so.index].rows)); sEl.textContent = t('noCreate');
      }
      st.armed = st.hideNear = false; renderKey();
    } catch (e) { sEl.textContent = e && ['too_many_cells', 'too_big_inflated'].includes(e.code) ? t('tooBig', { n: nf(e.cells || 0), m: nf(S.LIMITS.cells) }) : t('fail', { e: (e && (e.message || e.code)) || e }); }
  }

  /* ---------- geri açma ---------- */
  const isDateFmt = f => /(^|[^\\"])(d|y)/i.test(String(f || '')) && !/^(General|Genel|0|#)/i.test(String(f || ''));
  /** Hücrenin geri açılmış hali: { value, changed, unknown, unsure }. x: { v, f, h (başlık), fmt, sheet, idx, label } */
  function openCell(x, key, unsure, ren, T) {
    const o = { T, numbers: true, dates: true, lang: LANG, unsure, sheet: x.sheet, idx: x.idx, label: x.label, col: x.col, at: x.at, typed: 'n', cur: /[₺$€£]|TL|USD|EUR|GBP/.test(x.fmt), pct: /%/.test(x.fmt) };
    if (typeof x.f === 'string' && x.f.startsWith('=')) { const r = S.restoreFormula(x.f, key, o, ren); return { ...r, changed: r.blocked ? 1 : r.changed, value: r.blocked ? "'" + x.f : r.formula }; } // sayfa adını Excel kendisi değiştirir
    return typeof x.v === 'number' && isDateFmt(x.fmt) ? S.restoreSerial(x.v, key, o, x.h) : S.restoreValue(x.v, key, o, x.h);
  }
  /**
   * Excel'e metin yazmak hücreye elle yazmak gibidir: "0012" 12'ye, "573744" sayıya, "1-2" tarihe, "TRUE" mantıksala döner.
   * Metin olan hücrenin başına kesme konur (görünmez), değer metin kalır. "@" biçimli hücrede Excel çevirmez.
   */
  const yaz = (v, fmt) => (typeof v === 'string' && fmt !== '@' && /\d|^[=+\-@'#]|^(?:true|false|doğru|yanlış)$/i.test(v) ? "'" + v : v);
  const formulMu = (f, v) => typeof f === 'string' && f[0] === '=' && f !== v;
  async function restoreWorkbook() {
    const sEl = $('restoreStatus'); $('restoreMaybe').textContent = '';
    await anahtarIste();
    const key = st.key;
    if (!dolu(key)) { sEl.textContent = t('noKey'); return; }
    try {
      const r = await Excel.run(async ctx => {
        const sheets = ctx.workbook.worksheets; sheets.load('items/name'); await ctx.sync();
        const list = sheets.items.map(ws => { const u = ws.getUsedRangeOrNullObject(true); u.load('formulas, values, numberFormat, rowIndex, columnIndex'); return { ws, u, name: ws.name }; });
        await ctx.sync();
        let done = 0; const unknown = new Set(), maybe = [], T = S.tokenIndex(key);
        for (const { ws, u, name } of list) {
          if (u.isNullObject) continue;
          const F = u.formulas, V = u.values, N = u.numberFormat, real = key.sheetNames[name], to = real && !list.some(x => x.name === real) ? real.slice(0, 31) : name;
          let changed = false; const cols = S.answerColumns(key, name, V[0], V.slice(1), LANG);
          for (let r = 0; r < V.length; r++) for (let c = 0; c < V[r].length; c++) {
            if (V[r][c] === '' && !F[r][c]) continue;
            const x = { v: V[r][c], f: F[r][c], h: r > 0 ? String(V[0][c]) : null, fmt: String(N[r][c] || ''), sheet: name, idx: c, at: colLetter(u.columnIndex + c) + (u.rowIndex + r + 1), col: r > 0 ? cols[c] : undefined, label: String(V[r].find(q => typeof q === 'string' && q) || '') }, y = openCell(x, key, undefined, {}, T);
            (y.unknown || []).forEach(q => unknown.add(q));
            if (y.unsure.length) maybe.push({ ...x, to, r: u.rowIndex + r, c: u.columnIndex + c, list: y.unsure });
            const formul = formulMu(F[r][c], V[r][c]);
            if (y.changed) { F[r][c] = y.value; done++; changed = true; }
            if (!formul) F[r][c] = yaz(F[r][c], N[r][c]);
          }
          if (changed) {
            // Parça parça yazılır: Excel web tek istekte 5 MB'ı geçince reddeder.
            const adim = Math.max(1, Math.floor(40000 / F[0].length));
            for (let r = 0; r < F.length; r += adim) { const p = F.slice(r, r + adim); ws.getRangeByIndexes(u.rowIndex + r, u.columnIndex, p.length, p[0].length).formulas = p; await ctx.sync(); }
          }
          if (to !== name) ws.name = to;
        }
        await ctx.sync();
        return { done, unknown: [...unknown], maybe };
      });
      sEl.textContent = r.done ? t('restored', { n: nf(r.done) }) + (r.unknown.length ? t('unknown', { u: r.unknown.map(x => `[${x}]`).join(', ') }) : '') : t('restoredNone');
      showMaybe(r.maybe, key);
    } catch (e) { sEl.textContent = t('fail', { e: (e && e.message) || e }); }
  }
  /** Emin olunamayan hücreler yeriyle listelenir; seçim o hücrelerin yanıttaki asıl halinden yeniden yazılır. */
  function showMaybe(cells, key) {
    const box = $('restoreMaybe'); box.textContent = ''; if (!cells.length) return;
    const all = cells.flatMap(x => x.list.map(u => ({ ...u, at: `${x.to} · ${colLetter(x.c)}${x.r + 1}` }))), num = x => (typeof x === 'number' ? S.numText(x, LANG) : x);
    const n = notice('', t('unsure', { n: nf(all.length), a: nf(all.filter(u => u.on).length), l: S.spreadList(all).slice(0, 8).map(u => `${u.at}: ${num(u.from)} ${u.on ? '→' : '≠'} ${num(u.to)}`).join(', ') }));
    const row = document.createElement('div'); row.className = 'row';
    const pick = mode => Excel.run(async ctx => {
      for (const x of cells) { const y = openCell(x, key, mode, {}); ctx.workbook.worksheets.getItem(x.to).getRangeByIndexes(x.r, x.c, 1, 1).formulas = [[y.changed ? (formulMu(x.f, x.v) ? y.value : yaz(y.value, x.fmt)) : (typeof x.f === 'string' && x.f.startsWith('=') ? x.f : x.v)]]; x.list = y.unsure; }
      await ctx.sync();
    }).then(() => showMaybe(cells, key)).catch(e => { $('restoreStatus').textContent = t('fail', { e: e.message }); });
    row.append(btn(t('unsureAll'), () => pick('on')), btn(t('unsureNone'), () => pick('off'))); n.append(row); box.append(n);
  }
  function restoreText() {
    const reply = $('reply').value; if (reply !== st.reply) { st.reply = reply; st.unsure = undefined; }
    const r = S.restoreText(reply, st.key, { numbers: true, dates: true, lang: LANG, unsure: st.unsure }), box = $('replyMaybe');
    $('restored').textContent = S.restoredToText(r.parts); box.textContent = '';
    if (!r.unsure.length) return;
    const n = notice('', t('unsure', { n: nf(r.unsure.length), a: nf(r.unsure.filter(u => u.on).length), l: S.spreadList(r.unsure).slice(0, 8).map(u => `${u.where ? u.where + ': ' : ''}${u.from} ${u.on ? '→' : '≠'} ${u.to}`).join(', ') })), row = document.createElement('div'); row.className = 'row';
    row.append(btn(t('unsureAll'), () => { st.unsure = 'on'; restoreText(); }), btn(t('unsureNone'), () => { st.unsure = 'off'; restoreText(); })); n.append(row); box.append(n);
  }

  /* ---------- şablon ---------- */
  const TPL = 'sirdas_sablonlar';
  const tpls = () => { try { return JSON.parse(store.get(TPL) || '[]').filter(S.validProfile); } catch { return []; } };
  function renderTpl() {
    const sel = $('tplSel'), list = tpls(); sel.textContent = '';
    const o = document.createElement('option'); o.value = ''; o.textContent = list.length ? t('tplPick') : t('tplNone'); sel.append(o);
    list.forEach(p => { const x = document.createElement('option'); x.value = 'ad:' + p.name; // sıra değil ad: başka bölme listeyi değiştirince yanlış şablon uygulanmasın
      x.textContent = p.name; sel.append(x); });
  }
  async function applyTpl() {
    const v = $('tplSel').value; if (v === '') return;
    const p = tpls().find(x => 'ad:' + x.name === v); if (!p) { renderTpl(); $('tplStatus').textContent = t('tplGone'); return; }
    const heads = await allHeaders(); let m = 0;
    for (const sh of heads) for (const c of sh.cols) {
      const rule = p.columns.find(x => S.normHeader(x.header) === S.normHeader(c.header)); if (!rule) continue;
      st.rules = st.rules.filter(r => !(r.kind === 'col' && r.sheet === sh.sheet && r.col === c.col));
      st.rules.push({ kind: 'col', sheet: sh.sheet, col: c.col, header: c.header, action: ACTS.includes(rule.action) ? rule.action : 'tag', label: rule.label || '' }); m++;
    }
    const o = p.options || {};
    if (o.propagate !== undefined) $('optProp').checked = o.propagate;
    if (o.hideSheetNames !== undefined) $('optSheets').checked = o.hideSheetNames;
    if (o.auto !== undefined) $('optAuto').checked = o.auto;
    $('tplStatus').textContent = t('tplApplied', { n: p.name, m }); render();
  }
  function saveTpl() {
    const name = $('tplName').value.trim(), s = $('tplStatus');
    if (!name) { s.textContent = t('tplNeedName'); return; }
    const cols = st.rules.filter(r => r.kind === 'col' && r.header); if (!cols.length) { s.textContent = t('tplNeedCols'); return; }
    const seen = new Set(), columns = [];
    for (const r of cols) { const n = S.normHeader(r.header); if (seen.has(n)) continue; seen.add(n); columns.push({ header: r.header, action: r.action, label: r.label }); }
    const p = { format: 'sirdas-sablon', v: 1, name, created: new Date().toISOString(), options: { propagate: $('optProp').checked, auto: $('optAuto').checked, hideSheetNames: $('optSheets').checked, cats: S.DEFAULT_CATS }, columns, terms: [] };
    store.set(TPL, JSON.stringify(tpls().filter(x => x.name !== name).concat(p)));
    s.textContent = t('tplSaved', { n: name }); $('tplName').value = ''; renderTpl();
  }

  /* ---------- anahtar ---------- */
  const KEY = 'sirdas_eklenti_anahtar';
  const enc = s => btoa(unescape(encodeURIComponent(s))), dec = s => decodeURIComponent(escape(atob(s)));
  async function keyAction(kind) {
    const s = $('keyStatus'), pass = $('pass').value;
    try {
      if (kind === 'reset') { yeniOturum = true; st.key = S.newKey(); st.hideNear = false; s.textContent = t('keyResetDone'); renderKey(); return; }
      if (kind === 'loadText' || kind === 'loadLocal') {
        let raw = kind === 'loadLocal' ? store.get(KEY) : $('keyText').value.trim();
        if (!raw) { s.textContent = t('keyNone'); return; }
        if (raw.startsWith('SIRDAS1.')) raw = dec(raw.slice(8));
        const k = await S.decryptKey(JSON.parse(raw), pass);
        const used = Object.keys(st.key.entries).length || st.key.scaled.headers.length || st.key.dated.headers.length, clash = used ? S.keyClashes(st.key, k) : [];
        st.key = used ? S.mergeKeys(st.key, k) : k;
        s.textContent = t('keyLoaded', { n: nf(Object.keys(k.entries).length - clash.length) }) + (clash.length ? t('keyClash', { l: clash.slice(0, 5).map(x => `[${x}]`).join(', ') }) : ''); $('pass').value = ''; renderKey(); return;
      }
      if (pass.length < 8) { s.textContent = t('passShort'); return; }
      const file = JSON.stringify(await S.encryptKey(st.key, pass));
      if (kind === 'store') { store.set(KEY, file); s.textContent = t('keyStored'); }
      else { const txt = 'SIRDAS1.' + enc(file); $('keyText').value = txt; try { await navigator.clipboard.writeText(txt); } catch { $('keyText').select(); } s.textContent = t('keyCopied'); }
    } catch { s.textContent = t('keyBad'); }
  }

  /* ---------- çizim ---------- */
  const btn = (label, fn, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'b' + (cls ? ' ' + cls : ''); b.textContent = label; b.onclick = fn; return b; };
  function notice(kind, text) { const n = document.createElement('div'); n.className = 'notice' + (kind ? ' ' + kind : ''); const p = document.createElement('div'); p.textContent = text; n.append(p); return n; }
  function actSelect(val, fn) {
    const s = document.createElement('select'); s.className = 's'; s.setAttribute('aria-label', t('action'));
    for (const a of ACTS) { const o = document.createElement('option'); o.value = a; o.textContent = t('act_' + a); s.append(o); }
    s.value = val; s.onchange = () => fn(s.value); return s;
  }
  function render() {
    const box = $('rules'); box.textContent = '';
    if (!st.rules.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = t('noRules'); box.append(e); }
    st.rules.forEach((r, i) => {
      const row = document.createElement('div'); row.className = 'rule';
      const b = document.createElement('b'); b.textContent = r.kind === 'col' ? (r.header || t('colRule', { c: colLetter(r.col) })) : t('cellRule', { a: r.address });
      const rm = btn(t('remove'), () => { st.rules.splice(i, 1); st.armed = false; render(); });
      const w = document.createElement('span'); w.className = 'where'; w.textContent = r.sheet + ' · ' + (r.kind === 'col' ? t('colRule', { c: colLetter(r.col) }) : r.address);
      row.append(b, rm, w);
      if (r.kind === 'col') {
        const ctl = document.createElement('div'); ctl.className = 'ctl';
        ctl.append(actSelect(r.action, v => { r.action = v; st.armed = false; }));
        const inp = document.createElement('input'); inp.className = 'i mono'; inp.placeholder = t('label'); inp.maxLength = 24; inp.value = r.label || (r.header ? S.slug(r.header) : '');
        inp.setAttribute('aria-label', t('label')); inp.onchange = () => { r.label = S.slug(inp.value); }; inp.style.width = '120px';
        ctl.append(inp); row.append(ctl);
      }
      box.append(row);
    });
    // Açık bırakma kararı görünür kalır ve geri alınabilir; yoksa sonraki kopyada sütun sorulmadan açık giderdi.
    for (const [k, h] of st.open) {
      if (st.rules.some(r => r.kind === 'col' && r.sheet + '|' + r.col === k)) continue;
      const row = notice('info', t('openLeft', { h })); row.append(btn(t('openUndo'), () => { st.open.delete(k); st.armed = false; render(); })); box.append(row);
    }
    const c = $('check'); c.textContent = '';
    c.append(notice(st.rules.length ? 'info' : '', st.rules.length ? t('ck_ready', { n: st.rules.length }) : t('ck_none')));
  }
  const fmtFactor = f => f.toLocaleString(LANG === 'tr' ? 'tr-TR' : 'en-GB', { maximumFractionDigits: 4 });
  function renderKey() { $('keyCount').textContent = nf(Object.keys(st.key.entries).length); $('factorIn').value = fmtFactor(st.key.factor); }
  /** Katsayıyı elle ver (val) ya da yenisini üret (val yok). Kural çekirdekte: S.setFactor. */
  function factorAction(val) {
    const s = $('factorStatus');
    try { const r = S.setFactor(st.key, val); renderKey(); s.textContent = t(r.code === 'round' ? 'factorRound' : 'factorDone', { f: fmtFactor(st.key.factor) }); }
    catch (e) { renderKey(); const k = String((e && e.message) || e); s.textContent = STR.tr[k] ? t(k) : t('fail', { e: k }); }
  }
  function applyStatic() {
    document.documentElement.lang = LANG;
    $('t_title').innerHTML = t('title');
    const map = { t_lede: 'lede', t_s1: 's1', t_s1hint: 's1hint', addSel: 'addSel', showHeads: 'showHeads', t_prop: 'prop', t_sheets: 'sheets', t_auto: 'auto', t_tpl: 'tpl', tplApply: 'apply', tplSave: 'save', t_s2: 's2', mask: 'mask', t_s3: 's3', t_s3hint: 's3hint', restoreWb: 'restoreWb', t_reply: 'reply', copyRestored: 'copy', t_keyhint: 'keyhint', t_factorhint: 'factorhint', factorSet: 'factorSet', factorNew: 'factorNew', keyStore: 'keyStore', keyLoadLocal: 'keyLoadLocal', keyCopy: 'keyCopy', keyLoadText: 'keyLoadText', keyReset: 'keyReset', t_foot: 'foot' };
    for (const id in map) $(id).textContent = t(map[id]);
    $('t_key').firstChild.textContent = t('key') + ' (';
    $('t_factor').firstChild.textContent = t('factor');
    $('tplName').placeholder = t('tplName'); $('pass').placeholder = t('pass');
    const na = $('newAct'); na.textContent = ''; for (const a of ACTS) { const o = document.createElement('option'); o.value = a; o.textContent = t('act_' + a); na.append(o); }
    na.setAttribute('aria-label', t('action'));
  }

  function start() {
    try { LANG = /^tr/i.test(Office.context.displayLanguage || '') ? 'tr' : 'en'; } catch { LANG = /^tr/i.test(navigator.language) ? 'tr' : 'en'; }
    $('ver').textContent = 'v' + S.VERSION;
    applyStatic(); renderTpl(); render(); renderKey();
    $('addSel').onclick = addSelection;
    $('showHeads').onclick = () => toggleHeads().catch(e => { $('maskStatus').textContent = t('fail', { e: e.message }); });
    $('mask').onclick = doMask;
    $('restoreWb').onclick = restoreWorkbook;
    $('reply').oninput = restoreText;
    $('copyRestored').onclick = async e => { try { await navigator.clipboard.writeText($('restored').textContent); e.target.textContent = t('copied'); setTimeout(() => { e.target.textContent = t('copy'); }, 1500); } catch { const r = document.createRange(); r.selectNodeContents($('restored')); getSelection().removeAllRanges(); getSelection().addRange(r); } };
    $('tplApply').onclick = () => applyTpl().catch(e => { $('tplStatus').textContent = t('fail', { e: e.message }); });
    $('tplSave').onclick = saveTpl;
    for (const [id, k] of [['keyStore', 'store'], ['keyLoadLocal', 'loadLocal'], ['keyCopy', 'copy'], ['keyLoadText', 'loadText'], ['keyReset', 'reset']]) $(id).onclick = () => keyAction(k);
    $('factorSet').onclick = () => factorAction($('factorIn').value);
    $('factorIn').onkeydown = e => { if (e.key === 'Enter') factorAction($('factorIn').value); };
    $('factorNew').onclick = () => factorAction();
    for (const id of ['optProp', 'optSheets', 'optAuto']) $(id).onchange = () => { st.armed = false; };
    anahtarIste();
  }
  window.__sirdasEklenti = { st };
  if (window.Office && Office.onReady) Office.onReady(() => start()); else start();
})();
