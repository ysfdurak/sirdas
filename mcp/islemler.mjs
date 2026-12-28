/*
 * Sırdaş MCP işlemleri. MCP'den bağımsızdır, testler doğrudan bunu çağırır.
 * Kural: yapay zekâya giden hiçbir yanıtta gerçek değer bulunmaz. Geri açılan içerik yalnızca diske yazılır.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync, readdirSync, realpathSync, statSync, lstatSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { metin } from './metin.mjs';

const require = createRequire(import.meta.url);
export const S = require('../src/core.js');
const XLSX = require('../lib/xlsx.full.min.js');

/* Dosya sınırları (src/core.js › LIMITS): web arayüzüyle aynı. Büyük dosya okunmadan açıklamayla reddedilir. */
const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB';
function oku(m, file, enc) {
  const size = statSync(file).size, max = S.fileLimit(path.extname(file).slice(1).toLowerCase());
  if (size > max) throw new Error(m.buyukDosya(path.basename(file), mb(size), mb(max)));
  return readFileSync(file, enc);
}
/** Metin dosyası: UTF-8 değilse Türkçe Windows kodlamasıyla okunur (web ile aynı: S.decodeText); metin olmayan dosya açıklamayla reddedilir. */
const okuMetin = (m, file) => {
  try { return S.decodeText(new Uint8Array(oku(m, file))).text; } catch (e) { throw e?.code === 'not_text' ? new Error(m.metinDegil(path.basename(file))) : e; }
};
/** Uyarılar değerleri İÇERMEZ: yalnızca kaç tane, nerede ve neden. */
const yer = (m, w) => (w.line ? m.satirNo(w.line) : w.label ? m.etiket(w.label) : w.cell ? m.hucre(w.cell) : w.path ? m.alan(w.path) : w.place || (w.format ? m.sayiBicimi : m.sayfaAdi));
const acikKalan = (m, l) => (l && l.total ? { adet: l.total, yerler: [...new Set(l.list.map(x => yer(m, x.where)))].slice(0, 20) } : null);
const bakilacak = (m, n) => {
  if (!n || (!n.total && !n.list.length)) return null;
  // Gizlenen adın açıkta kalan parçası: tek özet; ayrıntı kesilmeden, sözcük başına gruplu ayrı alanda.
  const pcs = n.list.filter(x => x.kind === 'piece'), sums = n.list.filter(x => x.kind === 'pieceSum'), by = new Map();
  for (const x of pcs) { const k = x.value.toLocaleLowerCase('tr'); if (!by.has(k)) by.set(k, { sozcuk: x.value, yerler: [] }); by.get(k).yerler.push(yer(m, x.where)); }
  const parca = pcs.length || sums.length ? { ozet: pcs.length ? m.parcaOzet((n.piece || {}).rows || pcs.length, pcs.length) : null, ayrinti: [...by.values()].map(g => ({ sozcuk: g.sozcuk, adet: g.yerler.length, yerler: g.yerler })), baska_satirlarda: sums.map(x => m.parcaBaska(x.value, x.owners, x.n)) } : undefined;
  n = { ...n, list: n.list.filter(x => x.kind !== 'piece' && x.kind !== 'pieceSum') };
  const sutun = (l, neden) => (l || []).map(c => `${m.sutun(c.si + 1, S.colName(c.c))}: ${neden(c)}`);
  const yerler = [...n.list.map(x => `${yer(m, x.where)}: ${m.neden[x.kind] || x.kind}`), ...sutun(n.cols, () => m.ayniAd), ...sutun(n.half, c => m.yarim(c.hidden, c.open)), ...sutun(n.calc, () => m.hesap)];
  return { adet: n.total, yerler: [...new Set(yerler)].slice(0, 30), ad_parcasi: parca };
};
async function zipOk(m, bytes, file) {
  // Önce zip dizinindeki beyan, sonra parçalar gerçekten açılarak sayılır (yanlış beyanlı dosya da durdurulur).
  try { await O.checkInflate(bytes); } catch (e) {
    if (e.code !== 'too_big_inflated') throw e;
    throw new Error(m.acilincaBuyuk(path.basename(file), isFinite(e.total) ? mb(e.total) + (e.measured ? '+' : '') : '4 GB+', mb(S.LIMITS.inflated)));
  }
  return bytes;
}
export const O = require('../src/ofis.js');
O.init({ ExcelJS: require('exceljs'), JSZip: require('jszip'), pdfjsLib: await import('pdfjs-dist/legacy/build/pdf.mjs') });

