/*
 * Sırdaş çekirdeği
 * Web arayüzü, arka plan hesaplayıcısı (Worker), MCP sunucusu ve testler bu dosyayı ortak kullanır.
 * DOM'a ve ağa dokunmaz: girdi alır, sonuç döndürür. Tarayıcıda `Sirdas`, Node'da `require('./core.js')`.
 * Metin dosyasının kodlaması, CSV ayrıştırma, ayraç ve başlık anahtarı portföyün ortak içe aktarma paketinden gelir
 * (src/ice-aktarma.mjs → üretilen src/ice-aktarma.js; tarayıcıda core.js'ten önce yüklenir). Bu işler burada yeniden yazılmaz.
 *
 * Bölümler:
 *  1. Metin yardımcıları      6. Tablo maskeleme (maskBook)
 *  2. Doğrulayıcılar          7. Geri açma (restoreText, restoreValue)
 *  3. Otomatik tespit         8. Şablonlar (profiller)
 *  4. Anahtar ve defter       9. Şifreleme
 *  5. Sayı ve tarih          10. Tablo okuma yardımcıları
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const IA = node ? require('./ice-aktarma.js') : root.IceAktarma;
  if (!IA) throw new Error('src/ice-aktarma.js core.js\'ten önce yüklenmeli');
  const api = factory(IA);
  if (node) module.exports = api;
  else root.Sirdas = api;
})(typeof self !== 'undefined' ? self : this, function (IA) {
  'use strict';
  const VERSION = '1.4.1';

  /* ---------------- 1. Metin yardımcıları ---------------- */
  const TR_LOW = /[I\x80-\uffff]/; // yalnız bunlar Türkçe küçültmede farklı davranır; öteki metin hızlı yoldan geçer
  const tl = s => (TR_LOW.test(s = String(s)) ? s.toLocaleLowerCase('tr') : s.toLowerCase());
  const clean = s => tl(s).replace(/\s+/g, ' ').trim();
  const digits = s => String(s).replace(/\D/g, '');
  const normValue = s => String(s).replace(/\s+/g, ' ').trim();
  // Başlık anahtarı ortak paketten: "EMAIL" → email, "IBAN" → iban, "TC KIMLIK" → tc_kimlik, "Adı Soyadı" → adi_soyadi.
  // Eskiden tr küçültmesi kullanılıyordu ("EMAIL" → "emaıl") ve büyük harfli kişisel veri sütunu tanınmıyordu (1.3.5).
  // Sözcükler "_" ile ayrılır; anahtarı sözcüklerine ayırmak için headWords. Paket Latin dışı harfleri atar; yalnız Latin
  // dışı harfli başlık ("Имя") boş anahtar alıp başka sütunla karışmasın diye o durumda harfleri korunur.
  const normHeader = h => IA.baslikAnahtari(h) || String(h ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
  const headWords = h => normHeader(h).split('_').filter(Boolean);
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
  const foldText = s => (/[\x80-\uffff]/.test(s = String(s)) ? s.replace(/[^\x00-@[-`{-\x7fa-z]/g, foldCh) : s.toLowerCase());
  /** Aksanı koruyan, yalnız büyük/küçük harf ve i/ı farkını silen biçim: "kuş" ile "kus" ayrımı için. */
  const caseText = s => String(s).replace(/[^\x00-@[-`{-\x7fa-z]/g, lowCh).replace(/\s+/g, ' ');
  /** Harf harf aynı mı? "BRIDGE" ile "Bridge" aynıdır; "kız" ile "kiz" ayrı değerdir. */
  function sameWriting(a, b) {
    a = normValue(a); b = normValue(b); if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (tl(a[i]) !== tl(b[i]) && !((a[i] === 'I' || b[i] === 'I') && a[i] !== 'İ' && b[i] !== 'İ' && lowCh(a[i]) === 'i' && lowCh(b[i]) === 'i')) return false;
    return true;
  }
  /** Yalnız ı/i farkını koruyan biçim: "KIL" kıl, "KİL" kil; aksan ve büyük harf farkı yok. İki ayrı kişinin adı buna göre ayrılır. */
  const dotKey = x => evenApos(tl(x)).normalize('NFD').replace(/\p{M}/gu, '');
  /** Yalnız ı/i farkı olan iki gizli addan (Ali Kıl, Ali Kil) metindeki hangisi: { item } ya da ayırt edilemiyorsa { vague }. */
  function whichTwin(m) {
    const ws = m.text.match(/\p{L}+/gu) || [], fit = it => { const v = it.v.match(/\p{L}+/gu) || [], d = new Set(v.map(dotKey)), f = new Set(v.map(foldText)); return ws.every(w => d.has(dotKey(w)) || !f.has(foldText(w))); };
    const ok = [m.item, ...m.item.twins].filter(fit); return ok.length ? { ...m, item: ok[0] } : { ...m, vague: true };
  }
  const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}­​-‍⁠﻿]*/gu;
  const wordsOf = f => { const o = []; for (const m of f.matchAll(WORD)) o.push({ a: m.index, b: m.index + m[0].length, w: m[0].replace(SKIPMARK, '') }); return o; };
  // Kesme işaretsiz yazılmış ekler (katlanmış harflerle: ı→i, ü→u, ğ→g). Çekim ekleri kesin, türetme ekleri belirsiz sayılır.
  const SFX = /^(?=.)(?:l[ae]r)?(?:[iu]m[iu]z|[iu]n[iu]z|m[iu]z|n[iu]z|s[iu])?(?:n?[dt][ae](?:n|ki(?:l[ae]r)?(?:n?[iu]n?)?)?|n?[iu]n|[yn]?[iu]|[yn]?[ae]|y?l[ae])?(?:[dt][iu]r|y?[dt][iu]|y?s[ae])?$/;
  const SFX_AYRI = /^(?:l[iu](?:l[ae]r)?|s[iu]z|c[iu]|l[iu]k|[cs][ae]|e?s|[iu]m)(?:n?[dt][ae]n?|n?[iu]n|[yn]?[iuae])?$/;
  const LEGAL = new Set('a s as ltd sti san tic ve limited sirketi anonim sanayi ticaret pazarlama holding inc llc llp gmbh ag corp corporation co company plc bv nv sa srl spa'.split(' '));
  const SOFT = /^(?:\s*|[-_‐-―/.·]|\s[-‐-―/]\s)$/;
  const LINK = /[\s_\u2010-\u2015-]/g; // "C++ Ekibi" ile "C++-Ekibi" arasındaki fark yalnız bunlardır
  const APOS = /['’‘ʼ`´]/g, evenApos = x => x.replace(APOS, "'"); // O'Brien ile O’Brien aynı yazılıştır
  /** Adın iki sözcüğü arası, tam ad aramasında: boşluk boşluktur, tire yerine boşluk yazılmış olabilir, kesme işaretinin türü önemsizdir. */
  const joins = (st, sp) => (sp === ' ' ? /^[ \u00a0]{1,3}$/.test(st) : evenApos(sp) === "'" ? evenApos(st) === "'" : /^(?:[ \u00a0]?[-‐-―][ \u00a0]?|[ \u00a0])$/.test(st));
  const QUOTED = /^(?=.{1,4}$)(?:[\s"'“”„«»‘’()/\\·*]+|\.)$/u, LISTED = /^(?=.{1,4}$)[\s"'“”„«»‘’(),;:.&+|-]+$/u;
  /** İki sözcüğün arası, değerdekine göre: 0 aynı · 1 yazım farkı (Mavi-Köprü, Mavi "Köprü", mavi.kopru) · 2 belirsiz (Mavi, Köprü: liste de olabilir) · 3 başka */
  function gapClass(st, sep) {
    if (st === sep) return 0;
    const h1 = st.replace(LINK, ''), h2 = sep.replace(LINK, '');
    if (h1 && h1 === h2) return 1;
    if (!h2) return !h1 ? (SOFT.test(st) && SOFT.test(sep) ? 1 : 3) : QUOTED.test(st) ? 1 : LISTED.test(st) ? 2 : 3;
    return 3;
  }
  const CUR = 'TL|TRY|USD|EUR|GBP|lira|[₺$€£]';
  // Para birimi sayıyla aynı satırdadır: "296.772 TL\n2. madde" içindeki 2 tutar değildir.
  const CUR_PRE = new RegExp('(?:[₺$€£]|(?<!\\p{L})(?:TL|TRY|USD|EUR|GBP|lira))[^\\S\\r\\n]?[-−]?$', 'iu'), CUR_POST = new RegExp(`^[^\\S\\r\\n]?(?:${CUR})(?!\\p{L})`, 'iu');
  const OWNED = /\d[^\S\r\n]?(?:(?:bin|milyon|milyar|million|billion|thousand|mn|mr|bn|k|m|b)[^\S\r\n]?)?$/iu;
  /** Sayıdan önceki para birimi ("TL 500", "₺500") ya da ''. "3000 TL 2 müşteri" içindeki TL önceki sayınındır. */
  function curBefore(str, a) {
    const s = str.slice(Math.max(0, a - 24), a), m = s.match(CUR_PRE); if (!m) return '';
    return /[^\S\r\n]/.test(m[0]) && OWNED.test(s.slice(0, m.index)) ? '' : m[0];
  }
  /** Sayıdan sonraki para birimi ("500 TL") ya da ''. "2 müşteri" ve "2 $500" içindeki 2 tutar değildir. */
  function curAfter(str, b) { const s = str.slice(b, b + 12), m = s.match(CUR_POST); return !m || (/^\s[₺$€£]$/.test(m[0]) && /^\d/.test(s.slice(m[0].length))) ? '' : m[0]; }
  const NOT_LETTER_NUM = new RegExp(`(?:${CUR}|bin|milyon|milyar|million|billion|thousand|mn|mr)`, 'giu');
  const MULT = { bin: 1e3, k: 1e3, thousand: 1e3, milyon: 1e6, mn: 1e6, m: 1e6, million: 1e6, milyar: 1e9, mr: 1e9, b: 1e9, billion: 1e9, bn: 1e9 };
  const MULT_RE = /^[^\S\r\n]?(bin|milyon|milyar|million|billion|thousand|mn|mr|bn|k|m|b)(?![\p{L}\p{N}])/iu;
  /**
   * "Mavi%20K%C3%B6pr%C3%BC" → { text: "Mavi Köprü", at: [her harfin asıl metindeki yeri, sonda uzunluk] }; UTF-8 olmayan bayt Türkçe Windows sayılır.
   */
  function decodePercent(str) {
    if (!/%[0-9a-f]{2}/i.test(str)) return null;
    let text = '', last = 0; const at = [], add = (t, p, step) => { for (let i = 0; i < t.length; i++) { at.push(p + (step ? i : 0)); } text += t; };
    for (const m of str.matchAll(/(?:%[0-9a-f]{2})+/gi)) {
      add(str.slice(last, m.index).replace(/\+/g, ' '), last, true); last = m.index + m[0].length;
      const bytes = Uint8Array.from(m[0].match(/[0-9a-f]{2}/gi), x => parseInt(x, 16));
      for (let i = 0; i < bytes.length;) {
        const n = bytes[i] < 0x80 ? 1 : bytes[i] >= 0xf0 ? 4 : bytes[i] >= 0xe0 ? 3 : 2; let t = null, k = n;
        try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(i, i + n)); } catch { k = 1; t = new TextDecoder('windows-1254').decode(bytes.subarray(i, i + 1)); }
        add(t, m.index + i * 3); i += k;
      }
    }
    add(str.slice(last).replace(/\+/g, ' '), last, true); at.push(str.length); return { text, at };
  }
  const canonNum = n => String(Number(Math.abs(n).toPrecision(12)));
  /** Bir sayı yazımının olası değerleri: "412.345" hem 412345 hem 412,345 olabilir. */
  function numReadings(body) {
    const s = body.replace(/[ \u00a0\u2009\u202f'’]/g, '');
    if (/^\d+$/.test(s)) return [Number(s)];
    const seps = s.match(/[.,]/g); if (!seps) return []; const last = seps[seps.length - 1], out = [];
    if (/^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/.test(s)) out.push(Number(s.replace(/[.,]/g, '')));
    if (seps.filter(x => x === last).length === 1) { const i = s.lastIndexOf(last); out.push(Number(s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1))); }
    return out;
  }
  const NUM_RE = /(?<![\d.,])(?:\d{1,3}(?:[ \u00a0\u2009\u202f'’]\d{3})+(?!\d)(?:[.,]\d+)?|\d+(?:[.,]\d+)*)/g;
  /** Metindeki sayılar: [{ index, text, ns:[olası değer], cur, odd }] (odd: kodun, tarihin ya da yüzdenin parçası olabilir) */
  function numbersIn(str) {
    const out = [];
    const push = (a, body) => {
      if (/^0\d/.test(body)) return;
      let b = a + body.length; const ns = numReadings(body); if (!ns.length) return;
      const pre = str.slice(Math.max(0, a - 7), a), rest = str.slice(b, b + 12), mu = rest.match(MULT_RE);
      const len = mu ? body.length + mu[0].length : body.length, after = mu ? str.slice(b + mu[0].length, b + mu[0].length + 6) : rest;
      const cur = !!curBefore(str, a) || !!curAfter(str, b + (mu ? mu[0].length : 0));
      const odd = (/[\p{L}\p{N}]$/u.test(pre) && !cur) || /[\p{L}\p{N}][-/._#]$/u.test(pre) || /^[-/._#:][\p{L}\p{N}]/u.test(after) || /%\s?$/.test(pre) || /^\s?%/.test(after);
      if (mu) out.push({ index: a, text: str.slice(a, a + len), ns: ns.map(n => n * MULT[mu[1].toLowerCase()]), cur: true, odd: false, tol: 0.5 * 10 ** -(body.match(/[.,](\d+)$/) || [, ''])[1].length * MULT[mu[1].toLowerCase()], sig: sigDigits(body) });
      const zeros = cur && /^[\d.,\s]+$/.test(body) && Number.isInteger(ns[0]) ? String(ns[0]).match(/0*$/)[0].length : 0;
      out.push({ index: a, text: body, ns, cur, odd, ...(zeros >= 2 ? { tol: 0.5 * 10 ** zeros, sig: String(ns[0]).length - zeros, flat: true } : {}) });
    };
    for (const m of str.matchAll(NUM_RE)) {
      push(m.index, m[0]);
      if (/[ \u00a0\u2009\u202f'’]/.test(m[0])) for (const x of m[0].matchAll(/\d+(?:[.,]\d+)?/g)) push(m.index + x.index, x[0]);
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
  // Yalnız aramada kullanılan yazılışlar: 20260302, 2026 Mart 2 · günü belli, yılı yok: 2 Mart, March 2, 02.03
  const DATE_MORE = new RegExp(`(?<!\\d)((?:19|20)\\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])(?!\\d)|(?<![\\d.,/-])((?:19|20)\\d{2})[\\s._-]{1,2}(${MON_SRC})\\.?[\\s._-]{1,2}(\\d{1,2})(?![\\d\\p{L}])|(?<!\\d)(\\d{2})(\\d{2})((?:19|20)\\d{2})(?!\\d)|(?<!\\d)(\\d{2})(\\d{2})(\\d{2})(?!\\d)`, 'gu');
  const DAY_ONLY = new RegExp(`(?<![\\p{L}\\p{N}.,/%-])(?:(\\d{1,2})(?:st|nd|rd|th)?[\\s._-]{0,2}(${MON_SRC})(?:['’]?(?:[dt][ae](?:n|ki)?|[iu]n?))?|(?<![\\p{L}])(${MON_SRC})\\.?\\s(\\d{1,2})(?:st|nd|rd|th)?|(0[1-9]|[12]\\d|3[01])\\.(0[1-9]|1[0-2])\\.?)(?![\\p{L}\\d]|[.,/-]\\d|\\s?%|\\s\\d{4})`, 'gu');
  const escLit = s => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  const isDate = v => v instanceof Date && !isNaN(v);

  /**
   * Gizlenen değerleri arayan bulucu. items: [{ v, label, key?, raw?, force?, known? }]
   *  raw: Excel'deki ham sayı ya da tarih · force: kullanıcı elle ekledi, ne kadar kısa olsa da gizlenir
   *  known: önceki dosyalardan gelen anahtar değeri; yalnız kesin eşleşirse sayılır
   * lang: "12.500" gibi iki okumalı gizli sayının hangi değer olduğunu dil belirler (Türkçede 12500)
   * find(str) → [{ index, text, item, sure, kind }] (sıralı, çakışmaz) · findRaw(sayı|tarih) → { item, sure, kind } | null
   */
  const endOf = m => m.index + m.text.length, overlaps = (x, y) => x.index < endOf(y) && y.index < endOf(x), covers = (x, y) => x.index <= y.index && endOf(x) >= endOf(y);
  /**
   * Tam "Soyad, Ad" eşleşmelerini (find sonucundaki reversed) bitmiş gizlemenin üstüne yerleştirir. DEĞİŞMEZ KURAL yapıdan gelir: öteki kuralların
   * gizlediği parçanın yerini ancak onun bütün harf ve rakamlarını birlikte örten eşleşmeler alır (alt alta "Öz, Ali / Öz, Ali" listesinde satır sonunu aşan "Ali⏎Öz"),
   * yoksa eşleşme uygulanmaz; gizlenmiş hiçbir harf açılmaz. Satır sonunu ya da sekmeyi aşan parça ("Su⏎YILMAZ") ise kesilir: ters yazılışın dışında kalan ucu
   * kendi kişisinin parçası olarak gizli kalır (rest). Yoksa bir satırdaki kayma bütün listeye yayılıp soyadını önceki, adı sonraki kişiye bağlardı.
   * spans: gizli parçalar ({ index, text }). Dönüş: uygulanacaklar ve beş birimli adın açıkta kalan sözcükleri (bildirilir).
   */
  function placeReversed(hits, spans) {
    let put = hits.reversed || [];
    const cuttable = s => !s.solid && /[\r\n\t]/.test(s.text);
    const held = s => { if (!put.some(m => overlaps(m, s)) || cuttable(s)) return true; for (let i = 0; i < s.text.length; i++) if (/[\p{L}\p{N}@]/u.test(s.text[i]) && !put.some(m => m.index <= s.index + i && endOf(m) > s.index + i)) return false; return true; };
    for (let n = -1; n !== put.length;) { n = put.length; const cut = spans.filter(s => !held(s)); put = put.filter(m => !cut.some(s => overlaps(s, m))); }
    const all = spans.concat(put), open = [];
    const told = hits.whole && hits.whole.length ? all.concat(hits.filter(m => m.piece)) : all; for (const m of hits.whole || []) for (const w of m.words) if (w.text.length > 1 && !told.some(s => overlaps(s, w)) && !open.some(o => o.index === w.index)) open.push({ ...w, item: m.item, sure: false, kind: 'name', piece: true, torn: true });
    const rest = []; for (const s of spans) if (cuttable(s) && put.some(m => overlaps(m, s))) {
      let at = s.index; for (const m of put.filter(m => overlaps(m, s)).concat({ index: endOf(s), text: '' }).sort((x, y) => x.index - y.index)) {
        if (m.index > at) { const t = s.text.slice(at - s.index, m.index - s.index), w = t.match(/[\p{L}\p{N}](?:[\s\S]*[\p{L}\p{N}])?/u); if (w) rest.push({ index: at + w.index, text: w[0], of: s }); }
        at = Math.max(at, endOf(m));
      }
    }
    return { put, open, rest };
  }
  /** Aynı iş, parçalara bölünmüş metin için (tablo hücresi, JSON ve XML alanı): tag(m) etiketleri verir ya da null (kullanıcı açık bıraktı). */
  function placeParts(str, parts, hits, tag, led) {
    if (!(hits.reversed || []).length && !(hits.whole || []).length) return { parts, put: 0, open: [] };
    let at = 0; const spans = []; for (const p of parts) { const text = typeof p === 'string' ? p : String(p.v); if (typeof p !== 'string') spans.push({ index: at, text, p, solid: !p.t || !!(led.byToken(p.t) || {}).part }); at += text.length; }
    if (at !== str.length) return { parts, put: 0, open: [] };
    const r = placeReversed(hits, spans), dene = r.put.map(tag); for (const p of dene.flat()) if (p && p.t) led.drop(p.t);
    if (!r.put.length || dene.some(p => !p)) return { parts, put: 0, open: r.open };
    const kisi = new Map(r.rest.map(x => [x.of, led.byToken(x.of.p.t)]));
    for (const s of spans) if (r.put.some(m => overlaps(m, s)) && s.p.t) led.drop(s.p.t); // yerini bırakan etiket: kişinin _SON, _ILK etiketi yanlış parçada takılı kalmasın
    const done = r.put.map(m => ({ index: m.index, text: m.text, p: tag(m) })), cut = r.rest.map(x => ({ index: x.index, text: x.text, p: { t: led.get(kisi.get(x.of).cat, x.text, 'AD|' + clean(x.text)).token, v: x.text } }));
    const o = []; let last = 0; for (const s of spans.filter(s => !done.some(d => overlaps(d, s))).concat(done, cut).sort((x, y) => x.index - y.index)) { if (s.index > last) o.push(str.slice(last, s.index)); o.push(...[].concat(s.p)); last = endOf(s); }
    if (last < str.length) o.push(str.slice(last)); return { parts: o, put: done.length, open: r.open };
  }
  // "Sayın Çelik, Pınar Hanım sizi arayacak": hitap edilen Çelik ile Pınar Hanım ayrı kişilerdir.
  const SENTENCE_WORD = /^(?=\p{L}{6})(?!\p{Lu}{2}).*(?:y[aeıiuü]|n[ıiuü]|[dt][ae]n?|[ıiuü])$|^(?!\p{Lu}{2}).{8,}$/u; // "Toplantıya", "Siparişi": cümle başındaki ekli sözcük ad değildir
  const HITAP_PRE = /(?:Sayın|Sn\.|Merhaba|Sevgili|Dear)[ \u00a0]+$/u, HITAP_POST = /^[ \u00a0]+(?:Bey|Hanım)(?!\p{L})/u;
  function makeFinder(items, lang) {
    const root = { k: new Map(), t: null }, nums = new Map(), days = new Map(), runs = new Map(), monthDays = new Map();
    let size = 0, sortedNums = null;
    const putDay = (d, it) => { if (!days.has(d)) days.set(d, it); const k = d.slice(d.indexOf('-') + 1); if (!monthDays.has(k)) monthDays.set(k, it); };
    const put = (ws, seps, o) => { let n = root; for (const w of ws) { let x = n.k.get(w); if (!x) n.k.set(w, x = { k: new Map(), t: null }); n = x; } n.t = n.t || [];
      // Aynı ilk sözcüğü paylaşan binlerce firma ("Firma 1 … A.Ş.") tek düğümde birikmesin: ad parçası için bir temsilci yeter.
      const id = o.kind + (o.cap ? 'c' : '') + (o.order ? 'o' : '') + (o.strict ? 's' + o.cut : '') + (o.variant ? 'v' : o.cs + o.pre + o.post) + seps.join('|'); const had = n.ids && n.ids.get(id); if (had) { const a = had.item, b = o.item; if (a !== b && a.v.length === b.v.length && dotKey(a.v) !== dotKey(b.v) && foldText(a.v) === foldText(b.v) && !(a.twins || []).includes(b)) (a.twins = a.twins || []).push(b); return; } (n.ids = n.ids || new Map()).set(id, o);
      n.t.push(Object.assign(o, { seps, n: ws.length })); size++; };
    const addNum = (n, it) => {
      if (!isFinite(n) || n === 0) return;
      const a = Math.abs(n), set = (x, own) => { const k = canonNum(x); const e = nums.get(k); if (!e || (own && !e.own)) nums.set(k, { item: it, own }); };
      set(a, true); if (a >= 1000) for (const d of [0, 1, 2]) set(Math.round(a * 10 ** d) / 10 ** d, false);
    };
    for (const it of items) {
      const v = normValue(it.v); if (!/[\p{L}\p{N}]/u.test(v)) continue;
      const it2 = Object.assign(it, { v, key: it.key || 'V|' + clean(v) }); // aynı nesne: etiketi sonradan konabilir
      if (isDate(it.raw)) { putDay(dayKey(it.raw.getFullYear(), it.raw.getMonth() + 1, it.raw.getDate()), it2); continue; }
      const dt = datesIn(v); if (dt.length === 1 && /^[T\s]*[\d:.+Z-]*$/.test(v.replace(dt[0].text, ''))) { for (const d of dt[0].days) putDay(d, it2); continue; }
      const f = foldText(v), ws = wordsOf(f), letters = /\p{L}/u.test(v), code = /^\d+$/.test(v);
      let isNum = true;
      if (typeof it.raw === 'number') addNum(it.raw, it2);
      else if (parseNumber(v) && !/^0\d|%/.test(v) && !/\p{L}/u.test(v.replace(NOT_LETTER_NUM, ''))) {
        const x = numbersIn(v)[0], p = parseNumber(v, lang), n = p && Math.abs(p.n) * multOf(p.style);
        // "12.500" 12500'dür; 12,5 okuması "12,5%" ile yanlış eşleşirdi. Ters yönde ("12,500" ondalık sanılırsa) büyük okuma da aranır.
        if (x) for (const q of x.ns) if (x.ns.length === 1 || !p || q >= 1000 || canonNum(q) === canonNum(n)) addNum(q, it2);
      } else isNum = false;
      if (!letters && !code && isNum) continue; // "30:00", "0532 123 45 67", "2026/145" sözcük gibi aranır
      const seps = ws.slice(1).map((w, i) => f.slice(ws[i].b, w.a).replace(/\s+/g, ' ')), key = ws.map(w => w.w);
      const base = { item: it2, pre: f.slice(0, ws[0].a), post: f.slice(ws[ws.length - 1].b), cs: caseText(v.slice(ws[0].a, ws[ws.length - 1].b)), len: v.length, letters };
      const yearLike = code && isNum && /^(?:19|20)\d{2}$/.test(v); // "2026 yılı", tutar 2026 diye gizlenmez; listelenir
      const sure = !!it.force || (letters ? [...v].length >= 3 : !yearLike && v.replace(/\D/g, '').length >= (code ? 4 : 5));
      put(key, seps, Object.assign({}, base, { sure, kind: yearLike ? 'year' : 'short' }));
      const joined = key.join('');
      if (/^(?:[a-z]{2})?\d{7,}$/.test(joined)) { runs.set(joined, it2); if (/^\d{10,13}$/.test(joined)) runs.set('T' + joined.slice(-10), it2); if (/^[a-z]{2}\d{14,}$/.test(joined)) runs.set(joined.slice(2), it2); } // ülke kodu yazılmamış IBAN da aynı hesaptır · telefon, IBAN, uzun no: "0532 123 45 67" = "05321234567" = "+90 532 …"
      if (!letters) continue;
      if (key.length > 1) put([joined], [], Object.assign({}, base, { sure: sure && joined.length >= 6, kind: 'short', variant: true }));
      // "Öztürk, Mehmet" ve "ÖZTÜRK Mehmet": soyadı önde yazılmış aynı kişi.
      if (key.length >= 2 && key.length <= 4 && key[0] !== key[key.length - 1] && key.every(w => /^\p{L}{2,}$/u.test(w) && !LEGAL.has(w))) {
        const n = key.length, long = key.every(w => w.length >= 3), core = Object.assign({}, base, { pre: '', post: '', variant: true }), turn = (ix, sure) => put(ix.map(i => key[i]), key.slice(1).map(() => ' '), Object.assign({}, core, { sure, kind: 'order', order: true }));
        if (n < 4) turn([n - 1, ...key.keys()].slice(0, n), long);
        // Üç sözcüklü ad: "Çınar Öz Derya" (soyadı iki sözcük), karışık sıra, ortası atlanmış ("Derya Öz") ya da baş harfle ("Derya Ç. Öz") yazılmış hali.
        if (n === 3) { turn([1, 2, 0], long); for (const ix of [[0, 2, 1], [1, 0, 2], [2, 1, 0]]) turn(ix, false); }
        if (n > 2) { put([key[0], key[n - 1]], [' '], Object.assign({}, core, { sure: false, kind: 'name', cap: true })); put([key[0], ...key.slice(1, -1).map(w => w[0]), key[n - 1]], key.slice(1).map(() => ' '), Object.assign({}, core, { sure: false, kind: 'name', cap: true, init: true })); }
      }
      // Son güvence: gizlenen çok sözcüklü adın her sözcüğü ("Ayşe Demir" → Ayşe, Demir) tek başına da aranır. Kendiliğinden gizlenmez
      // (aynı soyadı taşıyan başka biri olabilir), ama açıkta kaldığı her yer sayısıyla ve yeriyle "bak" listesine düşer; karar kullanıcınındır.
      // Kesmeli ve tireli soyadı tek birimdir: "Sean O'Brien" iki, "Mehmet Ali Can Er-Yurt" dört birim. Kesmeden önceki tek harf (O', D') tek başına aranmaz.
      const apos = i => key[i].length === 1 && /^['’‘ʼ`´]$/.test(seps[i] || ''), starts = [...key.keys()].filter(i => !i || seps[i - 1] === ' ');
      const nameLike = key.length <= 8 && starts.length <= 5 && key.every((w, i) => /^\p{L}+$/u.test(w) && !LEGAL.has(w) && (w.length > 1 || apos(i))) && seps.every(x => /^(?: |[-‐-―]|['’‘ʼ`´])$/.test(x));
      if (nameLike) {
        // Tam "Soyad, Ad" yazılışı ("Koç, Elif Su", "O'Brien, Sean", "Kaya Demir, Mehmet Ali"): bütün sözcükler yerinde, virgül tam soyadının arkasında (cut).
        // Kesme işareti başka yazılmış tam ad ("Sean O’Brien") da böyle aranır (cut 0). İkisi de find'ın sonucuna karışmaz, "reversed" listesinde ayrı döner.
        const n = key.length, up = ws.map(w => /\p{Lu}/u.test(v[w.a])), long = n < 4 && key.every(w => w.length > 2), kesme = starts.length === 2 && seps.some(x => evenApos(x) === "'") && starts.every((s, q) => key.slice(s, starts[q + 1]).join('').length > 2), all = [...key.keys()], units = starts.length;
        for (const s of starts.slice(1)) put(all.slice(s).concat(all.slice(0, s)).map(i => key[i]), seps.slice(s).concat(' ', seps.slice(0, s - 1)), Object.assign({}, base, { pre: '', post: '', variant: true, sure: true, kind: 'order', strict: true, cut: n - s, units, long, kesme, tire: seps.slice(s, n - 1).some(x => x !== ' ') && !key.slice(s).every(w => nameish(w)), front: starts.filter(i => i >= s).length, up: up.slice(s).concat(up.slice(0, s)) }));
        if (units === 5 || seps.some(x => evenApos(x) === "'")) put(key, seps, Object.assign({}, base, { pre: '', post: '', variant: true, sure: true, kind: 'name', strict: true, cut: 0, units, front: 0, up, last: key[n - 1] }));
      }
      if (key.length >= 2 && ((key.length <= 4 && key.every(w => /^\p{L}{2,}$/u.test(w) && !LEGAL.has(w))) || (nameLike && starts.length >= 2 && starts.length <= 4))) {
        const core = Object.assign({}, base, { pre: '', post: '', variant: true, sure: false, kind: 'name', piece: true });
        for (const i of key.keys()) if (apos(i) && key[i + 1]) put([key[i], key[i + 1]], [seps[i]], Object.assign({}, core, { cs: key[i] + seps[i] + key[i + 1], len: key[i + 1].length + 1 })); // "O'Brien" bütün olarak bildirilir: tek harfi sessiz kalmaz
        for (const w of new Set(key)) if (w.length > 1) put([w], [], Object.assign({}, core, { cs: w, len: w.length })); // iki harfli ad (Su, Er, Öz) da: yalnız büyük harfle ve eksiz yazılmışsa
      }
      // "Yıldırım İnşaat A.Ş." → "yıldırım inşaat" (aynı firma); tek sözcüğe inerse ("Yıldırım") belirsizdir.
      let n = key.length; while (n > 1 && LEGAL.has(key[n - 1])) n--;
      if (n < key.length) {
        const core = Object.assign({}, base, { pre: '', post: '', variant: true });
        if (n > 1) put(key.slice(0, n), seps.slice(0, n - 1), Object.assign({}, core, { sure: true, kind: 'name' }));
        if (key[0].length >= 4) put(key.slice(0, 1), [], Object.assign({}, core, { sure: false, kind: 'name', cap: n > 1 }));
      }
    }
    const year = n => Number.isInteger(n) && n >= 1900 && n <= 2099;
    /** Gizli sayının yuvarlanmış yazılışı ("412 bin TL", 412345 için). Pencereye çok değer düşüyorsa hiçbirini ele vermez. */
    const roundHit = n => {
      if (!n.tol || n.odd || n.sig < (n.flat ? 3 : 2)) return null;
      if (!sortedNums) sortedNums = [...nums].filter(([, e]) => e.own && !e.item.known).map(([k, e]) => [Number(k), e.item]).sort((x, y) => x[0] - y[0]);
      const v = n.ns[n.ns.length - 1], x = n.flat ? n.ns[0] : v, a = sortedNums; let lo = 0, hi = a.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid][0] < x - n.tol) lo = mid + 1; else hi = mid; }
      const last = a[lo + 3]; return lo < a.length && a[lo][0] <= x + n.tol && a[lo][0] >= 1000 && !(last && last[0] <= x + n.tol) ? { item: a[lo][1], sure: false, kind: 'round' } : null;
    };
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
        const it = runs.get(w) || (/^(?:\d{10,13}|00\d{12})$/.test(w) && runs.get('T' + w.slice(-10)));
        if (it) { let a = gs[i].a; const b = gs[j].b; if (f[a - 1] === '+' && /^\d{11,}$/.test(w)) a--; if (f[a - 1] === '(' && /^[^(]*\)/.test(f.slice(a, b))) a--; // "+90 532 …" ve "(0532) …" bütün olarak gizlenir
          out.push({ index: a, text: str.slice(a, b), item: it, sure: true, kind: 'number' }); break; }
      }
    }
    const dayHit = ds => { for (const d of ds) if (days.has(d)) return { item: days.get(d), sure: true, kind: 'date' }; return null; };
    /** Sözcükleri harf-rakam ve küçük-büyük harf sınırından böler: "2026Zümrüt" → 2026 + Zümrüt. Bölünen yer yoksa null. */
    function splitWords(str, ws) {
      const o = []; let any = false;
      for (const w of ws) {
        const raw = str.slice(w.a, w.b), cut = []; if (raw.length !== w.w.length) { o.push(w); continue; }
        for (const m of raw.matchAll(/(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})|(?<=\p{Ll})(?=\p{Lu})/gu)) cut.push(m.index);
        if (!cut.length) { o.push(w); continue; }
        any = true; [0, ...cut].forEach((x, i, l) => { const y = i + 1 < l.length ? l[i + 1] : raw.length; o.push({ a: w.a + x, b: w.a + y, w: w.w.slice(x, y), l: x > 0, r: y < raw.length }); });
      }
      return any ? o : null;
    }
    function findWords(str, f, out) { const ws = wordsOf(f); walk(str, f, ws, out, false); const sp = splitWords(str, ws); if (sp) walk(str, f, sp, out, true); }
    /**
     * Tam ad yazılışı kesin mi: ws[i..j] gizli adın bütün sözcükleridir. Komşu sözcük başka bir ada ait olabilirse kesin değildir
     * ("Fatma Koç, Elif Su", "Ali Er, Ferhat Kaya", "Elif, Deniz, Su" listesi): gizlenmez, bildirilir. Yoksa açık kişinin adı bozulurdu.
     */
    function exactName(str, ws, i, j, b, x) {
      const upAt = p => /\p{Lu}/u.test(str[p]), a = ws[i].a, pre = str.slice(Math.max(0, a - 40), a), post = str.slice(b, b + 40);
      if (x.cut && /(?:şirket|firma|marka|ürün|proje|mağaza|bölge|company|brand|product|project)(?: ad[ıi]| name)? $/iu.test(pre)) return false; // "Şirket adı Er, Kerem": söylenen kişi değil
      if (/[\p{L}\p{N}_@]$|[\p{L}\p{N}][-‐-―'’./\\]$|(?<!\p{L})\p{Lu}\p{M}*\.[ \u00a0]*$/u.test(pre) || /^(?:[@_/\\‐-―-]|\.[\p{L}\p{N}])/u.test(post)) return false;
      if (/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{M}'’-]*[ \u00a0]+$/u.test(pre) && x.units > 1 && !/(?<!\p{L})(?:Sayın|Bay|Bayan|Doktor|Mr|Mrs|Ms)[ \u00a0]+$/u.test(pre) && !introduces(pre.match(/([\p{L}\p{M}'’-]+)[ \u00a0]+$/u)[1])) return false;
      // Soyadının hemen önünde bilinen bir ilk ad var: "ali Koç, Elif Su", 'Fatma "Fato" Koç, Elif Su'. Soyadı o kişinindir; gizlenmez, bildirilir.
      const before = x.cut && pre.match(/(?<![\p{L}\p{N}'’-])(\p{L}{3,})[ \u00a0]+(?:["“(][\p{L} .]{1,20}["”)][ \u00a0]+)?$/u); if (before && NAMES.has(tl(before[1]))) return false;
      if (!x.cut) return !(ws[i - 1] && ws[i - 1].w === x.last && /^\s*,/.test(str.slice(ws[i - 1].b, a))); // "Taş, Su D’Arcy Taş, Ali": ortadaki "Su D’Arcy Taş" iki ayrı kişinin parçası olabilir
      const group = (p, q) => { let any = false; for (let k = p; k < q; k++) { const u = upAt(ws[k].a); any = any || u; if (x.up[k - i] && !u) return false; } return any; };
      if (!group(i, i + x.cut) || !group(i + x.cut, j + 1) || /^[ \u00a0]+\p{Lu}/u.test(post) || (/,[^\S\n]*$/.test(pre) && !((x.kesme || x.tire) && !otherName(pre)) && !isSozu(pre))) return false;
      if (x.kesme) return true; // "onayladı, D’Arcy, Emily imzaladı", "O'Brien,Rachel,Depo": kesmeli soyadı iki ilk ad olarak okunamaz
      if (x.tire) return true; // "Reddetti, Öz-Kaya, Emily, Depo"
      const caps = str.slice(a, ws[i + x.cut - 1].b), given = str.slice(ws[i + x.cut].a, b), soyad = caps.length > 1 && caps === caps.toLocaleUpperCase('tr') && /\p{Ll}/u.test(given); // "DEMİR, Su": soyadı büyük yazılmış, iki ilk ad değildir
      const first = !x.long && !soyad && !recordLine(str, a, b) && x.front === 1 && x.cut === 1 && (w => NAMES.has(w) || AMBIG.has(w))(tl(str.slice(a, ws[i].b)));
      if (x.units === 2 && first) return false; // "Deniz, Su aradı": iki ilk ad da olabilir. Bütün sözcükleri üç harf ve üstü olan ad (long) ters sıra kuralıyla zaten gizlenir
      return !((x.units === 2 || first) && /^(?:[^\S\n]*,\s*|[^\S\n]+(?:ve|ile|and|&)[^\S\n]+)\p{Lu}/u.test(post));
    }
    /**
     * Virgülden önceki söz, soyadının sahibi başka bir kişi olabilir mi ("Sean, O'Brien, Emily", "Aylin Batur, O'Connor, Emily")? İçinde bilinen bir ad varsa evet:
     * gizlenmez, bildirilir. Öteki her söz (Reddetti, Paraf, Attn, Depo, listede olmayan bir söz) için hayır: gizli kişinin kesmeli ya da tireli soyadı, virgül ve onun
     * ilk adı yan yanaysa bu tek başına güçlü işarettir; böyle bir soyadı ilk ad olarak okunamaz. Söz listesine bakılmaz.
     */
    const otherName = pre => { const m = pre.match(/((?:(?<![\p{L}'’-])\p{Lu}[\p{L}'’-]*[ \u00a0]+)*(?<![\p{L}'’-])\p{Lu}[\p{L}'’-]*)["” ]*,["“ \u00a0]*$/u); return !!m && !isSozu(pre) && m[1].split(/[ \u00a0]+/).some(w => nameish(w) && !isPlain(w)); };
    const isSozu = pre => { const m = pre.match(/(?<![\p{L}'’-])(\p{L}+)[ \u00a0]*,["“ \u00a0]*$/u); return !!m && isSozcugu(m[1]); };
    /** "ER Seda": virgül yok ama soyadı bütünüyle büyük, ilk ad değil; resmî yazılışta soyadı önde demektir. */
    const comma0 = q => /[,\t]/.test(q);
    const capsFirst = (str, ws, i, cut, b) => { const soy = str.slice(ws[i].a, ws[i + cut - 1].b), ad = str.slice(ws[i + cut].a, b); return soy.length > 1 && soy === soy.toLocaleUpperCase('tr') && /^\p{Lu}\p{M}*\p{Ll}/u.test(ad) && !/ \p{Lu}{2}/u.test(ad); };
    /** Alt alta "Soyad, Ad" listesinin satırı mı: satırda yalnız bu ad (arkasında ; | sekme ile başka alan) var ve komşu satır da aynı biçimde. */
    function recordLine(str, a, b) {
      const i = str.lastIndexOf('\n', a - 1) + 1, j = str.indexOf('\n', b), end = j < 0 ? str.length : j; if (!/^(?:[\s\-•*]|\d+[.)])*$/.test(str.slice(i, a)) || !/^[ \u00a0\r]*(?:$|[;|\t])/.test(str.slice(b, end))) return false;
      const like = l => /^(?:[\s\-•*]|\d+[.)])*\p{Lu}[\p{L}'’ -]*, ?\p{Lu}[\p{L}'’ -]*\r?(?:$|[;|\t])/u.test(l), pre = i ? str.slice(str.lastIndexOf('\n', i - 2) + 1, i - 1) : '', post = j < 0 ? '' : str.slice(j + 1, (k => (k < 0 ? str.length : k))(str.indexOf('\n', j + 1)));
      return like(pre) || like(post);
    }
    /** glue: sözcükler bölünmüş halde; yalnız bir ucu bölünme yerine denk gelen eşleşme alınır. */
    function walk(str, f, ws, out, glue) {
      const upAt = p => /\p{Lu}/u.test(str[p]);
      for (let i = 0; i < ws.length; i++) {
        let node = root, best = null, piece = null, strict = null;
        const take = m => { if (m.piece) { if (!piece || m.text.length > piece.text.length) piece = m; return; } if (!best || (m.sure && !best.sure) || (m.sure === best.sure && (m.text.length > best.text.length || (m.text.length === best.text.length && best.variant && !m.variant)))) best = m; };
        const consider = (t, j, cut, sfx) => {
          for (const x of t) {
            if (x.strict) {
              if (glue || (cut != null && (sfx !== 1 || cut < 3))) continue;
              const b = cut == null ? ws[j].b : ws[j].a + cut, text = str.slice(ws[i].a, b);
              let loose = false; const sep = q => str.slice(ws[i + q].b, ws[i + q + 1].a), comma = x.cut && (/^[ \u00a0]?,[ \u00a0]{0,3}$/.test(sep(x.cut - 1)) || (x.kesme && sep(x.cut - 1) === '\t') || (x.units === 2 && /^[ \u00a0]$/.test(sep(x.cut - 1)) && capsFirst(str, ws, i, x.cut, b)));
              if (!x.seps.every((sp, q) => (q === x.cut - 1 && comma) || joins(sep(q), sp) || (x.units === 5 && (loose = /^[ ,\u00a0]{1,3}$/.test(sep(q)))))) continue;
              const sure = !loose && !!(comma || !x.cut) && exactName(str, ws, i, j, b, x);
              if ((!sure && x.units < 5) || (strict && strict.sure && (!sure || strict.text.length >= text.length))) continue; // öteki kurallar sözcüklerini zaten bildirir
              // Beş birimli adın sözcükleri tek tek aranmaz (uzun kurum adlarında gürültü olurdu): gizlenemiyorsa açıkta kalan sözcükleri bildirilir (whole).
              strict = { index: ws[i].a, text, item: x.item, sure, kind: x.kind, variant: true, strict: true, caps: x.cut && !comma0(sep(x.cut - 1)) && / |\u00a0/.test(sep(x.cut - 1)) ? ws[i + x.cut - 1].b - ws[i].a : 0, words: x.units < 5 ? null : ws.slice(i, j + 1).map(w => ({ index: w.a, text: str.slice(w.a, Math.min(w.b, b)) })), word: sfx ? str.slice(ws[i].a, ws[j].b) : undefined };
              continue;
            }
            let gap = 0;
            for (let q = 0; q < x.seps.length && gap < 3; q++) { const st = f.slice(ws[i + q].b, ws[i + q + 1].a).replace(/\s+/g, ' '); gap = Math.max(gap, (x.order && /^,\s?$/.test(st)) || (x.init && /^\.\s?$/.test(st)) || (x.piece && evenApos(x.seps[q]) === "'" && evenApos(st) === "'") ? 0 : gapClass(st, x.seps[q])); }
            if (gap === 3) continue;
            const soft = gap > 0; let a = ws[i].a, b = cut == null ? ws[j].b : ws[j].a + cut;
            if (!x.letters && x.n === 1 && (/\d[.,:]$/.test(str.slice(Math.max(0, a - 2), a)) || /^[.,:]\d/.test(str.slice(b, b + 2)))) continue; // "7,5 kg" içindeki 7 ayrı sayı değildir
            if (glue && (!x.letters || x.len < 3 || !(ws[i].l || (cut == null && ws[j].r)))) continue;
            let sure = x.sure, kind = x.kind;
            const cs = caseText(str.slice(a, b)).replace(SKIPMARK, '');
            if (x.cap && !upAt(a)) continue;
            // Ad parçası: büyük harfle başlayan ("Demir", "DEMİR") her zaman bildirilir; küçük harfli ("demir") sıradan sözcük de olabilir,
            // yalnız 4 harf ve üstü ve yaygın sözcük değilse bildirilir (otomatik tespitteki kuralın aynısı).
            if (x.piece && (glue || (!upAt(a) && (x.len < 4 || AMBIG_F.has(ws[i].w.slice(0, cut == null ? undefined : cut)))) || (x.len < 3 && sfx === 1))) continue;
            if (x.order) { // "köprü mavi" iki ayrı sözcük olabilir; "Köprü, Mavi" ve "ÖZTÜRK Mehmet" addır
              if (sfx === 2) continue;
              for (let q = i; q <= j; q++) if (!upAt(ws[q].a)) sure = false;
              if (!sure && !str.slice(a, b).includes(',') && x.len < 8) continue;
            }
            if (!x.variant && cs !== x.cs.replace(SKIPMARK, '') && x.n < 2 && x.len < 5 && !soft) { sure = false; kind = 'spell'; }
            if (soft && (x.len < 6 || gap === 2)) { sure = false; kind = 'spell'; }
            if (glue && /\p{N}/u.test(x.cs)) { sure = false; kind = 'glue'; } // MK-001A, MK-001 olmayabilir
            if (sfx) { if (!x.letters || (x.n < 2 && cut < 4 && (cut < 2 || !upAt(a)))) continue; if (sfx === 2 || (x.n < 2 && cut < 4)) { sure = false; kind = 'suffix'; } if (!sure && kind !== 'suffix' && !x.piece) continue; }
            if (x.item.force && !sfx && !glue && gap < 2 && !x.order && x.kind !== 'name') sure = true;
            if (!sure && x.item.known && !x.piece) continue;
            if (x.pre && f.slice(a - x.pre.length, a) === x.pre) a -= x.pre.length;
            if (x.post && !sfx && f.slice(b, b + x.post.length) === x.post) b += x.post.length;
            for (const [l, q] of ['()', '“”', '«»', '""', "''", '‘’']) if (gap && str[b] === q && str.slice(a, b).split(l).length % 2 === 0) { b++; break; } else if (gap && a > 0 && str[a - 1] === l && str.slice(a, b).split(q).length % 2 === 0) { a--; break; } // Zümrüt “Konak”, “Zümrüt” Konak: tırnağın öbür ucu da değere dahildir
            const own = sure && !sfx && x.kind !== 'name' && /\p{L}/u.test(x.cs) && str.slice(a, b) !== x.item.v && (/^(?:@|\.[a-z]{2,5}(?![\p{L}\d]))/u.test(str.slice(b, b + 7)) || /[@/=?&#]$/.test(str.slice(Math.max(0, a - 1), a))); // e-posta, bağlantı, dosya adı
            take({ index: a, text: str.slice(a, b), item: x.item, sure, kind, own, variant: !!x.variant, turned: x.order, piece: x.piece, word: sfx ? str.slice(a, ws[j].b) : undefined });
          }
        };
        /** Arada harf sınırı olmadan bitişik: "ProjezümrütKonağı"; yalnız listelenir. */
        const stuck = (t, j, from) => { for (const x of t) if (x.letters && !x.variant && !x.item.known && (x.n > 1 || x.len >= 7) && x.seps.every((s, q) => gapClass(f.slice(ws[i + q].b, ws[i + q + 1].a).replace(/\s+/g, ' '), s) < 2)) take({ index: ws[i].a, text: str.slice(ws[i].a, ws[j].b), item: x.item, sure: false, kind: 'glue', from }); };
        for (let j = i; j < ws.length; j++) {
          const w = ws[j].w, raw = ws[j].b - ws[j].a === w.length;
          if (raw) for (let cut = w.length - 1; cut >= 1 && w.length - cut <= 12; cut--) {
            const n2 = node.k.get(w.slice(0, cut)); if (!n2 || !n2.t) continue;
            const s = w.slice(cut), cls = SFX.test(s) ? 1 : SFX_AYRI.test(s) ? 2 : 0; if (cls) consider(n2.t, j, cut, cls); else if (!glue && /^\p{L}+$/u.test(s)) stuck(n2.t, j);
          }
          const next = node.k.get(w); if (!next) break;
          if (next.t) consider(next.t, j, null, 0);
          // Araya giren ikinci ad: "Mehmet Öztürk" gizliyken "Mehmet Can Öztürk"
          if (!glue && i === j && ws[i + 2] && upAt(ws[i].a) && upAt(ws[i + 1].a) && upAt(ws[i + 2].a) && w.length >= 3 && ws[i + 2].w.length >= 3 && !LEGAL.has(ws[i + 1].w) && /^[^\S\n]+$/.test(f.slice(ws[i].b, ws[i + 1].a)) && /^[^\S\n]+$/.test(f.slice(ws[i + 1].b, ws[i + 2].a))) {
            const far = next.k.get(ws[i + 2].w); for (const x of (far && far.t) || []) if (x.n === 2 && x.letters && !x.variant && !x.item.known) take({ index: ws[i].a, text: str.slice(ws[i].a, ws[i + 2].b), item: x.item, sure: false, kind: 'name' });
          }
          node = next;
        }
        if (!glue && !best && ws[i].w.length > 5) for (let p = 1; p <= ws[i].w.length - 3; p++) {
          let n2 = root.k.get(ws[i].w.slice(p)); if (!n2) continue;
          if (n2.t) stuck(n2.t, i, p);
          for (let j = i + 1; j < ws.length && (n2 = n2.k.get(ws[j].w)); j++) if (n2.t) stuck(n2.t, j, p);
          if (best) break;
        }
        if (best) out.push(best);
        if (strict) out.push(strict);
        if (piece) out.push(piece); // ayrı tutulur: kesin eşleşme sonradan geri çekilirse (ters sıra) parça yine bildirilir; çakışan zaten elenir
      }
    }
    /**
     * Çakışan kesin eşleşmelerden hangileri alınır: soldaki, uzun olan. Tek istisna aynı satırdaki "Soyad, Ad Soyad" dizilişidir ("Fatma Demir, Ayşe Demir"
     * ya da "Ali Kaya, Ayşe Demir", Ayşe Kaya da gizliyken): ters sıra kuralı "Demir, Ayşe"yi alıp düz yazılmış adın soyadını açıkta bırakır; orada düz yazılış seçilir.
     * Değişmez kural (27 Aralık 2026, üçüncü tur): bu istisna dışında soldan seçimin gizlediği hiçbir harf açıkta kalamaz. Bunu sağlayan:
     * düz yazılış yalnız boşlukla ayrılmışsa sayılır (alt alta "Şahin, Mehmet / Korkmaz, Mehmet" listesindeki "Mehmet⏎Korkmaz" ya da "Brown, John / Hill, Rose" içindeki "John / Hill" bir ad değildir);
     * çakışan küme ancak açtığı sözcük kadarını yeni gizliyorsa ve açılan sözcük yalnız düşen ters sıra eşleşmesinin soyadıysa değişir.
     */
    function settle(list, pick, str) {
      let cur = pick(list, []); if (!cur.some(m => m.turned)) return cur;
      const hit = (x, y) => x.index < y.index + y.text.length && y.index < x.index + x.text.length, same = (x, y) => x.item === y.item || foldText(x.item.v) === foldText(y.item.v);
      const plain = list.filter(m => m.variant === false && /^[\p{L}\p{N}]\S*(?:[ \u00a0]+[\p{L}\p{N}]\S*)+$/u.test(m.text)), turned = list.filter(m => m.turned && plain.some(e => hit(e, m))); if (!turned.length) return cur;
      for (const drop of [turned.filter(m => plain.some(e => same(e, m) && hit(e, m))), turned]) {
        if (!drop.length) continue;
        const off = new Set(drop), alt = pick(list.filter(m => !off.has(m)), []), spans = cur.concat(alt).sort((x, y) => x.index - y.index), out = [];
        for (let i = 0; i < spans.length;) {
          const a = spans[i].index; let b = a; while (i < spans.length && (b === a || spans[i].index < b)) { b = Math.max(b, spans[i].index + spans[i].text.length); i++; }
          const inside = m => m.index >= a && m.index < b, B = cur.filter(inside), A = alt.filter(inside), over = (l, w) => l.some(m => m.index < w.b && m.index + m.text.length > w.a); let gain = 0, loss = 0;
          for (const w of wordsOf(str.slice(a, b))) { w.a += a; w.b += a; const x = over(B, w), y = over(A, w); if (y && !x) gain++; else if (x && !y) loss += over(B.filter(m => !off.has(m)), w) ? Infinity : 1; }
          out.push(...(gain && loss <= gain ? A : B));
        }
        cur = out;
      }
      return cur;
    }
    /** Bağlantıdaki "Mavi%20K%C3%B6pr%C3%BC" çözülerek aranır; eşleşen parça asıl yerine geri bağlanır. */
    function findEncoded(self, str, out) {
      const D = decodePercent(str); if (!D) return;
      for (const m of self.find(D.text, true)) { if (m.strict) continue; const a = D.at[m.index], b = D.at[m.index + m.text.length], src = str.slice(a, b); if (!/%[0-9a-f]{2}/i.test(src)) continue; out.push({ ...m, index: a, text: src, kind: m.sure ? 'url' : m.kind, own: true, word: undefined }); }
    }
    return {
      size: size + nums.size + days.size, items,
      find(str, inner) {
        str = String(str); if (!this.size || !/[\p{L}\p{N}]/u.test(str)) return [];
        const f = foldText(str), out = [], skip = [];
        if (str.includes('[')) for (const m of str.matchAll(TOKEN_IN_TEXT)) skip.push([m.index, m.index + m[0].length]);
        if (size) findWords(str, f, out);
        if (runs.size && /\d/.test(str)) findRuns(str, f, out);
        if (/\d/.test(str) && (days.size || nums.size)) {
          const ds = datesIn(str, f);
          if (days.size) {
            for (const d of ds) { const h = dayHit(d.days); if (h) out.push({ index: d.index, text: d.text, ...h }); }
            for (const m of f.matchAll(DATE_MORE)) {
              const text = str.slice(m.index, m.index + m[0].length), put = (ds, sure) => { const h = dayHit(ds.filter(d => d)); if (h && (sure || !h.item.known)) out.push({ index: m.index, text, ...h, sure, own: !m[4], ...(sure ? {} : { kind: 'day' }) }); return !!h; };
              if (m[1]) put([dayKey(+m[1], +m[2], +m[3])], true); else if (m[4]) put([dayKey(+m[4], MON.get(m[5]), +m[6])], true);
              else if (m[7]) put([dayKey(+m[9], +m[8], +m[7])], true) || put([dayKey(+m[9], +m[7], +m[8])], false); // 17112025 · 11172025
              else if (/\p{L}/u.test(str) && !curBefore(str, m.index) && !curAfter(str, m.index + 6)) put([dayKey(2000 + +m[10], +m[11], +m[12]), dayKey(2000 + +m[12], +m[11], +m[10])], false); // 251117 ve 171125 tutar da olabilir: listelenir
            }
            for (const m of f.matchAll(DAY_ONLY)) {
              const e = m.index + m[0].length, it = monthDays.get(m[1] ? `${MON.get(m[2])}-${+m[1]}` : m[3] ? `${MON.get(m[3])}-${+m[4]}` : `${+m[6]}-${+m[5]}`); if (!it || it.known) continue;
              if (m[5] && (curBefore(str, m.index) || curAfter(str, e) || UNIT_AFTER.test(f.slice(e, e + 12)))) continue; // "12.05 kg" tarih değildir
              if (!ds.some(d => m.index < d.index + d.text.length && e > d.index)) out.push({ index: m.index, text: str.slice(m.index, e), item: it, sure: false, kind: 'day' });
            }
          }
          if (nums.size) for (const n of numbersIn(str)) { if (ds.some(d => n.index >= d.index && n.index < d.index + d.text.length)) continue; const h = numHit(n.ns, n.cur, n.odd) || (UNIT_AFTER.test(f.slice(n.index + n.text.length, n.index + n.text.length + 12)) ? null : roundHit(n)); if (h) out.push({ index: n.index, text: n.text, ...h }); }
        }
        if (!inner && /%[0-9a-f]{2}/i.test(str)) findEncoded(this, str, out);
        if (!out.length) return out;
        for (let i = 0; i < out.length; i++) if (out[i].item.twins && out[i].item.twins.length) out[i] = whichTwin(out[i]);
        const free = out.filter(m => !skip.some(([a, b]) => m.index < b && m.index + m.text.length > a));
        const pick = (list, taken) => { let last = -1, p = 0; return list.sort((x, y) => x.index - y.index || y.text.length - x.text.length).filter(m => { const e = m.index + m.text.length; while (p < taken.length && taken[p].index + taken[p].text.length <= m.index) p++; if (m.index < last || (p < taken.length && taken[p].index < e)) return false; last = e; return true; }); };
        const byPos = l => l.sort((x, y) => x.index - y.index), kesin = free.filter(m => m.sure && !m.strict), sure = settle(kesin.slice(), pick, str);
        // Ad parçaları en son yerleşir: öteki belirsiz eşleşmelerin yerini almaz ("belirsizleri de gizle" onlara dokunmaz, almış olsa değer açıkta kalırdı).
        const near0 = pick(free.filter(m => !m.sure && !m.piece && !m.strict), sure), near = near0.concat(pick(free.filter(m => m.piece), byPos(sure.concat(near0))));
        // Belirsiz eşleşme altındaki ad parçalarını taşır: bir ucu otomatik gizlenip eşleşme bütünüyle düşerse açıkta kalanı yine bildirilir (torn).
        const pieces = near0.length ? free.filter(p => p.piece) : [];
        if (pieces.length) for (const m of near0) { const u = pick(pieces.filter(p => overlaps(p, m)), sure); if (u.length) m.under = u; }
        const res = byPos(sure.concat(near)); res.kesin = kesin; res.reversed = pick(free.filter(m => m.strict && m.sure && !sure.some(s => covers(s, m))), []); res.whole = free.filter(m => m.strict && m.words);
        return res;
      },
      findRaw(v) {
        if (isDate(v)) return dayHit([dayKey(v.getFullYear(), v.getMonth() + 1, v.getDate())]);
        if (typeof v !== 'number') return null;
        const t = days.size && Number.isInteger(v) && v >= 1011900 && v <= 99999999 ? String(v).padStart(8, '0') : '', h = t && (dayHit([dayKey(+t.slice(0, 4), +t.slice(4, 6), +t.slice(6))]) || dayHit([dayKey(+t.slice(4), +t.slice(2, 4), +t.slice(0, 2))])); // 20260302 ve 2032026 (02032026)
        return h ? { ...h, own: true, raw: v } : numHit([v], false, false);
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
  /** Ayraçsız IBAN: "TR33-0006…", "tr33 0006…" ve ülke kodu yazılmamış 24 hane aynı hesaptır. */
  const ibanText = v => { const t = String(v).replace(/[\s.-]/g, ''); return /^\d{24}$/.test(t) ? 'tr' + t : t; };
  function validIBAN(raw) {
    const s = ibanText(raw).toUpperCase(), r = s.slice(4) + s.slice(0, 4); let m = 0;
    for (const c of r) { const v = c >= 'A' ? String(c.charCodeAt(0) - 55) : c; for (const x of v) m = (m * 10 + +x) % 97; }
    return m === 1;
  }

  /* ---------------- 3. Otomatik tespit (kişisel veri) ---------------- */
  const CATS = [
    ['AD', 1], ['TCKN', 1], ['VKN', 1], ['IBAN', 1], ['KART', 1], ['EPOSTA', 1], ['TEL', 1], ['ADRES', 1],
    ['FIRMA', 1], ['PLAKA', 1], ['IP', 1], ['TARIH', 0], ['TUTAR', 0]
  ];
  const DEFAULT_CATS = CATS.filter(c => c[1]).map(c => c[0]);
  // Sık Türkçe ilk adlar (19 Aralık 2026: TÜİK'in il ve yıl bazında yayımladığı en sık 30 ad tabloları (genel ve yeni doğan)
  // ile yaygın adlardan derlendi). Sözcük anlamı da olan adlar AMBIG'de: yalnız arkasından büyük harfli bir sözcük gelince ad sayılır.
  // Ay ve gün adı olan adlar (Kasım, Eylül, Cuma, Şaban, Bayram) bilerek yok: "15 Kasım Pazartesi" ad sanılır.
  const TABAN_NAMES = new Set(`abdulbaki abdulkadir abdulkerim abdullah abdulsamet abdurrahim abdurrahman abdülkadir adem adnan ahmet akif aleyna ali almina alp alparslan alpaslan
alper alperen alya anıl arda asaf asel aslı atakan aybars aygül aykut aylin aynur aysel aysu aysun aytaç ayten ayşe ayşegül ayşen azade azize azra
bahadır baran bartu batuhan batın bedriye bekir belgin belma berat berfin beril berk berkan berkay berke berna berrin betül beyza bilal birkan birol
burak burcu burhan buse bülent bünyamin büşra cafer cahit canan caner cansu celal celalettin cem cemal cemil cemile cengiz cenk ceren cevdet ceyda
cihat cumali cüneyd cüneyt demet derya didem dilan dilara dilay dilber dilşad doğukan dudu duygu dündar dürdane ebrar ebru ebubekir ece ecrin eda efe
ege egemen ekrem elanur elif elisa eliz elvan elçin emine emirhan emrah emre enes engin eray ercan erdal erdem erdinç erdoğan eren ergin ergün erhan
erkan erkin erkut erol ersin ertan ertuğrul erva eslem esma esra eymen eyüp eşref fadime fahri faruk fatih fatma fatmanur fatoş fazıl fehime ferda
ferdi ferhat feride ferit fevzi fevziye feyyaz feyza figen fikret fikri fikriye filiz fuat fulya funda furkan gamze gizem gonca gökay gökberk gökhan
gökmen göktuğ gökçe gökçen gülay gülbahar gülcan güldane güler gülhan gülistan gülizar gülnur gülsen gülseren gülsüm gülten gülümser gülşah gülşen
güray gürkan gürsel habibe hacer hacire hafize hakan halil halime halit haluk hamdiye hami hamide hamit hamza handan hande hanife harun hasan hatice
havva hayrettin hayri hayriye hazal hilmi hiranur huriye hülya hüsamettin hüseyin hüsniye hüsnü ibrahim iclal idris ihsan ilayda ilhan ilkan ilkay
ilker ilknur ilyas ipek irem irfan isa ismail ismet işıl jale kaan kadir kadri kadriye kamile kayhan kazım kağan kemal kemalettin kenan kerem kerim
kevser kezban koray kubilay kutay kübra kürşat lale lamia leman levent leyla lina lokman lütfiye lütfü mahmut makbule mazhar mazlum medet mehdi mehmet
melahat melek melih meliha melike melis melisa menderes meral meriç mert mertcan merve meryem metehan mevlüt mikail mira miran miray miraç mithat
muammer muhammed muhammet muharrem muhittin muhsin mukadder mukaddes murat musa mustafa muzaffer mücahit müge mükremin münevver münir münire mürüvvet
müzeyyen naci naciye nafiye nagihan nalan nazan nazife nazmiye nazım nebahat nebi necati necdet necibe necip necla necmettin necmiye nedim nefise
nejat neriman nermin nesibe neslihan neslişah nesrin nevin nevra nevzat nezihe nida nihal nihan nihat nilay nilgün nilsu nisa niyazi numan nuray
nurcan nurdan nurettin nurgül nurhan nurhayat nuri nuriye nursel nurseli nursena nurten nurullah nurşen nusret okan oktay orhan orçun osman ozan oğuz
oğuzhan pakize pelin perihan pervin pınar rabia rabiye rafet ragıp rahime rahmi rahşan ramazan ramiz rana rasim rauf recai recep refik remzi remziye
resul rezzan reşat rifat rukiye rüstem rüştü rıdvan rıza sabahat sabahattin sabiha sabri sadettin saffet safiye said sait sakine salih saliha samet
sami samiye sanem saniye sebahattin seda sedat seher selahattin selami selda selen selim selin selma selçuk sema semih semiha semra sena senem sercan
serdal serdar sergül serhat serkan sermet serpil sevda sevgül sevil sevilay sevim sevtap seyfettin sezer sezgin sibel sinan sinem soner songül sude
suna süleyman sıtkı tacettin taha tahir tahsin talat talha tamer taner tarkan tarık tayfur taylan tayyip tekin tevfik tijen timur tolga tolgahan tuba
tuncay turgay turgut tuğba tuğrul tuğçe tülay tülin tümer türkan türker ulviye umur utku uğur uğurcan vahit vedat vesile vildan volkan vural yahya
yakup yalçın yaren yasemin yasin yasir yağız yeliz yener yeşim yiğitcan yunus yurdagül yurdakul yusuf yücel zahide zakire zarife zehra zekai zekeriya
zeki zekiye zeliha zerda zerrin zeynep zihni ziya zuhal zübeyde zübeyir zülal zülfikar zülfiye zümra çağatay ömer önder özcan özden özge özgül özkan
özlem öznur ümmü ümmühan ümran ünal ünsal ünzile şakir şaziye şefika şehriban şemsettin şenay şener şengül şenol şerife şermin şevket şeyhmus şeyma
şule şükriye şükrü yılmaz`.split(/\s+/));
  const NAMES = new Set([...TABAN_NAMES, ...`victor diana paula marcus felix edgar edith clara irene julian adrian dominic fraser hamish rory nina tara yvonne zara audrey beatrice bernard cecilia clive
desmond doris dorothy ernest esther freya geoffrey gilbert gordon heidi hilary howard hugo ingrid isaac jasper jill jonah josephine keira leah leonard lydia
mabel marjorie maureen maxwell melvin mildred nadine nathaniel neville norma penelope phoebe priscilla reginald rhys roland rosemary rupert sebastian seth sheila
sylvia tessa tina ursula valerie vera wanda wilfred winifred berker abidin afra ahsen akgün alaattin arif asena asiye aslıhan asude asuman atıf atilla avni ayfer
aytekin bahattin bahriye balkan bariş bedia bedirhan bedri begüm behçet behiye belkıs bengisu beren berfu bergen berkant berkin beste binnur birsen buğra burçak
burçin cahide cankat cansel celil cevat ceyhun cihangir davut dilruba edanur ediz efekan elifnur eltaf emrullah enis enver ersoy ethem fahrettin fehmi feray
feridun füsun göksel gülden gülenay gülfem halide halis hamdi hasibe haşim haydar hıdır ilkcan iskender kamuran korhan latif latife lütfi macide mahmure mecit
melda memduh merih mete mihriban mirac müberra müjgan mükerrem müslüm nadire naile naim naime naki namık nazif nezahat nezih nigar nisanur nizamettin olcay onat
pelinsu raşit reşit rıfat rümeysa saadettin sadi salim saniha seçil selman serhan sermin sertaç sevcan seyfi seyhan seyit sezai sezen sezin sıdıka simay suat
sudenaz süheyla sümeyye şaban şadiye şerafettin şerif şevval şeyda şinasi teoman timuçin tolunay tuğberk tuncer turhan umutcan vahap vahide vasfi vecihi veysel
veysi yıldıray zeynel ziynet zülküf tuana arya ecem ılgın tunay tunahan alpay altan altay ayberk aybüke aykan ayşenur bengü bennu bican birgül cengizhan james
john robert william richard joseph thomas charles christopher daniel matthew anthony donald steven stephen andrew paul joshua kenneth kevin brian george timothy
ronald jason edward jeffrey ryan jacob gary nicholas eric jonathan larry justin brandon benjamin samuel gregory alexander patrick raymond dennis jerry tyler
aaron jose adam nathan henry zachary douglas peter kyle noah ethan jeremy walter christian keith roger terry sean gerald carl harold dylan arthur lawrence jesse
bryan billy bruce gabriel joe albert willie elijah randy vincent ralph bobby russell bradley philip eugene oscar liam oliver theo archie alfie finn callum connor
declan ian neil nigel simon stuart graham trevor hugh martin colin derek mary patricia jennifer linda elizabeth barbara susan jessica karen sarah lisa nancy
sandra betty ashley emily kimberly margaret donna michelle amanda melissa deborah stephanie rebecca laura helen sharon cynthia kathleen amy angela shirley brenda
emma anna pamela nicole samantha katherine christine debra rachel carolyn janet maria olivia heather diane julie joyce ruth lauren kelly christina joan evelyn
judith andrea hannah megan cheryl jacqueline martha teresa gloria sara janice abigail alice sophia sophie isabella charlotte amelia mia chloe lucy ella zoe wendy
fiona gemma claire louise nora naomi molly eleanor harriet imogen paige michael david luke lewis owen fatima omar maya priya ravi anita sanjay`.split(/\s+/)]);
  const TABAN_AMBIG = new Set(`akın aras arslan arzu aslan atlas ay ayaz ayla aziz bahar barış bilge bora buket can cemre cennet ceylan cihan damla defne demir deniz dilek doruk
doğan dursun duru ela emel emin emir ender esin ezgi fidan fırat gönül görkem gül güneş güven hacı hakkı hatun hayati hediye hikmet hilal ilkim inci
kader kamil kaya kudret kumsal kuzey kıymet mahir mehtap meltem mesut metin mine mutlu nail nazlı nehir neşe nilüfer nimet nur onur oya pembe polat
poyraz reyhan rüya saadet sadık safa savaş sedef sefa serap sevgi sevinç simge su sultan tayfun temel toprak tufan tuna ufuk ulaş umut veli yalın
yaman yaprak yavuz yaz yağmur yaşar yeter yetkin yiğit yonca yüksel yıldırım yıldız zümrüt çağlar çağrı çiğdem çınar ömür öykü özgür ülkü ümit ırmak
ışıl şafak şahin şebnem şeref şirin şükran`.split(/\s+/));
  const AMBIG = new Set([...TABAN_AMBIG, ...`grace kate han ada adalet adil alev baki bayram coşkun çetin derin doğa ekin elmas eser evren evrim ferah gözde günay hale inan kamer medine memnune müjde nadir
naz nazik nil okay satılmış seçkin servet sıla tansu turan umay zafer tuğ irmak ilgaz ılgaz rüzgar aydan scott frank jack austin jordan logan juan wayne mason
roy leo harry carol victoria virginia madison mark chen wei`.split(/\s+/)]);
  const STOP = new Set('mah mahallesi cad caddesi sok sokak sokağı bulvarı apt apartmanı bey hanım efendi bankası bank üniversitesi hastanesi holding şirketi lojistik teknoloji yazılım sigorta ticaret sanayi yetkili ilgili müşterimiz müdürüm müdür hocam ad soyad adı soyadı telefon şehir adres tarih türkiye istanbul ankara izmir'.split(' '));
  // Türkçe harf kullanılmadan yazılan ad ("SUKRU CELIK", "Ozgur Ozturk"): yalnız tam ad biçiminde (arkasında soyadı varken) ad sayılır.
  const AMBIG_F = new Set([...AMBIG, ...STOP].map(foldText)), NAMES_F = new Set([...NAMES, ...AMBIG].map(foldText).filter(x => x.length >= 4)), STOP_F = new Set([...STOP].map(foldText));
  const plainAscii = w => /^[A-Za-z]+$/.test(w);
  const isStop = w => STOP.has(tl(w)) || (plainAscii(w) && STOP_F.has(foldText(w)));
  const nameish = w => NAMES.has(tl(w)) || AMBIG.has(tl(w));
  /**
   * Büyük harfle de yazılan ama kişi adı olmayan sık sözcükler: sütun başlığı, unvan, belge ve hitap sözü ("Fazla Mesai", "Depo Operasyon Uzmanı", "TESLİM ALAN").
   * Yalnız "bu ad olabilir" sorusunu ve komşu sözcüğün ad sanılmasını azaltır; hiçbir gizlemeyi kaldırmaz. İçinde ad listesindeki bir sözcük bulunmaz.
   */
  const NOTNAME = new Set(`adedi adet miktar miktarı toplam tutar tutarı fiyat fiyatı birim bölüm departman depo operasyon sevkiyat lojistik üretim kalite kontrol planlama satın alma satış pazarlama muhasebe finans insan kaynakları bilgi işlem
    vardiya mesai fazla saat saati gün günü hafta ay yıl tarih tarihi süre süresi başlangıç bitiş pazartesi salı çarşamba perşembe cumartesi pazar şubat mart mayıs haziran ağustos aralık gece akşam sabah öğle
    müşteri çalışan personel şikâyet şikayet eden alan veren teslim teslimat onay onaylayan hazırlayan imza imzalayan şahit tanık sorumlu sorumlusu yetkili yetkilisi kayıt kaydı sipariş siparişi ürün kodu kod no numara numarası sıra konu açıklama açıklaması not notu notlar durum durumu sonuç adres adresi telefon telefonu eposta posta şehir il ilçe bölge ülke şube proje görev görevi iş işi
    izin rapor raporu tutanak tutanağı form formu liste listesi toplantı katılan katılanlar katılımcı katılımcılar gönderen alıcı kimden kime ilgili bilgi fatura irsaliye iade sevk giriş çıkış raf koridor palet koli araç plaka hat makine ekip takım vardiyası
    termin eğitmen kurye devreden devralan bildiren şoför sürücü kazazede gönderici olay önlem kök neden oturum puan prim yoklama devir hasar tespit uygun evet hayır tamam maalesef sayım mola ofis
    mr mrs ms miss dr prof doç uzm
    merhaba merhabalar selam günaydın sayın sevgili saygılar saygılarımla teşekkürler sonra önce dün bugün yarın ayrıca ancak ama ve ile için bay bayan
    uzman uzmanı uzmanları müdür müdürü yönetici yöneticisi şef şefi amir amiri lider lideri operatör operatörü eleman elemanı koordinatör koordinatörü direktör direktörü temsilci temsilcisi asistan asistanı mühendis mühendisi teknisyen teknisyeni danışman danışmanı başkan başkanı yardımcısı memuru görevlisi genel bölge
    last first name full names surname customer customers client city town country region zone area orders order quantity qty amount total unit department dept office dock shift shifts days night week month year hours hour overtime date time start end monday tuesday wednesday thursday friday saturday sunday january february july september october november december
    complainant complaint subject title description note notes comment comments status result address phone email mail record records no number code product item employee staff team role task project report list form meeting attendees present signed witness received delivered approved prepared by from to regards dear hello hi thanks  
    warehouse operations operation logistics quality control planning purchasing sales marketing finance human resources manager specialist supervisor officer coordinator director engineer assistant lead leader operator technician consultant representative analyst planner inspector clerk inventory`.split(/\s+/).filter(w => !NAMES.has(w) && !AMBIG.has(w)));
  const isPlain = w => NOTNAME.has(tl(w)) || NOTNAME.has(w.toLowerCase()) || isStop(w);
  /** Arkasından kişi gelen söz: "TESLİM ALAN ER, İBRAHİM", "Sonra SU, Ebru aradı". "Bölge", "Marka", "Sıra" gibi arkasından başka şey de gelen söz sayılmaz. */
  const BEFORE_NAME = new Set('alan eden veren onaylayan hazırlayan imzalayan şahit tanık müşteri personel çalışan yetkili sorumlu katılanlar katılımcılar gönderen alıcı kimden kime sayın merhaba selam sonra önce dün bugün yarın ayrıca ancak customer employee attendees present witness from to dear hello hi by then'.split(' '));
  const introduces = w => BEFORE_NAME.has(tl(w)) || BEFORE_NAME.has(w.toLowerCase()) || (ROLE_END.test(tl(w)) && !nameish(w));
  /** Yapılan işi ya da rolü söyleyen sözcük: "Onayladı", "Hazırlayan", "Approved", "Müdürü". Meslek adı (Terzi, Kaptan) soyadı da olduğundan ve ilk ad olarak bilinen söz sayılmaz. */
  const EYLEM = 'aç|kapat|boşalt|doldur|kaydet|reddet|iptal ?et|et|al|ver|yap|yaz|çiz|gör|say|tart|öde|sat|bul|getir|götür|taşı|yükle|indir|bas|topla|dağıt|ilet|bildir|sor|ara|yanıtla|cevapla|düzelt|değiştir|oluştur|güncelle|ekle|sil|çıkar|onar|denetle|incele|ölç|işle|başlat|bitir|durdur|planla|ata|iste|tamamla|onayla|imzala|hazırla|düzenle|paketle|etiketle|gönder|karşıla|teslim ?et|kullan|yönet|izle|sakla|yerleştir|ayır|kes|döndür|devret|devral|iade ?et|sevk ?et|okut|okuttu|raporla|doğrula|eşle|bekle|çalıştır|uygula|ölçtür|temizle|kilitle|tut|oku'.replace(/ \?/g, '');
  // Çekim: "Reddetti, Açtı, Kaydedildi, Alındı"; "Açan, Kaydeden, Yükleyen, Alınan, Kapatılan"; "Kaydetmiş". t → d yumuşaması: kaydet → kaydeden, reddet → reddedildi.
  const EYLEM_EK = '(?:t?[ıiuü]?(?:l|n|nıl|nil|nul|nül|r[ıiuü]l|t[ıiuü]l)?(?:d[ıiuü]|t[ıiuü]|m[ıiuü]ş)(?:l[ae]r|k|m)?|y?[ıiuü]?(?:l|n)?[ae]n(?:l[ae]r)?)';
  const IS_SOZU = new RegExp(`^(?:(?:${EYLEM})${EYLEM_EK}|(?:kayde|redde|iptale|e|devre|yöne)d(?:en|enler|il(?:di|en|miş))|\\p{L}+(?:l[ae][dy][ıiae]n?|l[ae]m[ıi]ş|l[ae]n[dm]?[ıiae](?:n|ş)?|l[ae]t[ae]n|l[ae]tt[ıi]|[ıiuü]ld[ıiuü]|[ıiuü]nd[ıiuü]|[ıiuü]l[ae]n)|onay(?:ı|lı|sız|cı)?|imza(?:sı|lı|sız|cı)?|paraf(?:ı|lı|e)?|kaşe(?:si|li)?|mühür(?:lü|ü)?|kontrol(?:ü|lü|ör)?|(?:approv|review|prepar|inspect|audit|dispatch|receiv|send|check|pack|pick|load|issu|request|report)(?:er|or)|signatory|signature|by|to|cc|bcc|fwd|muhatap|attn|att|fao|per|via)$`, 'u');
  /** İngilizce geçmiş zaman: "Released", "Dispatched", "Voided". Kısa ad ve eşya sözleri ("Fred", "Shed", "Speed") değil. */
  const ED_SOZU = w => /^[a-z]{3,}ed$/.test(w) && !/(?:^|[^aeiouy])(?:r|sh|sp|f|n|s|w|bl|br|cr|gr)eed$|^(?:shed|sled|fred|alfred|mildred|wilfred|winifred|manfred|siegfried|ahmed|hamed|mohamed|mohammed|muhammed|sacred|naked|hundred|kindred|hatred|infrared|unlimited|limited|united|embed|seabed|flatbed)$/.test(w);
  const isSozcugu = w => !nameish(w) && [tl(w), w.toLowerCase()].some(x => !ESYA_SOZU.has(x) && (IS_SOZU.test(x) || ED_SOZU(x) || ROLE_END.test(x)));
  // Çekime benzeyen eşya, yer ve başlık sözleri: "Kartı: O'Neill, Elif" kişi satırı değildir.
  const ESYA_SOZU = new Set('adı soyadı kaydı kartı hattı yurdu tadı kendi şimdi alt altı yedi artı satın saydam saten satı basın basan sayın plan yalan ilan aran atı atan atkı ayran yazı yazın ölçü ölçün limited united işlem alıntı kesinti sıkıntı bağlantı görüntü belirti ayrıntı akıntı kalıntı bilgi'.split(' '));
  const ROLE_END = /^(?:uzmanı|müdürü|yöneticisi|şefi|amiri|lideri|operatörü|elemanı|koordinatörü|direktörü|temsilcisi|asistanı|mühendisi|teknisyeni|danışmanı|başkanı|yardımcısı|memuru|görevlisi|sorumlusu|analisti|teknikeri|ustabaşı|formeni|bakıcısı|hemşiresi|öğretmeni|şoförü|sekreteri|satınalmacı|manager|analyst|planner|inspector|clerk|secretary|administrator|driver|specialist|supervisor|officer|coordinator|director|engineer|assistant|operator|technician|consultant|representative)$/;
  /** "Ad olabilir" diye sorulmayacak ikili ya da üçlü: bütün sözcükleri sıradan ya da son sözcüğü unvan ("Satın Alma Uzmanı"); içinde bilinen ad varsa yine sorulur. */
  const notName = v => { const w = v.split(/\s+/); return w.every(isPlain) || (!v.includes('\t') && ROLE_END.test(tl(w[w.length - 1])) && !w.some(nameish)) || (!v.includes('\t') && ROLE_END.test(w[w.length - 1].toLowerCase()) && !w.some(nameish)); };
  /** Yapıştırılmış tablonun başlık satırı: [baş, son]. Hücrelerinin yarıdan çoğu başlık sözüyse ve alt satır aynı sayıda hücre taşıyorsa; kişi adı taşıyan başlık ("Bölge, Ilgın Kara, …") sayılmaz. */
  function headerLines(text) {
    const o = []; let at = 0, prev = null;
    for (const line of text.split('\n')) {
      const d = ['\t', ';', '|', ','].find(x => line.includes(x)), n = d ? line.split(d).length : 0;
      if (prev && prev.n > 1 && n >= prev.n && d === prev.d && !prev.used) { const c = prev.line.split(d).map(x => x.trim()).filter(Boolean); if (!/\d/.test(prev.line) && c.filter(x => x.split(/\s+/).some(isPlain)).length * 2 > c.length && !c.some(x => x.split(/\s+/).some(w => NAMES.has(tl(w))))) o.push([prev.at, prev.at + prev.line.length]); }
      prev = { line, d, n, at, used: !!(prev && prev.d === d && prev.n === n) }; at += line.length + 1;
    }
    return o;
  }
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
  const TEXT_COLS = new Set('kurye|kurye adı|şoför|şoför adı|sürücü|katılımcı|katılımcı adı|eğitmen|kazazede|gönderici|teslim alan|teslim eden|hazırlayan|onaylayan|kontrol eden|şahit|devreden|devralan|görüşülen|görüşülen kişi|şikâyet eden|şikayet eden|bildiren|sicil ad|personel adı soyadı|courier|driver|participant|attendee|trainer|witness|sender|recipient|customer|employee|employee name|last name|first name|surname|complainant|reported by|received by|signed by|owner'.split('|'));
  const COL_MAP = new Map();
  for (const c in COLS) COLS[c].split('|').forEach(h => COL_MAP.set(normHeader(h), c)); // başlıkla aynı anahtar biçimi

  /** Başlığa bakarak kişisel veri sütunu önerir: { sütunNo: 'AD' } */
  function suggestColumns(headerRow, cats) {
    const on = new Set(cats || DEFAULT_CATS), out = {};
    (headerRow || []).forEach((h, c) => { const cat = COL_MAP.get(normHeader(h)); if (cat && on.has(cat)) out[c] = cat; });
    return out;
  }

  // Otomatik tespitin bakacağı hücre: harf ya da en az 7 hane (araları boşluk, tire, nokta olabilir). Bitişik 7 hane arandığı için
  // tek başına "0532 111 22 33" yazan hücre hiç taranmıyordu (23 Aralık 2026).
  const AUTO_WORTH = /\p{L}{3}|\d(?:[\s().\/-]{0,3}\d){6}/u;
  const PERSONAL = ['TCKN', 'VKN', 'IBAN', 'KART', 'TEL', 'EPOSTA', 'AD', 'ADRES'];
  /** Tek bir hücre değeri hangi kişisel veri türüne benziyor? '' = hiçbiri. */
  function valueCat(v0) {
    const v = cellText(v0), d = digits(v);
    if (!v || v.length > 60) return '';
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'EPOSTA';
    if (/^(?:tr)?[\d\s.-]+$/i.test(v) && d.length === 24 && validIBAN(v)) return 'IBAN';
    if (/^[\d\s.-]+$/.test(v) && d.length === 11 && validTCKN(d)) return 'TCKN';
    if (/^[+(]?[\d\s()./-]+$/.test(v) && /^(?:(?:00)?90|0)?5\d{9}$|^(?:(?:00)?90|0)[234]\d{9}$/.test(d)) return 'TEL';
    if (/^\d{4}(?:[ -]?\d{4}){3}$/.test(v) && luhn(d)) return 'KART';
    const w = v.split(/\s+/); return w.length >= 2 && w.length <= 4 && w.every(x => /^\p{L}+$/u.test(x)) && (NAMES.has(tl(w[0])) || NAMES_F.has(foldText(w[0]))) ? 'AD' : '';
  }
  /** Seçilmemiş bir sütun ya da alan kişisel veri taşıyor mu? sure: değerlerin yarısı ya da başlık bunu açıkça söylüyor. */
  function personalKind(header, values) {
    const n = {}; let all = 0;
    for (const v of values) { if (!cellText(v)) continue; all++; const c = valueCat(v); if (c) n[c] = (n[c] || 0) + 1; }
    if (!all) return null;
    const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0], hc = COL_MAP.get(normHeader(header || ''));
    if (top && top[1] / all >= (top[0] === 'AD' ? 0.7 : 0.5)) return { cat: top[0], open: all, sure: true };
    if (!hc || !PERSONAL.includes(hc)) return null;
    return { cat: hc, open: all, sure: hc !== 'AD' };
  }
  /**
   * Maskeli sonuçta açık kalan kişisel veri sütunları (23 Aralık 2026): denetim yalnız gizlenen değerin başka yerde kalıp kalmadığına
   * bakıyordu; hiç seçilmeyen "Telefon" sütunu "açık değer bulunmadı" yazısıyla gidiyordu. Dönüş: [{ si, c, sheet, header, cat, open, sure }]
   */
  function openPersonal(book, cfg, res) {
    const out = [];
    for (const so of res.sheets) {
      if (so.include === false) continue;
      const sh = book.sheets[so.index], sc = (cfg.sheets || [])[so.index] || {}, hdr = sc.hdr !== false;
      const open = new Set(sc.open || []), dropped = new Set(so.dropped || []);
      for (let c = 0, w = sh.w || (sh.rows[0] || []).length; c < w; c++) {
        if ((sc.cols && sc.cols[c]) || open.has(c) || dropped.has(c)) continue;
        const vals = []; let hid = false;
        // Web önizlemesi ilk satırları taşır: sonrası ancak ilk satırlarda hiç gizlenen hücre yoksa açık sayılır.
        for (let r = hdr ? 1 : 0; r < sh.rows.length && vals.length < 2000; r++) { if (r >= so.rows.length && hid) break; const o = so.rows[r] && so.rows[r][c]; if (o && typeof o === 'object' && o.p) { hid = true; continue; } if (cellText(sh.rows[r][c]) && !isTotal(cellText(sh.rows[r][c]))) vals.push(sh.rows[r][c]); }
        const k = personalKind(hdr ? sh.rows[0][c] : '', vals);
        if (k) out.push({ si: so.index, c, sheet: sh.name, header: hdr ? String(sh.rows[0][c] || colName(c)) : colName(c), ...k });
      }
    }
    return out;
  }
  /** Aynı denetim JSON/XML alanları için; masked: maskeli çıktı. Seçilen alanlar (rules) atlanır. */
  function openPersonalFields(masked, kind, rules) {
    return structFields(masked, kind).filter(f => !(rules || {})[f.path]).map(f => ({ path: f.path, k: personalKind(f.name, f.samples.filter(v => !/^\[[A-Z0-9_]+\]$/.test(v))) })).filter(x => x.k).map(x => ({ path: x.path, header: x.path, ...x.k }));
  }

  const QTY_HEAD = new Set('adet adedi adetler miktar miktari sayi sayisi stok kisi gun km kg ton saat qty quantity count units stock pieces pcs days hours'.split(' '));
  const RATE_HEAD = new Set('oran orani pay payi yuzde yuzdesi marj marji kat katsayi ratio rate share percent percentage pct margin'.split(' '));
  const MONEY_HEAD = /(?<!\p{L})(?:tutar|maliyet|butce|gider|gelir|ciro|bakiye|fark|ucret|fiyat|maas|masraf|borc|alacak|odeme|bedel|tl|try|usd|eur|cost|budget|amount|price|revenue|expense|balance|salary)/u;
  /** Başlığın söylediği tür: 'code' (Vergi No) · 'rate' (Pay, Oran, Marj %) · 'qty' (Adet, Stok) · '' */
  function headKind(h) {
    const f = normHeader(h || ''), w = headWords(h || '');
    if (w.some(x => CODE_HEAD.test(x))) return 'code';
    if (/%/.test(h) && !/\(\s*(?:%\s*\d+|\d+\s*%)\s*\)/.test(h) || w.some(x => RATE_HEAD.has(x))) return 'rate'; // "KDV (%20)" tutardır
    return !MONEY_HEAD.test(f) && w.some(x => QTY_HEAD.has(x)) ? 'qty' : '';
  }
  const CODE_HEAD = /^(?:no|nosu|numara|numarasi|kod|kodu|id|code|number|ref|referans|barkod|barcode|sku|sicil|poz)$/; // başlık sözcüğü (headWords: ASCII)
  /**
   * Sütun seçilince önerilen işlem. values: hücrelerin görünen metni, raws: Excel'deki ham değerleri.
   * Kod sütunu (başlığı No, Kod, ID… ya da değerleri 1001, 1002, 1003 gibi ardışık) etiketlenir: ölçeklenen kod başka bir müşterinin koduna dönüşebilir.
   * Yüzde sütunu aralığa çevrilir: oranı gizli katsayıyla çarpmak yanlış bir oran gönderir.
   */
  /** Başlığı kişisel veri sütunu (TUTAR dışı) ya da sayılarının çoğu geçerli T.C. kimlik / vergi numarası olan sütun. */
  function identityColumn(header, values) {
    const hc = COL_MAP.get(normHeader(header || ''));
    if (hc && hc !== 'TUTAR') return true;
    let n = 0, id = 0;
    for (const v0 of values || []) { const v = cellText(v0).replace(/\s/g, ''); if (!v || !/^\d+$/.test(v)) continue; n++; if (validTCKN(v) || validVKN(v)) id++; }
    return n > 0 && id / n >= 0.7;
  }
  /*
   * Sınıf ve takvim sütunları (27 Aralık 2026): sayı yazılı ama ölçü değildir, katsayıyla çarpılınca anlamsız olur (vardiya 2 → 1,62; yıl 2025 → 1640,25).
   * Başlığın SON sözcüğü türü söyler ("Üretim Yılı" yıldır, "Yıl Toplamı" ve "Vardiya Süresi" değildir); değerler de o türe uymalıdır.
   * Değer: [en az, en çok]. ym: 202601 gibi yıl-ay da geçerli. sure: aynı sözcük süre de anlatır ("İzin Günü", "Kıdem Yılı"); yalnız tek başına ya da SINIF_ON sözcükleriyle sınıf sayılır.
   */
  const SINIF_TUR = [
    [/^(?:vardiya|vardiyasi|shift)$/, 0, 20], [/^(?:sira|sirasi|sequence|seq)$/, 0, 1e6], [/^(?:kat|kati|floor)$/, -9, 200], [/^(?:hat|hatti|line)$/, 0, 200],
    [/^(?:koridor|koridoru|aisle|raf|rafi|rampa|rampasi|peron|peronu|dock|grup|grubu|group|sinif|sinifi|class)$/, 0, 999],
    [/^(?:yil|yili|year)$/, 1900, 2100], [/^(?:donem|donemi|period)$/, 1900, 2100, 'ym'], [/^(?:ceyrek|ceyregi|quarter)$/, 1, 4],
    [/^(?:ay|ayi|month)$/, 1, 12, 'ym', 'sure'], [/^(?:hafta|haftasi|week)$/, 1, 53, 'ym', 'sure'], [/^(?:gun|gunu|day)$/, 1, 31, '', 'sure'], [/^(?:saat|saati|hour)$/, 0, 24, '', 'sure']
  ];
  const SINIF_ON = new Set('siparis sevk sevkiyat fatura kayit islem giris cikis kabul yukleme satis baslangic bitis rapor tarih takvim mali yil yilin ayin hafta haftanin gunun order ship shipping invoice sales start end report date calendar fiscal week month year of the'.split(' '));
  /** Sütun vardiya, yıl, ay, kat, hat gibi bir sınıf mı? Değerlerin en az %95'i o türün aralığında tam sayı olmalı. */
  function classColumn(header, values, raws) {
    let w = headWords(String(header || '').replace(/\([^)]*\d[^)]*\)/g, ' ')); const of = w.indexOf('of'); if (of > 0) w = w.slice(of).concat(w.slice(0, of)); // "Week of Year" haftadır
    const tur = w.length && SINIF_TUR.find(x => x[0].test(w[w.length - 1])); if (!tur) return false;
    const on = w.slice(0, -1), [, az, cok, ym, sure] = tur;
    if (sure ? !on.every(x => SINIF_ON.has(x)) : on.some(x => QTY_HEAD.has(x))) return false;
    let num = 0, uyan = 0;
    (values || []).forEach((v0, i) => {
      const v = cellText(v0), raw = raws ? raws[i] : undefined; if (!v || isTotal(v)) return;
      const p = typeof raw === 'number' ? { n: raw } : parseNumber(v); if (!p) return; num++;
      if (Number.isInteger(p.n) && ((p.n >= az && p.n <= cok) || (ym && p.n >= 190001 && p.n <= 210053 && p.n % 100 >= 1 && p.n % 100 <= 53))) uyan++;
    });
    return num > 0 && uyan / num >= 0.95;
  }
  function suggestAction(header, values, raws) {
    let n = 0, num = 0, date = 0, pct = 0, ints = 0, seq = 0, prev = null;
    values.forEach((v0, i) => {
      const v = cellText(v0), raw = raws ? raws[i] : undefined; if (!v || isTotal(v)) return; n++;
      if (raw instanceof Date || parseDate(v)) { date++; return; }
      if (typeof raw === 'string' && isCodeLike(raw)) return;
      const p = typeof raw === 'number' ? { n: raw } : parseNumber(v); if (!p) return; num++;
      if (isPct(v)) pct++;
      if (/^\d+$/.test(v) && Number.isInteger(p.n)) { ints++; if (prev !== null && p.n === prev + 1) seq++; prev = p.n; } else prev = null;
    });
    if (n && date / n >= 0.7) return 'date';
    if (!n || num / n < 0.7) return 'tag';
    // Kimlik, vergi no, telefon, IBAN gibi kişisel veri sütunu ölçeklenmez: bütün sütun aynı katsayıyla çarpıldığından
    // bilinen tek bir değer (ör. bir maliyet) katsayıyı, katsayı da bütün kimlik numaralarını verir (MCP turu, 19 Aralık 2026).
    if (identityColumn(header, values)) return 'tag';
    if (pct / n >= 0.7) return 'bucket';
    if (classColumn(header, values, raws)) return 'tag';
    if (ints === num && (headWords(header || '').some(w => CODE_HEAD.test(w)) || (ints >= 4 && seq === ints - 1))) return 'tag';
    return 'scale';
  }

  function splitCells(line, d) {
    const out = []; let start = 0, q = false;
    for (let i = 0; i <= line.length; i++) {
      if (i === line.length || (line[i] === d && !q)) { out.push({ a: start, b: i, t: line.slice(start, i) }); start = i + 1; }
      else if (line[i] === '"') q = !q;
    }
    return out;
  }

  const TEXT_NORM = new Set([...TEXT_COLS].map(normHeader));
  function tableCandidates(text, add, on, addName) {
    let pos = 0, block = [];
    const flush = () => {
      if (block.length >= 2) {
        const head = block[0].s;
        const delim = ['\t', ';', '|', ','].map(d => [d, splitCells(head, d).length]).sort((a, b) => b[1] - a[1])[0];
        if (delim[1] >= 2) {
          // "Kontrol Eden, Weber-Klein, Hannah" altında başka satır: tablo başlığı değil, kişi satırıdır (alttaki satırların ilk sözü gizleniyordu). Yalnız yeni başlık sözleri için.
          const hc = splitCells(head, delim[0]), kisiSatiri = delim[0] === ',' && head.includes(', ') && (/[.!?]\s*$/.test(head) || hc.some(c => { const w = c.t.trim().split(/\s+/); return nameish(w[0]) && !isPlain(w[0]) || /^[OD]['’]\p{Lu}/u.test(w[0]); }) || block.slice(1).filter(x => splitCells(x.s, ',').length === hc.length).length * 2 < block.length - 1);
          const basliklar = splitCells(head, delim[0]).map(c => c.t.replace(/["']/g, '')), cols = splitCells(head, delim[0]).map(c => COL_MAP.get(normHeader(c.t.replace(/["']/g, ''))) || (addName && !kisiSatiri && TEXT_NORM.has(normHeader(c.t.replace(/["']/g, ''))) ? 'AD' : null));
          // Başlığı tanınmayan sütun: hücrelerinin çoğu bilinen bir adla başlayan ad yazılışıysa kişi sütunudur (vardiya çizelgesi, imza tablosu).
          const sat = block.slice(1).map(row => ({ o: row.o, c: splitCells(row.s, delim[0]) })), adlar = new Map();
          if (addName && on('AD') && delim[1] < 40) for (let i = 0; i < cols.length; i++) if (cols[i] === 'AD' || !cols[i]) {
            let n = 0, ad = 0; const h = sat.map(x => { const c = x.c[i]; if (!c || x.c.length !== cols.length) return null; const q = c.t.match(/^[\s"]*/)[0].length, v = c.t.slice(q).replace(/[\s"]+$/, ''); if (!v) return null; n++; const a = x.o + c.a + q, m = nameAt(text, a), tam = m && m.b === a + v.length; if (tam && m.own && m.n > 1) ad++; return tam ? m : null; });
            if (cols[i] ? n > 0 : n > 2 && ad * 10 >= n * 6) { if (!cols[i]) cols[i] = 'KISI'; for (const m of h) if (m && (m.soy || m.n > 1)) adlar.set(m.a, m); }
          }
          if (cols.some(Boolean)) for (const row of block.slice(1)) {
            for (const [i, c] of splitCells(row.s, delim[0]).entries()) {
              if (!cols[i] || (cols[i] !== 'KISI' && !on(cols[i]))) continue;
              let a = c.a, b = c.b;
              while (a < b && /[\s"]/.test(row.s[a])) a++;
              while (b > a && /[\s"]/.test(row.s[b - 1])) b--;
              const kisi = adlar.get(row.o + a); if (kisi) addName(kisi); if (b > a && cols[i] !== 'KISI' && !(kisi && kisi.soy)) add(10, cols[i], row.o + a, row.o + b, basliklar[i]);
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

  const PLATE_UNIT = /^(?:TL|KG|GR|GB|MB|KM|CM|MM|MT|LT|ML|AD|PK|KL|M|G|L|V|DK|SN)$/;
  const NOPLATE = /^(?:ve|ile|de|da|ay|gün|kez|bin|tl|kg|gr|gb|mb|kb|km|cm|mm|mt|lt|ml|ad|dk|sn|sa|m|g|l|h|v|a|e|x|oca|may|nis|haz|tem|eyl|eki|kas|ara|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec|and|or|to|of|at|in|by|day|pcs|alt|en|on|no|st|nd|rd|th|am|pm|usd|eur|gbp|try)$/;
  /** Küçük harfle yazılmış plaka adayları. sure: bitişik ("34abc123") ya da yakınında "plaka, araç, tır, kamyon" geçiyor. */
  function smallPlates(text) {
    const out = [];
    for (const m of text.matchAll(/(?<![\p{L}\p{N}.,-])(0[1-9]|[1-7]\d|8[01])([ -]?)([a-pr-vyz]{1,3})([ -]?)(\d{2,5})(?![\p{L}\p{N}-]|[.,]\d)/gu)) {
      if (NOPLATE.test(m[3])) continue;
      const near = /(?:plaka|araç|arac|tır|kamyon|çekici|dorse|plate|truck)/iu.test(text.slice(Math.max(0, m.index - 40), m.index) + ' ' + text.slice(m.index + m[0].length, m.index + m[0].length + 20));
      out.push({ index: m.index, text: m[0], h: m[3], r: m[5], sure: near || (!m[2] && !m[4] && m[3].length > 1) });
    }
    return out;
  }

  // Adres kalıpları bir kez derlenir: 200 bin satırlık tabloda her hücrede yeniden kurmak süreyi ikiye katlıyordu.
  const ADDR_HINT = /mah|mh\.|cad|cd\.|so[kğ]|sk\.|bulvar|blv/iu;
  let ADDR = null;
  function addrRe() {
    if (ADDR) return ADDR;
    // Büyük harfle ve kısa yazılan birim (MAH., CAD., Mh., Cd.) da adrestir. "CAD" tek başına Kanada doları olabilir: nokta ya da ardından "No" ister.
    const unit = '(?:Mah(?:allesi)?\\.?|MAH(?:ALLES[İI]|\\.|(?=[ \\t]))|M[Hh]\\.|Cad(?:desi)?\\.?|CAD(?:DES[İI]|\\.|(?=[ \\t]+N[Oo]))|C[Dd]\\.|Sok(?:ak|ağı)?\\.?|SOK(?:AK|AĞI|AGI|\\.|(?=[ \\t]+N[Oo]))|S[Kk]\\.|Bulvarı|BULVARI|B[Ll][Vv]\\.)';
    // "1203. Sokak" gibi numaralı sokak ve cadde tek parça sayılır (Türkçe ölçüm seti, Aralık 2026).
    // Adres, adres parçası olmayan ilk sözcükte biter: "Mah. Maliyet 1250 TL" içindeki tutar ve alt satırdaki "Plaka:" yutulmaz.
    const word = `(?!(?:${CUR})(?!\\p{L}))(?!(?:${NOTADDR}|${NOTADDR.toLocaleUpperCase('tr')})(?!\\p{L}))\\p{Lu}\\p{L}*`, end = '(?=[ \\t]*(?:[.,;)/\\r\\n]|$))';
    const strong = `(?:\\d+\\.\\s*${unit}|(?:${word}[ \\t]+){0,3}${unit}|Apt\\.?|APT\\.?|N[Oo]\\s*[:.]?\\s*\\d+[A-Za-z]?(?:\\/\\d+)?|D(?:aire|AİRE|AIRE)?\\s*[:.]?\\s*\\d+|K(?:at|AT)\\s*[:.]?\\s*\\d+|${word}[ \\t]*/[ \\t]*${word}(?![ \\t]*:)|\\d{5}(?=[ \\t,/-]+${word}(?![ \\t]*:)))`;
    const num = `\\d{1,4}(?:\\/\\d{1,4})?[A-Z]?(?!\\d|\\p{L}|[.,]\\d)(?:${end}|(?=[ \\t]+${word}(?![ \\t]*:)))`;
    const piece = `(?:${strong}|(?:${CITY})(?!\\p{L})(?![ \\t]*:)|${word}${end}|\\d{5}${end}|${num})`;
    // Baştan sona küçük harfli adres: iki ayrı adres sözcüğü (mah. + cad./sok./no) aynı satırda art arda geliyorsa.
    return (ADDR = [new RegExp(`${L}(?:\\p{Lu}[\\p{L}\\d]*[ \\t]+){1,3}${unit}${R}(?:(?:[ \\t,/-]+${piece})|[ \\t,]*\\r?\\n[ \\t]*${strong})*`, 'gu'),
      new RegExp(`${L}[\\p{L}\\d]+[ \\t]+(?:mah(?:allesi|\\.)|mh\\.)(?:[ \\t,/-]+(?:(?:[\\p{L}\\d.]+[ \\t]+){1,3}(?:cad(?:desi|\\.)|cd\\.|sok(?:ak|ağı|\\.)|sk\\.|bulvarı|blv\\.)|(?:no|kat|daire|d)\\s*[:.]?\\s*\\d+[a-z]?(?:\\/\\d+)?))+`, 'gu')]);
  }

  /**
   * Metindeki gizlenecek parçaların adaylarını bulur.
   * ctx: { auto, cats:Set, manual:[{term,label}], known:[entry], fullNames:[ad soyad] }
   */
  const ID_CATS = new Set(['IBAN', 'KART', 'TCKN', 'VKN', 'TEL']);
  const insideId = (ids, a, b, v) => /^[\d\s.,-]+$/.test(v) && ids.some(x => a >= x.a && b <= x.b && b - a < x.b - x.a);
  const ID_CTX = { auto: true, cats: ID_CATS, manual: [], fullNames: [], finder: { find: () => [] } };
  /*
   * Belgenin düzeninden bulunan adlar (27 Aralık 2026, rövanş): ad listesinde olmayan kişi de "Teslim alan: …", "[tarih] Ad: ileti", "1. Soyad, Ad - geldi"
   * yerinde kişidir. Değer bir firma, birim ya da şehirse alınmaz; tek sözcük ancak bilinen adsa ya da ileti gönderenindeyse alınır.
   */
  const NW = "(?:\\p{Lu}['’])?\\p{Lu}[\\p{L}\\p{M}]*(?:-\\p{Lu}[\\p{L}\\p{M}]*)*", NAME_AT = new RegExp(`${NW}(?:[ \\u00a0]{1,4}${NW}){0,4}`, 'uy');
  const PERSON_LABEL = new RegExp('(?<![\\p{L}\\p{N}])(?:(?:teslim|kaydı|kayıt|siparişi|talebi|malı|formu)[ ](?:alan|eden|almayan|veren|açan|dolduran)(?:[ ](?:kurye|personel|kişi))?|gönderici|gönderen|alıcı|kurye|şoför|sürücü|şahit(?:ler)?|tanık(?:lar)?|eğitmen|eğitimi veren|bildiren|kazazede|yaralanan|mağdur|hazırlayan|onaylayan|düzenleyen|kontrol eden|inceleyen|denetleyen|görüşülen(?: kişi)?|görüşen|arayan|başvuran|talep eden|devreden|devralan|sorumlu|imza(?:layan)?|vekili|yerine bakan|katılımcı(?:lar)?|katılan(?:lar)?|kimden|kime|bilgi|ad[ıi]?(?:[ ]?(?:ve[ ])?[/-]?[ ]?soyad[ıi]?)?|soyad[ıi]?[ ]?[,/-]?[ ]?ad[ıi]?|sicil[ ]?[/-][ ]?ad[ıi]?(?:[ ]soyad[ıi]?)?|isim|müşteri(?:[ ]ad[ıi])?|personel(?:[ ]ad[ıi])?|çalışan|yetkili(?:[ ]kişi)?|ilgili(?:[ ]kişi)?|(?:\\p{L}+[ ]){0,2}(?:uzmanı|müdürü|yöneticisi|şefi|amiri|lideri|operatörü|elemanı|koordinatörü|direktörü|temsilcisi|sorumlusu|görevlisi|hekimi)|sender|recipient|courier|driver|trainer|instructor|witness(?:es)?|owner|customer|(?:full |last |first )?name|contact|participants?|attendees?|present|from|to|cc|(?:reported|prepared|approved|received|signed|checked|delivered|taken|submitted|requested|issued|written)[ ]by|injured(?: person)?|employee|supervisor|manager|(?:safety|quality|shift|site)[ ](?:officer|manager|supervisor|lead))[ ]*(?::|：)[ \\t\\u00a0]*', 'giu');
  const SOYAD_SEKME = new RegExp(`^[ ]*\\t[ \\t]*(${NW})(?=[ \\t]*\\r?(?:\\n|$))`, 'u');
  const LIST_LABEL = /^(?:katıl|şahitler|tanıklar|kime|bilgi|to\b|cc|participants|attendees|present|witnesses)/iu;
  const COMPANY = /(?<!\p{L})(?:a\.? ?ş|ltd|şti|tic|san|inş|holding|lojistik|market|mağaza\p{L}*|kargo|firma\p{L}*|şirket\p{L}*|gıda|tekstil|otomotiv|ticaret|inşaat|mobilya|nakliyat|sanayi|depo\p{L}*|merkez\p{L}*|müdürlüğü|departmanı|ekibi|birimi|servisi|belediyesi|hastanesi|bankası|üniversitesi|inc|llc|gmbh|company|store|stores|group|team|department|services|logistics|foods)(?!\p{L})/iu;
  const LIST_HEAD = /(?<!\p{L})(?:yoklama|katıl|devam çizelgesi|personel|ekip|vardiya|ad soyad|isim|imza|attend|participants|present|names)/iu;
  const CHAT_LINE = /^[\u200e\u200f ]*(?:\[[^\]\n]{4,28}\]|\d{1,4}[./-]\d{1,2}[./-]\d{2,4},? ?\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?: ?[ap]m)?|\d{1,2}[:.]\d{2}(?:[:.]\d{2})?)[ ]*[-–—]?[ ]*(?=\p{Lu})/iu;
  const LIST_ROW = /^[ \t]*(?:\d{1,3}[ ]?[.)-]|[-•*▪])[ \t]+(?=\p{Lu})/u;
  /** text[a]'dan başlayan ad: { a, b, soy: [a,b], ad: [a,b] } ("SOYAD, Ad" ise) ya da null. Sıradan sözcükte ("Termin", "Depo") durur. */
  function nameAt(text, a, list, row, sahip) {
    const seq = from => { NAME_AT.lastIndex = from; const m = NAME_AT.exec(text); if (!m) return null; const w = m[0].split(/[ \u00a0]+/); let n = 0, len = 0; for (const x of w) { if (isPlain(x) || (n && x === 'T' && /^\.?[ ]?C(?:\.|(?!\p{L}))/u.test(text.slice(from + m[0].indexOf(x, len) + 1, from + m[0].indexOf(x, len) + 4))) || (n && titleWord(w.slice(0, n), x, text, w[n + 1], sahip)) || /^[A-ZÇĞİÖŞÜ]{1}$/u.test(x) && n === 0) break; len = m[0].indexOf(x, len) + x.length; n++; } return n ? { a: from, b: from + len, w: w.slice(0, n), cut: n < w.length } : null; };
    const p = seq(a); if (!p) return null; const own = q => q.w.some(nameish), bas = q => q.w.every(x => x.length > 1 && x === x.toLocaleUpperCase('tr'));
    if (!p.cut && p.w.length < 3) { const m = text.slice(p.b, p.b + 3).match(/^,[ \u00a0]?(?=\p{Lu})/u), q = m && seq(p.b + m[0].length); // "KAPLAN, Ali", "Koç,Elif Su"
      if (q && !q.cut && q.w.length < 4 && !(list && p.w.length > 1 && q.w.length > 1) && (row || nameish(q.w[0]) || (bas(p) && !bas(q))) && (row || !nameish(p.w[0]) || p.w.length === 1 && (bas(p) && !bas(q) || !NAMES.has(tl(p.w[0])))) && !COMPANY.test(text.slice(p.a, q.b + 12).split('\n')[0])) return { a: p.a, b: q.b, soy: p, ad: q, n: p.w.length + q.w.length, own: own(q) || own(p) }; }
    return { a: p.a, b: p.b, n: p.w.length, own: own(p), w: p.w };
  }
  /** Belge düzeninden adlar; hits: [{ a, b, soy?, ad? }], ask: tek başına duran bilinmeyen sözcükler (sorulur). */
  function layoutNames(text, own) {
    const hits = [], ask = [], put = (h, one) => {
      if (!h) return false; const line = text.slice(h.a, (i => (i < 0 ? text.length : i))(text.indexOf('\n', h.a))), sonra = line.slice(h.b - h.a);
      if (COMPANY.test(line.slice(0, h.b - h.a + 14).replace(/[:;].*/su, '')) && !/^[ ]*[-–—,.;(]/.test(sonra) || CITY_ONE.test(text.slice(h.a, h.b))) return false;
      if (h.n < 2 && !h.own && !one) { ask.push({ a: h.a, b: h.b }); return false; } hits.push(h); return true; };
    const etiketler = []; for (let i = 0, j; i < text.length; i = j + 1) { j = text.indexOf('\n', i); if (j < 0) j = text.length; const l = text.slice(i, j); if (/[:：]/.test(l)) for (const m of l.matchAll(PERSON_LABEL)) etiketler.push([i + m.index, m[0]]); } // yalnız iki nokta taşıyan satırlar
    for (const [bas, etiket] of etiketler) { let at = bas + etiket.length; const list = LIST_LABEL.test(etiket);
      for (let k = 0; k < (list ? 40 : 1); k++) { const h = nameAt(text, at, list, false, own); if (!h) break; // "Müşteri: Gökhan⇥Kılıç": etiketli tek ad, satırın kalanında yalnız soyadı var
        const s = !h.soy && h.n === 1 && h.own && text.slice(h.b).match(SOYAD_SEKME); if (s && !isPlain(s[1]) && !CITY_ONE.test(s[1])) { h.b += s[0].length; h.n = 2; h.sekme = true; } put(h); const e = list && text.slice(h.b, h.b + 12).match(/^[ ]*(?:<[^>\n]*>)?[ ]*(?:[,;][ ]*|[ ](?:ve|and|&)[ ])(?=\p{Lu})/u); if (!e) break; at = h.b + e[0].length; } }
    let pos = 0, rows = [], baslik = '';
    const flush = () => { const bilinen = rows.filter(x => x.h && x.h.own).length, hepsi = rows.every(x => x.h && x.h.n > 1); if (rows.length > 1 && (bilinen * 2 >= rows.length || (hepsi && (bilinen || LIST_HEAD.test(baslik))))) for (const x of rows) if (x.h && x.h.n > 1) put(x.h); rows = []; };
    for (const line of text.split('\n')) {
      const c = line.match(CHAT_LINE); if (c) { const h = nameAt(text, pos + c[0].length, false, false, own); if (h && /^[ ]?:/.test(text.slice(h.b, h.b + 2)) && !COMPANY.test(text.slice(h.a, h.b))) put(h, true); }
      const l = !c && line.match(LIST_ROW); if (l) { const h = nameAt(text, pos + l[0].length, false, true, own), e = h && text.slice(h.b, pos + line.length); rows.push({ h: h && /^\s*(?:$|[-–—:;|(\t,])/.test(e) && !COMPANY.test(line) ? h : null }); } else if (line.trim()) { flush(); baslik = baslik.slice(-160) + ' ' + line.slice(0, 80); }
      pos += line.length + 1;
    }
    flush();
    // Noktalı virgülle ya da eğik çizgiyle ayrılmış "Soyad, Ad" dizisi: "Gök, Songül; Bayram, Bilge".
    if (text.includes(', ') && /[;/]/.test(text)) for (const m of text.matchAll(new RegExp(`${L}${NW}(?: ${NW})?, ${NW}(?: ${NW}){0,2}(?:[ ]*[;/][ ]*${NW}(?: ${NW})?, ${NW}(?: ${NW}){0,2})+(?![\\p{L}])`, 'gu'))) { let at = m.index; const l = []; for (const x of m[0].split(/[ ]*[;/][ ]*/)) { at = text.indexOf(x, at); const h = nameAt(text, at, false, true, own); if (h && h.soy && h.b === at + x.length) l.push(h); at += x.length; } if (l.length > 1 && l.filter(h => h.own).length * 2 >= l.length) l.forEach(h => put(h)); }
    // Cümle içinde "işlerini Bal, Damla yürütecek", satır başında "ÖZDEMİR, Ramazan söyledi". Virgülün solu da ilk ad olabiliyorsa ("Deniz, Ayşe") iki ayrı numara alır.
    if (text.includes(', ')) for (const m of text.matchAll(new RegExp(`(?<=^|[.!?:\\n][ ]*|[-•*][ ]|(?<![\\p{L}'’])\\p{Lu}?[\\p{Ll}\\d]+ )(${NW}(?: ${NW})?), (${NW}(?: ${NW}){0,2})(?=['’]\\p{Ll}|[ ]\\p{Ll}|[.;)]?[ ]*(?:\\n|$)|[.;)])`, 'gu'))) {
      const s = m[1].split(' '), g = m[2].split(' '), a = m.index, c = a + m[0].length - m[2].length; if (s.some(isPlain) || g.some(isPlain) || !nameish(g[0]) || CITY_ONE.test(m[1]) || COMPANY.test(m[1])) continue;
      const onceki = text.slice(Math.max(0, a - 30), a).match(/(?<![\p{L}'’])(\p{Lu}[\p{Ll}\d]+) $/u); if (onceki && !isPlain(onceki[1])) continue;
      const orta = /[\p{Ll}\d] $/u.test(text.slice(Math.max(0, a - 2), a)) || (s.length === 1 && /^[OD]['’]\p{Lu}/u.test(m[1]) && isSozcugu((text.slice(Math.max(0, a - 30), a).match(/(\p{L}+)[ ]?:[ ]*$/u) || ['', ''])[1])), buyuk = m[1].length > 1 && m[1] === m[1].toLocaleUpperCase('tr') && /\p{Ll}/u.test(m[2]), soy = { a, b: a + m[1].length, w: s }, ad = { a: c, b: c + m[2].length, w: g };
      if (buyuk && (m[1].length > 3 || orta || nameish(s[0]))) put({ a, b: ad.b, soy, ad, n: 3 }); else if (nameish(s[0])) { if (s.length === 1 && g.length < 4) hits.push({ a, b: soy.b, n: 1, own: true }, { a: c, b: ad.b, n: g.length, own: true }); } else if (orta) put({ a, b: ad.b, soy, ad, n: 3 }); else { ask.push(soy); hits.push({ a: c, b: ad.b, n: g.length, own: true }); }
    }
    // "Onayladı, O'Brien, Emily", "Hazırlayan, D’Arcy, Elif Su": iş sözünden sonra kesmeli soyadı ve ilk ad.
    if (/,/.test(text) && /[OD]['’]\p{Lu}/u.test(text)) for (const m of text.matchAll(new RegExp(`(?<![\\p{L}'’-])(\\p{L}+)[ ]?[,:][ ]?([OD]['’]\\p{Lu}\\p{L}+(?:-\\p{Lu}\\p{L}+)?),[ ]?(${NW}(?: ${NW}){0,2})(?![\\p{L}])`, 'gu'))) {
      const g = m[3].split(' '), b = m.index + m[0].length, a = b - m[3].length - m[0].slice(0, -m[3].length).match(/\p{L}['’][\p{L}-]+,[ ]?$/u)[0].length;
      if (isSozcugu(m[1]) && nameish(g[0]) && !g.some(isPlain) && !COMPANY.test(m[2]) && !hits.some(h => h.a < b && h.b > a)) put({ a, b, soy: { a, b: a + m[2].length, w: [m[2]] }, ad: { a: b - m[3].length, b, w: g }, n: 1 + g.length });
    }
    // "Kadir Hanım da (Küçükali) imzaladı": ayraçtaki soyadı.
    if (text.includes(' (')) for (const m of text.matchAll(new RegExp(`(?:Bey|Hanım)(?: d[ae])? \\((${NW})\\)`, 'gu'))) { const a = m.index + m[0].length - m[1].length - 1, x = { a, b: a + m[1].length, n: 1, own: true }; if (!isPlain(m[1]) && !CITY_ONE.test(m[1]) && !COMPANY.test(m[1])) (nameish(m[1]) ? hits : ask).push(x); }
    return { hits, ask };
  }
  /* ---------------- Taban kuralı (dondurulmuş) ----------------
   * 1.3.11'in ad bulma kuralı. DEĞİŞTİRİLMEZ, iyileştirilmez: yeni kural ne yaparsa yapsın bu kuralın gizlediği harf açılamaz (gizlenen = yeni ∪ taban, analyzeString).
   * Yalnız aralık verir; kişi numarasına ve uyarılara karışmaz. Ad listesi büyürken TABAN_NAMES ve TABAN_AMBIG'e dokunulmaz.
   */
  const TABAN_LISTE = new Set([...TABAN_NAMES, ...TABAN_AMBIG].map(foldText).filter(x => x.length >= 4));
  const TABAN_ETIKET = new RegExp(`(?:${L}(?:Sayın|Sn\\.|Dr\\.|Av\\.|Prof\\.|Doç\\.|Uzm\\.|Op\\.)\\s+|${L}(?:Ad(?:ı)?\\s*(?:ve\\s*)?Soyad(?:ı)?|İsim|Müşteri|Hasta|Danışan|Çalışan|Personel|Yetkili|Gönderen|Alıcı|Kişi|Sorumlu)\\s*:\\s*)(${CAP}(?:[ \\t]+${CAP}){0,2})`, 'gu');
  const TABAN_DIZI = new RegExp(`${L}${CAP}(?:[ \\t]+${CAP}){0,5}`, 'gu'), TABAN_HITAP = new RegExp(`${L}(${CAP})(?=[ \\t]+(?:(?:Bey|Hanım)${R}|(?:Hn|Hnm|Bn)\\.))`, 'gu');
  /** Dönüş: [{ prio, cat: 'AD', a, b, key }]. fullNames: önceden bilinen ad soyadlar · yerler(sözcük): metindeki yerleri · ara(adlar): ekli ve küçük harfli yazılışlar */
  function tabanAdlari(text, fullNames, yerler, ara) {
    const o = [], fulls = [], add = (prio, a, b, key) => o.push({ prio, cat: 'AD', a, b, value: text.slice(a, b), key: key || keyOf('AD', text.slice(a, b)) });
    if (text.includes('\n')) tableCandidates(text, (prio, cat, a, b) => { if (cat === 'AD') add(prio, a, b); }, c => c === 'AD');
    const name = (a, v, full) => { add(full ? 40 : 42, a, a + v.length); if (full) fulls.push(v); }, bilinen = w => TABAN_NAMES.has(tl(w)) || TABAN_AMBIG.has(tl(w));
    for (const m of text.matchAll(TABAN_ETIKET)) { let son = 0; for (const x of m[1].matchAll(/\S+/g)) { if (isStop(x[0])) break; son = x.index + x[0].length; } const v = m[1].slice(0, son); if (v) name(m.index + m[0].length - m[1].length, v, /\s/.test(v)); }
    for (const m of text.matchAll(TABAN_DIZI)) {
      const at = [], w = []; for (const x of m[0].matchAll(/[^ \t]+/g)) { w.push(x[0]); at.push(m.index + x.index); }
      for (let i = 0; i < w.length;) {
        const list = bilinen(w[i]), ascii = !list && plainAscii(w[i]) && TABAN_LISTE.has(foldText(w[i])); if (!list && !ascii) { i++; continue; }
        let j = i + 1; while (j < w.length && (j - i < 3 || (j - i === 3 && bilinen(w[i + 1]) && bilinen(w[i + 2]))) && !isStop(w[j])) j++;
        if (j - i > 1 || !(ascii || TABAN_AMBIG.has(tl(w[i])))) name(at[i], text.slice(at[i], at[j - 1] + w[j - 1].length), j - i > 1); i = j;
      }
    }
    for (const m of text.matchAll(TABAN_HITAP)) add(43, m.index, m.index + m[1].length);
    const all = new Set(fulls.concat(fullNames));
    for (const full of all) { const w = full.split(/\s+/), key = keyOf('AD', full);
      for (const x of new Set([w[0], w[w.length - 1]])) if (x.length > 2) for (const f of new Set([x, x.toLocaleUpperCase('tr'), x[0].toLocaleUpperCase('tr') + x.slice(1).toLocaleLowerCase('tr')])) for (const a of yerler(f)) add(41, a, a + f.length, key); }
    const list = [...all], bare = list.filter(n => !list.some(q => q !== n && foldText(n).startsWith(foldText(q)) && SFX.test(foldText(n).slice(q.length))));
    if (bare.length) for (const m of ara(bare)) if (m.sure) add(39, m.index, endOf(m), m.item.key);
    return o;
  }
  const KISALTMA = /^(?:İK|İSG|BT|IT|HR|HSE|PDF|CSV|WMS|ERP|SAP|KVKK|SGK|KDV|OSB|AVM|KPI|TIR)$/; // "Hasan Su Bulut İK'ya iletecek"
  const GROUP_RE = new RegExp(`${L}${CAP}(?: ${CAP}){1,4}`, 'gu');
  function findCandidates(text, ctx) {
    const cands = [];
    const add = (prio, cat, a, b, extra) => cands.push({ prio, cat, a, b, value: text.slice(a, b), ...extra });
    const scan = (re, fn) => { for (const m of text.matchAll(re)) fn(m); };
    const on = c => ctx.cats.has(c);

    // Elle eklenen ifadeler ve anahtardaki değerler: kesin eşleşen gizlenir, belirsiz olan cands.near ile kontrole düşer.
    cands.near = [];
    const search = (finder, prio) => { const hits = finder.find(text); if (finder === ctx.finder) { cands.reversed = hits.reversed; cands.whole = hits.whole; } for (const m of hits) if (m.sure) add(m.item.force ? 0 : prio, m.item.label, m.index, m.index + m.text.length, { entity: m }); else cands.near.push(m); };
    search(ctx.finder, 1);
    if (!ctx.auto) return cands;

    // "SOYAD, Ad" yazılışı kişinin düz adına bağlanır: "KAPLAN, Ali" ile "Ali Kaplan" aynı numara, virgül yerinde kalır.
    const yapi = [], kisalt = (a, v) => { const q = onSozu(v, ctx.tekil()); if (!q) return a; if (q.ayri) { ayriAd.push(a); return a; } if (!q.soz.every(siradanSoz)) bagAd.push(a + q.a); return a + q.a; }, ayriAd = [], bagAd = [], addName = h => { if (!h.soy && !h.sekme && h.n > 2) { const a = kisalt(h.a, text.slice(h.a, h.b)); if (a > h.a) h = { ...h, a, n: text.slice(a, h.b).split(/[ \u00a0]+/).length }; } if (ctx.excluded.has('V|' + clean(text.slice(h.a, h.b)))) return; const v = h.soy ? text.slice(h.ad.a, h.ad.b) + ' ' + text.slice(h.soy.a, h.soy.b) : text.slice(h.a, h.b); yapi.push({ v: normValue(v), a: h.a, b: h.b, n: h.n });
      if (h.sekme) add(38.5, 'AD', h.a, h.b, { entity: { index: h.a, text: v, item: { v: normValue(v), label: 'AD', key: keyOf('AD', v), auto: true }, sure: true, kind: 'name', bol: true } }); else if (h.soy) add(38.5, 'AD', h.a, h.b, { entity: { index: h.a, text: text.slice(h.a, h.b), item: { v, label: 'AD', key: keyOf('AD', v), auto: true }, sure: true, kind: 'order' } }); else add(39.5, 'AD', h.a, h.b); };
    cands.soyadHucre = new Set(); tableCandidates(text, (prio, cat, a, b, x) => { if (cat === 'AD' && x && /^(?:soyad[ıi]?|ad[ıi]?|isim|last name|surname|first name|name|full name|ad(?:[ıi])?[ _]*(?:ve[ _]*)?soyad[ıi]?|soyad[ıi]?[ _,/-]*ad[ıi]?)$/iu.test(x.trim())) cands.soyadHucre.add(a); add(prio, cat, a, b); }, on, addName);
    if (on('AD') && /\p{Lu}/u.test(text)) { const y = layoutNames(text, ctx.own); y.hits.forEach(addName); cands.ask = y.ask; }
    const num = /\d{2}/.test(text); // sayı taşımayan hücrede numara kalıpları aranmaz
    if (on('IBAN') && num) {
      scan(/(?<![A-Za-z0-9])[Tt][Rr][\s.-]{0,2}\d{2}(?:[\s.-]{0,2}\d{4}){5}[\s.-]{0,2}\d{2}(?!\d)|(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,6}(?:\s?[A-Z0-9]{1,3})?(?![A-Za-z0-9])/g, m => { if (/^tr/i.test(m[0]) || validIBAN(m[0])) add(20, 'IBAN', m.index, m.index + m[0].length); });
      // Ülke kodu yazılmamış 24 hane: sağlaması tutuyorsa hesaptır (rastgele sayıda olasılık 1/97, 4'lü grup ya da bitişik yazım ister).
      scan(/(?<![\p{L}\d.,-])\d{2}(?:[ \u00a0.-]{0,2}\d{4}){5}[ \u00a0.-]{0,2}\d{2}(?![\p{L}\d]|[.,]\d)/gu, m => { if (validIBAN(m[0])) add(20, 'IBAN', m.index, m.index + m[0].length); });
    }
    if (on('EPOSTA')) scan(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, m => add(21, 'EPOSTA', m.index, m.index + m[0].length));
    if (on('EPOSTA') && /[[(](?:at|et)[\])]/i.test(text)) scan(/[\p{L}\p{N}._%+-]+\s?[[(](?:at|et)[\])]\s?[\p{L}\p{N}-]+(?:(?:\.|\s?[[(](?:dot|nokta)[\])]\s?)[\p{L}\p{N}-]+)+/giu, m => add(21, 'EPOSTA', m.index, m.index + m[0].length));
    if (on('KART') && num) scan(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, m => { const d = digits(m[0]); if (d.length >= 13 && d.length <= 19 && luhn(d)) add(22, 'KART', m.index, m.index + m[0].length); });
    if (on('TCKN') && num) {
      scan(/(?<!\d)\d{11}(?!\d)/g, m => { if (validTCKN(m[0])) add(23, 'TCKN', m.index, m.index + 11); });
      // "482 739 165 86", "482-739-165-86": elle yazılan ayraçlı kimlik no; sağlama haneleri tutmalı. "12.345.678.901" gibi binlik yazım değildir.
      scan(/(?<![\d.,-]|\d[ \u00a0])[1-9]\d{1,5}(?:[ \u00a0.-]\d{2,6}){1,4}(?![\d]|[.,-]\d|[ \u00a0]\d)/g, m => { const d = digits(m[0]); if (d.length === 11 && !/^\d{1,3}(?:[ \u00a0.]\d{3})+$/.test(m[0]) && validTCKN(d)) add(23, 'TCKN', m.index, m.index + m[0].length); });
      // Önünde "TC kimlik no" yazan 11 hane, bir hanesi yanlış yazılmış olsa da kimlik numarasıdır.
      scan(/(?<!\p{L})(?:T\.?\s?C\.?(?:\s*(?:kimlik|no|numarası))*|tckn|kimlik\s*(?:no|numarası))\s*[:.]?\s*(\d(?:[ .-]?\d){10})(?![ .-]?\d)/giu, m => { const a = m.index + m[0].length - m[1].length; add(23, 'TCKN', a, a + m[1].length); });
    }
    if (on('VKN') && num) scan(/(?:vergi(?:\s+(?:no|numarası|kimlik))*|vkn|(?<!\p{L})v\.\s?no|(?<!\p{L})v\.?d\.?(?:\s*\/)?(?:\s*(?:no|vkn))?)\s*[:.]?\s*(\d{10})(?!\d)/giu, m => { if (validVKN(m[1])) { const a = m.index + m[0].length - 10; add(24, 'VKN', a, a + 10); } });
    if (on('TEL') && num) scan(/(?<!\d)(?:(?:\+?90[\s.-]?|0[\s.-]?)?\(?5\d{2}\)?[\s./-]{0,2}\d{3}[\s.-]?\d{2}[\s.-]?\d{2}|(?:\+?90[\s.-]?|0)\(?[234]\d{2}\)?[\s./-]{0,2}\d{3}[\s.-]?\d{2}[\s.-]?\d{2})(?!\d)/g, m => add(25, 'TEL', m.index, m.index + m[0].length));
    // "Tel: 216 555 11 22": başındaki 0 yazılmamış sabit hat yalnız etiketinin arkasında tanınır.
    if (on('TEL') && num) scan(/(?<!\p{L})(?:tel(?:efon)?|gsm|cep|fa(?:ks|x))(?:\s*no)?\s*[:.]?\s*(\(?[2-5]\d{2}\)?[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2})(?!\d)/giu, m => { const a = m.index + m[0].length - m[1].length; add(25, 'TEL', a, a + m[1].length); });
    // Ülke kodlu yabancı numara: "+1 415 555 2671", "0044 20 7946 0958". Para birimi ya da yüzde gelen sayı telefon değildir.
    if (on('TEL') && num) scan(/(?<![\p{L}\p{N}+])(?:\+[1-9]|00[1-9]\d{0,2}[ .-])(?:[ \t\u00a0.()/-]{0,2}\d){7,14}(?!\d)(?!\s?(?:TL|TRY|USD|EUR|GBP|[₺$€£%]))/gu, m => add(25, 'TEL', m.index, m.index + m[0].length));
    if (on('IP')) scan(/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g, m => add(26, 'IP', m.index, m.index + m[0].length));
    if (on('ADRES') && ADDR_HINT.test(text)) {
      const [buyuk, kucuk] = addrRe();
      scan(buyuk, m => add(30, 'ADRES', m.index, m.index + m[0].trimEnd().length));
      scan(kucuk, m => add(30, 'ADRES', m.index, m.index + m[0].length));
    }
    if (on('FIRMA')) scan(new RegExp(`${L}(?:\\p{Lu}[\\p{L}&'’.-]*\\s+(?:ve\\s+)?){1,5}(?:A\\.?Ş\\.?|L(?:td|TD)\\.?\\s*Ş(?:ti|Tİ)\\.?|LTD\\.?\\s*STI\\.?|LİMİTED\\s+ŞİRKETİ|ANONİM\\s+ŞİRKETİ|HOLDİNG|Limited\\s+Şirketi|Anonim\\s+Şirketi|Holding)${R}`, 'gu'), m => add(31, 'FIRMA', m.index, m.index + m[0].length));
    if (on('PLAKA') && num) scan(/(?<![\p{L}\p{N}])(0[1-9]|[1-7]\d|8[01])\s?([A-PR-VYZ]{1,3})\s?(\d{2,4})(?![\p{L}\p{N}])/gu, m => { if (!/^(TL|KG|GB|MB|KM|CM|MM|LT|ADET)$/.test(m[2]) || (m[2] === 'KM' && m[3].length >= 3)) add(32, 'PLAKA', m.index, m.index + m[0].length); });
    if (on('PLAKA') && num) {
      // Tireli ya da beş haneli yazım ve küçük harf: harf sayısı ile rakam sayısı plaka düzenine uymalı ("34-ABC-123", "34 A 12345").
      const shape = (h, r) => [[4, 5], [3, 4], [2, 3]][h.length - 1].includes(r.length);
      scan(/(?<![\p{L}\p{N}-])(0[1-9]|[1-7]\d|8[01])[ -]?([A-PR-VYZ]{1,3})[ -]?(\d{2,5})(?![\p{L}\p{N}-])/gu, m => { if ((m[0].includes('-') ? m[3][0] !== '0' : m[3].length === 5) && shape(m[2], m[3]) && (!PLATE_UNIT.test(m[2]) || m[3].length >= 3 && m[2] === 'KM')) add(32, 'PLAKA', m.index, m.index + m[0].length); });
      // Küçük harf "10 ay 2024", "15 cm 200" gibi sözlere benzer: bitişikse ya da yakınında plaka/araç sözü varsa gizlenir, yoksa öneri olur.
      for (const m of smallPlates(text)) if (m.sure && shape(m.h, m.r)) add(32, 'PLAKA', m.index, m.index + m.text.length);
    }
    // KM birim de olabilir ("34 KM 12"); iki harfli plakada 3–4 hane geçerli olduğu için "35 KM 828" plaka sayılır.
    if (on('TARIH')) for (const d of datesIn(text)) if (!/\p{L}\D*\d{2}$/u.test(d.text)) add(50, 'TARIH', d.index, d.index + d.text.length);
    if (on('TUTAR')) for (const n of numbersIn(text)) {
      if (!n.cur) continue;
      // Para birimi ve "bin/milyon" tutarın parçasıdır: "45 bin TL", "USD 1,200.00", "₺3.500" bütün olarak gizlenir.
      let a = n.index, b = n.index + n.text.length;
      const pre = curBefore(text, a), mu = text.slice(b, b + 12).match(MULT_RE);
      a -= pre.length;
      if (mu) b += mu[0].length;
      const post = curAfter(text, b); b += post.length;
      if (pre || post) add(51, 'TUTAR', a, b);
      else cands.near.push({ index: n.index, text: n.text, item: { v: n.text, label: 'TUTAR' }, sure: false, kind: 'amount' });
    }

    if (on('AD')) {
      const fulls = [...new Set(yapi.filter(h => h.n > 1).map(h => h.v))], icinde = (a, b) => yapi.some(h => a < h.b && b > h.a);
      const name = (a, value, isFull) => {
        if (isFull && !value.includes('\t')) { const b = kisalt(a, value); value = value.slice(b - a); a = b; }
        if (value.includes('\t')) { let at = a; for (const x of value.split('\t')) { const v = x.trim(); if (v) add(40, 'AD', at + x.indexOf(v), at + x.indexOf(v) + v.length); at += x.length + 1; } return; } // iki hücre: ikisi de gizlenir, tek kişi sayılmaz
        // "James Browns report": sonu s olan yazılışın s'sizi bilinen kişiyse s iyelik ekidir, açık kalır.
        if (isFull && /\p{Ll}s$/u.test(value)) { const kok = value.slice(0, -1), f = foldText(normValue(kok)), it = (ctx.own && ctx.finder.items.find(x => foldText(x.v) === f)) || null;
          if (it) { add(38, 'AD', a, a + kok.length, { entity: { index: a, text: kok, item: it, sure: true, kind: 'name' } }); return; } if (gecer(ctx.allText || text, kok, () => true)) value = kok; }
        add(isFull ? 40 : 42, 'AD', a, a + value.length); if (isFull) fulls.push(value.replace(/\u00a0/g, ' ')); };
      const words = s => s.split(/\s+/);
      const trimStop = s => { const keep = []; for (const x of words(s)) { if (isStop(x)) break; keep.push(x); } return keep.join(' '); };
      const labelRe = new RegExp(`(?:${L}(?:Sayın|Sn\\.|Dr\\.|Av\\.|Prof\\.|Doç\\.|Uzm\\.|Op\\.)\\s+|${L}(?:Ad(?:ı)?\\s*(?:ve\\s*)?Soyad(?:ı)?|İsim|Müşteri|Hasta|Danışan|Çalışan|Personel|Yetkili|Gönderen|Alıcı|Kişi|Sorumlu)\\s*:\\s*)(${CAP}(?:[ \\t]+${CAP}){0,2})`, 'gu');
      scan(labelRe, m => { const v = trimStop(m[1]); if (v && !words(v).every(x => isPlain(x) || CITY_ONE.test(x)) && !(COMPANY.test(v) && !words(v).some(nameish))) { const a = m.index + m[0].length - m[1].length, son = words(v).reduce((at, x) => m[1].indexOf(x, at) + x.length, 0); name(a, m[1].slice(0, son), v.includes(' ')); } });
      scan(new RegExp(`${L}${CAP}(?:[ \\t\\u00a0]+${CAP}){0,5}`, 'gu'), m => {
        const w = words(m[0]); let off = m.index, i = 0;
        // Sekme hücre sınırıdır: yalnız "Ad⇥Soyad" (tek sözcük, sonra soyadı) aşılır; "James Baker⇥York" içindeki York ad değildir.
        const tabStop = (take, next) => m[0].includes('\t') && (() => { const q = text.slice(off).match(new RegExp('^' + take.map(escLit).join('[ \\t]+') + '([ \\t]+)' + escLit(next), 'u')); return !!q && q[1].includes('\t'); })();
        const skipSpace = () => { off += text.slice(off).match(/^[ \t\u00a0]*/)[0].length; };
        if (/(?<!\p{L})\p{Lu}['’]$/u.test(text.slice(Math.max(0, off - 3), off))) { off += w[0].length; i = 1; skipSpace(); } // "O'Connor": soyadının içindeki Connor ayrı ad değildir
        // Hücre sınırında ad biter; arkadaki hücre kendi başına okunur. Eskiden iki hücre tek ad sanılıp gizleniyordu: gizli kişinin o sözcüğü listede olmasa da gizli kalır (zorla).
        let zorla = false; const gizliSoz = () => ctx.soz || (ctx.soz = new Set((ctx.gizli || ctx.finder.items).flatMap(it => [...wordSet(it.v)]))); // yalnız gizli kişilerin sözcükleri: "Bulut⇥Kapıda ödeme" açık kalır
        while (i < w.length) {
          const lw = tl(w[i]);
          const ascii = !nameish(w[i]) && plainAscii(w[i]) && NAMES_F.has(foldText(w[i]));
          if (ascii || nameish(w[i]) || zorla) {
            const take = [w[i]]; let j = i + 1;
            // Dört sözcük: "Mehmet Ali Can Yıldırım" üç ad bir soyaddır; ortadakiler ad değilse üçte durulur.
            while (j < w.length && (take.length < 3 || (take.length === 3 && (nameish(take[1]) || take[1].length < 5) && (nameish(take[2]) || (!w[j + 1] && !m[0].includes('\t') && !CITY_ONE.test(w[j]))))) && !isPlain(w[j]) && !titleWord(take, w[j], text, w[j + 1], ctx.own) && !tabStop(take, w[j]) && !(take.length > 1 && KISALTMA.test(w[j]))) take.push(w[j++]);
            // "Burak Deniz Aktaş Doğan": iki ilk ad, iki soyadı. Üç sözcüklü okuyuşun soyadı da ("Aktaş") metnin başka yerinde yine aranır.
            const hucre = j < w.length && take.length < 3 && !isStop(w[j]) && !(j - i > 1 && tabStop(take.slice(0, 1), take[1])), yan = hucre && tabStop(take, w[j]), tek = zorla || (hucre && take.length === 1 && (gizliSoz().has(foldText(take[0])) || (yan && nameish(w[j]))));
            if (take.length === 4 && j === w.length - 1 && nameish(w[j]) && !isPlain(w[j]) && !m[0].includes('\t')) take.push(w[j++]);
            if (take.length > 3) fulls.push(take.slice(0, 3).join(' '));
            const real = text.slice(off).match(new RegExp('^' + take.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[ \\t\\u00a0]+'), 'u'));
            if (real) { // "Oscar O'Connor", "Jack Lloyd-Webb", "Wendy MacLeod": büyük harfle süren soyadı adın parçasıdır; cümle ortasında listede olmayan ön ad da ("yerine Umay Han Ateş")
              const son = text.slice(off + real[0].length).match(/^(?:[ ]\p{Lu}['’]\p{Lu}\p{L}+|-\p{Lu}\p{L}+|\p{Lu}\p{Ll}+)(?:-\p{Lu}\p{L}+)?/u); if (son && !isPlain(son[0].slice(1))) { if (take.length > 1) fulls.push(take.join(' ')); real[0] += son[0]; if (son[0][0] === ' ') take.push(son[0].slice(1)); }
              const bag = text.slice(Math.max(0, off - 30), off).match(/(?<!\p{L})\p{Lu}[\p{L}'’]*-$/u); if (bag && !isPlain(bag[0].slice(0, -1))) { off -= bag[0].length; real[0] = bag[0] + real[0]; } // "YILMAZ-KAYA Ece": tireli soyadının ilk yarısı da
              const on1 = !bag && i > 0 && w[i - 1], sol = on1 && !isPlain(on1) && !nameish(on1) && !CITY_ONE.test(on1) && take.length > 1 && text.slice(0, off).endsWith(on1 + ' ') && !(on1 === on1.toLocaleUpperCase('tr') && take[0] === take[0].toLocaleUpperCase('tr'));
              // "Koliyi Bülent Akın getirdi", "Anahtar Gülşah Aksoy'da": öndeki sözcük ekliyse ya da ad metinde onsuz da geçiyorsa ada katılmaz.
              const ayri = sol && !adSozu(on1) && (siradanSoz(on1) || ctx.tekil().has(foldText(normValue(real[0]))));
              if (sol && !ayri && /[\p{Ll}\p{N},;:(]["“ ]*$/u.test(text.slice(Math.max(0, off - on1.length - 6), off - on1.length - 1))) { off -= on1.length + 1; real[0] = on1 + ' ' + real[0]; }
            }
            if (real && !icinde(off, off + real[0].length) && (take.length > 1 || tek || !(ascii || AMBIG.has(lw)))) name(off, real[0], take.length > 1);
            zorla = yan && !isPlain(w[j]) && !CITY_ONE.test(w[j]) && gizliSoz().has(foldText(w[j])); i = j; off += real ? real[0].length : take.join(' ').length; skipSpace(); continue;
          }
          zorla = false; off += w[i].length; skipSpace(); i++;
        }
      });
      scan(new RegExp(`${L}(${CAP}(?:-${CAP})*)(?=[ \\t]+(?:(?:Bey|Hanım)${R}|(?:Hn|Hnm|Bn)\\.))`, 'gu'), m => add(43, 'AD', m.index, m.index + m[1].length));
      // "Ahmet Yılmaz" bilindikten sonra tek başına "Yılmaz" açıkta kalmasın.
      const fullNames = new Set(fulls.concat(ctx.fullNames || []));
      let dizin = null; // metindeki her sözcüğün yerleri: ad başına metni baştan taramak yerine bir kez kurulur
      const yerler = f => { if (!/^[\p{L}\p{N}]+$/u.test(f)) { const o = []; scan(new RegExp(`${L}${escLit(f)}${R}`, 'gu'), m => o.push(m.index)); return o; } if (!dizin) { dizin = new Map(); for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) { const l = dizin.get(m[0]); if (l) l.push(m.index); else dizin.set(m[0], [m.index]); } } return dizin.get(f) || []; };
      // "Umut Yılmaz-Kaya" bulununca yalnız "Yılmaz" yazılan yer de açık kalmaz.
      for (const full of [...fullNames, ...[...fullNames].filter(x => /\p{L}-[^\s]*$/u.test(x) && x.includes(' ')).map(x => x.replace(/-[^\s]*$/, ''))]) {
        const w = words(full), parent = keyOf('AD', full);
        for (const [part, word] of [['ILK', w[0]], ['SON', w[w.length - 1]]]) {
          if (word.length < 3) continue;
          for (const f of new Set([word, word.toLocaleUpperCase('tr'), word[0].toLocaleUpperCase('tr') + word.slice(1).toLocaleLowerCase('tr')])) for (const a of yerler(f)) add(41, 'AD', a, a + f.length, { part, parent, parentValue: full });
          // Küçük harfli tek parça ("öztürk") sıradan sözcük de olabilir: gizlenmez, şüpheli listesine girer.
          if (word.length >= 4 && !AMBIG.has(tl(word))) for (const a of yerler(tl(word))) cands.near.push({ index: a, text: tl(word), item: { v: full, label: 'AD', key: parent }, sure: false, kind: 'name' });
        }
      }
      // Bulunan ad metnin başka yerinde küçük harfle ya da ekli geçiyorsa ("ayşe yılmaz", "Mehmet Öztürkün") o da aynı kişidir.
      // "Mehmet Öztürkün" ayrı bir kişi sayılmaz: başka bir adın ekli hali listeden çıkar, aynı etiketi alır.
      // Gizli "Ilgın Naz Güneş"in ilk adları bir arada ("Ilgın Naz Bey"): listede olmayan "Ilgın" açıkta kalmasın.
      if (ctx.own && ctx.own.pairs && (f => ctx.own.pairs.length > 200 || ctx.own.pairs.some(k => f.includes(k)))(foldText(text))) scan(GROUP_RE, m => { const w = m[0].split(' '); let a = m.index; while (w.length && isPlain(w[0])) a += w.shift().length + 1; while (w.length && isPlain(w[w.length - 1])) w.pop(); const v = w.join(' '), h = w.length > 1 && ctx.own.get(foldText(v)); if (h && h.side === 'ILK' && !besideName(text, a, a + v.length, ctx.own)) add(38, 'AD', a, a + v.length); });
      cands.fulls = [...fullNames]; cands.ayriAd = ayriAd; cands.bagAd = bagAd;
      // "Boysan Murat Berkmen": öndeki söz yalnız ek sözlükte biliniyorsa ad kuralı onu görmez; başka birinin adıdır, açık kalmaz.
      const onAd = []; for (const c of cands) if (c.cat === 'AD' && !c.part && /\p{L}[ \u00a0]+\p{L}/u.test(c.value)) { const m = text.slice(Math.max(0, c.a - 40), c.a).match(/(?<![\p{L}\p{N}'’-])(\p{Lu}[\p{L}'’-]+)[ \u00a0]{1,3}$/u); if (m && adSozu(m[1]) && !nameish(m[1]) && !isPlain(m[1]) && ctx.tekil().has(foldText(normValue(c.value)))) onAd.push([c.a - m[0].length, m[1].length]); }
      for (const [a, n] of onAd) add(38.2, 'AD', a, a + n);
      const list = [...fullNames].filter((n, i, l) => !(/[iıİI]/.test(n) && l.some((o, j) => j < i && o !== n && ayniHarfsiz(o, n)))), bare = list.filter(n => !list.some(o => o !== n && foldText(n).startsWith(foldText(o)) && SFX.test(foldText(n).slice(o.length)))), adAra = adlar => makeFinder(adlar.map(v => ({ v, label: 'AD', key: keyOf('AD', v) })));
      // Adın ne ilk ne son sözcüğü bu yazılışın dışında geçiyorsa ekli, ters ya da harfsiz başka yazılışı yoktur, aranmaz.
      let duz = null; const kac = (t, x) => { let n = 0; for (let i = t.indexOf(x); i >= 0; i = t.indexOf(x, i + x.length)) n++; return n; };
      const ozel = /[\p{M}\u00ad\u200b-\u200d\u2060\ufeff]|%[0-9a-f]{2}/iu.test(text); // birleşen işaret, görünmez karakter ya da bağlantı kodu: sayım güvenilmez, hep aranır
      const sinirli = x => { let n = 0; for (let i = text.indexOf(x); i >= 0; i = text.indexOf(x, i + x.length)) if (!HARF.test(text[i - 1] || '') && !HARF.test(text[i + x.length] || '')) n++; return n; }; // "HiOsman Yeşilyurt" içindeki geçiş kendi başına değildir
      const baskaYazilis = x => { if (ozel) return true; duz = duz || foldText(text); const w = x.split(/\s+/), n = sinirli(x); return kac(duz, foldText(w[0])) !== n || kac(duz, foldText(w[w.length - 1])) !== n; };
      let son = null; if (bare.length) { son = adAra(bare); const bul = son.find, tut = son; son.find = (x, y) => (tut.sonuc = bul.call(tut, x, y)); search(son, 39); }
      if (/\p{Lu}/u.test(text)) cands.taban = tabanAdlari(text, ctx.tabanAd ? [...ctx.tabanAd, ...(ctx.fullNames || [])] : ctx.fullNames || [], yerler, adlar => { const f = adlar.filter(x => !bare.includes(x) && baskaYazilis(x)), kesin = r => r.kesin || []; return (son ? kesin(son.sonuc) : []).concat(f.length ? kesin(adAra(f).find(text)) : []); }); // birbiriyle çakışan eşleşmeler elenmez: biri ötekini düşürüp harfini açmasın
    }
    if (cands.some(c => c.cat === 'AD' && !c.entity && !c.part && c.prio !== 43 && acikSoz(c.value.split(' ')[0]))) { // "Sorumlu: Depo", sütunda "Raf"
      const koru = new Set([...(ctx.gizli || ctx.finder.items).map(x => x.v), ...(ctx.fullNames || []), ...(cands.fulls || [])].flatMap(v => [...wordSet(v)]));
      for (let i = cands.length; i--;) { const c = cands[i]; if (c.cat === 'AD' && !c.entity && !c.part && c.prio !== 43 && acilir(text, c.a, c.b, koru, cands.soyadHucre, ctx.tekil && ctx.tekil())) cands.splice(i, 1); }
    }
    // Gizlenen bir sayı (Adet 1005) IBAN'ın ya da telefonun içindeki dört haneyle aynıysa numarayı bölmez: numaranın bütünü gizlenir.
    const ids = cands.filter(c => !c.entity && ID_CATS.has(c.cat));
    if (ids.length) { const near = cands.near, keep = cands.filter(c => !(c.entity && insideId(ids, c.a, c.b, c.value))); keep.near = near; keep.reversed = cands.reversed; keep.whole = cands.whole; keep.fulls = cands.fulls; keep.soyadHucre = cands.soyadHucre; keep.ayriAd = cands.ayriAd; keep.bagAd = cands.bagAd; keep.ask = cands.ask; keep.taban = cands.taban; return keep; }
    return cands;
  }
  /** "0532 123 45 67", "+90 532 123 45 67" ve "532.123.45.67" aynı numaradır. */
  const telKey = d => { d = d.replace(/^00/, ''); return /^90\d{10}$/.test(d) ? d.slice(2) : /^0\d{10}$/.test(d) ? d.slice(1) : d; };
  function keyOf(cat, value) {
    const dig = ['TCKN', 'VKN', 'KART', 'TEL'].includes(cat);
    return cat + '|' + (cat === 'TEL' ? telKey(digits(value)) : dig ? digits(value) : (cat === 'IBAN' ? ibanText(clean(value)) : clean(value).replace(/\s/g, ' ')));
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
  /*
   * Gizlenen adın açıkta kalan parçası (27 Aralık 2026, ikinci tur): her "Demir" uyarı olunca temiz 300 satırlık listede 783 uyarı çıktı, %4'ü haklıydı.
   * Haklı olan: parçanın sahibi AYNI satırda (aynı hücre, aynı kayıt, metinde aynı satır) gizlenmişse ("Ayşe Demir" gizli, notta "Demir Hanım").
   * Bunlar tek tek, kesilmeden listelenir (kind 'piece'). Sahibi başka satırda olanlar (açık temsilci, il, kurum) sözcük başına tek özet satırı olur
   * (kind 'pieceSum', n: kaç kez, owners: kaç gizli adın parçası) ve toplam uyarı sayısına girmez.
   */
  const wordSet = v => new Set(wordsOf(foldText(String(v))).map(w => w.w));
  function pieceLog() {
    const own = [], rest = new Map(), rows = new Set();
    return {
      /** has: sözcük bu satırda gizlenen bir değerin parçası mı · row: satırın kimliği (kaç satır sayımı için) */
      add(m, where, has, row, same) { // same: bu yer başka bir aramada zaten sayıldı; yalnız sahibi eklenir
        const w = evenApos(foldText(m.text));
        if (has && w.split("'").every(x => has(x))) { if (!same) { own.push({ value: m.word || m.text, kind: 'piece', where }); rows.add(row); } return; }
        const e = rest.get(w) || rest.set(w, { value: m.text, kind: 'pieceSum', where, n: 0, keys: new Set() }).get(w); if (!same) e.n++; e.keys.add(m.item.key || m.item.v);
      },
      merge(x) { if (x.kind === 'piece') { own.push(x); rows.add(x.row); } else { const w = foldText(x.value), e = rest.get(w) || rest.set(w, { value: x.value, kind: 'pieceSum', where: x.where, n: 0, keys: new Set() }).get(w); e.n += x.n; for (const k of x.keys || []) e.keys.add(k); } },
      own, rows,
      sums() { return [...rest.values()].sort((a, b) => b.n - a.n).map(e => ({ value: e.value, kind: 'pieceSum', where: e.where, n: e.n, owners: e.keys.size, keys: e.keys })); },
      /** Haklı olanlar listenin başına, özetler arkasına; öteki uyarılar yerinde. total yalnız haklıları sayar. */
      into(near) { const sums = this.sums().map(({ keys, ...e }) => e); near.list = own.concat(sums, near.list); near.total += own.length; if (own.length || sums.length) near.piece = { rows: rows.size, n: own.length, words: sums.length, rest: sums.reduce((a, e) => a + e.n, 0) }; return near; }
    };
  }
  /**
   * Serbest metnin parça uyarıları, tablodakiyle aynı biçimde ({ total, list, piece }): ekran ve MCP tek biçim okur. where: { line } (1'den başlar).
   * ignored: kullanıcının "açık kalsın" dediği sözcükler (clean ile); listeden düşer, left'te sayılır. Parça yoksa list boştur.
   */
  function textNear(near, text, ignored) {
    const ign = new Set(ignored || []), all = near.filter(x => x.kind === 'piece' || x.kind === 'pieceSum'), open = all.filter(x => !ign.has(clean(x.text)));
    const line = at => { let n = 1; for (let i = text.indexOf('\n'); i >= 0 && i < at; i = text.indexOf('\n', i + 1)) n++; return n; };
    const list = open.map(x => Object.assign({ value: x.text, kind: x.kind, where: { line: line(x.index) } }, x.kind === 'pieceSum' ? { n: x.n, owners: x.owners } : {}));
    const own = list.filter(x => x.kind === 'piece'), sums = list.filter(x => x.kind === 'pieceSum'), left = all.filter(x => !open.includes(x)).reduce((a, x) => a + (x.n || 1), 0);
    return { total: own.length, list, left, piece: { rows: new Set(own.map(x => x.where.line)).size, n: own.length, words: sums.length, rest: sums.reduce((a, x) => a + x.n, 0) } };
  }
  /** Girdide maskelemeden önce duran köşesiz etiket benzeri metin (sütun adı AD_1, {AD_1}, <TEL_1>): yeni etiket bu adı almaz, geri açma buna dokunmaz. */
  const BARE_TOKEN = /(?<![\p{L}\p{N}_[])([A-Z][A-Z0-9_]*_\d+(?:_(?:ILK|SON|FIRST|LAST)(?:_\d+)?)?)(?![\p{L}\p{N}_])/gu;
  const reserve = (set, v) => { v = String(v); if (v.indexOf('[') >= 0) for (const m of v.matchAll(TOKEN_IN_TEXT)) set.add(m[1]); if (/_\d/.test(v)) for (const m of v.matchAll(BARE_TOKEN)) set.add(m[1]); return set; };
  const TOKEN_IN_TEXT = /\[\s*([A-Z][A-Z0-9_]*_\d+(?:_(?:ILK|SON|FIRST|LAST)(?:_\d+)?)?)\s*\]/g;

  /** Bu hesaplama için defter: mevcut anahtarı okur, yenileri `fresh`e yazar. */
  /** İngilizce sayfada kendiliğinden bulunan türlerin etiketi de İngilizcedir: [NAME_1], [EMAIL_1]. Tür kodu (cat) değişmez. */
  const EN_TOKEN = { AD: 'NAME', EPOSTA: 'EMAIL', KART: 'CARD', TEL: 'PHONE', ADRES: 'ADDRESS', FIRMA: 'COMPANY', PLAKA: 'PLATE', TARIH: 'DATE', TUTAR: 'AMOUNT', TCKN: 'TURKISH_ID', VKN: 'TAX_NO', OZEL: 'CUSTOM', KAYIT_NO: 'RECORD_NO' };
  const tokenType = token => token.replace(/_\d+(?:_(?:ILK|SON|FIRST|LAST)(?:_\d+)?)?$/, '');
  /** İki yazılış yalnız Türkçe harfte ayrılıyor ve biri bütünüyle düz harfle yazılmış mı: "Aydin" ile "Aydın". */
  const ayniHarfsiz = (a, b) => (/^[\x20-\x7e]+$/.test(a) || /^[\x20-\x7e]+$/.test(b)) && foldText(a) === foldText(b);
  function makeLedger(key, reservedTokens, lang) {
    const base = key.entries, fresh = {}, counts = {}, tokens = new Map(), partTokens = new Map(); // tokens: yalnız bu hesapta üretilenler
    const top = {};
    for (const e of Object.values(base)) if (!e.part) { const p = e.token.slice(0, -String(e.num).length - 1); top[p] = Math.max(top[p] || 0, e.num); }
    const held = new Set([...(reservedTokens || [])].map(t => t.replace(/(_\d+)_(?:ILK|SON|FIRST|LAST)(?:_\d+)?$/, '$1'))); // metinde "[AD_1_SON]" duruyorsa AD_1 numarası da verilmez
    const alloc = cat => { let n = top[cat] || 0; do n++; while ((reservedTokens && reservedTokens.has(cat + '_' + n)) || held.has(cat + '_' + n)); top[cat] = n; return n; };
    // "BRIDGE" ile "Bridge" Türkçe küçültmede ayrı düşer (brıdge/bridge); harf harf aynıysa aynı girdidir.
    let byFold = null;
    const index = e => { const f = foldText(e.value); if (!byFold.has(f)) byFold.set(f, []); byFold.get(f).push(e); };
    const find = k => base[k] || fresh[k];
    const twin = (k, value) => {
      if (!k.startsWith('V|')) return null;
      if (!byFold) { byFold = new Map(); for (const e of Object.values(base)) if (e.key.startsWith('V|')) index(e); }
      return (byFold.get(foldText(normValue(value))) || []).find(e => sameWriting(e.value, value)) || null;
    };
    /** Kendiliğinden bulunan ad soyadın Türkçe harfsiz yazılışı ("Gamze Aydin" ile "Gamze Aydın") aynı kişidir; kullanıcının ayrı ayrı verdiği iki ad (Ali Kıl, Ali Kil) V| anahtarıyla durur, birleşmez. */
    let adlar = null;
    const harfsiz = (k, value) => {
      if (!k.startsWith('AD|') || !/^AD\|[^\u0001\u0002#]+ [^\u0001\u0002#]+$/.test(k)) return null;
      if (!adlar) { adlar = new Map(); for (const e of Object.values(base)) if (e.key.startsWith('AD|') && !e.part && !adlar.has(foldText(e.value))) adlar.set(foldText(e.value), e); }
      const v = normValue(value), e = adlar.get(foldText(v)); return e && find(e.key) === e && ayniHarfsiz(e.value, v) ? e : null;
    };
    const count = k => { counts[k] = (counts[k] || 0) + 1; };
    function get(cat, value, k, extra) {
      let e = find(k) || harfsiz(k, value) || (k.includes('\u0001') ? null : twin(k, value));
      if (!e) { const name = lang === 'en' && !/^[VSP]\|/.test(k) && EN_TOKEN[cat] || cat, num = alloc(name); e = Object.assign({ key: k, cat, value: normValue(value), num, token: name + '_' + num }, extra || {}); fresh[k] = e; tokens.set(e.token, e); if (k.startsWith('V|')) index(e); else if (adlar && k.startsWith('AD|') && !adlar.has(foldText(e.value))) adlar.set(foldText(e.value), e); }
      count(e.key); return e;
    }
    function part(parentKey, parentValue, partName, value) {
      const parent = get('AD', parentValue, parentKey); counts[parentKey]--;
      const k = parentKey + '#' + partName;
      let e = find(k);
      if (!e) { e = { key: k, cat: 'AD', value: normValue(value), num: parent.num, part: partName, parent: parentKey, token: parent.token + '_' + (lang === 'en' ? { ILK: 'FIRST', SON: 'LAST' }[partName] : partName) }; fresh[k] = e; partTokens.set(e.token, e); }
      count(k); return e;
    }
    /**
     * Adın virgülle ya da satır sonuyla ayrılmış bir parçası ("Koç, Elif Su" → "Koç" ve "Elif Su"): [AD_1_SON], [AD_1_ILK].
     * DEĞİŞMEZ KURAL: her parça kişinin kendi numarasını taşır. Yazılışı addakinden farklıysa ("KOÇ") sona yazılış eki gelir ([AD_1_SON_2]): kişi bağı
     * kopmaz, yazılış aynen döner. canon: ek kısaltılırsa ([AD_1_SON]) açılacak asıl yazılış.
     * Anahtarı P| ile başlar: parça tek başına aranan bir değer olmaz, başka kişinin "Koç" soyadını gizletmez.
     */
    const pieces = new Map();
    function piece(e, text, first) {
      const id = e.key + '\u0001' + text + (first ? '\u0001' : ''), old = pieces.get(id); if (old && find(old.key) === old) { count(old.key); return old; }
      const x = pieceNew(e, text, first); pieces.set(id, x); return x;
    }
    function pieceNew(e, text, first) {
      const auto = !/^[VSP]\|/.test(e.key), w = e.value.split(' '), F = evenApos(foldText(text)), V = evenApos(foldText(e.value)), head = V.startsWith(F + ' '), tail = V.endsWith(' ' + F);
      const side = head ? 'ILK' : tail || first ? 'SON' : 'ILK', canon = auto ? (side === 'ILK' ? w[0] : w[w.length - 1]) : head ? e.value.slice(0, text.length) : tail ? e.value.slice(-text.length) : null;
      const token = e.token + '_' + (lang === 'en' ? { ILK: 'FIRST', SON: 'LAST' }[side] : side), taken = reservedTokens && reservedTokens.has(token), id = (auto ? '' : 'P|') + e.key + '#' + side;
      const put = (key, tok, extra) => { const x = fresh[key] = Object.assign({ key, cat: e.cat, value: text, num: e.num, part: side, parent: e.key, token: tok }, extra); partTokens.set(tok, x); count(key); return x; };
      if (canon === text) { const old = byToken(token); if (old && old.key === id && old.value === text) { count(id); return old; } if (!old && !taken) return put(id, token); }
      const k = 'P|' + e.key + '#' + side + '=' + text, old = find(k); if (old) { count(k); return old; }
      let n = 2; while (byToken(token + '_' + n) || (reservedTokens && reservedTokens.has(token + '_' + n))) n++;
      return put(k, token + '_' + n, canon && !taken ? { canon } : {});
    }
    /** Metinden kalkan etiketin sayımını geri alır; hiç kullanılmayan yeni ad parçasını siler (etiketi doğru parçaya kalır). */
    function drop(token) {
      const e = byToken(token); if (!e) return; counts[e.key] = (counts[e.key] || 0) - 1;
      if (counts[e.key] < 1 && fresh[e.key] === e && e.parent) { delete fresh[e.key]; tokens.delete(token); partTokens.delete(token); }
    }
    let baseTokens = null; const byToken = t => tokens.get(t) || partTokens.get(t) || (baseTokens || (baseTokens = new Map(Object.values(base).map(e => [e.token, e])))).get(t);
    return { get, part, piece, drop, find, fresh, counts, tokens, byToken, tabanAd: new Set() }; // tabanAd: taban kuralının bulduğu ad soyadlar; öteki paragraf ve hücrelerde parçaları aranır
  }
  /** Hesaplamada üretilen yeni girdileri anahtara işler. Kopyalama ve indirmede çağrılır. */
  function commit(key, result) {
    Object.assign(key.entries, result.added || {});
    const u = result.keyUpdates || {}; if (u.rec) mergeRec(key, u.rec);
    for (const h of u.scaled || []) if (!key.scaled.headers.includes(h)) key.scaled.headers.push(h);
    for (const h of u.dated || []) if (!key.dated.headers.includes(h)) key.dated.headers.push(h);
    Object.assign(key.sheetNames, u.sheetNames || {});
    return key;
  }
  /** Anahtarın kendisine dokunmadan, hesaplamanın sonucu işlenmiş kopyası: ekrandaki geri açma bununla çalışır. */
  /** Kullanıcı hiç ad vermedi mi (elle eklenen söz, seçilen sütun, eski dosyadan gelen değer yok)? Öyleyse yalnız otomatik bulunanlar gizlidir, ekran "temiz" demez. */
  const onlyAuto = (key, manual) => !(manual || []).some(m => String(m.term).trim()) && !Object.values(key.entries).some(e => /^[VS]\|/.test(e.key));
  function keyWith(key, result) {
    const k = { ...key, entries: { ...key.entries }, scaled: { headers: key.scaled.headers.slice() }, dated: { headers: key.dated.headers.slice() }, sheetNames: { ...key.sheetNames } };
    if (key.rec) { k.rec = { ...key.rec }; for (const m of REC_MAPS) k.rec[m] = { ...key.rec[m] }; }
    return commit(k, result || {});
  }
  function allEntries(key, extra) { return Object.values(Object.assign({}, key.entries, extra || {})); }

  /* ---------------- Metin maskeleme ---------------- */
  /** Beklenmedik hatada güvenli yön: incelenemeyen parça (satır, paragraf, hücre, alan) açık kalmaz, bütünüyle gizlenir; belgenin geri kalanı maskelenir. */
  function gizliParca(led, str, lang) {
    str = String(str); const v = str.trim(); if (!v) return [str]; const a = str.indexOf(v), e = led.get(lang === 'en' ? EN_TOKEN.OZEL : 'OZEL', v, 'P|!' + v, { value: v });
    return [str.slice(0, a), { t: e.token, v }, str.slice(a + v.length)].filter(p => p !== '');
  }
  /**
   * opts: { auto, cats:[], manual:[{term,label}] }
   * Dönüş: { parts:[string|{t,v}], masked, added, counts, suggestions }
   */
  function maskText(text, key, opts = {}) {
    const reserved = reserve(new Set(), text);
    let led = makeLedger(key, reserved, opts.lang), res;
    try { res = analyzeString(text, key, led, opts, true); } catch { led = makeLedger(key, reserved, opts.lang); res = satirSatir(text, key, led, opts); }
    const log = recorder(led); log.parts(res.parts); log.end();
    return { ...res, masked: partsToText(res.parts), added: led.fresh, counts: led.counts, keyUpdates: { rec: log.rec } };
  }
  /** Metnin bütünü incelenemediyse satır satır: hata veren satır bütünüyle gizlenir. */
  function satirSatir(text, key, led, opts) {
    const out = { parts: [], near: [], maybe: [], suggestions: [] }; let ctx = null, at = 0;
    try { ctx = textCtx(key, led, opts); if (ctx.auto) { ctx.own = ownParts(ctx.finder.items); ctx.allText = text; } ctx.tekil = led.tekil = birKez(() => tekilAdlar(text.split('\n'), ctx.finder.items.map(x => x.v))); } catch { ctx = null; }
    text.split('\n').forEach((l, i) => {
      if (i) out.parts.push('\n');
      let r = null; if (ctx) try { r = analyzeString(l, key, led, opts, true, ctx); } catch { r = null; }
      if (r) { const kay = x => ({ ...x, index: x.index + at }); out.parts.push(...r.parts); out.near.push(...r.near.map(kay)); out.maybe.push(...r.maybe.map(kay)); out.suggestions.push(...r.suggestions.filter(x => !out.suggestions.some(y => y.value === x.value))); }
      else out.parts.push(...gizliParca(led, l, opts.lang));
      at += l.length + 1;
    });
    out.suggestions = out.suggestions.slice(0, 8); return out;
  }
  /** Anahtardaki seçilmiş değerler (V|…), kullanıcının açtıkları hariç. */
  const numReadings0 = v => /^[-−]?\d+(?:\.\d+)?$/.test(v);
  const knownItems = (entries, excluded) => { const typed = entries.filter(e => e.key.startsWith('S|')), vs = new Set(typed.length ? entries.map(e => e.key) : []); return entries.filter(e => (e.key.startsWith('V|') || (e.key.startsWith('S|') && !vs.has('V|' + e.key.slice(2)))) && !excluded.has(e.key)).map(e => ({ v: e.value, label: e.cat, key: e.key, raw: rawOf(e), known: true })); };
  const manualItems = (manual, excluded, lang) => (manual || []).filter(m => String(m.term).trim() && !excluded.has('V|' + clean(m.term))).map(m => ({ v: normValue(m.term), label: (lang === 'en' && EN_TOKEN[m.label || 'OZEL']) || m.label || 'OZEL', force: true }));
  /** Girdinin Excel'deki ham karşılığı: sayı (n) ya da tarih (d). Geri açarken hücre yine sayı ya da tarih olur. */
  const rawOf = e => (e.n != null ? e.n : e.b != null ? e.b : e.d ? new Date(e.d[0], e.d[1], e.d[2], e.d[3], e.d[4], e.d[5]) : undefined);
  const rawProps = raw => (typeof raw === 'number' ? { n: raw } : typeof raw === 'boolean' ? { b: raw } : isDate(raw) ? { d: [raw.getFullYear(), raw.getMonth(), raw.getDate(), raw.getHours(), raw.getMinutes(), raw.getSeconds()] } : null);
  const HAS_CUR = new RegExp(`(?:${CUR})(?!\\p{L})`, 'iu');
  /** Bulunan parçanın etiketi: aynı yazılış anahtarda varsa o, yoksa ait olduğu değerin etiketi. */
  function entryFor(led, m) {
    const k0 = 'V|' + clean(m.text), own0 = led.find(k0), twinRaw = typeof m.raw === 'number' && own0 && own0.n != null && own0.n !== m.raw ? k0 + '\u0001' + m.raw : null;
    if (twinRaw) return led.get(own0.cat, m.text, twinRaw, rawProps(m.raw)); // ekranda aynı görünen başka sayı: kendi etiketi
    const own = own0;
    if (own) return led.get(own.cat, own.value, own.key);
    if (m.own) return led.get(m.item.label, m.text, 'V|' + clean(m.text), rawProps(m.raw)); // bağlantı, e-posta ve 20260302 geri açınca bozulmasın: yazılış kendi etiketini alır
    // "12.500 TL" gizlendi, metinde yalnız "12.500" var: aynı etiket kullanılırsa geri açınca "12.500 TL TL" olur; yazılışı kendi etiketini alır.
    if (m.kind === 'number' && HAS_CUR.test(m.text) !== HAS_CUR.test(m.item.v)) return led.get(m.item.label, m.text, 'V|' + clean(m.text), rawProps(m.raw));
    return led.get(m.item.label, m.item.v, m.item.key || 'V|' + clean(m.item.v), rawProps(m.item.raw));
  }
  /**
   * Bulunan parçanın etiketleri. Gizlenen adın içinde addakinden fazla virgül, sekme ya da tablo satırı sonu varsa ("Koç,Elif Su") o ayraç yerinde kalır:
   * yapıştırılmış tabloda sütun kaymaz, geri açılan metin girdinin yazılışına döner. Dönüş: parçalar ya da null (kullanıcı açık bıraktı).
   */
  const BREAKS = /([ \u00a0]*[,\t\r\n][\s,]*)/;
  /** Eşleşmenin içindeki ayraç korunacak mı: virgül her zaman; sekme satırda başka sekme varsa, satır sonu iki satır da tablo satırı gibiyse (düz yazıda sekmeyle ya da alt satıra bölünen ad tek etikettir). */
  const keepsBreak = (m, str) => {
    if (m.text.includes(',')) return true; if (!/[\t\r\n]/.test(m.text)) return false;
    const pre = str.slice(0, m.index).split('\n').pop(), post = str.slice(endOf(m)).split('\n')[0];
    if (!/[\r\n]/.test(m.text)) return /\t/.test(pre + post);
    const inner = m.text.split(/\r?\n/); return /[,;\t|]/.test(pre + inner[0]) && /[,;\t|]/.test(inner[inner.length - 1] + post);
  };
/**
   * Eşleşmenin iki yarısı ayrı kişilerin olabilir mi: satır sonunu aşan ters yazılış, arkasında "Bey/Hanım" ("Sayın Onat, Elif Hanım"), hemen önünde başka
   * bir ad ("LORİN GÖKALP,Ayşe Selin") ya da hücreyi aşan düz yazılış ("Diğer Elif⇥Uslu, Can"). Harfler yine gizlenir, ama her yarı kendi numarasını alır.
   */
  const apart = (m, str) => {
    if (!/[,\t\n]/.test(m.text) || !m.kind || m.kind === 'date' || m.kind === 'number' || !/\p{L}/u.test(m.text)) return false; const ters = m.turned || m.strict, pre = str.slice(Math.max(0, m.index - 40), m.index), post = str.slice(endOf(m), endOf(m) + 8);
    if (/\n/.test(m.text)) return !!m.turned || /^ ?,/.test(post) || /\n[ \t]*[^\s\p{L}]/u.test(m.text) || HITAP_PRE.test(pre) || /(?:Diğer|Öbür|Öteki|Other)[ ]+$/u.test(pre); if (!ters && !/\t/.test(m.text)) return false;
    const once = pre.match(/(\p{Lu}[\p{L}'’-]*)[ \u00a0]+$/u); const sonra = str.slice(endOf(m), endOf(m) + 40).match(/^[ \u00a0]+(\p{Lu}[\p{L}'’-]*)/u); return HITAP_POST.test(post) || (ters && !!sonra && !isPlain(sonra[1])) || (!!once && (!isPlain(once[1]) || (/\t/.test(m.text) && HITAP_PRE.test(pre)))) || (!ters && /^ ?,/.test(post));
  };
  function tagsFor(led, m, excluded, str) {
    // Yalnız ı/i farkı olan iki kişiden hangisi olduğu anlaşılamıyor ("ALI KIL"): birinin numarası verilmez, kendi numarasını alır.
    const name = m.vague ? normValue(m.text.split(BREAKS).filter((b, i) => !(i % 2)).reverse().join(' ')) : '', e = m.vague ? led.get(m.item.label, name, 'P|?=' + clean(name)) : entryFor(led, m);
    if (excluded.has(e.key) || (e.parent && excluded.has(e.parent))) return null;
    // "Hasan Burak Berkmen" içindeki "Burak Berkmen": bitişikte bilinen bir ad daha var, başka biri olabilir. Gizli kalır, kişinin numarasını almaz.
    if (!m.own && !e.part && m.text === str.slice(m.index, endOf(m)) && /^\p{L}+(?:[ \u00a0-]\p{L}+)+$/u.test(m.text) && !m.vague) { const o2 = str.slice(Math.max(0, m.index - 60), m.index).match(/(?:(\p{Lu}[\p{L}'’-]*)[ \u00a0])?(?<![\p{L}'’-])(\p{Lu}\p{L}+)[ \u00a0]$/u), once = o2 && !(o2[1] && !isPlain(o2[1])) ? [o2[2] + ' ', o2[2]] : null, sonra = str.slice(endOf(m), endOf(m) + 30).match(/^[ \u00a0](\p{Lu}\p{L}+)(?![\p{L}'’])/u), ad = q => q && nameish(q[1]) && !isPlain(q[1]);
      // İLKE (tekilAdlar): öndeki söz de adsa ayrı kişi olabilir; değilse ad soyad kişinindir, konuma bakılmaz.
      const adOnce = once && !m.caps && !isPlain(once[1]) && adSozu(once[1]), yalniz = led.tekil && led.tekil().has(foldText(normValue(m.text)));
      if (once && !adOnce && !m.caps && yalniz && !siradanSoz(once[1])) m.bag = true;
      if (adOnce || (ad(sonra) && !wordSet(e.value).has(foldText(sonra[1])))) { m.belki = !!adOnce && !!yalniz; led.counts[e.key]--; return [{ t: led.get(e.cat, m.text, 'AD|' + clean(m.text) + '\u0002').token, v: m.text }]; } }
    if (m.caps && !m.own && !e.part) { led.counts[e.key]--; const soy = m.text.slice(0, m.caps), ad = m.text.slice(m.caps + 1); return [[soy, true], [ad, false]].flatMap(([v, ilk], i) => { const p = led.piece(e, v, ilk), q = excluded.has(p.key) ? v : { t: p.token, v }; return i ? [m.text[m.caps], q] : [q]; }); } // "ER Seda" → [AD_1_SON_2] [AD_1_ILK]: yazılış aynen döner
    if (m.own || e.part || /\d/.test(m.text) || !(m.bol || keepsBreak(m, str) || apart(m, str)) || BREAKS.test(e.value)) return [{ t: e.token, v: m.text }];
    // Satır sonunu aşan ters eşleşme ("Sayın Onat⏎- Boysan Hanım") iki ayrı satırdır: harfler gizli kalır, her satır kendi numarasını alır.
    if (apart(m, str)) { led.counts[e.key]--; return m.text.split(/([^\p{L}\p{N}'’-]*[\n\t,][^\p{L}\p{N}]*)/u).map((b, i) => (i % 2 ? b : { t: led.get(e.cat, b, 'AD|' + clean(b)).token, v: b })); }
    const bits = m.text.split(BREAKS); if (!bits.every((b, i) => i % 2 || /\p{L}/u.test(b))) return [{ t: e.token, v: m.text }];
    led.counts[e.key]--;
    return bits.map((b, i) => { if (i % 2) return b; const p = led.piece(e, b, !i); return excluded.has(p.key) ? b : { t: p.token, v: b }; });
  }
  /** Parçalara bölünmüş metinde verilen aralıkların açık kalan harflerini kapatır; her parça kendi numarasını alır. Dönüş: yeni parçalar ya da null. */
  function tabanKapat(parts, aralik, led, excluded, koru) {
    const tum = parts.map(p => (typeof p === 'string' ? p : String(p.v))).join('');
    let at = 0, oldu = false; const o = [];
    for (const p of parts) {
      if (typeof p !== 'string') { o.push(p); at += String(p.v).length; continue; }
      const dolu = new Uint8Array(p.length); for (const m of aralik) for (let i = Math.max(0, m.index - at), e = Math.min(p.length, endOf(m) - at); i < e; i++) dolu[i] = 1;
      let son = 0; for (let i = 0; i < p.length; i++) if (dolu[i]) {
        let j = i; while (j < p.length && dolu[j]) j++;
        for (const m of p.slice(i, j).matchAll(TABAN_PARCA)) { const e = led.get('AD', m[0], keyOf('AD', m[0])), a = i + m.index; if (excluded.has(e.key) || acilir(tum, at + a, at + a + m[0].length, koru, null, led.tekil && led.tekil())) { led.counts[e.key]--; continue; } if (a > son) o.push(p.slice(son, a)); o.push({ t: e.token, v: m[0] }); son = a + m[0].length; oldu = true; }
        i = j;
      }
      if (son < p.length) o.push(p.slice(son)); at += p.length;
    }
    return oldu ? o : null;
  }
  /** i konumunu içeren sözcüğün bütünü bilinen bir ad mı: "Dilek Ay" gizliyken "Ayşe"nin "şe"si ek değildir. */
  function tabanAdi(text, i) { let a = i, b = i; while (a && HARF.test(text[a - 1])) a--; while (b < text.length && HARF.test(text[b])) b++; const w = tl(text.slice(a, b)); return TABAN_NAMES.has(w) || TABAN_AMBIG.has(w); }
  /*
   * Taban kuralının TEK istisnası (kullanıcı kararı, 27 Aralık 2026): bu 13 iş sözcüğü tek başına kişi sanıldığında açılır. KAPALI LİSTE; büyütmek ürün kararıdır.
   * Bedeli: soyadı bu sözcüklerden biri olan, belgede adıyla yan yana hiç yazılmamış ve listeye konmamış kişinin tek başına anılan soyadı açık kalır ("Müşteri: Rampa").
   */
  const ACIK_SOZ = new Set('nakliye ofis depo aş raf sevkiyat kat kalite rampa paket öğle belediye hasarlı'.split(' ')), ACIK_EK = /^(?:l[ae]r[iu]?|(?:l[ae]r)?(?:[iu]n?)?[dt][ae](?:n|ki)?)$/;
  /** "Depo", "DEPO", "Depoda", "Raflar" */
  const acikSoz = w => { const t = tl(w); if (ACIK_SOZ.has(t)) return true; const f = foldText(w); for (const x of ACIK_SOZ) { const k = foldText(x); if (k.length > 2 && f.length > k.length && f.startsWith(k) && ACIK_EK.test(f.slice(k.length))) return true; } return false; };
  // İlk ad da olabilen sık soyadları: "Ali Yılmaz⇥Depo"da soyadı yazılmıştır.
  const SIK_SOYAD = new Set('yılmaz kaya demir şahin çelik yıldız yıldırım öztürk aydın özdemir arslan aslan doğan kılıç çetin kara koç kurt özkan şimşek polat korkmaz güneş yavuz erdoğan aksoy turan acar bulut toprak ateş bozkurt karaca yaman yalçın güler tekin taş keskin'.split(' '));
  const ACIK_ARA = new RegExp(`(?<!\\p{L})(?=[nodarskpöbhNODARSKPÖBH])(?:${[...ACIK_SOZ].map(w => [...w].map(c => `[${c}${c.toLocaleUpperCase('tr')}${c.toUpperCase()}]`).join('')).join('|')})\\p{L}*`, 'gu');
  const AD_ONCE = /(?<![\p{L}\p{M}'’-])(\p{L}[\p{L}\p{M}'’-]*)(?:[^\S\t\r\n]|[\u00ad\u200b-\u200d\u2060])+$/u, AD_SONRA = new RegExp(`^(?:[ \\u00a0]{1,3}|,[ \\u00a0]?)(${NW}(?:[ \\u00a0]+${NW})*)`, 'u');
  /**
   * text[a..b] bir kişi adının parçası mı: arada noktalama olmadan hemen önünde ad var ("Hakan Paket", "Ayşe Nur Depo", "Ali Yılmaz Depo'da", "Ayşe⇥Paket"; tanınmayan büyük harfli sözcük de ad sayılır),
   * ardında yalnız ad var ("Kat Demir", "Paket, Ali", "Paket, Ayşe Nur"), kısaltılmış adı ("M. Paket") ya da unvanı var ("Paket Hanım", "Sayın Depo").
   */
  function adParcasi(text, a, b) {
    let on = text.slice(Math.max(0, a - 80), a); const ard = text.slice(b, b + 60);
    if (TITLE_POST.test(ard) || TITLE_PRE.test(on) || /(?<!\p{L})\p{Lu}\.\s*$/u.test(on)) return true;
    for (let m; (m = on.match(AD_ONCE)); on = on.slice(0, m.index)) if (!acikSoz(m[1])) { if (adSozu(m[1]) || (/^\p{Lu}/u.test(m[1]) && !isPlain(m[1]))) return true; break; }
    // Sekme hücre ayırır: önceki hücrede yalnız ilk ad yazılıysa ("Ayşe⇥Paket", "Ayşe Nur⇥Paket") bu hücre soyadı olabilir; ad soyad yazılıysa bölümdür.
    const h = /\t[ ]*$/.test(text.slice(Math.max(0, a - 80), a)) && text.slice(Math.max(0, a - 80), a).match(/(?:^|[\t\n\r;|,])[ ]*(\p{L}[^\t\n\r;|,]*?)[ ]*\t[ ]*$/u), hw = h && h[1].split(/[ \u00a0]+/);
    if (hw && (hw.length === 1 ? adSozu(hw[0]) || (/^\p{Lu}/u.test(hw[0]) && !isPlain(hw[0]) && !acikSoz(hw[0])) : hw.every(nameish) && !SIK_SOYAD.has(tl(hw[hw.length - 1])))) return true;
    const s = ard.match(AD_SONRA); if (!s) return /^,[ \u00a0]?\p{Lu}\.(?!\p{L})/u.test(ard);
    const v = s[1].split(/[ \u00a0]+/); while (v.length > 1 && (isPlain(v[v.length - 1]) || acikSoz(v[v.length - 1]))) v.pop(); // "Paket, Ayşe Nur": yalnız ilk adlar; "Depo, Ali Yılmaz" ayrı kişidir
    const virgul = ard[0] === ',', ad = x => !isPlain(x) && !acikSoz(x) && !CITY_ONE.test(x) && (adSozu(x) || (virgul && v.length === 1));
    return v.every(ad) && (v.length === 1 || (virgul && !SIK_SOYAD.has(tl(v[v.length - 1]))));
  }
  /** Belgenin herhangi bir yerinde ad parçası olarak geçen iş sözcükleri; öteki geçişleri de açılmaz. */
  function adOlanSozler(texts) {
    const o = new Set();
    for (const t of texts) if (typeof t === 'string') for (const m of t.matchAll(ACIK_ARA)) { const f = foldText(m[0]); if (o.has(f) || !acikSoz(m[0]) || !adParcasi(t, m.index, m.index + m[0].length)) continue; for (const x of ACIK_SOZ) { const k = foldText(x); if (f === k || (k.length > 2 && f.startsWith(k))) o.add(k); } }
    return o;
  }
  /**
   * text[a..b] yalnız bu sözcüklerden oluşuyor ve TEK BAŞINA duruyorsa true. Gizli kalır: ad parçasıysa (adParcasi), aynı sözcük belgenin başka yerinde ad parçasıysa,
   * kullanıcının verdiği ya da belgede bulunan bir adda geçiyorsa (koru), ad ya da soyadı sütunundaysa.
   */
  function acilir(text, a, b, koru, soyadHucre, tekil) {
    const w = text.slice(a, b).split(/[ \u00a0]+/); if (!w.length || !w.every(acikSoz)) return false;
    const gecer = x => { const f = foldText(x); for (const l of tekil ? [koru, tekil.acik()] : [koru]) for (const k of l) if (f === k || (f.startsWith(k) && ACIK_EK.test(f.slice(k.length)))) return true; return false; };
    return !(soyadHucre && soyadHucre.has(a)) && !w.some(gecer) && !adParcasi(text, a, b);
  }
  const GORUNMEZ = /[\u00ad\u200b-\u200d\u2060\ufeff]/;
  const TABAN_PARCA = /[\p{L}\p{N}](?:[^\t\r\n,;|]*[\p{L}\p{N}\p{M}])?/gu;
  const birKez = f => { let v; return () => v || (v = f()); };
  function textCtx(key, led, opts) {
    const excluded = new Set(key.excluded), entries = allEntries(key, led.fresh);
    return {
      excluded, auto: !!opts.auto, cats: new Set(opts.cats || DEFAULT_CATS),
      finder: makeFinder(opts.noKnown ? [] : manualItems(opts.manual, excluded, opts.lang).concat(knownItems(entries, excluded)), opts.lang),
      tabanAd: [...led.tabanAd], fullNames: entries.filter(e => e.cat === 'AD' && !e.part && e.value.includes(' ') && e.key.startsWith('AD|')).map(e => e.value)
    };
  }
  /**
   * Gizli kişilerin tek başına yazılan parçası kimin: "bahar nur" (ilk adları) ya da "hacıoğlu" (soyadı) → { item, side }; iki kişide de varsa null.
   * Kendiliğinden bulunan "Bahar Nur Bey" böylece "Bahar Nur Hacıoğlu" ile aynı numarayı taşır, ikinci bir kişi gibi görünmez.
   */
  function ownParts(items) {
    const o = new Map(), put = (k, item, side) => { const h = o.get(k); if (h === undefined) o.set(k, { item, side }); else if (h && dotKey(h.item.v) !== dotKey(item.v)) o.set(k, null); };
    for (const it of items) { const v = normValue(it.v), w = v.split(' '); if (w.length < 2 || w.length > 4 || !w.every(x => /^\p{L}{2,}(?:-\p{L}{2,})*$/u.test(x) && !LEGAL.has(foldText(x)))) continue; for (let n = 1; n < w.length; n++) put(foldText(w.slice(0, n).join(' ')), it, 'ILK'); put(foldText(w[w.length - 1]), it, 'SON'); }
    for (const k of o.keys()) if (k.includes(' ')) (o.pairs = o.pairs || []).push(k); return o;
  }
  /** Tablo ve JSON hücresinde yalnız "Sezgin Bey", "Arslan Bey" bağı için: seçilen sütunlardaki kişiler. */
  const hitapSahibi = items => { const o = ownParts(items); delete o.pairs; return o; };
  /** Adın önünde duran, büyük harfle de yazılan ama kişi adı olmayan sözler: rol, bölüm, eşya, gün. Yalnız "öndeki sözcük başka birinin adı olabilir" bildirimini azaltır. */
  const ROL = new Set(`hasta doktor hemşire öğretmen öğrenci usta stajyer çırak forkliftçi güvenlik temizlik paketleme kabul mutfak resepsiyon vezne danışma nöbetçi yedek kilit anahtar terazi kumanda telsiz bakım nöbet cuma perşembe ekim kasım ocak
    sürücü şoför kurye operatör teknisyen amir şef ekip avukat hâkim savcı eczacı aşçı garson komi şantiye formen ustabaşı postabaşı tesisatçı elektrikçi kaynakçı marangoz boyacı kaptan pilot hostes berber kuaför terzi kasiyer veznedar bekçi kapıcı çaycı şikâyetçi davacı davalı sanık mağdur vasi refakatçi ziyaretçi misafir konuk üye aday kiracı ev sahibi komşu ortak patron işveren işçi memur asker polis zabıta itfaiyeci sekreter muhasebeci satıcı alıcı bayi tedarikçi üretici çiftçi toplayıcı sayımcı etiketçi yükleyici istifçi rampacı
    forklift transpalet reach streç vinç konveyör kamera alarm numune tartı kantar paspas bidon tank jeneratör sigorta lamba pil kablo zarf mühür kaşe zimmet masa sandalye bilgisayar tablet yazıcı barkod etiket eldiven baret yelek çanta kart kimlik ekipman eğitim servis yemek yangın kapı kasa para evrak dosya dolap malzeme plaka kargo çay kahve ilaç reçete tahlil randevu muayene ameliyat laboratuvar röntgen acil poliklinik eczane arşiv kütüphane sınıf şantiye atölye garaj otopark bahçe bina blok kat daire oda salon
    ambar hangar silo kiler büro santral gişe banko kafeterya kantin revir nizamiye asansör merdiven tuvalet soyunma anons rehber hizmetli hamal kâtip noter borçlu alacaklı kefil sigortalı emekli gönüllü antrenör oyuncu hakem müteahhit tekniker laborant hastabakıcı ebe diyetisyen psikolog fizyoterapist radyolog anestezi başhekim profesör rektör dekan müfettiş denetçi kontrolör dispeçer planlamacı satınalmacı depocu sevkiyatçı paketçi ütücü kalıpçı tornacı montajcı bakımcı temizlikçi güvenlikçi vardiyacı gececi gündüzcü arıza zimmetli emanet pano duyuru konuk
    su
    patient doctor nurse teacher student guard cleaner cashier reception driver courier keys key scanner forklift badge radio backup spare intern foreman lawyer tenant visitor guest member`.split(/\s+/));
  /**
   * Yalnız "adın önündeki söz de bir ad mı" kararı için ek ad ve soyadları. Burada bulunması sözcüğün tek başına gizlenmesine yol açmaz; günlük sözcük olanlar yazılmaz.
   */
  const AD_EK = new Set(`engin erdem galip muzaffer abdulhamit abdulvahap abuzer acar adile affan agah aha ahmed akgül akhan akif alaaddin alperen alphan alpar altuğ anıl arıkan armağan arman aslınur aşkın atahan
    atacan ataman avşar aydoğan aygen aykız ayla aylin aynıl ayperi aysima aysuda ayşin aytül azmi baha bahşi balım baran başak batu bayezid bedirhan behram behzat belgi
    belis benan bengi bengül berat berken berkhan berna berşan beytullah bihter bilgehan birant birgen birhan boran boysan bozkurt burcak burçe büke caner cankut canözü
    candaş cavit celaleddin celile cemalettin cemşit cenan cerenay ceydanur cihad civan cumali çağan çağatay çağda çağkan çağrıhan çelebi çınla çolpan dağhan delal
    demirhan denizhan derviş devin devran dicle dilan dilaver dilay dilşad doğacan doğanay doğukan dora durmuş dündar ebubekir ecevit ece edibe edip efser ekrem elanur
    elçin elvan elvin emine emrecan enes erbil ercan ercüment erdal erdinç eren ergin ergün erkan erkin erol ersan ersin ertan ertuğ ertuğrul esin eşref eyüphan eyüp
    ezgin ezel fadime fahri faik faruk fatoş fatmanur fazıl fazilet feraye ferdane ferhan ferhunde ferit ferruh fevzi feyza feyzullah fırat fikri fuat fulya funda furkan
    fügen gaffar gamze gencay giray gonca göktuğ gökay gökçe gökhan gökmen göksu gülay gülbahar gülçin gülden gülenay gülhan gülistan gülizar gülnaz gülnur gülperi gülriz
    gülsüm gülşen gülten günseli gürcan gürhan gürkan gürsel güzide güzin habibe hacer hafize hakan halil haluk hamide hamit hamza handan hande hanife harun hasene hatice
    hayrettin hayriye hayrullah hazal helin heval hilmi hulki hulusi hurşit hümeyra hüsamettin hüseyin hüsnü hüsniye ıtır iclal idil idris ihsan ikbal ilayda ilbey ilhami
    ilhan ilkay ilknur ilyas imren irem irfan isa ishak iskender islam ismet işıl izzet izzettin jale jülide kaan kadriye kayahan kayhan kemalettin kenan kerem keremcan
    kerim kerime kezban kıvanç koray köksal kubilay kudret kutay kutlay künter kürşat lamia latife levent lorin lütfiye mahinur maksut manolya mavisel mazlum mediha
    mehtap melahat melih melike melis melisa meliha meral merih mert merve meryem mesude mevlüt mihri mihrican mina mirza mislina muammer muazzez muharrem muhammet
    muhittin muhlis muhsin mukadder munise murat musa mustafa mübeccel mücahit müge mükremin münevver münir münire mürsel mürşide mürvet müşerref müzeyyen nafiz nagihan
    nalan nasuh nazan nazım nazife nazire nebahat necati necdet necla necmettin necmi nedim nefise neriman nermin nesibe neslihan neslişah nesrin neşet nevin nevzat nihal
    nihan nihat nilay nilgün niyazi nuray nurcan nurcihan nurdan nurettin nurgül nurhan nuri nuriye nursel nurten nusret oğuz oğuzhan okan oktay olca orçun orhan orkun
    osman ozan özay özden özdemir özer özkul özlen özüm pakize payidar perihan perran pervin peyami pınar pırıl piraye rabia rahime rahmi ramazan rana rasim rauf raziye
    rebia recai recep refik remzi remziye resul reyhan rezzan rıdvan ruhi rukiye ruşen rüstem sabahattin sabiha sabri sacide sadettin sadriye safiye sahra saime sakine
    saliha salih samet sami samir sare sarp sebahat seda seher selahattin selami selcen selin selma semih semiha semra sena serdar serdal serenay serhat serkan serpil
    sertap sevda sevgül sevil sevilay sevim sevtap seyfettin seyfullah sezer sibel sidar sinan sinem soner songül suheyla sultan suna suzan süha süleyman sümer süreyya
    şaban şahika şahsuvar şakire şefik şehmus şemsi şenay şencan şendoğan şerafettin şermin şevki şevkiye şeyma şilan şiyar tacettin tahir tahsin talat talha tamer tanju
    taner tansel tarhan tarık tarkan tayfun taylan tekin tekinay tevfik tezcan tibet timur togan tolga tolgahan tuana tuba tufan tuğçe tuğrul tuna tunca turgay turgut
    turhan tülay tülin tümay tümer türkan türkay uğur uğurcan ulviye umay umur ural utku ümit ümran ünsal vecdi vedat veysel vildan vural yadigar yakup yalın yasemin
    yavuz yekta yelda yeliz yeşim yıldıray yiğithan yurdagül yusuf yücel zahit zeliha zerda zerrin zeynel zeynep zihni ziya zuhal zülal zümrüt abacı akbaş akbulut akdağ
    akdemir akdoğan akgün akkaya akkuş akman aksoy aksu akyol akyüz albayrak alkan altıntaş altun altunbaş arslan aydemir aydoğdu ayhan aytaç baltacı balcı başaran
    bayraktar bektaş berker berkmen bilgiç bingöl bozdağ bozdemir can cengiz coşkun çakır çetinkaya çoban çolak demiral demirbaş demirel demirtaş dikmen doğan durmaz
    ekinci eraslan erbaş erçelik erdemir erdoğan ergül eroğlu ertaş ertürk gökalp göksel güler gültekin gündoğdu güngör gürbüz gürsoy inan karaca karadağ karakaya karakoç
    karakuş karataş kavak keleş kılınç kıran kızılkaya korkmaz köse kutlu kutlugün oral orak öz özcan özçelik özkan öztürk polat sarıgül sarıkaya sezgin sönmez şentürk
    tan taşdemir teker topçu tosun tosyalı tunç turan türk türkmen tütüncü uçar ulusoy uslu uyar ünal varol yalçın yaman yiğit yüksel ashton barnes baker bennett brooks
    brown bryant butler campbell carter clark coleman collins cooper davies davis edwards ellis evans fisher foster garcia gibson gonzalez griffin hamilton harris
    harrison hayes henderson hernandez hughes jackson jenkins johnson jones kennedy lopez marshall martinez mcdonald miller mitchell morgan morris murphy murray nelson
    patel perez peterson phillips powell reynolds richardson roberts robinson rodriguez rogers sanchez sanders simmons simpson smith stevens stewart sullivan thompson
    turner walker wallace watson williams wilson wright`.split(/\s+/));
  /** Bu söz bir kişinin adı ya da soyadı olarak biliniyor mu? */
  const adSozu = w => nameish(w) || AD_EK.has(tl(w)) || /^\p{L}{3,}o[gğ]lu$/u.test(tl(w));
  /*
   * İLKE (27 Aralık 2026): ad soyad belgenin herhangi bir yerinde kendi başına kişi olarak geçiyorsa (ya da kullanıcı verdiyse) onunla biten daha uzun yazılış ("Kasap Ayşe Kaya")
   * aynı kişidir ve numarasını alır; söz ne olursa olsun, satırın neresinde olursa olsun. Tek ayrım: öndeki söz de ad ya da soyadıysa ("Fatma Ayşe Kaya", "Boysan Murat Berkmen")
   * başka biri olabilir; bütünü gizlenir, ayrı numara verilir ve bildirilir.
   */
  const AD_DIZISI = new RegExp(`(?<![\\p{L}\\p{N}'’-])${NW}(?:[ \\u00a0]{1,3}${NW}){1,6}`, 'gu'), TERS_AD = new RegExp(`(?<![\\p{L}\\p{N}'’-])(${NW}),[ \\u00a0]?(${NW}(?: ${NW})?)(?![\\p{L}'’-])`, 'gu');
  /** Metinlerde kendi başına duran ad soyad yazılışları (katlanmış): önünde büyük harfli başka söz olmayan ya da iki ayrı sözden sonra gelenler. */
  function tekilAdlar(metinler, verilen) {
    const o = new Set(), once = new Map(); o.acik = birKez(() => adOlanSozler(metinler)); for (const v of verilen || []) if (typeof v === 'string' && v.length < 80 && /\p{L}[ ]\p{L}/u.test(v)) o.add(foldText(normValue(v)));
    for (const t of metinler) try { if (typeof t !== 'string' || !/\p{Lu}/u.test(t)) continue;
      for (const m of t.matchAll(AD_DIZISI)) {
        const w = m[0].split(/[ \u00a0]+/); while (w.length > 1 && isPlain(w[0])) w.shift(); while (w.length > 1 && isPlain(w[w.length - 1])) w.pop();
        if (w.length > 1 && w.length < 5) o.add(foldText(w.join(' ')));
        for (let k = 1; k < w.length - 1; k++) if (nameish(w[k])) { const ek = foldText(w.slice(k).join(' ')), on = foldText(w[k - 1]), q = once.get(ek); if (q === undefined) once.set(ek, on); else if (q !== on) o.add(ek); }
      }
      if (t.includes(',')) for (const m of t.matchAll(TERS_AD)) if (adSozu(m[2].split(' ')[0]) && !isPlain(m[1])) o.add(foldText(m[2] + ' ' + m[1]));
    } catch { /* incelenemeyen metin kendi satırında gizlenir */ }
    return o;
  }
  /** "Kasap Ayşe Kaya" → { a: adın başladığı yer, soz } · { ayri } (öndeki söz de ad) · null (içinde kendi başına geçen bir ad soyad yok) */
  function onSozu(value, tekil) {
    const w = [...value.matchAll(/[^ \t\u00a0]+/g)]; if (w.length < 3 || !tekil.size) return null;
    for (let k = 1; k < w.length - 1; k++) if (tekil.has(foldText(w.slice(k).map(x => x[0]).join(' ')))) { const soz = w.slice(0, k).map(x => x[0]); return soz.some(x => adSozu(x) && !isPlain(x)) ? { ayri: true } : { a: w[k].index, soz }; }
    return null;
  }
  /** Bilinen rol, bölüm ya da eşya sözünden, unvandan ya da ekli sözcükten sonra bildirim gerekmez. */
  const siradanSoz = w => ROL.has(tl(w)) || isPlain(w) || UNVAN_SON.test(tl(w)) || CITY_ONE.test(w) || SENTENCE_WORD.test(w);
  const CITY_ONE = new RegExp(`^(?:${CITY})$`, 'u');
  /**
   * text[a..b] ilk adlarının yan hücresinde ya da virgülün öbür yanında başka bir ad olabilir mi ("Koç,Elif Su,Depo", "Sayın Çelik, Nazlı Su Hanım")?
   * Arkasında Bey/Hanım varsa yalnız önündeki tek sözcük (soyadı) sayılır: "Koray Nur Avcı;İzmir;Koray Nur Hanım aradı" ayrı hücredir.
   */
  function besideName(text, a, b, own) {
    const sol = text.slice(Math.max(0, a - 60), a).match(/([^,;:|\t\n.]+)[,;|\t]["“ ]*$/u), sag = /^["” ]*[,;|\t]["“ ]*\p{L}/u.test(text.slice(b, b + 12)), hitap = TITLE_POST.test(text.slice(b, b + 40)) || TITLE_PRE.test(text.slice(Math.max(0, a - 20), a));
    const w = sol ? sol[1].replace(/["”]/g, '').trim().split(/\s+/).filter(x => /\p{L}/u.test(x) && !isPlain(x)) : [], son = w[w.length - 1];
    if (!hitap) return sag || (!!sol && /\p{L}/u.test(sol[1]));
    return w.length === 1 ? /^\p{Lu}/u.test(son) && !CITY_ONE.test(son) : w.length > 1 && !nameish(w[0]) && (nameish(son) || own.has(foldText(son)));
  }
  // Unvan ve hitap adın parçası değildir: karşılaştırmadan önce ayrılır. Ad + hitap ("Bahar Nur Bey"), en az iki ilk adı taşıyan tek gizli kişinindir (karar, 27 Aralık 2026).
  /**
   * "Hasan Demir Usta", "Ahmet Hoca": son sözcük unvan mı, soyadı mı? Soyadı Usta ya da Hoca olan da var ("Dilek Usta"). Ancak ad metinde onsuz da
   * geçiyorsa unvandır; geçmiyorsa ada dahildir, kişi tek numara alır.
   */
  function titleWord(take, next, text, sonra, own) {
    if (!UNVAN_SON.test(tl(next))) return false;
    const h = own && own.get(foldText(take.join(' '))); if (h && !wordSet(h.item.v).has(foldText(next))) return true; // "Kaan Ege Usta", gizli kişi "Kaan Ege Bozkurt"
    if ((sonra && !isPlain(sonra)) || gecer(text, take.join(' '), a => { const q = text.slice(Math.max(0, a - 12), a).match(/(\p{L}+)[ ]*,[ ]*$/u); return !!q && tl(q[1]) === tl(next); })) return false; // "Sevda Usta Tekin", "Usta, Sevda": soyadı
    return gecer(text, take.join(' '), (a, b) => !UNVAN_ARDI.test(text.slice(b, b + 12)));
  }
  /** Ad metinde sözcük sınırlarıyla ve verilen koşulla geçiyor mu? */
  function gecer(text, ad, kosul) {
    for (let i = text.indexOf(ad); i >= 0; i = text.indexOf(ad, i + 1)) { const b = i + ad.length; if (!HARF.test(text[i - 1] || '') && !HARF.test(text[b] || '') && kosul(i, b)) return true; }
    return false;
  }
  const HARF = /[\p{L}\p{N}]/u, UNVAN_ARDI = /^[ \t\u00a0]+(?:abi|ağabey|abla|usta|hoca|hocam|bey|hanım)(?!\p{L})/iu;
  const UNVAN_SON = /^(?:abi|ağabey|abla|usta|hoca|hocam)$/;
  const AYRI_HITAP = /^,[ \u00a0]+(?:\p{Lu}[\p{L}'’-]*[ \u00a0]+){1,3}(?:Bey|Hanım)(?!\p{L})/u;
  const TITLE_POST = /^(?:['’]\p{Ll}{1,6})?[ \u00a0]+(?:Bey|Hanım|Efendi|Abi|Ağabey|Abla|Usta|Hoca|Hocam|Beyefendi|Hanımefendi)(?!\p{Lu})\p{Ll}*(?:['’]\p{Ll}{1,6})?/u;
  const TITLE_PRE = /(?<!\p{L})(?:Sayın|Sn\.?|Dr\.?|Av\.?|Prof\.?|Doç\.?|Uzm\.?|Op\.?|Müh\.?|Bay|Bayan|Sevgili|Merhaba|Mr\.?|Mrs\.?|Ms\.?|Miss|Dear|Hi|Hello)[ \u00a0]+$/u;
  const OTHER_PRE = /(?<!\p{L})(?:(?:diğer|öbür|öteki|başka(?: bir)?|adaşı|other|another|different)|\p{L}{3,}(?:[dt][ae]n|[dt][ae]ki))[ \u00a0]+$/iu;
  /** Hitaplı anma başka birine mi ait: "Muhasebeden Esra Emir Hanım", "Esra Emir Hanım da (Alp)", "Müşteri: Esra Emir Bey, Alp Ticaret sahibi". */
  function otherMention(text, a, b, kisi) {
    if (OTHER_PRE.test(text.slice(Math.max(0, a - 40), a))) return true;
    const t = text.slice(b, b + 90), m = t.match(TITLE_POST), son = m ? t.slice(m[0].length) : t, ayrac = son.match(/^(?:[ ]d[ae])?[ ]?[(\[]([^)\]\n]{1,40})/u), virgul = m && son.match(/^,[ ]?((?:\p{Lu}[\p{L}'’-]*[ ]?){1,4}\p{Ll}*)/u);
    const q = ayrac || (virgul && (COMPANY.test(virgul[1]) || /(?:sahibi|yetkilisi|firması|owner)/iu.test(son.slice(0, 60))) ? virgul : null); if (!q) return false;
    const w = q[1].trim().split(/\s+/).filter(x => /^\p{Lu}/u.test(x) && !isPlain(x)); return w.length > 0 && !w.every(x => kisi.includes(foldText(x.replace(/['’].*$/u, ''))));
  }
  /**
   * Bulunan ad parçasının gizli sahibi ya da null. Bağ yalnız ad + hitapta ve soyadı bitişikteyse kurulur; tek kişide geçmeli, yazılışı aynı olmalı, metin başka
   * birini göstermemeli. Hitaplı ad gizli bir kişiye uyuyor ama hangisi olduğu belirsizse s.maybe konur: ayrı numara alır ve bildirilir.
   */
  function ownerOf(ctx, all, text, s) {
    if (!ctx.own || s.cat !== 'AD' || (s.entity && !(String(s.entity.item.key).startsWith('AD|') && !s.entity.item.known && foldText(s.entity.item.v) === foldText(s.value)))) return null;
    const x = foldText(s.value), h = ctx.own.get(x), pre0 = text.slice(Math.max(0, s.a - 40), s.a), hitap = TITLE_POST.test(text.slice(s.b, s.b + 40)) || TITLE_PRE.test(pre0);
    if (!h) { if (h === null && hitap) s.maybe = true; return null; }
    const v = h.item.v, own = h.side === 'ILK' ? v.slice(0, s.value.length) : v.slice(-s.value.length); if (!sameWriting(own, s.value) && dotKey(own) !== dotKey(s.value)) return null;
    const f = foldText(v), w = f.split(' '), butun = ctx.allText || text, no = () => { if (hitap) s.maybe = true; return null; };
    if ((all.fulls || []).some(n => { const q = foldText(n); return q !== f && q !== x && !f.startsWith(q + '-') && (h.side === 'ILK' ? q.startsWith(x + ' ') : q.endsWith(' ' + x)); })) return no();
    const pre = pre0.match(/(\p{Lu}[\p{L}'’-]*)[ \t\u00a0]+$/u), post = text.slice(s.b, s.b + 40).match(/^[ \t\u00a0]+(\p{Lu}[\p{L}'’-]*)/u);
    if (besideName(text, s.a, s.b, ctx.own)) return no();
    if (/[-‐-―]/.test((text[s.a - 1] || '') + (text[s.b] || ''))) return null; // "Yılmaz-Kaya" başka bir soyadıdır
    // Aynı ilk adlar başka bir soyadıyla da geçiyorsa ("Ilgaz Naz Yılmaz aradı", "Yılmaz, Ilgaz Naz") hangisi olduğu bilinmez.
    if (h.side === 'ILK') { const F = foldText(butun); for (let i = F.indexOf(x); i >= 0; i = F.indexOf(x, i + 1)) {
      if (/[\p{L}\p{N}]/u.test((F[i - 1] || '') + (F[i + x.length] || ''))) continue; const m = butun.slice(i + x.length, i + x.length + 40).match(/^[ \u00a0]+(\p{Lu}\p{L}*)/u), q = butun.slice(Math.max(0, i - 40), i).match(/(?<!\p{Lu}[\p{L}'’-]*[ \u00a0])(?<![\p{L}'’-])(\p{Lu}[\p{L}'’-]*)[ \u00a0]*[,;\t][ \u00a0]*$/u);
      if (m && !isPlain(m[1]) && !TITLE_POST.test(' ' + m[1]) && !f.startsWith(x + ' ' + foldText(m[1]))) return no(); if (!m && q && !isPlain(q[1]) && !CITY_ONE.test(q[1]) && !w.includes(foldText(q[1])) && !TITLE_POST.test(butun.slice(i + x.length, i + x.length + 40))) return no();
      if (otherMention(butun, i, i + x.length, w)) return no();
    } }
    // Soyadı metinde başka bir adla da geçiyorsa ("Boysan Sarıgül", "Sarıgül, Hasan") "Sayın Sarıgül"ün kim olduğu bilinmez; ad listede olmasa da.
    else if (hitap) for (let F = foldText(butun), i = F.indexOf(x); i >= 0; i = F.indexOf(x, i + 1)) {
      if (HARF.test(F[i - 1] || '') || HARF.test(F[i + x.length] || '')) continue; const o = butun.slice(Math.max(0, i - 40), i).match(/(?<![\p{L}'’-])(\p{Lu}[\p{L}'’-]*)[ \u00a0]+$/u), q = butun.slice(i + x.length, i + x.length + 40).match(/^[ ]?[,;\t][ ]?((\p{Lu}\p{L}+)(?:[ ]\p{Lu}\p{L}+){0,2})/u);
      if (o && !isPlain(o[1]) && !w.includes(foldText(o[1])) && !SENTENCE_WORD.test(o[1]) && !TITLE_PRE.test(o[0]) && !TITLE_POST.test(butun.slice(i + x.length, i + x.length + 40))) return no();
      const h2 = butun.slice(Math.max(0, i - 70), i).match(/((?:\p{Lu}[\p{L}'’-]*[ ]){1,3})(?:Bey|Hanım)(?:[ ]d[ae])?[ ]?\($/u); if (h2 && h2[1].trim().split(' ').filter(y => !isPlain(y)).map(foldText).join(' ') !== w.slice(0, -1).join(' ')) return no(); // "Tibet Bey (Tosyalı)"
      if (q && (nameish(q[2]) || !(isPlain(q[2]) || CITY_ONE.test(q[2]) || SENTENCE_WORD.test(q[2]))) && q[1].split(' ').filter(y => !isPlain(y)).map(foldText).join(' ') !== w.slice(0, -1).join(' ') && !TITLE_PRE.test(butun.slice(Math.max(0, i - 20), i))) return no();
    }
    // "KOÇ Elif Su": yanındaki sözcük kişinin kendi soyadıysa (önünde başka ad yoksa) bağ kurulur.
    const once = pre && text.slice(Math.max(0, s.a - 80), s.a - pre[0].length).match(/(\p{Lu}[\p{L}'’-]*)[ \u00a0]+$/u);
    if (h.side === 'ILK' ? pre && !post && foldText(pre[1]) === w[w.length - 1] && !(once && !isPlain(once[1])) && w.slice(0, -1).join(' ') === x : post && !pre && w[0] === foldText(post[1])) return h.item;
    if (h.side === 'SON' && AYRI_HITAP.test(text.slice(s.b, s.b + 60))) return no(); // "Sayın Çelik, Nazlı Hanım sizi arayacak": iki ayrı kişi
    if (!hitap) return null; // "Yılmaz aradı", "Bahar Nur geldi": aynı aileden ya da adaşı olabilir
    // Karar (27 Aralık 2026): "Sezgin Bey" ve "Arslan Bey", o adı ya da soyadını taşıyan TEK gizli kişi varsa onundur; birden çoksa ayrı numara + bildirim (h === null).
    if (h.side === 'ILK' && !x.includes(' ') && w.length > 2) return no(); // "İrem Hanım", gizli kişi "İrem Su Kurt": adının yarısı, başka bir İrem de olabilir
    if ((pre && !isPlain(pre[1]) && !TITLE_PRE.test(pre0) && !/(?:^|[.!?\n])[ ]*$/u.test(pre0.slice(0, -pre[0].length))) || (post && !isPlain(post[1]) && !TITLE_POST.test(' ' + post[1]))) return no();
    // Bağ kurulur ama başka biri de olabilir: ad soyad metinde hiç geçmiyor, "Müşteri: Sezgin Bey" gibi ayrı bir alanın değeri ya da "yeni başlayan Sezgin Bey". Bildirilir.
    const ardi = text.slice(s.b, s.b + 40).replace(TITLE_POST, ''), sozlu = pre0.match(/(\p{Ll}+)[ ]+$/u);
    if ((!ctx.hucre && !foldText(butun).includes(f)) || (/[:：][ \t]*$/.test(pre0) && /^[ \t]*(?:$|[\r\n,;(])/.test(ardi)) || (sozlu && /^(?:yeni|eski|bir)$|^(?!neden$|hemen$|lütfen$|zaten$|aynen$|bazen$|tamamen$)\p{Ll}{2,}[ae]n$/u.test(sozlu[1]))) s.bag = true;
    return h.item;
  }
  function analyzeString(text, key, led, opts, withSuggestions, preCtx) {
    const ctx = preCtx || textCtx(key, led, opts), excluded = ctx.excluded;
    if (!preCtx && ctx.auto) ctx.own = ownParts(ctx.finder.items);
    if (!preCtx) { ctx.tekil = led.tekil = birKez(() => tekilAdlar([text], ctx.finder.items.map(x => x.v))); }
    const all = findCandidates(text, ctx), byPrio = (x, y) => x.prio - y.prio || x.a - y.a || (y.b - y.a) - (x.b - x.a);
    /** Öncelik sırasıyla çakışmayan adaylar; dolu: gizlenen harflerin haritası. */
    const sec = list => { const dolu = new Uint8Array(text.length), kabul = []; for (const c of list.sort(byPrio)) { if (c.b <= c.a) continue; let i = c.a; while (i < c.b && !dolu[i]) i++; if (i < c.b) continue; dolu.fill(1, c.a, c.b); kabul.push(c); } return { dolu, kabul }; };
    const tb = all.taban || [], taban = ctx.auto && (tb.length || all.some(c => !c.entity && c.cat !== 'AD')) ? all.filter(c => (c.entity ? c.prio < 2 : c.cat !== 'AD')).concat(tb) : null, { dolu: taken, kabul: accepted } = sec(all);
    const hits0 = Object.assign(all.near.slice(), { reversed: (all.reversed || []).filter(m => !excluded.has(m.item.key)), whole: all.whole }), rev = placeReversed(hits0, accepted.map(c => ({ index: c.a, text: text.slice(c.a, c.b), c, solid: !!c.part })));
    for (const m of rev.put) {
      const a = m.index, b = endOf(m), inside = x => x.a < b && x.b > a;
      for (let i = accepted.length; i--;) if (inside(accepted[i])) { taken.fill(0, accepted[i].a, accepted[i].b); accepted.splice(i, 1); }
      taken.fill(1, a, b); accepted.push({ a, b, value: m.text, cat: m.item.label, entity: m });
    }
    for (const x of rev.rest) { taken.fill(1, x.index, endOf(x)); accepted.push({ a: x.index, b: endOf(x), value: x.text, rest: x.of.c }); }
    const free = (a, b) => { for (let i = Math.max(0, a); i < b; i++) if (taken[i]) return false; return true; };
    // DEĞİŞMEZ KURAL (yapısal): gizlenen = yeni ∪ taban. Taban kuralının gizleyip yeni kuralın açık bıraktığı her parça burada kapanır ve kendi numarasını alır.
    const koru = birKez(() => new Set([...(ctx.gizli || ctx.finder.items).map(x => x.v), ...(ctx.fullNames || []), ...(all.fulls || [])].flatMap(v => [...wordSet(v)])));
    const ekler = new Set(taban ? taban.filter(c => c.prio === 39 && HARF.test(text[c.b - 1]) && HARF.test(text[c.b] || '')).map(c => c.b) : []);
    // Ad adayları arasında eleme yapılmaz: biri ötekiyle çakıştı diye harfi açık kalmaz. E-postanın ucu da gizli bir adla çakıştı diye açılmaz ("James Koç-a@b.test"). Öteki türlerde (firma, adres) 1.3.11'in seçtiği parça geçerlidir.
    if (taban) for (const c of sec(taban.slice()).kabul.filter(c => c.cat !== 'AD' && c.cat !== 'EPOSTA').concat(taban.filter(c => c.cat === 'EPOSTA'), taban.filter(c => c.cat === 'AD')).sort((x, y) => x.a - y.a || y.b - x.b)) {
      if (!c.entity && c.cat === 'AD' && c.prio !== 41 && /\s/.test(c.value)) led.tabanAd.add(normValue(c.value));
      if (excluded.has(c.entity ? c.entity.item.key : c.key || keyOf(c.cat, c.value))) continue;
      for (let i = c.a; i < c.b; i++) if (!taken[i]) {
        let j = i; while (j < c.b && !taken[j]) j++;
        if (c.prio !== 39 && ekler.has(i) && !tabanAdi(text, i)) while (i < j && /\p{L}/u.test(text[i])) i++; // "Ayşe Yılmazın": taban da adı ekinden önce bitirir, ek açık kalır
        if (i >= j) continue;
        for (const m of text.slice(i, j).matchAll(c.cat === 'AD' || i > c.a || j < c.b ? TABAN_PARCA : /\S(?:[\s\S]*\S)?/gu)) { const a = i + m.index; if (c.cat === 'AD' && acilir(text, a, a + m[0].length, koru(), all.soyadHucre, ctx.tekil && ctx.tekil())) continue; accepted.push({ a, b: a + m[0].length, value: m[0], cat: c.cat, taban: 1 }); taken.fill(1, a, a + m[0].length); }
        i = j;
      }
    }
    accepted.sort((x, y) => x.a - y.a);
    const parts = []; let last = 0;
    for (const s of accepted) {
      if (s.rest) { // kesilen parçanın kalan ucu: kendi kişisinin numarasını taşır
        const c = s.rest, e = c.entity ? entryFor(led, c.entity) : led.get(c.cat, c.value, keyOf(c.cat, c.value)); led.counts[e.key]--;
        if (s.a > last) parts.push(text.slice(last, s.a)); const p = excluded.has(e.key) ? null : e.part ? e : led.get(e.cat, s.value, 'AD|' + clean(s.value)); parts.push(p && !excluded.has(p.key) ? { t: p.token, v: s.value } : s.value); last = s.b; continue;
      }
      const own = ownerOf(ctx, all, text, s), k0 = own && (s.part ? s.parent : keyOf(s.cat, s.value));
      if (own && !led.find(k0)) { // anahtarda eski numarası varsa o kalır
        const e = led.get(own.label, own.v, own.key, rawProps(own.raw)); led.counts[e.key]--; const p = excluded.has(e.key) ? null : led.piece(e, s.value, false);
        if (s.a > last) parts.push(text.slice(last, s.a)); parts.push(p && !excluded.has(p.key) ? { t: p.token, v: s.value } : s.value); last = s.b; continue;
      }
      if (s.entity) { const p = tagsFor(led, s.entity, excluded, text); if (s.entity.belki) s.maybe = true; else if (s.entity.bag) s.bag = true; if (s.a > last) parts.push(text.slice(last, s.a)); parts.push(...(p || [text.slice(s.a, s.b)])); last = s.b; continue; }
      // DEĞİŞMEZ KURAL: tek başına geçen "Esra Emir Hanım" ya da "Yılmaz" aynı adı taşıyan başka biri olabilir ("Komşu depodan Esra Emir Hanım"). Kişinin numarasını
      // almaz, kendi numarasını alır: yapay zekâ etiketi [AD_1] diye kısaltsa da başkasının adı açılmaz. Eski anahtarda bu parça kişiye bağlıysa o etiket sürer.
      const old = s.part && key.entries[s.parent + '#' + s.part], e = old && old.value === s.value ? led.part(s.parent, s.parentValue, s.part, s.value) : led.get(s.cat, s.value, keyOf(s.cat, s.value));
      if (s.a > last) parts.push(text.slice(last, s.a));
      if (excluded.has(e.key) || (e.parent && excluded.has(e.parent))) parts.push(text.slice(s.a, s.b));
      else parts.push({ t: e.token, v: s.value });
      last = s.b;
    }
    if (last < text.length) parts.push(text.slice(last));
    let near = all.near.filter(m => free(m.index, endOf(m)) && !excluded.has(m.item.key));
    // "KOÇ Elif Su": "Elif Su" ayrı bir ad diye gizlenince belirsiz eşleşme bütünüyle düşer; açıkta kalan "KOÇ" yine bildirilir.
    const torn = rev.open.concat(all.near.filter(m => m.under && !near.includes(m) && !excluded.has(m.item.key)).flatMap(m => m.under)).filter(p => free(p.index, endOf(p)) && !excluded.has(p.item.key) && !near.some(x => overlaps(x, p)));
    if (torn.length) near = near.concat(torn.map(p => ({ ...p, torn: true }))).sort((x, y) => x.index - y.index);
    if (near.some(m => m.piece)) { // parça: sahibi aynı satırda gizliyse tek tek, değilse sözcük başına tek özet
      const P = pieceLog(), lines = new Map();
      const hidden = a => { let h = lines.get(a); if (!h) { let b = text.indexOf('\n', a); if (b < 0) b = text.length; h = new Set(); for (const s of accepted) if (s.a < b && s.b > a) for (const w of wordSet(s.value)) h.add(w); lines.set(a, h); } return h; };
      const keep = []; let told = -1; for (const m of near.sort((x, y) => x.index - y.index || y.text.length - x.text.length)) { if (!m.piece) { keep.push(m); continue; } const same = endOf(m) <= told; told = Math.max(told, endOf(m)); const a = text.lastIndexOf('\n', m.index - 1) + 1, h = hidden(a); P.add(m, m.index, w => m.torn || h.has(w), a, same); }
      near = P.own.map(x => ({ index: x.where, text: x.value, item: { label: 'AD' }, sure: false, kind: 'piece', row: x.where })).concat(P.sums().map(e => ({ index: e.where, text: e.value, item: { label: 'AD' }, sure: false, kind: 'pieceSum', n: e.n, owners: e.owners, keys: e.keys })), keep);
    }
    for (const x of accepted) if (!x.maybe) { if ((all.ayriAd || []).includes(x.a)) x.maybe = true; else if ((all.bagAd || []).includes(x.a)) x.bag = true; }
    const maybe = accepted.filter(x => x.maybe || x.bag).map(x => Object.assign({ index: x.a, text: x.value }, x.maybe ? null : { ayni: true })); // adı gizli bir kişiyle aynı, ama başka biri olabilir: ayrı numara aldı (ayni: kişinin numarasını aldı)
    if (!withSuggestions) return { parts, near, maybe };
    const suggestions = [], seen = new Set(opts.ignored || []);
    const addSug = (v, label, why) => { const k = clean(v); if (seen.has(k)) return; seen.add(k); suggestions.push({ value: v, label, why }); };
    for (const m of near) if (m.kind !== 'pieceSum') addSug(m.word || m.text, m.item.label, m.kind === 'amount' ? 'amount' : 'near');
    if (ctx.auto) {
      const spot = (re, label, why) => { for (const m of text.matchAll(re)) if (free(m.index, m.index + m[0].length)) addSug(m[0], label, why); };
      for (const d of datesIn(text)) if (free(d.index, d.index + d.text.length) && /(?:do[gğ]um|d\.?\s?t\.?|birth|born|dob)[^\n]{0,25}$/iu.test(text.slice(Math.max(0, d.index - 40), d.index))) addSug(d.text, 'TARIH', 'birth');
      spot(/(?<![\d.,])(?:444[ .-]?\d[ .-]?\d{3}|(?:0[ .-]?)?(?:850|800|900)[ .-]\d{3}[ .-]\d{2}[ .-]?\d{2})(?![\d]|[.,]\d)/g, 'TEL', 'phone');
      spot(/(?<![\p{L}\d:.])(?:[0-9a-f]{1,4}:){2,7}(?::?[0-9a-f]{1,4}){0,7}(?![\p{L}\d:])|(?<![\p{L}\d:.])(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?(?![\p{L}\d:])/giu, 'IP', 'ip6');
      // Harfe bitişik numara (pasaport U12345678) bütün olarak önerilir; yalnız rakamları sözcük sınırında olmadığı için gizlenemezdi.
      for (const m of text.matchAll(/(?<![\p{L}\d.,])[\p{L}\d]{0,6}?\d{7,}[\p{L}\d]{0,6}(?![\p{L}\d]|[.,]\d)/gu)) if (free(m.index, m.index + m[0].length)) addSug(m[0], 'KAYIT_NO', /^\d{11}$/.test(m[0]) ? 'tc11' : 'longnum');
      // Ayraçlı uzun numara ("482 739 165 12"): sağlaması tutmadığı için kimlik ya da hesap sayılmadı, ama yazım hatası olabilir.
      for (const m of text.matchAll(/(?<![\p{L}\d.,-])\d{2,6}(?:[ -]\d{2,6}){1,6}(?![\p{L}\d-]|[.,]\d)/gu)) { const n = digits(m[0]).length; if (n >= 10 && n <= 26 && !/^\d{1,3}(?: \d{3})+$/.test(m[0]) && !/(?:^|[ -])\d{1,2}-\d{1,2}-\d{4}|\d{4}-\d{1,2}-\d{1,2}|(?:19|20)\d\d[ -](?:19|20)\d\d/.test(m[0]) && free(m.index, m.index + m[0].length)) addSug(m[0], 'KAYIT_NO', n === 11 ? 'tc11' : 'longnum'); }
      if (ctx.cats.has('PLAKA')) for (const m of smallPlates(text)) if (!m.sure && m.h.length > 1 && free(m.index, m.index + m.text.length)) addSug(m.text, 'PLAKA', 'plate');
      // Küçük harfli tam ad ("ahmet yılmaz"): sıradan sözcük olmayan bilinen bir ad, arkasında bir sözcük daha. Kendiliğinden gizlenmez, sorulur.
      if (ctx.cats.has('AD')) for (const m of text.matchAll(new RegExp(`${L}(\\p{Ll}{4,})[ \\t]+\\p{Ll}{3,}${R}`, 'gu'))) if (NAMES.has(m[1]) && !all.near.some(x => x.index < m.index + m[0].length && x.index + x.text.length > m.index) && free(m.index, m.index + m[0].length)) addSug(m[0], 'AD', 'name');
      // "Şule Şimşek ile Ilgın Şimşek": soyadı gizlendi, listede olmayan "Ilgın" açık kaldı. Cümle ortasında büyük harfle yazılmışsa sorulur.
      if (ctx.cats.has('AD')) for (const q of all.ask || []) if (free(q.a, q.b)) addSug(text.slice(q.a, q.b), 'AD', 'name');
      if (ctx.cats.has('AD')) for (const s of accepted) if (s.part === 'SON') { const m = text.slice(Math.max(0, s.a - 60), s.a).match(/[^\s.!?:;,"“(•*-][ ]+(\p{Lu}\p{Ll}{2,})[ ]$/u); if (m && !isPlain(m[1]) && !nameish(m[1])) addSug(m[1], 'AD', 'name'); }
      let heads = null; const pairRe = new RegExp(`${L}\\p{Lu}\\p{Ll}{2,}[ \\t]+\\p{Lu}\\p{Ll}{2,}(?:[ \\t]+\\p{Lu}\\p{Ll}{2,})?${R}`, 'gu');
      for (const m of text.matchAll(pairRe)) { const w = m[0].split(/\s+/); if (free(m.index, m.index + m[0].length) && !w.some(x => STOP.has(tl(x))) && !notName(m[0]) && !w.every(x => acikSoz(x) || isPlain(x)) && !(heads || (heads = headerLines(text))).some(([a, b]) => m.index >= a && m.index < b)) addSug(m[0], 'AD', 'name'); }
    }
    return { parts, near, maybe, suggestions: suggestions.slice(0, 8) };
  }
  /** Excel'den gelen tarih hücreleri yerel saatle gelir; yerel gün, ay, yıl kullanılır. Hücrede saat varsa o da yazılır. */
  const fmtLocal = (d, lang) => { const p2 = x => String(x).padStart(2, '0'); const day = lang === 'en' ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` : `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()}`;
    const h = d.getHours(), m = d.getMinutes(), s = d.getSeconds(); return h || m || s ? `${day} ${p2(h)}:${p2(m)}${s ? ':' + p2(s) : ''}` : day; };
  const partToText = p => typeof p === 'string' ? p : p.t ? `[${p.t}]` : p.x instanceof Date ? fmtLocal(p.x) : String(p.x);
  const partsToText = parts => parts.map(partToText).join('');

  /* ---------------- 5. Sayı ve tarih ---------------- */
  /** 1.1615e-9 → 13 (bilimsel yazım): 0 dönünce ölçeklenen küçük sayı 0'a yuvarlanıyor, geri açınca da kayboluyordu. */
  function decimalsOf(n) { const [s, e = 0] = String(n).toLowerCase().split('e'), i = s.indexOf('.'); return Math.min(98, Math.max(0, (i < 0 ? 0 : s.length - i - 1) - e)); }
  /**
   * "412.000" "412000" "1.234,50" "1,234.50" "₺ 4.250,00" "12,5 kg" → { n, style }.
   * Tek nokta ve ardından tam 3 hane ("412.000") Türkçe binlik ayırıcı sayılır.
   */
  function parseNumber(v, hint) {
    if (typeof v === 'number') return isFinite(v) ? { n: v, style: null, decimals: decimalsOf(v) } : null;
    if (typeof v !== 'string') return null;
    // Muhasebe yazımı: (2.300,00) = -2.300,00
    const par = v.trim().match(/^([₺$€£]?\s?)\((\s?\d[^()]*)\)(\s?(?:TL|TRY|USD|EUR|GBP|[₺$€£%])?)$/);
    if (par) { const p = parseNumber(par[2].trim(), hint); return p && { n: -p.n, decimals: p.decimals, style: { ...p.style, pre: par[1] + '(' + p.style.pre, sign: '', suf: p.style.suf + ')' + par[3] } }; }
    const m = v.trim().match(/^((?:[₺$€£]|%|(?:TL|TRY|USD|EUR|GBP)(?=\s?[\d-]))?\s?)([-−+]?)(\d[\d.,]*)(\s?(?:TL|TRY|USD|EUR|GBP|₺|\$|€|£|%|[\p{L}.]{1,6})?)$/u);
    if (!m || (/%/.test(m[1]) && m[4].trim())) return null;
    const [, pre, sign, body, suf] = m;
    let grp = '', dec = '', intPart, frac = '';
    // "412.000" ve "215,767" belirsizdir: tek ayırıcı + 3 hane. Türkçede binlik, İngilizcede (hint 'en') binlik virgüldür.
    const en = hint === 'en';
    // Sıfırla başlayan tek ayırıcılı sayı binlik olamaz: "0.500" yarımdır (500 sayılıyor, ölçeklenen sütunun oranları bozuluyordu, 1 Ocak 2027).
    if (/^\d+$/.test(body)) intPart = body;
    else if (/^0+[.,]\d+$/.test(body)) { dec = body.replace(/\d/g, ''); [intPart, frac] = body.split(dec); }
    else if (/^\d{1,3}(\.\d{3})+$/.test(body) && !(en && /^\d{1,3}\.\d{3}$/.test(body))) { grp = '.'; dec = ','; intPart = body.replace(/\./g, ''); }
    else if (/^\d{1,3}(,\d{3})+$/.test(body) && (en || /,\d{3},/.test(body))) { grp = ','; dec = '.'; intPart = body.replace(/,/g, ''); }
    else if (/^\d{1,3}(\.\d{3})*,\d+$/.test(body)) { grp = body.includes('.') ? '.' : ''; dec = ','; [intPart, frac] = body.replace(/\./g, '').split(','); }
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(body)) { grp = ','; dec = '.'; [intPart, frac = ''] = body.replace(/,/g, '').split('.'); }
    else if (/^\d+\.\d+$/.test(body)) { dec = '.'; [intPart, frac] = body.split('.'); }
    else if (/^\d+,\d+$/.test(body)) { dec = ','; [intPart, frac] = body.split(','); }
    else return null;
    const n = (sign === '-' || sign === '−' ? -1 : 1) * Number(intPart + (frac ? '.' + frac : ''));
    if (!isFinite(n)) return null;
    return { n, decimals: frac.length, style: { pre, sign: sign === '−' ? '−' : '-', grp, dec: dec || (grp === '.' || (!grp && hint === 'tr') ? ',' : '.'), suf } };
  }
  // "1.250" tek başına iki türlü okunur; sütunun öteki hücreleri ("0.900", "12.5" ya da "0,9", "1.234,5", "1.250.000") yazımı söyler. İpucu yoksa ya da çelişkiliyse arayüz dili geçerli.
  const NOKTALI = /^(0+\.\d+|\d+\.(\d{1,2}|\d{4,})|\d{4,}\.\d+|[1-9]\d{0,2}(,\d{3})+\.\d+|[1-9]\d{0,2}(,\d{3}){2,})$/, VIRGULLU = /^(0+,\d+|\d+,(\d{1,2}|\d{4,})|\d{4,},\d+|[1-9]\d{0,2}(\.\d{3})+,\d+|[1-9]\d{0,2}(\.\d{3}){2,})$/;
  function columnLang(vals, lang) {
    let n = false, v = false;
    for (const x of vals) { if (typeof x !== 'string' || x.length > 40 || !parseNumber(x, lang)) continue; const t = x.replace(/[^\d.,]/g, ''); if (NOKTALI.test(t)) n = true; else if (VIRGULLU.test(t)) v = true; if (n && v) return lang; }
    return n ? 'en' : v ? 'tr' : lang;
  }
  function formatNumber(n, decimals, style) {
    if (!style) return Math.round(n * 10 ** decimals) / 10 ** decimals;
    const neg = n < 0, s = Math.abs(n).toFixed(decimals);
    let [i, f] = s.split('.');
    if (style.grp) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, style.grp);
    return style.pre + (neg ? style.sign : '') + i + (f ? style.dec + f : '') + style.suf;
  }
  /** Sayının yazımındaki çarpan: "1,5 milyon" → 1000000 */
  const multOf = style => { const m = style && style.suf.match(MULT_RE); return m ? MULT[m[1].toLowerCase()] : 1; };
  const isPct = v => typeof v === 'string' && /^\s*%\s?[-−]?\d|\d\s?%\s*$/.test(v);
  /**
   * Ölçeklenen metin sayının ondalığı: 10.000'in altında iki hane daha yazılır (6000 × 0,7176 = 4305,6; 4306 değil), gereksiz sıfır yazılmaz.
   * more: sütunda iki ayrı değer aynı sayıya yuvarlanıyorsa büyük sayılara da iki hane eklenir.
   * bic: sütunun biçimi (columnFormat); bol işaretliyse maskeli sayı, o sütunda tek bir gerçek değere dönecek kadar hane taşır.
   */
  function scaleText(p, factor, more, bic) {
    const y = trimNum(p.n * factor), en = bic && !bic.old ? formatDigits(bic, factor) : 0; let d = p.decimals;
    if (more || Math.abs(y) < 10000 || en > d) { const want = Math.max(en, more || Math.abs(y) < 10 ? p.decimals + 2 : Math.abs(y) < 10000 ? Math.max(p.decimals, 2) : p.decimals); while (d < want && Math.abs(Math.round(y * 10 ** d) / 10 ** d - y) > 1e-9) d++; }
    const n = Math.round(y * 10 ** d) / 10 ** d; return { text: formatNumber(n, d, p.style), n };
  }
  /**
   * Hücredeki gerçek sayı yuvarlanmadan çarpılır (katsayı en çok 4 haneli). Eskiden iki hane fazlasına yuvarlanıyordu:
   * tek hücrede görünmeyen fark 84.711 satırın toplamında birikiyor, miktar toplamı 642.281 yerine 642.298,6 geri açılıyordu.
   */
  const scaleNumber = (p, factor) => trimNum(formatNumber(p.n * factor, Math.min(15, p.decimals + 4)));
  /**
   * Ölçeklenen sütunun biçimi, anahtarda durur: "ayraç|hane|sabit|binlik|yüzde|en büyük|bol". Geri açma, sayının hangi sütundan geldiğini bununla bilir:
   * aynı maskeli sayı Tutar'da 33.019,13, Ağırlık'ta 33,019 demek olabilir (1 Ocak 2027: ağırlık sessizce 1.000 kat büyüyordu).
   * bol: kayıt sınırını aşan dosya; her sayı kaydedilemeyeceği için maskeli sayı, tek gerçek değere dönecek kadar hane taşır (scaleText).
   * cells: [{ p: parseNumber sonucu, pct }] · ayraç yalnız metin hücrelerden; hücreler ayrışıyorsa boş kalır, okunuş tahmin edilmez.
   */
  function columnFormat(cells, bol) {
    let dec = null, D = 0, lo = Infinity, grp = null, pct = 0, max = 0;
    for (const { p, pct: y } of cells) {
      D = Math.max(D, p.decimals); max = Math.max(max, Math.abs(p.n)); lo = Math.min(lo, p.decimals); if (y) pct = 1;
      if (!p.style) { lo = -1; continue; }
      if (p.decimals || p.style.grp) dec = dec === null || dec === p.style.dec ? p.style.dec : '';
      if (Math.abs(p.n) >= 1000) grp = grp === null || grp === !!p.style.grp ? !!p.style.grp : 0;
    }
    if (dec === null) { const x = cells.find(c => c.p.style); dec = x ? x.p.style.dec : ''; }
    return D > 12 || D === -Infinity ? '' : [dec, D, lo === D ? 1 : 0, grp === null || grp === 0 ? '' : grp ? 1 : 0, pct, max, bol ? 1 : 0].join('|');
  }
  const formatOf = f => { const [dec, d, u, g, p, m, b] = f.split('|'); return { dec, d: +d, same: u === '1', grp: g, pct: p === '1', max: +m, old: b !== '1' }; };
  /** Katsayı 1'den küçükse komşu iki değer birbirine yaklaşır; ayırt edilebilmeleri için gereken hane. */
  const formatDigits = (f, factor) => f.d + (factor < 1 ? Math.ceil(-Math.log10(factor) - 1e-12) : 0);
  /** Maskeli sayının bu sütundaki tek gerçek karşılığı; sayı bu sütunda üretilmiş olamazsa null. */
  function unscale(n, k, f, factor, text) {
    if (text && f.same && k < f.d) return null; // sütun hep iki ondalıklıysa "11.669" maskelemenin değil, yanıtın yuvarladığı sayıdır
    const x = trimNum(n / factor), tol = 0.5 * 10 ** -(f.old ? k : formatDigits(f, factor)) * (1 + 1e-6) + Math.abs(n) * 1e-14;
    for (let d = f.same ? f.d : 0; d <= f.d; d++) { // haneleri ayrışan sütunda en yuvarlak karşılık: 4718,2 (4718,21 değil)
      const c = trimNum(Math.round(x * 10 ** d) / 10 ** d); if (Math.abs(c * factor - n) <= tol) return c > f.max ? null : c; // sütunun en büyüğünü aşan sayı satır değil toplamdır: kayıttaki gerçek toplam aranır
    }
    return null;
  }
  /** Biçimi yazılmamış eski anahtarda sütunun biçimi: kayıtta karşılığı bulunan hücrelerinin çoğu nasıl yazılmışsa. Bulunamıyorsa []. */
  function guessFormat(cells, sep, nums) {
    const D = new Map(); let n = 0, pct = 0, big = 0, grp = 0;
    for (const v of cells) {
      const p = parseNumber(typeof v === 'number' ? v : String(v).trim(), sep === '.' ? 'en' : 'tr'), x = p && p.style && !/[^%]/.test(p.style.suf.trim().replace(/^(?:TL|TRY|USD|EUR|GBP|[₺$€£])$/, '')) ? nums[canonNum(p.n)] : undefined; if (x === undefined) continue;
      const d = (x.replace('g', '').split('.')[1] || '').length; D.set(d, (D.get(d) || 0) + 1); n++; if (isPct(v)) pct++; if (numOf(x) >= 1000) { big++; if (/g$/.test(x)) grp++; }
    }
    const top = [...D].sort((a, b) => b[1] - a[1])[0]; if (!top || n < 5 || top[1] < n * 0.8) return [];
    return [{ dec: sep, d: top[0], same: true, grp: !big ? '' : grp > big / 2 ? '1' : '0', pct: pct > n / 2, max: Infinity, old: true }];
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
  const bucketLabel = (n, step, lang, pct) => { const lo = Math.floor(n / step) * step, f = x => (pct ? (lang === 'en' ? shortNum(x, lang) + '%' : '%' + shortNum(x, lang)) : shortNum(x, lang)); return `${f(lo)}–${f(lo + step)}`; };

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
  function parseDate(v, order) {
    if (v instanceof Date) return isNaN(v) ? null : { d: v, fmt: null, local: true };
    if (typeof v !== 'string') return null;
    const t = v.trim();
    const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)$/);
    if (iso) { if (!validYMD(+iso[1], +iso[2], +iso[3])) return null; return { d: new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3])), fmt: { type: 'iso' }, rest: iso[4] }; }
    // 15.03.26, 31.12.2025 14:30, 03/14/2026 (ay önce): saat metni aynen taşınır.
    const n = t.match(/^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})([T ]\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?)?$/i);
    if (n && (n[4].length === 4 || n[2] !== '-')) {
      const y = fullYear(n[4]), one = mdy => { const d = +n[mdy ? 3 : 1], mo = +n[mdy ? 1 : 3]; return validYMD(y, mo, d) ? { d: new Date(Date.UTC(y, mo - 1, d)), fmt: { type: 'dmy', sep: n[2], pad: n[1].length === 2 && n[3].length === 2, ...(mdy ? { mdy } : {}), ...(n[4].length === 2 ? { yy: true } : {}) }, ...(n[5] ? { rest: n[5] } : {}) } : null; };
      return n[2] === '/' ? one(order === 'mdy') || one(order !== 'mdy') : one(false);
    }
    const m = t.match(new RegExp('^' + DATE_RE_SRC + '$', 'u'));
    return m ? dateFromMatch(m) : null;
  }
  /** 03/04/2026 gibi yazılmış bir sütunun gün-ay sırası: 'mdy', 'dmy', null (ikisi de olabilir) ya da undefined (bölü işaretli tarih yok). */
  function dateOrder(values) {
    let any = false, a = 0, b = 0;
    for (const v of values) { const m = typeof v === 'string' && v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(?:\d{4}|\d{2})(?!\d)/); if (!m) continue; any = true; if (+m[1] > 12) a++; else if (+m[2] > 12) b++; }
    return !any ? undefined : a && !b ? 'dmy' : b && !a ? 'mdy' : null;
  }
  function formatDate(d, fmt) {
    const p2 = x => String(x).padStart(2, '0');
    const y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1, da = d.getUTCDate();
    if (!fmt || fmt.type === 'iso') return `${y}-${p2(mo)}-${p2(da)}`;
    if (fmt.type === 'dmy' && (fmt.mdy || fmt.yy)) { const a = fmt.mdy ? mo : da, b = fmt.mdy ? da : mo, f = x => (fmt.pad ? p2(x) : x); return `${f(a)}${fmt.sep}${f(b)}${fmt.sep}${fmt.yy ? p2(y % 100) : y}`; }
    if (fmt.type === 'dmy') return fmt.pad ? `${p2(da)}${fmt.sep}${p2(mo)}${fmt.sep}${y}` : `${da}${fmt.sep}${mo}${fmt.sep}${y}`;
    return `${da} ${(fmt.en ? MONTHS_EN : MONTHS_TR)[mo - 1]} ${y}`;
  }
  function addDays(d, n, local) { const x = new Date(d.getTime()); if (local) x.setDate(x.getDate() + n); else x.setUTCDate(x.getUTCDate() + n); return x; }

  /* ---------------- 5b. Gönderim kaydı ---------------- */
  /**
   * Yanıtı geri açarken "bu sayı ölçeklendi mi, yoksa açık mı gitti?" sorusunun cevabı tahmin edilmez: ne gönderildiği anahtara yazılır.
   * key.rec = {
   *   nums  { maskeli: "gerçek" }    ölçeklenen her sayı, gerçek yazılışının ondalığıyla ("412000.00", binlik ayırıcılıysa sonunda g)
   *   amb   { maskeli: 1 }           yuvarlanınca iki ayrı gerçek sayıya karşılık gelenler
   *   sums  { maskeliToplam: gerçek } sütun ve grup toplamları, ortalamalar (yapay zekânın en sık yazdığı hesaplar)
   *   open  { sayı: 1 } · days { maskeliGün: gerçekGün } · openDays { gün: 1 }   açık giden sayı ve tarihler
   *   ranges { "0-200bin": 1 }       üretilen aralık etiketleri
   *   cols  { "sayfa\u0001başlık": s|d|o|… }   gönderilen dosyada hangi sütun ölçeklendi (s), kaydırıldı (d), açık gitti (o)
   *   forms { "etiket\u0001önü\u0001arkası": "+90 532 …" }   etiketin o yerde durduğu değerin asıl yazılışı (etiket tektir, yazılış yerinden bulunur)
   *   at    { "sayfa\u0001B52": [etiket, asıl] }   aynı etiketi alan ama başka yazılmış hücreler (85049g/85049G, sayı 16014/metin '16014'): yerinde aynen döner
   *   heads { "etiket\u0001başlık": asıl }            o etiketin bu başlık altında en çok görülen hali: satırlar yer değiştirdiyse bu kullanılır
   *   order 'mdy' | 'dmy'            03/04/2026 biçimindeki sütunların gün-ay sırası
   *   partial                        kayıt tutmayan eski sürümün anahtarıyla başladı
   * }
   */
  const REC_MAPS = ['nums', 'amb', 'sums', 'open', 'days', 'openDays', 'ranges', 'cols', 'forms', 'at', 'heads', 'bare', 'fmts']; // bare { "AD_1": 1 }: açık giden metinde köşesiz duran etiket benzeri söz; geri açmada değere çevrilmez
  const REC_MAX = 40000, AT_MAX = 200000;
  const newRec = () => Object.assign(Object.fromEntries(REC_MAPS.map(k => [k, {}])), { v: 1 });
  const numOf = s => Number(String(s).replace('g', '')); // "1497.00g": gerçek değer binlik ayırıcıyla yazılmıştı
  const trimNum = n => Number(Number(n).toPrecision(15));
  /** Parantez, boşluk ve çizgi farkını silen aralık yazımı: "0–200 bin" = "0 - 200 bin" */
  const rangeKey = s => foldText(s).replace(/\s+/g, '').replace(/[‐-―−]/g, '-');
  // Etiketin çevresi: aynı hücre ya da cümle içinde iki yandaki en çok 16 harf. Hücre, satır ve tırnak sınırında kesilir (boşluksuz ; ve , hücre ayırıcıdır).
  const CTX_CUT = /[\t\r\n|"]|[;,](?!\s)/, ctxBefore = s => { const x = s.slice(-16).split(CTX_CUT).pop(); return s.length > 16 && x.length === 16 ? x : x.trimStart(); }, ctxAfter = s => { const x = s.slice(0, 16).split(CTX_CUT)[0]; return s.length > 16 && x.length === 16 ? x : x.trimEnd(); };
  const formKey = (tok, before, after) => tok + '\u0001' + ctxBefore(before) + '\u0001' + ctxAfter(after);
  const TYPED = '\u0002'; // hücre sayı ya da tarihti: dosyada türü, metinde yazılışı döner
  function recorder(led) {
    const rec = newRec(), count = {}, seen = new Map(), varied = new Set();
    const put = (m, k, v = 1) => { if (rec[m][k] !== undefined) return; count[m] = (count[m] || 0) + 1; if (count[m] > REC_MAX) { rec.more = true; return; } rec[m][k] = v; };
    return {
      rec,
      num(real, masked, decimals, grouped) {
        const k = canonNum(masked), s = (decimals ? Math.abs(real).toFixed(decimals) : String(trimNum(Math.abs(real)))) + (grouped && Math.abs(real) >= 1000 ? 'g' : '');
        if (rec.nums[k] !== undefined && numOf(rec.nums[k]) !== numOf(s)) put('amb', k); else put('nums', k, s);
      },
      sum(masked, real) { if (masked && isFinite(masked)) put('sums', canonNum(masked), trimNum(Math.abs(real))); },
      open(n) { put('open', canonNum(n)); },
      day(masked, real) { put('days', masked, real); },
      openDay(d) { put('openDays', d); },
      range(label) { put('ranges', rangeKey(label)); for (const a of amountsIn(label).list) for (const r of a.rs) put('open', canonNum(r.n)); },
      /** Açık giden metindeki bütün sayılar ve tarihler */
      text(str) {
        if (!/\d/.test(str)) return;
        if (/^[1-9]\d{0,5}$/.test(str)) { put('open', canonNum(+str)); return; } // düz tam sayı hücresi: başka okuması yok
        const days = datesIn(str);
        if (/_\d/.test(str)) for (const m of String(str).matchAll(BARE_TOKEN)) put('bare', m[1]);
        const A = amountsIn(str, [], undefined, days); for (const a of A.list) for (const r of a.rs) put('open', canonNum(r.n));
        for (const d of days) for (const x of d.days) put('openDays', x);
      },
      parts(ps) { for (const p of ps) if (typeof p === 'string') try { this.text(p); } catch { rec.more = true; } this.forms(ps); }, // okunamayan açık metin kaydı eksik bırakır, maskelemeyi durdurmaz
      /** Aynı etiketin farklı yazılışları: "Ara: [TEL_1]" yerinde "+90 532 …" yazıyordu. Aynı yerde iki yazılış görülürse hangisi olduğu bilinemez, kaydedilmez. */
      forms(ps) {
        if (!led) return;
        ps.forEach((p, i) => {
          if (!p.t) return; const e = led.byToken(p.t); if (!e || e.txt) return;
          const other = p.v !== e.value, k = ps.length === 1 ? p.t + '\u0001\u0001' : formKey(p.t, ps.slice(Math.max(0, i - 8), i).map(partToText).join(''), ps.slice(i + 1, i + 9).map(partToText).join('')), v = other ? (p.typed ? TYPED : '') + p.v : null;
          if (other) varied.add(p.t); if (!seen.has(k)) seen.set(k, v); else if (seen.get(k) !== v) seen.set(k, '');
        });
      },
      end() { for (const [k, v] of seen) if (varied.has(k.slice(0, k.indexOf('\u0001')))) put('forms', k, v === null ? 0 : v || 0); seen.clear(); return rec; },
      /** Ölçekli sütunun biçimi; aynı adlı sayfa başka biçimle yeniden maskelenirse ikisi de durur. */
      fmt(k, f) { if (f) rec.fmts[k] = rec.fmts[k] ? joinFmt(rec.fmts[k], f) : f; },
      col(sheet, header, idx, st) { const h = (header && normHeader(header)) || '#' + idx, k = sheet + '\u0001' + h; rec.cols[k] = rec.cols[k] && rec.cols[k] !== st ? '?' : st; }
    };
  }
  /** Yeni kaydı anahtarınkine işler. Aynı maskeli sayı iki ayrı gerçek değere düşüyorsa belirsiz sayılır. */
  const joinFmt = (a, b) => [...new Set(a.split(';').concat(b.split(';')))].join(';');
  const ensureRec = key => key.rec || (key.rec = Object.assign(newRec(), key.scaled.headers.length || key.dated.headers.length ? { partial: true } : {}));
  function mergeRec(key, add) {
    const r = ensureRec(key);
    for (const k in add.nums) if (r.nums[k] !== undefined && numOf(r.nums[k]) !== numOf(add.nums[k])) r.amb[k] = 1;
    for (const k in add.cols) if (r.cols[k] && r.cols[k] !== add.cols[k]) r.cols[k] = '?'; else r.cols[k] = add.cols[k];
    for (const k in add.fmts || {}) if (r.fmts && r.fmts[k] !== undefined) r.fmts[k] = joinFmt(r.fmts[k], add.fmts[k]);
    for (const k in add.forms || {}) if (r.forms[k] !== undefined && r.forms[k] !== add.forms[k]) r.forms[k] = add.forms[k] = 0;
    // Aynı sayfa yeniden maskelendiyse eski hücre kaydı geçersizdir.
    const again = new Set(Object.keys(add.at || {}).map(k => k.slice(0, k.indexOf('\u0001'))).concat(add.atSheets || []));
    if (again.size) for (const k in r.at) if (again.has(k.slice(0, k.indexOf('\u0001')))) delete r.at[k];
    for (const m of REC_MAPS) if (m !== 'cols') for (const k in add[m]) { if (!r[m]) r[m] = {}; if (r[m][k] === undefined) r[m][k] = add[m][k]; }
    if (add.order) r.order = r.order && r.order !== add.order ? 'mix' : add.order;
    for (const f of ['more', 'partial']) if (add[f]) r[f] = true;
  }

  /* Yanıttaki sayılar */
  const UNITS = 'adet kisi gun ay hafta yil saat dakika dk saniye kg ton gr gram km m m2 m² cm mm lt litre satir sayfa parca koli palet siparis fatura kayit musteri proje operasyon personel calisan arac sefer kez kat defa puan madde hucre urun depo sube magaza bolge pcs piece pieces people person day days week weeks month months year years hour hours minute minutes row rows item items unit units order orders customer customers project projects operation operations employee employees time times point points record records region regions'.split(' ');
  const UNIT_AFTER = new RegExp(`^[^\\S\\r\\n]?(?:${UNITS.filter(u => u !== 'm').join('|')})(?:l[ae]r)?(?:[iu]|s[iu])?(?![\\p{L}\\d])`, 'u');
  const CODE_PRE = /(?:^|[^\p{L}])(?:satir|no|nolu|nu|numara|numarasi|kod|kodu|madde|sayfa|sira|hat|row|line|page|number|code|id|ref|tel|telefon|faks|phone|fax|#)\s*[:.#]?\s*$/u;
  const CUES = 'topla ortalam tutar maliyet butce gider gelir ciro bakiye fark ucret fiyat maas masraf harca borc alacak odeme odedi zarar bedel kdv matrah iskonto komisyon total sum average mean cost budget amount price revenue expense differen balance salary spend spent paid'.split(' ');
  // Telefon, IBAN, IP: içlerindeki sayı kümeleri tutar değildir. Kuruşlu milyar (17.046.368.751,81) IP değildir.
  const NOT_AMOUNT = /(?<!\d)(?:(?:\+|00)[1-9]\d{0,2}[ .(-]+(?:[ ()./-]{0,2}\d){6,12}|0[ .-]?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2}|\(?5\d{2}\)?[ .-]\d{3}[ .-]\d{2}[ .-]\d{2})(?!\d)|(?<![\p{L}\d])[A-Z]{2}\d{2}(?:[ ]?\d{4})+(?:[ ]?\d{1,3})?(?!\d)|(?<![\d.])(?!\d{1,3}(?:\.\d{3}){3},\d{1,2}(?!\d))(?:\d{1,3}\.){3}\d{1,3}(?![\d.])|(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?!\d)/gu;
  const RANGE = /[-−]?\d[\d.,]*(?:\s?(?:bin|milyon|milyar|k|m|bn))?\s?[-–—]\s?[-−]?\d[\d.,]*(?:\s?(?:bin|milyon|milyar|k|m|bn)(?!\p{L}))?/giu;
  /** Bir sayı yazımının okumaları, biçimiyle: [{ n, k (ondalık), grp, dec }]. "26,813" hem 26813 hem 26,813 olabilir. */
  function readNumber(body, lang) {
    const sp = (body.match(/[ \u00a0\u2009\u202f'’]/) || [''])[0], s = body.replace(/[ \u00a0\u2009\u202f'’]/g, ''), tr = lang !== 'en';
    if (/^\d+$/.test(s)) return [{ n: Number(s), k: 0, grp: sp, dec: tr ? ',' : '.' }];
    const seps = s.match(/[.,]/g); if (!seps) return []; // okunamayan yazı sayı sayılmaz
    const last = seps[seps.length - 1], out = [];
    if (!sp && /^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/.test(s)) out.push({ n: Number(s.replace(/[.,]/g, '')), k: 0, grp: last, dec: last === '.' ? ',' : '.' });
    if (seps.filter(x => x === last).length === 1) { const i = s.lastIndexOf(last); out.push({ n: Number(s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1)), k: s.length - i - 1, grp: sp || (seps.length > 1 ? seps[0] : ''), dec: last }); }
    return out;
  }
  /** Metindeki tutar olabilecek sayılar: { list:[{ index, text, neg, rs, mult, cur, pre, post }] }. Yüzde, saat, telefon, kod ve tarih parçası girmez. */
  function amountsIn(str, skip = [], lang, days) {
    const list = [], bad = skip.slice();
    for (const m of str.matchAll(NOT_AMOUNT)) bad.push([m.index, m.index + m[0].length]);
    if (!skip.length) for (const d of days || datesIn(str)) bad.push([d.index, d.index + d.text.length]);
    // Çakışma araması: aralıklar başlangıca göre sıralı, önek en büyük bitişle ikili arama. Her sayıda bütün tarih ve
    // kod aralıklarını dolaşmak (bad.some) uzun yanıtta karesel büyüyordu: 200.000 satırlık CSV sekmeyi 20 dakika kilitledi.
    bad.sort((p, q) => p[0] - q[0]);
    const ends = []; for (let i = 0, m = -Infinity; i < bad.length; i++) ends.push(m = Math.max(m, bad[i][1]));
    const hit = (a, b) => {
      let lo = 0, hi = bad.length - 1, k = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (bad[mid][0] < b) { k = mid; lo = mid + 1; } else hi = mid - 1; }
      return k >= 0 && ends[k] > a;
    };
    const push = (a, body) => {
      let b = a + body.length; if (/^0\d/.test(body) || hit(a, b)) return;
      if (/^\d{1,3}$/.test(body) && /(?:^|\n)[^\S\n]*$/.test(str.slice(Math.max(0, a - 12), a)) && /^[.)](?=\s)/.test(str.slice(b, b + 2)) && (a < 12 ? /^[^\S\n]*$/.test(str.slice(str.lastIndexOf('\n', a - 1) + 1, a)) : true)) return; // "2. madde": sıra numarası
      const pre = str.slice(Math.max(0, a - 12), a), post = str.slice(b, b + 24), mu0 = post.match(MULT_RE), mu = mu0 && !/^\s[kmb]$/.test(mu0[0]) ? mu0 : null, // "1200 m" metredir, "4.2 M" milyon
        after = mu ? post.slice(mu[0].length) : post;
      const curP = !!curBefore(str, a), curS = !!curAfter(str, b + (mu ? mu[0].length : 0)), p1 = pre.slice(-1), q1 = post[0] || '';
      if (/[\p{L}\p{N}_]/u.test(p1) && !curP) return;
      if (/[\p{L}_]/u.test(q1) && !mu && !curS) return;
      if (/%[^\S\t\r\n]?[-−]?$/.test(pre) || /^[^\S\t\r\n]?%/.test(post) || /(?:y[uü]zde)\s$/iu.test(pre) || /^\s?(?:percent|puan|bps)/i.test(post)) return;
      if (/[\p{L}_][-/._#]$/u.test(pre) || /\p{N}[/_#:]$/u.test(pre) || /^[/_#:]\p{N}|^-\p{L}/u.test(post)) return;
      const rs = readNumber(body, lang); if (!rs.length) return;
      const mult = mu ? MULT[mu[1].toLowerCase()] : 1;
      const neg = /[-−]$/.test(pre) && !/[\p{L}\p{N}]\s?[-−]$/u.test(pre);
      list.push({ index: a, text: body, neg, mult, cur: curP || curS || !!mu, rs: rs.map(r => ({ ...r, n: trimNum(r.n * mult) })) });
    };
    for (const m of str.matchAll(NUM_RE)) push(m.index, m[0]);
    // "247.310–494.620 TL" ve "10–20 bin TL": birim iki sayının da birimidir.
    for (let i = 0; i + 1 < list.length; i++) {
      const p = list[i], q = list[i + 1], e = p.index + p.text.length; if (p.cur === q.cur || !/^[^\S\n]?[-–—][^\S\n]?[₺$€£]?$/.test(str.slice(e, q.index))) continue;
      if (q.cur && q.mult > 1 && p.rs[0].n < 1000) { p.mult = q.mult; p.rs = p.rs.map(r => ({ ...r, n: trimNum(r.n * q.mult) })); }
      const n = p.rs[0].n, m = q.rs[0].n; if (Math.min(n, m) * 1000 < Math.max(n, m)) continue;
      p.cur = q.cur = true;
    }
    return { list };
  }

  /** Geri açmanın kullandığı dizinler; kayıt değişmedikçe bir kez kurulur. */
  const CTX = new WeakMap();
  function restoreCtx(key) {
    const r = key.rec || newRec(), old = CTX.get(r); if (old && old.factor === key.factor && old.shift === key.dayShift && old.nH === key.scaled.headers.length + '|' + key.dated.headers.length) return old;
    const H = new Set(key.scaled.headers), D = new Set(key.dated.headers), byHead = new Map(), sheets = new Map();
    for (const k in r.cols) { const [s, h] = k.split('\u0001'); if (h[0] !== '#' && h[0] !== '/') { if (!byHead.has(h)) byHead.set(h, new Set()); byHead.get(h).add(r.cols[k]); if (!sheets.has(s)) sheets.set(s, new Set()); sheets.get(s).add(h); } }
    const heads = [...H].flatMap(h => foldText(h).split(/[\s_]+/)).filter(w => w.length >= 3 && !/^(?:usd|eur|gbp|try)$/.test(w));
    const dm = new Map(), my = new Set(), openDm = new Set(); let fmtOf = null;
    for (const d in r.days) { const [y, m, g] = d.split('-'), k = m + '-' + g; if (!dm.has(k)) dm.set(k, []); dm.get(k).push(d); my.add(y + '-' + m); }
    for (const d in r.openDays) openDm.add(d.slice(d.indexOf('-') + 1));
    const C = {
      rec: r, factor: key.factor, shift: key.dayShift, nH: key.scaled.headers.length + '|' + key.dated.headers.length,
      partial: !!r.partial || (!key.rec && (H.size > 0 || D.size > 0)), hasNum: H.size > 0 || Object.keys(r.nums).length > 0, hasDay: D.size > 0 || Object.keys(r.days).length > 0,
      order: r.order, dm, my, openDm, units: new Set(UNITS.filter(u => !heads.includes(u))), cue: new RegExp(`(?<!\\p{L})(?:${CUES.concat(heads.map(escLit)).join('|')})`, 'u'),
      /** Sütunun gönderildiği hali: 's' ölçeklendi, 'd' kaydırıldı, 'o' açık gitti, null bilinmiyor. */
      col(sheet, header, idx, path) {
        if (path != null && r.cols['\u0001/' + path]) return r.cols['\u0001/' + path].replace('?', '') || null;
        const h = header != null ? normHeader(header) : '', st = sheet != null && (r.cols[sheet + '\u0001' + h] || (!h && r.cols[sheet + '\u0001#' + idx]));
        if (st) return st === '?' ? null : st;
        if (!h) return null;
        const all = byHead.get(h); if (all) return all.size === 1 && !all.has('?') && !all.has('o') ? [...all][0] : null; // yeni sayfadaki "Not" sütunu, gönderilen "Not" değildir
        return H.has(h) ? 's' : D.has(h) ? 'd' : null;
      },
      /** Ölçekli sütunun olabileceği biçimler; eski anahtarda boş. Sayfası bilinmeyen başlıkta o başlığı taşıyan bütün sayfalarınki. */
      fmt(sheet, header, idx, path) {
        const F = r.fmts || {}, get = k => F[k] && F[k].split(';').map(formatOf); if (path != null && F['\u0001/' + path]) return get('\u0001/' + path);
        const h = header != null ? normHeader(header) : '', own = sheet != null && get(sheet + '\u0001' + (h || '#' + idx)); if (own) return own; if (!h) return [];
        if (!fmtOf) { fmtOf = new Map(); for (const k in F) { const b = k.slice(k.indexOf('\u0001') + 1); fmtOf.set(b, fmtOf.has(b) ? joinFmt(fmtOf.get(b), F[k]) : F[k]); } }
        return fmtOf.has(h) ? fmtOf.get(h).split(';').map(formatOf) : [];
      },
      /** Gönderilen sayfada ilk dolu başlığın sırası (0: ilk sütun) */
      headAt(sheet) { const n = r.cols[sheet + '\u0001#ilk']; return typeof n === 'number' ? n : 0; },
      /** Yapıştırılan tablonun hangi sayfadan geldiği: başlıkların hepsi tek bir sayfada varsa o sayfa. */
      sheetOf(hs) { const k = hs.map(normHeader).filter(Boolean), m = [...sheets].filter(([, set]) => k.length && k.every(h => set.has(h))); return m.length === 1 ? m[0][0] : null; },
      /** Yeni sütun eklenmiş yanıt tablosu: başlıkların en çok tuttuğu tek sayfa (en az ikisi, biri ölçekli sütun). */
      sheetLike(hs) {
        const own = this.sheetOf(hs); if (own != null) return own;
        const k = [...new Set(hs.map(normHeader).filter(Boolean))], m = [...sheets].map(([s, set]) => [s, k.filter(h => set.has(h))]).filter(([s, l]) => l.length > 1 && l.some(h => r.cols[s + '\u0001' + h] === 's')).sort((a, b) => b[1].length - a[1].length);
        return m.length && (m.length === 1 || m[0][1].length > m[1][1].length) ? m[0][0] : null;
      },
      near: (() => { let S1 = null; const get = () => S1 || (S1 = { m: sorted([r.nums, r.sums]), o: sorted([r.open]) }); return (w, n, tol) => { const a = get()[w]; let lo = 0, hi = a.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid] < n - tol) lo = mid + 1; else hi = mid; } return lo < a.length && a[lo] <= n + tol ? a[lo] : null; }; })(),
      /** Gönderilen ölçekli sütunların en büyük toplamları: pay bunlara bölünmüştür. */
      tops: (() => { let T = null; return () => T || (T = Object.keys(r.sums).map(Number).sort((a, b) => b - a).slice(0, 12)); })(),
      reals: (() => { let Q = null; return k => (Q || (Q = new Set(Object.values(r.nums).map(v => canonNum(numOf(v)))))).has(k); })(),
      pair: (() => { let P = null, Z = null; const look = k => {
        if (!P) { P = new Map(); const e = Object.entries(r.nums); if (e.length <= 300) for (let i = 0; i < e.length; i++) for (let j = i + 1; j < e.length; j++) { const a = +e[i][0], b = +e[j][0], x = numOf(e[i][1]), y = numOf(e[j][1]); P.set(canonNum(trimNum(a + b)), x + y); if (a !== b && !P.has(canonNum(a - b))) P.set(canonNum(a - b), Math.abs(x - y)); } }
        return P.get(k); };
      // Yuvarlanmış ikili toplam (26.812,525 → 26.813); değer çoksa rastlantı olur, aranmaz.
      look.near = (n, tol) => { look(''); if (P.size > 4000) return undefined; Z = Z || [...P.keys()].map(Number); const k = Z.find(x => Math.abs(x - n) <= tol); return k === undefined ? undefined : P.get(canonNum(k)); };
      return look; })()
    };
    CTX.set(r, C); return C;
  }
  const sorted = os => { const a = []; for (const o of os) for (const k in o) a.push(+k); return a.sort((x, y) => x - y); };
  const sigDigits = t => t.replace(/[^\d.,]/g, '').replace(/[.,]/g, '').replace(/^0+/, '').length;

  /**
   * Yanıttaki tek sayının ne olduğuna karar verir. pl: { st (sütunun hali), cue (çevresi tutar diyor), unit (adet, satır…), lang }
   * Dönüş: { r (seçilen okuma), real (biliniyorsa gerçek değer), on, unsure }. unsure: kullanıcıya gösterilir, seçim ona kalır.
   */
  function judgeNumber(a, C, pl) {
    const j = judgeOne(a, C, pl);
    // Sessiz kalmanın tek hakkı açık gönderilmiş sayınındır: ne olduğu bilinmeyen yerde bırakılan sayı listelenir.
    // ask: true → sütunun tamamı · 'each' → yalnız tutar olabilecek büyüklükteki, açık gönderilmemiş sayı
    const n = j.r.n; return pl.ask && !j.on && !j.unsure && (pl.ask === true || (!C.rec.open[canonNum(n)] && (n >= 100 || (n > 1 && !Number.isInteger(n))))) ? { ...j, unsure: true } : j;
  }
  /**
   * Ölçekli sütundaki sayı: okunuşu ve gerçek değeri sütunun biçiminden gelir, başka sütunun kaydından değil.
   * Dönüş: karar, ya da { rs } (yalnız okunuş belli), ya da null (sütunun biçimi bilinmiyor). guess: iki okunuş da olabilir, söylenir.
   */
  function judgeColumn(a, C, pl) {
    const R = C.rec, F = pl.fmt || [], seps = new Set(F.map(f => f.dec)), sep = pl.sep || (seps.size === 1 ? F[0].dec : '');
    let rs = a.rs, guess = false; const has = r => R.nums[canonNum(r.n)] !== undefined;
    if (rs.length > 1) {
      const own = sep && rs.find(r => r.dec === sep), other = own && rs.find(r => r !== own);
      if (own && (has(own) || R.more || !has(other))) rs = [own]; else if (own) { rs = [other]; guess = true; } // yanıt ayraçları değiştirmiş olabilir
      else if (rs.filter(has).length === 1 && !R.more) rs = rs.filter(has); else if (rs.some(has) || R.more) guess = true;
    }
    const r = rs[0], rec = has(r) ? R.nums[canonNum(r.n)] : null, hit = rec !== null ? numOf(rec) : null, sum = R.sums[canonNum(r.n)];
    if (rs.length === 1 && F.length && (hit !== null || R.more)) {
      const n1 = trimNum(r.n / a.mult), h1 = hit === null || R.amb[canonNum(r.n)] ? null : trimNum(hit / a.mult); // kayıttaki değer bu sütuna uyuyorsa odur
      const fits = f => h1 !== null && h1 <= f.max && decimalsOf(h1) <= f.d && Math.abs(h1 * C.factor - n1) <= 0.5 * 10 ** -(a.num ? f.d : r.k) * (1 + 1e-6) + n1 * 1e-14;
      const cs = F.map(f => [f.old && fits(f) ? h1 : unscale(n1, r.k, f, C.factor, !a.num), f]).filter(x => x[0] !== null), vals = [...new Set(cs.map(x => x[0]))];
      if (vals.length) {
        const c = vals.includes(hit === null ? hit : trimNum(hit / a.mult)) ? trimNum(hit / a.mult) : vals[0], f = cs.find(x => x[0] === c)[1], real = trimNum(c * a.mult), same = hit === real;
        const dec = f.same ? f.d : same ? (rec.replace('g', '').split('.')[1] || '').length : 0;
        const ort = hit === null && sum !== undefined && sum !== real; // aynı maskeli sayı sütunun ortalaması da olabilir
        const wide = f.old && !(same && !R.amb[canonNum(r.n)]) && !a.num && 10 ** -r.k > C.factor * 10 ** -f.d * (1 + 1e-9); // bu sayıda yeterli hane yok: iki gerçek değer aynı maskeli sayıya iner
        return { r, real, dec, grouped: f.grp === '1' || (f.grp !== '0' && /g$/.test(rec || '')), on: true, unsure: guess || vals.length > 1 || wide || ort };
      }
    }
    // Eski anahtar, 40.000'den çok sayı: kayıttaki değer başka sütunun olabilir
    if (hit !== null && !F.length && R.more && Math.abs(roundest(r.n / C.factor, r.k, C.factor).n - hit) > 1e-9) guess = true;
    return { rs, guess };
  }
  function judgeOne(a, C, pl) {
    if (pl.st === 's' && !pl.derived) {
      const k = judgeColumn(a, C, pl); if (!k.rs) return k;
      const j = judgeRead({ ...a, rs: k.rs }, C, pl); return k.guess && !j.unsure ? { ...j, unsure: true } : j;
    }
    const j = judgeRead(a, C, pl);
    // Sütunu bilinmeyen "83,370": iki okunuş da gönderilmiş sayıysa ya da kayıt eksikse hangisi olduğu tahmindir, söylenir
    const n = a.rs.length > 1 ? a.rs.filter(r => C.rec.nums[canonNum(r.n)] !== undefined).length : 0;
    return j.on && !pl.derived && (n > 1 || (n && C.rec.more)) ? { ...j, unsure: true } : j;
  }
  function judgeRead(a, C, pl) {
    const R = C.rec, tr = pl.lang !== 'en', st = pl.st, amount = a.cur || (pl.cue && !pl.unit);
    const key = r => canonNum(r.n), hitN = a.rs.find(r => R.nums[key(r)] !== undefined), hitO = a.rs.find(r => R.open[key(r)]);
    // "26,813": kayıtta eşleşen okuma, yoksa para birimi varsa binlik, "1,076 milyon" ise ondalık, yoksa dilin alışkanlığı.
    const two = a.rs.length > 1, dflt = !two ? a.rs[0] : a.mult > 1 ? a.rs[1] : amount || st === 's' ? a.rs[0] : a.rs[0].grp === (tr ? '.' : ',') ? a.rs[0] : a.rs[1];
    const exact = hitN && { r: hitN, real: numOf(R.nums[key(hitN)]), grouped: /g$/.test(R.nums[key(hitN)]), dec: (R.nums[key(hitN)].replace('g', '').split('.')[1] || '').length, unsure: !!R.amb[key(hitN)] };
    if (st === 's' && pl.derived) return exact && !exact.unsure ? { ...exact, on: true } : { r: dflt, on: true, unsure: false }; // ölçekli sütundan hesaplanmış sütun
    // Ölçekli sütunda yuvarlanmış toplam ("104.016", kayıtta 104015,95): katsayıya bölmek yerine bilinen gerçek toplam yazılır.
    if (st === 's' && !exact && !hitO && dflt.n >= 1000 && sigDigits(a.text) >= 4) { const m = C.near('m', dflt.n, 0.5 * 10 ** -dflt.k * a.mult * 1.0001); if (m != null) return { r: dflt, real: R.nums[canonNum(m)] !== undefined ? numOf(R.nums[canonNum(m)]) : R.sums[canonNum(m)], round: true, on: true, unsure: false }; }
    if (st === 's' && !exact && R.sums[key(dflt)] !== undefined) return { r: dflt, real: R.sums[key(dflt)], round: true, on: true, unsure: false }; // 12 haneyi aşan toplam (milyarlar) yakınlıkla bulunamaz
    if (st === 's') return exact ? { ...exact, on: true } : hitO ? { r: hitO, on: false, unsure: hitO.n >= 100 } : { r: dflt, on: true, unsure: false }; // ölçekli sütunda açık gitmiş bir sayının aynısı: yapay zekânın toplamı da olabilir
    if (st === 'o') return exact && !hitO ? { ...exact, on: false, unsure: true } : { r: hitO || dflt, on: false, unsure: false };
    const year = r => a.mult === 1 && /^(?:19|20)\d{2}$/.test(a.text) && !a.cur, small = r => r.n < 100 && Number.isInteger(r.n) && !a.cur;
    if (exact && hitO) return pl.sentOpen ? { r: hitO, on: false, unsure: false } : { ...exact, on: amount, unsure: true };
    if (exact) {
      if ((small(exact.r) && !pl.cue) || (pl.unit && !a.cur)) return { ...exact, on: false, unsure: true };
      return { ...exact, on: true, unsure: exact.unsure || year(exact.r) || (exact.r.n < 1000 && Number.isInteger(exact.r.n) && !amount) };
    }
    if (hitO) return { r: hitO, on: false, unsure: false };
    const quiet = (pl.unit && !a.cur) || (year(dflt) && !pl.cue);
    if (quiet) return { r: dflt, on: false, unsure: false };
    if (year(dflt)) return { r: dflt, on: false, unsure: true };
    // Gönderilen sayılardan yapılmış hesap ya da yuvarlama mı?
    for (const r of [dflt, ...a.rs.filter(x => x !== dflt)]) {
      const s = R.sums[key(r)] !== undefined ? R.sums[key(r)] : C.pair(key(r));
      if (s !== undefined && (r.n >= 1000 || r.k || amount)) return { r, real: s, on: true, unsure: false };
      const tol = 0.5 * 10 ** -r.k * a.mult * 1.0001, m = sigDigits(a.text) >= 3 ? C.near('m', r.n, tol) : null, o = sigDigits(a.text) >= 3 ? C.near('o', r.n, tol) : null;
      if (o != null && m == null && r.n >= 1000) return { r, on: false, unsure: false };
      if (m != null && r.n >= 1000) return { r, real: R.nums[canonNum(m)] !== undefined ? numOf(R.nums[canonNum(m)]) : R.sums[canonNum(m)], round: true, on: true, unsure: !amount || o != null };
    }
    const two2 = sigDigits(a.text) >= 4 ? C.pair.near(dflt.n, 0.5 * 10 ** -dflt.k * a.mult * 1.0001) : undefined; if (two2 !== undefined && dflt.n >= 1000) return { r: dflt, real: two2, round: true, on: true, unsure: !amount };
    if (C.reals(key(dflt))) return { r: dflt, on: false, unsure: true }; // gerçek bir değerin aynısı: dosyada zaten açık hali duruyor olabilir
    if (small(dflt)) return { r: dflt, on: false, unsure: !!pl.cue };
    if (dflt.n < 100 && !amount) return { r: dflt, on: false, unsure: false };
    return { r: dflt, on: amount || C.partial, unsure: true };
  }
  /** Kararı gerçek değere çevirir: { n, k }. Kayıttaki değer biliniyorsa birebir, değilse katsayıya bölünüp yuvarlama payındaki en yuvarlak sayı. */
  function realNumber(j, mult, factor) {
    if (j.real !== undefined && !j.round && j.dec !== undefined) { const x = trimNum(j.real / mult); return { n: x, k: Math.min(6, Math.max(decimalsOf(x), mult === 1 ? j.dec : 0)) }; }
    return roundest(j.real !== undefined ? j.real / mult : j.r.n / mult / factor, j.r.k, factor);
  }
  /** Sayının çevresi: para ipucu (tutar, toplam, ölçeklenen sütunun adı) ve adet, satır no gibi tutar olmadığını gösteren birim. */
  function around(str, a, C) {
    const f = foldText(str.slice(Math.max(0, a.index - 48), a.index)), g = foldText(str.slice(a.index + a.text.length, a.index + a.text.length + 24));
    const w = /^\s?\p{L}+\s+bas(?:i|ina)(?!\p{L})/u.test(g) ? '' : (g.match(/^\s?([\p{L}²]+\d?)/u) || [, ''])[1], unit = [...C.units].some(u => w === u || (w.startsWith(u) && SFX.test(w.slice(u.length))));
    const near = f.split(/[.;!?\n\t|]\s|[\n\t|]/).pop();
    return { unit: unit || CODE_PRE.test(f), cue: C.cue.test(near) || C.cue.test((g.match(/^[^.;!?\n\t|]{0,20}/) || [''])[0]) };
  }

  /* Yanıttaki tarihler */
  const MON_FULL = [...MONTHS_TR, ...MONTHS_EN].map(foldText).join('|'), DASH = '[-–—]', YR = '(\\d{4})', DD = '(\\d{1,2})', NB = '(?<![\\p{L}\\p{N}.,/-])', NA = '(?![\\p{L}\\p{N}])';
  const DATE_FORMS = [
    [new RegExp(`${NB}${DD}(\\s?${DASH}\\s?)${DD}\\s+(${MON_SRC})\\.?,?\\s+${YR}${NA}`, 'gu'), m => ({ kind: 'dd', tr: true, a: [+m[5], MON.get(m[4]), +m[1]], b: [+m[5], MON.get(m[4]), +m[3]], sep: 2, mon: 4 })],
    [new RegExp(`${NB}(${MON_SRC})\\.?\\s+${DD}(\\s?${DASH}\\s?)${DD},?\\s+${YR}${NA}`, 'gu'), m => ({ kind: 'dd', a: [+m[5], MON.get(m[1]), +m[2]], b: [+m[5], MON.get(m[1]), +m[4]], sep: 3, mon: 1 })],
    [new RegExp(`${NB}${DD}\\s+(${MON_SRC})(\\s?${DASH}\\s?)${DD}\\s+(${MON_SRC})\\.?,?\\s+${YR}${NA}`, 'gu'), m => ({ kind: 'dd', tr: true, a: [+m[6], MON.get(m[2]), +m[1]], b: [+m[6], MON.get(m[5]), +m[4]], sep: 3, mon: 2 })],
    [new RegExp(`${NB}(${MON_SRC})\\.?\\s+${DD}(\\s?${DASH}\\s?)(${MON_SRC})\\.?\\s+${DD},?\\s+${YR}${NA}`, 'gu'), m => ({ kind: 'dd', a: [+m[6], MON.get(m[1]), +m[2]], b: [+m[6], MON.get(m[4]), +m[5]], sep: 3, mon: 1 })],
    [new RegExp(DATE_ANY.source, 'gu'), m => (m[1] ? { kind: 'num', g: [1, 3, 4], c: [[+m[1], +m[3], +m[4]]] }
      : m[5] ? { kind: 'num', g: [8, 7, 5], yy: m[8].length === 2, c: [[fullYear(m[8]), +m[7], +m[5]]].concat(m[6].trim() === '/' ? [[fullYear(m[8]), +m[5], +m[7]]] : []) }
      : m[9] ? { kind: 'name', g: [11, 10, 9], yy: m[11].length === 2, c: [[fullYear(m[11]), MON.get(m[10]), +m[9]]] } : { kind: 'name', g: [14, 12, 13], c: [[+m[14], MON.get(m[12]), +m[13]]] })],
    [new RegExp(`${NB}${DD}\\s+(${MON_FULL})(?!\\p{L})`, 'gu'), m => ({ kind: 'dm', g: [0, 2, 1], c: [[0, MON.get(m[2]), +m[1]]] })],
    [new RegExp(`(?<!\\p{L})(${MON_FULL})\\s+${DD}(?:st|nd|rd|th)?(?![\\d\\p{L}]|[.,]\\d)`, 'gu'), m => ({ kind: 'dm', g: [0, 1, 2], c: [[0, MON.get(m[1]), +m[2]]] })],
    [new RegExp(`(?<!\\p{L})(${MON_FULL})\\s+${YR}(?!\\d)`, 'gu'), m => ({ kind: 'my', my: m[2] + '-' + MON.get(m[1]) })]
  ];
  const ymdDate = ([y, m, d]) => (validYMD(y, m, d) ? new Date(Date.UTC(y, m - 1, d)) : null);
  const ymdOf = d => [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
  /** Ay adını yanıttaki dilde, uzunlukta ve harf büyüklüğünde yazar: "Haz" → "Mar", "JUNE" → "MARCH" */
  function monthLike(word, mo, lang) {
    const f = foldText(word), inTr = MONTHS_TR.some(x => foldText(x) === f || foldText(x).slice(0, 3) === f), inEn = MONTHS_EN.some(x => foldText(x) === f || foldText(x).slice(0, 3) === f) || f === 'sept';
    const en = inEn && (!inTr || lang === 'en'), full = (en ? MONTHS_EN : MONTHS_TR)[mo - 1], isFull = (en ? MONTHS_EN : MONTHS_TR).some(x => foldText(x) === f), w = isFull ? full : full.slice(0, 3), loc = en ? 'en' : 'tr';
    return word.length > 1 && word === word.toLocaleUpperCase(loc) ? w.toLocaleUpperCase(loc) : word[0] === word[0].toLocaleLowerCase(loc) ? w.toLocaleLowerCase(loc) : w;
  }
  /** Metindeki tarihler ve geri kaydırılmış halleri: [{ index, text, to, on, unsure, stuck }]. stuck: gün bilgisi yok, çevrilemez. */
  function shiftDates(str, C, pl) {
    // Dolu aralıklar: önceki biçimlerden gelenler (occ, sıralı) ve bu biçimin eşleşmeleri (cur, artan sırada). Her tarihte
    // bütün listeyi dolaşmak (out.some) uzun yanıtta karesel büyüyordu: 200.000 satırlık CSV sekmeyi 20 dakika kilitledi.
    const f = foldText(str), out = [], R = C.rec;
    let occ = [], cur = [];
    const over = (arr, a, b) => { let lo = 0, hi = arr.length - 1, k = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid][0] < b) { k = mid; lo = mid + 1; } else hi = mid - 1; } return k >= 0 && arr[k][1] > a; };
    const free = (a, b) => !over(occ, a, b) && !over(cur, a, b);
    const add = o => { out.push(o); cur.push([o.index, o.index + o.text.length]); };
    const flush = () => { if (!cur.length) return; const m = []; let i = 0, j = 0; while (i < occ.length || j < cur.length) m.push(j >= cur.length || (i < occ.length && occ[i][0] < cur[j][0]) ? occ[i++] : cur[j++]); occ = m; cur = []; };
    const back = ymd => { const k = dayKey(...ymd), d = ymdDate(ymd); if (!d) return null; return R.days[k] ? R.days[k].split('-').map(Number) : ymdOf(addDays(d, -C.shift)); };
    const known = ymd => { const k = dayKey(...ymd); return R.days[k] ? (R.openDays[k] ? 'both' : 'masked') : R.openDays[k] ? 'open' : null; };
    const rule = ks => {
      if (pl.st === 'd') return ks.every(k => k === 'open') ? { on: false } : { on: true };
      if (pl.st === 'o') return { on: ks.includes('masked'), unsure: ks.includes('masked') };
      if (ks.every(k => k === 'open' || (pl.sentOpen && k === 'both'))) return { on: false };
      return { on: true, unsure: !ks.every(k => k === 'masked') };
    };
    for (const [re, fn] of DATE_FORMS) for (const m of (flush(), f.matchAll(re))) {
      const a = m.index, b = a + m[0].length; if (!free(a, b)) continue;
      const x = fn(m), text = str.slice(a, b);
      if (x.kind === 'my') { if (C.my.has(x.my) && pl.st !== 'o') add({ index: a, text, to: text, on: false, unsure: true, stuck: true }); continue; }
      // Grupların metindeki yeri: ay adı ve sayılar yerinde değiştirilir, ayraçlar ve ekler aynen kalır.
      const at = []; { let o = 0; for (let i = 1; i < m.length; i++) { if (m[i] === undefined) { at.push(null); continue; } const p = m[0].indexOf(m[i], o); at.push([p, p + m[i].length]); o = p + (i === 6 && x.kind === 'num' ? m[i].length : m[i].length); } }
      const orig = i => text.slice(...at[i - 1]);
      if (x.kind === 'dd') {
        const A = back(x.a), B = back(x.b); if (!A || !B) continue;
        const mon = n => monthLike(orig(x.mon), n, pl.lang), sep = orig(x.sep), wide = / /.test(sep) ? sep : ` ${sep} `, same = A[0] === B[0] && A[1] === B[1];
        const one = (d, y) => (x.tr ? `${d[2]} ${mon(d[1])}${y ? ' ' + d[0] : ''}` : `${mon(d[1])} ${d[2]}${y ? ', ' + d[0] : ''}`);
        const to = same ? (x.tr ? `${A[2]}${sep}${one(B, 1)}` : `${mon(A[1])} ${A[2]}${sep}${B[2]}, ${B[0]}`) : one(A, A[0] !== B[0]) + wide + one(B, 1);
        add({ index: a, text, to, ...rule([known(x.a), known(x.b)]) }); continue;
      }
      let c = x.c;
      if (x.kind === 'dm') {
        const k = x.c[0][1] + '-' + x.c[0][2], hit = C.dm.get(k), ys = new Set([...C.my].map(s => s.split('-')[0]));
        if (!hit && C.openDm.has(k)) continue;
        if (!C.hasDay || (!hit && !Object.keys(R.days).length)) continue;
        if (hit && hit.length === 1) c = [hit[0].split('-').map(Number)];
        else if (!hit && ys.size === 1) c = [[+[...ys][0], x.c[0][1], x.c[0][2]]];
        else { add({ index: a, text, to: text, on: false, unsure: true, stuck: true }); continue; }
      }
      c = c.filter(d => ymdDate(d)); if (!c.length) continue;
      const two = c.length > 1 && dayKey(...c[0]) !== dayKey(...c[1]), pick = c.find(d => known(d) === 'masked') || c.find(d => known(d)) || (two && (C.order === 'mdy' || (C.order !== 'dmy' && pl.lang === 'en')) ? c[1] : c[0]);
      const k = known(pick); if (x.yy && !k && pl.st !== 'd') continue; // "1.2.34" sürüm numarası da olabilir
      const to = back(pick), swap = x.kind === 'num' && pick === x.c[1], g = swap ? [x.g[0], x.g[2], x.g[1]] : x.g, p2 = (n, i) => (orig(i).length === 2 ? String(n).padStart(2, '0') : String(n));
      const ed = []; if (g[0]) ed.push([g[0], x.yy ? String(to[0]).slice(-2) : String(to[0])]);
      ed.push([g[1], x.kind === 'num' ? p2(to[1], g[1]) : monthLike(orig(g[1]), to[1], pl.lang)], [g[2], x.kind === 'num' ? p2(to[2], g[2]) : String(to[2])]);
      let s = text; for (const [i, v] of ed.sort((p, q) => at[q[0] - 1][0] - at[p[0] - 1][0])) s = s.slice(0, at[i - 1][0]) + v + s.slice(at[i - 1][1]);
      const ru = rule([k]); if (two && !k) ru.unsure = true;
      add({ index: a, text, to: s, ...ru });
    }
    return out.sort((p, q) => p.index - q.index);
  }

  /* ---------------- 6. Tablo maskeleme ---------------- */
  /**
   * book: { sheets:[{ name, rows: string[][], raw?: any[][] }] }  (raw: Excel'deki ham sayı/tarih)
   * cfg: {
   *   sheets:[{ hdr, include, cols:{ [sütun]: { action, label, groups } }, cells:['r,c'], holes:['r,c'], open:[sütun] }],
   *   open: kullanıcının bütünüyle açık bıraktığı sütunlar; başka sütunda gizlenen değer orada geçse de etiketlenmez, sızıntı sayılmaz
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
    for (const sh of book.sheets) for (const row of sh.rows) for (const v of row) if (v) reserve(reserved, v);
    const led = makeLedger(key, reserved, lang);
    const stats = { hidden: 0, spread: 0, auto: 0, scaled: 0, bucketed: 0, dated: 0, grouped: 0, dropped: [], sheetsNoMask: [], headersOpen: [], cells: 0, rows: 0 };
    const log = recorder(led), keyUpdates = { scaled: [], dated: [], sheetNames: {}, rec: log.rec };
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
        const t = cellText(v); if (!sel || !t || holes.has(k) || (!cells.has(k) && isTotal(t))) return;
        const raw = x.rawAt(r, c), own = clean(t), id = typeof raw === 'number' ? own + '\u0001' + raw : own; // aynı görünen iki ham sayı ayrı aranır
        if (pool.has(id) || excluded.has('V|' + own)) return;
        pool.set(id, { v: normValue(t), raw, at: isHead ? null : [x, c], label: LB.head });
      }));
      return x;
    });
    for (const m of manualItems(cfg.manual, excluded, lang)) pool.set(clean(m.v), m);
    if (prop) for (const m of knownItems(Object.values(key.entries), excluded)) if (!pool.has(clean(m.v))) pool.set(clean(m.v), m);
    const checkFinder = makeFinder([...pool.values()], lang), finder = prop ? checkFinder : makeFinder([...pool.values()].filter(p => p.force), lang);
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
    // Ekranda aynı görünen iki ayrı sayı (0,4 ve 0,396; ikisi de "0") aynı etiketi alırsa geri açınca biri ötekinin değerine dönerdi.
    const rawKey = (t, raw) => { const k = 'V|' + clean(t), e = typeof raw === 'number' ? led.find(k) : null; return e && e.n != null && e.n !== raw ? k + '\u0001' + raw : k; };
    const outer = (t, v) => { const s = typeof v === 'string' ? v.match(/^([ \u00a0]*)[\s\S]*?([ \u00a0]*)$/) : null; return s && s[0].trim() === t ? [s[1], s[2]] : ['', '']; }; // satır başı girintisi ("   Tarım") kalem düzeyini anlatır, korunur
    const tagCell = (label, t, raw, time, v) => { const e = led.get(label, t, time ? 'V|' + clean(t) : rawKey(t, raw), time ? { n: time.n } : rawProps(raw)); if (excluded.has(e.key) || excluded.has('V|' + clean(t))) return null; stats.hidden++; const [a, z] = outer(t, v); return { p: [a, { t: e.token, v: t }, z].filter(p => p !== '') }; };

    // 1. tur: seçili sütun ve hücreler
    const bol = Object.keys((key.rec || {}).nums || {}).length + sheetsIn.reduce((n, x) => n + Object.values(x.sc.cols).filter(c => c.action === 'scale').length * x.sh.rows.length, 0) > REC_MAX;
    for (const x of sheetsIn) {
      const { si, sh, sc, cells, holes, head } = x;
      const steps = {}, more = {}, order = {}, pct = {}, dil = {}, bic = {};
      const numAt = (r, c, t) => { const raw = x.rawAt(r, c), p = parseNumber(typeof raw === 'number' ? raw : t, dil[c]); return p && typeof raw === 'number' && isPct(t) ? { ...p, n: trimNum(p.n * 100), pct: true } : p && isPct(t) ? { ...p, pct: true } : p; };
      for (const c in sc.cols) {
        const a = sc.cols[c].action, body = fn => sh.rows.forEach((row, r) => { if (!(sc.hdr && r === 0)) fn(row[c], r); });
        if (a === 'bucket' || a === 'scale') { const vs = []; body((v, r) => { if (typeof x.rawAt(r, c) !== 'number') vs.push(cellText(v)); }); dil[c] = columnLang(vs, lang); }
        if (a === 'bucket') { let mx = 0; body((v, r) => { const p = numAt(r, c, v); if (p) { mx = Math.max(mx, Math.abs(p.n)); pct[c] = pct[c] !== false && !!p.pct; } }); steps[c] = niceStep(mx / 8); }
        if (a === 'scale') { const l = []; body((v, r) => { const raw = x.rawAt(r, c), t = cellText(v); if (!t) return; const p = typeof raw !== 'number' && /^0\d+$/.test(t) ? null : parseNumber(typeof raw === 'number' ? raw : t, dil[c]); if (p) l.push({ p, pct: typeof raw !== 'number' && isPct(t) }); }); bic[c] = l.length ? columnFormat(l, bol) : ''; }
        if (a === 'scale') { const m = new Map(); body((v, r) => { const p = typeof x.rawAt(r, c) === 'number' ? null : parseNumber(cellText(v), dil[c]); if (!p) return; const k = canonNum(scaleText(p, key.factor).n * multOf(p.style)), n = p.n * multOf(p.style); if (m.has(k) && m.get(k) !== n) more[c] = true; m.set(k, n); }); }
        if (a === 'date') { const o = sc.cols[c].order || dateOrder(sh.rows.slice(sc.hdr ? 1 : 0).map(row => row[c])); if (o !== undefined) { order[c] = o || 'dmy'; log.rec.order = log.rec.order && log.rec.order !== order[c] ? 'mix' : order[c]; } }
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
          if (rule && rule.action === 'tag' && !cells.has(k) && isTotal(t)) return; // "Toplam" satırı müşteri kodu değildir
          if (rule) {
            const label = labelFor(x, c);
            if (rule.action === 'drop') return;
            if (rule.action === 'scale') {
              const p = typeof raw !== 'number' && /^0\d+$/.test(t) ? null : parseNumber(typeof raw === 'number' ? raw : t, dil[c]); // "0700" tutar değil saat ya da koddur: ölçeklenirse baştaki sıfır geri gelmez
              const y = p && p.style ? scaleText(p, key.factor, more[c], bic[c] && formatOf(bic[c])) : null;
              // "4SRB", "2a" (dipnot): geri açarken sayı olarak tanınmayacak yazı ölçeklenmez, etiketlenir. Yoksa yanıtta sessizce yanlış değer kalıyordu.
              if (p && (!y || isPct(t) || amountsIn(y.text, [], lang).list.length)) {
                const mu = multOf(p.style), n = y ? y.n : scaleNumber(p, key.factor);
                o = { p: [{ x: y ? y.text : n, v: t, k: 's' }], n: [n * mu, p.n * mu] }; stats.scaled++; log.num(p.n * mu, n * mu, mu === 1 ? p.decimals : 0, !!(p.style && p.style.grp));
              }
            } else if (rule.action === 'bucket') {
              const p = numAt(r, c, t);
              if (p) { const lab = bucketLabel(p.n, steps[c], lang, pct[c]); o = { p: [{ x: lab, v: t, k: 'b' }] }; stats.bucketed++; log.range(lab); }
            } else if (rule.action === 'date') {
              const p = parseDate(raw instanceof Date ? raw : t, order[c]);
              if (p) { const d2 = addDays(p.d, key.dayShift, p.local), dk = d => (p.local ? dayKey(d.getFullYear(), d.getMonth() + 1, d.getDate()) : dayKey(...ymdOf(d))); o = { p: [{ x: p.fmt === null ? d2 : formatDate(d2, p.fmt) + (p.rest || ''), v: t, k: 'd' }] }; stats.dated++; log.day(dk(d2), dk(p.d)); }
            } else if (rule.action === 'group') {
              const g = rule.groups && rule.groups[clean(t)];
              if (g) { o = { p: [{ x: g, v: t, k: 'g' }] }; stats.grouped++; }
            }
            if (!o) o = tagCell(label, t, raw, (sh.times || {})[k], v); // tag, ya da dönüştürülemeyen değer
          } else if (cells.has(k)) o = tagCell(labelFor(x, c), t, raw, (sh.times || {})[k], v);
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
      scaledSums(log, sc, out, sh);
      outSheets.push({ si, x, name: sh.name, sc, out, dropped, changed, bic });
    }

    // 2. tur: seçilen değerler başka hücrelerde (metin, sayı ya da tarih olarak) geçiyorsa onları da gizle; istenirse kişisel veri tespiti
    const replace = (str, ms) => {
      const o = []; let last = 0;
      for (const m of ms) {
        const p = tagsFor(led, m, excluded, str); if (!p) continue; if (m.belki || m.bag) belki.push(m.bag ? { text: m.text, ayni: true } : { text: m.text });
        if (m.index > last) o.push(str.slice(last, m.index));
        o.push(...p); last = m.index + m.text.length; stats.spread++;
      }
      if (!last) return null;
      if (last < str.length) o.push(str.slice(last));
      return o;
    };
    const belki = []; // hücrelerdeki "aynı adı taşıyan başka biri olabilir" anmaları
    const eachOpen = fn => { for (const os of outSheets) { const drop = new Set(os.dropped); os.out.forEach((row, r) => row.forEach((v, c) => { if (v == null || v === '' || typeof v === 'boolean' || drop.has(c) || os.x.holes.has(`${r},${c}`)) return;
      try { fn(os, row, r, c, v); } catch { const t = v.p ? v.p.map(p => (typeof p === 'string' ? p : String(p.v))).join('') : typeof v === 'string' ? v : cellText(os.x.sh.rows[r][c]); row[c] = { p: gizliParca(led, t, lang) }; os.changed++; } })); } }; // incelenemeyen hücre bütünüyle gizlenir
    led.tekil = birKez(() => { const l = []; for (const os of outSheets) for (const row of os.x.sh.rows) for (const v of row) if (typeof v === 'string') l.push(v); return tekilAdlar(l, checkFinder.items.map(x => x.v)); });
    const autoCtx = cfg.auto ? { excluded, hucre: true, tekil: led.tekil, auto: true, cats: new Set(cfg.cats || DEFAULT_CATS), finder: makeFinder([]), gizli: checkFinder.items, own: hitapSahibi(checkFinder.items), fullNames: allEntries(key).filter(e => e.cat === 'AD' && !e.part && e.value.includes(' ') && e.key.startsWith('AD|')).map(e => e.value) } : null;
    const wants = m => m.sure || (hideNear && !m.piece); // parça "belirsizleri de gizle" ile toptan gizlenmez: çoğu başka kişi, il ya da kurumdur
    // Adet sütunundaki 2000, gizlenen 2000 TL ile rastlantı olarak aynı olabilir: kendiliğinden etiketlenmez (miktarlar toplanabilsin), listelenir.
    const qtyCol = (os, c) => { os.qty = os.qty || {}; return c in os.qty ? os.qty[c] : (os.qty[c] = !os.sc.cols[c] && headKind(cellText(os.x.head[c])) === 'qty'); };
    const inQty = (os, r, c, v, ms) => (ms.length && qtyCol(os, c) && !(os.sc.hdr && r === 0) && (typeof v === 'number' || (parseNumber(v, lang) && !/[₺$€£]|TL|TRY|USD|EUR|GBP/.test(v))) ? ms.map(m => (!m.item.force && /^\W*\d[\d.,\s]*$/.test(m.item.v) ? { ...m, sure: false, kind: 'qty' } : m)) : ms);
    const leftOpen = (os, r, c) => !(os.sc.hdr && r === 0) && !os.sc.cols[c] && (os.sc.open || []).includes(c);
    const nameLike = t => /\p{L}/u.test(t) && !parseDate(t) && !parseNumber(t, lang); // aynı çıkan tutar ya da tarih rastlantı olabilir; ad ve kod değildir
    const half = (os, c, ps) => { if (!os.sc.cols[c] && ps.length === 1 && ps[0].t && nameLike(ps[0].v)) { os.half = os.half || {}; os.half[c] = (os.half[c] || 0) + 1; } }; // hücrenin bütünü etiketlendi
    eachOpen((os, row, r, c, v) => {
      if (v.p) return;
      const free = leftOpen(os, r, c); if (free && typeof v !== 'string') return;
      if (typeof v !== 'string') {
        const m = prop ? inQty(os, r, c, v, [finder.findRaw(v)].filter(Boolean))[0] : null;
        if (m && wants(m)) { const e = entryFor(led, { ...m, raw: v, text: m.own ? String(v) : cellText(os.x.sh.rows[r][c]) }); if (!excluded.has(e.key)) { row[c] = { p: [{ t: e.token, v: cellText(os.x.sh.rows[r][c]), typed: 1 }] }; stats.spread++; os.changed++; half(os, c, row[c].p); } }
        // Adı taşıyan sayı biçimi: 12 hücresi ekranda "12 Zümrüt Konak" görünür.
        else { const shown = cellText(os.x.sh.rows[r][c]), ps = /\p{L}/u.test(shown) ? replace(shown, (prop ? findAll(shown) : finder.find(shown)).filter(x => x.sure && /\p{L}/u.test(x.text) && x.kind !== 'date' && x.kind !== 'number')) : null; if (ps) { row[c] = { p: ps, raw: v }; os.changed++; } }
        return;
      }
      let ms = free ? [] : inQty(os, r, c, v, prop ? findAll(v) : finder.find(v)).filter(wants);
      if (autoCtx && ms.length && /\d(?:[\s().\/-]{0,3}\d){9}/.test(v)) { const ids = findCandidates(v, ID_CTX); if (ids.length) ms = ms.filter(m => !insideId(ids, m.index, m.index + m.text.length, m.text)); }
      let parts = ms.length ? replace(v, ms) : null, hit = !!parts;
      if (parts && !(os.sc.hdr && r === 0) && !ms.some(m => m.kind === 'date' || m.kind === 'number')) half(os, c, ms.length === 1 && ms[0].text === v ? [{ t: 1, v }] : parts); // "Demir, Ayşe" iki etikettir ama hücre bütünüyle tek addır
      if (autoCtx && !(os.sc.hdr && r === 0)) {
        parts = (parts || [v]).flatMap(p => {
          if (typeof p !== 'string' || !AUTO_WORTH.test(p)) return [p];
          const a = analyzeString(p, key, led, {}, false, autoCtx), n = a.parts.filter(q => typeof q !== 'string').length; belki.push(...a.maybe);
          if (n) { hit = true; stats.auto += n; }
          return a.parts;
        });
      }
      if (hit) { row[c] = { p: parts }; os.changed++; }
    });
    // Otomatik bulunan ad başka hücrede küçük harfle, büyük harfle ya da ekli geçiyorsa o da gizlenir ("ayşe yılmaz").
    const names = cfg.auto ? Object.values(led.fresh).filter(e => e.cat === 'AD' && !e.part && e.key.startsWith('AD|') && e.value.includes(' ')) : [];
    // Önce yeni kuralın adları, sonra yalnız taban kuralının bulduğu adlar (değişmez kural öteki hücrelerde de geçerli).
    const bilinen = new Set(names.map(e => e.key)), tabanAd = [...led.tabanAd].map(v => ({ value: v, key: keyOf('AD', v) })).filter(e => !bilinen.has(e.key) && !excluded.has(e.key));
    for (const grup of [names, tabanAd]) if (grup.length) {
      const nf = makeFinder(grup.map(e => ({ v: e.value, label: 'AD', key: e.key })));
      eachOpen((os, row, r, c, v) => {
        let hit = false; const was = !!v.p;
        const parts = (v.p || [v]).flatMap(p => { if (typeof p !== 'string') return [p]; const o = replace(p, nf.find(p).filter(m => m.sure)); if (o) hit = true; return o || [p]; });
        if (hit) { row[c] = { p: parts }; if (!was) os.changed++; }
      });
    }
    if (led.tabanAd.size) { // taban adının parçası başka bir etiketle bölünmüş olsa da ("Deniz - Demir Emre") kalan ucu açık kalmaz
      const koru = new Set([...checkFinder.items.map(x => String(x.v)), ...names.map(e => e.value)].flatMap(v => [...wordSet(v)]));
      const tf = makeFinder([...led.tabanAd].filter(v => !excluded.has(keyOf('AD', v))).map(v => ({ v, label: 'AD', key: keyOf('AD', v) })));
      eachOpen((os, row, r, c, v) => {
        if (v.p ? !v.p.some(p => typeof p === 'string' && /\p{L}/u.test(p)) : typeof v !== 'string') return;
        const str = v.p ? v.p.map(p => (typeof p === 'string' ? p : String(p.v))).join('') : v, k = (tf.find(str).kesin || []).slice(); let at = 0; for (const q of v.p || []) { if (typeof q === 'string' && /\p{L}/u.test(q)) for (const m of tf.find(q).kesin || []) k.push({ ...m, index: m.index + at }); at += (typeof q === 'string' ? q : String(q.v)).length; } if (GORUNMEZ.test(str)) { const yer = []; let duz = ''; for (let i = 0; i < str.length; i++) if (!GORUNMEZ.test(str[i])) { yer.push(i); duz += str[i]; } for (const m of tf.find(duz).kesin || []) { const a = yer[m.index], b = yer[endOf(m) - 1] + 1; k.push({ index: a, text: str.slice(a, b) }); } } if (!k.length) return; // hücrenin bütününde ve etiketler arasında kalan parçada: "Kaya" ayrılınca "FatihÇörekçi" tek başına kalır
        const p = tabanKapat(v.p || [v], k, led, excluded, koru); if (p) { row[c] = Object.assign({}, v.p ? v : null, { p }); stats.auto++; if (!v.p) os.changed++; }
      });
    }

    // Tam "Soyad, Ad" yazılışı en son yerleşir: buraya kadar gizlenen hiçbir harfi açmaz, yalnız açık kalanı kapatır.
    const tornAt = new Map();
    eachOpen((os, row, r, c, v) => {
      if ((v.p ? v.raw !== undefined || os.sc.cols[c] : typeof v !== 'string') || leftOpen(os, r, c)) return;
      const str = v.p ? v.p.map(p => (typeof p === 'string' ? p : String(p.v))).join('') : v; // cellText değil: o baştaki boşluğu atar, hücre bozulurdu
      const y = placeParts(str, v.p || [str], prop ? findAll(str) : finder.find(str), m => tagsFor(led, m, excluded, str), led);
      if (y.put) { row[c] = { p: y.parts }; stats.spread += y.put; if (!v.p) os.changed++; } if (y.open.length) tornAt.set(`${os.si},${r},${c}`, y.open);
    });

    // 3. tur: gizli sütundan hesaplanan formül sonuçları (KDV = Tutar × 0,2 gerçek tutarı ele verir)
    const derived = derivedCells(book, sheetsIn);
    const near = { total: 0, list: [], cols: [], half: [] };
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

    // Seçilmemiş sütunun bir kısmı etiketlendi, bir kısmı açık (ilçe adı mahalle olarak da gizlenmiş): açık olanlar gizlileri elemeyle ele verir,
    // yapay zekâ da ilçeyi mahalle sanır. Kararı kullanıcı verir: sütunun tamamı gizlensin ya da tamamı açık kalsın.
    for (const os of outSheets) if (os.sc.include !== false) for (const k in os.half || {}) {
      const c = +k; let open = 0, other = 0;
      os.out.forEach((row, r) => { const v = row[c]; if ((os.sc.hdr && r === 0) || v == null || v === '' || v.p || os.x.holes.has(`${r},${c}`) || isTotal(cellText(v))) return; if (nameLike(cellText(v))) open++; else other++; });
      // 84.522 açıklamadan 4'ünün rastlantıyla etiketlenmesi ya da çoğu sayı olan sütun "yarı gizli" değildir (gerçek satış verisi).
      if (open && os.half[k] * 100 >= open && other <= open + os.half[k]) { near.total++; near.half.push({ si: os.si, c, header: cellText(os.x.head[c]) && os.sc.hdr ? cellText(os.x.head[c]) : colName(c), sheet: os.name, hidden: os.half[k], open }); }
    }

    // 4. tur: sayfa adları, istatistik, sızıntı kontrolü
    const sheetsOut = [];
    let n = 0;
    for (const os of outSheets) {
      const include = os.sc.include !== false;
      if (include) n++;
      const outName = os.outName = cfg.hideSheetNames ? `${LB.sheet} ${n}` : os.name;
      if (cfg.hideSheetNames && include) keyUpdates.sheetNames[outName] = os.name;
      if (include && !os.changed && !os.dropped.length) stats.sheetsNoMask.push(os.name);
      if (include) { stats.rows += os.out.length; stats.cells += os.out.reduce((a, r) => a + r.length, 0) - os.dropped.length * os.out.length; }
      const labels = {}, hr = os.sc.hdr && os.out[0];
      if (include) { // gönderilen sütunların hali, gönderildikleri başlık ve sayfa adıyla
        let i = 0; const w = (os.out[0] || []).length;
        // İlk satırı yalnız B sütununda duran başlıklı rapor ("… yılına göre öğretmenler"): başlıksız sütunlar sıra numarasıyla tanınır.
        // Okurken ilk dolu sütun başka çıkarsa (A boş) numaralar kayıyor, dosya sessizce maskeli kalıyordu; başlangıç burada yazılır.
        if (hr) { let j = 0; for (let c = 0; c < w; c++) { if (os.dropped.includes(c)) continue; if (disp1(hr[c]).trim()) { log.rec.cols[outName + '\u0001#ilk'] = j; break; } j++; } }
        for (let c = 0; c < w; c++) { if (os.dropped.includes(c)) continue; const a = (os.sc.cols[c] || {}).action; if (!a && !os.out.some((row, r) => r >= (os.sc.hdr ? 1 : 0) && row[c] != null && row[c] !== '')) { i++; continue; } /* boş gönderilen sütunu (KDV) yapay zekâ doldurur: hali bilinmez */ if (a === 'scale') log.fmt(outName + '\u0001' + ((hr && normHeader(disp1(hr[c]))) || '#' + i), os.bic[c]); log.col(outName, hr ? disp1(hr[c]) : '', i++, a ? { scale: 's', date: 'd', bucket: 'b', tag: 't', group: 'g' }[a] || 'o' : 'o'); }
        if (!cfg.hideSheetNames) log.text(os.name);
      }
      for (const c in os.sc.cols) { labels[c] = labelFor(os.x, c); if (os.sc.cols[c].action !== 'drop' && hr && cellText(os.x.head[c]) && !(hr[c] && hr[c].p)) stats.headersOpen.push(cellText(os.x.head[c])); }
      sheetsOut.push({ index: os.si, name: os.name, outName, include, dropped: os.dropped, labels, rows: cfg.keepRows ? os.out.slice(0, cfg.keepRows) : os.out, total: os.out.length });
    }
    // Son kontrol çıktının kendisine bakar: açık kalan her parça yeniden aranır. Kesin eşleşme sızıntıdır, belirsiz olan "bak" listesine girer.
    const leaks = { total: 0, list: [] };
    const addLeak = (value, where) => { leaks.total++; if (leaks.list.length < 50) leaks.list.push({ value, where }); };
    const allowed = m => excluded.has('V|' + clean(m.text)) || excluded.has(m.item.key || 'V|' + clean(m.item.v));
    const PB = pieceLog(), rowHas = (os, r) => { os.rw = os.rw || new Map(); let h = os.rw.get(r); if (!h) { h = new Set(); for (const v of os.out[r] || []) if (v && v.p) for (const p of v.p) if (p && p.t && p.v != null) for (const w of wordSet(p.v)) h.add(w); os.rw.set(r, h); } return h; };
    const judge = (ms, where, os, r) => { for (const m of ms) if (!allowed(m)) { if (m.sure) addLeak(m.text, where); else if (m.piece) PB.add(m, where, os ? w => rowHas(os, r).has(w) : null, os ? os.si + ':' + r : ''); else addNear(m.word || m.text, m.kind, where); } };
    if (!cfg.hideSheetNames) for (const os of outSheets) if (os.sc.include !== false) judge(findAll(os.name), { sheet: os.name, cell: null });
    eachOpen((os, row, r, c, v) => {
      if (os.sc.include === false) return;
      if (v.p) log.parts(v.p); else if (typeof v === 'number') { log.open(v); log.text(cellText(os.x.sh.rows[r][c])); } else if (v instanceof Date) { if (!isNaN(v)) log.openDay(dayKey(v.getFullYear(), v.getMonth() + 1, v.getDate())); } else log.text(v);
      if (leftOpen(os, r, c)) return;
      const where = { sheet: os.name, cell: cellAt(os, r, c) };
      for (const m of tornAt.get(`${os.si},${r},${c}`) || []) if (!allowed(m)) PB.add(m, where, () => true, os.si + ':' + r);
      if (v.p) { for (const p of v.p) { const t = typeof p === 'string' ? p : p.k === 'g' ? String(p.x) : null; if (t) judge(findAll(t), where, os, r); } }
      else if (typeof v !== 'string') {
        const shown = cellText(os.x.sh.rows[r][c]), m = checkFinder.findRaw(v); if (m) judge(inQty(os, r, c, v, [{ ...m, text: shown }]), where, os, r);
        else if (/\p{L}/u.test(shown)) judge(findAll(shown).filter(x => /\p{L}/u.test(x.text) && x.kind !== 'date' && x.kind !== 'number'), where, os, r);
      } else judge(inQty(os, r, c, v, findAll(v)), where, os, r);
    });
    // Bütünü etiketlenen hücrelerde aynı etiket farklı yazılışların yerine geçmişse (harf büyüklüğü, sayı/metin) hangisinin nerede durduğu yazılır.
    {
      const each = fn => { for (const os of outSheets) if (os.sc.include !== false) { const drop = new Set(os.dropped); os.out.forEach((row, r) => row.forEach((v, c) => {
        if (!v || !v.p || drop.has(c) || (os.sc.hdr && r === 0) || (os.x.sh.times || {})[`${r},${c}`]) return;
        const ps = v.p.filter(p => typeof p !== 'string' || p.trim()); if (ps.length !== 1 || !ps[0].t) return;
        const raw = os.x.rawAt(r, c), own = typeof raw === 'number' ? raw : raw === undefined || typeof raw === 'string' ? ps[0].v : null; if (own !== null) fn(os, r, c, ps[0].t, own);
      })); } };
      const first = new Map(), mixed = new Set();
      each((os, r, c, t, own) => { if (!first.has(t)) first.set(t, own); else if (first.get(t) !== own) mixed.add(t); });
      log.rec.atSheets = outSheets.filter(os => os.outName).map(os => os.outName);
      if (mixed.size) {
        const votes = new Map(); let n = 0;
        each((os, r, c, t, own) => {
          if (!mixed.has(t)) return;
          const pos = os.x.sh.pos, col = (pos ? pos.c0 : 0) + c - os.dropped.filter(d => d < c).length;
          if (n++ < AT_MAX) log.rec.at[os.outName + '\u0001' + colName(col) + ((pos ? pos.r[r] : r) + 1)] = [t, own]; else log.rec.more = true;
          const h = os.sc.hdr ? normHeader(disp1(os.out[0][c])) : ''; if (!h) return;
          const k = t + '\u0001' + h, m = votes.get(k) || votes.set(k, new Map()).get(k); m.set(own, (m.get(own) || 0) + 1);
        });
        for (const [k, m] of votes) log.rec.heads[k] = [...m].sort((a, b) => b[1] - a[1])[0][0];
      }
    }
    // Excel sayı biçimlerindeki yazı (0" Zümrüt Konak") hücre değeri değildir ama dosyayla gider.
    const formats = {};
    for (const z of book.formats || []) {
      const ps = replace(z, findAll(z).filter(m => m.sure && /\p{L}/u.test(m.text) && prop)); if (ps) formats[z] = partsToText(ps);
      judge(findAll(formats[z] || z).filter(m => /\p{L}/u.test(m.text)), { sheet: null, format: formats[z] || z });
    }
    PB.into(near);
    near.calc = cfg.only == null ? openFactors(outSheets) : [];
    near.total += near.calc.length;
    // Etiket adı da sızdırabilir: kullanıcı etikete PROJE_ATLAS yazdıysa ya da eski anahtarda öyle kaldıysa.
    for (const k of Object.keys(led.counts)) {
      const e = led.find(k); if (led.counts[k] && e && slugLeaks(e.cat)) addLeak(e.cat, { label: e.token });
    }
    return { sheets: sheetsOut, added: led.fresh, counts: led.counts, stats, leaks, near, maybe: belki, keyUpdates: (log.end(), keyUpdates), formats };
  }
  /**
   * Gizlenen sayı sütunu açık giden iki sütundan bulunabiliyor mu (Tutar = Adet × Birim Fiyat)? Satırların en az %90'ında, en az 2 satırda tutmalı.
   * Dönüş: [{ si, c, sheet, header, by:[başlık, başlık], op }]. Yalnız uyarı: hangisinin gizleneceği kullanıcının kararıdır.
   */
  function openFactors(outSheets) {
    const list = [];
    for (const os of outSheets) {
      if (os.sc.include === false) continue; const sh = os.x.sh, w = Math.min(60, (sh.rows[0] || []).length), from = os.sc.hdr ? 1 : 0, rows = [];
      for (let r = from; r < sh.rows.length && rows.length < 200; r++) rows.push(r);
      const val = (r, c) => { const raw = os.x.rawAt(r, c); if (typeof raw === 'number') return raw; const p = raw instanceof Date ? null : parseNumber(cellText(sh.rows[r][c])); return p ? p.n * multOf(p.style) : null; };
      const col = c => rows.map(r => val(r, c)), open = [], hid = [];
      for (let c = 0; c < w; c++) {
        const a = (os.sc.cols[c] || {}).action; if (headKind(cellText(os.x.head[c])) === 'code') continue;
        if (a && a !== 'date' && a !== 'group') hid.push(c); else if (!a) open.push(c);
      }
      if (!hid.length || open.length < 2) continue;
      const vs = new Map(open.map(c => [c, col(c).map((v, i) => { const o = os.out[rows[i]][c]; return o && o.p ? null : v; })]).filter(([, v]) => v.filter(x => x != null).length >= 2));
      for (const c of hid) {
        const z = col(c), n = z.filter(x => x).length; if (n < 2) continue; let hit = null; const ks = [...vs.keys()];
        for (let i = 0; i < ks.length && !hit; i++) for (let j = i + 1; j < ks.length && !hit; j++) for (const [op, fn] of [['×', (a, b) => a * b], ['+', (a, b) => a + b], ['−', (a, b) => Math.abs(a - b)]]) {
          const A = vs.get(ks[i]), B = vs.get(ks[j]); let ok = 0; const seen = new Set();
          for (let k = 0; k < z.length; k++) if (z[k] && A[k] && B[k] && (op !== '×' || (A[k] !== 1 && B[k] !== 1)) && Math.abs(fn(A[k], B[k]) - Math.abs(z[k])) <= Math.max(0.011, Math.abs(z[k]) * 1e-6)) { ok++; seen.add(z[k]); }
          if (ok >= Math.max(2, n * 0.9) && seen.size > 1) { hit = { op, by: [ks[i], ks[j]] }; break; }
        }
        if (hit) list.push({ si: os.si, c, sheet: os.name, header: cellText(os.x.head[c]) || colName(c), by: hit.by.map(x => cellText(os.x.head[x]) || colName(x)), op: hit.op });
      }
    }
    return list;
  }
  /** Toplam satırının etiketi gizli bir değer değildir; etiketlenirse yapay zekâ satırın toplam olduğunu anlayamaz. */
  const TOTALS = new Set(['toplam', 'genel toplam', 'ara toplam', 'toplamlar', 'total', 'grand total', 'subtotal', 'sub total', 'totals']);
  const isTotal = t => TOTALS.has(foldText(t).replace(/[:.]+$/, '').trim());
  const disp1 = v => (v && v.p ? v.p.map(partToText).join('') : cellText(v));
  /** Yapay zekânın en sık yaptığı hesapların maskeli ve gerçek sonucu: sütun toplamı ve ortalaması, diğer sütunlara göre grup toplamları. */
  function scaledSums(log, sc, out, sh) {
    // Açık giden sayı sütunlarının toplamı ve ortalaması da açıktır: "Ortalama km 189.667" bölünmez.
    for (let c = 0; c < (sh.w || (sh.rows[0] || []).length); c++) {
      if (sc.cols[c]) continue; let m = 0, n = 0;
      for (let r = sc.hdr ? 1 : 0; r < out.length; r++) { const v = out[r][c], p = typeof v === 'number' ? { n: v } : typeof v === 'string' && v.length < 24 && !out[r].some(x => typeof x === 'string' && isTotal(x)) ? parseNumber(v) : null; if (p) { m += p.n; n++; } }
      if (n > 1) { log.open(m); log.open(Math.round(m / n * 100) / 100); }
    }
    const w = sh.w || (sh.rows[0] || []).length, rows = out.filter(row => row.some(v => v && v.n));
    for (const c in sc.cols) {
      if (sc.cols[c].action !== 'scale') continue;
      const add = list => { if (list.length < 2) return; let m = 0, r = 0; for (const [a, b] of list) { m += a; r += b; } log.sum(m, r); log.sum(Math.round(m / list.length * 100) / 100, Math.round(r / list.length * 100) / 100); };
      const all = rows.filter(row => row[c] && row[c].n); add(all.map(row => row[c].n));
      // Dosyadaki "Toplam" satırı toplama iki kez girmesin.
      const body = all.filter(row => !row.some(v => typeof v === 'string' && isTotal(v))); if (body.length !== all.length) add(body.map(row => row[c].n));
      if (rows.length <= 5000) for (let g = 0; g < w; g++) {
        if (g === +c || (sc.cols[g] && sc.cols[g].action === 'drop')) continue;
        const m = new Map(); for (const row of all) { const k = row[g] == null ? '' : disp1(row[g]); if (!m.has(k)) m.set(k, []); m.get(k).push(row[c].n); if (m.size > 200) break; }
        if (m.size <= 200 && m.size < all.length) for (const l of m.values()) add(l);
      }
    }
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
    if (!v || typeof v !== 'object' || v instanceof Date) return v == null ? '' : v; // v.raw: sayı biçimi ad taşıyan hücre; biçimi koruyan çıktı sayıyı yazar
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
  /** src: kaynak sayfanın görünen metinleri (sheet.rows). Verilirse açık sayılar Excel'de göründüğü gibi, ölçeklenenler dilin ondalık ayırıcısıyla yazılır. */
  function toTSV(sheetOut, lang, src) {
    const safe = s => String(s).replace(/[\t\r\n]+/g, ' '), drop = new Set(sheetOut.dropped);
    return sheetOut.rows.map((row, r) => row.map((v, c) => [v, c]).filter(([, c]) => !drop.has(c)).map(([v0, c]) => { const v = cellValue(v0); return safe(v instanceof Date ? fmtLocal(v, lang) : src && typeof v === 'number' ? (v0 && v0.p ? numText(v, lang) : src[r][c]) : v); }).join('\t')).join('\n');
  }
  const numText = (n, lang) => (lang === 'en' ? String(n) : String(n).replace('.', ','));

  /* ---------------- 7. Geri açma ---------------- */
  const asciiUp = s => foldText(s).toUpperCase();
  /** Etiketin yapay zekânın bozduğu yazılışları: "[OPERASYON 1]", "[operasyon-1]", "[Müşteri1]" → OPERASYON_1 */
  const tokenForm = s => asciiUp(s).replace(/[\s\\_‐-―-]+/g, '_').replace(/^_+|_+$/g, '').replace(/([A-Z])(\d+)((?:_(?:ILK|SON|FIRST|LAST))?)$/, '$1_$2$3');
  /** "[AD1_SON_2]", "[AD_1_SON2]": yazılış ekli etiketin bitişik yazımı. */
  const sideForm = tok => tok.replace(/_(ILK|SON|FIRST|LAST)(\d+)$/, '_$1_$2').replace(/([A-Z])(\d+)(_(?:ILK|SON|FIRST|LAST)_\d+)$/, '$1_$2$3');
  /** Etiketten girdiye dizin. Çok hücreli işte bir kez kurulup opts.T ile verilir; her hücrede kurmak süreyi satır sayısının karesiyle büyütür. */
  function tokenIndex(key) {
    const map = new Map(), cats = new Set(), base = [];
    for (const e of Object.values(key.entries)) { map.set(e.token, e); cats.add(e.cat); cats.add(tokenType(e.token)); if (e.canon) base.push(e); }
    // "[AD_1_SON_2]" yanıtta "[AD_1_SON]" diye kısaltılırsa addaki asıl yazılış açılır.
    for (const e of base) { const token = e.token.replace(/_\d+$/, ''); if (!map.has(token)) map.set(token, { ...e, key: e.key + '#', token, value: e.canon }); }
    /** Etiketin girdisi. Parça eki öteki dilde, uzun ([AD_1_SOYAD]) ya da olmayan yazılış numarasıyla yazılmışsa aynı kişinin o parçası. */
    const get = tok0 => {
      const tok = map.has(tok0) ? tok0 : sideForm(tok0), e = map.get(tok), m = e ? null : tok.match(SIDE); if (!m || !map.has(m[1])) return e;
      for (const x of SON_WORD.test(m[2]) ? ['SON', 'LAST'] : ['ILK', 'FIRST']) { const t = m[1] + '_' + x, y = (m[3] && map.get(t + m[3])) || map.get(t); if (y) return y; }
      return undefined;
    };
    return { map, cats, get };
  }
  const SON_WORD = /^(?:SON|LAST|SOY|SUR)/, SIDE = /^([A-Z][A-Z0-9_]*?_\d+)_(ILK|SON|FIRST|LAST|ILK_?ADI?|SON_?ADI?|SOY_?ADI?|SOY_?ISIM|ADI?|ISIM|FIRST_?NAME|LAST_?NAME|SURNAME|NAME)(_\d+)?$/;
  const BRACKET = /\\?\[([^[\]\n]{1,160})\]|(?<![\p{L}\p{N}_[])([A-Z][A-Z0-9_]*_\d+(?:_(?:ILK|SON|FIRST|LAST)(?:_\d+)?)?)(?![\p{L}\p{N}_])/gu;
  /** Köşeli parantezin içi: etiketler ve aralarındaki metin. "[OPERASYON_1, OPERASYON_2]" ve "[OPERASYON_1/2]" listedir. Dönüş: [{ e, tok, text } | metin] ya da null */
  const LIST_SEP = /(\s*(?:[,;/&+]|\s(?:ve|ile|veya|and|or)\s)\s*)/u, SPACE_SEP = /(\s*(?:[,;/&+]|\s(?:ve|ile|veya|and|or)\s)\s*|(?<=\S)\s+(?=\p{L}[\p{L}\d]*(?:_[\p{L}\d]+)*_\d))/u;
  function bracketParts(inner, T) {
    // Önce bütünü: sütun adından gelen etiketin içinde boşluk olabilir ("[Müşteri Adı_1]"). "[AD_1_SON AD_1_ILK]" ancak iki yanı da açılıyorsa boşluktan bölünür.
    const e = T.get(tokenForm(inner)); if (e) return [{ e, tok: e.token, text: inner }];
    const list = bracketList(inner, T, LIST_SEP); if (list && list.every(x => typeof x === 'string' || x.e)) return list;
    const spaced = bracketList(inner, T, SPACE_SEP); return spaced && spaced.every(x => typeof x === 'string' || x.e) ? spaced : list;
  }
  function bracketList(inner, T, sep) {
    const bits = inner.split(sep), out = []; let cat = null, hit = 0;
    for (let i = 0; i < bits.length; i++) {
      const b = bits[i]; if (i % 2) { out.push(b); continue; }
      let tok = tokenForm(b); if (/^\d+$/.test(tok) && cat) tok = cat + '_' + tok;
      const ok = /^[A-Z][A-Z0-9_]*_\d+(?:_(?:ILK|SON|FIRST|LAST)(?:_\d+)?)?$/.test(tok) || (SIDE.test(tok) && T.map.has(tok.match(SIDE)[1])), e = ok ? T.get(tok) : null;
      const c = !ok ? null : e && !e.part ? e.token.slice(0, -String(e.num).length - 1) : tokenType(tok.replace(SIDE, '$1')); // "Hat 1 Son" sütunu: HAT_1_SON
      const strict = /^\s*\\?[A-Za-z][A-Za-z0-9\\]*(?:\\?_[A-Za-z0-9]+)*\\?_\d+(?:_(?:ILK|SON|FIRST|LAST)(?:_\d+)?)?\\?\s*$/i.test(b);
      if (!e && !(ok && (strict || SIDE.test(tok) || T.cats.has(c)))) return null;
      if (c) cat = c; hit++; out.push({ e, tok, text: b });
    }
    return hit ? out : null;
  }
  /**
   * Açılamayan köşeli yazının içinde bu anahtarın bir etiketi mi var? "[Müşteri Adı_1 aradı]", "[MüşteriAdı_1]", "[AD_7_SOYAD]". Alt çizgi yoksa yazı sıradan bir not da
   * olabilir: tek sözcük ("[Hat 2 notu]"), anahtarda olmayan numara ve sayım ("[Müşteri adı 2 kez geçti]", "[Müşteri adı 2. sütunda]") etiket sayılmaz.
   */
  function holdsToken(inner, T, bare) {
    if (!/\d/.test(inner)) return false; const u = asciiUp(inner), line = /[\p{L}\p{N}]\s*\\?_/u.test(inner);
    for (const m of u.matchAll(/(?<![A-Z0-9])[A-Z0-9]/g)) { const rest = u.slice(m.index).replace(/[^A-Z0-9]+/g, '');
      for (const c of T.cats) { const name = c.replace(/^S_(?=\d)/, '').replace(/_/g, ''); if (!rest.startsWith(name) || (!line && !c.includes('_'))) continue;
        const n = rest.slice(name.length).match(/^\d+/); if (!n || (bare && bare[c + '_' + n[0]] !== undefined)) continue;
        if (line) return true;
        const after = (from, k) => { for (; k && from < u.length; from++) if (/[A-Z0-9]/.test(u[from])) k--; return from; }, a = after(m.index, name.length), b = after(a, n[0].length);
        // "Bölge 3 2 aradı": addan sonra birden çok sayı olabilir; anahtarda karşılığı olan ilki etiketin numarasıdır.
        const no = [...inner.slice(a, b).matchAll(/\d+/g)].find(g => T.map.has(c + '_' + g[0]));
        if (/^\s*(?:$|[;'’\\]|,\s*\d)/.test(inner.slice(b)) || (no && !COUNT_TAIL.test(foldText(inner.slice(a + no.index + no[0].length))))) return true; } }
    return false;
  }
  /** Sayıdan sonra birim, sıra noktası ya da başka sayı geliyor: "2 kez", "2. sütun", "2-5 arası". */
  const COUNT_TAIL = new RegExp(`^(?:\\.\\s|\\s*(?:%|[-–/]\\s*\\d)|[.,]\\d|\\s?(?:${UNITS.filter(u => u !== 'm').concat('kere', 'tane', 'eksik', 'fazla', 'farkli').join('|')})(?:l[ae]r)?(?:[iu]|s[iu])?(?:n?[dt][ae]n?)?(?![\\p{L}\\d]))`, 'u');
  const WITH_MULT = /(?:^|[\s(])(?:bin|milyon|milyar|thousand|million|billion|mn|mr|bn)(?![\p{L}\p{N}])/iu, PCT_HEAD = /(?<!\p{L})(?:yuzde|percent|pct)/u;
  /** Aralıkta en çok üç anlamlı haneli bir katsayı var mı? KDV 0,2 · komisyon 0,035 · bölüşüm 1/12. Pay (1/toplam) böyle çıkmaz. */
  const roundIn = ([lo, hi]) => { const m = (lo + hi) / 2, near = x => Number(x.toPrecision(3)) >= lo && Number(x.toPrecision(3)) <= hi, u = Math.round(1 / Math.abs(m)); return near(m) || (u > 1 && u <= 366 && 1 / u >= Math.abs(lo) && 1 / u <= Math.abs(hi)); };
  /**
   * Yanıta eklenen sütun ölçekli bir sütundan mı hesaplanmış? "KDV" = Tutar × 0,2 · "Birim" = Tutar ÷ Adet · "Net" = Tutar − Gider. Başlığa değil satırlara bakılır:
   * ölçekli sayıyla çarpılan her şey ölçeklidir. Tek istisna aynı sütunun kendi değerine bölünmüşüdür (pay = tutar ÷ toplam, endeks = tutar ÷ en küçük): katsayı sadeleşir.
   * rows: [[sayı|null]] · sts: sütunların bilinen hali ('s','o',null) · heads: başlıklar · tops: gönderilen sütun toplamları · isOpen(sayı): açık gönderildi mi
   * Dönüş: { sütun: 's' ölçekli | 'o' oran | '?' bağlı ama ikisi de olabilir }
   */
  function derivedColumns(rows, sts, heads, tops, isOpen) {
    const out = {}, w = heads.length, S1 = [], O1 = []; for (let c = 0; c < w; c++) if (sts[c] === 's') S1.push(c); else if (sts[c] === 'o') O1.push(c);
    if (!S1.length) return out;
    const prec = x => Math.max(0.5 * 10 ** -Math.min(6, decimalsOf(x)) / Math.abs(x), 1e-9), sig = x => sigDigits(String(x)), refs = {};
    for (let c = 0; c < w; c++) {
      const kind = headKind(heads[c]); if (sts[c] || kind === 'code') continue;
      const rs = rows.filter(r => r[c]); if (rs.length < 2 || rs.filter(r => isOpen(r[c])).length >= rs.length * 0.6) continue;
      const span = fn => { // oran her satırda aynı mı (yuvarlama payıyla)? Dönüş: [en az, en çok, kanıt satırı] ya da null. Yuvarlama payı %2'yi aşan küçük sayı (sıra 3, 2, 1) kanıt sayılmaz, yalnız çelişmemeli
        let lo = -Infinity, hi = Infinity, n = 0, all = 0; const seen = new Set();
        for (const r of rs) { const z = fn(r); if (!z) continue; const k = r[c] / z[0], p = prec(r[c]) + z[1], t = Math.abs(k) * p * 1.001; lo = Math.max(lo, k - t); hi = Math.min(hi, k + t); all++; if (p <= 0.02) { n++; seen.add(r[c]); } if (lo > hi) return null; }
        return all >= rs.length * 0.6 && n >= 2 && seen.size > 1 ? [lo, hi, n] : null;
      };
      const test = fn => { const k = span(fn); return k && (k[0] + k[1]) / 2; };
      const strong = rs.filter(r => sig(r[c]) >= 4).length >= 2 || (rs.length >= 4 && rs.filter(r => sig(r[c]) >= 3).length >= 3), max = Math.max(...rs.slice(0, 5000).map(r => Math.abs(r[c])));
      for (const a of S1) {
        const k = span(r => r[a] && [r[a], prec(r[a])]);
        if (k) {
          if (!refs[a]) { const v = rows.map(r => r[a]).filter(x => x); refs[a] = [[v.reduce((x, y) => x + y, 0), ...tops], [...new Set(v)].slice(0, 2000)]; }
          const hits = (l, one) => l.some(T => (k[0] * T <= one && k[1] * T >= one) || (k[0] * T >= one && k[1] * T <= one)), ratio = (max <= 1.001 && hits(refs[a][0], 1)) || (max <= 100.1 && hits(refs[a][0], 100)) || hits(refs[a][1], 1) || hits(refs[a][1], 100);
          const mult = [1e-3, 1e-6, 1e-9].some(m => k[0] <= m && k[1] >= m) && (max >= 10 || k[2] >= 3), round = roundIn(k);
          if (ratio) out[c] = round && kind !== 'rate' && max > 1.001 ? '?' : 'o';
          else if (mult || (strong && (round || max > 100 || (!kind && max > 1.001)))) out[c] = 's';
          else if (strong || (max > 1.001 && (k[2] >= 3 || rs.some(r => !Number.isInteger(r[c]))))) out[c] = '?';
          break;
        }
        if (!strong) continue;
        if (O1.some(o => { const q = test(r => r[a] && r[o] && [r[a] / r[o], prec(r[a])]), p = test(r => r[a] && r[o] && [r[a] * r[o], prec(r[a])]); return (q != null && Math.abs(q - 1) < 0.01) || (p != null && Math.abs(p - 1) < 0.01); })) { out[c] = 's'; break; }
        if (S1.some(o => o > a && [1, -1].some(g => { const q = test(r => r[a] && r[o] && r[a] + g * r[o] && [r[a] + g * r[o], prec(r[a]) + prec(r[o])]); return q != null && Math.abs(Math.abs(q) - 1) < 0.001; }))) { out[c] = 's'; break; }
      }
    }
    return out;
  }
  /**
   * Ne olduğu bulunamayan, yanıtta yeni bir sayı sütunu kullanıcıya sorulmalı mı? Sessiz kalınan haller, ölçekli tutar olamayacak olanlardır:
   * açık gönderilmiş sayılar, kod, yıl, yüzde, 1'den küçük oran, küçük tam sayı (sıra, gün, adet). Gerisi maskeli kalmış olabilir ve listelenir.
   */
  function askColumn(vals, head, isOpen, scaled) {
    const v = vals.filter(x => x).map(Math.abs); if (!v.length || v.filter(isOpen).length >= v.length * 0.6) return false;
    const f = normHeader(head), kind = headKind(head), ints = v.every(Number.isInteger), money = MONEY_HEAD.test(f) || WITH_MULT.test(foldText(head)), max = Math.max(...v.slice(0, 5000));
    if (kind === 'code' && ints) return false;
    if (money) return true;
    if (ints && v.every(x => x >= 1900 && x < 2100) && (v.length > 1 || /(?:^|_)(?:yil|year|sene|donem|period)/.test(f))) return false;
    if (max <= 100 && !/\d/.test(head) && (PCT_HEAD.test(f) || /%/.test(head))) return false; // "Marj %"; "KDV %20" tutardır
    if (ints && kind === 'qty' && QTY_HEAD.has(f.split('_').pop()) && max < Math.max(1000, scaled / 10)) return false; // tutarlarla aynı büyüklükteki "Gün" gün değildir
    return v.some(x => x >= 100 || (!Number.isInteger(x) && x > 1) || (x >= 10 && x >= scaled / 10));
  }
  const cellNum = (v, lang) => { if (typeof v === 'number') return v; if (typeof v !== 'string' || isPct(v)) return null; const p = parseNumber(v.trim(), lang); return p ? p.n * multOf(p.style) : null; };
  /** Yanıt tablosunun sütunları. sheet: dosyadaki sayfa adı (undefined: başlıklardan bulunur). Dönüş: [{ st, derived, kind, cue, ask }] (ask: ne olduğu bilinmiyor, açılmayan her sayı listelenir) */
  function answerColumns(key, sheet, heads, rows, lang, paths) {
    const C = restoreCtx(key); heads = heads.map(h => (h == null ? '' : String(h)));
    const w = rows.reduce((m, r) => Math.max(m, r.length), heads.length); while (heads.length < w) heads.push('');
    const sh = sheet === undefined ? C.sheetLike(heads) : sheet, sts = heads.map((h, i) => C.col(sh, h, i, paths && paths[i]));
    let d = {}; const ask = {}, stray = {};
    if (C.hasNum) {
      const num = rows.map(r => heads.map((_, c) => cellNum(r[c], lang))), isOpen = x => { const k = canonNum(x); return C.rec.open[k] !== undefined && C.rec.nums[k] === undefined; };
      // Başlığı iki sayfada farklı gönderilmiş sütun: değerlerinin çoğu kayıttaki ölçekli sayılarsa hesapta ölçekli sayılır.
      const base = sts.map((s, c) => { if (s) return s; const v = num.map(r => r[c]).filter(x => x), hit = v.filter(x => { const k = canonNum(x); return (C.rec.nums[k] !== undefined || C.rec.sums[k] !== undefined) && C.rec.open[k] === undefined; }).length; return v.length > 1 && hit > 1 && hit >= v.length * 0.6 ? 's' : s; });
      // Dosyada açık duran sayı sütunu (Adet) yanıtta başka başlıkla da bölen olabilir.
      const known = base.map((s, c) => { if (s) return s; const v = num.map(r => r[c]).filter(x => x); return v.length > 1 && v.filter(isOpen).length >= v.length * 0.6 ? 'o' : s; });
      // Yanıta eklenmiş, hepsi tam sayı olan ve çoğu kayıtta bulunmayan sütun (kayıt sayısı): içindeki 1148'in maskeli bir sayıya eşit olması
      // rastlantıdır. Eskiden sessizce katsayıya bölünüyordu (84.711 satırlık denemede 3 hücre); artık dokunulmaz, listelenir.
      heads.forEach((h, c) => { if (known[c] || MONEY_HEAD.test(normHeader(h))) return; const v = num.map(r => r[c]).filter(x => x); if (v.length > 2 && v.every(Number.isInteger)) stray[c] = v.filter(x => C.rec.nums[canonNum(x)] !== undefined).length < v.length * 0.6; });
      const big = num.reduce((m, r) => { for (let c = 0; c < r.length; c++) if (known[c] === 's' && Math.abs(r[c]) > m) m = Math.abs(r[c]); return m; }, 0);
      d = derivedColumns(num, known, heads, C.tops(), isOpen);
      heads.forEach((h, c) => { if (!sts[c] && d[c] !== 's' && d[c] !== 'o') ask[c] = d[c] === '?' || askColumn(num.map(r => r[c]), h, isOpen, big); });
    }
    // Sütunun gönderildiği biçim; birden çok aday varsa (aynı başlık iki dosyada) hücrelerin hepsine uyan kalır
    const look = heads.map((h, c) => {
      if (sts[c] !== 's') return {}; const cells = rows.map(r => r[c]).filter(v => v != null && v !== ''), t = cells.filter(v => typeof v === 'string'), e = columnLang(t, ''), sep = e === 'en' ? '.' : e === 'tr' ? ',' : '';
      let fmt = C.fmt(sh, h, c, paths && paths[c]);
      if (fmt.length > 1) { const fit = fmt.filter(f => cells.every(v => { const p = parseNumber(typeof v === 'number' ? v : String(v).trim(), (sep || f.dec) === '.' ? 'en' : 'tr'); return !p || unscale(Math.abs(p.n), p.decimals, f, key.factor, typeof v !== 'number') !== null; })); if (fit.length) fmt = fit; }
      if (!fmt.length && !d[c] && sep) fmt = guessFormat(cells, sep, C.rec.nums);
      return { sep, fmt };
    });
    return heads.map((h, c) => { const kind = headKind(h); return { ...look[c], st: (d[c] !== '?' && d[c]) || sts[c], derived: d[c] === 's' || d[c] === 'o', kind, cue: !kind && C.cue.test(foldText(h)), ask: !!ask[c], ...(stray[c] && d[c] !== 's' ? { stray: true } : {}) }; });
  }
  const quoteFree = s => s.replace(/"(?:[^"]|"")*"/g, 'x');
  /** Virgülle ayrılmış satır mı? "Ali 5,5 aldı" değil: her hücre tek bir etiket, sayı, tarih ya da rakamsız kısa metindir. */
  const CSV_LABEL = /^\s*"?\\?\[[^\[\]]*\d\\?\]"?\s*$/, CSV_VALUE = /^\s*"?[-−]?\d[\d.:/T-]*"?\s*$/;
  const CSV_CELL = /^\s*(?:"(?:[^"]|"")*"|\\?\[[^\[\]]+\]|[-−]?\d[\d.]*%?|%?\d[\d.]*|[\d./:T-]+(?: \d{1,2}:\d{2}(?::\d{2})?)?|[^\d",]{0,60})\s*$/;
  const csvCells = s => { if (!s.includes(',')) return null; const c = splitCells(s, ','); return c.length > 1 && c.every(x => CSV_CELL.test(x.t)) ? c : null; };
  /** Ondalık virgülden bölünmüş mü? "Toplam 296.772,50 TL" iki hücre değildir. fits: hücre sayısı başlığınkiyle aynı ("₺19.167,12" iki hücre olabilir) */
  const splitsNumber = (c, fits) => c.some((x, i) => i && /^\d{1,2}(?:\s|$)/.test(x.t) && ((/\d\.\d{3}$/.test(c[i - 1].t) && !(fits && CSV_VALUE.test(x.t))) || (/\d$/.test(c[i - 1].t) && !CSV_VALUE.test(c[i - 1].t) && !CSV_VALUE.test(x.t))));
  /** Serbest metin hücresi de olan satır ("[AD_1],296772,ilk 3 ay; sonra"): boşluksuz virgül, tek başına duran etiket ve sayı ister. */
  const csvLoose = s => { if (!s.includes(',') || /,\s/.test(quoteFree(s))) return null; const c = splitCells(s, ','); return c.length > 1 && c.some(x => CSV_LABEL.test(x.t)) && c.some(x => CSV_VALUE.test(x.t)) && !splitsNumber(c) ? c : null; };
  /** Yapıştırılan tablo: her hücrenin başlığı ve sayfası. Dönüş: { at(konum) → { header, sheet, idx, cell } | null, cuts:[virgülle ayrılan hücrelerin sınırları], csv(konum) } */
  function tableAt(text, key, lang) {
    const C = restoreCtx(key), rows = [], cuts = [], csv = []; let pos = 0, block = [], head = null; // head: virgüllü tablonun gönderilen başlıkları taşıyan ilk satırı
    const bare = t => t.trim().replace(/^"([\s\S]*)"$/, '$1'); // başlık satırında etiket ve tutar olmaz; "2027", "1", "12" gibi yıl, ay ve sıra başlığı olabilir
    const headish = hs => hs.length > 1 && hs.some(h => /\p{L}/u.test(h)) && hs.every(h => !/^\[[^\]]*_\d+\]$/.test(h) && (!/^[-−]?\d[\d.,]*$/.test(h) || /^(?:(?:19|20)\d{2}|\d{1,2})$/.test(h)));
    const flush = () => {
      const d = block.length && block[0].d, cut = l => { const o = splitCells(l.s, d).map(c => ({ a: l.o + c.a, b: l.o + c.b, t: bare(c.t), q: /^\s*"/.test(c.t) })); if (d === '|' && /^\s*\|/.test(l.s)) { o.shift(); if (/\|\s*$/.test(l.s)) o.pop(); } return o; };
      const lines = block.map(cut), hs = lines.length ? lines[0].map(c => c.t) : [], isHead = headish(hs);
      const sheet = isHead ? C.sheetLike(hs) : null, token = lines.some(l => l.some(c => /^\\?\[[^\]]*\d\\?\]$/.test(c.t))), known = isHead && (sheet != null || hs.some(h => h && C.col(null, h)));
      const ok = d === ',' ? known || token || (isHead && lines.length > 1 && hs.some(h => C.cue.test(foldText(h)))) : lines.length > 1 && hs.length > 1 && (d !== ';' || known || token);
      if (ok) {
        const skip = isHead || (d !== ',' && !token) ? 1 : 0, n = hs.length, at = lines.map((l, i) => [l, i]).filter(([, i]) => i >= skip && !/^[\s|:-]+$/.test(block[i].s)), fit = at.filter(([l]) => d !== ',' || l.length === n).map(([l]) => l);
        const cols = answerColumns(key, skip ? sheet : null, skip ? hs : hs.map(() => ''), fit.map(l => l.map(c => c.t)), d === ',' ? 'en' : lang);
        for (const [l] of at) { const own = d !== ',' || l.length === n; l.forEach((c, i) => rows.push({ ...c, header: (own && skip && hs[i]) || '', sheet, idx: i, col: own ? cols[i] || {} : { ask: 'each' } })); } // hücre sayısı tutmayan satırın sütunu bilinemez
        if (d === ',') lines.forEach((l, j) => { const strict = !!head || !/,\s/.test(quoteFree(block[j].s)); l.forEach((c, i) => { if (i) cuts.push(c.a - 1, c.a); csv.push({ ...c, strict }); }); });
      }
      block = []; head = null;
    };
    while (pos <= text.length) {
      let e = text.indexOf('\n', pos); if (e < 0) e = text.length; let s = text.slice(pos, e), cells = null, d = '';
      if (head) { // başlığı bilinen tabloda satır, içindeki metne bakılmadan hücrelerine ayrılır
        if ((s.match(/"/g) || []).length % 2) for (let k = 0, e2 = e; k < 20 && e2 < text.length; k++) { e2 = text.indexOf('\n', e2 + 1); if (e2 < 0) e2 = text.length; const s2 = text.slice(pos, e2); if ((s2.match(/"/g) || []).length % 2 === 0) { if (splitCells(s2, ',').length === head) { s = s2; e = e2; } break; } } // tırnak içinde satır sonu
        const c = s.includes(',') ? splitCells(s, ',') : []; if (c.length > 1 && !splitsNumber(c, c.length === head) && (c.length === head || (c.some(x => CSV_LABEL.test(x.t)) && c.some(x => CSV_VALUE.test(x.t))))) { cells = c; d = ','; }
      }
      s = s.replace(/\r$/, '');
      if (!d) {
        const mixed = /[\t;|]/.test(s), loose = csvLoose(s);
        cells = s.includes('\t') || s.includes(';') ? (loose && !splitCells(s, s.includes('\t') ? '\t' : ';').some(x => CSV_LABEL.test(x.t)) ? loose : null) : csvCells(s) || loose;
        d = cells && (mixed ? cells === loose : true) ? ',' : s.includes('\t') ? '\t' : /^\s*\|.*\|/.test(s) || /\s\|\s/.test(s) ? '|' : s.includes(';') ? ';' : '';
      }
      if (!d || (block.length && (block[0].d !== d || (d === ',' && !head && block[0].n !== cells.length)))) flush();
      if (d) { block.push({ s, o: pos, d, n: cells ? cells.length : 0 }); if (d === ',' && block.length === 1) { const hs = cells.map(c => bare(c.t)); if (headish(hs) && (C.sheetLike(hs) != null || hs.some(h => h && C.col(null, h)))) head = hs.length; } }
      pos = e + 1;
    }
    flush(); const seek = l => { let i = 0; return p => { while (i > 0 && l[i] && l[i].a > p) i--; while (i < l.length && l[i].b < p) i++; const r = l[i]; return r && p >= r.a && p <= r.b ? r : null; }; };
    return { at: seek(rows), cuts, csv: seek(csv), cells: csv };
  }
  /**
   * Tırnaksız CSV hücresine virgüllü değer açıldıysa ("%5 indirimli 96.400,50 TL") hücre tırnağa alınır; yoksa değer iki sütuna bölünür.
   * parts: text'in parçaları, sırayla. Dönüş: yeni parçalar
   */
  function quoteCells(parts, cells, text) {
    const need = []; let pos = 0, i = 0; const len = p => (typeof p === 'string' ? p : p.t ? p.src : p.from).length, odd = p => typeof p !== 'string' && /[",\r\n]/.test(p.t ? p.v : p.on ? p.to : p.from);
    for (const p of parts) { if (odd(p)) { while (i < cells.length && cells[i].b < pos) i++; const c = cells[i]; if (c && c.strict && !c.q && pos >= c.a && pos <= c.b && need[need.length - 1] !== c) need.push(c); } pos += len(p); }
    if (!need.length) return parts;
    const out = []; pos = 0; i = 0; const range = c => { const s = text.slice(c.a, c.b); return [c.a + s.length - s.trimStart().length, c.b - (s.length - s.trimEnd().length)]; }, marks = need.map(range);
    for (const p of parts) {
      const end = pos + len(p);
      if (typeof p !== 'string') { while (i < marks.length && marks[i][1] <= pos) { out.push('"'); i++; } const m = marks[i]; if (m && pos === m[0]) out.push('"'); const esc = x => x.replace(/"/g, '""'); out.push(m && pos >= m[0] && pos < m[1] ? (p.t ? { ...p, v: esc(p.v) } : { ...p, from: esc(p.from), to: esc(p.to) }) : p); pos = end; continue; }
      let at = pos;
      while (at < end || (i < marks.length && marks[i][1] <= at && marks[i][1] <= end)) {
        const m = marks[i]; if (!m || m[0] >= end) { out.push(p.slice(at - pos)); at = end; break; }
        if (at < m[0]) { out.push(p.slice(at - pos, m[0] - pos)); at = m[0]; }
        if (at === m[0]) out.push('"');
        const to = Math.min(end, m[1]); if (to > at) out.push(p.slice(at - pos, to - pos).replace(/"/g, '""')); at = to;
        if (at === m[1]) { out.push('"'); i++; } else break;
      }
      pos = end;
    }
    while (i < marks.length && marks[i][1] <= pos) { out.push('"'); i++; }
    return out;
  }
  /** Başlık satırından, tablonun gönderildiği sayfa (CSV yanıtı için). */
  /** Bu sayfada bu başlık aynen gönderildi mi? Başlık ölçeklenmez, kaydırılmaz: içindeki "1 Ocak 2002" geri açarken de değişmez. */
  const sentHead = (key, sheet, text) => typeof text === 'string' && !!normHeader(text) && restoreCtx(key).rec.cols[sheet + '\u0001' + normHeader(text)] !== undefined;
  const headAt = (key, sheet) => restoreCtx(key).headAt(sheet);
  const sheetFor = (key, headers) => restoreCtx(key).sheetLike(headers);
  const PLAIN = { pre: '', sign: '-', suf: '' };
  /**
   * Bir metin parçasındaki sayı ve tarihleri değerlendirir. Dönüş: [{ index, text, ...parça }] (sıralı).
   * Yalnız bu oturumda ölçeklenen ya da kaydırılan değere bağlanabilen çevrilir; emin olunamayan unsure ile işaretlenir.
   */
  function scanValues(str, key, opts, placeOf, after) {
    const C = restoreCtx(key), out = [], lang = opts.lang, spans = [];
    if (!/\d/.test(str)) return out;
    const place = p => placeOf(p) || {}, cell = opts.place && opts.place.whole ? opts.place.st : null;
    for (const d of C.hasDay && opts.dates ? shiftDates(str, C, { lang, st: cell, sentOpen: !!opts.place && opts.place.st === 'o' }) : []) {
      spans.push([d.index, d.index + d.text.length]); const pl = place(d.index), r = !cell && pl.st ? shiftDates(d.text, C, { lang, st: pl.whole ? pl.st : null, sentOpen: pl.st === 'o' })[0] || d : d;
      out.push({ index: d.index, text: d.text, part: { date: true, from: d.text, to: r.to, on: !!r.on, unsure: !!r.unsure, stuck: !!r.stuck } });
    }
    for (const d of datesIn(str)) spans.push([d.index, d.index + d.text.length]);
    if (C.hasNum && opts.numbers) {
      if (Object.keys(C.rec.ranges).length) for (const m of str.matchAll(RANGE)) if (C.rec.ranges[rangeKey(m[0])]) spans.push([m.index, m.index + m[0].length]);
      for (const a of amountsIn(str, spans.length ? spans : [[-1, -1]], lang).list) {
        const pl = place(a.index), env = around(str, a, C), json = str.slice(Math.max(0, a.index - 80), a.index).match(/"([^"]{1,60})"\s*:\s*[-−]?$/), jk = json && headKind(json[1]);
        const st = pl.whole ? pl.st : json ? C.col(null, json[1]) : null, plain = !!json || (pl.csv && !pl.q && pl.whole);
        const named = !json && after && /^\s*[:=→]\s*[₺$€£]?\s?[-−]?$/.test(str.slice(0, a.index)); // "[OPERASYON_1]: 2047"
        if (json) { a.rs = [{ n: Number(a.text), k: decimalsOf(Number(a.text)), grp: '', dec: '.' }]; if (isNaN(a.rs[0].n)) continue; }
        const j = judgeNumber(a, C, { st: st === 's' || st === 'o' ? st : null, fmt: pl.whole ? pl.fmt : undefined, sep: pl.whole ? pl.sep : '', ask: pl.whole ? pl.ask : named ? 'each' : false, derived: pl.whole && pl.derived, lang, sentOpen: pl.st === 'o', unit: json ? !!jk : env.unit || (pl.whole && !!pl.kind), cue: json ? !jk && C.cue.test(foldText(json[1])) : env.cue || !!pl.cue || pl.st === 's' });
        const v = realNumber(j, a.mult, key.factor), to = formatNumber(v.n, v.k, plain ? { ...PLAIN, grp: '', dec: '.' } : { ...PLAIN, grp: j.r.grp || (j.grouped && j.r.n / a.mult < 1000 ? (j.r.dec === ',' ? '.' : ',') : ''), dec: j.r.dec });
        const tail = str.slice(a.index + a.text.length).match(/^\s?(?:(?:bin|milyon|milyar|million|billion|thousand|mn|mr|bn|k|m)(?!\p{L})\s?)?(?:(?:TL|TRY|USD|EUR|GBP)(?!\p{L})|[₺$€£])?/iu)[0].trimEnd();
        out.push({ index: a.index, text: a.text, part: { num: true, from: a.text, to, on: !!j.on, unsure: !!j.unsure, tail, ...(j.unsure && pl.header ? { where: pl.header } : {}) } });
      }
    }
    if (C.hasNum && opts.numbers && str.includes('%')) for (const m of str.matchAll(/(%[^\S\t\r\n]?[-−]?)(\d[\d.,]*\d|\d)|(\d[\d.,]*\d|\d)(?=[^\S\t\r\n]?%)/g)) {
      const text = m[2] || m[3], index = m.index + (m[1] || '').length, pl = place(index), rs = pl.whole && pl.st === 's' ? readNumber(text, lang) : []; if (!rs.length || out.some(o => o.index < index + text.length && index < o.index + o.text.length)) continue;
      // Ölçeklenen yüzde sütunu (1 Ocak 2027: geri açılmıyor, söylenmiyordu). Biçimi yüzde olmayan sütundaki yüzde yanıtın hesabıdır: dokunulmaz, söylenir.
      const fmt = (pl.fmt || []).filter(f => f.pct), a = { text, index, mult: 1, rs }, known = fmt.length || (!(pl.fmt || []).length && rs.some(r => C.rec.nums[canonNum(r.n)] !== undefined));
      const j = known ? judgeNumber(a, C, { st: 's', fmt, sep: pl.sep, lang }) : { r: rs[0], on: false, unsure: true }, v = realNumber(j, 1, key.factor);
      out.push({ index, text, part: { num: true, from: text, to: formatNumber(v.n, v.k, { ...PLAIN, grp: j.r.grp || (j.grouped ? (j.r.dec === ',' ? '.' : ',') : ''), dec: j.r.dec }), on: !!j.on, unsure: !!j.unsure, tail: '', ...(j.unsure && pl.header ? { where: pl.header } : {}) } });
    }
    return out.sort((x, y) => x.index - y.index);
  }
  /** Kullanıcının seçimi, sonra "emin olunamayanlar" tercihi (opts.unsure: 'on' | 'off'), sonra çekirdeğin kararı. */
  const decide = (p, id, opts) => { const s = (opts.numState || {})[id]; return p.stuck ? false : s !== undefined ? s : p.unsure && opts.unsure ? opts.unsure === 'on' : p.on; };
  /**
   * opts: { off:[etiket türü], numbers:bool, dates:bool, numState:{sıra:bool}, unsure:'on'|'off', lang, place }
   * Parçalar: metin | {v, t} (etiket) | {num:true, i, from, to, on, unsure} | {date:true, i, from, to, on, unsure, stuck}
   * unsure: [{ i, from, to, on, stuck }] — emin olunamayan sayı ve tarihler; ekranda listelenir, kullanıcı seçer.
   */
  function restoreText(text, key, opts = {}) {
    text = String(text);
    const acc = { parts: [], done: 0, dates: 0, nums: 0, blocked: 0, unknown: new Set(), held: new Set(), harmony: [], unsure: [], n: 0, d: 0, T: opts.T || tokenIndex(key), off: new Set(opts.off || []) };
    let last = 0;
    if (!opts.place) for (const [a, b] of jsonSpans(text)) { if (a > last) guardedPlain(text.slice(last, a), key, opts, acc); restoreJSONText(text.slice(a, b), key, opts, acc); last = b; }
    if (last < text.length) guardedPlain(text.slice(last), key, opts, acc);
    return { parts: acc.parts, done: acc.done, dates: acc.dates, nums: acc.nums, blocked: acc.blocked, unknown: [...acc.unknown], held: [...acc.held], harmony: [...new Set(acc.harmony)], unsure: acc.unsure };
  }
  /*
   * Dışarı istek atan formül (Tur 2, 19 Aralık): yanıt "=WEBSERVICE("https://…?q=[MUSTERI_1]")" gibi bir formül taşırsa geri açma
   * gerçek değeri formülün içine yazar; dosya Excel'de açılınca değer o adrese gider. Yapay zekâ (ya da ona sızan bir istem) bu
   * yolla maskelenen veriyi dışarı çıkarabilir. Böyle formülün içindeki etiket, sayı ve tarih açılmaz; kaç tane olduğu söylenir.
   */
  const NET_FN = /\b(?:WEBSERVICE|HYPERLINK|IMAGE|RTD|CALL|REGISTER(?:\.ID)?|FILTERXML|IMPORT(?:DATA|XML|HTML|RANGE|FEED)|STOCKHISTORY)\s*\(/i;
  const DDE = /(?:^|[\t;,|"'])\s*[=+\-@]\s*[\w.]+\|/;
  const FORMULA_CELL = /(?:^|[\t;,|"'])\s*[=+\-@]/;
  const riskyFormula = f => NET_FN.test(String(f)) || DDE.test(String(f));
  const riskyLine = l => FORMULA_CELL.test(l) && riskyFormula(l);
  /** Formül başlangıcının önüne kesme işareti: Excel'e yapıştırılınca ya da CSV açılınca formül değil yazı olur. */
  const neutralize = l => l.replace(/(^|[\t;,|"])(\s*)(?=[=+\-@])/g, "$1$2'");
  function guardedPlain(text, key, opts, acc) {
    if (!riskyLine(text)) return restorePlain(text, key, opts, acc);
    let buf = '';
    for (const line of text.split(/(?<=\n)/)) {
      if (!riskyLine(line)) { buf += line; continue; }
      if (buf) { restorePlain(buf, key, opts, acc); buf = ''; }
      // Sekmeyle ayrılmış satırda yalnız formül hücresi bırakılır; komşu hücreler yine açılır.
      for (const cell of line.split(/(\t)/)) { if (!cell) continue; if (cell !== '\t' && riskyLine(cell)) { acc.parts.push(neutralize(cell)); acc.blocked++; } else restorePlain(cell, key, opts, acc); }
    }
    if (buf) restorePlain(buf, key, opts, acc);
  }
  /** Bir sayı ya da tarih parçasını kullanıcının seçimiyle sonuçlandırır ve sayar. */
  function settle(acc, part, opts) {
    const id = part.num ? acc.n++ : 'd' + acc.d++, on = decide(part, id, opts), q = { ...part, i: id, on };
    if (on) acc[q.num ? 'nums' : 'dates']++;
    if (q.unsure) acc.unsure.push({ i: id, from: q.from + (q.tail || ''), to: q.to + (q.tail || ''), on, stuck: q.stuck, ...(q.where ? { where: q.where } : {}) });
    return q;
  }
  /** "296772,197848,30914": okunuşu kayıtta olmayan, parçaları olan virgüllü sayılar ayrı sayıdır. Dönüş: kesilecek konumlar */
  function listCuts(str, R) {
    const o = [];
    for (const m of str.matchAll(NUM_RE)) {
      const ps = m[0].split(','); if (ps.length < 2 || /[.\s]/.test(m[0]) || numReadings(m[0]).some(n => ['nums', 'sums', 'open'].some(k => R[k][canonNum(n)] !== undefined))) continue;
      const hits = ps.filter(p => p.length >= 3 && R.nums[canonNum(Number(p))] !== undefined).length;
      if (hits === ps.length || (hits && (ps.length > 2 || ps[1].length > 3))) { let at = m.index; for (const p of ps.slice(0, -1)) { at += p.length; o.push(at, at + 1); at++; } }
    }
    return o;
  }
  /** Düz metin: etiketler, sonra aradaki sayılar ve tarihler. Sonuç acc'ye eklenir. */
  function restorePlain(text, key, opts, acc) {
    const { T, off } = acc, out = []; let last = 0;
    const C = opts.dates || opts.numbers ? restoreCtx(key) : null, scan = C && (C.hasNum || C.hasDay);
    const table = opts.place || !/[\t|;,]/.test(text) ? null : tableAt(text, key, opts.lang);
    const label = (e, tok, src, at, end) => {
      // Cümle içinde metindeki yazılış ("412.345,50"), tek başına duran alanda değerin kendisi.
      const prose = e.txt && text.trim() !== src && /(?:^|[\s(“"'])$/.test(text.slice(Math.max(0, at - 1), at)) && /^(?:$|[\s.,;:)!?%'’”"₺$€£])/.test(text.slice(end, end + 1)); // "[TARIH_1]T10:00" ve iç içe JSON cümle değildir
      const form = formOf(key, e, text.slice(Math.max(0, at - 40), at), text.slice(end, end + 40)).replace(TYPED, '');
      let v = form || (prose ? e.txt : e.value); const c = table && table.csv(at);
      if (c && c.q) v = v.replace(/"/g, '""');
      out.push({ v, t: tok, src }); acc.done++;
    };
    for (const m of text.matchAll(BRACKET)) {
      if (m[2] && key.rec && key.rec.bare && key.rec.bare[m[2]] !== undefined) continue; // girdide zaten köşesiz duruyordu (sütun adı): dokunulmaz
      const list = m[2] ? (T.get(m[2]) ? [{ e: T.get(m[2]), tok: m[2], text: m[2] }] : null) : bracketParts(m[1].replace(/\\$/, ''), T);
      if (!list) { if (m[1] && holdsToken(m[1], T, key.rec && key.rec.bare)) acc.unknown.add(m[1].trim()); continue; } // sessiz kalınmaz
      const toks = list.filter(x => typeof x !== 'string');
      for (const x of toks) if (!x.e) acc.unknown.add(x.tok); else if (off.has(x.e.cat)) acc.held.add(x.tok);
      const open = toks.filter(x => x.e && !off.has(x.e.cat)); if (!open.length) continue;
      const end = m.index + m[0].length, all = open.length === toks.length;
      // "C:\\Users\\[AD_1]\\Belgeler": baştaki ters eğik çizgi yalnız kapanışta da varsa ("\\[AD_1\\]") markdown kaçışıdır; yoksa yolun parçasıdır, yerinde kalır.
      const esc = m[0][0] === '\\' && !/\\$/.test(m[1] || '') ? 1 : 0;
      if (toks.length === 1) { if (m.index + esc > last) out.push(text.slice(last, m.index + esc)); label(open[0].e, open[0].tok, m[0].slice(esc), m.index + esc, end); } else {
        // Liste: çözülenler yerine konur; parantez yalnız hepsi çözülünce kalkar.
        const a0 = text.indexOf('[', m.index); out.push(text.slice(last, a0)); let at = a0 + 1;
        if (!all) out.push('[');
        toks.forEach((x, i) => {
          const s = text.indexOf(x.text, at), gap = text.slice(at, s); if (gap) out.push(gap);
          at = s + x.text.length; if (x.e && !off.has(x.e.cat)) label(x.e, x.tok, (all && i === 0 ? '[' : '') + x.text + (all && i === toks.length - 1 ? text.slice(at, end) : ''), s, at); else out.push(x.text);
        });
        if (!all) out.push(text.slice(at, end));
      }
      last = end;
      const e = open[open.length - 1].e, bad = wrongSuffix(e.value, text.slice(last, last + 24));
      if (bad) acc.harmony.push(e.value + bad);
    }
    if (last < text.length) out.push(text.slice(last));
    if (!scan) { for (const p of table && table.cells.length ? quoteCells(out, table.cells, text) : out) acc.parts.push(p); return; }
    let off0 = 0, named = false; const done = []; let ci = 0;
    const cutsIn = (a, b) => { const o = []; if (table) { while (ci < table.cuts.length && table.cuts[ci] <= a) ci++; while (ci < table.cuts.length && table.cuts[ci] < b) o.push(table.cuts[ci++] - a); } return o; };
    for (const p of out) {
      const at0 = off0; off0 += typeof p === 'string' ? p.length : p.src.length;
      if (typeof p !== 'string') { done.push(p); named = true; continue; } const after = named; named = false;
      const placeOf = q => {
        if (opts.place) return opts.place; const csv = table && table.csv(at0 + q), c = table && table.at(at0 + q); if (!c) return csv ? { csv: true, q: csv.q } : null;
        return { ...c.col, header: c.header, csv: !!csv, q: c.q, whole: !/\p{L}{2}/u.test(c.t.replace(/\[[^\]]*\]/g, '').replace(NOT_LETTER_NUM, '').replace(new RegExp(`(?:${MON_SRC}|st|nd|rd|th)`, 'giu'), '')) };
      };
      const cuts = [...new Set(cutsIn(at0, off0).concat(p.includes(',') ? listCuts(p, C.rec).filter(k => { const c = placeOf(k); return !(c && c.whole && c.st === 's'); }) : []))].sort((x, y) => x - y);
      let from = 0;
      for (const to of [...cuts, p.length]) {
        const seg = p.slice(from, to), base = from; let l = 0; from = to;
        for (const x of scanValues(seg, key, opts, q => placeOf(base + q), after && !base)) { if (x.index > l) done.push(seg.slice(l, x.index)); l = x.index + x.text.length; done.push(settle(acc, x.part, opts)); }
        if (l < seg.length) done.push(seg.slice(l));
      }
    }
    for (const p of table && table.cells.length ? quoteCells(done, table.cells, text) : done) acc.parts.push(p);
  }
  /** Metindeki geçerli JSON parçaları: bütün yanıt, ``` bloğu, satırlar ya da açıklamalar arasındaki { … }. Dönüş: [[baş, son]] */
  function jsonSpans(text) {
    if (!/[{[]/.test(text) || !/[:,]/.test(text)) return [];
    const ok = (a, b) => { while (a < b && /\s/.test(text[a])) a++; while (b > a && /\s/.test(text[b - 1])) b--; if (!/[{[]/.test(text[a]) || !/[}\]]/.test(text[b - 1]) || b - a < 5) return null; try { const v = parseJSON(text.slice(a, b)); return v && typeof v === 'object' ? [a, b] : null; } catch { return null; } };
    const all = ok(0, text.length); if (all) return [all];
    const out = []; for (const m of text.matchAll(/```[\w-]*\r?\n([\s\S]*?)```/g)) { const a = m.index + m[0].indexOf('\n') + 1, x = ok(a, a + m[1].length); if (x) out.push(x); }
    if (out.length) return out;
    const a = text.search(/(?:^|\n)\s*[{[]/), b = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']')), mid = a >= 0 && b > a && ok(a, b + 1); if (mid) return [mid];
    let pos = 0; for (const l of text.split('\n')) { const x = ok(pos, pos + l.length); if (x) out.push(x); pos += l.length + 1; }
    return out;
  }
  /** JSON verisindeki her yolun hali (sütun gibi): dizideki kayıtlar satır sayılır. Dönüş: yol → { st, derived, kind, cue } */
  function structColumns(data, key) {
    const tables = new Map(), cols = new Map();
    const visit = (v, path) => {
      if (Array.isArray(v)) { v.forEach(x => visit(x, path + '[]')); if (v.some(x => x === null || typeof x !== 'object')) { if (!tables.has(path + '[]#')) tables.set(path + '[]#', { base: '', rows: [], one: path + '[]' }); for (const x of v) if (x === null || typeof x !== 'object') tables.get(path + '[]#').rows.push([litNum(x)]); } return; }
      if (!v || typeof v !== 'object') return;
      const base = path ? path + '.' : ''; if (!tables.has(path)) tables.set(path, { base, rows: [] }); tables.get(path).rows.push(v);
      for (const k of Object.keys(v)) visit(v[k], base + k);
    };
    visit(data, '');
    for (const t of tables.values()) {
      if (t.one) { cols.set(t.one, answerColumns(key, null, [lastSeg(t.one)], t.rows, undefined, [t.one]).map(c => ({ ...c, ask: c.st ? false : 'each' }))[0]); continue; }
      const ks = [...new Set(t.rows.flatMap(o => Object.keys(o).filter(k => o[k] === null || typeof o[k] !== 'object')))], paths = ks.map(k => t.base + k);
      answerColumns(key, null, ks, t.rows.map(o => ks.map(k => litNum(o[k]))), undefined, paths).forEach((c, i) => cols.set(paths[i], c));
    }
    return cols;
  }
  /** Listenin başına her sütundan (ya da yerden) birer örnek alır: 200 satırlık tek sütun, kısa listede ötekileri saklamasın. */
  function spreadList(list) {
    const n = new Map(), rank = list.map(u => { const w = String(u.where || u.at || '').replace(/\d+$/, ''), k = n.get(w) || 0; n.set(w, k + 1); return w ? k : 0; });
    return list.map((u, i) => [u, rank[i], i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
  }
  const jsonEsc = s => JSON.stringify(String(s)).slice(1, -1);
  /** Geçerli JSON metni, biçimi bozulmadan: sayılar JSON yazımıyla, adlar kaçışlı yazılır; oran ("pay":0.565) sayı olarak okunur. */
  function restoreJSONText(src, key, opts, acc) {
    const cols = structColumns(parseJSON(src), key), C = restoreCtx(key), TOK = new RegExp(JSON_TOK.source, 'y'); let i = 0, last = 0;
    const emit = (a, b, ps) => { if (a > last) acc.parts.push(src.slice(last, a)); acc.parts.push(...ps); last = b; };
    const skip = () => { while (/\s/.test(src[i])) i++; };
    const str = () => { TOK.lastIndex = i; const t = TOK.exec(src)[0], a = i; i += t.length; return { a, b: i, raw: t.slice(1, -1) }; };
    const text = ({ a, b, raw }, col) => {
      if (!/\d/.test(raw)) return;
      const one = col && raw.match(/^\s*\[([^[\]\n]{1,80})\]\s*$/), e = one ? acc.T.get(tokenForm(one[1])) : null;
      if (e && !acc.off.has(e.cat) && (e.n != null || e.lit)) { acc.done++; emit(a, b, [{ v: e.lit ? e.value : String(e.n), t: e.token, src: src.slice(a, b) }]); return; }
      const v = raw.includes('\\') ? JSON.parse('"' + raw + '"') : raw, sub = { ...acc, parts: [] }, whole = !!parseNumber(v, opts.lang) || !!parseDate(v);
      restorePlain(v, key, col ? { ...opts, place: { ...col, whole } } : { ...opts, numbers: false, dates: false, place: {} }, sub);
      for (const k of ['done', 'dates', 'nums', 'n', 'd']) acc[k] = sub[k];
      if (sub.parts.every(p => typeof p === 'string')) return;
      emit(a + 1, b - 1, sub.parts.map(p => (typeof p === 'string' ? jsonEsc(p) : p.t ? { ...p, v: jsonEsc(p.v) } : { ...p, from: jsonEsc(p.from), to: jsonEsc(p.to) })));
    };
    const value = path => {
      skip(); const c = src[i];
      if (c === '{') { i++; skip(); while (src[i] !== '}') { const k = str(); text(k, null); skip(); i++; value(path ? path + '.' + JSON.parse('"' + k.raw + '"') : JSON.parse('"' + k.raw + '"')); skip(); if (src[i] === ',') { i++; skip(); } } i++; return; }
      if (c === '[') { i++; skip(); while (src[i] !== ']') { value(path + '[]'); skip(); if (src[i] === ',') { i++; skip(); } } i++; return; }
      if (c === '"') { text(str(), cols.get(path) || {}); return; }
      const m = /[^\s,\]}]+/y; m.lastIndex = i; const t = m.exec(src)[0], a = i; i += t.length; const n = Number(t);
      if (!opts.numbers || !C.hasNum || isNaN(n) || !n || !/^-?\d/.test(t) || Math.abs(n) > Number.MAX_SAFE_INTEGER) return;
      const r = numberCell(n, C, key, { ...opts, col: cols.get(path) || {} }), where = path.replace(/^(?:\[\])+\.?/, ''); emit(a, i, [settle(acc, { num: true, from: t, to: String(r.to), on: !!r.on, unsure: !!r.unsure, tail: '', ...(r.unsure && where ? { where } : {}) }, opts)]);
    };
    value(''); if (last < src.length) acc.parts.push(src.slice(last));
  }
  /**
   * Ölçeklenmiş sayıyı katsayıya bölerken: maskeli değerin son hanesi ±0,5 belirsizdir, bölünce bu ±0,5/katsayı olur.
   * Bu pencerenin içindeki en yuvarlak değeri seçeriz: 411999,996 → 412000.
   */
  function roundest(real, d, factor) {
    const tol = 0.5 * 10 ** -d / factor + Math.min(1e-9, Math.abs(real) * 1e-9);
    for (let k = 0; k <= d + 2; k++) { const r = Math.round(real * 10 ** k) / 10 ** k; if (Math.abs(r - real) <= tol) return { n: r, k }; }
    return { n: real, k: d };
  }
  const restoredToText = parts => parts.map(p => typeof p === 'string' ? p : p.t ? p.v : p.date || p.num ? (p.on ? p.to : p.from) : '').join('');

  /** Emin olunamayanların ekranda gereken özeti: sayılar, ilk 12 örnek, seçilebilir olan var mı. */
  const unsureSum = list => ({ n: list.length, on: list.filter(u => u.on).length, show: spreadList(list).slice(0, 12), free: list.some(u => !u.stuck) });
  /**
   * restoreText'in ekrana gereken hali: metnin tamamı (kopyalama için) ve ilk `max` karakterlik parçalar. Arka plan
   * hesaplayıcısından sayfaya yüz binlerce parça taşınmaz (30 Aralık 2026: 200.000 satırlık yanıt sekmeyi 189 sn dondurdu).
   */
  function restoreView(text, key, opts, max) {
    const r = restoreText(text, key, opts), parts = []; let shown = 0, cut = false;
    for (const p of r.parts) {
      if (shown > max) { cut = true; break; }
      if (typeof p === 'string') { const c = p.slice(0, max - shown + 1); parts.push(c); shown += c.length; } else { parts.push(p); shown += 20; }
    }
    return { ...r, parts, cut: cut || shown > max, full: restoredToText(r.parts), unsure: unsureSum(r.unsure) };
  }

  /** Tek sayı değeri (Excel hücresi, JSON sayısı): { to, on, unsure } ya da { skip }. opts.col: answerColumns'un verdiği sütun hali */
  function numberCell(value, C, key, opts) {
    const col = opts.col, st = col.st, a = { text: String(Math.abs(value)), mult: 1, num: true, cur: !!opts.cur, rs: [{ n: Math.abs(value), k: decimalsOf(value), grp: '', dec: '.' }] };
    const j = judgeNumber(a, C, { st: st === 's' || st === 'o' ? st : null, fmt: col.fmt, derived: col.derived, ask: col.ask, lang: opts.lang, cue: !col.kind && (col.cue || !!opts.cue || (!!opts.label && C.cue.test(foldText(opts.label)))), unit: !!col.kind });
    if (col.stray && !opts.cur && j.on) { j.on = false; j.unsure = true; }
    if (opts.pct && st !== 's' && j.real === undefined) return { skip: true };
    return { to: Math.sign(value) * realNumber(j, 1, key.factor).n, on: decide({ on: j.on, unsure: j.unsure }, 0, { unsure: opts.unsure }), unsure: j.unsure };
  }
  /** Etiketin bu yerdeki asıl yazılışı (kayıtta varsa). Yapay zekâ cümleyi değiştirdiyse bulunmaz ve değerin kendisi yazılır. */
  const formOf = (key, e, before, after) => (key.rec && key.rec.forms && key.rec.forms[formKey(e.token, before, after)]) || '';
  /**
   * Excel hücresi, JSON ya da XML alanı için geri açma. header: hücrenin sütun başlığı.
   * opts'a ek: sheet (dosyadaki sayfa adı), idx (sütun sırası), path (alan yolu), cue (satır etiketi tutar diyor), cur (para biçimli hücre), pct (yüzde biçimli)
   * Dönüş: { value, changed, unknown, unsure:[{from,to,on}] }
   */
  /** Aynı etiketi alan farklı yazılışlardan bu hücreye ait olanı: önce hücrenin yeri, sonra başlığı. */
  function writingAt(key, opts, token, header) {
    const r = key.rec; if (!r || !r.at) return undefined;
    const a = opts.at != null && opts.sheet != null ? r.at[opts.sheet + '\u0001' + opts.at] : null; if (a && a[0] === token) return a[1];
    return header != null && r.heads ? r.heads[token + '\u0001' + normHeader(header)] : undefined;
  }
  function restoreValue(value, key, opts, header) {
    const C = restoreCtx(key), none = { value, changed: 0, unsure: [] }, kind = headKind(header);
    const col = opts.col || { st: header != null || opts.path != null ? C.col(opts.sheet, header, opts.idx, opts.path) : null, fmt: C.fmt(opts.sheet, header, opts.idx, opts.path), kind, cue: !kind && header != null && C.cue.test(foldText(header)) }, st = col.st;
    if (typeof value === 'number') {
      if (!opts.numbers || !C.hasNum || !value) return none;
      const { to, on, unsure, skip } = numberCell(value, C, key, { ...opts, col }); if (skip) return none; const j = { unsure };
      return { value: on ? to : value, changed: on ? 1 : 0, unsure: j.unsure ? [{ from: value, to, on }] : [] };
    }
    if (value instanceof Date) {
      if (!opts.dates || !C.hasDay || isNaN(value)) return none;
      const ymd = [value.getFullYear(), value.getMonth() + 1, value.getDate()], k = dayKey(...ymd), real = C.rec.days[k], open = C.rec.openDays[k];
      const on0 = st === 'd' ? !(open && !real) : real ? true : !open && st !== 'o', unsure = st !== 'd' && (real ? !!open || st === 'o' : on0);
      const on = decide({ on: on0, unsure }, 0, { unsure: opts.unsure }), [y, m, d] = real ? real.split('-').map(Number) : ymdOf(addDays(new Date(Date.UTC(ymd[0], ymd[1] - 1, ymd[2])), -key.dayShift));
      const to = new Date(y, m - 1, d, value.getHours(), value.getMinutes(), value.getSeconds(), value.getMilliseconds());
      return { value: on ? to : value, changed: on ? 1 : 0, unsure: unsure ? [{ from: fmtLocal(value, opts.lang), to: fmtLocal(to, opts.lang), on }] : [] };
    }
    if (typeof value !== 'string') return none;
    if (riskyLine(value)) return { value: neutralize(value), changed: 1, blocked: 1, unsure: [] };
    // Hücrenin tamamı tek etiketse ve değer Excel'de sayı ya da tarihse hücre yine sayı ya da tarih olur.
    const one = (opts.typed || opts.at != null) && !(opts.off || []).length && value.match(/^\s*\\?\[([^[\]\n]{1,80})\]\s*$/), e1 = one ? (opts.T || tokenIndex(key)).get(tokenForm(one[1].replace(/\\$/, ''))) : null;
    const w = e1 ? writingAt(key, opts, e1.token, header) : undefined, [, lead, tail] = one ? value.match(/^(\s*)[\s\S]*?(\s*)$/) : [];
    if (w !== undefined) return { value: typeof w === 'string' ? lead + w.trim() + tail : w, changed: 1, entry: e1, unsure: [] };
    const form = opts.typed && e1 && formOf(key, e1, '', ''); if (form && form[0] !== TYPED) return { value: lead + form + tail, changed: 1, entry: e1, unsure: [] };
    if (!opts.typed) { /* CSV: hücre metindir, aşağıda yazılışıyla açılır */ } else
    if (e1 && e1.b != null) return { value: e1.b, changed: 1, entry: e1, unsure: [] };
    if (e1 && e1.n != null) return { value: e1.n, changed: 1, entry: e1, unsure: [] };
    if (e1 && e1.lit && opts.typed === 'json') return { value: LIT + e1.value, changed: 1, entry: e1, unsure: [] };
    if (e1 && e1.d && opts.typed === true) return { value: rawOf(e1), changed: 1, entry: e1, unsure: [] };
    const whole = !!parseNumber(value, opts.lang) || !!parseDate(value), r = restoreText(value, key, { T: opts.T, off: opts.off, numbers: opts.numbers, dates: opts.dates, unsure: opts.unsure, lang: opts.lang, place: { ...col, whole, cue: col.cue || !!opts.cue || (!col.kind && !!opts.label && C.cue.test(foldText(opts.label))) } });
    const changed = r.done + r.dates + r.nums;
    return { value: changed ? restoredToText(r.parts) : value, changed, unknown: r.unknown, unsure: r.unsure, blocked: r.blocked };
  }
  /** Excel eklentisi tarihleri seri sayı olarak görür: gün kısmı geri kaydırılır, saat kesri kalır. */
  function restoreSerial(n, key, opts, header) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5), r = restoreValue(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), key, opts, header);
    return r.changed ? { ...r, value: Math.round(Date.UTC(r.value.getFullYear(), r.value.getMonth(), r.value.getDate()) / 864e5) + 25569 + (n - Math.floor(n)) } : { ...r, value: n };
  }
  /**
   * Yapay zekânın eklediği formül: tırnak içindeki etiketler gerçek değere, maskeli sayfa adları gerçek ada, bu oturumda üretilmiş
   * sabitler gerçek sayıya döner. Dönüş: { formula, changed, unknown, unsure } (unsure: kayıtta olmayan büyük sabitler)
   */
  function restoreFormula(f, key, opts = {}, names = key.sheetNames) {
    if (riskyFormula(f) || riskyFormula('=' + f)) return { formula: String(f), changed: 0, unknown: [], unsure: [], blocked: 1 };
    const C = restoreCtx(key), unsure = [], unknown = new Set(); let changed = 0;
    const sheet = n => { const real = names[n]; if (!real) return null; changed++; return /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(real) && !/^[A-Z]{1,3}\d+$|^R\d*C\d*$/i.test(real) ? real : `'${real.replace(/'/g, "''")}'`; };
    const formula = String(f).replace(/"((?:[^"]|"")*)"|'((?:[^']|'')+)'!|([\p{L}_][\p{L}\p{N}_.]*)!|(\$?[A-Za-z]{1,3}\$?\d+(?![\p{L}\p{N}_(])|[\p{L}_][\p{L}\p{N}_.]*)|(\d+(?:\.\d+)?)(?:[eE][+-]?\d+)?(%?)/gu, (m, q, s1, s2, ref, num, pct) => {
      if (q !== undefined) {
        const t = q.replace(/""/g, '"'), r = restoreText(t, key, { ...opts, numbers: false, dates: opts.dates, numState: {} }); r.unknown.forEach(u => unknown.add(u));
        if (!r.done && !r.dates) return m; changed++; return '"' + restoredToText(r.parts).replace(/"/g, '""') + '"';
      }
      if (s1 !== undefined || s2 !== undefined) { const r = sheet((s1 || s2).replace(/''/g, "'")); return r ? r + '!' : m; }
      if (ref !== undefined || pct || !opts.numbers || !C.hasNum || !/^\d+(?:\.\d+)?$/.test(m)) return m;
      const n = Number(num), hit = C.rec.nums[canonNum(n)]; if (n < 100 && (hit === undefined || Number.isInteger(n))) return m;
      if (C.rec.open[canonNum(n)] && hit === undefined) return m;
      const to = hit !== undefined ? numOf(hit) : roundest(n / key.factor, decimalsOf(n), key.factor).n, sure = hit !== undefined && !C.rec.open[canonNum(n)], on = decide({ on: hit !== undefined, unsure: !sure }, 0, { unsure: opts.unsure });
      if (!sure) unsure.push({ from: num, to: String(to), on });
      if (!on) return m; changed++; return String(to);
    });
    return { formula, changed, unknown: [...unknown], unsure };
  }

  /**
   * Etiketten sonra gelen ek gerçek değere uyuyor mu? ünlü uyumu ("Köprü'un"), kaynaştırma harfi ("Köprü'e" → 'ye), fazladan y/n ("Yol'ya").
   * Kesmesiz yazılmış ek ("[OPERASYON_1]un") de bakılır. Dönüş: uymayan ek (yazıldığı gibi) ya da ''.
   */
  function wrongSuffix(value, after) {
    const m = after.match(/^(['’]?)(\p{L}+)/u), v = tl(value).match(/[aıoueiöü]/g); if (!m || !v || /[\d\p{P}]$/u.test(value)) return '';
    const s = tl(m[2]), sv = s.match(/[aıoueiöü]/g); if (!sv || (!m[1] && (!SFX.test(foldText(s)) || m[2] !== s))) return '';
    const allowed = { a: 'aı', ı: 'aı', o: 'au', u: 'au', e: 'ei', i: 'ei', ö: 'eü', ü: 'eü' }[v[v.length - 1]], open = /[aıoueiöü]$/.test(tl(value));
    const ok = /^(?:ki|yken|ken)/.test(s) || allowed.includes(sv[0]);
    return ok && !(open ? /^[aıoueiöü]/.test(s) : /^(?:y[aıeiuü]|n[ıiuü]n)/.test(s)) ? '' : m[0];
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
    // Aynı numaranın +90'lı ve 0'lı yazılışı tek girdidir (1.3.0); eski anahtarın girdileri yeni adlarıyla bulunur.
    for (const [old, e] of Object.entries(k.entries || {})) if (/^TEL\|\d+$/.test(old)) { const nk = 'TEL|' + telKey(old.slice(4)); if (nk !== old && !k.entries[nk]) { delete k.entries[old]; k.entries[nk] = Object.assign({}, e, { key: nk }); } }
    if (k.rec) k.rec = Object.assign(newRec(), k.rec);
    // 1.3.5'ten önceki anahtar başlıkları eski biçimde ("birim fiyat", "maaş") saklıyordu; ortak başlık anahtarına çevrilir
    // ("birim_fiyat", "maas"). Çeviri aynı anahtarı değiştirmez, iki kez çalışması zararsızdır.
    const heads = x => Object.assign({ headers: [] }, x, { headers: [...new Set(((x && x.headers) || []).map(normHeader).filter(Boolean))] });
    if (k.rec && k.rec.cols) {
      const cols = {};
      for (const [key0, st] of Object.entries(k.rec.cols)) {
        const i = key0.indexOf('\u0001'), h = i < 0 ? '' : key0.slice(i + 1);
        const nk = i < 0 || h[0] === '#' || h[0] === '/' ? key0 : normHeader(h) ? key0.slice(0, i + 1) + normHeader(h) : null; if (!nk) continue;
        cols[nk] = cols[nk] !== undefined && cols[nk] !== st ? '?' : st;
      }
      k.rec.cols = cols;
    }
    return Object.assign(base, k, { scaled: heads(k.scaled), dated: heads(k.dated), sheetNames: k.sheetNames || {}, excluded: k.excluded || [] });
  }
  /** Yüklenen anahtarda bu oturumdakiyle aynı etiketi başka değere vermiş olanlar: [etiket]. Birleştirilince bu oturumun değeri geçerli kalır. */
  function keyClashes(a, b) { const other = clashOf(a); return Object.values(b.entries).filter(e => !a.entries[e.key] && other(e)).map(e => e.token); }
  /** Girdinin etiketi, ya da ad parçasıysa kişisinin numarası, bu anahtarda başkasına mı ait? Parça yanlış kişinin numarasıyla girerse iki kişi karışırdı. */
  function clashOf(key) { const m = new Map(Object.values(key.entries).map(e => [e.token, e.key])), is = (t, k) => m.has(t) && m.get(t) !== k; return e => is(e.token, e.key) || (!!e.parent && is(e.token.replace(/(_\d+)_(?:ILK|SON|FIRST|LAST)(?:_\d+)?$/, '$1'), e.parent)); }
  /** Birden çok anahtarı birleştirir (bu oturumda kullanıldıysa ilk anahtarın katsayısı ve kaydırması korunur). */
  function mergeKeys(into, other) {
    // Bu oturumda henüz sayı ölçeklenmediyse (tarih kaydırılmadıysa) yüklenen anahtarın katsayısı geçerli olur: eski dosyalar onunla açılır.
    ensureRec(into); const own = k => into[k].headers.length > 0;
    if (!own('scaled') && other.scaled.headers.length) { into.factor = other.factor; into.scaled.headers.push(...other.scaled.headers); }
    if (!own('dated') && other.dated.headers.length) { into.dayShift = other.dayShift; into.dated.headers.push(...other.dated.headers); }
    for (const n in other.sheetNames) if (!into.sheetNames[n]) into.sheetNames[n] = other.sheetNames[n];
    if (other.rec) mergeRec(into, other.rec); else if (other.scaled.headers.length || other.dated.headers.length) mergeRec(into, { ...newRec(), partial: true });
    const other1 = clashOf(into), add = Object.entries(other.entries).filter(([k, e]) => !into.entries[k] && !other1(e)); for (const [k, e] of add) into.entries[k] = e;
    for (const k of other.excluded) if (!into.excluded.includes(k)) into.excluded.push(k);
    return into;
  }

  /* ---------------- 10. Tablo okuma yardımcıları ---------------- */
  /**
   * Excel'den kopyalanan ya da CSV metnini satır/sütun dizisine çevirir. Ayraç ve ayrıştırma ortak paketten (ayracBul,
   * csvAyristir): tırnak yalnız hücre başında açılır ('12" boru' düz metindir), tırnak içindeki satır sonu hücrede kalır.
   * tabloOku kullanılmaz: maskeleme aracı satır atlamamalı (boş ve örnek satır, başlığın üstündeki satırlar çıktıda da yerinde kalır).
   */
  /** Ayraç ortak paketten. Başlığı sekmeyle bölünmüş metin (Excel'den kopyalanan) hücrede virgül geçse de sekmelidir: "Kişi⇥Bölge" altında kısa yazılmış "Ulu, Sezgin". */
  function tabloAyraci(src) { const d = IA.ayracBul(src), bas = d === '\t' ? '' : (src.match(/[^\r\n]*\S[^\r\n]*/) || [''])[0]; return /[^\s"]"?\t"?[^\s"]/.test(bas) && !bas.includes(d) ? '\t' : d; }
  function parseTable(text) {
    const src = String(text).replace(/^\uFEFF/, '');
    if (!src.trim()) return null;
    const ayrac = tabloAyraci(src), ham = IA.csvAyristir(src, ayrac), rows = ham.map(r => r.map(c => c.trim()));
    while (rows.length && rows[rows.length - 1].every(c => !c)) rows.pop();
    if (!rows.length) return null;
    const u = tutmayanSatir(ham, ayrac); if (u) Object.defineProperty(rows, 'tutmayan', { value: u }); // sayılmaz özellik: satır dizisi eskisi gibi karşılaştırılır
    return rows;
  }
  /**
   * Alan sayısı başlıkla tutmayan ya da hücreleri kaymış görünen satırlar: { n, ilk, beklenen } ya da null. Satır atlanmaz, yalnız söylenir: kayan satırda
   * gizlenecek değer seçilmemiş yan sütuna düşmüş ve açık kalmış olabilir. Boş son hücresi yazılmamış satır sağlamdır, söylenmez.
   */
  function tutmayanSatir(ham, ayrac) {
    if (ham.length < 2 || !ham.some(r => r.length > 1)) return null;
    let bi; try {
      bi = IA.baslikBul(ham).indeks; if (bi < 0) return null; const d = IA.alanSayisiDenetle(ham, bi, ayrac), l = d.atlananlar.map(a => a.satir).concat(...d.uyarilar.filter(u => u.kod === 'kayma-supheli').map(u => u.satirlar)).sort((a, b) => a - b);
      return l.length ? { n: l.length, ilk: l[0], beklenen: d.genislik } : null;
    } catch (e) {
      if (!(e instanceof IA.IceAktarmaHatasi) || !e.ayrinti) return null; const B = e.ayrinti.beklenen; // satırların yarısından çoğu başlıktan uzun
      const ilk = ham.findIndex((r, i) => i > bi && r.length > B && r.slice(B).some(c => c.trim())); return { n: e.ayrinti.sayi, ilk: ilk + 1, beklenen: B };
    }
  }
  /** Kitabı her satırı aynı genişlikte, metin hücreli hale getirir. */
  /**
   * Kitabı her satırı aynı genişlikte, metin hücreli hale getirir.
   * pos: { r:[Excel satır no (0'dan)], c0: ilk sütun } — biçimi koruyan çıktıda hücreyi asıl yerine yazmak için.
   */
  function makeSheet(name, rows, raw, pos, hidden) {
    const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const fix = rs => rs.map(r => { const x = r.slice(); while (x.length < w) x.push(''); return x; });
    return { name: String(name), rows: fix(rows).map(r => r.map(v => v == null ? '' : String(v))), raw: raw ? fix(raw) : null, w, pos: pos || null, hidden: !!hidden, ...(rows.tutmayan ? { tutmayan: rows.tutmayan } : {}) };
  }


  /* ---------------- 11. Çok parçalı metin (Word, PowerPoint, PDF) ---------------- */
  /**
   * Birçok metni tek defterle maskeler: aynı değer her paragrafta aynı etiketi alır.
   * İki tur çalışır: ilk turda bulunan bir ad, ikinci turda önceki paragraflarda da gizlenir.
   */
  function maskTexts(texts, key, opts = {}) {
    const reserved = new Set();
    for (const t of texts) reserve(reserved, t);
    const led = makeLedger(key, reserved, opts.lang);
    const run = () => { const ctx = textCtx(key, led, opts); if (ctx.auto) { ctx.own = ownParts(ctx.finder.items); ctx.allText = texts.join('\n'); } ctx.tekil = led.tekil = birKez(() => tekilAdlar(texts, ctx.finder.items.map(x => x.v))); return { ctx, rows: texts.map(t => { if (!t || !/[\p{L}\p{N}]/u.test(t)) return { parts: [t], near: [] }; try { return analyzeString(t, key, led, opts, false, ctx); } catch { return { parts: gizliParca(led, t, opts.lang), near: [] }; } }) }; };
    run();
    for (const k in led.counts) led.counts[k] = 0;
    const { ctx, rows } = run(), parts = rows.map(r => r.parts);
    for (const k in led.counts) if (!led.counts[k]) delete led.counts[k];
    const maybe = rows.flatMap((r, i) => (r.maybe || []).map(x => Object.assign({ i, text: x.text }, x.ayni ? { ayni: true } : null))), PT = pieceLog(), near0 = rows.flatMap((r, i) => r.near.filter(m => m.kind !== 'pieceSum' || (PT.merge({ kind: 'pieceSum', value: m.text, where: i, n: m.n, keys: m.keys }), false)).map(m => ({ i, value: m.word || m.text, label: m.item.label, kind: m.kind })));
    // Parça özeti paragraf başına değil belge başına tektir: "Demir: 3 adın parçası, 41 kez".
    const near = near0.filter(x => x.kind === 'piece').concat(PT.sums().map(e => ({ i: e.where, value: e.value, label: 'AD', kind: 'pieceSum', n: e.n, owners: e.owners })), near0.filter(x => x.kind !== 'piece'));
    // Gizlenen değer iki paragrafa bölünmüşse ("Zümrüt" / "Konak") tek tek bakınca görünmez: çıktı birleştirilip bir kez daha aranır.
    if (texts.length > 1 && ctx.finder.size) {
      const outs = parts.map(partsToText), joined = outs.join('\n'); let at = 0, i = 0;
      for (const m of ctx.finder.find(joined)) if (m.sure && m.text.includes('\n')) { while (at + outs[i].length < m.index) at += outs[i++].length + 1; near.push({ i, value: m.text.replace(/\s+/g, ' '), label: m.item.label, kind: 'split' }); }
    }
    const log = recorder(led); for (const ps of parts) log.parts(ps); log.end();
    return { parts, added: led.fresh, counts: led.counts, keyUpdates: { rec: log.rec }, near, maybe, finder: ctx.finder, hidden: parts.reduce((a, ps) => a + ps.filter(p => typeof p !== 'string').length, 0) };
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
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\]\s*(?=>))*>|<(\/?)([\p{L}_][\p{L}\p{N}\p{M}_.:-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/gu;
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
   * Bayttan metin (CSV, TSV, TXT, JSON, XML dosyası). Kodlama ortak paketten (metinCoz): BOM, katı UTF-8, olmazsa Türkçe
   * Windows (windows-1254, Excel'in "CSV" kaydı). Dönüş: { text, enc }; enc paketin kodlama adıdır (utf-8, utf-8-bom,
   * utf-16le, utf-16be, windows-1254) ya da XML'in bildirdiği kodlama. Sırdaş'a özgü olan: UTF-8 olmayan XML kendi bildirdiği
   * kodlamayla okunur (paket XML bildirimine bakmaz); boş dosya boş metindir. .xlsx/.ods bu yoldan geçmez (SheetJS okur).
   * Metin olmayan dosya (program, resim, "CSV" adlı zip) reddedilir: limitError('not_text') (1.2.8, hoyrat testi).
   */
  function decodeText(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let r;
    try { r = IA.metinCoz(u); }
    catch (e) { if (e && e.kod === 'bos') return { text: '', enc: 'utf-8' }; if (e instanceof IA.IceAktarmaHatasi) throw limitError('not_text', { reason: e.kod }); throw e; }
    if (r.kodlama === 'windows-1254') {
      const head = String.fromCharCode(...u.subarray(0, 200)).match(/^<\?xml[^>]*encoding=["']([\w-]+)["']/);
      if (head && !/utf-?8/i.test(head[1])) { try { return { text: new TextDecoder(head[1]).decode(u), enc: head[1].toLowerCase() }; } catch { /* bilinmeyen ad */ } }
    }
    return { text: r.metin, enc: r.kodlama };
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
    if (kind === 'jsonl') { text = linesToJSON(text); kind = 'json'; }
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
    if (kind === 'jsonl') { const r = maskStruct(linesToJSON(text), 'json', key, cfg); return { ...r, masked: jsonToLines(r.masked) }; }
    if (kind === 'xml') text = asUtf8(text);
    const lang = cfg.lang || 'tr', rules = cfg.rules || {}, prop = cfg.propagate !== false, hideNear = prop && !!cfg.hideNear;
    const excluded = new Set(key.excluded);
    const reserved = reserve(new Set(), text);
    const led = makeLedger(key, reserved, lang);
    const stats = { hidden: 0, spread: 0, auto: 0, scaled: 0, bucketed: 0, dated: 0, grouped: 0, dropped: [] };
    const log = recorder(led), keyUpdates = { scaled: [], dated: [], sheetNames: {}, rec: log.rec };
    const fields = structFields(text, kind), data = kind === 'json' ? parseJSON(text) : null, nodes = kind === 'json' ? null : xmlScan(text, { attrs: true, elements: true, extras: true });
    const eachValue = fn => { if (kind === 'json') walkJSON(data, (p, v) => fn(p, litNum(v))); else for (const n of nodes) if (n.kind === 'text' || n.kind === 'attr') fn(n.path, n.value); };
    const steps = {}, pool = new Map(), more = {}, order = {}, sums = {}, seenScaled = {}, slash = {};
    for (const f of fields) {
      const a0 = (rules[f.path] || {}).action, st = { scale: 's', date: 'd', bucket: 'b', tag: 't' }[a0] || 'o', hk = '\u0001' + normHeader(f.name);
      if (a0 !== 'drop') { log.rec.cols['\u0001/' + f.path] = st; log.rec.cols[hk] = log.rec.cols[hk] && log.rec.cols[hk] !== st ? '?' : st; }
      const r = rules[f.path]; if (!r) continue;
      if (r.action === 'scale') keyUpdates.scaled.push(normHeader(f.name));
      if (r.action === 'date') keyUpdates.dated.push(normHeader(f.name));
      if (r.action === 'drop') stats.dropped.push(f.path);
      if (r.action === 'bucket') steps[f.path] = 0;
    }
    const ruleOf = p => rules[p] || (kind === 'xml' ? dropParent(p) : null);
    /** Çıkarılan öğenin içindeki alt alanlar da çıkar. */
    const dropParent = p => { for (const q in rules) if (rules[q].action === 'drop' && p.startsWith(q + '/')) return rules[q]; return null; };
    const dil = {}; eachValue((p, v) => { const r = rules[p]; if (r && (r.action === 'scale' || r.action === 'bucket') && typeof v === 'string') (dil[p] = dil[p] || []).push(v.trim()); });
    for (const p in rules) dil[p] = columnLang(dil[p] || [], lang);
    const bic = {}; eachValue((p, v) => { const r = ruleOf(p), t = cellText(v); if (!r || r.action !== 'scale' || !t || typeof v === 'boolean') return; const n = parseNumber(typeof v === 'number' ? v : t, dil[p]); if (n) (bic[p] = bic[p] || []).push({ p: n, pct: typeof v !== 'number' && isPct(t) }); });
    const bol = Object.values(bic).reduce((n, l) => n + l.length, Object.keys((key.rec || {}).nums || {}).length) > REC_MAX;
    for (const p in bic) { const f = columnFormat(bic[p], bol), x = fields.find(y => y.path === p); bic[p] = f; log.fmt('\u0001/' + p, f); if (x) log.fmt('\u0001' + normHeader(x.name), f); }
    eachValue((p, v) => {
      const r = ruleOf(p), t = cellText(v); if (!r || !t || typeof v === 'boolean') return;
      if (p in steps) { const n = parseNumber(typeof v === 'number' ? v : t, dil[p]); if (n) steps[p] = Math.max(steps[p], Math.abs(n.n)); }
      if (r.action === 'date') (slash[p] = slash[p] || []).push(t);
      if (r.action === 'scale' && typeof v !== 'number') { const n = parseNumber(t, dil[p]); if (n) { const m = seenScaled[p] = seenScaled[p] || new Map(), q = multOf(n.style), k = canonNum(scaleText(n, key.factor).n * q); if (m.has(k) && m.get(k) !== n.n * q) more[p] = true; m.set(k, n.n * q); } }
      const raw = typeof v === 'number' ? v : undefined, id = clean(t); if (!pool.has(id) && !excluded.has('V|' + id)) pool.set(id, { v: normValue(t), raw, path: p });
    });
    for (const p in steps) steps[p] = niceStep((steps[p] || 1) / 8);
    for (const p in slash) { const o = (rules[p] || {}).order || dateOrder(slash[p]); if (o !== undefined) { order[p] = o || 'dmy'; log.rec.order = log.rec.order && log.rec.order !== order[p] ? 'mix' : order[p]; } }
    for (const m of manualItems(cfg.manual, excluded, lang)) pool.set(clean(m.v), m);
    if (prop) for (const m of knownItems(Object.values(key.entries), excluded)) if (!pool.has(clean(m.v))) pool.set(clean(m.v), m);
    const checkFinder = makeFinder([...pool.values()], lang), finder = prop ? checkFinder : makeFinder([...pool.values()].filter(p => p.force), lang);
    const labelOf = p => { const r = rules[p]; if (r && r.label) return r.label; const name = lastSeg(p).replace(/^@/, ''); return (!checkFinder.find(name).some(m => m.sure) && slug(name)) || 'ALAN'; };
    for (const p of pool.values()) if (p.path) p.label = labelOf(p.path);
    /** Tek bir değeri kurala göre dönüştürür. Dönüş: yeni değer ya da null (değişmedi). */
    function apply(path, v0) {
      const v = litNum(v0), lit = isLit(v0) && typeof v === 'string', r = rules[path]; if (!r || v == null || v === '' || typeof v === 'boolean') return null;
      const t = String(v).trim(), label = labelOf(path); if (!t) return null;
      const tag = () => { const e = led.get(label, t, 'V|' + clean(t), lit ? { lit: 1 } : rawProps(v)); if (excluded.has(e.key)) return null; stats.hidden++; log.forms([{ t: e.token, v: t, typed: typeof v === 'number' ? 1 : 0 }]); return `[${e.token}]`; };
      if (r.action === 'scale') { const p = parseNumber(typeof v === 'number' ? v : t, dil[path]); if (p) { stats.scaled++; const y = typeof v === 'number' ? null : scaleText(p, key.factor, more[path], bic[path] && formatOf(bic[path])), x = y ? y.n : scaleNumber(p, key.factor), mu = multOf(p.style); log.num(p.n * mu, x * mu, mu === 1 ? p.decimals : 0, !!(p.style && p.style.grp)); (sums[path] = sums[path] || []).push([x * mu, p.n * mu]); return y ? y.text : x; } }
      else if (r.action === 'bucket') { const p = parseNumber(typeof v === 'number' ? v : t, dil[path]); if (p) { stats.bucketed++; const lab = bucketLabel(p.n, steps[path], lang); log.range(lab); return lab; } }
      else if (r.action === 'date') { const p = parseDate(t, order[path]); if (p) { stats.dated++; const d2 = addDays(p.d, key.dayShift); log.day(dayKey(...ymdOf(d2)), dayKey(...ymdOf(p.d))); return formatDate(d2, p.fmt) + (p.rest || ''); } }
      else if (r.action === 'group') { const g = r.groups && r.groups[clean(t)]; if (g) { stats.grouped++; return g; } }
      else if (r.action === 'drop') return undefined;
      return tag();
    }
    led.tekil = birKez(() => { const l = []; eachValue((p, v) => { if (typeof v === 'string') l.push(v); }); return tekilAdlar(l, checkFinder.items.map(x => x.v)); });
    const belki = [];
    const ctx = cfg.auto ? { excluded, hucre: true, tekil: led.tekil, auto: true, cats: new Set(cfg.cats || DEFAULT_CATS), finder: makeFinder([]), gizli: checkFinder.items, own: hitapSahibi(checkFinder.items), fullNames: allEntries(key).filter(e => e.cat === 'AD' && !e.part && e.value.includes(' ') && e.key.startsWith('AD|')).map(e => e.value) } : null;
    const wants = m => m.sure || (hideNear && !m.piece); // parça "belirsizleri de gizle" ile toptan gizlenmez: çoğu başka kişi, il ya da kurumdur
    const torn = []; // beş birimli adın açıkta kalan sözcükleri
    /** Seçilmemiş bir metni tarar: gizlenen değerler ve (istenirse) kişisel veriler. Dönüş: parçalar ya da null. */
    const spreadParts = (s, auto = true) => { if (typeof s !== 'string' || !s) return null; try { return spreadParts0(s, auto); } catch { stats.spread++; return gizliParca(led, s, lang); } }; // incelenemeyen alan bütünüyle gizlenir
    const spreadParts0 = (s, auto) => {
      if (typeof s !== 'string' || !s) return null;
      let parts = [s], hit = false; const o = []; let last = 0;
      for (const m of finder.find(s)) {
        if (!wants(m)) continue;
        const p = tagsFor(led, m, excluded, s); if (!p) continue; if (m.belki || m.bag) belki.push(m.bag ? { text: m.text, ayni: true } : { text: m.text });
        if (m.index > last) o.push(s.slice(last, m.index));
        o.push(...p); last = m.index + m.text.length; stats.spread++; hit = true;
      }
      if (hit) { if (last < s.length) o.push(s.slice(last)); parts = o; }
      if (ctx && auto) parts = parts.flatMap(p => { if (typeof p !== 'string' || !AUTO_WORTH.test(p)) return [p]; const a = analyzeString(p, key, led, {}, false, ctx); belki.push(...a.maybe); const n = a.parts.filter(x => typeof x !== 'string').length; if (n) { hit = true; stats.auto += n; } return a.parts; });
      const y = placeParts(s, parts, finder.find(s), m => tagsFor(led, m, excluded, s), led);
      if (y.put) { parts = y.parts; hit = true; stats.spread += y.put; } torn.push(...y.open);
      return hit ? parts : null;
    };
    /** Değerin tamamı gizli bir sayı ya da tarihse ve alan onu başka türde ya da yazılışta taşıyorsa ("412345.5" metni) kendi etiketini alır: geri açınca türü değişmez. */
    const ownForm = s => {
      if (kind !== 'json' || typeof s !== 'string') return null; const t = s.trim(), m = t && finder.find(t)[0]; if (!m || !wants(m) || m.text !== t || !/\d/.test(t) || !(typeof m.item.raw === 'number' || datesIn(m.item.v).length || m.kind === 'number')) return null;
      const typed = typeof m.item.raw === 'number'; if (!typed && clean(t) === clean(m.item.v)) return null;
      if (excluded.has('V|' + clean(t)) || excluded.has(m.item.key)) return null;
      const e = led.get(m.item.label, t, (clean(t) === clean(m.item.v) ? 'S|' : 'V|') + clean(t)); stats.spread++; log.forms([{ t: e.token, v: t }]); return s.replace(t, () => `[${e.token}]`);
    };
    const spread = s => { const o = ownForm(s); if (o) return o; const p = spreadParts(s); if (!p) return null; for (const x of p) keepForm(x); log.forms(p); return partsToText(p); };
    /** Cümle içindeki "412.345,50" için etiketin metindeki yazılışı saklanır: yanıtın cümlesine 412345.5 değil bu yazılır. */
    const keepForm = x => { if (typeof x === 'string' || !/\d/.test(x.v)) return; const e = led.tokens.get(x.t); if (e && !e.txt && e.value !== x.v && (numReadings0(e.value) || datesIn(e.value).length)) e.txt = x.v; };
    const leaks = { total: 0, list: [] }, near = { total: 0, list: [], cols: [] };
    const PS = pieceLog();
    const judge = (ms, where, src) => { let h = null; for (const m of ms) if (!excluded.has('V|' + clean(m.text)) && !excluded.has(m.item.key || 'V|' + clean(m.item.v))) {
      // Parça: sahibi aynı alanın içinde gizlenmişse (alanda onun etiketi duruyorsa) tek tek, değilse özet.
      if (!m.sure && m.piece) { if (!h) { h = new Set(); for (const t of String(src == null ? '' : src).matchAll(TOKEN_IN_TEXT)) { const e = led.tokens.get(t[1]) || led.byToken(t[1]); if (e) for (const w of wordSet(e.value)) h.add(w); } } PS.add(m, { path: where }, w => h.has(w), where); continue; }
      const L2 = m.sure ? leaks : near; L2.total++; if (L2.list.length < 50) L2.list.push({ value: m.word || m.text, kind: m.kind, where: { path: where } }); } };
    let out;
    if (kind === 'json') {
      const indent = (text.match(/\n([ \t]+)\S/) || [, '  '])[1];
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
          const t = String(n), e = entryFor(led, { ...m, text: t, raw: typeof n === 'number' ? n : undefined, item: Object.assign({}, m.item, { raw: typeof n === 'number' ? n : undefined }) }); if (typeof n === 'string' && !excluded.has(e.key)) e.lit = 1; if (excluded.has(e.key)) return v;
          stats.spread++; log.forms([{ t: e.token, v: t, typed: 1 }]); return `[${e.token}]`;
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
        if (typeof n === 'number') log.open(n); else log.text(n);
        if (typeof n === 'number') { const m = checkFinder.findRaw(n); if (m) judge([{ ...m, text: String(n) }], path); } else judge(checkFinder.find(n), path, n);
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
        log.text(n.value);
        if (n.mixed) { if (!mixedOut.has(n.mixed)) mixedOut.set(n.mixed, [q, '']); mixedOut.get(n.mixed)[1] += n.value; continue; }
        judge(checkFinder.find(n.value), q, n.value);
      }
      for (const [q, v] of mixedOut.values()) judge(checkFinder.find(v), q, v);
    }
    for (const p in sums) { const l = sums[p]; if (l.length < 2) continue; let m = 0, q = 0; for (const [a, b] of l) { m += a; q += b; } log.sum(m, q); log.sum(Math.round(m / l.length * 100) / 100, Math.round(q / l.length * 100) / 100); }
    for (const m of torn) if (!excluded.has(m.item.key)) PS.add(m, { path: '' }, () => true, '');
    PS.into(near);
    log.end(); return { masked: out, added: led.fresh, counts: led.counts, stats, keyUpdates, fields, leaks, near, maybe: belki };
  }
  /**
   * JSON ya da XML yanıtını geri açar. Alan, gönderildiği yoluyla tanınır: aynı adlı ama seçilmemiş alana (siparis.tutar ile iade.tutar) dokunulmaz.
   * Dönüş: { text, done, unknown, unsure:[{ from, to, on, stuck, where }] }
   */
  function restoreStruct(text, kind, key, opts = {}) {
    opts = { T: tokenIndex(key), ...opts };
    if (kind === 'jsonl') { const r = restoreStruct(linesToJSON(text), 'json', key, opts); return { ...r, text: jsonToLines(r.text) }; }
    if (kind === 'xml') text = asUtf8(text);
    let done = 0, cols = null; const unknown = new Set(), unsure = [];
    const one = (v, path) => {
      const lit = isLit(v) ? litNum(v) : null; if (lit !== null && typeof lit !== 'number') return v;
      const r = restoreValue(lit !== null ? lit : v, key, Object.assign({ typed: kind === 'json' ? 'json' : undefined }, opts, { path, col: cols && path != null ? cols.get(path) : undefined }), path == null ? null : lastSeg(path).replace(/^@/, ''));
      done += r.changed; (r.unknown || []).forEach(u => unknown.add(u)); for (const u of r.unsure || []) unsure.push({ ...u, where: path || '' });
      return lit !== null && !r.changed ? v : r.value;
    };
    if (kind === 'json') {
      let data; try { data = parseJSON(text); } catch { const r = restoreText(text, key, opts); return { text: restoredToText(r.parts), done: r.done + r.nums + r.dates, unknown: r.unknown, unsure: r.unsure }; }
      cols = structColumns(data, key);
      const walk = (v, path) => {
        if (Array.isArray(v)) return v.map(x => walk(x, path + '[]'));
        if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[/[A-Za-z]/.test(k) ? one(k, null) : k] = walk(v[k], path ? path + '.' + k : k); return o; }
        return (typeof v === 'string' || typeof v === 'number') ? one(v, path) : v;
      };
      const indent = (text.match(/\n([ \t]+)\S/) || [, '  '])[1];
      return { text: stringifyJSON(walk(data, ''), /\n/.test(text) ? indent : undefined), done, unknown: [...unknown], unsure };
    }
    const edits = [];
    for (const n of xmlScan(text, { attrs: true, extras: true })) {
      if (['comment', 'pi', 'doctype'].includes(n.kind)) { const r = restoreText(n.value, key, { off: opts.off }); if (r.done) { done += r.done; edits.push({ start: n.start, end: n.end, text: n.kind === 'comment' ? restoredToText(r.parts).replace(/--/g, '- -') : restoredToText(r.parts) }); } continue; }
      if (n.kind !== 'text' && n.kind !== 'attr') continue;
      const v = one(n.value, n.path); if (v === n.value) continue;
      edits.push({ start: n.start, end: n.end, text: n.cdata ? String(v) : encodeXml(v instanceof Date ? formatDate(v, null) : v, n.kind === 'attr') });
    }
    return { text: xmlApply(text, edits), done, unknown: [...unknown], unsure };
  }
  /** .jsonl / .ndjson: her satır ayrı bir JSON değeridir; dizi gibi işlenir, satır satır yazılır. */
  const linesToJSON = text => '[' + String(text).replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim()).join(',') + ']';
  const jsonToLines = text => parseJSON(text).map(v => stringifyJSON(v)).join('\n') + '\n';

  /* ================= Dosya sınırları ================= */
  // Büyük bir dosya, özellikle telefonda sekmeyi kilitleyip o anki çalışmayı kaybettirebilir. Okumadan önce:
  // dosya boyutu (app.js), Office/Excel'de açılmış toplam içerik ve parça sayısı (zip dizini), PDF'te sayfa sayısı.
  const MB = 1024 * 1024;
  const LIMITS = {
    file: { sheet: 30 * MB, office: 40 * MB, pdf: 60 * MB, text: 20 * MB },
    inflated: 250 * MB, // Office/Excel dosyası açıldığında toplam içerik
    entries: 10000, // zip içindeki parça sayısı
    pdfPages: 500,
    cells: 2000000, // tablodaki dolu hücre: 2,3 milyonda tarayıcının 4 GB sınırına dayanıyor, 4,5 milyonda sekme çöküyor (23 Aralık 2026 ölçümü)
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
    VERSION, CATS, DEFAULT_CATS, EN_TOKEN,
    tl, clean, slug, colName, normHeader, foldText, makeFinder, decodeText, parseJSON, stringifyJSON,
    validTCKN, validVKN, validIBAN, luhn, isCodeLike,
    suggestColumns, openPersonal, openPersonalFields, suggestAction, classColumn, identityColumn, newKey, randomFactor, checkFactor, setFactor, upgradeKey, mergeKeys, keyClashes, commit, keyWith, allEntries,
    maskText, tabanAdlari, onlyAuto, textNear, maskBook, toAOA, toTSV, numText, toCSV, cellValue, partsToText,
    restoreText, restoreView, unsureSum, riskyFormula, tokenIndex, spreadList, answerColumns, headAt, sentHead, sheetFor, restoreValue, restoreSerial, restoreFormula, restoredToText, dateOrder, isPct, isTotal,
    parseNumber, formatNumber, parseDate, formatDate, fmtLocal, addDays, niceStep, bucketLabel,
    makeProfile, applyProfile, profileScore, validProfile,
    encryptKey, decryptKey, parseTable, tabloAyraci, makeSheet,
    maskTexts, entryFor, xmlScan, xmlApply, decodeXml, encodeXml, redistribute, localName, structFields, maskStruct, restoreStruct, walkJSON, decimalsOf: n => decimalsOf(n), roundest,
    LIMITS, limitError, zipInflated, checkZip, fileLimit,
    iceAktarma: IA // ortak içe aktarma paketi (ayracBul, csvAyristir, metinCoz…): MCP ve eklenti ayrı kod yazmasın
  };
});
