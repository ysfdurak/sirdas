# Sırdaş · Proje rehberi

Yaşayan belge: kod değişince aynı commit'te güncellenir. Burada ürünün ne yaptığı, neden böyle kurulduğu ve soru gelince nasıl anlatılacağı var. Kodun ince ayrıntısı [GELISTIRME.md](GELISTIRME.md)'de, yapay zekâ bağlantısı [MCP.md](MCP.md)'de, Excel eklentisi [EKLENTI.md](EKLENTI.md)'de, tespit ölçümü [PII_OLCUM.md](PII_OLCUM.md)'dedir.

**Nasıl okunur.** 15 dakika: 1, 2 ve 5.1. Bir saat: hepsi. Mülakattan önce 9 ve [MULAKAT.md](MULAKAT.md).

## 1. Bir bakışta

| | |
|---|---|
| **Ne** | Yapay zekâya göndermeden önce tablo, belge ve metinde seçtiğin değerleri gizler; gelen yanıtı gerçek değerlere çevirir |
| **Kimin için** | Şirket verisiyle yapay zekâ kullanmak isteyen ama operasyon adını, müşteriyi, maliyeti dışarı vermek istemeyen kişi |
| **Dört kapı** | Web sayfası, Excel eklentisi, yerel MCP sunucusu, claude.ai sayfası; hepsi aynı çekirdek |
| **Biçimler** | Excel, CSV, Word, PowerPoint, JSON, XML, PDF (metin olarak), düz metin |
| **Canlı adres** | https://sirdas.ysfdurak.com/ (TR), `/en/` (EN) |
| **Sürüm ve durum** | [DURUM.md](../DURUM.md) |
| **Lisans** | Apache-2.0 |

## 2. Sorun ve kararlar

**Sorun.** "Bu tabloda en riskli üç işi bul" demek için tabloyu göndermek gerekir. Tabloda operasyon adı, sorumlu, maliyet durur. Elle silince iki şey olur: bir yerde unutulur, yanıt gelince de hangi satırın hangi iş olduğu bilinmez.

**İddia.** Adları etiketle, sayıları aynı gizli katsayıyla çarp, tarihleri tam hafta kaydır. Yapay zekâ doğru hesap yapar, neyin hesabı olduğunu bilmez.

| Karar | Neden | Bedeli |
|---|---|---|
| **Seçen kullanıcıdır** | Gizli olan her zaman kişisel veri değildir; "Proje Atlas"ı program bilemez | Seçilmeyen açık gider; bu yüzden göndermeden kontrol adımı var |
| Gerçekçi sahte ad yerine **köşeli etiket** | Yapay zekâ sahte adı gerçek sanabilir, geri açmak belirsizleşir | Çıktı yapay görünür |
| Sayılar **tek katsayıyla** ölçeklenir | Toplam, oran ve marj doğru kalır | Bir gerçek değeri bilen katsayıyı bulur; ekran "şifreleme değildir" der |
| Tarih **tam hafta** kayar | Pazartesi pazartesi kalır | Yıl içindeki yeri değişir; mevsim analizi yanıltabilir |
| Emin olunmayan **listelenir**, sessiz geçilmez | Yanlış çevrilen tutar fark edilmez | Kullanıcı kısa bir listeye bakar |
| MCP, açık kişisel sütun varsa **dosya yazmaz**; web sorar (1.3.10) | MCP'de önizleme doğrudan yapay zekâya gider, geri alınamaz | Bir adım daha |
| Ad listesi 165 addan **742'ye** çıktı (kullanıcı kararı, 19 Aralık 2026) | Yaygın adlar kaçıyordu | Sözcük anlamı olan 133 ad ayrı kuralla tutulur |
| Sunucu ve hesap **yok** | "Veri bu sayfadan çıkmaz" sözü ancak böyle doğru kalır | Anahtarı saklamak kullanıcıya düşer |

## 3. Mimari ve veri akışı