const EXCEL = /\.(xlsx|xlsm|xls|ods)$/i, PRESERVE = /\.(xlsx|xlsm)$/i, TABLE = /\.(csv|tsv)$/i, TEXT = /\.(txt|md|log|html?)$/i;
const OFFICE = /\.(docx|pptx)$/i, STRUCT = /\.(json|jsonl|ndjson|xml|geojson)$/i, PDF = /\.pdf$/i;
const structKind = f => /\.xml$/i.test(f) ? 'xml' : /\.(jsonl|ndjson)$/i.test(f) ? 'jsonl' : 'json';

/* ---------- Ayarlar ---------- */
export function ayarlar(env = process.env, argv = []) {
  const ev = env.SIRDAS_KLASOR || env.SIRDAS_KLASORLER || '';
  const roots = [...argv, ...ev.split(path.delimiter)].filter(Boolean).map(p => path.resolve(p));
  const dir = env.SIRDAS_DIZIN ? path.resolve(env.SIRDAS_DIZIN) : path.join(os.homedir(), '.sirdas');
  return {
    roots: roots.length ? roots : [process.cwd()],
    keyPath: env.SIRDAS_ANAHTAR ? path.resolve(env.SIRDAS_ANAHTAR) : path.join(dir, 'anahtar.json'),
    tplDir: path.join(dir, 'sablonlar'),
    openedLog: path.join(dir, 'acilanlar.json'),
    pass: env.SIRDAS_PAROLA || '',
    lang: env.SIRDAS_DIL === 'en' ? 'en' : 'tr'
  };
}

/** Yalnızca izin verilen klasörlerin içindeki dosyalara dokunulur. */
export function izinliYol(cfg, p) {
  const abs = path.resolve(p);
  let real = abs;
  try { real = realpathSync(abs); } catch {
    // Kırık bağlantı (dışarıyı gösteren symlink) realpath'te "yok" görünür ama yazma onu izler: reddedilir (tur 2)
    let link = false; try { link = lstatSync(abs).isSymbolicLink(); } catch { /* gerçekten yok */ }
    if (link) throw new Error(metin(cfg).kirikBaglanti(abs));
    real = path.join(realpathSync(path.dirname(abs)), path.basename(abs));
  }
  const ok = cfg.roots.some(r => { let rr = r; try { rr = realpathSync(r); } catch { /* yok */ } const rel = path.relative(rr, real); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); });
  if (!ok) throw new Error(metin(cfg).izinYok(abs, cfg.roots.join(', ')));
  return real;
}

/* ---------- Anahtar ---------- */
export async function anahtarYukle(cfg) {
  if (!existsSync(cfg.keyPath)) return S.newKey();
  const j = JSON.parse(readFileSync(cfg.keyPath, 'utf8'));
  if (j.format === 'sirdas-anahtar') {
    if (!cfg.pass) throw new Error(metin(cfg).sifreliAnahtar);
    // Yanlış parolada tarayıcı kitaplığı yalnız "OperationError" der; nedeni burada söylenir
    try { return await S.decryptKey(j, cfg.pass); } catch (e) { throw e?.name === 'OperationError' ? new Error(metin(cfg).parolaYanlis) : e; }
  }
  return S.upgradeKey(j);
}
export async function anahtarKaydet(cfg, key) {
  if (cfg.pass && cfg.pass.length < 8) throw new Error(metin(cfg).parolaKisa);
  mkdirSync(path.dirname(cfg.keyPath), { recursive: true });
  const body = cfg.pass ? JSON.stringify(await S.encryptKey(key, cfg.pass)) : JSON.stringify(key);
  writeFileSync(cfg.keyPath, body, { mode: 0o600 });
  try { chmodSync(cfg.keyPath, 0o600); } catch { /* Windows */ }
}

