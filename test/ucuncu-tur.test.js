// Üçüncü düzeltme turu (27 Aralık 2026). İkinci turda "Soyad, Ad" listelerinde ana sürümün gizlediği adlar açıkta kalmıştı.
// DEĞİŞMEZ KURAL: daha önce gizlenen hiçbir harf açıkta kalamaz. Beklenen değerler elle yazılmıştır ya da girdinin nasıl kurulduğundan gelir
// (listedeki herkes gizliyse her satır tek etikettir); kodun çıktısından alınmaz, eski sürüme ihtiyaç yoktur.
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/core.js');
const CFG = { sheets: [{ hdr: true, include: true, cols: { 0: { action: 'tag' } }, cells: [], holes: [] }], propagate: true, lang: 'tr' };
const elle = G => G.map(term => ({ term, label: 'AD' }));
/** Dört yol: serbest metin (kişisel veri açık, kapalı), tablo hücresi, Word paragrafı. Dönüş: parçalar. */
const YOL = {
  metin: (G, t) => S.maskText(t, S.newKey(), { lang: 'tr', auto: true, manual: elle(G) }).parts,
  metinKapali: (G, t) => S.maskText(t, S.newKey(), { lang: 'tr', auto: false, manual: elle(G) }).parts,
  hucre: (G, t) => { const v = S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Not'], ...G.map((g, i) => [g, i ? 'z' : t])])] }, S.newKey(), CFG).sheets[0].rows[1][1]; return v && v.p ? v.p : [String(v)]; },
  word: (G, t) => S.maskTexts([t], S.newKey(), { lang: 'tr', auto: false, manual: elle(G) }).parts[0]
};
/** Etiketleri kişi adıyla yazar ("<Şahin, Mehmet>"). Aynı kişinin virgülle ayrılmış iki parçası (soyadı, ad) tek kişi sayılır; ayrı kişilerinki birleşmez. */
const goster = parts => {
  const o = []; for (let i = 0; i < parts.length; i++) { const p = parts[i], q = parts[i + 1], r = parts[i + 2]; if (typeof p === 'string') { o.push(p); continue; }
    if (r && r.t && typeof q === 'string' && /^\s?,\s*$/.test(q) && /^(.*)_SON(?:_\d+)?$/.test(p.t) && r.t.replace(/_ILK(?:_\d+)?$/, '') === p.t.replace(/_SON(?:_\d+)?$/, '')) { o.push(`<${p.v}${q}${r.v}>`); i += 2; } else o.push(`<${p.v}>`); }
  return o.join('');
};

test('sirdas-3-01: alt alta "Soyad, Ad" listesinde satır sonunu aşan eşleşme gizli adı açıkta bırakmaz', () => {
  const G = ['Mehmet Şahin', 'Mehmet Korkmaz'];
  for (const [g, t, b] of [
    [G, 'Şahin, Mehmet\nKorkmaz, Mehmet', '<Şahin, Mehmet>\n<Korkmaz, Mehmet>'],
    [G, 'Şahin, Mehmet\r\nKorkmaz, Mehmet', '<Şahin, Mehmet>\r\n<Korkmaz, Mehmet>'],
    [G, 'Şahin, Mehmet\tKorkmaz, Mehmet', '<Şahin, Mehmet>\t<Korkmaz, Mehmet>'],
    [G, 'Şahin, Mehmet; Korkmaz, Mehmet', '<Şahin, Mehmet>; <Korkmaz, Mehmet>'],
    [G, 'ŞAHİN Mehmet\nKORKMAZ Mehmet', '<ŞAHİN Mehmet>\n<KORKMAZ Mehmet>'],
    // Ayraçsız yan yana: "Mehmet Korkmaz" da okunabilir. Bütün harfler gizli kalır, yarılar kimsenin numarasını almaz (iki kişi aynı numarayı almaz kuralı).
    [G, 'Şahin, Mehmet Korkmaz, Mehmet', '<Şahin>, <Mehmet> <Korkmaz>, <Mehmet>'],
    [['Necati Yıldız'], 'Yıldız, Necati\nYıldız, Necati', '<Yıldız, Necati>\n<Yıldız, Necati>'],
    [['Necati Yıldız'], 'Yıldız, Necati\nYıldız, Ali', '<Yıldız, Necati>\nYıldız, Ali'],
    [['John Brown', 'John Hill'], 'Brown, John / Hill, Rose', '<Brown, John> / Hill, Rose']]) for (const y of ['metinKapali', 'hucre', 'word']) assert.equal(goster(YOL[y](g, t)), b, y + ': ' + JSON.stringify(t));
  assert.equal(goster(YOL.metin(G, 'Şahin, Mehmet\nKorkmaz, Mehmet')), '<Şahin, Mehmet>\n<Korkmaz, Mehmet>');
});

test('değişmez kuralın açık istisna listesi: aynı satırda "Soyad ayraç Ad Soyad" dizilişinde düz yazılmış ad gizlenir, öndeki soyadı açılır', () => {
  // Bilerek değişen durumların tamamı budur. Eskiden soldaki "Demir, Ayşe" alınıyor, gizli kişinin kendi soyadı açıkta kalıyordu.
  for (const [g, t, b] of [
    [['Ayşe Demir'], 'Fatma Demir, Ayşe Demir', 'Fatma Demir, <Ayşe Demir>'],
    [['Ayşe Demir'], 'Demir\nAyşe Demir', 'Demir\n<Ayşe Demir>'],
    [['Ayşe Demir', 'Ayşe Kaya'], 'Ali Kaya, Ayşe Demir', 'Ali Kaya, <Ayşe Demir>'],
    [['Deniz Emine Aydın'], 'EMİNE AYDIN, DENİZ EMİNE AYDIN', 'EMİNE AYDIN, <DENİZ EMİNE AYDIN>']]) for (const y of ['metinKapali', 'hucre', 'word']) assert.equal(goster(YOL[y](g, t)), b, y + ': ' + JSON.stringify(t));
  // Açılan soyadı sessiz kalmaz: aynı satırda sahibi gizli olduğu için tek tek bildirilir.
  assert.deepEqual(S.maskText('Fatma Demir, Ayşe Demir', S.newKey(), { lang: 'tr', manual: elle(['Ayşe Demir']) }).near.map(x => [x.text, x.kind]), [['Demir', 'piece']]);
});

test('rastgele listeler: herkes gizliyse her kayıt tek etikettir, hiçbir harf açıkta kalmaz (3.000 liste × 4 yol)', () => {
  let s = 20261227; const R = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, sec = l => l[Math.floor(R() * l.length)];
  // Üç harften uzun, birbirinin sözcüğünü taşımayan adlar ve soyadları; az sayıda oldukları için aynı ad ve soyadı sık tekrar eder.
  const AD = 'Mehmet Ayşe Fatma Işıl İpek Çağrı Şule Ömer Necati John Emily'.split(' '), SOY = 'Şahin Korkmaz Yıldız Demir Kaya Işık İnce Öztürk Brown Hill'.split(' ');
  const N = +process.env.SIRDAS_FUZZ || 3000; let kayit = 0;
  for (let n = 0; n < N; n++) {
    const G = []; for (let m = 2 + Math.floor(R() * 6); G.length < m;) { const k = sec(AD) + ' ' + sec(SOY); if (!G.includes(k)) G.push(k); }
    const buyuk = R() < 0.3, ayrac = sec(buyuk ? ['\n', '\r\n'] : ['\n', '\n', '\r\n', '; ', '\n\n', ';\n']);
    const L = Array.from({ length: 2 + Math.floor(R() * 9) }, () => { const [a, b] = sec(G).split(' '); return buyuk ? b.toLocaleUpperCase('tr') + ' ' + a : b + ', ' + a; }), t = L.join(ayrac), beklenen = L.map(x => `<${x}>`).join(ayrac);
    for (const y in YOL) { kayit += L.length; assert.equal(goster(YOL[y](G, t)), beklenen, `liste ${n}, ${y}, gizli=${JSON.stringify(G)}`); }
  }
  console.log(`# ${N} liste × 4 yol, ${kayit} kayıt, açıkta kalan 0`);
});

test('"belirsizleri de gizle" açıkken ad parçası öteki belirsiz eşleşmenin yerini almaz', () => {
  // "Yıldırım" hem firmanın kısa adı (belirsiz, eskiden bu seçenekle gizlenirdi) hem de gizli kişinin adıdır.
  for (const sira of [['Yıldırım Kaya', 'Yıldırım İnşaat A.Ş.'], ['Yıldırım İnşaat A.Ş.', 'Yıldırım Kaya']]) {
    const v = S.maskBook({ sheets: [S.makeSheet('S', [['Ad', 'Not'], [sira[0], 'Yıldırım teslim aldı.'], [sira[1], 'z']])] }, S.newKey(), { ...CFG, hideNear: true }).sheets[0].rows[1][1];
    assert.equal(goster(v.p || [String(v)]), '<Yıldırım> teslim aldı.', sira.join(' | '));
  }
});

test('sirdas-3-03: serbest metnin parça uyarısı satır numarası ve sayısıyla tek biçimde döner; bırakılan sözcük sayılır', () => {
  // 1. satır: gizli ad. 2. satır: soyadı iki kez, sahibi başka satırda. 3. satır: sahibi aynı satırda.
  const t = 'Ayşe Demir aradı.\nFatma Demir ve Demir ailesi gelecek.\nAyşe Demir ile Ali Demir geldi.', r = S.maskText(t, S.newKey(), { lang: 'tr', auto: false, manual: elle(['Ayşe Demir']) });
  assert.deepEqual(S.textNear(r.near, t), { total: 1, left: 0, piece: { rows: 1, n: 1, words: 1, rest: 2 }, list: [
    { value: 'Demir', kind: 'piece', where: { line: 3 } }, { value: 'Demir', kind: 'pieceSum', where: { line: 2 }, n: 2, owners: 1 }] });
  assert.deepEqual(S.textNear(r.near, t, ['demir']), { total: 0, left: 3, piece: { rows: 0, n: 0, words: 0, rest: 0 }, list: [] });
});