```mermaid
flowchart LR
  D[Dosya ya da metin] --> K
  subgraph K[Aynı çekirdek: core.js + ofis.js]
    M[maskBook / maskText] --> KO[Kontrol: açık kalan var mı]
  end
  KO --> C[Maskeli çıktı] --> YZ((Yapay zekâ))
  YZ --> Y[Yanıt] --> R[restoreText / restoreValue]
  A[(Anahtar<br/>etiket, katsayı, kayma, gönderim kaydı)] <--> K
  A --> R
  R --> S[Gerçek değerli sonuç]
```

| Kapı | Dosya | Farkı |
|---|---|---|
| Web | `src/app.js`, `src/worker.js` | Hesap arka planda; ekrana ilk 200 satır gelir |
| Excel eklentisi | `eklenti/` | Seçimi Excel'den alır, maskeli kopyayı yeni kitap olarak açar |
| MCP | `mcp/sunucu.mjs`, `mcp/islemler.mjs`, `mcp/metin.mjs` (iletiler, iki dil) | 6 araç; yalnız izin verilen klasörler; asistana maskeli önizleme döner |

**Neden tek çekirdek?** Kural bir yerde değişir, dört kapıda birden geçerli olur. Ayrı yazılsaydı web'de kapanan sızıntı eklentide açık kalırdı.

### 3a. Veri modeli: anahtar

Veritabanı yok. Saklanması gereken tek şey anahtardır ve o da sen indirmezsen sayfayla birlikte silinir.

| Alan | Örnek | Ne için |
|---|---|---|
| `entries` | `Proje Atlas → [OPERASYON_1]` | Aynı ad her dosyada aynı etiketi alsın |
| `factor` | 0,81 | Sayıları çarpan gizli katsayı |
| `dayShift` | 7'nin katı bir gün sayısı | Tarih kaydırması |
| `rec` | Gönderilen sayıların kaydı | Yanıttaki sayının maskeli mi açık mı olduğunu bilmek |

Anahtar dosyaya alınırken parolayla şifrelenir: PBKDF2 (250.000 tur) ve AES-GCM 256. Parola en az 8 karakterdir.

## 4. Teknoloji seçimleri

| Seçim | Neden | Elenen |
|---|---|---|
| Saf JavaScript, tarayıcıda | Dosya bilgisayardan çıkmaz | Sunucuda maskelemek: gizlemek istediğin veriyi önce sunucuya yollarsın |
| Excel'i okumak için SheetJS, yazmak için ExcelJS | Biri hızlı okur, öteki biçimi korur | Tek kütüphane: ya biçim kaybolur ya okuma yavaşlar |
| Word ve PowerPoint'te XML'i yerinde değiştirmek | Sayfa düzeni bozulmaz | Belgeyi baştan üretmek |
| Kural ve liste ile kişisel veri tespiti | Aynı girdi aynı sonucu verir, internet gerekmez | Yapay zekâyla tespit: veriyi yine dışarı yollardı |
| Yerel MCP (stdio) | Asistan dosyayı değil maskeli hâlini görür | Uzak sunucu: dosya makineden çıkar |
| `connect-src 'self'` güvenlik kuralı | Başka adrese bağlantıyı tarayıcı engeller | Yalnız söz vermek |

**Ya şöyle olsaydı?** Ekip ortak anahtar kullansa sunucu, giriş ve yetki gerekirdi. Bugün ekip şablon dosyasını ve anahtar dosyasını paylaşır; parola ayrı kanaldan gider.

## 5. Kod turu

### 5.1 Bir sayının gidiş dönüşü

**Neden var.** Sayıyı `[MALIYET_1]` yaparsan yapay zekâ toplayamaz. Açık yollarsan maliyet gider. Üçüncü yol: hepsini aynı katsayıyla çarp.