/* ---------- Şablonlar ---------- */
export function sablonlar(cfg) {
  if (!existsSync(cfg.tplDir)) return [];
  return readdirSync(cfg.tplDir).filter(f => f.endsWith('.json')).map(f => {
    try { const p = JSON.parse(readFileSync(path.join(cfg.tplDir, f), 'utf8')); return S.validProfile(p) ? { file: f, profile: p } : null; } catch { return null; }
  }).filter(Boolean);
}
function sablonBul(cfg, ad) {
  if (!ad) return null;
  if (/\.json$/i.test(ad) && existsSync(ad)) { const p = JSON.parse(readFileSync(izinliYol(cfg, ad), 'utf8')); if (!S.validProfile(p)) throw new Error(metin(cfg).sablonDegil); return p; }
  const hit = sablonlar(cfg).find(x => S.clean(x.profile.name) === S.clean(ad) || x.file === ad || x.file === ad + '.json');
  if (!hit) throw new Error(metin(cfg).sablonYok(ad, sablonlar(cfg).map(x => x.profile.name).join(', '), cfg.tplDir));
  return hit.profile;
}

/* ---------- Dosya okuma / yazma ---------- */
export async function kitapOku(file, m = metin()) {
  if (EXCEL.test(file)) {
    const b = await zipOk(m, oku(m, file), file), wb = XLSX.read(b, { cellDates: true, cellStyles: true });
    if (/\.ods$/i.test(file)) await O.markHiddenSheets(await O.checkInflate(new Uint8Array(b)), wb);
    try { return O.bookFromSheetJS(XLSX, wb, 'tr'); } catch (e) { if (e.code !== 'too_many_cells') throw e; throw new Error(m.cokHucre(path.basename(file), e.cells, e.max)); }
  }
  if (TABLE.test(file)) return { sheets: [S.makeSheet(path.basename(file), S.parseTable(okuMetin(m, file)) || [])] };
  throw new Error(m.tabloDegil);
}
/** CSV'de alan sayısı başlıkla tutmayan satırlar (core.js › tutmayanSatir) */
const kayikUyari = (m, book) => { const u = book.sheets.map(s => s.tutmayan).find(Boolean); return u ? m.kayik(u.n, u.ilk, u.beklenen) : undefined; };
const ciktiYolu = (file, ek) => { const { dir, name, ext } = path.parse(file); return path.join(dir, `${name}.${ek}${ext}`); };

/*
 * Gerçek değerli çıktı koruması (MCP turu, 19 Aralık 2026).
 * yaniti_kaydet ve geri_ac_dosya gerçek değerli dosyayı izinli klasöre yazar. Bu dosya yeniden maskele_dosya'ya verilirse
 * seçilmeyen sütunlar ve ölçeklenmemiş sayılar önizlemede açık dönerdi. Yazılan her dosyanın yolu ve özeti kaydedilir;
 * maskele_dosya bu dosyaları (adı değişse de içerik aynıysa) reddeder.
 */
