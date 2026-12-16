/*
 * Sırdaş çekirdeği
 * Web arayüzü, arka plan hesaplayıcısı (Worker), MCP sunucusu ve testler bu dosyayı ortak kullanır.
 * DOM'a ve ağa dokunmaz: girdi alır, sonuç döndürür. Tarayıcıda `Sirdas`, Node'da `require('./core.js')`.
 *
 * Bölümler:
 *  1. Metin yardımcıları      6. Tablo maskeleme (maskBook)
 *  2. Doğrulayıcılar          7. Geri açma (restoreText, restoreValue)
 *  3. Otomatik tespit         8. Şablonlar (profiller)
 *  4. Anahtar ve defter       9. Şifreleme
 *  5. Sayı ve tarih          10. Tablo okuma yardımcıları
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Sirdas = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = '1.3.0';

  /* ---------------- 1. Metin yardımcıları ---------------- */
  const tl = s => String(s).toLocaleLowerCase('tr');
  const clean = s => tl(s).replace(/\s+/g, ' ').trim();
  const digits = s => String(s).replace(/\D/g, '');
  const normValue = s => String(s).replace(/\s+/g, ' ').trim();
  const normHeader = h => clean(h).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const L = '(?<![\\p{L}\\p{N}])', R = '(?![\\p{L}\\p{N}])';
  const CAP = '(?:\\p{Lu}\\p{Ll}+|\\p{Lu}{2,})';
  const TRMAP = { 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'I': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U', 'Â': 'A', 'Î': 'I', 'Û': 'U' };

  /** Etiket adı: "Maliyet (TL)" → "MALIYET_TL". Etiket yalnızca A-Z, 0-9 ve _ içerir. */
  function slug(s) {
    let t = String(s).toLocaleUpperCase('tr').replace(/[ÇĞİÖŞÜÂÎÛ]/g, c => TRMAP[c])
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24).replace(/_+$/, '');
    if (/^\d/.test(t)) t = 'S_' + t;
    return t;
  }
  /** 0 → A, 25 → Z, 26 → AA */
  function colName(c) { let n = c + 1, s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; } return s; }

  /* ---------------- 1b. Gizlenen değeri her yazılışıyla bulma ----------------
   * Tek ilke: seçilen bir değer çıktıda başka bir yazılışla kalabilir (BLUE BRIDGE, yıldırım inşaat, Mavi Köprünün,
   * 45.250 TL, 2 Mart 2026). Kesin eşleşme ("sure") gizlenir; belirsiz olan ("yakın": 2 harfli ad, küçük sayı, adın bir
   * parçası) kendiliğinden gizlenmez ama kontrol adımında yeriyle listelenir. Hiçbiri sessizce geçilmez.
   */
  const SKIPMARK = /[\p{M}­​-‍⁠﻿]/gu;
  const FOLD = new Map();
  const lowCh = c => (c === 'I' || c === 'İ' || c === 'ı' ? 'i' : c.toLowerCase().length === 1 ? c.toLowerCase() : c);
  /** Tek harfi karşılaştırma biçimine çevirir: küçük harf, i/ı/I/İ aynı, aksan yok. Uzunluk değişmez, konumlar kaymaz. */
  function foldCh(c) {
    let o = FOLD.get(c);
    if (o === undefined) { const l = lowCh(c), d = l.normalize('NFD'); o = d.length > 1 && /^\p{M}+$/u.test(d.slice(1)) ? d[0] : l; FOLD.set(c, o); }
    return o;
  }
  const foldText = s => String(s).replace(/[^\x00-@[-`{-\x7fa-z]/g, foldCh);
  /** Aksanı koruyan, yalnız büyük/küçük harf ve i/ı farkını silen biçim: "kuş" ile "kus" ayrımı için. */
  const caseText = s => String(s).replace(/[^\x00-@[-`{-\x7fa-z]/g, lowCh).replace(/\s+/g, ' ');
  /** Harf harf aynı mı? "BRIDGE" ile "Bridge" aynıdır; "kız" ile "kiz" ayrı değerdir. */
  function sameWriting(a, b) {
    a = normValue(a); b = normValue(b); if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (tl(a[i]) !== tl(b[i]) && !((a[i] === 'I' || b[i] === 'I') && lowCh(a[i]) === 'i' && lowCh(b[i]) === 'i')) return false;
    return true;
  }
  const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}­​-‍⁠﻿]*/gu;
  const wordsOf = f => { const o = []; for (const m of f.matchAll(WORD)) o.push({ a: m.index, b: m.index + m[0].length, w: m[0].replace(SKIPMARK, '') }); return o; };
  // Kesme işaretsiz yazılmış ekler (katlanmış harflerle: ı→i, ü→u, ğ→g). Çekim ekleri kesin, türetme ekleri belirsiz sayılır.
  const SFX = /^(?=.)(?:l[ae]r)?(?:[iu]m[iu]z|[iu]n[iu]z|m[iu]z|n[iu]z|s[iu])?(?:n?[dt][ae](?:n|ki(?:l[ae]r)?(?:n?[iu]n?)?)?|n?[iu]n|[yn]?[iu]|[yn]?[ae]|y?l[ae])?(?:[dt][iu]r|y?[dt][iu]|y?s[ae])?$/;
  const SFX_AYRI = /^(?:l[iu](?:l[ae]r)?|s[iu]z|c[iu]|l[iu]k|[cs][ae]|e?s|[iu]m)(?:n?[dt][ae]n?|n?[iu]n|[yn]?[iuae])?$/;
  const LEGAL = new Set('a s as ltd sti san tic ve limited sirketi anonim sanayi ticaret pazarlama holding inc llc llp gmbh ag corp corporation co company plc bv nv sa srl spa'.split(' '));
  const SOFT = /^(?:\s+|[-_‐-―/.·]|\s[-‐-―/]\s)$/;
  const LINK = /[\s_\u2010-\u2015-]/g; // "C++ Ekibi" ile "C++-Ekibi" arasındaki fark yalnız bunlardır
  const CUR = 'TL|TRY|USD|EUR|GBP|lira|[₺$€£]';
  const CUR_PRE = new RegExp('(?:[₺$€£]|(?<!\\p{L})(?:TL|TRY|USD|EUR|GBP|lira))\\s?[-−]?$', 'iu'), CUR_POST = new RegExp(`^\\s?(?:${CUR})(?!\\p{L})`, 'iu');
  const NOT_LETTER_NUM = new RegExp(`(?:${CUR}|bin|milyon|milyar|million|billion|thousand|mn|mr)`, 'giu');
  const MULT = { bin: 1e3, k: 1e3, thousand: 1e3, milyon: 1e6, mn: 1e6, m: 1e6, million: 1e6, milyar: 1e9, mr: 1e9, b: 1e9, billion: 1e9, bn: 1e9 };
  const MULT_RE = /^\s?(bin|milyon|milyar|million|billion|thousand|mn|mr|bn|k|m|b)(?![\p{L}\p{N}])/iu;
  const canonNum = n => String(Number(Math.abs(n).toPrecision(12)));
  /** Bir sayı yazımının olası değerleri: "412.345" hem 412345 hem 412,345 olabilir. */
  function numReadings(body) {
    const s = body.replace(/[   '’]/g, '');
    if (/^\d+$/.test(s)) return [Number(s)];
    const seps = s.match(/[.,]/g), last = seps[seps.length - 1], out = [];
    if (/^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(s)) out.push(Number(s.replace(/[.,]/g, '')));
    if (seps.filter(x => x === last).length === 1) { const i = s.lastIndexOf(last); out.push(Number(s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1))); }
    return out;
  }
  const NUM_RE = /(?<![\d.,])(?:\d{1,3}(?:[   '’]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)*)/g;
  /** Metindeki sayılar: [{ index, text, ns:[olası değer], cur, odd }] (odd: kodun, tarihin ya da yüzdenin parçası olabilir) */
  function numbersIn(str) {
    const out = [];
    const push = (a, body) => {
      if (/^0\d/.test(body)) return;
      let b = a + body.length; const ns = numReadings(body); if (!ns.length) return;
      const pre = str.slice(Math.max(0, a - 7), a), rest = str.slice(b, b + 12), mu = rest.match(MULT_RE);
      const len = mu ? body.length + mu[0].length : body.length, after = mu ? str.slice(b + mu[0].length, b + mu[0].length + 6) : rest;
      const cur = CUR_PRE.test(pre) || CUR_POST.test(after);
      const odd = (/[\p{L}\p{N}]$/u.test(pre) && !cur) || /[\p{L}\p{N}][-/._#]$/u.test(pre) || /^[-/._#:][\p{L}\p{N}]/u.test(after) || /%\s?$/.test(pre) || /^\s?%/.test(after);
      if (mu) out.push({ index: a, text: str.slice(a, a + len), ns: ns.map(n => n * MULT[mu[1].toLowerCase()]), cur: true, odd: false });
      out.push({ index: a, text: body, ns, cur, odd });
    };
    for (const m of str.matchAll(NUM_RE)) {
      push(m.index, m[0]);
      if (/[   '’]/.test(m[0])) for (const x of m[0].matchAll(/\d+(?:[.,]\d+)?/g)) push(m.index + x.index, x[0]);
    }
    return out;
  }
  const MON = new Map();
  'ocak subat mart nisan mayis haziran temmuz agustos eylul ekim kasim aralik'.split(' ').forEach((x, i) => { MON.set(x, i + 1); MON.set(x.slice(0, 3), i + 1); });
  'january february march april may june july august september october november december'.split(' ').forEach((x, i) => { MON.set(x, i + 1); MON.set(x.slice(0, 3), i + 1); });
  MON.set('sept', 9);
  const MON_SRC = [...MON.keys()].sort((a, b) => b.length - a.length).join('|');
  const DATE_ANY = new RegExp(`(?<![\\d.,/-])(?:(\\d{4})([./-])(\\d{1,2})\\2(\\d{1,2})|(\\d{1,2})([./-]|\\s[./-]\\s)(\\d{1,2})\\6(\\d{4}|\\d{2})|(\\d{1,2})(?:st|nd|rd|th)?[\\s._-]{0,2}(${MON_SRC})\\.?[,\\s._-]{0,2}(\\d{4}|\\d{2})|(?<![\\p{L}])(${MON_SRC})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4}))(?!\\d|[./-]\\d)`, 'gu');
  const dayKey = (y, m, d) => `${y}-${m}-${d}`;
  const fullYear = y => (y.length === 2 ? 2000 + +y : +y);
  /** Metindeki tarihler, her yaygın yazılışla: [{ index, text, days:['2026-3-2'] }]. 03/04/2026 iki okumayı da verir. */
  function datesIn(str, folded) {
    const out = [];
    for (const m of (folded || foldText(str)).matchAll(DATE_ANY)) {
      const days = []; const add = (y, mo, d) => { if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) days.push(dayKey(y, mo, d)); };
      if (m[1]) add(+m[1], +m[3], +m[4]);
      else if (m[5]) { const y = fullYear(m[8]); add(y, +m[7], +m[5]); if (m[6].trim() === '/') add(y, +m[5], +m[7]); }
      else if (m[9]) add(fullYear(m[11]), MON.get(m[10]), +m[9]);
      else add(+m[14], MON.get(m[12]), +m[13]);
      if (days.length) out.push({ index: m.index, text: str.slice(m.index, m.index + m[0].length), days });
    }
    return out;
  }
  const escLit = s => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  const isDate = v => v instanceof Date && !isNaN(v);

  /**
   * Gizlenen değerleri arayan bulucu. items: [{ v, label, key?, raw?, force?, known? }]
   *  raw: Excel'deki ham sayı ya da tarih · force: kullanıcı elle ekledi, ne kadar kısa olsa da gizlenir
   *  known: önceki dosyalardan gelen anahtar değeri; yalnız kesin eşleşirse sayılır
   * find(str) → [{ index, text, item, sure, kind }] (sıralı, çakışmaz) · findRaw(sayı|tarih) → { item, sure, kind } | null
   */
  function makeFinder(items) {
    const root = { k: new Map(), t: null }, nums = new Map(), days = new Map(), runs = new Map();
    let size = 0;
    const put = (ws, seps, o) => { let n = root; for (const w of ws) { let x = n.k.get(w); if (!x) n.k.set(w, x = { k: new Map(), t: null }); n = x; } n.t = n.t || [];
      // Aynı ilk sözcüğü paylaşan binlerce firma ("Firma 1 … A.Ş.") tek düğümde birikmesin: ad parçası için bir temsilci yeter.
      const id = o.kind + (o.cap ? 'c' : '') + (o.variant ? 'v' : o.cs + o.pre + o.post) + seps.join('|'); if (n.ids && n.ids.has(id)) return; (n.ids = n.ids || new Set()).add(id);
      n.t.push(Object.assign(o, { seps, n: ws.length })); size++; };
    const addNum = (n, it) => {
      if (!isFinite(n) || n === 0) return;
      const a = Math.abs(n), set = (x, own) => { const k = canonNum(x); const e = nums.get(k); if (!e || (own && !e.own)) nums.set(k, { item: it, own }); };
      set(a, true); if (a >= 1000) for (const d of [0, 1, 2]) set(Math.round(a * 10 ** d) / 10 ** d, false);
    };
    for (const it of items) {
      const v = normValue(it.v); if (!/[\p{L}\p{N}]/u.test(v)) continue;
      const it2 = Object.assign(it, { v, key: it.key || 'V|' + clean(v) }); // aynı nesne: etiketi sonradan konabilir
      if (isDate(it.raw)) { days.set(dayKey(it.raw.getFullYear(), it.raw.getMonth() + 1, it.raw.getDate()), it2); continue; }
      const dt = datesIn(v); if (dt.length === 1 && /^[T\s]*[\d:.+Z-]*$/.test(v.replace(dt[0].text, ''))) { for (const d of dt[0].days) if (!days.has(d)) days.set(d, it2); continue; }
      const f = foldText(v), ws = wordsOf(f), letters = /\p{L}/u.test(v), code = /^\d+$/.test(v);
      let isNum = true;
      if (typeof it.raw === 'number') addNum(it.raw, it2);
      else if (parseNumber(v) && !/^0\d|%/.test(v) && !/\p{L}/u.test(v.replace(NOT_LETTER_NUM, ''))) for (const x of numbersIn(v).slice(0, 1)) for (const n of x.ns) addNum(n, it2);
      else isNum = false;
      if (!letters && !code && isNum) continue; // "30:00", "0532 123 45 67", "2026/145" sözcük gibi aranır
      const seps = ws.slice(1).map((w, i) => f.slice(ws[i].b, w.a).replace(/\s+/g, ' ')), key = ws.map(w => w.w);
      const base = { item: it2, pre: f.slice(0, ws[0].a), post: f.slice(ws[ws.length - 1].b), cs: caseText(v.slice(ws[0].a, ws[ws.length - 1].b)), len: v.length, letters };
      const sure = !!it.force || (letters ? [...v].length >= 3 : v.replace(/\D/g, '').length >= (code ? 4 : 5));
      put(key, seps, Object.assign({}, base, { sure, kind: 'short' }));
      const joined = key.join('');
      if (/^(?:[a-z]{2})?\d{7,}$/.test(joined)) { runs.set(joined, it2); if (/^\d{10,13}$/.test(joined)) runs.set('T' + joined.slice(-10), it2); } // telefon, IBAN, uzun no: "0532 123 45 67" = "05321234567" = "+90 532 …"
      if (!letters) continue;
      if (key.length > 1) put([joined], [], Object.assign({}, base, { sure: sure && joined.length >= 6, kind: 'short', variant: true }));
      // "Yıldırım İnşaat A.Ş." → "yıldırım inşaat" (aynı firma); tek sözcüğe inerse ("Yıldırım") belirsizdir.
      let n = key.length; while (n > 1 && LEGAL.has(key[n - 1])) n--;
      if (n < key.length) {
        const core = Object.assign({}, base, { pre: '', post: '', variant: true });
        if (n > 1) put(key.slice(0, n), seps.slice(0, n - 1), Object.assign({}, core, { sure: true, kind: 'name' }));
        if (key[0].length >= 4) put(key.slice(0, 1), [], Object.assign({}, core, { sure: false, kind: 'name', cap: n > 1 }));
      }
    }
    const year = n => Number.isInteger(n) && n >= 1900 && n <= 2099;
    const numHit = (ns, cur, odd) => {
      for (const n of ns) {
        const e = nums.get(canonNum(n)); if (!e) continue;
        const a = Math.abs(n), long = a >= 1000 || String(a).replace('.', '').replace(/^0+/, '').length >= 4;
        const sure = e.item.force || (!odd && ((cur && a >= 10) || (long && !year(a))));
        if (!sure && e.item.known) continue;
        return { item: e.item, sure, kind: 'number' };
      }
      return null;
    };
    /** Rakam grupları birleştirilerek aranır: gruplama, parantez ve ülke kodu farkı değeri gizlemez. */
    function findRuns(str, f, out) {
      const gs = [...f.matchAll(/(?<![\p{L}\p{N}])(?:[a-z]{2}(?=\d))?\d+/gu)].map(m => ({ a: m.index, b: m.index + m[0].length, w: m[0] }));
      for (let i = 0; i < gs.length; i++) for (let j = i, w = ''; j < gs.length && j < i + 10; j++) {
        if (j > i && !/^[ \t\u00a0.()/-]{1,3}$/.test(f.slice(gs[j - 1].b, gs[j].a))) break;
        w += gs[j].w; if (w.length > 40) break;
        const it = runs.get(w) || (/^\d{10,13}$/.test(w) && runs.get('T' + w.slice(-10)));
        if (it) { out.push({ index: gs[i].a, text: str.slice(gs[i].a, gs[j].b), item: it, sure: true, kind: 'number' }); break; }
      }
    }
    const dayHit = ds => { for (const d of ds) if (days.has(d)) return { item: days.get(d), sure: true, kind: 'date' }; return null; };
    function findWords(str, f, out) {
      const ws = wordsOf(f);
      for (let i = 0; i < ws.length; i++) {
        let node = root, best = null;
        const consider = (t, j, cut, sfx) => {
          for (const x of t) {
            let soft = false, bad = false;
            for (let q = 0; q < x.seps.length && !bad; q++) { const st = f.slice(ws[i + q].b, ws[i + q + 1].a).replace(/\s+/g, ' '); if (st === x.seps[q]) continue; const h1 = st.replace(LINK, ''), h2 = x.seps[q].replace(LINK, ''); if (h1 ? h1 === h2 : !h2 && SOFT.test(st) && SOFT.test(x.seps[q])) soft = true; else bad = true; }
            if (bad) continue;
            let a = ws[i].a, b = cut == null ? ws[j].b : ws[j].a + cut;
            let sure = x.sure, kind = x.kind;
            const cs = caseText(str.slice(a, b)).replace(SKIPMARK, '');
            if (x.cap && !/\p{Lu}/u.test(str[a])) continue;
            if (!x.variant && cs !== x.cs.replace(SKIPMARK, '') && x.n < 2 && x.len < 5 && !soft) { sure = false; kind = 'spell'; }
            if (soft && x.len < 6) { sure = false; kind = 'spell'; }
            if (sfx) { if (!x.letters || (x.n < 2 && cut < 4 && (cut < 2 || !/\p{Lu}/u.test(str[a])))) continue; if (sfx === 2 || (x.n < 2 && cut < 4)) { sure = false; kind = 'suffix'; } if (!sure && kind !== 'suffix') continue; }
            if (x.item.force && !sfx && x.kind !== 'name') sure = true;
            if (!sure && x.item.known) continue;
            if (x.pre && f.slice(a - x.pre.length, a) === x.pre) a -= x.pre.length;
            if (x.post && !sfx && f.slice(b, b + x.post.length) === x.post) b += x.post.length;
            const m = { index: a, text: str.slice(a, b), item: x.item, sure, kind, word: sfx ? str.slice(a, ws[j].b) : undefined };
            if (!best || (m.sure && !best.sure) || (m.sure === best.sure && m.text.length > best.text.length)) best = m;
          }
        };
        for (let j = i; j < ws.length; j++) {
          const w = ws[j].w, raw = ws[j].b - ws[j].a === w.length;
          if (raw) for (let cut = w.length - 1; cut >= 1 && w.length - cut <= 12; cut--) {
            const n2 = node.k.get(w.slice(0, cut)); if (!n2 || !n2.t) continue;
            const s = w.slice(cut), cls = SFX.test(s) ? 1 : SFX_AYRI.test(s) ? 2 : 0; if (cls) consider(n2.t, j, cut, cls);
          }
          const next = node.k.get(w); if (!next) break;
          if (next.t) consider(next.t, j, null, 0);
          node = next;
        }
        if (best) out.push(best);
      }
    }
    return {
      size: size + nums.size + days.size, items,
      find(str) {
        str = String(str); if (!this.size || !/[\p{L}\p{N}]/u.test(str)) return [];
        const f = foldText(str), out = [], skip = [];
        if (str.includes('[')) for (const m of str.matchAll(TOKEN_IN_TEXT)) skip.push([m.index, m.index + m[0].length]);
        if (size) findWords(str, f, out);
        if (runs.size && /\d/.test(str)) findRuns(str, f, out);
        if (/\d/.test(str) && (days.size || nums.size)) {
          const ds = datesIn(str, f);
          if (days.size) for (const d of ds) { const h = dayHit(d.days); if (h) out.push({ index: d.index, text: d.text, ...h }); }
          if (nums.size) for (const n of numbersIn(str)) { if (ds.some(d => n.index >= d.index && n.index < d.index + d.text.length)) continue; const h = numHit(n.ns, n.cur, n.odd); if (h) out.push({ index: n.index, text: n.text, ...h }); }
        }
        if (!out.length) return out;
        const free = out.filter(m => !skip.some(([a, b]) => m.index < b && m.index + m.text.length > a));
        const pick = (list, taken) => { let last = -1, p = 0; return list.sort((x, y) => x.index - y.index || y.text.length - x.text.length).filter(m => { const e = m.index + m.text.length; while (p < taken.length && taken[p].index + taken[p].text.length <= m.index) p++; if (m.index < last || (p < taken.length && taken[p].index < e)) return false; last = e; return true; }); };
        const sure = pick(free.filter(m => m.sure), []), near = pick(free.filter(m => !m.sure), sure);
        return sure.concat(near).sort((x, y) => x.index - y.index);
      },
      findRaw(v) {
        if (isDate(v)) return dayHit([dayKey(v.getFullYear(), v.getMonth() + 1, v.getDate())]);
        return typeof v === 'number' ? numHit([v], false, false) : null;
      }
    };
  }

  /* ---------------- 2. Doğrulayıcılar ---------------- */
  function validTCKN(s) {
    if (!/^[1-9]\d{10}$/.test(s)) return false;
    const d = [...s].map(Number);
    const odd = d[0] + d[2] + d[4] + d[6] + d[8], even = d[1] + d[3] + d[5] + d[7];
    return ((odd * 7 - even) % 10 + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
  }
  function validVKN(s) {
    if (!/^\d{10}$/.test(s)) return false;
    let sum = 0;
    for (let i = 0; i < 9; i++) { const t = (+s[i] + 9 - i) % 10; sum += t === 0 ? 0 : ((t * 2 ** (9 - i)) % 9 || 9); }
    return (10 - sum % 10) % 10 === +s[9];
  }
  function luhn(s) { let sum = 0, alt = false; for (let i = s.length - 1; i >= 0; i--) { let n = +s[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; } return sum % 10 === 0; }
  function validIBAN(raw) {
    const s = raw.replace(/\s/g, '').toUpperCase(), r = s.slice(4) + s.slice(0, 4); let m = 0;
    for (const c of r) { const v = c >= 'A' ? String(c.charCodeAt(0) - 55) : c; for (const x of v) m = (m * 10 + +x) % 97; }
    return m === 1;
  }

  /* ---------------- 3. Otomatik tespit (kişisel veri) ---------------- */
  const CATS = [
    ['AD', 1], ['TCKN', 1], ['VKN', 1], ['IBAN', 1], ['KART', 1], ['EPOSTA', 1], ['TEL', 1], ['ADRES', 1],
    ['FIRMA', 1], ['PLAKA', 1], ['IP', 1], ['TARIH', 0], ['TUTAR', 0]
  ];
  const DEFAULT_CATS = CATS.filter(c => c[1]).map(c => c[0]);
  const NAMES = new Set(`ahmet mehmet mustafa ali hüseyin hasan ibrahim ismail osman yusuf murat ömer ramazan emre burak kemal halil süleyman abdullah mahmut recep salih fatih kadir enes serkan oğuz tolga cem caner volkan sinan erdem gökhan hakan tuncay kerem berk berkay mert ege arda alp baran batuhan furkan yasin eren uğur taner tarık levent selim kaan koray orhan adem bekir yunus nihat serdar sedat ercan erkan engin bülent cengiz ferhat vedat zeki fikret tahir rıza nuri
ayşe fatma emine hatice zeynep elif meryem şerife zehra hanife merve özlem esra yasemin leyla büşra kübra derya sibel gamze tuğba aslı ebru pınar selin ceren dilara ece melis irem seda sevda songül gülşen filiz nurcan nazan melek rabia sema hülya canan aylin aysel berna burcu ceyda demet duygu feride funda gizem gonca hande ilknur ipek lale neslihan nilgün nihan öznur rana seher tülay yeliz zerrin`.split(/\s+/));
  const AMBIG = new Set('can deniz umut barış yıldız güneş bahar gül su ay yaz kaya demir aslan arslan toprak ırmak onur sevgi nur sultan şahin yavuz metin'.split(' '));
  const STOP = new Set('mah mahallesi cad caddesi sok sokak sokağı bulvarı apt apartmanı bey hanım efendi bankası bank üniversitesi hastanesi holding şirketi lojistik teknoloji yazılım sigorta ticaret sanayi yetkili ilgili müşterimiz müdürüm müdür hocam ad soyad adı soyadı telefon şehir adres tarih türkiye istanbul ankara izmir'.split(' '));
  // Adresin bittiğini gösteren etiket sözcükleri ve ilk harfi büyük yazılan iller, büyük ilçeler.
  const NOTADDR = 'Maliyet|Tutar|Toplam|Bakiye|Ücret|Fiyat|Plaka|Tel|Telefon|Gsm|Cep|Faks|Fatura|Sipariş|Vergi|Tarih|Teslim|Teslimat|Not|Müşteri|Yetkili|İlgili|Mail|IBAN|Hesap|Durum';
  const CITY = 'Adana|Adıyaman|Afyonkarahisar|Ağrı|Aksaray|Amasya|Ankara|Antalya|Ardahan|Artvin|Aydın|Balıkesir|Bartın|Batman|Bayburt|Bilecik|Bingöl|Bitlis|Bolu|Burdur|Bursa|Çanakkale|Çankırı|Çorum|Denizli|Diyarbakır|Düzce|Edirne|Elazığ|Erzincan|Erzurum|Eskişehir|Gaziantep|Giresun|Gümüşhane|Hakkâri|Hatay|Iğdır|Isparta|İstanbul|İzmir|Kahramanmaraş|Karabük|Karaman|Kars|Kastamonu|Kayseri|Kilis|Kırıkkale|Kırklareli|Kırşehir|Kocaeli|Konya|Kütahya|Malatya|Manisa|Mardin|Mersin|Muğla|Muş|Nevşehir|Niğde|Ordu|Osmaniye|Rize|Sakarya|Samsun|Siirt|Sinop|Sivas|Şanlıurfa|Şırnak|Tekirdağ|Tokat|Trabzon|Tunceli|Uşak|Van|Yalova|Yozgat|Zonguldak|Kadıköy|Beşiktaş|Şişli|Üsküdar|Ümraniye|Pendik|Kartal|Maltepe|Ataşehir|Bakırköy|Beylikdüzü|Esenyurt|Küçükçekmece|Büyükçekmece|Başakşehir|Bağcılar|Fatih|Beyoğlu|Sarıyer|Tuzla|Sancaktepe|Çekmeköy|Çankaya|Keçiören|Yenimahalle|Mamak|Etimesgut|Sincan|Bornova|Konak|Karşıyaka|Buca|Çiğli|Bayraklı|Nilüfer|Osmangazi|Yıldırım|Gebze|İzmit|Çorlu|Tepebaşı|Odunpazarı|Muratpaşa|Kepez|Seyhan|Çukurova|Selçuklu|Meram|Şehitkamil|Şahinbey';
  const COLS = {
    AD: 'ad|adı|isim|soyad|soyadı|ad soyad|adı soyadı|adsoyad|müşteri|müşteri adı|çalışan|çalışan adı|personel|personel adı|hasta|hasta adı|yetkili|kişi|alıcı|gönderen|sorumlu|name|full name',
    TCKN: 'tc|t c|tckn|tc no|tc kimlik|tc kimlik no|kimlik no|tc kimlik numarası',
    VKN: 'vkn|vergi no|vergi numarası', IBAN: 'iban|iban no',
    TEL: 'telefon|tel|gsm|cep|cep telefonu|telefon no|phone',
    EPOSTA: 'e posta|eposta|email|e mail|mail', ADRES: 'adres|açık adres|teslimat adresi|fatura adresi|address',
    FIRMA: 'firma|firma adı|şirket|şirket adı|tedarikçi|company', PLAKA: 'plaka|araç plakası',
    TUTAR: 'maaş|ücret|gelir|salary'
  };
  const COL_MAP = new Map();
  for (const c in COLS) COLS[c].split('|').forEach(h => COL_MAP.set(h, c));

  /** Başlığa bakarak kişisel veri sütunu önerir: { sütunNo: 'AD' } */
  function suggestColumns(headerRow, cats) {
    const on = new Set(cats || DEFAULT_CATS), out = {};
    (headerRow || []).forEach((h, c) => { const cat = COL_MAP.get(normHeader(h)); if (cat && on.has(cat)) out[c] = cat; });
    return out;
  }

  function splitCells(line, d) {
    const out = []; let start = 0, q = false;
    for (let i = 0; i <= line.length; i++) {
      if (i === line.length || (line[i] === d && !q)) { out.push({ a: start, b: i, t: line.slice(start, i) }); start = i + 1; }
      else if (line[i] === '"') q = !q;
    }
    return out;
  }

  function tableCandidates(text, add, on) {
    let pos = 0, block = [];
    const flush = () => {
      if (block.length >= 2) {
        const head = block[0].s;
        const delim = ['\t', ';', '|', ','].map(d => [d, splitCells(head, d).length]).sort((a, b) => b[1] - a[1])[0];
        if (delim[1] >= 2) {
          const cols = splitCells(head, delim[0]).map(c => COL_MAP.get(normHeader(c.t.replace(/["']/g, ''))) || null);
          if (cols.some(Boolean)) for (const row of block.slice(1)) {
            for (const [i, c] of splitCells(row.s, delim[0]).entries()) {
              if (!cols[i] || !on(cols[i])) continue;
              let a = c.a, b = c.b;
              while (a < b && /[\s"]/.test(row.s[a])) a++;
              while (b > a && /[\s"]/.test(row.s[b - 1])) b--;
              if (b > a) add(10, cols[i], row.o + a, row.o + b);
            }
          }
        }
      }
      block = [];
    };
    for (const line of text.split('\n')) {
      if (line.trim() === '') flush(); else block.push({ s: line.replace(/\r$/, ''), o: pos });
      pos += line.length + 1;
    }
    flush();
  }

  /**
   * Metindeki gizlenecek parçaların adaylarını bulur.
   * ctx: { auto, cats:Set, manual:[{term,label}], known:[entry], fullNames:[ad soyad] }
   */
  function findCandidates(text, ctx) {
    const cands = [];
    const add = (prio, cat, a, b, extra) => cands.push({ prio, cat, a, b, value: text.slice(a, b), ...extra });
    const scan = (re, fn) => { for (const m of text.matchAll(re)) fn(m); };
    const on = c => ctx.cats.has(c);

    // Elle eklenen ifadeler ve anahtardaki değerler: kesin eşleşen gizlenir, belirsiz olan cands.near ile kontrole düşer.
    cands.near = [];
    const search = (finder, prio) => { for (const m of finder.find(text)) if (m.sure) add(m.item.force ? 0 : prio, m.item.label, m.index, m.index + m.text.length, { entity: m }); else cands.near.push(m); };
    search(ctx.finder, 1);
    if (!ctx.auto) return cands;

    tableCandidates(text, add, on);
    if (on('IBAN')) scan(/(?<![A-Za-z0-9])TR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}(?!\d)|(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,6}(?:\s?[A-Z0-9]{1,3})?(?![A-Za-z0-9])/g, m => { if (m[0].startsWith('TR') || validIBAN(m[0])) add(20, 'IBAN', m.index, m.index + m[0].length); });
    if (on('EPOSTA')) scan(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, m => add(21, 'EPOSTA', m.index, m.index + m[0].length));
    if (on('KART')) scan(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, m => { const d = digits(m[0]); if (d.length >= 13 && d.length <= 19 && luhn(d)) add(22, 'KART', m.index, m.index + m[0].length); });
    if (on('TCKN')) scan(/(?<!\d)\d{11}(?!\d)/g, m => { if (validTCKN(m[0])) add(23, 'TCKN', m.index, m.index + 11); });
    if (on('VKN')) scan(/(?:vergi(?:\s+(?:no|numarası|kimlik))*|vkn)\s*[:.]?\s*(\d{10})(?!\d)/giu, m => { if (validVKN(m[1])) { const a = m.index + m[0].length - 10; add(24, 'VKN', a, a + 10); } });
    if (on('TEL')) scan(/(?<!\d)(?:(?:\+?90[\s.-]?|0)?\(?5\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}|(?:\+?90[\s.-]?|0)\(?[234]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2})(?!\d)/g, m => add(25, 'TEL', m.index, m.index + m[0].length));
    // Ülke kodlu yabancı numara: "+1 415 555 2671", "0044 20 7946 0958". Para birimi ya da yüzde gelen sayı telefon değildir.
    if (on('TEL')) scan(/(?<![\p{L}\p{N}+])(?:\+[1-9]|00[1-9]\d{0,2}[ .-])(?:[ \t\u00a0.()/-]{0,2}\d){7,14}(?!\d)(?!\s?(?:TL|TRY|USD|EUR|GBP|[₺$€£%]))/gu, m => add(25, 'TEL', m.index, m.index + m[0].length));
    if (on('IP')) scan(/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g, m => add(26, 'IP', m.index, m.index + m[0].length));
    if (on('ADRES')) {
      const unit = '(?:Mah(?:allesi)?\\.?|Cad(?:desi)?\\.?|Sok(?:ak|ağı)?\\.?|Sk\\.|Bulvarı|Blv\\.)';
      // "1203. Sokak" gibi numaralı sokak ve cadde tek parça sayılır (Türkçe ölçüm seti, Aralık 2026).
      // Adres, adres parçası olmayan ilk sözcükte biter: "Mah. Maliyet 1250 TL" içindeki tutar ve alt satırdaki "Plaka:" yutulmaz.
      const word = `(?!(?:${CUR})(?!\\p{L}))(?!(?:${NOTADDR})(?!\\p{L}))\\p{Lu}\\p{L}*`, end = '(?=[ \\t]*(?:[.,;)/\\r\\n]|$))';
      const strong = `(?:\\d+\\.\\s*${unit}|(?:${word}[ \\t]+){0,3}${unit}|Apt\\.?|No\\s*[:.]?\\s*\\d+[A-Za-z]?(?:\\/\\d+)?|D(?:aire)?\\s*[:.]?\\s*\\d+|Kat\\s*[:.]?\\s*\\d+|${word}[ \\t]*/[ \\t]*${word}(?![ \\t]*:)|\\d{5}(?=[ \\t,/-]+${word}(?![ \\t]*:)))`;
      const num = `\\d{1,4}(?:\\/\\d{1,4})?[A-Z]?(?!\\d|\\p{L}|[.,]\\d)(?:${end}|(?=[ \\t]+${word}(?![ \\t]*:)))`;
      const piece = `(?:${strong}|(?:${CITY})(?!\\p{L})(?![ \\t]*:)|${word}${end}|\\d{5}${end}|${num})`;
      scan(new RegExp(`${L}(?:\\p{Lu}[\\p{L}\\d]*[ \\t]+){1,3}${unit}${R}(?:(?:[ \\t,/-]+${piece})|[ \\t,]*\\r?\\n[ \\t]*${strong})*`, 'gu'), m => add(30, 'ADRES', m.index, m.index + m[0].trimEnd().length));
    }
    if (on('FIRMA')) scan(new RegExp(`${L}(?:\\p{Lu}[\\p{L}&'’.-]*\\s+(?:ve\\s+)?){1,5}(?:A\\.?Ş\\.?|Ltd\\.?\\s*Şti\\.?|Limited\\s+Şirketi|Anonim\\s+Şirketi|Holding)${R}`, 'gu'), m => add(31, 'FIRMA', m.index, m.index + m[0].length));
    if (on('PLAKA')) scan(/(?<![\p{L}\p{N}])(0[1-9]|[1-7]\d|8[01])\s?([A-PR-VYZ]{1,3})\s?(\d{2,4})(?![\p{L}\p{N}])/gu, m => { if (!/^(TL|KG|GB|MB|KM|CM|MM|LT|ADET)$/.test(m[2]) || (m[2] === 'KM' && m[3].length >= 3)) add(32, 'PLAKA', m.index, m.index + m[0].length); });
    // KM birim de olabilir ("34 KM 12"); iki harfli plakada 3–4 hane geçerli olduğu için "35 KM 828" plaka sayılır.
    if (on('TARIH')) for (const d of datesIn(text)) if (!/\p{L}\D*\d{2}$/u.test(d.text)) add(50, 'TARIH', d.index, d.index + d.text.length);
    if (on('TUTAR')) for (const n of numbersIn(text)) {
      if (!n.cur) continue;
      // Para birimi ve "bin/milyon" tutarın parçasıdır: "45 bin TL", "USD 1,200.00", "₺3.500" bütün olarak gizlenir.
      let a = n.index, b = n.index + n.text.length;
      const pre = text.slice(Math.max(0, a - 7), a).match(CUR_PRE), mu = text.slice(b, b + 12).match(MULT_RE);
      if (pre) a -= pre[0].length;
      if (mu) b += mu[0].length;
      const post = text.slice(b, b + 6).match(CUR_POST); if (post) b += post[0].length;
      if (pre || post) add(51, 'TUTAR', a, b);
      else cands.near.push({ index: n.index, text: n.text, item: { v: n.text, label: 'TUTAR' }, sure: false, kind: 'amount' });
    }

    if (on('AD')) {
      const fulls = [];
      const name = (a, value, isFull) => { add(isFull ? 40 : 42, 'AD', a, a + value.length); if (isFull) fulls.push(value); };
      const words = s => s.split(/\s+/);
      const trimStop = s => { const keep = []; for (const x of words(s)) { if (STOP.has(tl(x))) break; keep.push(x); } return keep.join(' '); };
      const labelRe = new RegExp(`(?:${L}(?:Sayın|Sn\\.|Dr\\.|Av\\.|Prof\\.|Doç\\.|Uzm\\.|Op\\.)\\s+|${L}(?:Ad(?:ı)?\\s*(?:ve\\s*)?Soyad(?:ı)?|İsim|Müşteri|Hasta|Danışan|Çalışan|Personel|Yetkili|Gönderen|Alıcı|Kişi|Sorumlu)\\s*:\\s*)(${CAP}(?:[ \\t]+${CAP}){0,2})`, 'gu');
      scan(labelRe, m => { const v = trimStop(m[1]); if (v) name(m.index + m[0].length - m[1].length, v, v.includes(' ')); });
      scan(new RegExp(`${L}${CAP}(?:[ \\t]+${CAP}){0,5}`, 'gu'), m => {
        const w = words(m[0]); let off = m.index, i = 0;
        const skipSpace = () => { off += text.slice(off).match(/^[ \t]*/)[0].length; };
        while (i < w.length) {
          const lw = tl(w[i]);
          if (NAMES.has(lw) || AMBIG.has(lw)) {
            const take = [w[i]]; let j = i + 1;
            while (j < w.length && take.length < 3 && !STOP.has(tl(w[j]))) take.push(w[j++]);
            const real = text.slice(off).match(new RegExp('^' + take.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[ \\t]+'), 'u'));
            if (real && (take.length > 1 || !AMBIG.has(lw))) name(off, real[0], take.length > 1);
            i = j; off += real ? real[0].length : take.join(' ').length; skipSpace(); continue;
          }
          off += w[i].length; skipSpace(); i++;
        }
      });
      scan(new RegExp(`${L}(${CAP})(?=[ \\t]+(?:Bey|Hanım)${R})`, 'gu'), m => add(43, 'AD', m.index, m.index + m[1].length));
      // "Ahmet Yılmaz" bilindikten sonra tek başına "Yılmaz" açıkta kalmasın.
      const fullNames = new Set(fulls.concat(ctx.fullNames || []));
      for (const full of fullNames) {
        const w = words(full), parent = keyOf('AD', full);
        for (const [part, word] of [['ILK', w[0]], ['SON', w[w.length - 1]]]) {
          if (word.length < 3) continue;
          const forms = [...new Set([word, word.toLocaleUpperCase('tr'), word[0].toLocaleUpperCase('tr') + word.slice(1).toLocaleLowerCase('tr')])].map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
          scan(new RegExp(`${L}(?:${forms.join('|')})${R}`, 'gu'), m => add(41, 'AD', m.index, m.index + m[0].length, { part, parent, parentValue: full }));
          // Küçük harfli tek parça ("öztürk") sıradan sözcük de olabilir: gizlenmez, şüpheli listesine girer.
          if (word.length >= 4 && !AMBIG.has(tl(word))) scan(new RegExp(`${L}${escLit(tl(word))}${R}`, 'gu'), m => cands.near.push({ index: m.index, text: m[0], item: { v: full, label: 'AD', key: parent }, sure: false, kind: 'name' }));
        }
      }
      // Bulunan ad metnin başka yerinde küçük harfle ya da ekli geçiyorsa ("ayşe yılmaz", "Mehmet Öztürkün") o da aynı kişidir.
      // "Mehmet Öztürkün" ayrı bir kişi sayılmaz: başka bir adın ekli hali listeden çıkar, aynı etiketi alır.
      const list = [...fullNames], bare = list.filter(n => !list.some(o => o !== n && foldText(n).startsWith(foldText(o)) && SFX.test(foldText(n).slice(o.length))));
      if (bare.length) search(makeFinder(bare.map(v => ({ v, label: 'AD', key: keyOf('AD', v) }))), 39);
    }
    return cands;
  }
  function keyOf(cat, value) {
    const dig = ['TCKN', 'VKN', 'KART', 'TEL'].includes(cat);
    return cat + '|' + (dig ? digits(value) : clean(value).replace(/\s/g, cat === 'IBAN' ? '' : ' '));
  }

  /* ---------------- 4. Anahtar ve defter ---------------- */
  const rnd = () => { const u = new Uint32Array(1); (globalThis.crypto || {}).getRandomValues ? globalThis.crypto.getRandomValues(u) : (u[0] = Math.random() * 2 ** 32); return u[0] / 2 ** 32; };

  /**
   * Yeni anahtar. Katsayı ve tarih kaydırma oturum başında bir kez seçilir:
   * - katsayı 0,35–0,85 ya da 1,15–2,60 arası (1'e yakın değerler gerçeği ele vermesin diye yok)
   * - kaydırma tam hafta (haftanın günü korunur), 6–52 hafta ileri ya da geri
   */
  /** Rastgele katsayı: 0,35–0,85 ya da 1,15–2,60, dört ondalık. */
  function randomFactor() {
    const f = rnd() < 0.5 ? 0.35 + rnd() * 0.5 : 1.15 + rnd() * 1.45;
    return Math.round(f * 10000) / 10000;
  }
  /**
   * Kullanıcının verdiği katsayıyı denetler.
   * ok=false: 'nan' (sayı değil), 'range' (0,05'ten küçük ya da 50'den büyük), 'near1' (0,9–1,1: gerçeği ele verir).
   * ok=true, code='round': kabul edilir ama uyarılır; 3, 2,5, 0,4 gibi yuvarlak katsayılar maskeli sayılardan kolay tahmin edilir.
   */
  function checkFactor(f) {
    const n = typeof f === 'number' ? f : Number(String(f).trim().replace(',', '.'));
    if (!Number.isFinite(n)) return { ok: false, code: 'nan' };
    if (n < 0.05 || n > 50) return { ok: false, code: 'range' };
    if (n >= 0.9 && n <= 1.1) return { ok: false, code: 'near1' };
    const r = Math.round(n * 10000) / 10000;
    return { ok: true, code: Number.isInteger(Math.round(r * 1e6) / 1e5) ? 'round' : 'ok', factor: r };
  }
  /**
   * Oturumun katsayısını değiştirir. Bu anahtarla daha önce sayı ölçeklendiyse değiştirilmez ('factor_in_use'):
   * eski maskeli dosyalar ancak eski katsayıyla geri açılır. f verilmezse yeni rastgele katsayı seçilir.
   */
  function setFactor(key, f) {
    if (key.scaled.headers.length) throw new Error('factor_in_use');
    if (f == null) { key.factor = randomFactor(); return { ok: true, code: 'ok', factor: key.factor }; }
    const c = checkFactor(f);
    if (!c.ok) throw new Error('factor_' + c.code);
    key.factor = c.factor;
    return c;
  }

  function newKey() {
    const weeks = 6 + Math.floor(rnd() * 47);
    return {
      format: 'sirdas-anahtar-icerik', v: 1, created: new Date().toISOString(),
      factor: randomFactor(), dayShift: (rnd() < 0.5 ? -1 : 1) * weeks * 7,
      entries: {}, excluded: [], scaled: { headers: [] }, dated: { headers: [] }, sheetNames: {}
    };
  }
  const TOKEN_IN_TEXT = /\[\s*([A-Z][A-Z0-9_]*_\d+(?:_(?:ILK|SON))?)\s*\]/g;

  /** Bu hesaplama için defter: mevcut anahtarı okur, yenileri `fresh`e yazar. */
  function makeLedger(key, reservedTokens) {
    const base = key.entries, fresh = {}, counts = {};
    const top = {};
    for (const e of Object.values(base)) if (!e.part) top[e.cat] = Math.max(top[e.cat] || 0, e.num);
    const alloc = cat => { let n = top[cat] || 0; do n++; while (reservedTokens && reservedTokens.has(cat + '_' + n)); top[cat] = n; return n; };
    // "BRIDGE" ile "Bridge" Türkçe küçültmede ayrı düşer (brıdge/bridge); harf harf aynıysa aynı girdidir.
    let byFold = null;
    const index = e => { const f = foldText(e.value); if (!byFold.has(f)) byFold.set(f, []); byFold.get(f).push(e); };
    const find = k => base[k] || fresh[k];
    const twin = (k, value) => {
      if (!k.startsWith('V|')) return null;
      if (!byFold) { byFold = new Map(); for (const e of Object.values(base)) if (e.key.startsWith('V|')) index(e); }
      return (byFold.get(foldText(normValue(value))) || []).find(e => sameWriting(e.value, value)) || null;
    };
    const count = k => { counts[k] = (counts[k] || 0) + 1; };
    function get(cat, value, k, extra) {
      let e = find(k) || twin(k, value);
      if (!e) { const num = alloc(cat); e = Object.assign({ key: k, cat, value: normValue(value), num, token: cat + '_' + num }, extra || {}); fresh[k] = e; if (k.startsWith('V|')) index(e); }
      count(e.key); return e;
    }
    function part(parentKey, parentValue, partName, value) {
      const parent = get('AD', parentValue, parentKey); counts[parentKey]--;
      const k = parentKey + '#' + partName;
      let e = find(k);
      if (!e) { e = { key: k, cat: 'AD', value: normValue(value), num: parent.num, part: partName, parent: parentKey, token: parent.token + '_' + partName }; fresh[k] = e; }
      count(k); return e;
    }
    return { get, part, find, fresh, counts };
  }
  /** Hesaplamada üretilen yeni girdileri anahtara işler. Kopyalama ve indirmede çağrılır. */
  function commit(key, result) {
    Object.assign(key.entries, result.added || {});
    const u = result.keyUpdates || {};
    for (const h of u.scaled || []) if (!key.scaled.headers.includes(h)) key.scaled.headers.push(h);
    for (const h of u.dated || []) if (!key.dated.headers.includes(h)) key.dated.headers.push(h);
    Object.assign(key.sheetNames, u.sheetNames || {});
    return key;
  }
  function allEntries(key, extra) { return Object.values(Object.assign({}, key.entries, extra || {})); }

  /* ---------------- Metin maskeleme ---------------- */
  /**
   * opts: { auto, cats:[], manual:[{term,label}] }
   * Dönüş: { parts:[string|{t,v}], masked, added, counts, suggestions }
   */
  function maskText(text, key, opts = {}) {
    const reserved = new Set([...String(text).matchAll(TOKEN_IN_TEXT)].map(m => m[1]));
    const led = makeLedger(key, reserved);
    const res = analyzeString(text, key, led, opts, true);
    return { ...res, masked: partsToText(res.parts), added: led.fresh, counts: led.counts };
  }
  /** Anahtardaki seçilmiş değerler (V|…), kullanıcının açtıkları hariç. */
  const knownItems = (entries, excluded) => entries.filter(e => e.key.startsWith('V|') && !excluded.has(e.key)).map(e => ({ v: e.value, label: e.cat, key: e.key, raw: rawOf(e), known: true }));
  const manualItems = (manual, excluded) => (manual || []).filter(m => String(m.term).trim() && !excluded.has('V|' + clean(m.term))).map(m => ({ v: normValue(m.term), label: m.label || 'OZEL', force: true }));
  /** Girdinin Excel'deki ham karşılığı: sayı (n) ya da tarih (d). Geri açarken hücre yine sayı ya da tarih olur. */
  const rawOf = e => (e.n != null ? e.n : e.d ? new Date(e.d[0], e.d[1], e.d[2], e.d[3], e.d[4], e.d[5]) : undefined);
  const rawProps = raw => (typeof raw === 'number' ? { n: raw } : isDate(raw) ? { d: [raw.getFullYear(), raw.getMonth(), raw.getDate(), raw.getHours(), raw.getMinutes(), raw.getSeconds()] } : null);
  const LETTER_CUR = /[\p{L}₺$€£]/u;
  /** Bulunan parçanın etiketi: aynı yazılış anahtarda varsa o, yoksa ait olduğu değerin etiketi. */
  function entryFor(led, m) {
    const own = led.find('V|' + clean(m.text));
    if (own) return led.get(own.cat, own.value, own.key);
    // "12.500 TL" gizlendi, metinde yalnız "12.500" var: aynı etiket kullanılırsa geri açınca "12.500 TL TL" olur; yazılışı kendi etiketini alır.
    if (m.kind === 'number' && LETTER_CUR.test(m.text) !== LETTER_CUR.test(m.item.v)) return led.get(m.item.label, m.text, 'V|' + clean(m.text), rawProps(m.item.raw));
    return led.get(m.item.label, m.item.v, m.item.key || 'V|' + clean(m.item.v), rawProps(m.item.raw));
  }
  function textCtx(key, led, opts) {
    const excluded = new Set(key.excluded), entries = allEntries(key, led.fresh);
    return {
      excluded, auto: !!opts.auto, cats: new Set(opts.cats || DEFAULT_CATS),
      finder: makeFinder(opts.noKnown ? [] : manualItems(opts.manual, excluded).concat(knownItems(entries, excluded))),
      fullNames: entries.filter(e => e.cat === 'AD' && !e.part && e.value.includes(' ') && e.key.startsWith('AD|')).map(e => e.value)
    };
  }
  function analyzeString(text, key, led, opts, withSuggestions, preCtx) {
    const ctx = preCtx || textCtx(key, led, opts), excluded = ctx.excluded;
    const taken = [], accepted = [];
    const all = findCandidates(text, ctx), cands = all.sort((x, y) => x.prio - y.prio || x.a - y.a || (y.b - y.a) - (x.b - x.a));
    for (const c of cands) {
      if (c.b <= c.a || taken.some(t => c.a < t.b && c.b > t.a)) continue;
      taken.push({ a: c.a, b: c.b }); accepted.push(c);
    }
    accepted.sort((x, y) => x.a - y.a);
    const free = (a, b) => !taken.some(t => a < t.b && b > t.a);
    const parts = []; let last = 0;
    for (const s of accepted) {
      const e = s.part ? led.part(s.parent, s.parentValue, s.part, s.value) : s.entity ? entryFor(led, s.entity) : led.get(s.cat, s.value, keyOf(s.cat, s.value));
      if (s.a > last) parts.push(text.slice(last, s.a));
      if (excluded.has(e.key) || (e.parent && excluded.has(e.parent))) parts.push(text.slice(s.a, s.b));
      else parts.push({ t: e.token, v: s.value });
      last = s.b;
    }
    if (last < text.length) parts.push(text.slice(last));
    const near = all.near.filter(m => free(m.index, m.index + m.text.length) && !excluded.has(m.item.key));
    if (!withSuggestions) return { parts, near };
    const suggestions = [], seen = new Set(opts.ignored || []);
    const addSug = (v, label, why) => { const k = clean(v); if (seen.has(k)) return; seen.add(k); suggestions.push({ value: v, label, why }); };
    for (const m of near) addSug(m.word || m.text, m.item.label, m.kind === 'amount' ? 'amount' : 'near');
    if (ctx.auto) {
      for (const m of text.matchAll(/(?<![\d.,])\d{7,}(?![\d.,]*\d)/g)) if (free(m.index, m.index + m[0].length)) addSug(m[0], 'KAYIT_NO', m[0].length === 11 ? 'tc11' : 'longnum');
      const pairRe = new RegExp(`${L}\\p{Lu}\\p{Ll}{2,}[ \\t]+\\p{Lu}\\p{Ll}{2,}(?:[ \\t]+\\p{Lu}\\p{Ll}{2,})?${R}`, 'gu');
      for (const m of text.matchAll(pairRe)) { const w = m[0].split(/\s+/); if (free(m.index, m.index + m[0].length) && !w.some(x => STOP.has(tl(x)))) addSug(m[0], 'AD', 'name'); }
    }
    return { parts, near, suggestions: suggestions.slice(0, 8) };
  }
  /** Excel'den gelen tarih hücreleri yerel saatle gelir; yerel gün, ay, yıl kullanılır. Hücrede saat varsa o da yazılır. */
  const fmtLocal = (d, lang) => { const p2 = x => String(x).padStart(2, '0'); const day = lang === 'en' ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` : `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()}`;
    const h = d.getHours(), m = d.getMinutes(), s = d.getSeconds(); return h || m || s ? `${day} ${p2(h)}:${p2(m)}${s ? ':' + p2(s) : ''}` : day; };
  const partToText = p => typeof p === 'string' ? p : p.t ? `[${p.t}]` : p.x instanceof Date ? fmtLocal(p.x) : String(p.x);
  const partsToText = parts => parts.map(partToText).join('');

  /* ---------------- 5. Sayı ve tarih ---------------- */
  function decimalsOf(n) { const s = String(n); if (/e/i.test(s)) return 0; const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; }
  /**
   * "412.000" "412000" "1.234,50" "1,234.50" "₺ 4.250,00" "12,5 kg" → { n, style }.
   * Tek nokta ve ardından tam 3 hane ("412.000") Türkçe binlik ayırıcı sayılır.
   */
  function parseNumber(v, hint) {
    if (typeof v === 'number') return isFinite(v) ? { n: v, style: null, decimals: decimalsOf(v) } : null;
    if (typeof v !== 'string') return null;
    const m = v.trim().match(/^([₺$€£]?\s?)([-−+]?)(\d[\d.,]*)(\s?(?:TL|TRY|USD|EUR|GBP|₺|\$|€|£|%|[\p{L}.]{1,6})?)$/u);
    if (!m) return null;
    const [, pre, sign, body, suf] = m;
    let grp = '', dec = '', intPart, frac = '';
    // "412.000" ve "215,767" belirsizdir: tek ayırıcı + 3 hane. Türkçede binlik, İngilizcede (hint 'en') binlik virgüldür.
    const en = hint === 'en';
    if (/^\d+$/.test(body)) intPart = body;
    else if (/^\d{1,3}(\.\d{3})+$/.test(body) && !(en && /^\d{1,3}\.\d{3}$/.test(body))) { grp = '.'; dec = ','; intPart = body.replace(/\./g, ''); }
    else if (/^\d{1,3}(,\d{3})+$/.test(body) && (en || /,\d{3},/.test(body))) { grp = ','; dec = '.'; intPart = body.replace(/,/g, ''); }
    else if (/^\d{1,3}(\.\d{3})*,\d+$/.test(body)) { grp = body.includes('.') ? '.' : ''; dec = ','; [intPart, frac] = body.replace(/\./g, '').split(','); }
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(body)) { grp = ','; dec = '.'; [intPart, frac = ''] = body.replace(/,/g, '').split('.'); }
    else if (/^\d+\.\d+$/.test(body)) { dec = '.'; [intPart, frac] = body.split('.'); }
    else return null;
    const n = (sign === '-' || sign === '−' ? -1 : 1) * Number(intPart + (frac ? '.' + frac : ''));
    if (!isFinite(n)) return null;
    return { n, decimals: frac.length, style: { pre, sign: sign === '−' ? '−' : '-', grp, dec: dec || (grp === '.' ? ',' : '.'), suf } };
  }
  function formatNumber(n, decimals, style) {
    if (!style) return Math.round(n * 10 ** decimals) / 10 ** decimals;
    const neg = n < 0, s = Math.abs(n).toFixed(decimals);
    let [i, f] = s.split('.');
    if (style.grp) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, style.grp);
    return style.pre + (neg ? style.sign : '') + i + (f ? style.dec + f : '') + style.suf;
  }
  function niceStep(x) {
    if (!(x > 0)) return 1;
    const p = 10 ** Math.floor(Math.log10(x)), m = x / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }
  function shortNum(x, lang) {
    const a = Math.abs(x), tr = lang !== 'en';
    const u = a >= 1e9 ? [1e9, tr ? ' milyar' : 'bn'] : a >= 1e6 ? [1e6, tr ? ' milyon' : 'M'] : a >= 1e3 ? [1e3, tr ? ' bin' : 'k'] : [1, ''];
    let v = String(Math.round(x / u[0] * 10) / 10);
    if (tr) v = v.replace('.', ',');
    return v + u[1];
  }
  const bucketLabel = (n, step, lang) => { const lo = Math.floor(n / step) * step; return `${shortNum(lo, lang)}–${shortNum(lo + step, lang)}`; };

  const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON_RE = [...MONTHS_TR, ...MONTHS_EN].join('|');
  const DATE_RE_SRC = `(?<![\\d.\\/-])(?:(\\d{1,2})([./-])(\\d{1,2})\\2(\\d{4})|(\\d{4})-(\\d{2})-(\\d{2})|(\\d{1,2})\\s+(${MON_RE})\\s+(\\d{4}))(?![\\d])`;
  const validYMD = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
  function dateFromMatch(m) {
    if (m[1]) { const d = +m[1], mo = +m[3], y = +m[4]; if (!validYMD(y, mo, d)) return null; return { d: new Date(Date.UTC(y, mo - 1, d)), fmt: { type: 'dmy', sep: m[2], pad: m[1].length === 2 && m[3].length === 2 } }; }
    if (m[5]) { const y = +m[5], mo = +m[6], d = +m[7]; if (!validYMD(y, mo, d)) return null; return { d: new Date(Date.UTC(y, mo - 1, d)), fmt: { type: 'iso' } }; }
    const en = MONTHS_EN.indexOf(m[9]) >= 0, mo = (en ? MONTHS_EN : MONTHS_TR).indexOf(m[9]) + 1, d = +m[8], y = +m[10];
    if (!validYMD(y, mo, d)) return null;
    return { d: new Date(Date.UTC(y, mo - 1, d)), fmt: { type: 'name', en } };
  }
  /** Hücrenin tamamı tarihse { d (UTC), fmt } */
  function parseDate(v) {
    if (v instanceof Date) return isNaN(v) ? null : { d: v, fmt: null, local: true };
    if (typeof v !== 'string') return null;
    const t = v.trim();
    const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)$/);
    if (iso) { if (!validYMD(+iso[1], +iso[2], +iso[3])) return null; return { d: new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3])), fmt: { type: 'iso' }, rest: iso[4] }; }
    const m = t.match(new RegExp('^' + DATE_RE_SRC + '$', 'u'));
    return m ? dateFromMatch(m) : null;
  }
  function formatDate(d, fmt) {
    const p2 = x => String(x).padStart(2, '0');
    const y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1, da = d.getUTCDate();
    if (!fmt || fmt.type === 'iso') return `${y}-${p2(mo)}-${p2(da)}`;
    if (fmt.type === 'dmy') return fmt.pad ? `${p2(da)}${fmt.sep}${p2(mo)}${fmt.sep}${y}` : `${da}${fmt.sep}${mo}${fmt.sep}${y}`;
    return `${da} ${(fmt.en ? MONTHS_EN : MONTHS_TR)[mo - 1]} ${y}`;
  }
  function addDays(d, n, local) { const x = new Date(d.getTime()); if (local) x.setDate(x.getDate() + n); else x.setUTCDate(x.getUTCDate() + n); return x; }

  /* ---------------- 6. Tablo maskeleme ---------------- */
  /**
   * book: { sheets:[{ name, rows: string[][], raw?: any[][] }] }  (raw: Excel'deki ham sayı/tarih)
   * cfg: {
   *   sheets:[{ hdr, include, cols:{ [sütun]: { action, label, groups } }, cells:['r,c'], holes:['r,c'] }],
   *   propagate, auto, cats, manual:[{term,label}], hideSheetNames, lang, keepRows (önizleme satır sınırı), only (tek sayfa)
   * }
   * action: tag (etiketle) · drop (çıkar) · scale (katsayıyla ölçekle) · bucket (aralığa çevir) · date (tarihi kaydır) · group (grupla)
   *
   * Hücre çıktısı: değişmediyse özgün değer; değiştiyse { p:[parça] }.
   * Parça: metin | { t: etiket, v: özgün } | { x: yeni değer, v: özgün, k: 's'|'b'|'d'|'g' }
   */
  function maskBook(book, key, cfg) {
    const lang = cfg.lang || 'tr', prop = cfg.propagate !== false, hideNear = prop && !!cfg.hideNear;
    const excluded = new Set(key.excluded);
    const reserved = new Set();
    for (const sh of book.sheets) for (const row of sh.rows) for (const v of row) if (v && v.indexOf('[') >= 0) for (const m of v.matchAll(TOKEN_IN_TEXT)) reserved.add(m[1]);
    const led = makeLedger(key, reserved);
    const stats = { hidden: 0, spread: 0, auto: 0, scaled: 0, bucketed: 0, dated: 0, grouped: 0, dropped: [], sheetsNoMask: [], headersOpen: [], cells: 0, rows: 0 };
    const keyUpdates = { scaled: [], dated: [], sheetNames: {} };
    const outSheets = [];
    const sheetIdx = cfg.only != null ? [cfg.only] : book.sheets.map((_, i) => i);
    const LB = lang === 'en' ? { head: 'HEADER', col: 'COL_', sheet: 'Sheet' } : { head: 'BASLIK', col: 'SUTUN_', sheet: 'Sayfa' };

    // Hazırlık: gizlenecek değerlerin tamamı. Etiket adı başlıktan üretilir; başlığın kendisi gizli bir değeri içeriyorsa SUTUN_A kullanılır.
    const pool = new Map();
    const sheetsIn = sheetIdx.map(si => {
      const sh = book.sheets[si], sc = Object.assign({ hdr: true, include: true, cols: {}, cells: [], holes: [] }, (cfg.sheets || [])[si]);
      const cells = new Set(sc.cells), holes = new Set(sc.holes), head = sc.hdr ? (sh.rows[0] || []) : [];
      const x = { si, sh, sc, cells, holes, head, labels: {}, rawAt: (r, c) => (sh.raw && sh.raw[r] ? sh.raw[r][c] : undefined) };
      x.headHidden = c => sc.hdr && cells.has(`0,${c}`);
      sh.rows.forEach((row, r) => row.forEach((v, c) => {
        const isHead = sc.hdr && r === 0, k = `${r},${c}`, sel = cells.has(k) || (!isHead && sc.cols[c]);
        const t = cellText(v); if (!sel || !t || holes.has(k)) return;
        const raw = x.rawAt(r, c), own = clean(t), id = typeof raw === 'number' ? own + '\u0001' + raw : own; // aynı görünen iki ham sayı ayrı aranır
        if (pool.has(id) || excluded.has('V|' + own)) return;
        pool.set(id, { v: normValue(t), raw, at: isHead ? null : [x, c], label: LB.head });
      }));
      return x;
    });
    for (const m of manualItems(cfg.manual, excluded)) pool.set(clean(m.v), m);
    if (prop) for (const m of knownItems(Object.values(key.entries), excluded)) if (!pool.has(clean(m.v))) pool.set(clean(m.v), m);
    const checkFinder = makeFinder([...pool.values()]), finder = prop ? checkFinder : makeFinder([...pool.values()].filter(p => p.force));
    const finderCache = new Map();
    const findAll = str => { let m = finderCache.get(str); if (!m) { m = checkFinder.find(str); if (finderCache.size < 50000) finderCache.set(str, m); } return m; };
    const hiddenSlugs = [...pool.values()].map(p => slug(p.v)).filter(x => x.length >= 3);
    const slugMemo = new Map(); // etiket türü azdır, değer çoktur: tür başına bir kez bakılır
    const slugLeaks = lab => { if (!slugMemo.has(lab)) slugMemo.set(lab, hiddenSlugs.some(x => ('_' + lab + '_').includes('_' + x + '_'))); return slugMemo.get(lab); };
    const labelFor = (x, c) => {
      const rule = x.sc.cols[c]; if (rule && rule.label) return rule.label;
      if (x.labels[c]) return x.labels[c];
      const h = cellText(x.head[c]), sl = h && !x.headHidden(c) ? slug(h) : '';
      return (x.labels[c] = sl && !slugLeaks(sl) && !pool.has(clean(h)) && !checkFinder.find(h).some(m => m.sure) ? sl : LB.col + colName(c));
    };
    for (const p of pool.values()) if (p.at) p.label = labelFor(...p.at);
    const tagCell = (label, t, raw, time) => { const e = led.get(label, t, 'V|' + clean(t), time ? { n: time.n } : rawProps(raw)); if (excluded.has(e.key)) return null; stats.hidden++; return { p: [{ t: e.token, v: t }] }; };

    // 1. tur: seçili sütun ve hücreler
    for (const x of sheetsIn) {
      const { si, sh, sc, cells, holes, head } = x;
      const steps = {};
      for (const c in sc.cols) if (sc.cols[c].action === 'bucket') {
        let mx = 0; sh.rows.forEach((row, r) => { if (sc.hdr && r === 0) return; const p = parseNumber(typeof x.rawAt(r, c) === 'number' ? x.rawAt(r, c) : row[c], lang); if (p) mx = Math.max(mx, Math.abs(p.n)); });
        steps[c] = niceStep(mx / 8);
      }
      const dropped = Object.keys(sc.cols).filter(c => sc.cols[c].action === 'drop').map(Number);
      const out = [];
      let changed = 0;
      sh.rows.forEach((row, r) => {
        const orow = new Array(row.length);
        row.forEach((v, c) => {
          const raw = x.rawAt(r, c), t = cellText(v);
          const k = `${r},${c}`, isHead = sc.hdr && r === 0;
          orow[c] = raw !== undefined && raw !== '' && typeof raw !== 'string' ? raw : v;
          if (!t || holes.has(k)) return;
          if (isHead) { if (cells.has(k)) { const o = tagCell(LB.head, t, raw); if (o) { orow[c] = o; changed++; } } return; }
          const rule = sc.cols[c];
          let o = null;
          if (rule) {
            const label = labelFor(x, c);
            if (rule.action === 'drop') return;
            if (rule.action === 'scale') {
              const p = parseNumber(typeof raw === 'number' ? raw : t, lang);
              if (p) { const y = p.n * key.factor; o = { p: [{ x: formatNumber(y, p.style ? p.decimals : p.decimals + 2, p.style), v: t, k: 's' }] }; stats.scaled++; }
            } else if (rule.action === 'bucket') {
              const p = parseNumber(typeof raw === 'number' ? raw : t, lang);
              if (p) { o = { p: [{ x: bucketLabel(p.n, steps[c], lang), v: t, k: 'b' }] }; stats.bucketed++; }
            } else if (rule.action === 'date') {
              const p = parseDate(raw instanceof Date ? raw : t);
              if (p) { const d2 = addDays(p.d, key.dayShift, p.local); o = { p: [{ x: p.fmt === null ? d2 : formatDate(d2, p.fmt), v: t, k: 'd' }] }; stats.dated++; }
            } else if (rule.action === 'group') {
              const g = rule.groups && rule.groups[clean(t)];
              if (g) { o = { p: [{ x: g, v: t, k: 'g' }] }; stats.grouped++; }
            }
            if (!o) o = tagCell(label, t, raw, (sh.times || {})[k]); // tag, ya da dönüştürülemeyen değer
          } else if (cells.has(k)) o = tagCell(labelFor(x, c), t, raw, (sh.times || {})[k]);
          if (o) { orow[c] = o; changed++; }
        });
        out.push(orow);
      });
      for (const c in sc.cols) {
        const a = sc.cols[c].action, h = cellText(head[c]);
        if (a === 'scale' && h) keyUpdates.scaled.push(normHeader(h));
        if (a === 'date' && h) keyUpdates.dated.push(normHeader(h));
      }
      stats.dropped.push(...dropped.map(c => `${sh.name}: ${cellText(head[c]) || colName(c)}`));
      outSheets.push({ si, x, name: sh.name, sc, out, dropped, changed });
    }

    // 2. tur: seçilen değerler başka hücrelerde (metin, sayı ya da tarih olarak) geçiyorsa onları da gizle; istenirse kişisel veri tespiti
    const replace = (str, ms) => {
      const o = []; let last = 0;
      for (const m of ms) {
        const e = entryFor(led, m); if (excluded.has(e.key)) continue;
        if (m.index > last) o.push(str.slice(last, m.index));
        o.push({ t: e.token, v: m.text }); last = m.index + m.text.length; stats.spread++;
      }
      if (!last) return null;
      if (last < str.length) o.push(str.slice(last));
      return o;
    };
    const eachOpen = fn => { for (const os of outSheets) { const drop = new Set(os.dropped); os.out.forEach((row, r) => row.forEach((v, c) => { if (v == null || v === '' || typeof v === 'boolean' || drop.has(c) || os.x.holes.has(`${r},${c}`)) return; fn(os, row, r, c, v); })); } };
    const autoCtx = cfg.auto ? { excluded, auto: true, cats: new Set(cfg.cats || DEFAULT_CATS), finder: makeFinder([]), fullNames: allEntries(key).filter(e => e.cat === 'AD' && !e.part && e.value.includes(' ') && e.key.startsWith('AD|')).map(e => e.value) } : null;
    const wants = m => m.sure || hideNear;
    eachOpen((os, row, r, c, v) => {
      if (v.p) return;
      if (typeof v !== 'string') {
        const m = prop ? finder.findRaw(v) : null;
        if (m && wants(m)) { const e = entryFor(led, { text: cellText(os.x.sh.rows[r][c]), item: m.item, kind: m.kind }); if (!excluded.has(e.key)) { row[c] = { p: [{ t: e.token, v: cellText(os.x.sh.rows[r][c]) }] }; stats.spread++; os.changed++; } }
        return;
      }
      const ms = (prop ? findAll(v) : finder.find(v)).filter(wants);
      let parts = ms.length ? replace(v, ms) : null, hit = !!parts;
      if (autoCtx && !(os.sc.hdr && r === 0)) {
        parts = (parts || [v]).flatMap(p => {
          if (typeof p !== 'string' || !/\p{L}{3}|\d{7}/u.test(p)) return [p];
          const a = analyzeString(p, key, led, {}, false, autoCtx), n = a.parts.filter(q => typeof q !== 'string').length;
          if (n) { hit = true; stats.auto += n; }
          return a.parts;
        });
      }
      if (hit) { row[c] = { p: parts }; os.changed++; }
    });
    // Otomatik bulunan ad başka hücrede küçük harfle, büyük harfle ya da ekli geçiyorsa o da gizlenir ("ayşe yılmaz").
    const names = cfg.auto ? Object.values(led.fresh).filter(e => e.cat === 'AD' && !e.part && e.key.startsWith('AD|') && e.value.includes(' ')) : [];
    if (names.length) {
      const nf = makeFinder(names.map(e => ({ v: e.value, label: 'AD', key: e.key })));
      eachOpen((os, row, r, c, v) => {
        let hit = false; const was = !!v.p;
        const parts = (v.p || [v]).flatMap(p => { if (typeof p !== 'string') return [p]; const o = replace(p, nf.find(p).filter(m => m.sure)); if (o) hit = true; return o || [p]; });
        if (hit) { row[c] = { p: parts }; if (!was) os.changed++; }
      });
    }

    // 3. tur: gizli sütundan hesaplanan formül sonuçları (KDV = Tutar × 0,2 gerçek tutarı ele verir)
    const derived = derivedCells(book, sheetsIn);
    const near = { total: 0, list: [], cols: [] };
    const addNear = (value, kind, where, n = 1) => { near.total += n; if (near.list.length < 200) near.list.push({ value, kind, where }); };
    for (const os of outSheets) {
      if (os.sc.include === false) continue;
      for (const k of derived[os.si] || []) {
        const [r, c] = k.split(',').map(Number), v = os.out[r] && os.out[r][c], t = cellText(os.x.sh.rows[r][c]);
        if (!t || (v && v.p) || os.dropped.includes(c) || os.x.holes.has(k)) continue;
        const o = hideNear ? tagCell(labelFor(os.x, c), t, os.x.rawAt(r, c)) : null;
        if (o) { os.out[r][c] = o; os.changed++; } else addNear(t, 'formula', { sheet: os.name, cell: cellAt(os, r, c) });
      }
      // Aynı adlı sütun bu sayfada seçilmemişse (Özet › Maliyet) gerçek değerleri taşıyor olabilir.
      const ruled = new Map();
      for (const y of outSheets) for (const c in y.sc.cols) { const h = normHeader(cellText(y.x.head[c])); if (h && !ruled.has(h)) ruled.set(h, { si: y.si, c: +c }); }
      os.x.head.forEach((h, c) => {
        const from = ruled.get(normHeader(cellText(h))); if (!from || os.sc.cols[c]) return;
        if (!os.out.some((row, r) => r > 0 && row[c] != null && row[c] !== '' && !row[c].p && !os.x.holes.has(`${r},${c}`))) return;
        near.total++; near.cols.push({ si: os.si, c, header: cellText(h), sheet: os.name, from });
      });
    }

    // 4. tur: sayfa adları, istatistik, sızıntı kontrolü
    const sheetsOut = [];
    let n = 0;
    for (const os of outSheets) {
      const include = os.sc.include !== false;
      if (include) n++;
      const outName = cfg.hideSheetNames ? `${LB.sheet} ${n}` : os.name;
      if (cfg.hideSheetNames && include) keyUpdates.sheetNames[outName] = os.name;
      if (include && !os.changed && !os.dropped.length) stats.sheetsNoMask.push(os.name);
      if (include) { stats.rows += os.out.length; stats.cells += os.out.reduce((a, r) => a + r.length, 0) - os.dropped.length * os.out.length; }
      const labels = {}, hr = os.sc.hdr && os.out[0];
      for (const c in os.sc.cols) { labels[c] = labelFor(os.x, c); if (hr && cellText(os.x.head[c]) && !(hr[c] && hr[c].p)) stats.headersOpen.push(cellText(os.x.head[c])); }
      sheetsOut.push({ index: os.si, name: os.name, outName, include, dropped: os.dropped, labels, rows: cfg.keepRows ? os.out.slice(0, cfg.keepRows) : os.out, total: os.out.length });
    }
    // Son kontrol çıktının kendisine bakar: açık kalan her parça yeniden aranır. Kesin eşleşme sızıntıdır, belirsiz olan "bak" listesine girer.
    const leaks = { total: 0, list: [] };
    const addLeak = (value, where) => { leaks.total++; if (leaks.list.length < 50) leaks.list.push({ value, where }); };
    const allowed = m => excluded.has('V|' + clean(m.text)) || excluded.has(m.item.key || 'V|' + clean(m.item.v));
    const judge = (ms, where) => { for (const m of ms) if (!allowed(m)) { if (m.sure) addLeak(m.text, where); else addNear(m.word || m.text, m.kind, where); } };
    if (!cfg.hideSheetNames) for (const os of outSheets) if (os.sc.include !== false) judge(findAll(os.name), { sheet: os.name, cell: null });
    eachOpen((os, row, r, c, v) => {
      if (os.sc.include === false) return;
      const where = { sheet: os.name, cell: cellAt(os, r, c) };
      if (v.p) { for (const p of v.p) { const t = typeof p === 'string' ? p : p.k === 'g' ? String(p.x) : null; if (t) judge(findAll(t), where); } }
      else if (typeof v !== 'string') { const m = checkFinder.findRaw(v); if (m) judge([{ ...m, text: cellText(os.x.sh.rows[r][c]) }], where); }
      else judge(findAll(v), where);
    });
    // Etiket adı da sızdırabilir: kullanıcı etikete PROJE_ATLAS yazdıysa ya da eski anahtarda öyle kaldıysa.
    for (const k of Object.keys(led.counts)) {
      const e = led.find(k); if (led.counts[k] && e && slugLeaks(e.cat)) addLeak(e.cat, { label: e.token });
    }
    return { sheets: sheetsOut, added: led.fresh, counts: led.counts, stats, leaks, near, keyUpdates };
  }
  /** Hücrenin Excel'deki adresi (boş satırlar atlanmış olsa da gerçek satır ve sütun). */
  const cellAt = (os, r, c) => { const pos = os.x.sh.pos; return colName((pos ? pos.c0 : 0) + c) + ((pos ? pos.r[r] : r) + 1); };
  /**
   * Gizlenen sayı ya da tarih hücrelerinden formülle hesaplanan, seçilmemiş hücreler: { sayfaNo: Set('r,c') }.
   * sheet.formulas: { 'r,c': 'B2*0.2' } (bookFromSheetJS doldurur). Zincir formüller (C=B*2, D=C+1) de izlenir.
   */
  const cellText = v => (v == null ? '' : String(v).trim());
  function derivedCells(book, sheetsIn) {
    const out = {}; if (!book.sheets.some(sh => sh.formulas && Object.keys(sh.formulas).length)) return out;
    const numeric = v => typeof v === 'number' || isDate(v), byName = new Map(), hidden = new Map();
    for (const x of sheetsIn) {
      const set = new Set(); hidden.set(x.si, set); byName.set(tl(x.sh.name), x);
      x.rowOf = new Map((x.sh.pos ? x.sh.pos.r : x.sh.rows.map((_, i) => i)).map((abs, i) => [abs, i])); x.c0 = x.sh.pos ? x.sh.pos.c0 : 0;
      x.sh.rows.forEach((row, r) => row.forEach((_, c) => { const k = `${r},${c}`; if (!(x.sc.hdr && r === 0) && !x.holes.has(k) && (x.sc.cols[c] || x.cells.has(k)) && numeric(x.rawAt(r, c))) set.add(k); }));
    }
    const colNo = s => [...s.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const REF = /(?:'((?:[^']|'')+)'!|([\p{L}_][\p{L}\p{N}_.]*)!)?(?:\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?|\$?([A-Z]{1,3}):\$?([A-Z]{1,3}))(?![\p{L}\p{N}_(])|\[(?:#[^\]]*\],\[)?@?\[?([^\[\]#]+)\]/gu;
    const names = book.names || {};
    const jobs = [];
    for (const x of sheetsIn) for (const k in x.sh.formulas || {}) {
      let f = String(x.sh.formulas[k]).replace(/"(?:[^"]|"")*"/g, '""');
      for (const n in names) if (f.includes(n)) f += ' ' + names[n];
      const refs = [];
      for (const m of f.matchAll(REF)) {
        if (m[9]) { const h = normHeader(m[9]); for (const y of sheetsIn) y.head.forEach((hh, c) => { if (normHeader(cellText(hh)) === h) refs.push([y, 0, Infinity, c, c]); }); continue; }
        const y = m[1] || m[2] ? byName.get(tl((m[1] || m[2]).replace(/''/g, "'"))) : x; if (!y) continue;
        if (m[7]) refs.push([y, 0, Infinity, colNo(m[7]) - y.c0, colNo(m[8]) - y.c0]);
        else refs.push([y, +m[4] - 1, +(m[6] || m[4]) - 1, colNo(m[3]) - y.c0, colNo(m[5] || m[3]) - y.c0]);
      }
      if (refs.length) jobs.push({ x, k, refs, done: false });
    }
    // Gizli hücreler sütun sütun tutulur: geniş aralıklar hücre hücre gezilmez.
    const colsOf = new Map();
    const put = (si, k) => { const [r, c] = k.split(',').map(Number), id = si + '|' + c; if (!colsOf.has(id)) colsOf.set(id, new Set()); colsOf.get(id).add(r); };
    for (const [si, set] of hidden) for (const k of set) put(si, k);
    const touches = ([y, r1, r2, c1, c2]) => {
      for (let c = Math.max(0, c1); c <= Math.min(c2, (y.sh.rows[0] || []).length); c++) {
        const set = colsOf.get(y.si + '|' + c); if (!set) continue;
        if (r2 === Infinity) return true;
        if (r2 - r1 < set.size) { for (let r = r1; r <= r2; r++) if (set.has(y.rowOf.get(r))) return true; }
        else for (const r of set) { const abs = y.sh.pos ? y.sh.pos.r[r] : r; if (abs >= r1 && abs <= r2) return true; }
      }
      return false;
    };
    for (let pass = 0, more = true; more && pass < 50; pass++) {
      more = false;
      for (const j of jobs) {
        if (j.done || !j.refs.some(touches)) continue;
        j.done = more = true; put(j.x.si, j.k);
        const [r, c] = j.k.split(',').map(Number);
        if (!hidden.get(j.x.si).has(j.k) && numeric(j.x.rawAt(r, c)) && j.x.rawAt(r, c) !== 0) (out[j.x.si] = out[j.x.si] || new Set()).add(j.k);
      }
    }
    return out;
  }

  /** Çıktıyı dışa aktarılabilir diziye çevirir (çıkarılan sütunlar atılır). */
  function cellValue(v) {
    if (!v || typeof v !== 'object' || v instanceof Date) return v == null ? '' : v;
    if (v.p.length === 1 && v.p[0].x !== undefined) return v.p[0].x;
    return v.p.map(partToText).join('');
  }
  function toAOA(sheetOut) {
    const drop = new Set(sheetOut.dropped);
    return sheetOut.rows.map(row => row.map(cellValue).filter((_, c) => !drop.has(c)));
  }
  /** CSV yazımı: ayırıcı, tırnak ya da satır sonu içeren değer tırnağa alınır; böylece dosya yeniden açıldığında her değer kendi sütununda kalır. */
  function toCSV(sheetOut, lang, d = ';') {
    const q = v => { const s = String(v); return (s.includes(d) || /["\r\n]/.test(s)) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return toAOA(sheetOut).map(r => r.map(v => q(v instanceof Date ? fmtLocal(v, lang) : v)).join(d)).join('\n');
  }
  function toTSV(sheetOut, lang) {
    const safe = s => String(s).replace(/[\t\r\n]+/g, ' ');
    return toAOA(sheetOut).map(r => r.map(v => safe(v instanceof Date ? fmtLocal(v, lang) : v)).join('\t')).join('\n');
  }

  /* ---------------- 7. Geri açma ---------------- */
  /**
   * opts: { off:[etiket türü], numbers:bool, dates:bool, numState:{sıra:bool} }
   * Parçalar: metin | {v, t} (etiket) | {num:true, i, from, to, on} | {date:true, from, to}
   */
  function restoreText(text, key, opts = {}) {
    const map = new Map(Object.values(key.entries).map(e => [e.token, e]));
    const off = new Set(opts.off || []);
    const re = /\\?\[\s*([A-Za-z][A-Za-z0-9_\\]*)\s*\\?\]|(?<![\p{L}\p{N}_[])([A-Z][A-Z0-9_]*_\d+(?:_(?:ILK|SON))?)(?![\p{L}\p{N}_])/gu;
    const out = []; let last = 0, done = 0;
    const unknown = new Set(), held = new Set(), harmony = [];
    for (const m of text.matchAll(re)) {
      const tok = m[2] || m[1].replace(/\\/g, '').toUpperCase();
      if (!/_\d+(?:_(?:ILK|SON))?$/.test(tok)) continue;
      const e = map.get(tok);
      if (!e) { if (m[1]) unknown.add(tok); continue; }
      if (off.has(e.cat)) { held.add(tok); continue; }
      if (m.index > last) out.push(text.slice(last, m.index));
      out.push({ v: e.value, t: tok, src: m[0] }); done++;
      last = m.index + m[0].length;
      const after = text.slice(last).match(/^['’](\p{L}+)/u);
      if (after && badHarmony(e.value, after[1])) harmony.push(`${e.value}'${after[1]}`);
    }
    if (last < text.length) out.push(text.slice(last));
    let parts = out, dates = 0, nums = 0;
    if (opts.dates && key.dated.headers.length) parts = splitDates(parts, key, () => dates++);
    if (opts.numbers && key.scaled.headers.length) parts = splitNumbers(parts, key, opts.numState || {}, () => nums++, opts.lang);
    return { parts, done, dates, nums, unknown: [...unknown], held: [...held], harmony: [...new Set(harmony)] };
  }
  function splitDates(parts, key, count) {
    const re = new RegExp(DATE_RE_SRC, 'gu');
    return parts.flatMap(p => {
      if (typeof p !== 'string') return [p];
      const o = []; let last = 0;
      for (const m of p.matchAll(re)) {
        const d = dateFromMatch(m); if (!d) continue;
        if (m.index > last) o.push(p.slice(last, m.index));
        o.push({ date: true, from: m[0], to: formatDate(addDays(d.d, -key.dayShift), d.fmt) }); count();
        last = m.index + m[0].length;
      }
      if (last < p.length) o.push(p.slice(last));
      return o;
    });
  }
  /** Yanıttaki sayılar: 100 ve üstü varsayılan olarak geri çevrilir; yüzde, yıl ve küçük sayılar dokunulmaz ama tıklanınca çevrilebilir. */
  function splitNumbers(parts, key, state, count, lang) {
    const re = /(?<![\p{L}\p{N}_.,%])[-−]?\d(?:[\d.,]*\d)?(?![\p{L}\p{N}_]|[.,]\d)/gu;
    let i = 0;
    return parts.flatMap(p => {
      if (typeof p !== 'string') return [p];
      const o = []; let last = 0;
      for (const m of p.matchAll(re)) {
        if (/^\s?%/.test(p.slice(m.index + m[0].length))) continue;
        const pn = parseNumber(m[0], lang); if (!pn) continue;
        if (/^(19|20)\d{2}$/.test(m[0])) continue;
        const idx = i++;
        const def = Math.abs(pn.n) >= 100;
        const on = state[idx] !== undefined ? state[idx] : def;
        const rr = roundest(pn.n / key.factor, pn.decimals, key.factor);
        if (m.index > last) o.push(p.slice(last, m.index));
        o.push({ num: true, i: idx, from: m[0], to: String(formatNumber(rr.n, rr.k, pn.style || { pre: '', sign: '-', grp: '', dec: '.', suf: '' })), on });
        if (on) count();
        last = m.index + m[0].length;
      }
      if (last < p.length) o.push(p.slice(last));
      return o;
    });
  }
  /**
   * Ölçeklenmiş sayıyı katsayıya bölerken: maskeli değerin son hanesi ±0,5 belirsizdir, bölünce bu ±0,5/katsayı olur.
   * Bu pencerenin içindeki en yuvarlak değeri seçeriz: 411999,996 → 412000.
   */
  function roundest(real, d, factor) {
    const tol = 0.5 * 10 ** -d / factor + 1e-9;
    for (let k = 0; k <= d + 2; k++) { const r = Math.round(real * 10 ** k) / 10 ** k; if (Math.abs(r - real) <= tol) return { n: r, k }; }
    return { n: real, k: d };
  }
  const restoredToText = parts => parts.map(p => typeof p === 'string' ? p : p.t ? p.v : p.date ? p.to : p.num ? (p.on ? p.to : p.from) : '').join('');

  /** Excel hücresi için geri açma. header: hücrenin sütun başlığı (ölçeklenen/kaydırılan sütunları tanımak için). */
  function restoreValue(value, key, opts, header) {
    const h = header != null ? normHeader(header) : null;
    if (typeof value === 'number') {
      if (opts.numbers && h && key.scaled.headers.includes(h)) return { value: roundest(value / key.factor, decimalsOf(value), key.factor).n, changed: 1 };
      return { value, changed: 0 };
    }
    if (value instanceof Date) {
      if (opts.dates && h && key.dated.headers.includes(h)) return { value: addDays(value, -key.dayShift, true), changed: 1 };
      return { value, changed: 0 };
    }
    if (typeof value !== 'string') return { value, changed: 0 };
    const numCol = opts.numbers && h && key.scaled.headers.includes(h);
    const dateCol = opts.dates && h && key.dated.headers.includes(h);
    // Hücrenin tamamı tek etiketse ve değer Excel'de sayı ya da tarihse hücre yine sayı ya da tarih olur.
    const one = opts.typed && value.match(/^\s*\[([A-Z][A-Z0-9_]*_\d+)\]\s*$/);
    const e1 = one && !(opts.off || []).length ? Object.values(key.entries).find(e => e.token === one[1]) : null;
    if (e1 && e1.n != null) return { value: e1.n, changed: 1, entry: e1 };
    if (e1 && e1.lit && opts.typed === 'json') return { value: LIT + e1.value, changed: 1, entry: e1 };
    if (e1 && e1.d && opts.typed === true) return { value: rawOf(e1), changed: 1, entry: e1 };
    const r = restoreText(value, key, { off: opts.off, numbers: numCol, dates: dateCol, numState: {}, lang: opts.lang });
    const changed = r.done + r.dates + r.nums;
    return { value: changed ? restoredToText(r.parts) : value, changed, unknown: r.unknown };
  }

  function badHarmony(value, suffix) {
    const vowels = s => tl(s).match(/[aıoueiöü]/g);
    const v = vowels(value), sv = vowels(suffix);
    if (!v || !sv || /\d$/.test(value)) return false;
    const allowed = { a: 'aı', ı: 'aı', o: 'au', u: 'au', e: 'ei', i: 'ei', ö: 'eü', ü: 'eü' }[v[v.length - 1]];
    return !allowed.includes(sv[0]);
  }

  /* ---------------- 8. Şablonlar ---------------- */
  /** Sütun kurallarını başlık adına göre kaydeder; aynı başlıklı her dosyaya uygulanabilir. */
  function makeProfile(name, book, cfg) {
    const columns = [], seen = new Set();
    book.sheets.forEach((sh, si) => {
      const sc = (cfg.sheets || [])[si]; if (!sc || !sc.hdr) return;
      for (const c in sc.cols) {
        const h = sh.rows[0] && String(sh.rows[0][c] || '').trim(); if (!h) continue;
        const n = normHeader(h); if (seen.has(n)) continue; seen.add(n);
        const rule = sc.cols[c];
        columns.push({ header: h, action: rule.action || 'tag', label: rule.label || '', groups: rule.action === 'group' ? rule.groups || {} : undefined, hideHeader: (sc.cells || []).includes(`0,${c}`) || undefined });
      }
    });
    return {
      format: 'sirdas-sablon', v: 1, name: String(name || '').trim() || 'Şablon', created: new Date().toISOString(),
      options: { propagate: cfg.propagate !== false, auto: !!cfg.auto, cats: cfg.cats || DEFAULT_CATS, hideSheetNames: !!cfg.hideSheetNames },
      columns, terms: (cfg.manual || []).map(m => ({ term: m.term, label: m.label || 'OZEL' }))
    };
  }
  function validProfile(p) { return p && p.format === 'sirdas-sablon' && Array.isArray(p.columns); }
  /** Şablonu kitaba uygular. Dönüş: { cfg, matched:[başlık], missing:[başlık] } */
  function applyProfile(book, profile, baseCfg) {
    const cfg = JSON.parse(JSON.stringify(baseCfg || {}));
    cfg.sheets = book.sheets.map((_, i) => Object.assign({ hdr: true, include: true, cols: {}, cells: [], holes: [] }, (cfg.sheets || [])[i] || {}));
    const found = new Set();
    book.sheets.forEach((sh, si) => {
      const sc = cfg.sheets[si]; if (!sc.hdr) return;
      (sh.rows[0] || []).forEach((h, c) => {
        const rule = profile.columns.find(x => normHeader(x.header) === normHeader(h || ''));
        if (!rule) return;
        found.add(normHeader(rule.header));
        sc.cols[c] = { action: rule.action, label: rule.label || '', groups: rule.groups ? { ...rule.groups } : undefined };
        if (rule.hideHeader && !sc.cells.includes(`0,${c}`)) sc.cells.push(`0,${c}`);
      });
    });
    Object.assign(cfg, profile.options || {});
    const terms = profile.terms || [];
    cfg.manual = (cfg.manual || []).concat(terms.filter(t => !(cfg.manual || []).some(m => clean(m.term) === clean(t.term))));
    const matched = profile.columns.filter(x => found.has(normHeader(x.header))).map(x => x.header);
    const missing = profile.columns.filter(x => !found.has(normHeader(x.header))).map(x => x.header);
    return { cfg, matched, missing };
  }
  /** Şablonun bu kitaba ne kadar uyduğu (0–1): şablondaki başlıkların kaçı dosyada var. */
  function profileScore(book, profile) {
    if (!profile.columns.length) return 0;
    const heads = new Set(); book.sheets.forEach(sh => (sh.rows[0] || []).forEach(h => heads.add(normHeader(h || ''))));
    return profile.columns.filter(x => heads.has(normHeader(x.header))).length / profile.columns.length;
  }

  /* ---------------- 9. Şifreleme ---------------- */
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const ITER = 250000;
  async function deriveKey(pass, salt, iter) {
    const subtle = globalThis.crypto.subtle;
    const k = await subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  /** Anahtarı parolayla şifreler (PBKDF2-SHA256 250.000 tur + AES-GCM 256). Dosya olarak saklanabilir JSON döndürür. */
  async function encryptKey(key, pass) {
    if (!pass || pass.length < 8) throw new Error('short_password');
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16)), iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify(key));
    const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey(pass, salt, ITER), data));
    return { format: 'sirdas-anahtar', v: 1, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITER }, cipher: 'AES-GCM-256', salt: b64(salt), iv: b64(iv), data: b64(ct), entries: Object.keys(key.entries).length, created: key.created };
  }
  async function decryptKey(file, pass) {
    if (!file || file.format !== 'sirdas-anahtar') throw new Error('not_key');
    const pt = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, await deriveKey(pass, unb64(file.salt), file.kdf.iterations), unb64(file.data));
    return upgradeKey(JSON.parse(new TextDecoder().decode(pt)));
  }
  /** Eski biçimleri (Örtü) tamamlar. */
  function upgradeKey(k) {
    const base = newKey();
    if (Array.isArray(k.entries)) { const o = {}; k.entries.forEach(e => { o[e.key.replace(/^OZEL\|/, 'V|')] = Object.assign({}, e, { key: e.key.replace(/^OZEL\|/, 'V|') }); }); k.entries = o; }
    return Object.assign(base, k, { scaled: Object.assign({ headers: [] }, k.scaled), dated: Object.assign({ headers: [] }, k.dated), sheetNames: k.sheetNames || {}, excluded: k.excluded || [] });
  }
  /** Birden çok anahtarı birleştirir (ilk anahtarın katsayısı ve kaydırması korunur). */
  function mergeKeys(into, other) {
    for (const [k, e] of Object.entries(other.entries)) if (!into.entries[k]) {
      const clash = Object.values(into.entries).some(x => x.token === e.token && x.key !== k);
      if (!clash) into.entries[k] = e;
    }
    for (const k of other.excluded) if (!into.excluded.includes(k)) into.excluded.push(k);
    return into;
  }

  /* ---------------- 10. Tablo okuma yardımcıları ---------------- */
  /** Excel'den kopyalanan ya da CSV metnini satır/sütun dizisine çevirir. */
  function parseTable(text) {
    // Satırlara tırnak dışındaki satır sonlarından böl: tırnak içinde satır sonu olan hücre tek hücre kalır.
    const src = String(text).replace(/\r\n?/g, '\n'), lines = []; let st = 0, q = false;
    for (let i = 0; i <= src.length; i++) {
      if (i === src.length || (src[i] === '\n' && !q)) { lines.push(src.slice(st, i)); st = i + 1; }
      else if (src[i] === '"') q = !q;
    }
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (!lines.length) return null;
    const d = ['\t', ';', '|', ','].map(x => [x, splitCells(lines[0], x).length]).sort((a, b) => b[1] - a[1])[0][0];
    const unq = t => { const v = t.trim(); return /^".*"$/s.test(v) ? v.slice(1, -1).replace(/""/g, '"') : v; };
    return lines.map(l => splitCells(l, d).map(c => unq(c.t)));
  }
  /** Kitabı her satırı aynı genişlikte, metin hücreli hale getirir. */
  /**
   * Kitabı her satırı aynı genişlikte, metin hücreli hale getirir.
   * pos: { r:[Excel satır no (0'dan)], c0: ilk sütun } — biçimi koruyan çıktıda hücreyi asıl yerine yazmak için.
   */
  function makeSheet(name, rows, raw, pos, hidden) {
    const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const fix = rs => rs.map(r => { const x = r.slice(); while (x.length < w) x.push(''); return x; });
    return { name: String(name), rows: fix(rows).map(r => r.map(v => v == null ? '' : String(v))), raw: raw ? fix(raw) : null, w, pos: pos || null, hidden: !!hidden };
  }


  /* ---------------- 11. Çok parçalı metin (Word, PowerPoint, PDF) ---------------- */
  /**
   * Birçok metni tek defterle maskeler: aynı değer her paragrafta aynı etiketi alır.
   * İki tur çalışır: ilk turda bulunan bir ad, ikinci turda önceki paragraflarda da gizlenir.
   */
  function maskTexts(texts, key, opts = {}) {
    const reserved = new Set();
    for (const t of texts) for (const m of String(t).matchAll(TOKEN_IN_TEXT)) reserved.add(m[1]);
    const led = makeLedger(key, reserved);
    const run = () => { const ctx = textCtx(key, led, opts); return { ctx, rows: texts.map(t => (t && /[\p{L}\p{N}]/u.test(t)) ? analyzeString(t, key, led, opts, false, ctx) : { parts: [t], near: [] }) }; };
    run();
    for (const k in led.counts) led.counts[k] = 0;
    const { ctx, rows } = run(), parts = rows.map(r => r.parts);
    for (const k in led.counts) if (!led.counts[k]) delete led.counts[k];
    const near = rows.flatMap((r, i) => r.near.map(m => ({ i, value: m.word || m.text, label: m.item.label, kind: m.kind })));
    // Gizlenen değer iki paragrafa bölünmüşse ("Zümrüt" / "Konak") tek tek bakınca görünmez: çıktı birleştirilip bir kez daha aranır.
    if (texts.length > 1 && ctx.finder.size) {
      const outs = parts.map(partsToText), joined = outs.join('\n'); let at = 0, i = 0;
      for (const m of ctx.finder.find(joined)) if (m.sure && m.text.includes('\n')) { while (at + outs[i].length < m.index) at += outs[i++].length + 1; near.push({ i, value: m.text.replace(/\s+/g, ' '), label: m.item.label, kind: 'split' }); }
    }
    return { parts, added: led.fresh, counts: led.counts, near, finder: ctx.finder, hidden: parts.reduce((a, ps) => a + ps.filter(p => typeof p !== 'string').length, 0) };
  }

  /* ---------------- 12. XML tarayıcı (biçimi koruyarak metin değiştirme) ---------------- */
  const decodeXml = s => s.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(lt|gt|amp|quot|apos));/g, (m, d, h, n) => d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n]);
  const encodeXml = (s, attr) => { s = String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); return attr ? s.replace(/"/g, '&quot;') : s; };
  const localName = q => q.slice(q.indexOf(':') + 1);
  /**
   * XML'i DOM kurmadan tarar. Dönüş: düğümler listesi.
   *  { kind:'text', start, end, value, path, tag, group, openStart, openEnd }  (start-end: içerik aralığı)
   *  { kind:'attr', start, end, value, path, name, element }
   *  { kind:'elem', start, end, path }   (öğenin tamamı; alan çıkarmada kullanılır)
   * textTags verilirse yalnızca o öğelerin metni alınır (Word: w:t), verilmezse her metin düğümü.
   * paraTags: aynı paragraftaki metin düğümleri aynı grubu alır.
   */
  function xmlScan(xml, opt = {}) {
    const textTags = opt.textTags ? new Set(opt.textTags) : null, paraTags = new Set(opt.paraTags || []);
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\]\s*(?=>))*>|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
    const out = [], stack = [], paras = [];
    let gid = 0, m, last = 0;
    const path = () => stack.map(x => x.local).join('/');
    const pushText = (a, b, raw, cdata) => {
      if (textTags || b <= a) return;
      if (!/\S/.test(raw)) return;
      const own = stack[stack.length - 1]; if (own) own.texts++;
      out.push({ kind: 'text', ...(opt.extras ? { own } : {}), start: a, end: b, value: cdata ? raw : decodeXml(raw), path: path(), tag: stack.length ? stack[stack.length - 1].name : '', group: ++gid, cdata: !!cdata });
    };
    while ((m = re.exec(xml))) {
      if (m.index > last) pushText(last, m.index, xml.slice(last, m.index));
      last = re.lastIndex;
      if (m[1] !== undefined) { pushText(m.index + 9, re.lastIndex - 3, m[1], true); continue; }
      if (!m[3]) {
        // extras: yorum, işlem yönergesi ve DOCTYPE da metin taşır (XML bildirimi hariç).
        if (opt.extras && !/^<\?xml\s/i.test(m[0])) {
          const kind = m[0].startsWith('<!--') ? 'comment' : m[0].startsWith('<?') ? 'pi' : 'doctype', [x, y] = kind === 'comment' ? [4, 3] : kind === 'pi' ? [2, 2] : [9, 1];
          out.push({ kind, start: m.index + x, end: re.lastIndex - y, value: m[0].slice(x, -y), path: path() + (kind === 'comment' ? '/<!-- -->' : kind === 'pi' ? '/<? ?>' : '<!DOCTYPE>') });
        }
        continue;
      }
      const close = m[2] === '/', self = m[5] === '/', name = m[3], local = localName(name);
      if (close) {
        const top = stack.pop();
        if (top && opt.elements) out.push({ kind: 'elem', start: top.start, end: re.lastIndex, path: stack.map(x => x.local).concat(top.local).join('/') });
        if (paraTags.has(name)) paras.pop();
        continue;
      }
      if (opt.attrs && m[4]) {
        const base = m.index + 1 + name.length, ar = /\s+([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let a;
        while ((a = ar.exec(m[4]))) {
          const vs = base + a.index + a[0].length - a[2].length + 1, val = a[3] !== undefined ? a[3] : a[4];
          if (/^xmlns(:|$)/.test(a[1])) { if (opt.extras) out.push({ kind: 'ns', start: vs, end: vs + val.length, value: decodeXml(val), path: stack.map(x => x.local).concat(local).join('/') + '/@' + a[1], name: a[1] }); continue; }
          out.push({ kind: 'attr', start: vs, end: vs + val.length, value: decodeXml(val), path: stack.map(x => x.local).concat(local).join('/') + '/@' + localName(a[1]), name: a[1], element: name, attrStart: base + a.index, attrEnd: base + a.index + a[0].length });
        }
      }
      // Satır sonu ve sekme öğeleri (w:br, w:tab, a:br) metinde boşluktur: "Zümrüt<br/>Konak" bitişik okunmasın.
      const brk = opt.breaks && paras.length && opt.breaks[name];
      if (brk && /^[rp]$/.test((stack[stack.length - 1] || {}).local || '')) out.push({ kind: 'text', brk: true, start: m.index, end: m.index, value: brk, path: path() + '/' + local, tag: name, group: paras[paras.length - 1] });
      if (self) { if (opt.elements) out.push({ kind: 'elem', start: m.index, end: re.lastIndex, path: stack.map(x => x.local).concat(local).join('/') }); continue; }
      if (paraTags.has(name)) paras.push(++gid);
      if (textTags && textTags.has(name)) {
        const endTag = '</' + name + '>', ci = xml.indexOf(endTag, re.lastIndex);
        if (ci < 0) continue;
        out.push({ kind: 'text', start: re.lastIndex, end: ci, value: decodeXml(xml.slice(re.lastIndex, ci)), path: path() + '/' + local, tag: name, group: paras.length ? paras[paras.length - 1] : ++gid, openStart: m.index, openEnd: re.lastIndex });
        re.lastIndex = ci + endTag.length; last = re.lastIndex;
        continue;
      }
      const up = stack[stack.length - 1]; if (up) up.kids++;
      stack.push({ name, local, start: m.index, up, texts: 0, kids: 0 });
    }
    // Metni ve alt öğeleri bir arada taşıyan en dıştaki öğe: içindeki metin düğümleri tek metin gibi okunabilir.
    if (opt.extras) for (const n of out) if (n.own) { for (let x = n.own; x; x = x.up) if (x.texts && x.texts + x.kids > 1) n.mixed = x; delete n.own; }
    return out;
  }
  /** Aralıkları (start, end, text) uygulayarak yeni XML üretir. Aralıklar çakışmamalı. */
  function xmlApply(xml, edits) {
    edits = edits.slice().sort((a, b) => a.start - b.start);
    let o = '', last = 0;
    for (const e of edits) { if (e.start < last) continue; o += xml.slice(last, e.start) + e.text; last = e.end; }
    return o + xml.slice(last);
  }
  /**
   * Bir paragrafın metin düğümlerine maskelenmiş parçaları dağıtır.
   * Etiket, değerin başladığı düğüme yazılır; değerin diğer düğümlerdeki harfleri silinir. Böylece "Proje " + "Atlas"
   * iki ayrı biçimde yazılmış olsa da tek etikete döner ve ilk parçanın biçimini alır.
   * render(p): parçayı metne çevirir (maskelemede "[ETIKET]", geri açmada gerçek değer).
   */
  function redistribute(texts, parts, render) {
    const bounds = []; let pos = 0;
    for (const t of texts) { bounds.push([pos, pos + t.length]); pos += t.length; }
    const out = texts.map(() => '');
    const nodeAt = o => { for (let i = 0; i < bounds.length; i++) if (o < bounds[i][1] || i === bounds.length - 1) return i; return 0; };
    let o = 0;
    for (const p of parts) {
      if (typeof p === 'string') {
        let i = 0;
        while (i < p.length) { const n = nodeAt(o), take = Math.min(p.length - i, Math.max(1, bounds[n][1] - o)); out[n] += p.slice(i, i + take); i += take; o += take; }
      } else { const len = (p.src != null ? p.src : p.from != null ? p.from : p.v).length; out[nodeAt(o)] += render(p); o += len; }
    }
    return out;
  }

  /* ---------------- 13a. Dosya metni: kodlama ve JSON sayıları ---------------- */
  /**
   * Bayttan metin. UTF-8 değilse Türkçe Windows (windows-1254) denenir: Excel'in "CSV" kaydı böyledir, yanlış okununca
   * harfler bozulur ve gizlenecek adlar eşleşmez. XML kendi kodlamasını bildiriyorsa o kullanılır. Dönüş: { text, enc }
   */
  function decodeText(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dec = (e, o) => new TextDecoder(e, o).decode(u);
    if (u[0] === 0xff && u[1] === 0xfe) return { text: dec('utf-16le'), enc: 'utf-16le' };
    if (u[0] === 0xfe && u[1] === 0xff) return { text: dec('utf-16be'), enc: 'utf-16be' };
    try { return { text: dec('utf-8', { fatal: true }), enc: 'utf-8' }; } catch { /* UTF-8 değil */ }
    const head = String.fromCharCode(...u.subarray(0, 200)).match(/^<\?xml[^>]*encoding=["']([\w-]+)["']/);
    if (head && !/utf-?8/i.test(head[1])) { try { return { text: dec(head[1]), enc: head[1].toLowerCase() }; } catch { /* bilinmeyen ad */ } }
    return { text: dec('windows-1254'), enc: 'windows-1254' };
  }
  /** Çıktı her zaman UTF-8 yazılır; XML bildirimi başka kodlama söylüyorsa düzeltilir, yoksa dosya açılınca harfler bozulur. */
  const asUtf8 = xml => String(xml).replace(/^\ufeff/, '').replace(/^(<\?xml[^>]*encoding=["'])(?!utf-8["'])[\w-]+/i, '$1UTF-8');
  // JavaScript sayısı 16 haneden sonrasını tutamaz (12345678901234567890 → …567000) ve "1000.00" sıfırlarını atar. Yazımı
  // aynen dönmeyecek sayılar ayrıştırırken işaretli metne çevrilir, yazarken tırnaksız ve harfi harfine geri konur.
  const LIT = '';
  const isLit = v => typeof v === 'string' && v[0] === LIT;
  const JSON_TOK = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  const parseJSON = text => JSON.parse(String(text).replace(/^﻿/, '').replace(JSON_TOK, x => (x[0] === '"' || String(Number(x)) === x ? x : `"${LIT}${x}"`)));
  const stringifyJSON = (v, indent) => JSON.stringify(v, null, indent).replace(new RegExp(`"${LIT}([^"]*)"`, 'g'), '$1');
  const litNum = v => (isLit(v) ? (Math.abs(Number(v.slice(1))) > Number.MAX_SAFE_INTEGER && /^-?\d+$/.test(v.slice(1)) ? v.slice(1) : Number(v.slice(1))) : v);

  /* ---------------- 13. JSON ve XML: alan yoluna göre seçim ---------------- */
  /** JSON'da her değerin yolu: "siparisler[].musteri.ad". Callback(yol, değer, kap, anahtar) */
  function walkJSON(v, fn, path = '', holder = null, k = null) {
    if (Array.isArray(v)) { v.forEach((x, i) => walkJSON(x, fn, path + '[]', v, i)); return; }
    if (v && typeof v === 'object') { for (const key of Object.keys(v)) walkJSON(v[key], fn, path ? path + '.' + key : key, v, key); return; }
    fn(path, v, holder, k);
  }
  /** Rakamlardan oluşan, başında 0 olan ya da 7+ haneli metin bir koddur (VKN, T.C. kimlik, sipariş/müşteri no): tutar gibi
   *  ölçeklenmez, etiketlenir. Ölçeklemek bir gerçek değeri bilen herkese katsayıyı, dolayısıyla diğer kodları da açar. */
  const isCodeLike = v => typeof v === 'string' && /^\s*\d+\s*$/.test(v) && (/^\s*0\d/.test(v) || v.trim().length >= 7);
  const lastSeg = p => String(p).replace(/\[\]/g, '').split(/[./]/).filter(Boolean).pop() || p;
  /** Alanların listesi: yol, adet, tür, örnek. kind: 'json' | 'xml' */
  function structFields(text, kind) {
    const map = new Map();
    const add = (path, v) => {
      let f = map.get(path); if (!f) { f = { path, name: lastSeg(path).replace(/^@/, ''), count: 0, num: 0, date: 0, str: 0, samples: [] }; map.set(path, f); }
      f.count++;
      if (isCodeLike(v)) f.str++;
      else if (typeof v === 'number' || (typeof v === 'string' && parseNumber(v))) f.num++;
      else if (typeof v === 'string' && parseDate(v)) f.date++;
      else f.str++;
      if (f.samples.length < 3 && v !== '' && v != null && !f.samples.includes(String(v))) f.samples.push(String(v));
    };
    if (kind === 'json') walkJSON(parseJSON(text), (p, v) => { if (v !== null && typeof v !== 'boolean') add(p, litNum(v)); });
    else for (const n of xmlScan(text, { attrs: true })) if (n.kind === 'text' || n.kind === 'attr') add(n.path, n.value);
    return [...map.values()].map(f => Object.assign(f, { type: f.date / f.count >= 0.7 ? 'date' : f.num / f.count >= 0.7 ? 'number' : 'text' }));
  }
  /**
   * JSON ya da XML'i alan kurallarına göre maskeler; yapı ve (XML'de) biçim aynen kalır.
   * cfg: { rules:{ yol: {action,label,groups} }, propagate, auto, cats, manual, lang }
   */
  function maskStruct(text, kind, key, cfg) {
    if (kind === 'xml') text = asUtf8(text);
    const lang = cfg.lang || 'tr', rules = cfg.rules || {}, prop = cfg.propagate !== false, hideNear = prop && !!cfg.hideNear;
    const excluded = new Set(key.excluded);
    const reserved = new Set([...String(text).matchAll(TOKEN_IN_TEXT)].map(m => m[1]));
    const led = makeLedger(key, reserved);
    const stats = { hidden: 0, spread: 0, auto: 0, scaled: 0, bucketed: 0, dated: 0, grouped: 0, dropped: [] };
    const keyUpdates = { scaled: [], dated: [], sheetNames: {} };
    const fields = structFields(text, kind), data = kind === 'json' ? parseJSON(text) : null, nodes = kind === 'json' ? null : xmlScan(text, { attrs: true, elements: true, extras: true });
    const eachValue = fn => { if (kind === 'json') walkJSON(data, (p, v) => fn(p, litNum(v))); else for (const n of nodes) if (n.kind === 'text' || n.kind === 'attr') fn(n.path, n.value); };
    const steps = {}, pool = new Map();
    for (const f of fields) {
      const r = rules[f.path]; if (!r) continue;
      if (r.action === 'scale') keyUpdates.scaled.push(normHeader(f.name));
      if (r.action === 'date') keyUpdates.dated.push(normHeader(f.name));
      if (r.action === 'drop') stats.dropped.push(f.path);
      if (r.action === 'bucket') steps[f.path] = 0;
    }
    const ruleOf = p => rules[p] || (kind === 'xml' ? dropParent(p) : null);
    /** Çıkarılan öğenin içindeki alt alanlar da çıkar. */
    const dropParent = p => { for (const q in rules) if (rules[q].action === 'drop' && p.startsWith(q + '/')) return rules[q]; return null; };
    eachValue((p, v) => {
      const r = ruleOf(p), t = cellText(v); if (!r || !t || typeof v === 'boolean') return;
      if (p in steps) { const n = parseNumber(typeof v === 'number' ? v : t, lang); if (n) steps[p] = Math.max(steps[p], Math.abs(n.n)); }
      const raw = typeof v === 'number' ? v : undefined, id = clean(t); if (!pool.has(id) && !excluded.has('V|' + id)) pool.set(id, { v: normValue(t), raw, path: p });
    });
    for (const p in steps) steps[p] = niceStep((steps[p] || 1) / 8);
    for (const m of manualItems(cfg.manual, excluded)) pool.set(clean(m.v), m);
    if (prop) for (const m of knownItems(Object.values(key.entries), excluded)) if (!pool.has(clean(m.v))) pool.set(clean(m.v), m);
    const checkFinder = makeFinder([...pool.values()]), finder = prop ? checkFinder : makeFinder([...pool.values()].filter(p => p.force));
    const labelOf = p => { const r = rules[p]; if (r && r.label) return r.label; const name = lastSeg(p).replace(/^@/, ''); return (!checkFinder.find(name).some(m => m.sure) && slug(name)) || 'ALAN'; };
    for (const p of pool.values()) if (p.path) p.label = labelOf(p.path);
    /** Tek bir değeri kurala göre dönüştürür. Dönüş: yeni değer ya da null (değişmedi). */
    function apply(path, v0) {
      const v = litNum(v0), lit = isLit(v0) && typeof v === 'string', r = rules[path]; if (!r || v == null || v === '' || typeof v === 'boolean') return null;
      const t = String(v).trim(), label = labelOf(path); if (!t) return null;
      const tag = () => { const e = led.get(label, t, 'V|' + clean(t), lit ? { lit: 1 } : rawProps(v)); if (excluded.has(e.key)) return null; stats.hidden++; return `[${e.token}]`; };
      if (r.action === 'scale') { const p = parseNumber(typeof v === 'number' ? v : t, lang); if (p) { stats.scaled++; const x = formatNumber(p.n * key.factor, typeof v === 'number' ? p.decimals + 2 : p.decimals, typeof v === 'number' ? null : p.style); return typeof v === 'number' ? x : String(x); } }
      else if (r.action === 'bucket') { const p = parseNumber(typeof v === 'number' ? v : t, lang); if (p) { stats.bucketed++; return bucketLabel(p.n, steps[path], lang); } }
      else if (r.action === 'date') { const p = parseDate(t); if (p) { stats.dated++; return formatDate(addDays(p.d, key.dayShift), p.fmt) + (p.rest || ''); } }
      else if (r.action === 'group') { const g = r.groups && r.groups[clean(t)]; if (g) { stats.grouped++; return g; } }
      else if (r.action === 'drop') return undefined;
      return tag();
    }
    const ctx = cfg.auto ? { excluded, auto: true, cats: new Set(cfg.cats || DEFAULT_CATS), finder: makeFinder([]), fullNames: allEntries(key).filter(e => e.cat === 'AD' && !e.part && e.value.includes(' ') && e.key.startsWith('AD|')).map(e => e.value) } : null;
    const wants = m => m.sure || hideNear;
    /** Seçilmemiş bir metni tarar: gizlenen değerler ve (istenirse) kişisel veriler. Dönüş: parçalar ya da null. */
    const spreadParts = (s, auto = true) => {
      if (typeof s !== 'string' || !s) return null;
      let parts = [s], hit = false; const o = []; let last = 0;
      for (const m of finder.find(s)) {
        if (!wants(m)) continue;
        const e = entryFor(led, m); if (excluded.has(e.key)) continue;
        if (m.index > last) o.push(s.slice(last, m.index));
        o.push({ t: e.token, v: m.text }); last = m.index + m.text.length; stats.spread++; hit = true;
      }
      if (hit) { if (last < s.length) o.push(s.slice(last)); parts = o; }
      if (ctx && auto) parts = parts.flatMap(p => { if (typeof p !== 'string' || !/\p{L}{3}|\d{7}/u.test(p)) return [p]; const a = analyzeString(p, key, led, {}, false, ctx); const n = a.parts.filter(x => typeof x !== 'string').length; if (n) { hit = true; stats.auto += n; } return a.parts; });
      return hit ? parts : null;
    };
    const spread = s => { const p = spreadParts(s); return p ? partsToText(p) : null; };
    const leaks = { total: 0, list: [] }, near = { total: 0, list: [], cols: [] };
    const judge = (ms, where) => { for (const m of ms) if (!excluded.has('V|' + clean(m.text)) && !excluded.has(m.item.key || 'V|' + clean(m.item.v))) { const L2 = m.sure ? leaks : near; L2.total++; if (L2.list.length < 50) L2.list.push({ value: m.word || m.text, kind: m.kind, where: { path: where } }); } };
    let out;
    if (kind === 'json') {
      const indent = (text.match(/\n([ \t]+)"/) || [, '  '])[1];
      const done = new WeakSet();
      const pass1 = (v, path) => {
        if (Array.isArray(v)) { const res = []; for (const x of v) { const y = pass1(x, path + '[]'); if (y !== undefined) res.push(y); } return res; }
        if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) { const p = path ? path + '.' + k : k; const y = pass1(v[k], p); if (y !== undefined) o[k] = y; } return o; }
        const x = apply(path, v); if (x === undefined) return undefined; if (x !== null) { const box = { s: x }; done.add(box); return box; } return v;
      };
      const tmp = pass1(data, '');
      const pass2 = v => {
        if (Array.isArray(v)) return v.map(pass2);
        if (v && typeof v === 'object') {
          if (done.has(v)) return v.s;
          const o = {}; for (const k of Object.keys(v)) { const nk = (prop && spread(k)) || k; o[nk] = pass2(v[k]); } return o;
        }
        if (typeof v === 'number' || isLit(v)) {
          const n = litNum(v), m = typeof n === 'number' ? finder.findRaw(n) : finder.find(n).find(x => x.text === n);
          if (!m || !wants(m)) return v;
          const t = String(n), e = entryFor(led, { text: t, item: Object.assign({}, m.item, { raw: typeof n === 'number' ? n : undefined }) }); if (typeof n === 'string' && !excluded.has(e.key)) e.lit = 1; if (excluded.has(e.key)) return v;
          stats.spread++; return `[${e.token}]`;
        }
        const y = spread(v); return y !== null ? y : v;
      };
      const res = pass2(tmp);
      out = stringifyJSON(res, /\n/.test(text) ? indent : undefined);
      // Son kontrol: yazılan JSON'un her değeri ve her alan adı.
      const check = (v, path) => {
        if (Array.isArray(v)) return v.forEach(x => check(x, path + '[]'));
        if (v && typeof v === 'object') return Object.keys(v).forEach(k => { const p = path ? path + '.' + k : k; judge(checkFinder.find(k), p); check(v[k], p); });
        if (v == null || typeof v === 'boolean') return;
        const n = litNum(v); if (rules[path] && ['scale', 'bucket', 'date', 'group'].includes(rules[path].action)) return;
        if (typeof n === 'number') { const m = checkFinder.findRaw(n); if (m) judge([{ ...m, text: String(n) }], path); } else judge(checkFinder.find(n), path);
      };
      check(res, '');
    } else {
      const edits = [], dropRanges = [];
      for (const n of nodes) {
        if (n.kind === 'elem') { if (rules[n.path] && rules[n.path].action === 'drop') dropRanges.push([n.start, n.end]); continue; }
        if (n.kind !== 'text' && n.kind !== 'attr') continue;
        const x = apply(n.path, n.value);
        if (x === undefined) { n.done = true; if (n.kind === 'attr') edits.push({ start: n.attrStart, end: n.attrEnd, text: '' }); continue; }
        if (x !== null) { n.done = true; edits.push({ start: n.start, end: n.end, text: n.cdata ? String(x) : encodeXml(x, n.kind === 'attr') }); }
      }
      const put = (n, y) => edits.push({ start: n.start, end: n.end, text: n.cdata ? y : n.kind === 'comment' ? y.replace(/--/g, '- -') : n.kind === 'pi' || n.kind === 'doctype' ? y : encodeXml(y, n.kind === 'attr') });
      // Karışık içerik ("Mavi <i>Köprü</i> metni") tek metin gibi okunur: değer satır içi etiketle bölünse de bulunur.
      const groups = new Map();
      for (const n of nodes) if (n.kind === 'text' && !n.done && n.mixed) { if (!groups.has(n.mixed)) groups.set(n.mixed, []); groups.get(n.mixed).push(n); }
      for (const g of groups.values()) {
        if (g.length < 2) continue;
        const vals = g.map(n => n.value), p = spreadParts(vals.join('')); for (const n of g) n.done = true;
        if (p) redistribute(vals, p, x => `[${x.t}]`).forEach((y, i) => { if (y !== vals[i]) put(g[i], y); });
      }
      for (const n of nodes) {
        if (n.kind === 'elem' || n.kind === 'ns' || n.done) continue;
        const y = spread(n.value); if (y !== null) put(n, y);
      }
      const inDrop = e => dropRanges.some(([a, b]) => e.start >= a && e.end <= b);
      out = xmlApply(text, edits.filter(e => !inDrop(e)).concat(dropRanges.map(([a, b]) => ({ start: a, end: b, text: '' }))));
      // Son kontrol: yazılan XML'in metni, öznitelikleri, yorumları, işlem yönergeleri, ad alanları ve öğe adları.
      const seen = new Set();
      const after = xmlScan(out, { attrs: true, elements: true, extras: true });
      const mixedOut = new Map();
      for (const n of after) {
        const q = n.path || n.kind;
        if (n.kind === 'elem') { const nm = lastSeg(n.path); if (!seen.has(nm)) { seen.add(nm); judge(checkFinder.find(nm), q); } continue; }
        if (n.kind === 'attr' && !seen.has('@' + n.name)) { seen.add('@' + n.name); judge(checkFinder.find(n.name), q); }
        if (rules[n.path] && ['scale', 'bucket', 'date', 'group'].includes(rules[n.path].action)) continue;
        if (n.mixed) { if (!mixedOut.has(n.mixed)) mixedOut.set(n.mixed, [q, '']); mixedOut.get(n.mixed)[1] += n.value; continue; }
        judge(checkFinder.find(n.value), q);
      }
      for (const [q, v] of mixedOut.values()) judge(checkFinder.find(v), q);
    }
    return { masked: out, added: led.fresh, counts: led.counts, stats, keyUpdates, fields, leaks, near };
  }
  /** JSON ya da XML yanıtını geri açar; ölçeklenen/kaydırılan alanlar alan adıyla tanınır. */
  function restoreStruct(text, kind, key, opts = {}) {
    if (kind === 'xml') text = asUtf8(text);
    let done = 0; const unknown = new Set();
    const one = (v, name) => { if (isLit(v)) { const n = litNum(v); if (typeof n !== 'number') return v; const x = restoreValue(n, key, opts, name); done += x.changed; return x.changed ? x.value : v; }
      const r = restoreValue(v, key, Object.assign({ typed: kind === 'json' ? 'json' : undefined }, opts), name); done += r.changed; (r.unknown || []).forEach(u => unknown.add(u)); return r.value; };
    if (kind === 'json') {
      let data; try { data = parseJSON(text); } catch { const r = restoreText(text, key, { off: opts.off }); return { text: restoredToText(r.parts), done: r.done, unknown: r.unknown }; }
      const walk = (v, name) => {
        if (Array.isArray(v)) return v.map(x => walk(x, name));
        if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[one(k, null)] = walk(v[k], k); return o; }
        return (typeof v === 'string' || typeof v === 'number') ? one(v, name) : v;
      };
      const indent = (text.match(/\n([ \t]+)"/) || [, '  '])[1];
      return { text: stringifyJSON(walk(data, null), /\n/.test(text) ? indent : undefined), done, unknown: [...unknown] };
    }
    const edits = [];
    for (const n of xmlScan(text, { attrs: true })) {
      const r = restoreValue(n.value, key, opts, lastSeg(n.path).replace(/^@/, ''));
      (r.unknown || []).forEach(u => unknown.add(u));
      if (r.changed) { done += r.changed; const v = r.value instanceof Date ? formatDate(r.value, null) : r.value; edits.push({ start: n.start, end: n.end, text: n.cdata ? String(v) : encodeXml(v, n.kind === 'attr') }); }
    }
    return { text: xmlApply(text, edits), done, unknown: [...unknown] };
  }

  /* ================= Dosya sınırları ================= */
  // Büyük bir dosya, özellikle telefonda sekmeyi kilitleyip o anki çalışmayı kaybettirebilir. Okumadan önce:
  // dosya boyutu (app.js), Office/Excel'de açılmış toplam içerik ve parça sayısı (zip dizini), PDF'te sayfa sayısı.
  const MB = 1024 * 1024;
  const LIMITS = {
    file: { sheet: 30 * MB, office: 40 * MB, pdf: 60 * MB, text: 20 * MB },
    inflated: 250 * MB, // Office/Excel dosyası açıldığında toplam içerik
    entries: 10000, // zip içindeki parça sayısı
    pdfPages: 500,
  };
  const limitError = (code, extra) => Object.assign(new Error(code), { code }, extra || {});
  /**
   * Zip'in (xlsx, docx, pptx, ods) merkezi dizininden açılmış toplam boyutu ve parça sayısını okur;
   * hiçbir parçayı açmaz. Zip değilse null. ZIP64 (4 GB üstü alanlar) "çok büyük" sayılır.
   */
  function zipInflated(bytes) {
    const n = bytes.length;
    if (n < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
    const u16 = o => bytes[o] | (bytes[o + 1] << 8), u32 = o => (u16(o) | (u16(o + 2) << 16)) >>> 0;
    let eocd = -1;
    for (let o = n - 22; o >= Math.max(0, n - 22 - 65535); o--) if (u32(o) === 0x06054b50) { eocd = o; break; }
    if (eocd < 0) return null;
    const count = u16(eocd + 10), cdSize = u32(eocd + 12), cdOff = u32(eocd + 16);
    if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) return { total: Infinity, entries: count, zip64: true };
    let o = cdOff, total = 0, entries = 0;
    while (o + 46 <= n && u32(o) === 0x02014b50) {
      const size = u32(o + 24);
      if (size === 0xffffffff) return { total: Infinity, entries, zip64: true };
      total += size; entries++;
      o += 46 + u16(o + 28) + u16(o + 30) + u16(o + 32);
    }
    return { total, entries, zip64: false };
  }
  /** Zip açılmadan önce çağrılır; sınırı aşarsa code: 'too_big_inflated' hatası atar. */
  function checkZip(bytes, limits = LIMITS) {
    const z = zipInflated(bytes);
    if (z && (z.total > limits.inflated || z.entries > limits.entries)) throw limitError('too_big_inflated', { total: z.total, entries: z.entries });
    return z;
  }
  /** Dosya türünün okuma öncesi boyut sınırı (bayt). */
  function fileLimit(ext, limits = LIMITS) {
    if (['xlsx', 'xlsm', 'xls', 'ods'].includes(ext)) return limits.file.sheet;
    if (['docx', 'pptx'].includes(ext)) return limits.file.office;
    if (ext === 'pdf') return limits.file.pdf;
    return limits.file.text;
  }

  return {
    VERSION, CATS, DEFAULT_CATS,
    tl, clean, slug, colName, normHeader, foldText, makeFinder, decodeText, parseJSON, stringifyJSON,
    validTCKN, validVKN, validIBAN, luhn, isCodeLike,
    suggestColumns, newKey, randomFactor, checkFactor, setFactor, upgradeKey, mergeKeys, commit, allEntries,
    maskText, maskBook, toAOA, toTSV, toCSV, cellValue, partsToText,
    restoreText, restoreValue, restoredToText,
    parseNumber, formatNumber, parseDate, formatDate, fmtLocal, addDays, niceStep, bucketLabel,
    makeProfile, applyProfile, profileScore, validProfile,
    encryptKey, decryptKey, parseTable, makeSheet,
    maskTexts, entryFor, xmlScan, xmlApply, decodeXml, encodeXml, redistribute, localName, structFields, maskStruct, restoreStruct, walkJSON, decimalsOf: n => decimalsOf(n), roundest,
    LIMITS, limitError, zipInflated, checkZip, fileLimit
  };
});