**Benzetme.** Kantarın ayarını bilerek kaydırmak gibi. Bütün paletler yanlış tartılır ama hangisinin ağır olduğu, toplamın oranı değişmez. Ayarı bilen gerçek ağırlığı bulur.

Çekirdekle gerçekten çalıştırılan örnek (katsayı 0,81):

```
Gönderilen                          Yanıt
Operasyon       Maliyet             En pahalı iş [OPERASYON_1]: 333.720 TL. Toplam 414.720 TL.
[OPERASYON_1]   333.720
[OPERASYON_2]   81.000              Açılınca
                                    En pahalı iş Proje Atlas: 412.000 TL. Toplam 512.000 TL.
```

Toplam gönderilmemişti; yapay zekâ hesapladı ve yine doğru geri döndü. Katsayının seçimi (`src/core.js`):

```js
function randomFactor() {
  const f = rnd() < 0.5 ? 0.35 + rnd() * 0.5     // küçülten: 0,35–0,85
                        : 1.15 + rnd() * 1.45;   // büyüten: 1,15–2,60
  return Math.round(f * 10000) / 10000;
}
```

1'e yakın katsayı bilerek yok: 0,95 ile çarpılan maliyet neredeyse kendisidir. Kullanıcı elle verirse 0,9–1,1 arası reddedilir.

**Yanlış / doğru.** Yanıttaki her büyük sayıyı katsayıya bölmek ilk sürümün yoluydu; telefon numarasını ve hiç gizlenmemiş tutarı da bozuyordu. 1.3.0'dan beri maskeleme ne gönderdiğini `rec` içine yazar, geri açma oraya bakar (`judgeNumber`). Kayda bağlanamayan tutar çevrilir ama "emin olunamadı" diye listelenir.

### 5.2 Tablo üç turda maskelenir (`maskBook`)

1. **Seçim:** Sütun kuralı ya da tek hücre seçimi uygulanır. Gizlenen her değer bir havuza girer.
2. **Yayma:** Havuzdaki değerler seçilmemiş hücrelerde aranır. "Proje Atlas deposu" notu `[OPERASYON_1] deposu` olur.
3. **Kontrol:** Açık kalan var mı bakılır: başka yazılış, sayfa adı, etiketin adı bile. `Proje Atlas` başlıklı sütunun etiketi `PROJE_ATLAS_1` olsaydı ad yine sızardı.

`makeFinder` aynı değeri başka yazılışlarla da bulur: `BLUE BRIDGE`, `Mavi Köprünün`, `45.250 TL`, `2 Mart 2026`. İki harfli ad ya da küçük sayı gibi emin olunamayanı gizlemez, yeriyle listeler.

### 5.3 Word'de yarısı kalın yazılmış ad

**Neden var.** Word dosyası aslında içinde XML olan bir zip'tir. "**Proje** Atlas" yazınca metin iki parçaya bölünür: kalın "Proje" ve düz " Atlas". Parçalara tek tek bakan program adı hiç görmez, ad açık gider.

**Kavram.** Bir siparişin iki koliye bölünmesi gibi. Tek koliye bakan "eksik" der; siparişe bakan ikisini birleştirir.

**İçeride ne oluyor** (`src/core.js › redistribute`):

```js
for (const p of parts) {
  if (typeof p === 'string') { … }                  // gizlenmeyen yazı: eski parçasına, eski biçimiyle
  else {
    const len = (p.src != null ? p.src : …).length; // gizlenen değerin asıl uzunluğu
    out[nodeAt(o)] += render(p);                    // etiket, değerin BAŞLADIĞI parçaya
    o += len;                                       // öteki parçalardaki harfler atlanır, yani silinir
  }
}
```

Paragraf birleştirilir, maskelenir, sonuç parçalara geri dağıtılır. Sonuç tek ve kalın `[OPERASYON_1]` olur; " Atlas" kalmaz.