const ozet = buf => createHash('sha256').update(buf).digest('hex');
function acilanlar(cfg) { try { const j = JSON.parse(readFileSync(cfg.openedLog, 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; } }
function acilanYaz(cfg, out) {
  const l = acilanlar(cfg).filter(x => x.yol !== out);
  l.push({ yol: out, ozet: ozet(readFileSync(out)) });
  mkdirSync(path.dirname(cfg.openedLog), { recursive: true });
  writeFileSync(cfg.openedLog, JSON.stringify(l.slice(-2000)), { mode: 0o600 });
}
function acilanDegil(cfg, file) {
  const ad = /\.acilmis(\.|$)/i.test(path.basename(file));
  let kayitli = false;
  if (!ad) { const l = acilanlar(cfg); if (l.length) { const h = ozet(readFileSync(file)); kayitli = l.some(x => x.yol === file || x.ozet === h); } }
  if (ad || kayitli) throw new Error(metin(cfg).acilmisDosya(path.basename(file)));
}
/** Var olan dosyanın üstüne yazılmaz (kaynak dosya hiç). Sırdaş'ın kendi ürettiği aynı türden çıktı (.maskeli / .acilmis) yenilenebilir. */
function yazilabilir(m, out, kaynak, ek, uzerine) {
  if (kaynak && out === kaynak) throw new Error(m.kaynakUstune(path.basename(out)));
  if (!existsSync(out) || uzerine) return out;
  if (ek && new RegExp(`\\.${ek}(\\.|$)`, 'i').test(path.basename(out))) return out;
  throw new Error(m.zatenVar(out));
}

/** Yapay zekânın istediği sütun kuralları: [{ baslik, islem, etiket }] */
function sutunKurallari(book, list, base) {
  const prof = { format: 'sirdas-sablon', v: 1, name: 'istek', columns: list.map(x => ({ header: x.baslik, action: x.islem || 'tag', label: x.etiket ? S.slug(x.etiket) : '' })), options: {}, terms: [] };
  return S.applyProfile(book, prof, base);
}

/** Seçilmemiş kimlik, telefon, hesap, e-posta, ad ya da adres sütunu varsa ne dosya yazılır ne önizleme döner: önizleme doğrudan
 *  yapay zekâya gider, geri alınamaz. Kullanıcı bilerek açık bırakmak isterse başlık “acik_birak” ile verilir. */
function acikKisisel(m, list, a, alan) {
  const izin = new Set((a.acik_birak || []).map(x => S.normHeader(x)));
  const kalan = list.filter(x => !izin.has(S.normHeader(x.header)));
  const kesin = kalan.filter(x => x.sure);
  if (kesin.length) throw new Error(m.acikKisisel(alan, kesin.slice(0, 20).map(x => `“${x.header}” (${m.tur[x.cat]})`).join(', ')));
  const bak = kalan.map(x => x.header); return bak.length ? bak : undefined;
}

/* ---------- Araçlar ---------- */
export async function basliklar(cfg, dosya) {
  const m = metin(cfg), file = izinliYol(cfg, dosya);
  if (STRUCT.test(file)) return { alanlar: S.structFields(okuMetin(m, file), structKind(file)).map(f => ({ yol: f.path, adet: f.count, tur: m.veri[f.type] })) };
  const book = await kitapOku(file, m);
  return { uyari: kayikUyari(m, book), sayfalar: book.sheets.map((sh, i) => ({
    sayfa: i + 1, gizli: sh.hidden || undefined, satir: sh.rows.length - 1,
    sutunlar: (sh.rows[0] || []).map((h, c) => {
      let n = 0, num = 0, date = 0;
      for (let r = 1; r < Math.min(sh.rows.length, 2000); r++) { const v = String(sh.rows[r][c] ?? '').trim(); /* sonucu kaydedilmemiş formül hücresi boş gelir */ if (!v) continue; n++; const raw = sh.raw && sh.raw[r][c]; if (raw instanceof Date || S.parseDate(v)) date++; else if (typeof raw === 'number' || S.parseNumber(v, cfg.lang)) num++; }
      const body = sh.rows.slice(1, 2000), oneri = S.suggestAction(h, body.map(row => row[c]), sh.raw ? sh.raw.slice(1, 2000).map(row => row[c]) : null);
      // onerilen_islem: kod sütununda ve vardiya, yıl, ay gibi sınıf sütununda tag, yüzde sütununda bucket; bunları ölçeklemek yanlış kod ya da oran üretir.
      return { harf: S.colName(c), baslik: String(h), tur: m.veri[!n ? 'empty' : date / n >= 0.7 ? 'date' : num / n >= 0.7 ? 'number' : 'text'], onerilen_islem: n ? oneri : undefined, excelde_gizli: (sh.hiddenCols || []).includes(c) || undefined };
    })
  })) };
}

export async function maskeleDosya(cfg, a) {
  const m = metin(cfg), file = izinliYol(cfg, a.dosya);
  acilanDegil(cfg, file);
  const hedef = p => yazilabilir(m, p, file, 'maskeli', a.uzerine_yaz);
  const key = await anahtarYukle(cfg);
  const adSayisi = (x, ayni) => new Set((x.maybe || []).filter(y => !!y.ayni === ayni).map(y => y.text)).size;
  const belki = x => { const n = adSayisi(x, false); return n ? m.ayriNumara(n) : undefined; }, bagli = x => { const n = adSayisi(x, true); return n ? m.ayniNumara(n) : undefined; }; // değer yazılmaz, yalnız kaç ad
  const adsiz = t => (S.onlyAuto(key, t) ? m.yalnizOtomatik : undefined); // terim verilmedi: yalnız otomatik bulunanlar gizli
  const base = { propagate: a.deger_yay !== false, auto: !!a.kisisel_veri, hideSheetNames: a.sayfa_adlarini_gizle !== false, lang: cfg.lang, hideNear: !!a.yakin_degerleri_gizle, manual: [] };
  if (OFFICE.test(file) || PDF.test(file) || STRUCT.test(file)) {
    const prof = sablonBul(cfg, a.sablon);
    const terms = (prof ? prof.terms : []).concat((a.terimler || []).map(t => ({ term: t, label: 'OZEL' })));
    const ext = path.extname(file).slice(1).toLowerCase();
    if (STRUCT.test(file)) {
      const rules = {};
      for (const x of a.alanlar || []) rules[x.yol] = { action: x.islem || 'tag', label: x.etiket ? S.slug(x.etiket) : '' };
      if (!Object.keys(rules).length && !terms.length) throw new Error(m.alanSecilmedi);
      const r = S.maskStruct(okuMetin(m, file), structKind(file), key, { rules, propagate: a.deger_yay !== false, auto: !!a.kisisel_veri, manual: terms, hideNear: !!a.yakin_degerleri_gizle, lang: cfg.lang });
      const adOlabilir = acikKisisel(m, S.openPersonalFields(r.masked, structKind(file), rules), a, true);
      S.commit(key, r); await anahtarKaydet(cfg, key);
      const out = hedef(a.cikti ? izinliYol(cfg, a.cikti) : ciktiYolu(file, 'maskeli'));
      writeFileSync(out, r.masked);
      return { cikti: out, ozet: { ayri_numara: belki(r), ayni_numara: bagli(r), ad_olabilecek_acik_alanlar: adOlabilir, gizlenen: r.stats.hidden + r.stats.spread + r.stats.auto, olceklenen: r.stats.scaled, kaydirilan_tarih: r.stats.dated, cikarilan_alanlar: r.stats.dropped, acik_kalan: acikKalan(m, r.leaks), bakilacak: bakilacak(m, r.near) }, onizleme: r.masked.slice(0, 60000) };
    }
    if (PDF.test(file)) {
      const pt = await O.pdfText(new Uint8Array(oku(m, file))).catch(e => {
        if (e.code === 'too_many_pages') throw new Error(m.cokSayfa(path.basename(file), e.pages, e.max));
        throw e;
      });
      if (pt.empty) throw new Error(m.bosPdf);
      const uyari = adsiz(terms), r = S.maskText(pt.text, key, { auto: a.kisisel_veri !== false, manual: terms, lang: cfg.lang });
      S.commit(key, r); await anahtarKaydet(cfg, key);
      const out = hedef(a.cikti ? izinliYol(cfg, a.cikti) : ciktiYolu(file, 'maskeli').replace(/\.pdf$/i, '.txt'));
      writeFileSync(out, r.masked);
      return { cikti: out, not: m.pdfNot, ozet: { uyari, ayri_numara: belki(r), ayni_numara: bagli(r), sayfa: pt.pages, gizlenen: r.parts.filter(p => typeof p !== 'string').length, supheli: r.suggestions.length, bakilacak: bakilacak(m, S.textNear(r.near, pt.text)) }, onizleme: r.masked.slice(0, 60000) };
    }
    const uyari = adsiz(terms), r = await O.docMask(await zipOk(m, new Uint8Array(oku(m, file)), file), key, { auto: a.kisisel_veri !== false, manual: terms, lang: cfg.lang });
    S.commit(key, r.result); await anahtarKaydet(cfg, key);
    const out = hedef(a.cikti ? izinliYol(cfg, a.cikti) : ciktiYolu(file, 'maskeli'));
    writeFileSync(out, r.bytes);
    return { cikti: out, ozet: { uyari, ayri_numara: belki(r.result), ayni_numara: bagli(r.result), tur: ext, gizlenen: r.result.hidden, onizlemede_olmayan_bolumler: r.sections.map(s => `${s.title} ${m.satir(s.lines)}`), temizlenen: r.report, acik_kalan: acikKalan(m, r.leaks), bakilacak: bakilacak(m, r.near) }, onizleme: r.preview.slice(0, 60000) };
  }
  if (TEXT.test(file)) {
    const prof = sablonBul(cfg, a.sablon);
    const terms = (prof ? prof.terms : []).concat((a.terimler || []).map(t => ({ term: t, label: 'OZEL' })));
    const metin = okuMetin(m, file), uyari = adsiz(terms), r = S.maskText(metin, key, { auto: a.kisisel_veri !== false, manual: terms, lang: cfg.lang });
    S.commit(key, r); await anahtarKaydet(cfg, key);
    const out = hedef(a.cikti ? izinliYol(cfg, a.cikti) : ciktiYolu(file, 'maskeli'));
    writeFileSync(out, r.masked);
    return { cikti: out, ozet: { uyari, ayri_numara: belki(r), ayni_numara: bagli(r), gizlenen: r.parts.filter(p => typeof p !== 'string').length, supheli: r.suggestions.length, bakilacak: bakilacak(m, S.textNear(r.near, metin)) }, onizleme: r.masked.slice(0, 60000) };
  }
  const book = await kitapOku(file, m);
  let applied = { cfg: Object.assign({ sheets: book.sheets.map(sh => ({ hdr: true, include: !sh.hidden, cols: {}, cells: [], holes: [] })) }, base), matched: [], missing: [] };
  const prof = sablonBul(cfg, a.sablon);
  if (prof) applied = S.applyProfile(book, prof, applied.cfg);
  if (a.sutunlar && a.sutunlar.length) {
    const extra = sutunKurallari(book, a.sutunlar, applied.cfg);
    applied = { cfg: extra.cfg, matched: applied.matched.concat(extra.matched), missing: applied.missing.concat(extra.missing) };
  }
  for (const k of ['deger_yay', 'sayfa_adlarini_gizle', 'kisisel_veri']) if (a[k] !== undefined) applied.cfg[{ deger_yay: 'propagate', sayfa_adlarini_gizle: 'hideSheetNames', kisisel_veri: 'auto' }[k]] = a[k];
  applied.cfg.lang = cfg.lang;
  if (!Object.values(applied.cfg.sheets).some(s => Object.keys(s.cols).length)) throw new Error(m.sutunSecilmedi);
  // Kimlik/vergi no/telefon gibi sütun ölçeklenmez ya da aralığa çevrilmez: tek bilinen değer katsayıyı, katsayı bütün numaraları açar.
  for (const [si, sc] of Object.entries(applied.cfg.sheets)) for (const [c, rule] of Object.entries(sc.cols || {})) {
    if (rule.action !== 'scale' && rule.action !== 'bucket') continue;
    const sh = book.sheets[si], h = sh.rows[0] ? sh.rows[0][c] : '';
    if (S.identityColumn(h, sh.rows.slice(1, 2000).map(r => r[c]))) throw new Error(m.kimlikSutunu(h, rule.action));
  }
  const noResult = PRESERVE.test(file) ? (await O.excelExtras(new Uint8Array(oku(m, file)))).noResult : 0;
  const res = S.maskBook(book, key, applied.cfg);
  const adOlabilir = acikKisisel(m, S.openPersonal(book, applied.cfg, res), a, false);
  S.commit(key, res); await anahtarKaydet(cfg, key);

  const out = hedef(a.cikti ? izinliYol(cfg, a.cikti) : ciktiYolu(file, 'maskeli').replace(/\.(xls|ods|xlsm)$/i, '.xlsx'));
  if (TABLE.test(out)) {
    // Ayırıcı: .tsv'de sekme; .csv'de kaynak dosyanınki (okurken seçilenle aynı: ortak paketin ayracBul'u), bilinmiyorsa ;
    const src = TABLE.test(file) ? okuMetin(m, file) : '';
    const d = out.endsWith('.tsv') ? '\t' : src.trim() ? S.iceAktarma.ayracBul(src) : ';';
    writeFileSync(out, S.toCSV(res.sheets.find(s => s.include), cfg.lang, d));
  }
  else if (PRESERVE.test(file) && a.bicimi_koru !== false) {
    const full = { ...res };
    const x = await O.excelMaskPreserve(await zipOk(m, new Uint8Array(oku(m, file)), file), book, full, { hideSheetNames: applied.cfg.hideSheetNames });
    writeFileSync(out, x.bytes); res.temizlenen = x.report;
  } else {
    const wb = O.plainWorkbook(XLSX, book, res, cfg.lang);
    writeFileSync(out, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellDates: true }));
  }
  const n = Math.min(Math.max(a.onizleme_satir || 50, 1), 500);
  let onizleme = '';
  for (const so of res.sheets) if (so.include) onizleme += `## ${so.outName} ${m.satir(so.total)}\n` + S.toTSV({ ...so, rows: so.rows.slice(0, n) }, cfg.lang, book.sheets[so.index].rows) + '\n\n';
  const st = res.stats;
  return {
    cikti: out,
    ozet: {
      uyari: kayikUyari(m, book),
      ayri_numara: belki(res), ayni_numara: bagli(res),
      sayfa: res.sheets.filter(s => s.include).length, satir: st.rows, gizlenen_hucre: st.hidden, metin_icinde: st.spread, otomatik: st.auto,
      olceklenen: st.scaled, araliga: st.bucketed, kaydirilan_tarih: st.dated, gruplanan: st.grouped, cikarilan_sutunlar: st.dropped,
      sablon_eslesen: applied.matched, sablon_bulunamayan: applied.missing,
      acik_kalan: acikKalan(m, res.leaks),
      ad_olabilecek_acik_sutunlar: adOlabilir,
      // Gizlenen bir değere benzeyen ama emin olunamayan yerler: kullanıcıya söyle; istenirse yakin_degerleri_gizle ile gizlenir.
      bakilacak: bakilacak(m, res.near),
      secimsiz_sayfa_sayisi: st.sheetsNoMask.length,
      disarida_birakilan_gizli_sayfa: book.sheets.filter((s, i) => s.hidden && applied.cfg.sheets[i].include === false).length,
      temizlenen: res.temizlenen,
      // Excel'de gizlenmiş satır ve sütunlar da dosyayla gider.
      excelde_gizli_ama_giden: book.sheets.flatMap((s, i) => { const inc = res.sheets.find(x => x.index === i && x.include); if (!inc) return []; return (s.hiddenCols || []).filter(c => !inc.dropped.includes(c)).map(c => m.sutun(i + 1, S.colName(c))).concat(s.hiddenRows ? [m.sayfaSatir(i + 1, s.hiddenRows.length)] : []); }),
      sonucu_olmayan_formul: noResult || undefined
    },
    onizleme: onizleme.slice(0, 60000)
  };
}

