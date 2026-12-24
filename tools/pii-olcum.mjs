// Kişisel veri tespitinin ölçüm tablosunu yazar.
//
//   node tools/pii-olcum.mjs                          # depodaki Türkçe set, Sırdaş kuralları
//   node tools/pii-olcum.mjs --set dis.jsonl          # başka etiketli set (ör. BTX24/turkish-privacy-pii-ner'den örneklem)
//   node tools/pii-olcum.mjs --tahmin model.jsonl     # aynı set için bir modelin tahminleri (ikinci kolon)
//
// Dış set satırı: { text|metin, spans|entities|etiketler: [{ start|a, end|b, label|tur }], id? }. BTX24 etiketleri
// (private_person, private_phone, …) aşağıdaki tabloyla Sırdaş türlerine çevrilir; karşılığı olmayanlar (secret,
// account_number, private_date) yok sayılır. Şema Hugging Face'ten değil, projenin README'sinden kuruldu: ilk
// çalıştırmada birkaç satırı gözle doğrula.
// Tahmin dosyası satırı: { id, parcalar: [{ tur|label, a|start, b|end }] }; tur Sırdaş adı ya da aşağıdaki etiketlerden biri.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { olc, tablo } = require('../test/pii/olcum.js');

const ESLE = {
  private_person: 'AD', person: 'AD', name: 'AD', private_phone: 'TEL', phone: 'TEL', phone_number: 'TEL',
  private_email: 'EPOSTA', email: 'EPOSTA', private_address: 'ADRES', address: 'ADRES', tckn: 'TCKN', national_id: 'TCKN',
  vkn: 'VKN', tax_id: 'VKN', iban: 'IBAN', credit_card: 'KART', card_number: 'KART', ip_address: 'IP', ip: 'IP',
  organization: 'FIRMA', company: 'FIRMA', license_plate: 'PLAKA'
};
const TURLER = new Set(['AD', 'TCKN', 'VKN', 'IBAN', 'KART', 'EPOSTA', 'TEL', 'ADRES', 'FIRMA', 'PLAKA', 'IP']);
const tur = x => { const t = String(x || ''); return TURLER.has(t) ? t : ESLE[t.toLowerCase()] || null; };
const arg = ad => { const i = process.argv.indexOf('--' + ad); return i > 0 ? process.argv[i + 1] : null; };
const oku = f => readFileSync(f, 'utf8').split('\n').filter(s => s.trim()).map(s => JSON.parse(s));

const setDosyasi = arg('set') || new URL('../test/pii/tr-pii.jsonl', import.meta.url);
const satirlar = oku(setDosyasi).map((s, i) => ({
  id: s.id ?? 'satir-' + (i + 1), metin: s.metin ?? s.text, zor: !!s.zor, saha: !!s.saha, not: s.not || '',
  etiketler: (s.etiketler ?? s.spans ?? s.entities ?? []).map(e => {
    const a = e.a ?? e.start, b = e.b ?? e.end, t = tur(e.tur ?? e.label);
    return t ? { tur: t, a, b, deger: (s.metin ?? s.text).slice(a, b) } : null;
  }).filter(Boolean)
}));

const yaz = (baslik, r) => {
  console.log(`\n## ${baslik}\n\nKolay biçimler\n\n${tablo(r.kolay)}`);
  if (Object.keys(r.zor.turler).length) console.log(`\nZor biçimler\n\n${tablo(r.zor)}`);
  if (Object.keys(r.saha.turler).length) console.log(`\nSaha yazılışları\n\n${tablo(r.saha)}`);
  const kac = [...r.kolay.kacanlar, ...r.zor.kacanlar, ...r.saha.kacanlar];
  if (kac.length) console.log(`\nKaçanlar (ilk 30):\n` + kac.slice(0, 30).map(k => `- ${k.id} ${k.tur}: ${k.deger}${k.not ? ` (${k.not})` : ''}`).join('\n'));
};

console.log(`Set: ${setDosyasi} · ${satirlar.length} satır, ${satirlar.reduce((n, s) => n + s.etiketler.length, 0)} etiket`);
yaz('Sırdaş kuralları', olc(satirlar));
const tahminDosyasi = arg('tahmin');
if (tahminDosyasi) {
  const harita = new Map(oku(tahminDosyasi).map(t => [t.id, (t.parcalar || []).map(p => ({ tur: tur(p.tur ?? p.label), a: p.a ?? p.start, b: p.b ?? p.end })).filter(p => p.tur)]));
  yaz(`Model tahmini (${tahminDosyasi})`, olc(satirlar, harita));
}