**Karar ve sonucu.** Belge baştan üretilmez, yalnız değişen metin aralığı yazılır. Sayfa düzeni bozulmaz. Bedeli: adın görünmeyen kopyaları (dipnot, yorum yazarı, resmin alternatif metni, belge özelliği) ayrı ayrı temizlenmek zorunda. `mcp/sizinti.test.mjs` bunun için var: bir sırrı bu köşelerin hepsine saklar ve çıktının her parçasında arar.

**Yanlış / doğru.** Yanlış: "Ekranda adı göremiyorum, demek ki gitti." Doğru: çıktı dosyasını zip olarak açıp her baytında aramak.

### 5.4 MCP: asistana ne döner, ne dönmez?

Asistan `maskele_dosya` der. Program dosyayı bilgisayarda maskeler, maskeli kopyayı diske yazar, asistana yalnız maskeli önizlemeyi verir. Yanıtı `yaniti_kaydet` gerçek değerlerle diske yazar; asistana içerik değil dosya yolu döner. Geri açılmış dosyayı `maskele_dosya` ile okuma isteği reddedilir.

**Dikkat.** Sırdaş kendi araçlarını denetler. Asistanın ayrıca dosya okuyan başka bir aracı varsa gerçek dosyayı oradan açabilir. Bu yüzden asıl dosyalar asistanın başka araçla erişemediği klasörde durmalı.

**Kontrol soruları**

<details><summary>Asistan yanlış dosya yolu verirse?</summary>
Yalnız başlatırken verilen klasörler okunur; dışındaki dosya reddedilir.
</details>
<details><summary>Seçilmeyen sütunda telefon varsa web neden durmuyor da MCP duruyor?</summary>
Web'de çıktıyı insan görür, sonra kopyalar. MCP'de önizleme o anda yapay zekâya gider; geri alınamaz.
</details>

### 5.5 "Şunu değiştirmek istersem"

