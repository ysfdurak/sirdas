/*
 * Sırdaş arayüzü. Maskeleme mantığının tamamı src/core.js'te (Sirdas); burada yalnızca ekran, seçim ve dosya işleri var.
 * Ortam ayarları (SIRDAS_ENV): artifact (claude.ai sayfası mı), xlsxUrl (SheetJS adresi), workerUrl / workerSrc.
 */
(() => {
  'use strict';
  const S = window.Sirdas, O = window.SirdasOfis;
  const ENV = window.SIRDAS_ENV || {};
  const KOK = ENV.artifact ? '/' : new URL(ENV.kok || './', location.href).pathname; // uygulamanın klasörü; dil değişince adres değiştiği için açılışta bir kez hesaplanır
  const $ = id => document.getElementById(id);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* tarayıcı saklamayı kapatmış olabilir */ } }
  };
  let LANG = /^en/.test(document.documentElement.lang) ? 'en' : 'tr';
  if (ENV.artifact) { const s = store.get('sirdas_dil'); if (s === 'en' || s === 'tr') LANG = s; }

  /* ---------------- Metinler ---------------- */
  const { STR, CATN, singular } = window.SIRDAS_I18N;
  const t = (k, v) => { let s = STR[LANG][k] ?? STR.tr[k] ?? k; if (v && LANG === 'en') s = singular(s, v); if (v) s = s.replace(/\{(\w+)\}/g, (_, n) => v[n] ?? ''); return s; };
  const nf = n => n.toLocaleString(LANG === 'en' ? 'en-GB' : 'tr-TR');
  /** Etiket türünün okunur adı: bilinen tür, yoksa sütunun ya da alanın kendi başlığı ("Müşteri Kodu"); ikisi de yoksa küçük harfli etiket ("musteri kodu"). */
  const catLabel = c => {
    if (CATN[LANG][c]) return CATN[LANG][c];
    const heads = state.book ? state.book.sheets.flatMap(sh => sh.rows[0] || []) : state.struct ? state.struct.fields.map(f => f.name) : [];
    return heads.find(h => String(h).trim() && S.slug(h) === c) || c.replace(/_/g, ' ').toLowerCase();
  };
  const ACTIONS = ['tag', 'drop', 'scale', 'bucket', 'date', 'group'];

  function applyStatic() {
    document.documentElement.lang = LANG;
    document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
    document.querySelectorAll('[data-tph]').forEach(el => { el.placeholder = t(el.dataset.tph); });
    document.querySelectorAll('[data-ttl]').forEach(el => { el.title = t(el.dataset.ttl); });
    document.querySelectorAll('[data-tal]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.tal)); });
    $('preview').dataset.empty = t('emptyMasked'); $('restored').dataset.empty = t('emptyRestored');
    const demo = $('demoBar'); demo.textContent = demo.getAttribute('aria-pressed') === 'true' ? t('demoValue') : t('demoToken');
    document.title = t('docTitle');
    renderLang();
  }
  function renderLang() {
    const box = $('langSwitch'); box.textContent = '';
    for (const l of ['tr', 'en']) {
      let el;
      if (ENV.artifact) { el = document.createElement('button'); el.type = 'button'; el.onclick = () => setLang(l); }
      else { el = document.createElement('a'); el.href = KOK + (l === 'en' ? 'en/' : '') + '?lang=' + l; }
      // Kendi verisi varken dil değişimi sayfayı yenilemez: tablo ve anahtar yerinde kalır.
      // Sayfa yenilenecekse (örnek veride ya da iş yokken) kutulara yazılan metin kaybolur: önce sorulur (19 Aralık 2026 kararı).
      // Metin bilerek sayfa dışında (sessionStorage dahil) saklanmaz.
      if (!ENV.artifact) el.addEventListener('click', e => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (state.sample || !hasWork()) { if (l !== LANG && typedText() && !confirm(t('langLoseText'))) e.preventDefault(); return; }
        e.preventDefault(); if (l !== LANG) { setLang(l); document.querySelectorAll('link[href]').forEach(x => { x.href = x.href; }); history.replaceState(null, '', KOK + (l === 'en' ? 'en/' : '')); }
      });
      el.textContent = l.toUpperCase(); el.setAttribute('aria-current', l === LANG); el.lang = l;
      box.append(el);
    }
  }
  function setLang(l) {
    if (l === LANG) return;
    LANG = l; store.set('sirdas_dil', l);
    applyStatic(); renderCats(); renderTplSel(); syncOpts();
    // claude.ai sayfasında dil sayfa içinde değişir: örnek yeniden yüklenirken kullanıcının yazdığı yanıt korunur.
    if (state.sample) { const own = $('replyTag').hidden ? $('reply').value : ''; loadSample().then(() => { if (own) { $('reply').value = own; $('replyTag').hidden = true; renderRestore(); } }); }
    else refresh();
  }
  /** Sayfa yenilenince kaybolacak, kullanıcının kendi yazdığı metin var mı (örnek yanıt sayılmaz). */
  const typedText = () => ($('replyTag').hidden && $('reply').value.trim()) || ['keyIn', 'pasteArea', 'structPasteArea'].some(id => $(id) && $(id).value.trim());
  const hasWork = () => !!(state.book || state.struct || state.doc || $('source').value || Object.keys(state.key.entries).length);

  /* ---------------- Durum ---------------- */
  const newSheetCfg = () => ({ hdr: true, include: true, cols: {}, cells: new Set(), holes: new Set(), open: new Set() });
  const state = {
    view: 'table', book: null, idx: 0, sheetCfg: [],
    propagate: true, auto: false, cats: S.DEFAULT_CATS.slice(), hideSheetNames: true, manual: [], ignored: [],
    textAuto: true,
    key: S.newKey(), keyDirty: false, factorSet: false, unsure: undefined, gridPos: [-1, 0], tres: null, xres: null, sample: true,
    backOff: new Set(), backNum: true, backDate: true, numState: {}, lastReply: '',
    orig: null, doc: null, struct: null, srules: {}, sres: null,
    hideNear: false, nearOk: '' // belirsiz eşleşmeler: gizlensin mi; kullanıcının “açık kalsın” dediği listenin imzası
  };
  const sheet = () => state.book && state.book.sheets[state.idx];
  const scfg = () => state.sheetCfg[state.idx];
  const cur = () => state.view === 'table' ? state.tres : state.view === 'struct' ? state.sres : state.xres;
  const coreCfg = extra => Object.assign({
    sheets: state.sheetCfg.map(sc => ({ hdr: sc.hdr, include: sc.include, cols: sc.cols, cells: [...sc.cells], holes: [...sc.holes], open: [...sc.open] })),
    propagate: state.propagate, auto: state.auto, cats: state.cats, manual: state.manual, hideSheetNames: state.hideSheetNames, hideNear: state.hideNear, lang: LANG
  }, extra || {});
  /** Henüz kopyalanmamış yeni etiketler de dahil, ekranda geçerli anahtar. */
  let effMemo = null;
  const eff = () => effMemo || (effMemo = S.keyWith(state.key, cur()));
  /** Ekrandaki sonucu anahtara işler (kopyalama, indirme, görünüm değişimi). Kendi verisinde anahtar "kaydedilmedi" sayılır. */
  function commitCurrent(res) {
    const r = res || cur(); if (!r) return;
    S.commit(state.key, r); effMemo = null;
    if (!state.sample && (Object.keys(r.added || {}).length || (r.stats && r.stats.scaled + r.stats.dated))) state.keyDirty = true;
  }
  /**
   * Örnekten çıkış: kullanıcının ilk metni, dosyası ya da anahtarı gelince örneğin etiketleri, katsayısı, tarih kaydırması ve yanıtı silinir.
   * Kalırsa örnekteki adlar kullanıcının anahtarına karışır, yanıtındaki gerçek sayılar da bölünürdü.
   */
  function leaveSample() {
    if (!state.sample) return;
    const f = state.factorSet ? state.key.factor : null;
    Object.assign(state, { sample: false, key: S.newKey(), keyDirty: false, manual: [], ignored: [], backOff: new Set(), book: null, sheetCfg: [], idx: 0, tres: null, xres: null, sres: null, orig: null, numState: {}, unsure: undefined, hideNear: false, nearOk: '' });
    if (f) S.setFactor(state.key, f);
    effMemo = null;
    if (!$('replyTag').hidden) { $('reply').value = ''; $('replyTag').hidden = true; }
  }

  /* ---------------- Hesaplayıcı (Worker) ---------------- */
  const engine = (() => {
    let w = null, seq = 0, loaded = null; const pend = new Map();
    try {
      w = ENV.workerSrc ? new Worker(URL.createObjectURL(new Blob([ENV.workerSrc], { type: 'text/javascript' }))) : new Worker(KOK + 'src/worker.js');
      w.onmessage = e => { const p = pend.get(e.data.id); if (!p) return; pend.delete(e.data.id); e.data.ok ? p.ok(e.data.result) : p.no(new Error(e.data.error)); };
      w.onerror = ev => { if (ev && ev.preventDefault) ev.preventDefault(); w = null; for (const p of pend.values()) p.no(new Error('worker')); pend.clear(); };
    } catch { w = null; }
    const call = msg => new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); w.postMessage(Object.assign(msg, { id })); });
    return {
      async mask(book, key, cfg) {
        if (w) {
          try { if (loaded !== book) { await call({ type: 'load', book }); loaded = book; } return await call({ type: 'mask', key: { ...key, rec: undefined }, cfg }); }
          catch { w = null; }
        }
        return S.maskBook(book, key, cfg);
      },
      /** Uzun yanıtı arka planda geri açar; hesaplayıcı yoksa (claude.ai sayfası, eski tarayıcı) burada hesaplar. */
      async restore(text, key, opts, max) {
        if (w) { try { return await call({ type: 'restore', text, key, opts, max }); } catch { /* aşağıda yeniden hesaplanır */ } }
        return S.restoreView(text, key, opts, max);
      }
    };
  })();

  /* ---------------- Dosya kaydetme ve kütüphane ---------------- */
  let dl = null;
  const canSave = () => !ENV.artifact || !!dl;
  async function saveFile(name, data) {
    if (ENV.artifact) return dl.save({ filename: name, data });
    const blob = data instanceof Blob ? data : new Blob([data]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    return { status: 'saved' };
  }
  async function saveWithStatus(name, data, st) {
    try { await saveFile(name, data); st.textContent = t('saved'); return true; }
    catch (e) { const c = e && e.code; st.textContent = c === 'declined' ? t('dlDeclined') : c === 'rate_limited' ? t('dlBusy') : t('dlNo'); return false; }
  }
  const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('load')); document.head.append(s); });
  const needXlsx = async () => { if (!window.XLSX) await loadScript(ENV.xlsxUrl || KOK + 'lib/xlsx.full.min.js'); };
  /** Biçimli Excel, Word ve PowerPoint için ExcelJS ve JSZip; PDF için pdf.js. İlk kullanımda yüklenir. */
  async function needOfis() {
    if (!window.JSZip) await loadScript(ENV.jszipUrl || KOK + 'lib/jszip.min.js');
    if (!window.ExcelJS) await loadScript(ENV.exceljsUrl || KOK + 'lib/exceljs.min.js');
    O.init({ ExcelJS: window.ExcelJS, JSZip: window.JSZip, ...(pdfLib ? { pdfjsLib: pdfLib } : {}) });
  }
  /** pdf.js 4.10.38 (ES modülü). Sitede işçi ayrı iş parçacığında çalışır; claude.ai yapıtında işçi başka kökenden
   *  geldiği için ana iş parçacığına alınır (window.pdfjsWorker). getDocument isEvalSupported:false ile çağrılır (ofis.js). */
  let pdfLib = null;
  async function needPdf() {
    if (!pdfLib) {
      const workerUrl = new URL(ENV.pdfWorkerUrl || KOK + 'lib/pdf.worker.min.mjs', location.href).href;
      if (ENV.artifact && !window.pdfjsWorker) window.pdfjsWorker = await import(workerUrl);
      pdfLib = await import(new URL(ENV.pdfUrl || KOK + 'lib/pdf.min.mjs', location.href).href);
      pdfLib.GlobalWorkerOptions.workerSrc = workerUrl;
    }
    O.init({ pdfjsLib: pdfLib });
  }
  const extOf = n => (String(n).toLowerCase().match(/\.([a-z0-9]+)$/) || [, ''])[1];
  async function copyText(text, btn, selectEl) {
    const old = btn.textContent;
    try { await navigator.clipboard.writeText(text); btn.textContent = t('copied'); }
    catch { const r = document.createRange(); r.selectNodeContents(selectEl); const s = getSelection(); s.removeAllRanges(); s.addRange(r); btn.textContent = t('selected'); }
    setTimeout(() => { btn.textContent = old; }, 1600);
  }

  /* ---------------- Hesap ve çizim ---------------- */
  let seq = 0, busyTimer = null, tableBusy = false, tableNext = null;
  async function refresh() {
    const my = ++seq;
    if (state.view === 'table') {
      if (!state.book) { state.tres = null; renderAll(); return; }
      // Aynı anda tek hesap: büyük tabloda ayar art arda değişince her tıklama kuyruğa yeni iş ekliyor, sonuç hepsi bitince geliyordu.
      // Hesap sürerken gelen istekler tek yeni hesapta birleşir; bekleyen çağrılar onun sonucunu bekler.
      if (tableBusy) { if (!tableNext) { let done; tableNext = { p: new Promise(r => { done = r; }) }; tableNext.done = done; } return tableNext.p; }
      tableBusy = true; clearTimeout(busyTimer);
      if (state.book.sheets.some(s => s.rows.length > 3000)) showBusy(true); else busyTimer = setTimeout(() => showBusy(true), 150);
      let res;
      try { res = await engine.mask(state.book, state.key, coreCfg({ keepRows: 200 })); }
      catch { res = null; }
      finally { tableBusy = false; if (my === seq || state.view !== 'table') { clearTimeout(busyTimer); showBusy(false); } }
      if (tableNext) { const n = tableNext; tableNext = null; if (state.view === 'table') await refresh(); n.done(); return; }
      if (my !== seq) return;
      state.tres = res; state.failed = !res;
    } else if (state.view === 'struct') {
      state.sres = null;
      if (state.struct) { try { state.sres = S.maskStruct(state.struct.text, state.struct.kind, state.key, { rules: state.srules, propagate: state.propagate, auto: state.auto, cats: state.cats, manual: state.manual, hideNear: state.hideNear, lang: LANG }); state.failed = false; } catch { state.sres = null; state.failed = true; } }
    } else {
      state.xres = S.maskText($('source').value, state.key, { auto: state.textAuto, cats: state.cats, manual: state.manual, ignored: state.ignored, lang: LANG });
      if (state.doc) checkDoc(state.doc, my);
    }
    renderAll();
  }
  /** Belge görünümünde yeşil yazı, ekrandaki metne değil indirilecek dosyanın kendisine bakılarak verilir (öznitelik, bağlantı, grafik dahil). */
  async function checkDoc(d, my) {
    d.check = null; let c;
    try { await needOfis(); const o = await O.docMask(d.bytes, state.key, { auto: state.textAuto, cats: state.cats, manual: state.manual, ignored: state.ignored, lang: LANG, dry: true }); c = { leaks: o.leaks, near: o.near }; }
    catch { c = { fail: true }; }
    if (my !== seq || state.doc !== d) return;
    d.check = c; renderCheck();
  }
  let laterT; const later = (ms = 120) => { clearTimeout(laterT); laterT = setTimeout(refresh, ms); };
  function showBusy(on) {
    let b = document.querySelector('#gridWrap .busy');
    if (on && !b) { b = document.createElement('div'); b.className = 'busy'; b.textContent = t('busy'); $('gridWrap').append(b); }
    if (!on && b) b.remove();
    // Hesap sürerken eski sonuç kopyalanmasın ya da indirilmesin; düğmeler sonuç gelince renderCheck'te açılır.
    if (on) { $('stats').textContent = t('busy'); $('copyOut').disabled = $('saveXlsx').disabled = true; }
  }
  function renderAll() {
    effMemo = null;
    if (state.view === 'table') { renderSheets(); renderGrid(); renderColPanel(); }
    else if (state.view === 'struct') renderStruct();
    else renderText();
    renderDocBanner();
    renderStats(); renderSuggest(); renderCheck(); renderSendSum(); renderGuide(); renderLedger(); renderBack();
    $('sampleTag').hidden = !state.sample;
    $('catChips').hidden = !(state.view === 'text' ? state.textAuto : state.auto);
  }
  const isWhole = v => !!(v && v.p && v.p.length === 1 && typeof v.p[0] !== 'string');
  const disp = v => v instanceof Date ? S.fmtLocal(v, LANG) : v == null ? '' : typeof v === 'number' ? S.numText(v, LANG) : String(v);
  function renderParts(el, parts) {
    for (const p of parts) {
      if (typeof p === 'string') { el.append(p); continue; }
      const s = document.createElement('span');
      if (p.t) { s.className = 'tok'; s.textContent = `[${p.t}]`; }
      else { s.className = 'xval'; s.textContent = disp(p.x); }
      s.title = p.v; el.append(s);
    }
  }

  function renderSheets() {
    const box = $('sheetTabs'), b = state.book;
    box.hidden = !b || b.sheets.length < 2; $('includeWrap').hidden = box.hidden;
    box.textContent = '';
    if (!b) return;
    b.sheets.forEach((sh, i) => {
      const sc = state.sheetCfg[i], btn = document.createElement('button');
      btn.type = 'button'; btn.setAttribute('role', 'tab'); btn.setAttribute('aria-selected', i === state.idx);
      btn.className = sc.include ? '' : 'offsheet'; btn.append(sh.name);
      if (sh.hidden) { const h = document.createElement('span'); h.className = 'hid'; h.textContent = t('hiddenSheet'); btn.append(h); }
      const n = Object.keys(sc.cols).length + sc.cells.size;
      if (n) { const c = document.createElement('span'); c.className = 'n'; c.textContent = n; btn.append(c); }
      btn.onclick = () => { state.idx = i; $('hdrChk').checked = state.sheetCfg[i].hdr; $('includeChk').checked = state.sheetCfg[i].include; renderAll(); };
      box.append(btn);
    });
    $('includeChk').checked = scfg().include; $('hdrChk').checked = scfg().hdr;
  }

  const MAX_ROWS = 200;
  function renderGrid() {
    const wrap = $('gridWrap'), sh = sheet(), act = document.activeElement;
    const keep = wrap.contains(act), G = state.gridPos;
    wrap.textContent = '';
    $('clearSel').disabled = !sh;
    if (!sh) {
      const e = document.createElement('div'); e.className = 'empty-grid';
      const h = document.createElement('strong'); h.textContent = t('gridEmptyH');
      const p = document.createElement('span'); p.textContent = t('gridEmptyP');
      e.append(h, p); wrap.append(e); $('gridNote').hidden = true; return;
    }
    const sc = scfg(), so = state.tres && state.tres.sheets.find(s => s.index === state.idx);
    const rows = so ? so.rows : sh.rows.slice(0, MAX_ROWS);
    const drop = new Set(so ? so.dropped : []);
    const tb = document.createElement('table'); tb.className = 'grid';
    const thead = document.createElement('thead'), hr = document.createElement('tr');
    hr.append(document.createElement('th'));
    for (let c = 0; c < sh.w; c++) {
      const th = document.createElement('th'), b = document.createElement('button'), rule = sc.cols[c];
      b.type = 'button'; b.textContent = S.colName(c); b.dataset.col = c; b.dataset.g = `-1,${c}`; b.tabIndex = -1;
      b.className = rule ? (rule.action === 'drop' ? 'drop' : 'on') : '';
      b.setAttribute('aria-pressed', !!rule); b.setAttribute('aria-label', t('colAria', { c: S.colName(c) }));
      th.append(b); if ((sh.hiddenCols || []).includes(c)) { const x = document.createElement('span'); x.className = 'hid'; x.textContent = t('hiddenSheet'); th.append(x); b.title = t('hiddenColTitle'); }
      hr.append(th);
    }
    thead.append(hr); tb.append(thead);
    const body = document.createElement('tbody');
    rows.slice(0, MAX_ROWS).forEach((row, r) => {
      const tr = document.createElement('tr'); if (sc.hdr && r === 0) tr.className = 'headrow';
      const rn = document.createElement('td'); rn.className = 'rn';
      const rb = document.createElement('button'); rb.type = 'button'; rb.textContent = r + 1; rb.dataset.row = r; rb.dataset.g = `${r},-1`; rb.tabIndex = -1; if ((sh.hiddenRows || []).includes(r)) { rb.title = t('hiddenRowTitle'); rn.classList.add('hidrow'); } rb.setAttribute('aria-label', t('rowAria', { r: r + 1 }));
      const src = sh.rows[r];
      if (src.some(Boolean) && row.every((v, c) => !String(src[c]).trim() || drop.has(c) || isWhole(v))) rb.className = 'on';
      rn.append(rb); tr.append(rn);
      row.forEach((v, c) => {
        const td = document.createElement('td'); td.dataset.r = r; td.dataset.c = c; td.dataset.g = `${r},${c}`; td.tabIndex = -1;
        if (drop.has(c) && !(sc.hdr && r === 0)) { td.className = 'dropcol'; td.textContent = src[c]; }
        else if (v && v.p) renderParts(td, v.p);
        else td.textContent = typeof v === 'number' ? src[c] : disp(v);
        td.setAttribute('aria-label', t('cellAria', { a: S.colName(c) + (r + 1), v: src[c] || t('emptyCell') }) + (isWhole(v) ? t('hiddenSuffix') : ''));
        tr.append(td);
      });
      body.append(tr);
    });
    tb.append(body); wrap.append(tb);
    // Klavyede tablo tek duraktır: Tab bir kez girer, ok tuşları harf, satır numarası ve hücreler arasında gezer.
    const stop = wrap.querySelector(`[data-g="${G[0]},${G[1]}"]`) || wrap.querySelector('[data-g="-1,0"]');
    if (stop) { stop.tabIndex = 0; if (keep) stop.focus({ preventScroll: true }); }
    const note = $('gridNote'); note.hidden = false;
    note.textContent = (sh.rows.length > MAX_ROWS ? t('gridMore', { n: nf(MAX_ROWS), total: nf(sh.rows.length) }) : '') + t('gridNote');
  }

  /** Sütunun ne kadarı sayı, ne kadarı tarih? Varsayılan işlemi ve uyarıları buna göre seçeriz. */
  function colProfile(sh, sc, c) {
    let n = 0, num = 0, date = 0; const uniq = new Map();
    for (let r = sc.hdr ? 1 : 0; r < sh.rows.length; r++) {
      const v = String(sh.rows[r][c] ?? '').trim(); if (!v) continue; n++; // sonucu kaydedilmemiş formül hücresi boş gelir
      const raw = sh.raw && sh.raw[r] ? sh.raw[r][c] : undefined;
      if (raw instanceof Date || S.parseDate(v)) date++;
      else if (typeof raw === 'string' && S.isCodeLike(raw)) { /* Excel'de metin olarak yazılmış kod: etiketlenir, ölçeklenmez */ }
      else if (typeof raw === 'number' || S.parseNumber(v)) num++;
      const k = S.clean(v); if (!uniq.has(k)) uniq.set(k, v);
    }
    return { n, num: n ? num / n : 0, date: n ? date / n : 0, uniq };
  }
  function toggleCol(c) {
    const sc = scfg(), sh = sheet();
    sc.open.delete(c);
    if (sc.cols[c]) delete sc.cols[c];
    else {
      const from = sc.hdr ? 1 : 0, vals = sh.rows.slice(from).map(r => r[c]);
      sc.cols[c] = { action: S.suggestAction(sc.hdr ? sh.rows[0][c] : '', vals, sh.raw ? sh.raw.slice(from).map(r => r[c]) : null), label: '' };
      // Sütunu yeniden seçmek, defterde "Maskeleme" denmiş değerleri de yeniden gizler.
      const ks = new Set(vals.map(v => 'V|' + S.clean(v))); state.key.excluded = state.key.excluded.filter(x => !ks.has(x));
    }
    for (const set of [sc.cells, sc.holes]) for (const k of [...set]) { const [r, cc] = k.split(',').map(Number); if (cc === c && !(sc.hdr && r === 0)) set.delete(k); }
    refresh();
  }
  function headerOf(sh, sc, c) { return (sc.hdr && String(sh.rows[0][c] || '').trim()) || t('colOf', { c: S.colName(c) }); }
  function renderColPanel() {
    const box = $('colPanel'), sh = sheet(), fid = box.contains(document.activeElement) ? document.activeElement.id : ''; box.textContent = '';
    const sc = sh && scfg();
    box.hidden = !sh || !Object.keys(sc.cols).length; if (box.hidden) { if (fid) focusGrid(); return; }
    Object.keys(sc.cols).map(Number).sort((a, b) => a - b).forEach(c => {
      const rule = sc.cols[c], prof = colProfile(sh, sc, c), name = headerOf(sh, sc, c);
      const row = document.createElement('div'); row.className = 'colrow';
      const b = document.createElement('b'); b.textContent = name;
      const sel = document.createElement('select'); sel.className = 's'; sel.id = `act-${state.idx}-${c}`; sel.setAttribute('aria-label', t('colActAria', { h: name }));
      for (const a of ACTIONS) { const o = document.createElement('option'); o.value = a; o.textContent = t('act_' + a); sel.append(o); }
      sel.value = rule.action; sel.onchange = () => { rule.action = sel.value; delete rule.auto; if (sel.value === 'group' && !rule.groups) rule.groups = {}; refresh(); };
      const inp = document.createElement('input'); inp.className = 'i mono'; inp.id = `lab-${state.idx}-${c}`; inp.maxLength = 24;
      const so = state.tres && state.tres.sheets.find(s => s.index === state.idx);
      inp.value = rule.label || (so && so.labels && so.labels[c]) || (sc.hdr && !sc.cells.has(`0,${c}`) && S.slug(sh.rows[0][c] || '')) || (LANG === 'en' ? 'COL_' : 'SUTUN_') + S.colName(c);
      inp.setAttribute('aria-label', t('colLabelAria', { h: name }));
      inp.onchange = () => { rule.label = S.slug(inp.value); refresh(); };
      inp.disabled = ['scale', 'bucket', 'date'].includes(rule.action) && prof.num + prof.date >= 0.999;
      const meta = document.createElement('span'); meta.className = 'meta'; meta.textContent = t('uniq', { n: nf(prof.uniq.size) });
      const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'b'; rm.id = `rm-${state.idx}-${c}`; rm.textContent = t('remove'); rm.setAttribute('aria-label', name + ': ' + t('remove')); rm.onclick = () => toggleCol(c);
      row.append(b, sel, inp, meta, rm);
      const note = (k, w) => { const n = document.createElement('span'); n.className = 'note' + (w ? ' w' : ''); n.textContent = t(k); row.append(n); };
      const from = sc.hdr ? 1 : 0, vals = sh.rows.slice(from).map(r => r[c]), raws = sh.raw ? sh.raw.slice(from).map(r => r[c]) : null, sinif = prof.num >= 0.7 && S.classColumn(sc.hdr ? sh.rows[0][c] : '', vals, raws), hint = prof.num >= 0.7 ? S.suggestAction(sc.hdr ? sh.rows[0][c] : '', vals, raws) : null;
      if (rule.action === 'tag') { if (prof.num >= 0.7) note(sinif ? 'note_class' : hint === 'tag' ? 'note_code' : 'note_tag_num', hint !== 'tag'); }
      else note('note_' + rule.action);
      if (rule.action === 'scale' && hint === 'tag') note(sinif ? 'note_scale_class' : 'note_scale_code', true);
      if (hint === 'bucket' && (rule.action === 'scale' || rule.action === 'bucket')) note(rule.action === 'scale' ? 'note_scale_pct' : 'note_pct', rule.action === 'scale');
      if (rule.action === 'date') { // 03/04/2026: gün mü önce, ay mı? Değerlerden anlaşılmıyorsa sorulur.
        const o = S.dateOrder(vals);
        if (o === null) {
          const l = document.createElement('label'); l.className = 'note' + (LANG === 'en' ? ' w' : ''); const os = document.createElement('select'); os.className = 's'; os.id = `ord-${state.idx}-${c}`;
          for (const k of ['dmy', 'mdy']) { const x = document.createElement('option'); x.value = k; x.textContent = t('order_' + k); os.append(x); }
          os.value = rule.order || 'dmy'; os.onchange = () => { rule.order = os.value; refresh(); }; l.append(t('note_order') + ' ', os); row.append(l);
        } else if (o === 'mdy') note('note_mdy');
      }
      const ex = new Set(state.key.excluded), shown = new Map(vals.filter(v => ex.has('V|' + S.clean(v))).map(v => [S.clean(v), v]));
      if (shown.size) {
        const n = document.createElement('span'); n.className = 'note w'; n.textContent = t('note_open', { n: nf(shown.size), l: [...shown.values()].slice(0, 5).join(', ') }) + ' ';
        const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'b'; b2.id = `hide-${state.idx}-${c}`; b2.textContent = t('note_openFix'); b2.onclick = () => { state.key.excluded = state.key.excluded.filter(x => !shown.has(x.slice(2))); refresh(); }; n.append(b2); row.append(n);
      }
      if ((rule.action === 'scale' || rule.action === 'bucket') && prof.num < 0.999 && prof.n) note('note_notnum', true);
      if (rule.action === 'date' && prof.date < 0.999 && prof.n) note('note_notnum', true);
      if (rule.action === 'group') row.append(groupEditor(rule, prof, c));
      box.append(row);
    });
    if (fid) { const x = $(fid); if (x) x.focus({ preventScroll: true }); else focusGrid(); }
  }
  const focusGrid = () => { const x = document.querySelector('#gridWrap [data-g][tabindex="0"]'); if (x) x.focus({ preventScroll: true }); };
  function groupEditor(rule, prof, c) {
    const d = document.createElement('details'); d.className = 'groups'; d.open = !Object.keys(rule.groups || {}).length;
    const sm = document.createElement('summary'); sm.textContent = t('groupsSum', { n: nf(prof.uniq.size) }); d.append(sm);
    const g = document.createElement('div'); g.className = 'grp';
    const list = [...prof.uniq.entries()].slice(0, 300);
    for (const [k, v] of list) {
      const l = document.createElement('label'), sp = document.createElement('span'), i = document.createElement('input');
      sp.textContent = v; i.className = 'i'; i.placeholder = t('groupPh'); i.value = rule.groups[k] || ''; i.id = `grp-${state.idx}-${c}-${S.slug(k) || list.indexOf(k)}`;
      i.onchange = () => { const x = i.value.trim(); if (x) rule.groups[k] = x; else delete rule.groups[k]; refresh(); };
      l.append(sp, i); g.append(l);
    }
    d.append(g);
    if (prof.uniq.size > list.length) { const m = document.createElement('p'); m.className = 'gridnote'; m.textContent = t('groupsMore', { n: list.length }); d.append(m); }
    return d;
  }
  function setCell(sc, r, c, on) {
    const k = `${r},${c}`, sh = sheet();
    if (!String(sh.rows[r][c]).trim()) return;
    if (on) {
      sc.holes.delete(k);
      if (!(sc.cols[c] && !(sc.hdr && r === 0))) sc.cells.add(k);
      const ek = 'V|' + S.clean(sh.rows[r][c]); state.key.excluded = state.key.excluded.filter(x => x !== ek);
    } else { sc.cells.delete(k); sc.holes.add(k); }
  }
  const cellOut = (r, c) => { const so = state.tres && state.tres.sheets.find(s => s.index === state.idx); return so && so.rows[r] ? so.rows[r][c] : null; };
  function applyRange(a, b, on) {
    const sc = scfg();
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) setCell(sc, r, c, on);
    refresh();
  }
  function wireGrid() {
    const wrap = $('gridWrap'); let drag = null;
    const pos = el => { const td = el.closest && el.closest('td[data-r]'); return td ? { r: +td.dataset.r, c: +td.dataset.c } : null; };
    const paint = () => {
      wrap.querySelectorAll('td.range').forEach(x => x.classList.remove('range')); if (!drag) return;
      for (let r = Math.min(drag.a.r, drag.b.r); r <= Math.max(drag.a.r, drag.b.r); r++) for (let c = Math.min(drag.a.c, drag.b.c); c <= Math.max(drag.a.c, drag.b.c); c++) { const x = wrap.querySelector(`td[data-r="${r}"][data-c="${c}"]`); if (x) x.classList.add('range'); }
    };
    wrap.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button) return; const p = pos(e.target); if (p) drag = { a: p, b: p }; });
    wrap.addEventListener('pointerover', e => { if (!drag) return; const p = pos(e.target); if (p && (p.r !== drag.b.r || p.c !== drag.b.c)) { drag.b = p; paint(); } });
    document.addEventListener('pointerup', () => { if (!drag) return; const d = drag; drag = null; paint(); applyRange(d.a, d.b, !isWhole(cellOut(d.a.r, d.a.c))); });
    wrap.addEventListener('click', e => {
      const col = e.target.closest('button[data-col]'), row = e.target.closest('button[data-row]');
      if (col) return toggleCol(+col.dataset.col);
      if (row) { const r = +row.dataset.row, sc = scfg(); const on = !row.classList.contains('on'); sheet().rows[r].forEach((_, c) => setCell(sc, r, c, on)); return refresh(); }
      if (e.pointerType && e.pointerType !== 'mouse') { const p = pos(e.target); if (p) applyRange(p, p, !isWhole(cellOut(p.r, p.c))); }
    });
    wrap.addEventListener('focusin', e => {
      const x = e.target.closest('[data-g]'); if (!x) return;
      wrap.querySelectorAll('[data-g][tabindex="0"]').forEach(o => { o.tabIndex = -1; }); x.tabIndex = 0; state.gridPos = x.dataset.g.split(',').map(Number);
    });
    wrap.addEventListener('keydown', e => {
      const g = e.target.closest('[data-g]'), p = pos(e.target); if (!g) return;
      if (p && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); applyRange(p, p, !isWhole(cellOut(p.r, p.c))); return; }
      const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; if (!d) return;
      const [r, c] = g.dataset.g.split(',').map(Number), x = wrap.querySelector(`[data-g="${r + d[0]},${c + d[1]}"]`); if (x) { e.preventDefault(); x.focus(); }
    });
  }

  function renderText() {
    const box = $('preview'); box.textContent = '';
    if (state.xres) renderParts(box, state.xres.parts);
  }
  function hiddenCount() {
    const r = cur(); if (!r) return 0;
    if (state.view !== 'text') return r.stats.hidden + r.stats.spread + r.stats.auto + r.stats.scaled + r.stats.bucketed + r.stats.dated + r.stats.grouped;
    return r.parts.filter(p => typeof p !== 'string').length;
  }
  function renderStats() {
    const st = $('stats');
    if (state.view === 'table') st.textContent = state.book && state.tres ? t('statsTable', { n: nf(hiddenCount()) }) : '';
    else if (state.view === 'struct') st.textContent = state.sres ? t('statsTable', { n: nf(hiddenCount()) }) : '';
    else st.textContent = $('source').value ? t('statsText', { n: nf(hiddenCount()) }) + (state.xres.suggestions.length ? t('statsSug', { n: state.xres.suggestions.length }) : '') : '';
  }
  function renderSuggest() {
    const box = $('suggestBox'); box.textContent = '';
    const list = state.view === 'text' && state.xres ? state.xres.suggestions : [];
    box.hidden = !list.length; if (box.hidden) return;
    const h = document.createElement('strong'); h.textContent = t('sugHead'); box.append(h);
    for (const s of list) {
      const row = document.createElement('div'); row.className = 'row';
      const c = document.createElement('code'); c.textContent = s.value;
      const w = document.createElement('span'); w.textContent = t('sug_' + s.why);
      const a = document.createElement('button'); a.type = 'button'; a.className = 'b'; a.textContent = t('mask');
      a.onclick = () => { state.manual.push({ term: s.value, label: s.label }); refresh(); };
      const b = document.createElement('button'); b.type = 'button'; b.className = 'b'; b.textContent = t('fine');
      b.onclick = () => { state.ignored.push(S.clean(s.value)); refresh(); };
      row.append(c, w, a, b); box.append(row);
    }
  }

  /* ---------------- Göndermeden kontrol ---------------- */
  function fact(k, v, d) {
    const f = document.createElement('div'); f.className = 'fact';
    const a = document.createElement('span'); a.className = 'k'; a.textContent = k;
    const b = document.createElement('span'); b.className = 'v'; b.textContent = v;
    const c = document.createElement('span'); c.className = 'd'; c.textContent = d;
    f.append(a, b, c); return f;
  }
  function notice(kind, title, list, actions) {
    const n = document.createElement('div'); n.className = 'notice' + (kind ? ' ' + kind : '');
    const s = document.createElement('strong'); s.textContent = title; n.append(s);
    if (list && list.length) { const d = document.createElement('div'); d.textContent = list.join(' · '); n.append(d); }
    if (actions && actions.length) { const row = document.createElement('div'); row.className = 'row'; for (const [label, fn] of actions) { const b = document.createElement('button'); b.type = 'button'; b.className = 'b'; b.textContent = label; b.onclick = fn; row.append(b); } n.append(row); }
    return n;
  }
  /** Hiç seçilmediği için açık giden kişisel veri sütunları ve alanları (core.js › openPersonal). Dönüş: yeşil yazıyı engeller mi */
  function renderPersonal(body, r) {
    if (state.view === 'table') {
      const list = S.openPersonal(state.book, { sheets: state.sheetCfg }, r), many = state.book.sheets.length > 1;
      for (const x of list) body.append(notice('', t(x.sure ? 'ck_pers' : 'ck_persMaybe', { h: (many ? x.sheet + ' › ' : '') + x.header, n: nf(x.open), k: catLabel(x.cat) }), null, [
        [t('ck_persHide'), () => { state.sheetCfg[x.si].cols[x.c] = { action: 'tag', label: (LANG === 'en' && S.EN_TOKEN[x.cat]) || x.cat }; refresh(); }],
        [t('ck_persOpen'), () => { state.sheetCfg[x.si].open.add(x.c); refresh(); }]]));
      return list.length > 0;
    }
    const list = S.openPersonalFields(r.masked, state.struct.kind, state.srules).filter(x => !(state.sopen || new Set()).has(x.path));
    for (const x of list) body.append(notice('', t('ck_persF', { h: x.path, k: catLabel(x.cat) }), null, [
      [t('ck_persHide'), () => { state.srules[x.path] = { action: 'tag', label: '' }; refresh(); }],
      [t('ck_persOpen'), () => { (state.sopen = state.sopen || new Set()).add(x.path); renderAll(); }]]));
    return list.length > 0;
  }
  /** Belirsiz eşleşmeler: değer, yeri ve nedeniyle listelenir; kullanıcı gizler ya da bakıp açık bırakır. Dönüş: yeşil yazıyı engeller mi */
  /** Aynı adı taşıyan başka biri olabilecek anmalar: ayrı numara alanlar ve listedeki kişinin numarasını alanlar, türü başına tek satır. Dönüş: satır çıktı mı. */
  function renderMaybe(body, r) {
    const l = r.maybe || [];
    for (const [k, q] of [['ck_maybe', l.filter(x => !x.ayni)], ['ck_maybeSame', l.filter(x => x.ayni)]]) { const ad = [...new Set(q.map(x => x.text))]; if (ad.length) body.append(notice('info', t(k, { l: ad.slice(0, 5).join(', ') + (ad.length > 5 ? ' +' + nf(ad.length - 5) : '') }))); }
    return l.length > 0;
  }
  function renderNear(body, near) {
    if (state.hideNear && state.view !== 'text') body.append(notice('info', t('ck_nearOn'), null, [[t('undo'), () => { state.hideNear = false; refresh(); }]]));
    if (!near) return false;
    // Gizlenen adın açıkta kalan parçası: tek satır. Ayrıntı kapalı gelir; açılınca sözcük başına gruplu, kesilmeden.
    const pcs = near.list.filter(x => x.kind === 'piece'), sums = near.list.filter(x => x.kind === 'pieceSum');
    if (pcs.length || sums.length) {
      const P = near.piece || { rows: pcs.length, rest: 0 }, n = notice(pcs.length ? '' : 'info', pcs.length ? t('ck_piece', { r: nf(P.rows), n: nf(pcs.length) }) : t('ck_pieceRest', { n: nf(sums.length) }));
      n.dataset.rid = 'piece';
      const d = document.createElement('details'), sm = document.createElement('summary'); sm.textContent = t('ck_pieceDet', { n: nf(pcs.length), w: nf(sums.length) }); d.append(sm);
      const by = new Map(); for (const x of pcs) { const k = x.value.toLocaleLowerCase(LANG); if (!by.has(k)) by.set(k, { v: x.value, at: [] }); by.get(k).at.push(whereText(x.where)); }
      const ul = document.createElement('ul');
      for (const g of by.values()) { const li = document.createElement('li'); li.textContent = `${g.v} (${nf(g.at.length)}): ${[...new Set(g.at)].join(', ')}`; ul.append(li); }
      if (sums.length) { const li = document.createElement('li'); li.textContent = t('ck_pieceOther'); ul.append(li); }
      for (const x of sums) { const li = document.createElement('li'); li.textContent = t('ck_pieceSum', { w: x.value, k: nf(x.owners), n: nf(x.n) }); ul.append(li); }
      d.append(ul); n.append(d); body.append(n);
    } else if (near.left) body.append(notice('info', t('ck_nearLeft', { n: nf(near.left) })));
    // Açıkta ad parçası varken (başka satırda olsa da) "açık kalan yok" denmez: özet satırı durur, yeşil yazı çıkmaz.
    if (!near.total) return !!(pcs.length || sums.length || near.left);
    const calc = near.calc || [], sig = JSON.stringify([near.total, near.list.filter(x => x.kind !== 'pieceSum'), (near.cols || []).map(c => [c.si, c.c]), calc.map(c => [c.si, c.c]), (near.half || []).map(c => [c.si, c.c, c.hidden, c.open])]);
    if (state.nearOk === sig) { body.append(notice('info', t('ck_nearLeft', { n: nf(near.total) }))); return true; }
    const hide = () => (state.propagate ? [[t('ck_fixNear'), () => { state.hideNear = true; refresh(); }], ok] : [ok]);
    const ok = [t('ck_nearOk'), () => { state.nearOk = sig; renderAll(); }], cols = near.cols || [], half = near.half || [], cells = near.total - cols.length - calc.length - half.length - pcs.length;
    // Sütunun bir kısmı gizli, bir kısmı açık (ilçe adı mahalle olarak da gizlenmiş): ya tamamı gizlenir ya tamamı açık kalır.
    for (const h of half) {
      const sh = state.book.sheets[h.si], sc = state.sheetCfg[h.si];
      body.append(notice('', t('ck_half', { h: (state.book.sheets.length > 1 ? h.sheet + ' › ' : '') + h.header, n: nf(h.hidden), a: nf(h.open) }), null, [
        [t('ck_halfHide'), () => { const from = sc.hdr ? 1 : 0; sc.cols[h.c] = { action: S.suggestAction(sc.hdr ? sh.rows[0][h.c] : '', sh.rows.slice(from).map(r => r[h.c]), sh.raw ? sh.raw.slice(from).map(r => r[h.c]) : null), label: '' }; refresh(); }],
        [t('ck_halfOpen'), () => { sc.open.add(h.c); refresh(); }], [t('ck_halfOk'), ok[1]]]));
    }
    if (cells > 0) {
      const der = near.list.filter(x => x.kind === 'formula');
      if (der.length) body.append(notice('', t('ck_derived', { n: nf(der.length) }), der.slice(0, 25).map(x => `${x.value} (${whereText(x.where)})`), der.length === cells ? hide() : []));
      const by = new Map();
      for (const x of near.list) if (x.kind !== 'formula' && x.kind !== 'piece' && x.kind !== 'pieceSum') { const id = x.value + '\u0001' + x.kind; if (!by.has(id)) by.set(id, { x, at: [] }); by.get(id).at.push(whereText(x.where)); }
      const items = [...by.values()].slice(0, 25).map(({ x, at }) => `${x.value} (${t('near_' + x.kind)}: ${at.slice(0, 4).join(', ')}${at.length > 4 ? ' ' + t('ck_nearMore', { n: nf(at.length - 4) }) : ''})`);
      const rest = cells - der.length - [...by.values()].slice(0, 25).reduce((a, b) => a + b.at.length, 0); if (rest > 0) items.push(t('ck_nearMore', { n: nf(rest) }));
      if (cells > der.length) body.append(notice('', t('ck_near', { n: nf(cells - der.length) }), items, state.view === 'text' ? [ok] : hide()));
    }
    if (cols.length) body.append(notice('', t('ck_nearCol', { h: cols.map(c => c.sheet + ' › ' + c.header).join(', ') }), null, [[t('ck_fixCols'), () => {
      for (const c of cols) { const src = state.sheetCfg[c.from.si].cols[c.from.c]; if (src) state.sheetCfg[c.si].cols[c.c] = { action: src.action, label: src.label, groups: src.groups ? { ...src.groups } : undefined }; }
      refresh();
    }], ok]));
    // Tutar = Adet × Birim Fiyat ve ikisi de açık: gizli değer bir çarpmayla, katsayı bir bölmeyle bulunur.
    for (const c of calc) {
      const sh = state.book.sheets[c.si], sc = state.sheetCfg[c.si], k = (sh.rows[0] || []).findIndex((h, i) => String(h).trim() === c.by[1] && !sc.cols[i]);
      body.append(notice('', t('ck_calc', { h: c.header, l: c.by.join(' ' + c.op + ' ') }), null, [...(k >= 0 ? [[t('ck_fixCalc', { h: c.by[1] }), () => { sc.cols[k] = { action: S.suggestAction(sh.rows[0][k], sh.rows.slice(1).map(r => r[k]), sh.raw ? sh.raw.slice(1).map(r => r[k]) : null), label: '' }; refresh(); }]] : []), ok]));
    }
    return true;
  }
  const whereText = w => w.line ? t('ck_line', { n: nf(w.line) }) : w.label ? t('ck_leakLabel', { t: w.label }) : w.place ? w.place : w.path ? w.path : w.format ? t('ck_format') : w.cell ? t('ck_leakAt', { s: w.sheet, c: w.cell }) : t('ck_leakSheet', { s: w.sheet });
  const leakItems = L => L.list.map(l => `${l.value} (${whereText(l.where)})`);
  const extrasText = x => ['charts', 'shapes', 'pivots', 'images'].filter(k => x && x[k]).map(k => t('rep_' + k, { n: nf(x[k]) })).join(', ');
  /** Kontrol paneli çizilemezse çıktı denetlenmemiş demektir: kopyalama ve indirme kapanır, hata panelde yazar (27 Aralık 2026: panel boş kalmış, indirme açıktı). */
  /** Kullanıcı ad vermedi, sütun ya da alan seçmedi: yalnız otomatik bulunanlar gizli; ekran yeşil yazmaz, tek satırla söyler. */
  const autoOnly = () => S.onlyAuto(state.key, state.manual) && !(state.view === 'struct' ? Object.keys(state.srules).length : state.view === 'text' ? 0 : state.sheetCfg.some(sc => sc.include && (Object.keys(sc.cols).length || sc.cells.size)));
  function renderCheck() {
    try { drawCheck(); } catch (e) {
      console.error(e); $('facts').textContent = ''; $('checkBody').textContent = '';
      $('copyOut').disabled = $('saveXlsx').disabled = $('saveDoc').disabled = true;
      $('checkBody').append(notice('', t('ck_failed')));
    }
  }
  function drawCheck() {
    const facts = $('facts'), body = $('checkBody'); facts.textContent = ''; body.textContent = '';
    const r = cur(), copyBtn = $('copyOut'), xl = $('saveXlsx'), sd = $('saveDoc');
    xl.hidden = state.view !== 'table' || !canSave();
    $('keepFmtWrap').hidden = xl.hidden || !(state.orig && /^xlsx|xlsm$/.test(state.orig.ext));
    const docKind = state.view === 'text' && state.doc ? state.doc.kind : state.view === 'struct' && state.struct ? state.struct.kind : null;
    sd.hidden = !docKind || !canSave();
    if (docKind) sd.textContent = t({ docx: 'saveDocx', pptx: 'savePptx', json: 'saveJson', jsonl: 'saveJsonl', xml: 'saveXml' }[docKind]);
    copyBtn.textContent = state.view === 'table' ? t('copyTable') : t('copyText');
    const none = !r || (state.view === 'table' ? !state.book : state.view === 'struct' ? !state.struct : !$('source').value);
    copyBtn.disabled = none; xl.disabled = none; sd.disabled = none;
    if (none) { const failed = state.failed && (state.view === 'table' ? state.book : state.view === 'struct' && state.struct); body.append(failed ? notice('', t('ck_failed')) : notice('info', t('ck_nothing'))); return; }
    const hidden = hiddenCount();
    if (state.view === 'table') {
      const s = r.stats, sheets = r.sheets.filter(x => x.include).length;
      facts.append(fact(t('f_send'), t('f_sendV', { s: nf(sheets), r: nf(s.rows) }), t('f_sendD', { c: nf(s.cells) })));
      facts.append(fact(t('f_hidden'), nf(hidden), t('f_hiddenD', { a: nf(s.hidden), b: nf(s.spread), c: s.auto ? t('f_auto', { n: nf(s.auto) }) : '' })));
      const nums = s.scaled + s.bucketed;
      facts.append(fact(t('f_numdate'), t('f_numdateV', { n: nf(nums), d: nf(s.dated) }), nums + s.dated + s.grouped ? t('f_numdateD', { s: nf(s.scaled), b: nf(s.bucketed), g: nf(s.grouped) }) : t('f_numdateD0')));
      facts.append(fact(t('f_drop'), nf(s.dropped.length), s.dropped.length ? s.dropped.join(', ') : t('f_dropD0')));
      const kayik = state.book.sheets.filter((sh, i) => sh.tutmayan && state.sheetCfg[i].include); // yalnız CSV ve yapıştırılan tablo
      for (const { tutmayan: u } of kayik) body.append(notice('', t('ck_kayik', { n: nf(u.n), r: nf(u.ilk), b: nf(u.beklenen) })));
      const pers = renderPersonal(body, r);
      if (!hidden && !s.dropped.length) { body.prepend(notice('', t('ck_nothing'))); return; }
      const L = r.leaks;
      if (L.total) {
        const items = leakItems(L);
        const acts = [];
        if (L.list.some(l => l.where.cell) && !state.propagate) acts.push([t('ck_fixProp'), () => { state.propagate = true; $('propChk').checked = true; refresh(); }]);
        if (L.list.some(l => !l.where.cell && !l.where.label)) acts.push([t('ck_fixSheets'), () => { state.hideSheetNames = true; $('sheetNameChk').checked = true; refresh(); }]);
        body.append(notice('', t('ck_leaks', { n: nf(L.total) }), items, acts));
        if (L.list.some(l => l.where.label)) body.append(notice('', t('ck_labelFix')));
      }
      const open = renderNear(body, r.near);
      state.book.sheets.forEach((sh, i) => { const sc = state.sheetCfg[i]; for (const c of sc.open) if (sc.include && !sc.cols[c]) body.append(notice('info', t('ck_halfLeft', { h: headerOf(sh, sc, c) }), null, [[t('undo'), () => { sc.open.delete(c); refresh(); }]])); });
      if (s.sheetsNoMask.length && state.book.sheets.length > 1) body.append(notice('', t('ck_noMask', { s: s.sheetsNoMask.join(', ') })));
      const numTag = [];
      state.book.sheets.forEach((sh, i) => { const sc = state.sheetCfg[i]; for (const c in sc.cols) if (sc.cols[c].action === 'tag' && colProfile(sh, sc, +c).num >= 0.7) numTag.push(headerOf(sh, sc, +c)); });
      if (numTag.length) body.append(notice('info', t('ck_numtag', { h: numTag.join(', ') })));
      if (s.headersOpen.length) body.append(notice('info', t('ck_heads', { h: [...new Set(s.headersOpen)].slice(0, 12).join(', ') })));
      const hid = state.book.sheets.filter((sh, i) => sh.hidden && !state.sheetCfg[i].include).map(sh => sh.name);
      if (hid.length) body.append(notice('info', t('ck_hiddenSheets', { s: hid.join(', ') })));
      state.book.sheets.forEach((sh, i) => {
        const sc = state.sheetCfg[i]; if (!sc.include) return;
        const hc = (sh.hiddenCols || []).filter(c => !(sc.cols[c] && sc.cols[c].action === 'drop')), hr = (sh.hiddenRows || []).filter(r => !(sc.hdr && r === 0)), pre = state.book.sheets.length > 1 ? sh.name + ' › ' : '';
        const openRows = hr.filter(r => sh.rows[r].some((v, c) => String(v).trim() && !sc.cells.has(`${r},${c}`) && !sc.cols[c]));
        if (hc.length) body.append(notice('', t('ck_hiddenCols', { n: nf(hc.length), h: pre + hc.map(c => headerOf(sh, sc, c)).join(', ') }), null, [[t('ck_dropCols'), () => { for (const c of hc) sc.cols[c] = { action: 'drop', label: '' }; refresh(); }]]));
        if (openRows.length) body.append(notice('', t('ck_hiddenRows', { n: nf(openRows.length), h: pre + openRows.slice(0, 12).map(r => r + 1).join(', ') }), null, [[t('ck_maskRows'), () => { const was = state.idx; state.idx = i; for (const r of openRows) sh.rows[r].forEach((_, c) => setCell(sc, r, c, true)); state.idx = was; refresh(); }]]));
      });
      const belki = renderMaybe(body, r);
      if (state.orig && state.orig.extras && state.orig.extras.noResult) body.append(notice('', t('ck_noResult', { n: nf(state.orig.extras.noResult) })));
      const ex = extrasText(state.orig && state.orig.extras); if (ex) body.append(notice('info', t('ck_extras', { l: ex })));
      if (autoOnly()) body.prepend(notice('info', t('ck_autoOnly'))); else if (!L.total && !open && !pers && !belki && !kayik.length) body.prepend(notice('ok', t('ck_ok')));
    } else if (state.view === 'struct') {
      const s = r.stats, nums = s.scaled + s.bucketed;
      facts.append(fact(t('f_hidden'), nf(hidden), t('f_hiddenD', { a: nf(s.hidden), b: nf(s.spread), c: s.auto ? t('f_auto', { n: nf(s.auto) }) : '' })));
      facts.append(fact(t('f_numdate'), t('f_numdateV', { n: nf(nums), d: nf(s.dated) }), nums + s.dated ? t('f_numdateD', { s: nf(s.scaled), b: nf(s.bucketed), g: nf(s.grouped) }) : t('f_numdateD0')));
      facts.append(fact(t('f_fieldsDrop'), nf(s.dropped.length), s.dropped.length ? s.dropped.join(', ') : t('f_dropD0')));
      const pers = renderPersonal(body, r);
      if (!hidden && !s.dropped.length) { body.prepend(notice('', t('ck_nothing'))); return; }
      if (r.leaks.total) body.append(notice('', t('ck_leaks', { n: nf(r.leaks.total) }), leakItems(r.leaks), state.propagate ? [] : [[t('ck_fixProp'), () => { state.propagate = true; $('propChk').checked = true; refresh(); }]]));
      const open = renderNear(body, r.near), belki = renderMaybe(body, r);
      if (autoOnly()) body.prepend(notice('info', t('ck_autoOnly'))); else if (!open && !r.leaks.total && !pers && !belki) body.prepend(notice('ok', t('ck_ok')));
    } else {
      const uniq = new Set(r.parts.filter(p => typeof p !== 'string').map(p => p.t)).size;
      facts.append(fact(t('f_textHidden'), nf(hidden), t('f_textHiddenD', { n: nf(uniq) })));
      facts.append(fact(t('f_textSug'), nf(r.suggestions.length), t('f_textSugD')));
      if (!hidden) body.append(notice('', t('ck_nothing')));
      else {
        const tn = S.textNear(r.near, $('source').value, state.ignored), c = state.doc ? state.doc.check : { leaks: { total: 0 }, near: tn }; // belgede son söz indirilecek dosyanın denetiminde
        const inPiece = new Set(tn.list.filter(x => x.kind === 'piece').map(x => S.clean(x.value))); // parçanın kendi satırı var, ikinci satır açılmaz
        if (r.suggestions.some(x => !inPiece.has(S.clean(x.value)))) body.append(notice('', t('ck_textSug')));
        if (!c) { body.append(notice('info', t('ck_docChecking'))); return; }
        if (c.fail) { body.append(notice('', t('ck_docFail'))); return; }
        if (c.leaks.total) body.append(notice('', t('ck_leaks', { n: nf(c.leaks.total) }), leakItems(c.leaks)));
        const open = renderNear(body, c.near);
        const belki = renderMaybe(body, r);
        if (autoOnly()) body.prepend(notice('info', t('ck_autoOnly'))); else if (!c.leaks.total && !open && !belki && !r.suggestions.length) body.append(notice('ok', t('ck_ok')));
      }
    }
  }

  /* ---------------- Gönderim özeti ve ilk deneme ---------------- */
  // Serbest metin sütunu: seçilmemiş, sayı/tarih değil, değerleri uzun. İçinde gizlenmemiş ad ya da kod geçebilir.
  function isFree(sh, sc, c) {
    if (sc.cols[c]) return false;
    const p = colProfile(sh, sc, c); if (!p.n || p.num + p.date > 0.5) return false;
    let len = 0, k = 0; for (let r = sc.hdr ? 1 : 0; r < sh.rows.length && k < 400; r++) { const v = String(sh.rows[r][c] || '').trim(); if (v) { len += v.length; k++; } }
    return k > 0 && len / k >= 18;
  }
  /** Sütunun maskeli çıktısında açık kalan metinde kişisel veri var mı? Etiketlenen parçalar atlanır; ayrı, geçici anahtarla
   *  taranır, asıl anahtara dokunmaz. Dönüş: 'E-posta 1, Telefon 2' ya da ''. */
  function piiIn(so, c) {
    if (!so) return '';
    const vals = [];
    for (const row of so.rows) {
      const v = row[c]; if (v == null || vals.length >= 400) continue;
      const txt = typeof v === 'string' ? v : v.p ? v.p.filter(x => typeof x === 'string').join(' ') : String(v.v ?? '');
      if (txt.trim()) vals.push(txt);
    }
    if (!vals.length) return '';
    let res; try { res = S.maskText(vals.join('\n'), S.newKey(), { auto: true, cats: state.cats, manual: [], lang: LANG }); } catch { return ''; }
    const n = {}; for (const k in res.counts || {}) { const cat = k.split('|')[0]; n[cat] = (n[cat] || 0) + 1; }
    return Object.entries(n).map(([cat, k]) => catLabel(cat) + ' ' + nf(k)).join(', ');
  }
  function firstTag(so, c) { if (!so) return ''; for (const row of so.rows) { const v = row[c]; if (v && v.p) { const q = v.p.find(x => typeof x !== 'string' && x.t); if (q) return `[${q.t}]`; } } return ''; }
  function sendGroups() {
    const r = cur(), chg = [], same = [], chk = [];
    let free = 0;
    if (!r || !state.book) return null;
    state.book.sheets.forEach((sh, i) => {
      const sc = state.sheetCfg[i]; if (!sc.include) return;
      const so = r.sheets.find(x => x.index === i), pre = state.book.sheets.length > 1 ? sh.name + ' › ' : '';
      for (let c = 0; c < sh.w; c++) {
        const h = pre + headerOf(sh, sc, c), rule = sc.cols[c];
        const cells = so ? so.rows.reduce((a, row, r) => a + (!(sc.hdr && r === 0) && row[c] && row[c].p ? 1 : 0), 0) : 0;
        if (rule) chg.push(h + ': ' + t('sum_' + rule.action, { e: firstTag(so, c) || '[…]' }));
        else if (cells && !isFree(sh, sc, c)) chg.push(h + ': ' + t('sum_part', { n: nf(cells) + (so.total > so.rows.length ? '+' : '') })); // seçilmedi ama içinde gizlenen hücre var
        else if (isFree(sh, sc, c)) {
          // Kişisel veri tespiti kapalıyken serbest metinde e-posta, telefon gibi değerler açık gider: türünü ve sayısını söyle.
          free++;
          const pii = state.auto ? '' : piiIn(so, c);
          chk.push(pii ? t('sum_freePii', { h, f: pii }) : t('sum_free', { h }));
        } else same.push(h);
      }
      if (sc.cells.size) chg.push(pre + t('sum_cells', { n: nf(sc.cells.size) }));
    });
    const s = r.stats;
    if (s.spread) chg.push(t('sum_spread', { n: nf(s.spread) }));
    if (r.leaks && r.leaks.total) chk.unshift(t('sum_leaks', { n: nf(r.leaks.total) }));
    if (r.near && r.near.total) chk.unshift(t('sum_near', { n: nf(r.near.total) }));
    if (s.headersOpen && s.headersOpen.length) chk.push(t('sum_heads', { h: [...new Set(s.headersOpen)].slice(0, 8).join(', ') }));
    return { chg, same, chk, free };
  }
  /** Word/PowerPoint: görseller maskelenmez; kullanıcı kendi dosyasında hangi slayta, paragrafa bakacağını görür. */
  function imagePlaces(im) {
    const out = im.places.map(p => p.where === 'slide' ? t('img_slide', { n: p.n, c: nf(p.count) })
      : p.where === 'para' ? t('img_para', { n: nf(p.n), c: nf(p.count) }) + (p.near ? ' · “' + p.near + '”' : '')
      : t('img_' + p.where, { c: nf(p.count) }));
    if (im.more) out.push(t('img_more', { n: nf(im.more) }));
    return out;
  }
  function renderDocImages(box) {
    const im = state.doc.images;
    const h = document.createElement('h3'); h.textContent = t('imgH', { n: nf(im.total) }); box.append(h);
    const p = document.createElement('p'); p.textContent = t('imgLead'); box.append(p);
    const d = document.createElement('div'); d.className = 'grp chk';
    d.tabIndex = 0; d.setAttribute('role', 'region'); d.setAttribute('aria-label', t('imgChk'));
    const b = document.createElement('b'); b.textContent = t('imgChk') + ' · ' + nf(im.places.length + (im.more ? 1 : 0)); d.append(b);
    const ul = document.createElement('ul'), texts = imagePlaces(im);
    texts.forEach((x, i) => {
      const li = document.createElement('li'), near = im.places[i] && im.places[i].near;
      if (near) {
        // Tıklayınca metinde o yere gider: görselin yanındaki ya da slaydın ilk metni seçilir.
        const b = document.createElement('button'); b.type = 'button'; b.className = 'linkish'; b.textContent = x;
        b.title = t('imgGo'); b.onclick = () => goToText(near.replace(/^…|…$/g, ''));
        li.append(b);
      } else li.textContent = x;
      ul.append(li);
    });
    d.append(ul); box.append(d);
  }
  /** Metin kutusunda bir ifadeyi boşluk farklarına bakmadan bulup seçer ve görünür kılar. */
  function goToText(needle) {
    const ta = $('source'), hay = ta.value, norm = [], pos = [];
    for (let i = 0; i < hay.length; i++) {
      const sp = /\s/.test(hay[i]);
      if (sp && norm[norm.length - 1] === ' ') continue;
      norm.push(sp ? ' ' : hay[i]); pos.push(i);
    }
    const want = needle.replace(/\s+/g, ' ').trim(), at = norm.join('').indexOf(want);
    if (at < 0 || !want) return;
    const start = pos[at], end = pos[at + want.length - 1] + 1;
    ta.focus(); ta.setSelectionRange(start, end);
    // Seçimi görünür alana kaydır: satır sayısına göre yaklaşık konum.
    const line = hay.slice(0, start).split('\n').length - 1, lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    ta.scrollTop = Math.max(0, line * lh - ta.clientHeight / 3);
  }
  function renderSendSum() {
    const box = $('sendSum'); box.textContent = '';
    if (state.doc && state.view === 'text' && state.doc.images?.total) { box.hidden = false; renderDocImages(box); return; }
    const g = state.view === 'table' && state.book && sendGroups();
    box.hidden = !g || (!g.chg.length && !g.chk.length);
    if (box.hidden) return;
    const h = document.createElement('h3'); h.textContent = t('sumH'); box.append(h);
    for (const [cls, title, list, empty] of [['chg', t('sumChg'), g.chg, '—'], ['same', t('sumSame'), g.same, t(g.free ? 'sum_sameFree' : 'sum_sameNone')], ['chk', t('sumChk'), g.chk, t('sum_chkNone')]]) {
      const d = document.createElement('div'); d.className = 'grp ' + cls;
      // Liste uzunsa kutu kaydırılır; klavyeyle de kaydırılabilsin diye odaklanabilir bölge.
      d.tabIndex = 0; d.setAttribute('role', 'region'); d.setAttribute('aria-label', title);
      const b = document.createElement('b'); b.textContent = title + (list.length ? ' · ' + nf(list.length) : ''); d.append(b);
      const ul = document.createElement('ul');
      for (const x of (list.length ? list : [empty])) { const li = document.createElement('li'); li.textContent = x; ul.append(li); }
      d.append(ul); box.append(d);
    }
  }
  let guideOpen = false;
  function renderGuide() {
    const box = $('guide'), show = state.sample && state.view === 'table' && !!state.tres && store.get('sirdas_rehber') !== 'kapali';
    box.hidden = !show; if (!show) return;
    const sh = state.book.sheets[0], sc = state.sheetCfg[0];
    $('guide1d').textContent = t('guide1d', { c: Object.keys(sc.cols).map(c => headerOf(sh, sc, +c) + ' (' + t('act_' + sc.cols[c].action).toLocaleLowerCase(LANG === 'en' ? 'en' : 'tr') + ')').join(', ') });
    const btn = $('guideCmp'); btn.textContent = guideOpen ? t('guide2h') : t('guide2b'); btn.setAttribute('aria-expanded', guideOpen);
    const cb = $('cmpBox'); cb.hidden = !guideOpen; cb.textContent = ''; if (!guideOpen) return;
    const so = state.tres.sheets.find(x => x.index === 0), drop = new Set(so ? so.dropped : []), N = Math.min(4, sh.rows.length - 1);
    const tb = document.createElement('table'); tb.className = 'cmp';
    const hr = document.createElement('tr'); for (let c = 0; c < sh.w; c++) { const th = document.createElement('th'); th.textContent = headerOf(sh, sc, c); hr.append(th); }
    const th0 = document.createElement('thead'); th0.append(hr); tb.append(th0);
    const body = document.createElement('tbody');
    for (let r = 1; r <= N; r++) {
      const tr = document.createElement('tr');
      for (let c = 0; c < sh.w; c++) {
        const td = document.createElement('td'), v = so.rows[r][c], free = isFree(sh, sc, c);
        const o = document.createElement('span'); o.className = 'o'; o.dataset.l = t('cmpBefore'); o.textContent = sh.rows[r][c];
        const n = document.createElement('span'); n.className = 'n'; n.dataset.l = t('cmpAfter');
        if (drop.has(c)) { n.textContent = '— ' + t('cmpDropped'); td.className = 'chg'; }
        else if (v && v.p) { renderParts(n, v.p); td.className = 'chg'; }
        else { n.textContent = disp(v); td.className = 'same'; }
        if (free) td.className += ' chk';
        td.append(o, n); tr.append(td);
      }
      body.append(tr);
    }
    tb.append(body); cb.append(tb);
    const leg = document.createElement('p'); leg.className = 'cmpleg';
    for (const [cls, k] of [['chg', 'cmpLegChg'], ['same', 'cmpLegSame'], ['chk', 'cmpLegChk']]) { const sp = document.createElement('span'), i = document.createElement('i'); i.className = cls; sp.append(i, t(k)); leg.append(sp); }
    const note = document.createElement('span'); note.textContent = t('cmpNote', { n: nf(N) }); leg.append(note);
    cb.append(leg);
  }

  /* ---------------- Anahtar defteri ---------------- */
  const fmtFactor = f => f.toLocaleString(LANG === 'tr' ? 'tr-TR' : 'en-GB', { maximumFractionDigits: 4 });
  /** Katsayıyı elle ver (val) ya da yenisini üret (val yok). Kural çekirdekte: S.setFactor. Önizleme yeni katsayıyla yeniden hesaplanır. */
  function factorAction(val) {
    const s = $('factorStatus');
    try { const r = S.setFactor(state.key, val); state.factorSet = true; effMemo = null; s.textContent = t(r.code === 'round' ? 'factorRound' : 'factorDone', { f: fmtFactor(state.key.factor) }); refresh(); }
    catch (e) { const k = String((e && e.message) || e); s.textContent = STR.tr[k] ? t(k) : k; }
    $('factorIn').value = fmtFactor(state.key.factor);
  }
  function renderLedger() {
    const box = $('rows'); box.textContent = '';
    const k = eff(), r = cur() || {}, counts = r.counts || {};
    const all = Object.values(k.entries).sort((a, b) => a.cat.localeCompare(b.cat, 'tr') || a.num - b.num || a.token.length - b.token.length);
    const kf = $('keyFacts'); kf.textContent = '';
    const add = s => { const x = document.createElement('span'); x.textContent = s; kf.append(x); };
    add(t('keyFactsN', { n: nf(all.length) }));
    if (k.scaled.headers.length) add(t('keyFactsScale', { n: k.scaled.headers.length }));
    if (k.dated.headers.length) add(t('keyFactsDate', { n: k.dated.headers.length }));
    if (!k.scaled.headers.length && !k.dated.headers.length) add(t('keyFactsNone'));
    if (document.activeElement !== $('factorIn')) $('factorIn').value = fmtFactor(state.key.factor);
    if (!all.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = t('keyEmpty'); box.append(e); return; }
    const ex = new Set(state.key.excluded);
    for (const e of all.slice(0, 300)) {
      const off = ex.has(e.key) || (e.parent && ex.has(e.parent));
      const row = document.createElement('div'); row.className = 'lrow' + (off ? ' off' : '');
      const tc = document.createElement('div'); tc.className = 'tokc'; const s = document.createElement('span'); s.className = 'tok'; s.style.cursor = 'default'; s.textContent = `[${e.token}]`; tc.append(s);
      const v = document.createElement('div'); v.className = 'val'; v.textContent = e.value;
      const c = document.createElement('div'); c.className = 'cat'; c.textContent = catLabel(e.cat);
      const n = document.createElement('div'); n.className = 'n'; n.textContent = counts[e.key] ? t('times', { n: nf(counts[e.key]) }) : '–';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'b'; b.textContent = off ? t('remask') : t('unmask');
      b.setAttribute('aria-label', `${e.value}: ${b.textContent}`); b.disabled = !!(e.parent && ex.has(e.parent));
      b.onclick = () => { state.key.excluded = off ? state.key.excluded.filter(x => x !== e.key) : state.key.excluded.concat(e.key); refresh(); };
      row.append(tc, v, c, n, b); box.append(row);
    }
    if (all.length > 300) { const m = document.createElement('div'); m.className = 'empty'; m.textContent = t('keyMore', { n: 300, t: nf(all.length) }); box.append(m); }
  }

  /* ---------------- Geri açma ---------------- */
  function renderBack() {
    const k = eff();
    const opts = $('backOpts'); opts.textContent = '';
    const chk = (id, label, val, fn) => { const l = document.createElement('label'); l.className = 'check'; const i = document.createElement('input'); i.type = 'checkbox'; i.id = id; i.checked = val; i.onchange = () => fn(i.checked); l.append(i, label); opts.append(l); };
    if (k.scaled.headers.length) chk('backNum', t('backNums'), state.backNum, v => { state.backNum = v; renderRestore(); });
    if (k.dated.headers.length) chk('backDate', t('backDates'), state.backDate, v => { state.backDate = v; renderRestore(); });
    const box = $('backChips'); box.textContent = '';
    const cats = [...new Set(Object.values(k.entries).map(e => e.cat))].sort((a, b) => a.localeCompare(b, 'tr'));
    for (const c of cats) box.append(chip('back-' + c, catLabel(c), !state.backOff.has(c), on => { on ? state.backOff.delete(c) : state.backOff.add(c); renderRestore(); }));
    renderRestore();
  }
  const SHOW_MAX = 100000;   // geri açılan metinden ekranda gösterilen karakter
  function restoreOpts() { return { unsure: state.unsure, off: [...state.backOff], numbers: state.backNum, dates: state.backDate, numState: state.numState, lang: LANG }; }
  const LONG_REPLY = 200000;   // bundan uzun yanıt arka planda açılır, sayfa bu sırada kullanılabilir
  let restoreSeq = 0, restored = null;   // restored: ekrandaki sonucun tamamı (Kopyala); hesap sürerken null
  function renderRestore() {
    const text = $('reply').value, my = ++restoreSeq;
    if (text !== state.lastReply) { state.numState = {}; state.unsure = undefined; state.lastReply = text; }
    restored = null; $('copyRestored').disabled = text.length > LONG_REPLY;
    if (text.length <= LONG_REPLY) { drawRestore(text, S.restoreView(text, eff(), restoreOpts(), SHOW_MAX)); return; }
    $('restored').textContent = ''; $('report').textContent = '';
    const c = document.createElement('div'); c.className = 'count'; c.textContent = t('busy'); $('report').append(c);
    engine.restore(text, eff(), restoreOpts(), SHOW_MAX).then(r => { if (my === restoreSeq) drawRestore(text, r); }, () => { if (my === restoreSeq) { c.textContent = t('replyFail'); } });
  }
  function drawRestore(text, r) {
    const box = $('restored'), rep = $('report');
    restored = r.full; $('copyRestored').disabled = false;
    const fid = document.activeElement && (box.contains(document.activeElement) || rep.contains(document.activeElement)) ? document.activeElement.dataset.rid : null;
    box.textContent = '';
    // uzun yanıtın tamamı ekrana çizilince sekme çöküyordu (200.000 satır, Aralık 2026); Kopyala tamamını alır
    for (const p of r.parts) {
      if (typeof p === 'string') { box.append(p); continue; }
      if (p.num || (p.date && !p.stuck)) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'numc' + (p.on ? ' on' : '') + (p.unsure ? ' maybe' : ''); b.textContent = p.on ? p.to : p.from; b.dataset.rid = 'n' + p.i;
        b.title = t('numTitle', { a: p.from, b: p.to }) + (p.unsure ? ' ' + t('numMaybe') : ''); b.setAttribute('aria-pressed', p.on);
        b.onclick = () => { state.numState[p.i] = !p.on; renderRestore(); };
        box.append(b); continue;
      }
      const s = document.createElement('span'); s.className = p.date ? 'numc maybe' : 'backval';
      if (p.date) { s.textContent = p.from; s.title = t('unsureStuck'); } else { s.textContent = p.v; s.title = p.t; }
      box.append(s);
    }
    if (r.cut) box.append('…');
    rep.textContent = '';
    if (!text) return;
    const c = document.createElement('div'); c.className = 'count';
    c.textContent = t('rep', { n: nf(r.done) }) + (r.dates ? t('repDates', { n: nf(r.dates) }) : '') + (r.nums ? t('repNums', { n: nf(r.nums) }) : '') + (r.held.length ? t('repHeld', { n: r.held.length }) : '');
    rep.append(c);
    if (r.cut) rep.append(notice('', t('repCut', { n: nf(SHOW_MAX) }), []));
    if (r.unsure.n) rep.append(unsureBox(r.unsure, on => { state.numState = {}; state.unsure = on ? 'on' : 'off'; renderRestore(); }, u => { state.numState[u.i] = !u.on; renderRestore(); }));
    if (fid) { const x = document.querySelector(`[data-rid="${fid}"]`); if (x) x.focus({ preventScroll: true }); }
    if (r.blocked) rep.append(notice('', t('repBlocked', { n: nf(r.blocked) }), []));
    if (r.unknown.length) rep.append(notice('', t('repUnknown'), r.unknown.map(x => `[${x}]`)));
    if (r.harmony.length) rep.append(notice('', t('repHarmony'), r.harmony));
  }
  /**
   * Emin olunamayan sayı ve tarihler: maskelenmiş bir değere kesin bağlanamayanlar. Ne yapıldığı yazılır, seçim kullanıcıya bırakılır.
   * bulk(on): hepsini çevir ya da bırak · one(u): tek tek (yalnız yapıştırılan metinde)
   */
  function unsureBox(sum, bulk, one) {
    const n = notice('', t('unsureH', { n: nf(sum.n), a: nf(sum.on), b: nf(sum.n - sum.on) })), p = document.createElement('div'); p.textContent = t('unsureP'); n.append(p);
    const val = x => (typeof x === 'number' ? S.numText(x, LANG) : x);
    for (const u of sum.show) {
      const row = document.createElement('div'); row.className = 'row'; const c = document.createElement('code'); c.textContent = val(u.from);
      const w = document.createElement('span'); w.textContent = (u.stuck ? t('unsureStuck') : t(u.on ? 'unsureOn' : 'unsureOff', { b: val(u.to) })) + (u.where ? ' · ' + u.where : ''); row.append(c, w);
      if (one && !u.stuck) { const b = document.createElement('button'); b.type = 'button'; b.className = 'b'; b.dataset.rid = 'u' + u.i; b.textContent = t(u.on ? 'unsureKeep' : 'unsureConv'); b.setAttribute('aria-label', u.from + ': ' + b.textContent); b.onclick = () => one(u); row.append(b); }
      n.append(row);
    }
    if (sum.n > 12) { const m = document.createElement('div'); m.textContent = t('ck_nearMore', { n: nf(sum.n - 12) }); n.append(m); }
    if (sum.free) { const row = document.createElement('div'); row.className = 'row'; for (const [k, v] of [['unsureAll', true], ['unsureNone', false]]) { const b = document.createElement('button'); b.type = 'button'; b.className = 'b'; b.dataset.rid = k; b.textContent = t(k); b.onclick = () => bulk(v); row.append(b); } n.append(row); }
    return n;
  }
  function chip(id, label, checked, fn) {
    const l = document.createElement('label'); l.className = 'chip';
    const i = document.createElement('input'); i.type = 'checkbox'; i.id = id; i.checked = checked; i.onchange = () => fn(i.checked);
    l.append(i, label); return l;
  }

  /* ---------------- Dosyalar ---------------- */
  function setBook(sheets, statusText, orig) {
    leaveSample(); state.orig = orig || null; state.hideNear = false; state.nearOk = '';
    state.book = { sheets, formats: orig && orig.formats }; state.idx = 0;
    state.sheetCfg = sheets.map(sh => Object.assign(newSheetCfg(), { include: !sh.hidden }));
    if (state.auto) sheets.forEach((sh, i) => autoCols(sh, state.sheetCfg[i]));
    $('fileStatus').textContent = statusText || '';
    if (state.view !== 'table') setView('table', true);
    suggestTemplate();
    refresh();
  }
  function autoCols(sh, sc) {
    if (!sc.hdr) return;
    const s = S.suggestColumns(sh.rows[0], state.cats);
    for (const c in s) if (!sc.cols[c]) sc.cols[c] = { action: 'tag', label: (LANG === 'en' && S.EN_TOKEN[s[c]]) || s[c], auto: true };
  }
  /* Dosya sınırları (core.js › LIMITS): okumadan önce boyut, açmadan önce zip içeriği, PDF'te sayfa sayısı.
     Sınırı aşan dosya açıklamayla reddedilir; ekrandaki çalışma değişmez. */
  const mbText = b => (b / 1048576).toLocaleString(LANG === 'en' ? 'en-GB' : 'tr-TR', { maximumFractionDigits: b < 10485760 ? 1 : 0 }) + ' MB';
  function sizeOk(file, st) {
    const max = S.fileLimit(extOf(file.name));
    if (file.size <= max) return true;
    st.textContent = t('tooBig', { f: file.name, s: mbText(file.size), m: mbText(max) });
    return false;
  }
  function limitText(e, name) {
    if (e?.code === 'too_big_inflated')
      return t('tooBigInflated', { f: name, s: isFinite(e.total) ? mbText(e.total) : '4 GB+', m: mbText(S.LIMITS.inflated), n: nf(e.entries || 0), k: nf(S.LIMITS.entries) });
    if (e?.code === 'too_many_cells') return t('tooManyCells', { f: name, n: nf(e.cells), m: nf(e.max) });
    if (e?.code === 'too_many_pages') return t('tooManyPages', { f: name, n: nf(e.pages), m: nf(e.max) });
    return null;
  }
  /** Metin dosyası: kodlama ortak paketten (S.decodeText → metinCoz); enc paketin döndürdüğü kodlama, windows-1254 ise kullanıcıya söylenir. */
  const fileText = async f => S.decodeText(new Uint8Array(await f.arrayBuffer()));
  const encNote = enc => (enc === 'windows-1254' ? t('readEnc') : '');
  // Süren okumanın sırası: okuma bitmeden başka dosya, örnek ya da elle yazılan metin gelirse geç biten eski dosya ekrana yazılmaz
  let okuma = 0, okunuyor = false;
  function okumayiBirak() { okuma++; if (okunuyor) { okunuyor = false; $('fileStatus').textContent = ''; } }
  async function readFile(file) {
    const name = file.name, ext = extOf(name), st = $('fileStatus');
    if (!sizeOk(file, st)) return;
    const benim = ++okuma, gec = () => benim !== okuma; okunuyor = true;
    st.textContent = t('reading', { f: name });
    try {
      if (['xlsx', 'xlsm', 'xls', 'ods'].includes(ext)) {
        await needXlsx(); await needOfis();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const extras = await O.excelExtras(bytes); // açılan gerçek boyut sınırını da denetler (beyana güvenmez)
        const wb = XLSX.read(bytes, { type: 'array', cellDates: true, cellStyles: true });
        if (ext === 'ods') await O.markHiddenSheets(await O.checkInflate(bytes), wb);
        if (gec()) return;
        const book = O.bookFromSheetJS(XLSX, wb, LANG), list = book.sheets;
        if (!list.length) throw new Error('empty');
        closeDoc(true);
        setBook(list, t('readOk', { f: name, s: list.length, r: nf(list.reduce((a, s) => a + s.rows.length, 0)) }), { bytes, ext, extras, formats: book.formats });
      } else if (['csv', 'tsv'].includes(ext)) {
        const { text, enc } = await fileText(file); if (gec()) return; const rows = S.parseTable(text); if (!rows) throw new Error('empty');
        closeDoc(true);
        setBook([S.makeSheet(name, rows)], t('readOk', { f: name, s: 1, r: nf(rows.length) }) + encNote(enc));
      } else if (['docx', 'pptx'].includes(ext)) {
        st.textContent = t('loadingLib'); await needOfis(); if (gec()) return;
        const bytes = new Uint8Array(await file.arrayBuffer());
        const info = await O.docInfo(bytes, LANG); if (gec()) return;
        leaveSample(); state.doc = { bytes, kind: info.kind, name, images: info.images };
        $('source').value = info.text; $('source').readOnly = true; st.textContent = '';
        setView('text', true); refresh();
      } else if (ext === 'pdf') {
        st.textContent = t('loadingLib'); await needPdf(); if (gec()) return;
        const r = await O.pdfText(new Uint8Array(await file.arrayBuffer())); if (gec()) return;
        closeDoc(true); leaveSample();
        $('source').value = r.text; st.textContent = r.empty ? t('pdfEmpty', { f: name }) : t('pdfLoaded', { f: name, n: r.pages });
        setView('text', true); refresh();
      } else if (['json', 'xml', 'geojson', 'jsonl', 'ndjson'].includes(ext)) {
        const { text, enc } = await fileText(file); if (gec()) return; if (setStruct(text, name)) st.textContent += encNote(enc);
      } else {
        const { text, enc } = await fileText(file); if (gec()) return;
        closeDoc(true); leaveSample(); $('source').value = text; st.textContent = encNote(enc).trim();
        setView('text', true); refresh();
      }
    } catch (e) { if (gec()) return; st.textContent = limitText(e, name) || (/missing_lib|load/.test(e && e.message) ? t('libFail') : t('readFail', { f: name })); }
    finally { if (!gec()) okunuyor = false; }
  }
  function closeDoc(silent) {
    if (!state.doc) return;
    state.doc = null; $('source').readOnly = false;
    if (!silent) { $('source').value = ''; refresh(); }
  }
  function renderDocBanner() {
    const b = $('docBanner'), d = state.doc;
    b.hidden = !(d && state.view === 'text');
    if (!b.hidden) $('docBannerText').textContent = t('docLoaded', { k: t('kind_' + d.kind), f: d.name });
  }

  /* ---------------- JSON ve XML alanları ---------------- */
  function setStruct(text, name) {
    const st = $('fileStatus'); const tt = text.trim();
    let kind = /^[[{]/.test(tt) ? 'json' : /^</.test(tt) ? 'xml' : null, fields = null;
    try { if (kind) fields = S.structFields(tt, kind); } catch { if (kind === 'json') try { fields = S.structFields(tt, 'jsonl'); kind = 'jsonl'; } catch { fields = null; } } // her satırı ayrı kayıt
    if (!fields || !fields.length) { st.textContent = t('structBad'); return false; }
    leaveSample(); state.struct = { text: tt, kind, name: name || 'veri.' + kind, fields }; state.srules = {}; state.sopen = new Set(); state.hideNear = false; state.nearOk = '';
    st.textContent = t('structLoaded', { f: state.struct.name, n: fields.length });
    setView('struct', true); refresh(); return true;
  }
  const TOK_RE = /\[[A-Z][A-Z0-9_]*_\d+(?:_(?:ILK|SON|FIRST|LAST))?\]/g;
  function renderTokText(el, text) {
    el.textContent = ''; let last = 0;
    for (const m of text.matchAll(TOK_RE)) { if (m.index > last) el.append(text.slice(last, m.index)); const sp = document.createElement('span'); sp.className = 'tok'; sp.textContent = m[0]; el.append(sp); last = m.index + m[0].length; }
    if (last < text.length) el.append(text.slice(last));
  }
  function renderStruct() {
    const list = $('fieldList'), out = $('structOut'); list.textContent = '';
    out.dataset.empty = t('structOutEmpty'); $('structKind').hidden = !state.struct;
    if (!state.struct) {
      const e = document.createElement('div'); e.className = 'empty-grid';
      const h = document.createElement('strong'); h.textContent = t('structEmptyH'); const p = document.createElement('span'); p.textContent = t('structEmptyP');
      e.append(h, p); list.append(e); out.textContent = ''; return;
    }
    $('structKind').textContent = state.struct.kind.toUpperCase();
    for (const f of state.struct.fields) {
      const rule = state.srules[f.path];
      const row = document.createElement('div'); row.className = 'frow' + (rule ? ' on' : '');
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!rule; cb.id = 'fld-' + S.slug(f.path) + '-' + state.struct.fields.indexOf(f); cb.setAttribute('aria-label', t('fieldAria', { p: f.path }));
      cb.onchange = () => { if (cb.checked) state.srules[f.path] = { action: f.type === 'date' ? 'date' : f.type === 'number' ? S.suggestAction(f.name, f.samples) : 'tag', label: '' }; else delete state.srules[f.path]; refresh(); };
      const fp = document.createElement('label'); fp.className = 'fp'; fp.htmlFor = cb.id; fp.textContent = f.path;
      const fm = document.createElement('span'); fm.className = 'fm'; fm.textContent = `${t('fieldTimes', { n: nf(f.count) })} · ${t('type_' + f.type)}`;
      const fs = document.createElement('span'); fs.className = 'fs'; fs.textContent = f.samples.join(' · ');
      row.append(cb, fp, fm, fs);
      if (rule) {
        const fa = document.createElement('div'); fa.className = 'fa';
        const sel = document.createElement('select'); sel.className = 's'; sel.id = cb.id + '-act'; sel.setAttribute('aria-label', t('colActAria', { h: f.path }));
        for (const a of ['tag', 'drop', 'scale', 'bucket', 'date']) { const o = document.createElement('option'); o.value = a; o.textContent = t('act_' + a); sel.append(o); }
        sel.value = rule.action; sel.onchange = () => { rule.action = sel.value; refresh(); };
        const inp = document.createElement('input'); inp.className = 'i mono'; inp.id = cb.id + '-lab'; inp.maxLength = 24; inp.value = rule.label || S.slug(f.name) || 'ALAN';
        inp.setAttribute('aria-label', t('colLabelAria', { h: f.path })); inp.onchange = () => { rule.label = S.slug(inp.value); refresh(); };
        fa.append(sel, inp); row.append(fa);
      }
      list.append(row);
    }
    renderTokText(out, state.sres ? state.sres.masked : state.struct.text);
  }

  async function fullResult() { return engine.mask(state.book, state.key, coreCfg({ keepRows: 0 })); }
  async function doCopy(btn) {
    const st = $('sendStatus'); st.textContent = '';
    if (state.view === 'table') {
      const res = await fullResult(); commitCurrent(res);
      const so = res.sheets.find(s => s.index === state.idx);
      await copyText(S.toTSV(so, LANG, state.book.sheets[state.idx].rows), btn, $('gridWrap'));
    } else if (state.view === 'struct') { commitCurrent(); await copyText(state.sres.masked, btn, $('structOut')); }
    else { commitCurrent(); await copyText(state.xres.masked, btn, $('preview')); }
    remindKey(st); refresh();
  }
  /** Anahtar yalnız bu sayfanın belleğinde: kaydedilmeden kapanırsa yanıt geri açılamaz. */
  function remindKey(st) { if (state.keyDirty) st.textContent += (st.textContent ? ' ' : '') + t('keyRemind'); }
  function reportText(rep) {
    const items = [];
    for (const k of ['formulas', 'notes', 'validations', 'conditional', 'tables', 'charts', 'shapes', 'pivots', 'images', 'definedNames', 'sheetsRemoved', 'headerFooter', 'embedded', 'removed', 'altText', 'names', 'fields', 'docVars', 'chartPoints']) if (rep[k]) items.push(t('rep_' + k, { n: nf(rep[k]) }));
    for (const k of ['properties', 'authors', 'thumbnail', 'links']) if (rep[k]) items.push(t('rep_' + k));
    return (items.length ? t('fmtReport', { l: items.join(', ') }) : t('fmtNone')) + (rep.media ? t('docMediaNote', { n: nf(rep.media) }) : '');
  }
  async function doSaveXlsx() {
    const st = $('sendStatus');
    if (state.orig && ['xlsx', 'xlsm'].includes(state.orig.ext) && $('keepFmt').checked) {
      try {
        st.textContent = t('loadingLib'); await needOfis();
        const res = await fullResult();
        const out = await O.excelMaskPreserve(state.orig.bytes, state.book, res, { hideSheetNames: state.hideSheetNames });
        if (await saveWithStatus('sirdas-maskeli.xlsx', out.bytes, st)) { commitCurrent(res); st.textContent = t('saved') + ' ' + reportText(out.report); remindKey(st); refresh(); }
      } catch { st.textContent = t('libFail'); }
      return;
    }
    try {
      await needXlsx();
      const res = await fullResult();
      const wb = O.plainWorkbook(XLSX, state.book, res, LANG);
      if (!wb.SheetNames.length) return;
      const ok = await saveWithStatus('sirdas-maskeli.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), st);
      if (ok) { commitCurrent(res); if (state.orig && !['xlsx', 'xlsm'].includes(state.orig.ext)) st.textContent += ' ' + t('fmtFallback'); remindKey(st); refresh(); }
    } catch { st.textContent = t('xlsxFail'); }
  }
  async function doSaveDoc() {
    const st = $('sendStatus'); st.textContent = '';
    try {
      if (state.view === 'struct') {
        const r = state.sres; if (!r) return;
        if (await saveWithStatus('sirdas-maskeli.' + state.struct.kind, r.masked, st)) { commitCurrent(r); remindKey(st); refresh(); }
        return;
      }
      const d = state.doc; if (!d) return;
      st.textContent = t('busy'); await needOfis();
      const out = await O.docMask(d.bytes, state.key, { auto: state.textAuto, cats: state.cats, manual: state.manual, lang: LANG });
      if (await saveWithStatus('sirdas-maskeli.' + d.kind, out.bytes, st)) { commitCurrent(out.result); st.textContent = (out.leaks.total ? t('docStillOpen', { n: nf(out.leaks.total), l: leakItems(out.leaks).slice(0, 5).join(', ') }) + ' ' : '') + t('saved') + ' ' + reportText(out.report); remindKey(st); refresh(); }
    } catch { st.textContent = t('libFail'); }
  }
  async function restoreFile(f, unsure) {
    const ext = extOf(f.name), st = $('replyStatus');
    if (!sizeOk(f, st)) return;
    const opts = { off: [...state.backOff], numbers: state.backNum, dates: state.backDate, unsure, lang: LANG };
    const maybe = $('replyMaybe'); maybe.textContent = '';
    /** Sonucu indirir; emin olunamayanları yeriyle listeler, istenirse dosya o seçimle yeniden yazılır. */
    const finish = async (r, name, data, msg) => {
      const un = Array.isArray(r.unsure) ? S.unsureSum(r.unsure) : r.unsure;
      if (!r.done && !un.n && !r.blocked) { st.textContent = t('replyNone'); return; }
      await saveWithStatus(name, data, st);
      const lost = r.lost && extrasText(r.lost);
      st.textContent = t(msg, { n: nf(r.done) }) + st.textContent + (r.unknown.length ? ' ' + t('repUnknown') + ' ' + r.unknown.map(x => `[${x}]`).join(', ') : '') + (lost ? ' ' + t('replyLost', { l: lost }) : '') + (r.blocked ? ' ' + t('repBlocked', { n: nf(r.blocked) }) : '');
      if (un.n) maybe.append(unsureBox(un, on => restoreFile(f, on ? 'on' : 'off')));
    };
    try {
      if (['xlsx', 'xlsm'].includes(ext)) {
        st.textContent = t('loadingLib'); await needOfis();
        const r = await O.excelRestore(new Uint8Array(await f.arrayBuffer()), eff(), opts); await finish(r, 'sirdas-acilmis.' + ext, r.bytes, 'replyDone');
      } else if (['docx', 'pptx'].includes(ext)) {
        st.textContent = t('loadingLib'); await needOfis();
        const r = await O.docRestore(new Uint8Array(await f.arrayBuffer()), eff(), opts); await finish(r, 'sirdas-acilmis.' + ext, r.bytes, 'replyDocDone');
      } else if (['json', 'xml', 'jsonl', 'ndjson'].includes(ext)) {
        const r = S.restoreStruct((await fileText(f)).text, ext === 'ndjson' ? 'jsonl' : ext, eff(), opts); await finish(r, 'sirdas-acilmis.' + ext, r.text, 'replyDocDone');
      } else if (['xls', 'ods'].includes(ext)) {
        await needXlsx(); await needOfis();
        const raw = new Uint8Array(await f.arrayBuffer()); await O.checkInflate(raw);
        const wb = XLSX.read(raw, { type: 'array', cellDates: true, cellNF: true }), r = O.sheetjsRestore(XLSX, wb, eff(), opts);
        await finish(r, 'sirdas-acilmis.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })), 'replyDone');
      } else {
        const text = (await fileText(f)).text;
        if (text.length <= LONG_REPLY) { $('reply').value = text; $('replyTag').hidden = true; st.textContent = ''; renderRestore(); return; }
        // Uzun metin kutuya konmaz (10 MB'lık CSV'yi kutuya yazmak tek başına sayfayı saniyelerce dondurur): Excel gibi dosya olarak iner.
        st.textContent = t('busy');
        const r = await engine.restore(text, eff(), opts, 0);
        await finish({ ...r, done: r.done + r.nums + r.dates }, 'sirdas-acilmis.' + (ext || 'txt'), (['csv', 'tsv'].includes(ext) ? '\ufeff' : '') + r.full, 'replyDocDone');
      }
    } catch (e) { st.textContent = limitText(e, f.name) || t('replyFail'); }
  }

  /* ---------------- Şablonlar ---------------- */
  const TPL_KEY = 'sirdas_sablonlar';
  let tplMem = null;
  // Liste her okumada depodan alınır: başka sekmenin kaydettiği şablon, bu sekmenin sonraki kaydıyla silinmesin
  // (Aralık 2026, ekran testi iki_sekme). Saklama kapalıysa (get null) bellekteki liste kullanılır.
  function tpls() {
    const ham = store.get(TPL_KEY);
    if (ham == null) return tplMem || (tplMem = []);
    try { tplMem = JSON.parse(ham).filter(S.validProfile); } catch { tplMem = tplMem || []; }
    return tplMem;
  }
  function saveTpls(list) { tplMem = list; store.set(TPL_KEY, JSON.stringify(list)); }
  const tplVal = ad => 'ad:' + ad;
  /** Seçili şablon; başka sekmede silindiyse liste yenilenir, söylenir ve null döner. */
  function pickedTpl() {
    const v = $('tplSel').value; if (v === '') return null;
    const p = tpls().find(x => tplVal(x.name) === v); if (!p) { renderTplSel(); $('fileStatus').textContent = t('tplGone'); }
    return p || null;
  }
  function renderTplSel(selectName) {
    const sel = $('tplSel'), list = tpls(); sel.textContent = '';
    const o0 = document.createElement('option'); o0.value = ''; o0.textContent = list.length ? t('tplPick') : t('tplNone'); sel.append(o0);
    // Değer sıra değil addır: başka sekme listeyi değiştirince aynı sıra başka şablonu gösterir, yanlış şablon silinirdi (1 Ocak 2027)
    list.forEach(p => { const o = document.createElement('option'); o.value = tplVal(p.name); o.textContent = `${p.name} (${t('tplCols', { n: p.columns.length })})`; sel.append(o); });
    if (selectName && list.some(p => p.name === selectName)) sel.value = tplVal(selectName);
    $('tplApply').disabled = $('tplDelete').disabled = !list.length;
  }
  function applyTemplate(p) {
    const st = $('fileStatus');
    if (!state.book) return;
    const a = S.applyProfile(state.book, p, coreCfg());
    state.sheetCfg = a.cfg.sheets.map(s => ({ hdr: s.hdr, include: s.include, cols: s.cols, cells: new Set(s.cells), holes: new Set(s.holes), open: new Set(s.open) }));
    state.propagate = a.cfg.propagate; state.auto = a.cfg.auto; state.cats = a.cfg.cats; state.hideSheetNames = a.cfg.hideSheetNames; state.manual = a.cfg.manual;
    syncOpts(); renderCats();
    st.textContent = t('tplApplied', { n: p.name, m: a.matched.length }) + (a.missing.length ? t('tplMissing', { h: a.missing.join(', ') }) : '');
    $('tplSuggest').hidden = true;
    refresh();
  }
  function suggestTemplate() {
    const box = $('tplSuggest'); box.hidden = true; box.textContent = '';
    if (!state.book) return;
    let best = null, score = 0;
    for (const p of tpls()) { const s = S.profileScore(state.book, p); if (s > score) { score = s; best = p; } }
    if (!best || score < 0.6) return;
    const m = Math.round(score * best.columns.length);
    box.replaceWith(Object.assign(notice('info', t('tplSuggest', { n: best.name, m, t: best.columns.length }), null, [[t('apply'), () => applyTemplate(best)], [t('close'), () => { $('tplSuggest').hidden = true; }]]), { id: 'tplSuggest' }));
  }

  /* ---------------- Görünüm ve seçenekler ---------------- */
  function setView(v, silent) {
    if (v === state.view) return;
    if (!state.sample) commitCurrent(); state.view = v;
    for (const [tab, view, name] of [['tabTable', 'viewTable', 'table'], ['tabText', 'viewText', 'text'], ['tabStruct', 'viewStruct', 'struct']]) {
      $(tab).setAttribute('aria-selected', v === name); $(view).hidden = v !== name;
    }
    $('propWrap').hidden = v === 'text'; $('sheetNameWrap').hidden = v !== 'table';
    syncOpts();
    if (!silent) refresh();
  }
  function syncOpts() {
    $('propChk').checked = state.propagate; $('sheetNameChk').checked = state.hideSheetNames;
    $('autoChk').checked = state.view === 'text' ? state.textAuto : state.auto;
  }
  function renderCats() {
    const box = $('catChips'); box.textContent = '';
    for (const [c] of S.CATS) box.append(chip('cat-' + c, catLabel(c), state.cats.includes(c), on => { state.cats = on ? state.cats.concat(c) : state.cats.filter(x => x !== c); refresh(); }));
  }

  /* ---------------- Örnek ---------------- */
  const SAMPLE = {
    tr: [
      ['Operasyon', 'Bölge', 'Sorumlu', 'Başlangıç', 'Maliyet (TL)', 'Durum', 'Not'],
      ['Proje Atlas', 'Marmara', 'Selin Aksoy', '02.03.2026', '412.000', 'Tamamlandı', 'Kuzey Hattı ile aynı ekip çalıştı'],
      ['Kuzey Hattı', 'Ege', 'Kerem Tan', '16.03.2026', '268.500', 'Devam ediyor', 'Malzeme gecikti'],
      ['Mavi Köprü', 'Marmara', 'Selin Aksoy', '30.03.2026', '533.200', 'Riskli', 'Proje Atlas deposu kullanılıyor'],
      ['Kuzey Hattı', 'İç Anadolu', 'Deniz Uçar', '13.04.2026', '187.400', 'Devam ediyor', 'Ek vardiya açıldı'],
      ['Demir Yol', 'Ege', 'Kerem Tan', '27.04.2026', '341.000', 'Planlandı', 'Mavi Köprü bitince başlayacak']
    ],
    en: [
      ['Operation', 'Region', 'Owner', 'Start', 'Cost (USD)', 'Status', 'Note'],
      ['Project Atlas', 'North', 'Sarah Cole', '2026-03-02', '412,000', 'Done', 'Same crew as North Line'],
      ['North Line', 'West', 'Tom Hart', '2026-03-16', '268,500', 'In progress', 'Material delayed'],
      ['Blue Bridge', 'North', 'Sarah Cole', '2026-03-30', '533,200', 'At risk', 'Uses the Project Atlas depot'],
      ['North Line', 'Central', 'Dana Price', '2026-04-13', '187,400', 'In progress', 'Extra shift added'],
      ['Iron Road', 'West', 'Tom Hart', '2026-04-27', '341,000', 'Planned', 'Starts after Blue Bridge']
    ]
  };
  async function loadSample() {
    okumayiBirak();
    state.sample = true; state.key = S.newKey(); state.keyDirty = state.factorSet = false; state.manual = []; state.orig = null; state.doc = null; state.struct = null; state.srules = {}; state.sopen = new Set(); state.hideNear = false; state.nearOk = '';
    if (state.view !== 'table') setView('table', true);
    state.book = { sheets: [S.makeSheet(LANG === 'en' ? 'Projects' : 'Operasyonlar', SAMPLE[LANG])] }; state.idx = 0;
    const sc = newSheetCfg();
    sc.cols = { 0: { action: 'tag', label: '' }, 2: { action: 'tag', label: '' }, 3: { action: 'date', label: '' }, 4: { action: 'scale', label: '' } };
    sc.cells.add('2,6');
    state.sheetCfg = [sc];
    await refresh();
    // Örnek hesaplanırken kullanıcı kendi dosyasını açtıysa örnek cevap onun üstüne yazılmaz (hata da vermez)
    if (!state.sample || !state.tres) return;
    $('reply').value = sampleReply(); $('replyTag').hidden = false; state.lastReply = '';
    renderRestore();
  }
  function sampleReply() {
    const so = state.tres.sheets[0], rows = so.rows;
    const tok = (r, c) => { const v = rows[r][c]; return v && v.p ? `[${v.p[0].t}]` : ''; };
    const x = (r, c) => { const v = rows[r][c]; return v && v.p ? v.p[0].x : ''; };
    const num = s => S.parseNumber(String(s), LANG);
    const sum = S.formatNumber(num(x(2, 4)).n + num(x(4, 4)).n, 0, num(x(2, 4)).style);
    return LANG === 'en'
      ? `The most expensive item is ${tok(3, 0)} at ${x(3, 4)} USD and it is at risk. Its owner is ${tok(3, 2)}.\n\n${tok(2, 0)} runs in two regions with a total cost of ${sum} USD. ${tok(2, 2)} has work starting on ${x(2, 3)} and ${x(5, 3)}; plan resources for ${tok(5, 0)}.`
      : `En yüksek maliyet ${x(3, 4)} TL ile ${tok(3, 0)} operasyonunda ve durumu riskli. Sorumlusu ${tok(3, 2)}.\n\n${tok(2, 0)} iki bölgede sürüyor, toplam maliyeti ${sum} TL. ${tok(2, 2)}'in işleri ${x(2, 3)} ve ${x(5, 3)} tarihlerinde başlıyor, ${tok(5, 0)} için kaynak planı yapılmalı.`;
  }

  /* ---------------- Bağlantılar ---------------- */
  function wire() {
    wireGrid();
    $('guideCmp').onclick = () => { guideOpen = !guideOpen; renderGuide(); };
    $('guideBack').onclick = () => { const h = $('h-back'); h.scrollIntoView({ behavior: 'smooth', block: 'start' }); const rp = $('reply'); if (rp) setTimeout(() => rp.focus({ preventScroll: true }), 400); };
    $('guideClose').onclick = () => { store.set('sirdas_rehber', 'kapali'); renderGuide(); };
    $('tabTable').onclick = () => setView('table');
    $('tabText').onclick = () => setView('text');
    $('tabStruct').onclick = () => setView('struct');
    $('docClose').onclick = () => closeDoc();
    $('saveDoc').onclick = doSaveDoc;
    $('structFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; okumayiBirak(); const benim = okuma; const { text, enc } = await fileText(f); if (benim !== okuma) return; if (setStruct(text, f.name)) $('fileStatus').textContent += encNote(enc); };
    $('structPasteToggle').onclick = () => { const b = $('structPasteBox'); b.hidden = !b.hidden; if (!b.hidden) $('structPasteArea').focus(); };
    $('structPasteCancel').onclick = () => { $('structPasteBox').hidden = true; $('structPasteArea').value = ''; };
    $('structPasteApply').onclick = () => { okumayiBirak(); if (setStruct($('structPasteArea').value)) { $('structPasteBox').hidden = true; $('structPasteArea').value = ''; } };
    $('structClear').onclick = () => { state.srules = {}; refresh(); };
    const sdz = $('viewStruct');
    sdz.addEventListener('dragover', e => { e.preventDefault(); sdz.classList.add('drag'); });
    sdz.addEventListener('dragleave', () => sdz.classList.remove('drag'));
    sdz.addEventListener('drop', e => { e.preventDefault(); sdz.classList.remove('drag'); if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]); });
    $('file').onchange = e => { if (e.target.files[0]) readFile(e.target.files[0]); e.target.value = ''; };
    for (const dz of [$('viewTable'), $('dropText')]) {
      dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
      dz.addEventListener('drop', e => { e.preventDefault(); dz.classList.remove('drag'); if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]); });
    }
    $('pasteToggle').onclick = () => { const b = $('pasteBox'); b.hidden = !b.hidden; if (!b.hidden) $('pasteArea').focus(); };
    $('pasteCancel').onclick = () => { $('pasteBox').hidden = true; $('pasteArea').value = ''; };
    $('pasteApply').onclick = () => {
      const rows = S.parseTable($('pasteArea').value);
      if (!rows) { $('fileStatus').textContent = t('pasteFirst'); return; }
      okumayiBirak(); setBook([S.makeSheet(t('pastedName'), rows)]); $('pasteBox').hidden = true; $('pasteArea').value = '';
    };
    document.addEventListener('paste', e => {
      if (state.view !== 'table' || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const x = e.clipboardData && e.clipboardData.getData('text/plain'); if (!x || !x.trim()) return;
      e.preventDefault(); okumayiBirak(); setBook([S.makeSheet(t('pastedName'), S.parseTable(x))]);
    });
    $('hdrChk').onchange = e => { const sc = scfg(); if (sc) { sc.hdr = e.target.checked; refresh(); } };
    $('includeChk').onchange = e => { const sc = scfg(); if (sc) { sc.include = e.target.checked; refresh(); } };
    $('clearSel').onclick = () => { const sc = scfg(); if (sc) { sc.cols = {}; sc.cells.clear(); sc.holes.clear(); sc.open.clear(); refresh(); } };
    $('propChk').onchange = e => { state.propagate = e.target.checked; refresh(); };
    $('sheetNameChk').onchange = e => { state.hideSheetNames = e.target.checked; refresh(); };
    $('autoChk').onchange = e => {
      if (state.view !== 'text') { state.auto = e.target.checked; if (state.book && state.view === 'table') state.book.sheets.forEach((sh, i) => { const sc = state.sheetCfg[i]; if (state.auto) autoCols(sh, sc); else for (const c in sc.cols) if (sc.cols[c].auto) delete sc.cols[c]; }); }
      else state.textAuto = e.target.checked;
      refresh();
    };
    $('source').addEventListener('input', () => { okumayiBirak(); leaveSample(); later(); });
    $('clearSrc').onclick = () => { okumayiBirak(); $('source').value = ''; refresh(); $('source').focus(); };
    $('maskSel').onclick = () => {
      const s = $('source'), v = s.value.slice(s.selectionStart, s.selectionEnd).trim();
      if (!v) { $('stats').textContent = t('selFirst'); return; }
      state.manual.push({ term: v, label: S.slug($('selLabel').value) || t('custom') }); refresh();
    };
    $('nextMsg').onclick = () => { commitCurrent(); $('source').value = ''; refresh(); $('source').focus(); };
    $('copyOut').onclick = e => doCopy(e.currentTarget);
    // Fareyle seçip Ctrl+C de kopyalamadır: etiketler anahtara işlenir, sonraki metin aynı numarayı başka bir değere veremez.
    document.addEventListener('copy', () => {
      const s = getSelection(); if (!s || s.isCollapsed || !['preview', 'gridWrap', 'structOut'].some(id => s.containsNode($(id), true))) return;
      if (state.sample || !cur()) return; commitCurrent(); $('sendStatus').textContent = ''; remindKey($('sendStatus'));
    });
    addEventListener('beforeunload', e => { if (state.keyDirty && !state.sample) { e.preventDefault(); e.returnValue = ''; } });
    $('saveXlsx').onclick = doSaveXlsx;

    // şablonlar
    $('tplApply').onclick = () => { const p = pickedTpl(); if (p) applyTemplate(p); };
    $('tplDelete').onclick = () => { const p = pickedTpl(); if (!p) return; saveTpls(tpls().filter(x => x.name !== p.name)); renderTplSel(); $('fileStatus').textContent = t('tplDeleted', { n: p.name }); };
    $('tplSave').onclick = () => {
      const st = $('fileStatus'), name = $('tplName').value.trim();
      if (!name) { st.textContent = t('tplNeedName'); $('tplName').focus(); return; }
      if (!state.book || !state.sheetCfg.some(sc => Object.keys(sc.cols).length)) { st.textContent = t('tplNeedSel'); return; }
      if (!state.sheetCfg.some(sc => sc.hdr && Object.keys(sc.cols).length)) { st.textContent = t('tplNeedHdr'); return; }
      const p = S.makeProfile(name, state.book, coreCfg());
      saveTpls(tpls().filter(x => x.name !== name).concat(p)); renderTplSel(name);
      st.textContent = t('tplSaved', { n: name }) + (store.get(TPL_KEY) ? '' : ' ' + t('tplNoStore'));
      $('tplName').value = '';
    };
    $('tplExport').onclick = async () => {
      const st = $('fileStatus'); const secili = $('tplSel').value !== ''; let p = pickedTpl(); if (!p && secili) return;
      if (!p) {
        if (!state.book || !state.sheetCfg.some(sc => Object.keys(sc.cols).length)) { st.textContent = t('tplNeedSel'); return; }
        p = S.makeProfile($('tplName').value.trim() || (LANG === 'en' ? 'Template' : 'Şablon'), state.book, coreCfg());
      }
      await saveWithStatus(`sirdas-sablon-${(S.slug(p.name) || 'SABLON').toLowerCase()}.json`, JSON.stringify(p, null, 2), st);
    };
    $('tplImport').onchange = async e => {
      const f = e.target.files[0], st = $('fileStatus'); e.target.value = ''; if (!f) return;
      try { const p = JSON.parse(await f.text()); if (!S.validProfile(p)) throw 0; saveTpls(tpls().filter(x => x.name !== p.name).concat(p)); renderTplSel(p.name); st.textContent = t('tplImported', { n: p.name }); suggestTemplate(); }
      catch { st.textContent = t('tplBad'); }
    };

    // anahtar
    const b64u = s => btoa(unescape(encodeURIComponent(s))), unb64u = s => decodeURIComponent(escape(atob(s)));
    const today = () => OrtakZaman.yerelGun();
    $('factorSet').onclick = () => factorAction($('factorIn').value);
    $('factorIn').onkeydown = e => { if (e.key === 'Enter') factorAction($('factorIn').value); };
    $('factorNew').onclick = () => factorAction();
    $('keySave').onclick = async () => {
      const st = $('exportStatus'), pass = $('passOut').value;
      if (pass.length < 8) { st.textContent = t('passShort'); return; }
      commitCurrent();
      const file = await S.encryptKey(state.key, pass);
      if (await saveWithStatus(`sirdas-anahtar-${today()}.json`, JSON.stringify(file), st)) { st.textContent = t('keySaved'); state.keyDirty = false; }
      refresh();
    };
    $('keyCopy').onclick = async () => {
      const st = $('exportStatus'), pass = $('passOut').value;
      if (pass.length < 8) { st.textContent = t('passShort'); return; }
      commitCurrent();
      const out = 'SIRDAS1.' + b64u(JSON.stringify(await S.encryptKey(state.key, pass)));
      const ta = $('keyOut'); ta.hidden = false; ta.value = out;
      try { await navigator.clipboard.writeText(out); st.textContent = t('keyCopied'); state.keyDirty = false; } catch { ta.select(); st.textContent = t('keySel'); }
      refresh();
    };
    let pendingKey = null;
    $('keyFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; pendingKey = await f.text(); $('importStatus').textContent = t('keyPicked', { f: f.name }); $('passIn').focus(); };
    $('keyLoad').onclick = async () => {
      const st = $('importStatus');
      try {
        let raw = ($('keyIn').value.trim() || pendingKey || '').trim();
        if (raw.startsWith('SIRDAS1.')) raw = unb64u(raw.slice(8));
        const loaded = await S.decryptKey(JSON.parse(raw), $('passIn').value);
        const n = Object.keys(loaded.entries).length;
        leaveSample(); // örnek ekrandaysa etiketleri yüklenen anahtara karışmasın
        const shown = Object.values((cur() || {}).added || {}).map(e => [e.key, e.token]), used = state.key.scaled.headers.length || state.key.dated.headers.length;
        if (!Object.keys(state.key.entries).length && !used) { state.key = loaded; state.keyDirty = false; st.textContent = t('keyLoaded', { n: nf(n) }); }
        else {
          const clash = S.keyClashes(state.key, loaded); S.mergeKeys(state.key, loaded);
          st.textContent = t('keyMerged', { n: nf(n - clash.length) }) + (used ? ' ' + t('keyMergedKept') : '') + (clash.length ? ' ' + t('keyClash', { l: clash.slice(0, 5).map(x => `[${x}]`).join(', ') }) : '');
        }
        $('passIn').value = ''; $('keyIn').value = ''; pendingKey = null; await refresh();
        if (shown.some(([k, tok]) => { const e = eff().entries[k]; return !e || e.token !== tok; })) st.textContent += ' ' + t('keyRenum');
      } catch { st.textContent = t('keyBad'); }
    };
    let armed = null; const resetBtn = $('resetAll');
    resetBtn.onclick = () => {
      if (!armed) { resetBtn.textContent = t('resetConfirm'); armed = setTimeout(() => { armed = null; resetBtn.textContent = t('reset'); }, 4000); return; }
      clearTimeout(armed); armed = null; resetBtn.textContent = t('reset');
      Object.assign(state, { key: S.newKey(), keyDirty: false, factorSet: false, unsure: undefined, manual: [], ignored: [], backOff: new Set(), book: null, sheetCfg: [], sample: false, numState: {}, orig: null, doc: null, struct: null, srules: {}, sres: null, hideNear: false, nearOk: '' });
      $('source').readOnly = false;
      $('source').value = ''; $('reply').value = ''; $('sheetTabs').hidden = true; $('fileStatus').textContent = '';
      refresh();
    };

    // geri açma
    $('reply').addEventListener('input', () => { $('replyTag').hidden = true; $('replyStatus').textContent = ''; $('replyMaybe').textContent = ''; clearTimeout(laterT); laterT = setTimeout(renderRestore, 120); });
    $('clearReply').onclick = () => { $('replyTag').hidden = true; $('reply').value = ''; renderRestore(); };
    $('copyRestored').onclick = e => copyText(restored || '', e.currentTarget, $('restored'));
    $('replyXlsx').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) restoreFile(f); };

    const demo = $('demoBar');
    demo.onclick = () => { const on = demo.getAttribute('aria-pressed') !== 'true'; demo.setAttribute('aria-pressed', on); demo.textContent = on ? t('demoValue') : t('demoToken'); };
  }

  /* ---------------- Başlangıç ---------------- */
  $('ver').textContent = 'v' + S.VERSION;
  applyStatic(); renderCats(); renderTplSel(); syncOpts(); wire();
  $('propWrap').hidden = false;
  loadSample();
  if (ENV.artifact && window.claude && window.claude.use) {
    window.claude.use('downloads').then(d => { dl = d; renderCheck(); $('replyXlsxBtn').hidden = !d; }).catch(() => {});
    $('replyXlsxBtn').hidden = true;
  }
  window.__sirdas = { state, refresh };
})();