export async function geriAcDosya(cfg, a) {
  const m = metin(cfg), file = izinliYol(cfg, a.dosya);
  const key = await anahtarYukle(cfg);
  const opts = { T: S.tokenIndex(key), numbers: a.sayilar !== false, dates: a.tarihler !== false, unsure: belirsiz(a), lang: cfg.lang, maskedPlaces: true };
  const out = yazilabilir(m, a.cikti ? izinliYol(cfg, a.cikti) : ciktiYolu(file, 'acilmis'), file, 'acilmis', a.uzerine_yaz);
  // Dönen sonuçta gerçek değer yoktur: yalnız adet ve yer (hücre, alan, slayt).
  const bitti = r => (acilanYaz(cfg, out), { cikti: out, geri_acilan: r.done, bilinmeyen_etiketler: [...r.unknown], emin_olunamayan: eminDegil(m, r.unsure), ...(r.blocked ? { acilmayan_formul: { adet: r.blocked, neden: m.disFormul } } : {}), ...(r.lost && (r.lost.charts || r.lost.shapes || r.lost.pivots) ? { dosyada_kalmayan: { grafik: r.lost.charts, sekil: r.lost.shapes, ozet_tablo: r.lost.pivots } } : {}) });
  if (PRESERVE.test(file)) { const r = await O.excelRestore(await zipOk(m, new Uint8Array(oku(m, file)), file), key, opts); writeFileSync(out, r.bytes); return bitti(r); }
  if (OFFICE.test(file)) { const r = await O.docRestore(await zipOk(m, new Uint8Array(oku(m, file)), file), key, opts); writeFileSync(out, r.bytes); return bitti(r); }
  if (STRUCT.test(file)) { const r = S.restoreStruct(okuMetin(m, file), structKind(file), key, opts); writeFileSync(out, r.text); return bitti(r); }
  if (EXCEL.test(file)) {
    const wb = XLSX.read(oku(m, file), { cellDates: true, cellNF: true }), r = O.sheetjsRestore(XLSX, wb, key, opts);
    writeFileSync(out, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellDates: true })); return bitti(r);
  }
  const text = okuMetin(m, file);
  if (!TABLE.test(file)) { const r = S.restoreText(text, key, opts); writeFileSync(out, S.restoredToText(r.parts)); return bitti({ ...r, done: r.done + r.dates + r.nums }); }
  const rows = S.parseTable(text) || [], d = text.trim() ? S.iceAktarma.ayracBul(text) : ';', sheet = S.sheetFor(key, rows[0] || []), cols = S.answerColumns(key, sheet, rows[0] || [], rows.slice(1), d === ',' ? 'en' : cfg.lang), t = { done: 0, unknown: new Set(), unsure: [] };
  const outRows = rows.map((row, r) => row.map((v, c) => { const x = S.restoreValue(v, key, { ...opts, sheet, idx: c, at: S.colName(c) + (r + 1), label: row[0], ...(r > 0 ? { col: cols[c] } : {}) }, r > 0 ? rows[0][c] : null); (x.unknown || []).forEach(u => t.unknown.add(u)); x.unsure.forEach(u => t.unsure.push({ ...u, where: S.colName(c) + (r + 1) })); t.done += x.changed; t.blocked = (t.blocked || 0) + (x.blocked || 0); return String(x.value); }));
  writeFileSync(out, outRows.map(r => r.map(v => (v.includes(d) || /["\r\n]/.test(v)) ? `"${v.replace(/"/g, '""')}"` : v).join(d)).join('\n'));
  return bitti(t);
}
/** Emin olunamayan sayı ve tarihler: kaç tane, kaçı çevrildi, nerede. Değerin kendisi yazılmaz. */
function eminDegil(m, l) {
  if (!l || !l.length) return undefined;
  const yerler = [...new Set(l.map(u => u.where).filter(Boolean))];
  return { adet: l.length, cevrilen: l.filter(u => u.on).length, birakilan: l.filter(u => !u.on).length, ...(yerler.length ? { yerler: yerler.slice(0, 30) } : {}), not: m.eminDegil };
}
const belirsiz = a => ({ cevir: 'on', birak: 'off' })[a.emin_olunamayan];

export async function yanitiKaydet(cfg, a) {
  const m = metin(cfg), out = izinliYol(cfg, a.cikti);
  if (existsSync(out) && !a.uzerine_yaz) throw new Error(m.zatenVar(out));
  const key = await anahtarYukle(cfg);
  const r = S.restoreText(a.metin, key, { numbers: a.sayilar !== false, dates: a.tarihler !== false, unsure: belirsiz(a), lang: cfg.lang });
  writeFileSync(out, S.restoredToText(r.parts));
  acilanYaz(cfg, out);
  return { cikti: out, geri_acilan_etiket: r.done, geri_kaydirilan_tarih: r.dates, geri_cevrilen_sayi: r.nums, emin_olunamayan: eminDegil(m, r.unsure), bilinmeyen_etiketler: r.unknown, ek_uyarisi: r.harmony.length, ...(r.blocked ? { acilmayan_formul: r.blocked } : {}) };
}

export async function anahtarOzeti(cfg) {
  const key = await anahtarYukle(cfg);
  const byCat = {};
  for (const e of Object.values(key.entries)) byCat[e.cat] = (byCat[e.cat] || 0) + 1;
  return { anahtar_dosyasi: cfg.keyPath, sifreli: !!cfg.pass, etiket_turleri: byCat, olceklenen_sutun: key.scaled.headers.length, kaydirilan_tarih_sutunu: key.dated.headers.length };
}