| İstek | Dokunulacak yer, sırasıyla |
|---|---|
| Yeni sütun işlemi | `core.js › maskBook` → `app.js › ACTIONS` → `i18n.js` (iki dil) → test |
| Yeni kişisel veri türü | `core.js › CATS`, `findCandidates` → `i18n.js` → `test/pii/` ölçüm seti |
| Yeni saklanma yeri (ör. Word'ün bir köşesi) | Önce `mcp/sizinti.test.mjs`'e ekle, kırmızı gör, sonra `ofis.js` |
| MCP iletisi | `mcp/metin.mjs` (iki dil); `mcp/dil.test.mjs` düz metni yakalar |
| Ekran yazısı | `web/source.html` ya da `i18n.js` → `npm run build` |
| Yeni sürüm | `core.js VERSION`, iki `package.json`, `mcp/package-lock.json`, `sw.js CACHE`, `DURUM.md` → `npm run build`; `test/belge.test.js` eşitliği denetler |

## 6. Yayın

- **Site:** `main`'e gönderim → Cloudflare Workers. `index.html` ve `en/index.html` üretilir; elle düzenlenmez, CI kaynakla aynı mı diye bakar.
- **Yayına girmeyenler:** `.assetsignore` (belgeler, araçlar, `test/`, `tests/`, MCP).
- **Kurum paketi:** `DURUM.md`'de sürüm artınca kendiliğinden Release olur ([KURULUM.md](../KURULUM.md)).
- **Önbellek:** Site dosyası değişirse `sw.js` içindeki ad da değişir; yoksa eski sürüm açılır.

## 7. Testler ve ölçülmüş sayılar

| Test | Neyi korur |
|---|---|
| `test/*.test.js` | Çekirdek: etiket, ölçek, tarih, açık kalan değer, geri açma |
| `mcp/sizinti.test.mjs` | Tek bir sırrı Office dosyasının görünmeyen köşelerine saklar, çıktının her baytında arar |
| `mcp/gercek-veri.test.mjs`, `buyuk-veri.test.mjs` | Gerçek ve büyük tablolar |
| `test/tarayici/duman_test.py`, `test/eklenti/iki_bolme_test.py` | Sayfa ve eklenti gerçek tarayıcıda |
| `test/ekran/` | Telefon ve bilgisayar düzeni, İngilizcede Türkçe kalmış mı |

`npm test` 24 Aralık 2026'da yerelde: çekirdekte 162, MCP ve ofiste 67 test, 0 hata.

| Ölçüm | Sonuç | Kaynak |
|---|---|---|
| Gerçek satış verisi, 84.711 satır × 9 sütun, gizle ve geri aç | 742.679 hücre, fark 0 | DURUM.md, 23 Aralık 2026 |
| Türkçe kişisel veri, kolay biçimler (108) | %100 bulundu | PII_OLCUM.md |
| Zor biçimler (54) | %89 bulundu, yanlış alarm 0 | PII_OLCUM.md |
| Saha yazılışları (87) | %89 bulundu, yanlış alarm 0 | PII_OLCUM.md |
| 20 bin satırda süre, adres ve numara kalıplarıyla | 6,4 sn yerine 4,8 sn | GELISTIRME.md, 1.3.10 |

**Örneklem (24 Aralık 2026, yerel):**

| Adım | Beklenen | Gözlenen | Durum |
|---|---|---|---|
| Çekirdekle iki satırlık tablo, katsayı 0,81 | 412.000 → 333.720 | Aynı | Geçti |
| Yanıttaki gönderilmemiş toplam (414.720) | 512.000 olarak açılır | Aynı | Geçti |
| Açılış örneği tarayıcıda | 24 değer gizli, "açık kalan yok" yazısı ve bakılacak iki yer | Aynı | Geçti |
| Örnek yanıt | Etiketler, 2 tarih ve 2 tutar geri döner; "Kerem Tan'in" eki uyarılır | Aynı | Geçti |

**Tasarım kararları.** Sayfa üç numaralı adımdır ve örnek açık gelir; boş ekranla başlamaz. Etiket koyu zeminde, ölçeklenen sayı ve tarih mavi zeminde durur, böylece neyin nasıl değiştiği bakınca anlaşılır. Yeşil yazı ancak gerçekten açık kalan yoksa çıkar; yanına "göndermeden önce maskeli hâline bir bak" eklenir.

**Burada bir test daha yapalım:** Windows'ta gerçek Word ile kaydedilmiş, içinde izlenen değişiklik ve SmartArt olan bir dosyayı maskeleyip çıktıyı açmak. Korpus kurgusal dosyalarla üretiliyor.

### Sorun giderme

| Belirti | Olası neden | Ne yap |
|---|---|---|
| Yanıttaki etiket açılmadı | Başka oturumun anahtarı | Doğru anahtar dosyasını yükle |
| Tutar açılmadı, listede duruyor | Sayı kayda bağlanamadı | Listeden tek tıkla çevir ya da bırak |
| MCP "dosya yazılmadı" diyor | Seçilmeyen sütunda telefon, kimlik, ad var | Sütunu gizlemeye ekle; bilerek açık gidecekse `acik_birak` |
| "Dosya çok büyük" | Sınır: tablo 30 MB, Word/PowerPoint 40 MB, PDF 60 MB | Dosyayı böl |
| Katsayı değişmiyor | Bu anahtarla dosya gönderildi | Yeni oturum başlat; eski dosyalar eski katsayıyla açılır |

## 8. Sınırlar

- Resmin içindeki yazı gizlenmez. Excel'de resimler silinir; Word ve PowerPoint'te yerleri listelenir.
- PDF maskeli PDF olarak dönmez, metin olur.
- Listede olmayan nadir ad ve tamamen küçük harfli ad kaçabilir.
- Sonuç anonim değil takma adlıdır; anahtar durdukça geri açılır. KVKK yükümlülüğü sürer.

### "Ya şöyle olsaydı"

- **1000 kişi aynı anda açsa?** Site yalnız dosya sunar, hesap herkesin kendi bilgisayarında yapılır. Sunucuda sıra oluşmaz.
- **Tablo 10 kat büyüse?** 30 MB sınırına takılır. Sınır bilerek var: telefonda büyük dosya sekmeyi kapattırıp çalışmayı kaybettiriyordu.
- **Anahtar dosyası kaybolsa?** Etiketli yanıt açılamaz; asıl dosya sende olduğu için yeniden maskelenir. Kurtarma yolu bilerek yok.
- **Mobil uygulama gerekir mi?** Hayır. Sayfa telefonda çalışır, ilk açılıştan sonra internet de istemez (`sw.js`).
- **Kullanıcı hesabı eklenseydi?** Şablonlar cihazlar arasında taşınırdı ama anahtarın sunucuda durması gerekirdi; ürünün sözü bozulurdu.

**Şöyle daha iyi olur:** Mevsim analizi yapan kullanıcıya tarih kaydırmanın ayları değiştirdiğini kaydırma satırında hatırlatmak.

## 9. Sorular, zor sorular ve kendini test et

Cevaplar örnektir; söylemeden önce kendi deneyimine göre düzelt.

- **"Kodu yapay zekâ yazdıysa sen ne yaptın?"** Hangi verinin gizli sayılacağını, etiketin nasıl görüneceğini ve neyin sorulması gerektiğini ben belirledim. Ad listesinin genişlemesi benim kararımdı.
- **"Katsayıyı bulurlarsa?"** Tek bir gerçek değeri bilen bulur. Rakamın kendisi hassassa ölçekleme değil, aralık ya da sütunu çıkarma seçilir.
- **"Neden doğrudan yapay zekâya göndermiyor?"** Gönderseydi "veri bu sayfadan çıkmaz" sözü bozulurdu. Göndermeyi insan yapar.
- **"Hiç sızıntı yaşadın mı?"** Evet. Kendi testimiz 1 Aralık 2026'da Word ve PowerPoint'in görünmeyen köşelerinde beş sızıntı buldu, hepsi kapandı. 23 Aralık'ta da seçilmeyen telefon sütununun yeşil yazıyla gittiği görüldü; artık soruluyor.

<details><summary>Yapay zekâ iki gizli tutarı topladı. Toplam geri açılır mı?</summary>
Evet. Hepsi aynı katsayıyla çarpıldığı için toplam da aynı katsayıyla çarpılmıştır.
</details>
<details><summary>Yanıtta telefon numarası var, katsayıya bölünür mü?</summary>
Hayır. Kayda bakılır; telefon ölçeklenmiş bir değer olmadığı için dokunulmaz.
</details>
<details><summary>Sorumlu sütununu gizledim, ad not sütununda da geçiyor. Açık mı kalır?</summary>
Hayır, yayma turu orada da etiketler. Emin olunamayan yazılış varsa listelenir.
</details>

**Bozarak öğren (yerel kopyada).** `mcp/package.json` sürümünü 1.3.5 yap, `node --test test/belge.test.js` koş. Beklenen: `not ok 1 - sürüm her dosyada aynı`. Geri al.

**5 dakikalık anlatım:** Örnek tablo açık gelir → Operasyon etiketli, Maliyet ölçekli → Karşılaştır → "Göndermeden kontrol" özeti → örnek yanıtın açılması (431.839 yerine gerçek tutar) → kapanış: "veri bu sayfadan çıkmadı".

## 10. Kavram sözlüğü

| Terim | Anlamı |
|---|---|
| Takma adlandırma | Adı etiketle değiştirmek; anahtar varsa geri döner. Koliye müşteri adı yerine kod yazmak gibi |
| Anonimleştirme | Geri dönüşü olmayan gizleme |
| Katsayı | Bütün sayıların çarpıldığı gizli sayı |
| Anahtar dosyası | Etiket ve katsayının şifreli listesi; sevk irsaliyesinin aslı gibi, koliyle birlikte gitmez |
| Kanarya | Teste bilerek konan sır; çıktıda görülürse sızıntı var demektir |
| MCP | Yapay zekâ istemcisinin yerel programın araçlarını çağırma yolu |
| Web Worker | Sayfanın arkasında çalışan ikinci işçi; ekran donmaz |
| Recall / kesinlik | Olması gerekenin kaçı bulundu / bulunanın kaçı doğru |

## 11. Değişiklik günlüğü

| Tarih | Ne oldu |
|---|---|
| Sıradaki sürüm (yayımlanmadı) | Vardiya, yıl, ay, hafta, gün, saat, sıra, kat, hat gibi sınıf ve takvim sütunu seçilince ölçekleme önerilmez, etiketlenir (vardiya 2 → 1,62 anlamsızdı). Karar başlığın son sözcüğüne ve değere birlikte bakar (`classColumn`): `Vardiya Süresi`, `İzin Günü`, `Vardiya` altında 412 ölçüdür, ölçeklenir (`test/sinif-sutunu.test.js`). Sızıntı düzeltmesi (sirdas-tesvik-01): `Demir, Ayşe Demir` artık `Demir, [AD_1]` çıkar (eskiden `[AD_1] Demir`: gizli kişinin soyadı açıkta kalıyordu). Son güvence: gizlenen adın tek başına açıkta kalan her sözcüğü "adın bir parçası" diye sayısıyla ve yeriyle bildirilir, kendiliğinden gizlenmez (`test/acikta-parca.test.js`, tohumlu rastgele test). Alt alta "Soyad, Ad" listesinde satır sonunu aşan eşleşme gizli adı açıkta bırakmaz; açık parça varken yeşil yazı çıkmaz, metin ekranında ve MCP'de de tek satırla söylenir; Word kontrol paneli çizilemezse kopyalama ve indirme kapanır (`test/ucuncu-tur.test.js`). Tam ters yazılmış ad (`Koç, Elif Su`, `Kaya Demir, Ayşe Nur`, `O'Brien, Sean`) bütünüyle gizlenir; komşu sözcük başka birinin adı olabiliyorsa gizlenmez, açıkta kalan parçası bildirilir (`test/ters-ad.test.js`). Ters yazılmış adda virgül yerinde kalır (`Koç,Elif Su,Depo` → `[AD_1_SON],[AD_1_ILK],Depo`): yapıştırılmış tabloda sütun kaymaz, geri açılan metin girdinin yazılışına döner. Aynı kişinin bütün yazılışları aynı numarayı taşır; büyük harfli ya da başka yazılış sona ek alır (`DEMİR` → `[AD_1_SON_2]`), ek kısaltılırsa asıl yazılış açılır. Yalnız ı/i farkı olan iki kişi ayrı numara alır; yanıtta açılamayan etiket bildirilir (`test/virgullu-tablo.test.js`). Kesmeli soyadı önde yazılınca (`onayladı, D’Arcy, Emily`, `O'Brien,Rachel,Depo`) tek harfi bile açık kalmaz; gizlenemiyorsa bütün olarak bildirilir. Sütun başlığı ve unvan (`Fazla Mesai`, `Depo Operasyon Uzmanı`) artık "bu ad olabilir" diye sorulmaz; aynı açık parça bir kez sayılır. 30.000 satırlık tabloda süre 1.3.11'in düzeyine indi (`test/guclendirme.test.js`). Gizlenen aralık yapıdan güvencelidir: 1.3.11'in ad bulma kuralı `tabanAdlari` adıyla dondurulmuş durur, gizlenen = yeni kural ∪ taban; taban yalnız aralık verir, numarayı yeni kural verir (`test/taban.test.js` kuralın değişmediğini ve rastgele girdide açık harf kalmadığını denetler). Tek istisna, kullanıcının onayladığı 13 iş sözcüğüdür (`ACIK_SOZ`, kapalı liste): `Nakliye`, `Ofis`, `Depo`, `AŞ`, `Raf`, `Sevkiyat`, `Kat`, `Kalite`, `Rampa`, `Paket`, `Öğle`, `Belediye`, `Hasarlı`. Yalnız tek başına kişi sanıldığında (`Sorumlu: Depo`, `DEPO`) açılır. Arada noktalama olmadan bir adın hemen ardındaysa (`Ayşe Nur Depo`, `Ali Yılmaz Depo'da`; tanınmayan büyük harfli sözcük de ad sayılır), ardında yalnız ad varsa (`Kat Demir`, `Paket, Ali`), kullanıcı ad olarak verdiyse, unvanı varsa ya da ad sütunundaysa gizli kalır; bunlardan biri belgede bir kez görülürse sözcüğün öteki geçişleri de açılmaz (`adOlanSozler`). Bedeli: soyadı bu sözcüklerden biri olan ve belgede adıyla yan yana hiç yazılmamış kişi (`Müşteri: Rampa`) açık kalır. Öteki fazladan gizlenen sözcükler (`York`, `Usta`, `Sabah`) gizli kalır; `Nakliye AŞ` bütün olarak şirket adı sayılıp gizlenir. İlk adları ya da soyadı unvan veya hitapla geçerse (`Bahar Nur Bey`, `Sezgin Bey`, `Arslan Bey`) ve bu adı taşıyan tek gizli kişi varsa onun numarasını alır. Birden çok kişi varsa, başka biri olduğu metinden anlaşılıyorsa (başka soyadı, `diğer`) ya da iki ilk adın yalnız biri geçiyorsa ayrı numara verilir ve ekranda tek satırla söylenir. Verilen adın önündeki sıradan sözcük (`Anahtar Oya Bozkurt`) ada katılmaz. İlke (`tekilAdlar`): ad soyad belgenin herhangi bir yerinde kendi başına geçiyorsa ya da kullanıcı verdiyse, onunla biten uzun yazılış (`Kasap Ayşe Kaya`) söz ve konum ne olursa olsun aynı numarayı alır; söz tanınmıyorsa bildirilir. Öndeki söz de ad ya da soyadıysa (`Fatma Ayşe Kaya`, `Boysan Murat Berkmen`) bütünü gizlenir, ayrı numara verilir ve bildirilir. `Yeni başlayan Sezgin Bey`, `Müşteri: Sezgin Bey` listedeki kişiye bağlanır ama aynı satırda toplanan bir notla söylenir (`test/kapanis-dort.test.js`). Kullanıcı ad vermeden de iş belgelerindeki adlar bulunur: `Teslim alan:`, `Kazazede:`, `İmza:` gibi etiketler, sohbet dökümü, yoklama ve puantaj; kullanıcı hiç ad vermediyse ekran yeşil yazmaz, kişi adlarını kontrol etmesini söyler (`test/duzen-adlari.test.js`) |
| 2026-12-24 | 1.3.11: MCP iletileri `SIRDAS_DIL=en` iken İngilizce (SIR-04); yanlış parola artık nedenini söylüyor. Kişisel veri ölçümü üç grup, README sahadaki oranı yazıyor (SIR-03) |
| 2026-12-24 | Bu belge yazıldı. Test sayısı README'den çıktı, sürüm eşitliği testle denetleniyor, `tests/` siteye yüklenmiyor |
| 2026-12-23 | 1.3.7–1.3.10: sahadaki yazılışlar, seçilmeyen kişisel sütun sorusu, yarı gizli sütun uyarısı |
| 2026-12-22 | 1.3.5–1.3.6: ortak içe aktarma, gerçek dosyalarla sınama |
| 2026-12-19 | 1.3.0–1.3.3: gönderim kaydı, gizli Office parçaları, 742 adlık liste |
| 2026-12-01 | Sızıntı korpusu |
