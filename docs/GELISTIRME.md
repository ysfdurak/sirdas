# Sırdaş · geliştirici notları ve öğrenme rehberi

Bu belge, projeyi kendin değiştirebilmen ve sorulduğunda anlatabilmen için yazıldı. Her bölüm “ne var, neden böyle, nasıl değiştirilir” sırasıyla gider. Sonda mülakatta ya da sunumda gelebilecek sorular ve kısa cevapları var.

## 1. Klasör yapısı

```
sirdas/
├─ src/core.js        ← ÇEKİRDEK: maskeleme, geri açma, şablon, şifreleme, XML tarayıcı, JSON/XML alanları. DOM ve ağ yok.
├─ src/ice-aktarma.mjs ← portföyün ortak içe aktarma paketi (kodlama, ayraç, CSV, başlık anahtarı); esitle.sh ile kopyalanır, elle değişmez
├─ src/ice-aktarma.js ← ÜRETİLİR (tools/ice-aktarma-uret.mjs, build.mjs da çalıştırır): paketin klasik betik eşi, core.js'ten önce yüklenir
├─ src/ofis.js        ← Office katmanı: biçimli Excel (ExcelJS), Word ve PowerPoint (JSZip), PDF metni (pdf.js)
├─ src/app.js         ← web arayüzü (ekran, seçim, dosya işleri)
├─ src/i18n.js        ← Türkçe ve İngilizce arayüz metinleri
├─ src/worker.js      ← arka plan hesaplayıcısı (büyük tablolar için)
├─ web/source.html    ← sayfanın HTML iskeleti ve CSS'i (DÜZENLEDİĞİN dosya)
├─ tools/build.mjs    ← source.html'den index.html, en/index.html, dist/artifact.html üretir
├─ index.html, en/    ← ÜRETİLİR (elle düzenleme, üzerine yazılır)
├─ eklenti/           ← Excel eklentisi: manifest.xml, gorev.html, eklenti.js, ikonlar
├─ mcp/               ← yerel MCP sunucusu (sunucu.mjs), işlemleri (islemler.mjs), iki dilde iletileri (metin.mjs), testleri
├─ test/core.test.js  ← çekirdek testleri; test/ornek/ deneme belgeleri; test/eklenti/ sahte Excel'le eklenti denemesi
├─ lib/               ← SheetJS 0.20.3, ExcelJS 4.4.0, JSZip 3.10.1, pdf.js 4.10.38, yazı tipleri, lisansları
└─ sw.js, wrangler.jsonc, .assetsignore, _headers, sitemap.xml, robots.txt, favicon.svg, og.png
```

**Neden tek çekirdek?** Web, Worker, Excel eklentisi, MCP ve testler aynı `core.js` ve `ofis.js` dosyalarını kullanır. Bir kural değişince dört yerde değil, bir yerde değişir ve testler hepsini birden korur. Bu, projelerde istediğin “aynı çekirdek üzerinde web + MCP” ikili yapısının kendisi.

## 2. Çekirdeğin içi (src/core.js)

| Ad | Ne işe yarar |
|---|---|
| `newKey()` | Yeni anahtar: boş etiket listesi, gizli **katsayı** (0,35–0,85 ya da 1,15–2,60) ve gizli **tarih kaydırması** (±6–52 tam hafta). |
| `makeLedger(key)` | Tek bir hesaplamanın defteri. Var olan etiketleri okur, yenilerini `fresh` içine yazar. Numaralar etiket türüne göre artar: `OPERASYON_1`, `OPERASYON_2`… |
| `commit(key, sonuç)` | Yeni etiketleri anahtara işler. Arayüz bunu yalnızca **kopyalayınca ya da indirince** çağırır. Böylece seçimle oynarken numaralar boşuna şişmez. |
| `maskBook(kitap, anahtar, ayar)` | Tablo maskelemenin kalbi. Üç tur çalışır (aşağıda). |
| `maskText(metin, anahtar, ayar)` | Metin görünümü: elle seçilen terimler, bilinen değerler ve isteğe bağlı kişisel veri tespiti. |
| `restoreText` / `restoreValue` | Geri açma. Metin için parçalar döndürür, Excel hücresi için tek değer. |
| `makeProfile` / `applyProfile` / `profileScore` | Şablonlar: sütun kurallarını **başlık adıyla** kaydeder, aynı başlıklı dosyaya uygular, ne kadar uyduğunu ölçer. |
| `encryptKey` / `decryptKey` | Anahtar dosyası: PBKDF2-SHA256 (250.000 tur) ile paroladan anahtar türetilir, içerik AES-GCM 256 ile şifrelenir. |
| `makeFinder(değerler)` | Gizlenen değerleri her yazılışıyla, sayı ve tarihleri değeriyle arayan bulucu (aşağıda). |

### maskBook'un üç turu
1. **Seçimler.** Her hücre için şu sıra izlenir: kullanıcı bu hücreyi açtıysa (delik) dokunulmaz; başlık satırıysa yalnızca açıkça seçildiyse gizlenir; sütun kuralı varsa işlem uygulanır (etiketle, çıkar, ölçekle, aralık, tarih, grup); tek hücre seçildiyse etiketlenir. Gizlenen her metin değeri bir “havuza” eklenir.
2. **Yayma ve tespit.** Havuzdaki değerler, seçilmemiş hücrelerin içinde aranır (`Proje Atlas deposu` → `[OPERASYON_1] deposu`). İstenirse kişisel veri tespiti de burada çalışır.
3. **Kontrol.** Sayfa adları gizlenir (`Sayfa 1`). İstatistikler toplanır. Sızıntı taranır: değer yayma kapalıyken hücrelerde açık kalan gizli değerler, sayfa adları ve etiket adının kendisi (`Proje Atlas` başlıklı sütunun etiketi `PROJE_ATLAS` olur, bu da bir sızıntıdır).

### Hücre çıktısının biçimi
Değişmeyen hücre özgün değerini korur (metin, sayı ya da tarih). Değişen hücre `{ p: [parça, …] }` olur. Bir parça şunlardan biridir:
- düz metin;
- `{ t: 'OPERASYON_1', v: 'Proje Atlas' }`, yani etiket;
- `{ x: yeni değer, v: özgün, k: 's' | 'b' | 'd' | 'g' }`, yani ölçek, aralık, tarih ya da grup.

Önizleme bu parçaları renklendirir. `toAOA` ise Excel'e yazılacak düz değerlere çevirir: tek parçalı ölçek ya da tarih Excel'de gerçek sayı ya da tarih olarak kalır.

### Neden ölçekleme, neden tam hafta?
- **Ölçekleme:** Sayıyı etiketlersen (`[MALIYET_1]`) yapay zekâ toplayamaz. Hepsini aynı katsayıyla çarparsan toplam, ortalama, sıralama ve oranlar doğru kalır. Yanıttaki sonuç katsayıya bölünerek gerçeğe döner. Zayıf yanı şu: tek bir gerçek değeri bilen biri katsayıyı bulabilir. Bu yüzden arayüz bunu “şifreleme değildir” diye açıkça yazar.
- **Tam hafta:** Depo ve operasyon verisinde haftanın günü önemlidir (pazartesi yükü gibi). 7'nin katı kadar kaydırınca gün korunur, tarih ise ele vermez.
- **Katsayı neden 1'e yakın değil?** 0,95 gibi bir katsayı değerleri neredeyse olduğu gibi bırakırdı.
- **Katsayıyı kullanıcı verebilir mi?** Evet (`checkFactor`, `setFactor`; Aralık 2026). Kurallar çekirdekte, site ve eklenti aynısını kullanır: 0,05–50 arası, 0,9–1,1 reddedilir, tek ondalıklı ya da tam sayı (3, 2,5, 0,4) kabul edilir ama uyarılır, çünkü maskeli sayıların hepsi 3'ün katıysa katsayı kendini ele verir. Anahtarla bir sütun ölçeklendikten sonra katsayı değişmez (`factor_in_use`): eski maskeli dosya ancak eski katsayıyla geri açılır; değiştirmek için yeni oturum gerekir.
- **Neden her sütuna ya da bölüme ayrı katsayı yok?** Tek katsayı sütunlar arası hesabı (Satış − Maliyet, marj) doğru tutar ve yanıttaki bir sayının hangi katsayıyla geri açılacağı belirsiz kalmaz. Bölümler arası ilişkiyi gizlemek için bölüm adı zaten etiketlenir; kesin değer hassassa aralığa çevir ya da çıkar.

### Sayı biçimi tuzağı
`412.000` Türkçede dört yüz on iki bin, İngilizcede dört yüz on iki tam sıfırdır. `parseNumber(v, hint)` tek ayırıcı ve ardından tam üç hane gördüğünde dile bakar: `tr` ise binlik, `en` ise ondalık sayar. Excel'den gelen sayılar zaten sayı olarak (ham değer) gelir ve bu sorunu yaşamaz.

### Gizlenen değeri her yazılışıyla bulmak: makeFinder
Seçilen değer çıktıda çoğu zaman başka bir yazılışla kalır: `BLUE BRIDGE`, `yıldırım inşaat` (A.Ş. olmadan), `Mavi Köprünün`, `45.250 TL`, `2 Mart 2026`. `makeFinder(değerler)` bunları tek geçişte arar.
- **Sözcükler:** Metin `foldText` ile katlanır (küçük harf, i/ı/I/İ aynı, aksan yok; uzunluk değişmediği için konumlar kaymaz) ve sözcük ağacında (trie) aranır. Değer sayısında sınır yoktur; eski tek büyük regex 5.000 değerden sonrasını aramıyordu.
- **Sayı ve tarih:** Gizlenen sayı ve gün, yazılışına değil değerine göre aranır (`412345` = `412.345` = `412.345,00`; `02.03.2026` = `2 Mart 2026`). Başka hücrede bulununca etiketlenir; ölçeklenmez, çünkü geri açarken hangi hücrenin ölçeklendiği bilinemezdi.
- **Bitişik, ters, kodlu:** `2026Zümrüt Konak`, `Öztürk, Mehmet`, `mehmet.ozturk@x.com`, `Mavi%20K%C3%B6pr%C3%BC`, `20260302` de bulunur. Bağlantı, e-posta ve dosya adındaki yazılış kendi etiketini alır ki geri açınca aynen dönsün. Excel sayı biçimindeki ad (`0" Zümrüt Konak"`) `book.formats` ile taranır.
- **Yalnız listelenen:** küçük harfle bitişik ad, araya giren ikinci ad, yuvarlanmış tutar (`412 bin`), yılı yazılmamış gün (`2 Mart`), adet sütununda aynı sayı, açık iki sütundan hesaplanabilen gizli sütun (`near.calc`).
- **Kesin / belirsiz:** Her eşleşme `sure` taşır. Kesin olan gizlenir. Belirsiz olan (1–2 harfli ad, küçük sayı, `Aliye` gibi ek olabilecek yazılış, tek sözcüğe inen firma adı) gizlenmez, `near` listesine yeriyle girer. `cfg.hideNear` onları da gizler.
- **Formüller:** `bookFromSheetJS` formülleri `sheet.formulas` içinde verir; `derivedCells` gizli sayıdan hesaplanan ve seçilmemiş hücreleri (KDV = Tutar × 0,2) zinciriyle bulur.

**Kural:** Yeşil yazı (`ck_ok`) ancak `leaks.total` ve `near.total` sıfırken, seçilmeyen kişisel veri sütunu da yokken (`openPersonal`) çıkar. Yeni bir yazılış ya da saklanma yeri eklerken önce `test/acik-kalan.test.js` içine satır ekle.

## 3. Arayüz (src/app.js)
- **`state`:** Açık kitap, sayfa ayarları (`sheetCfg`: kurallar, seçili hücreler, delikler), seçenekler, anahtar, son sonuç.
- **`refresh()`:** Her seçim değişikliğinde çekirdeği çalıştırır. Hesap Worker'da yapılır, yalnızca ilk 200 satır geri gelir. Eski bir hesabın sonucu geç gelirse `seq` sayacı onu atar.
- **`eff()`:** Ekranda geçerli anahtar, yani kaydedilmiş anahtar artı henüz kopyalanmamış yeni etiketler. Örnek veride yanıt hemen geri açılabilsin diye var. (`S.keyWith`)
- **`leaveSample()`:** Kullanıcının ilk metni, dosyası ya da anahtarı gelince örneğin anahtarı atılır; yoksa örnekteki adlar ve katsayı kullanıcının yanıtını bozuyordu.
- **Kopyala ve Excel indir:** Bu ikisi tüm satırlarla yeniden hesaplar (`keepRows: 0`) ve ardından `commit` eder.
- **Şablonlar:** Tarayıcıda (`localStorage`, `sirdas_sablonlar`) saklanır, `.json` olarak alınıp verilebilir. Dosya açılınca uyan şablon varsa (%60 ve üstü) önerilir.
- **Ortam (`SIRDAS_ENV`):** Sitede kütüphaneler `/lib/`, Worker `/src/worker.js` yolundan gelir ve indirme tarayıcının kendisiyle yapılır. claude.ai sayfasında kütüphaneler jsDelivr'den gelir, Worker kodu sayfaya gömülüdür, indirme claude.ai'nin indirme onayıyla yapılır.


## 3b. Biçimi koruyan katman (src/ofis.js)

### Excel: neden iki kütüphane?
SheetJS hızlı okur ama ücretsiz sürümü biçimi yazamaz. ExcelJS biçimi korur ama okuması yavaştır. Bu yüzden iş bölündü:
- **Okuma (SheetJS):** Ekrandaki ızgara ve `maskBook` SheetJS'in okuduğu değerlerle çalışır. `bookFromSheetJS`, her satırın Excel'deki gerçek satır numarasını (`pos.r`) ve ilk sütunu (`pos.c0`) saklar. Boş satırlar atlansa da hücre asıl yerine yazılabilir.
- **Yazma (ExcelJS):** `excelMaskPreserve`, asıl dosyayı ExcelJS ile açar ve yalnızca hücre **değerlerini** değiştirir; stil olduğu gibi kalır.
- **Temizlik:** Notlar ExcelJS'e verilmeden dosyadan sökülür (`stripNotes`). Hem değer sızdırırlar hem de bazı programların yazdığı not biçimini ExcelJS okuyamaz. Ardından formüller değere çevrilir; açılır listeler, koşullu biçimler, tablolar, görseller, tanımlı adlar, üst ve alt bilgiler ve belge özellikleri silinir.
- **Birleştirilmiş hücreler:** ExcelJS'te alt hücreye yazmak ana hücreyi değiştirir, bu yüzden alt hücreler atlanır.
- **Grafik, görsel, metin kutusu, pivot tablo:** Çizimler ve resim dosyaları ExcelJS'e verilmeden sökülür (`stripNotes`); görselin asıl baytları böylece dosyada kalmaz. `excelExtras` bunları sayar, arayüz indirmeden önce ve sonra söyler.
- **Değişmeyen hücreye dokunulmaz:** Süre hücrelerini (`[h]:mm`) yeniden yazmak 24 saat kaydırıyordu; artık yalnız maskelenen hücre yazılır.

### Word ve PowerPoint: XML tarayıcı
Bir .docx ya da .pptx, içinde XML dosyaları olan bir zip'tir. Metin `<w:t>` (Word) ve `<a:t>` (PowerPoint) öğelerinde durur; bir paragraf da (`<w:p>`, `<a:p>`) birden çok "parça"ya (run) bölünebilir. Örneğin "**Proje** Atlas" yazıldığında "Proje" kalın bir parça, "Atlas" ayrı bir parçadır.
1. **Tarama:** `xmlScan`, XML'i DOM kurmadan tarar ve her metin düğümünün başlangıç ve bitiş konumunu, hangi paragrafa ait olduğunu verir. DOM kurmadığı için tarayıcıda ve Node'da aynı çalışır, dosyanın geri kalanına da hiç dokunmaz.
2. **Maskeleme:** Paragrafın parçaları birleştirilir ve `maskTexts` ile maskelenir. Bütün paragraflar tek defterle, iki turda işlenir; 5. paragrafta bulunan ad 2. paragrafta da gizlenir.
3. **Dağıtma:** `redistribute` etiketi değerin başladığı parçaya yazar ve değerin diğer parçalardaki harflerini siler. Etiket ilk parçanın biçimini alır.
4. **Yazma:** `xmlApply`, yalnızca değişen metin aralıklarını yazar.
5. **Temizlik:** `scrub` belge özelliklerini, yorum ve değişiklik yazarlarını, önizleme resmini ve gömülü nesneleri (grafiklerin Excel verisi) temizler. Harici bağlantı adresleri `https://baglanti.invalid/BAGLANTI_1` olur, gerçeği anahtarda durur ve geri açınca döner. Yer imi, içerik denetimi ve slayt adları temizlenir. Üst bilgi, yorum, konuşmacı notu ve grafik metni ekranda ayrı bölüm olarak gösterilir; `docMask` bitmiş dosyayı bir kez daha tarar (`scanOut`). 1.2.5'ten beri (denetim GH-017) **öznitelikteki** değerler de temizlenir: şekil/resim adı, alternatif metni ve başlığı (`wp:docPr`, `p:cNvPr` → "Nesne 7"), basit alan kodu talimatı (`w:fldSimple w:instr`), Word belge değişkenleri (`settings.xml → w:docVars`), iliştirilmiş şablon yolu ve özel özellik adları. Eski PowerPoint yorum metni (`p:text`) maskelenir.

### Sızıntı korpusu (mcp/sizinti.test.mjs)
Maskelemenin vaadi "dışarı çıkan dosyada sır yok"tur; bunu örnek dosyayla değil **saldırgan** dosyayla sınarız. Test, tek bir sırrı (kanarya) Word, PowerPoint ve Excel'in görünmeyen köşelerine saklar: dipnot, sonnot, yorum ve yazarı, izlenen silme, alan kodu, metin kutusu, resim alt metni, belge değişkeni, özel/çekirdek özellik, harici bağlantı, customXml, slayt şablonu, gizli ve çok gizli sayfa, not, formül, veri doğrulama listesi, koşullu biçim, üst/alt bilgi, tanımlı ad, tablo, sayfa adı. Maskeleme sonrası zip'teki **her** parçada (iç içe Office dosyaları dahil; ham bayt, XML çözülmüş metin ve UTF-16) kanaryayı arar. Hata yolunda yarım çıktı yazılmadığı ve hata iletisinde sır olmadığı da denetlenir.

> ⚠️ İlk çalıştırmada (1 Aralık 2026) korpus 5 gerçek sızıntı buldu (şekil adı/alt metni, alan kodu özniteliği, belge değişkeni, özel özellik adı, eski PowerPoint yorumu); hepsi kapatıldı. Yeni bir saklanma yeri öğrenince önce korpusa ekle, testi kırmızıya düşür, sonra düzelt.
>
> 🧪 **Bir test daha:** Korpus, kurgusal XML'le üretilir. Gerçek Office'te (Windows Word/PowerPoint) kaydedilmiş, izlenen değişiklik + SmartArt + gömülü Visio içeren bir dosyayla elle bir tur yap; ImageOCR (resimdeki yazı) Sırdaş'ın kapsamı dışında, arayüz bunu "görseller maskelenmez" uyarısıyla zaten söylüyor.

Geri açma aynı yolu tersinden izler.

### JSON ve XML alanları
`structFields`, JSON'da `kayitlar[].musteri.ad`, XML'de `Liste/Musteri/Ad` ve öznitelik için `Liste/Musteri/@vkn` biçiminde alan yolları çıkarır. `maskStruct` kuralları bu yollarla uygular.
- **JSON:** Veri yeniden yazılır; girinti korunur.
- **XML:** Yalnızca değişen aralıklar yazılır, böylece boşluklar ve öznitelik sırası aynen kalır. Gizlenen değer yorumda, işlem yönergesinde ve satır içi etiketle bölünmüş metinde de aranır; yazılan XML bir kez daha taranır.
- **JSON sayıları:** `12345678901234567890` ve `1000.00` gibi yazımlar JavaScript sayısına çevrilince bozulur; `parseJSON` ve `stringifyJSON` bunları harfi harfine taşır.
- **Geri açma:** Alan, gönderildiği yoluyla tanınır (`siparis.tutar` ölçeklendi diye `iade.tutar` bölünmez); yolu değişen değerde gönderim kaydına bakılır.

### PDF
pdf.js sayfaların metnini çıkarır ve metin Metin görünümünde maskelenir. Maskeli bir PDF üretmek, sayfa düzenini ve yazı tiplerini yeniden kurmayı gerektirir; bu sürümde bilerek yapılmadı.

### Yanıttaki sayı maskeli mi, açık mı: gönderim kaydı (key.rec, 1.3.0)
Önceden başlığı eşleşen sütundaki ve metindeki 100 ve üstü her sayı katsayıya bölünüyordu: dokunulmamış özet sayfası, telefon numarası, açık gönderilen tutar bozuluyor; 90 TL ya da 2000 TL ise maskeli kalıyordu. Artık maskeleme ne gönderdiğini anahtara yazar (`recorder`), geri açma tahmin etmez (`judgeNumber`, `shiftDates`).

| Yanıttaki sayı | Karar |
|---|---|
| Ölçeklenen bir değerin aynısı ya da yuvarlanmışı | Gerçeği kayıttan birebir |
| Sütun toplamı, ortalaması, grup toplamı, iki değerin toplamı ya da farkı | Gerçek hesabın sonucu |
| Açık gönderilmiş sayı, bunların toplamı, üretilmiş aralık yazısı | Dokunulmaz |
| Telefon, IBAN, yüzde, saat, kod, adet ve satır no | Dokunulmaz |
| Para birimli ya da tutar diye anılan, kayda bağlanamayan | Katsayıyla çevrilir, **listelenir** |
| Hiçbiri | Bırakılır, **listelenir** |

- **Sütunun hali:** Dosyada ve yapıştırılan tabloda sayfa ve başlık (`cols`) belirleyicidir; küçük sayılar ve yıla benzeyenler böyle tanınır.
- **Yanıta eklenen sütun:** `answerColumns` başlığa değil satırlara bakar. Ölçekli sütunla oranı her satırda aynı olan (KDV), açık sütuna bölünmüş ya da iki ölçekli sütunun toplamı, farkı olan sütun çevrilir. Çevrilmeyen tek hesap, sütunun kendi toplamına ya da kendi bir değerine bölünmüş halidir (pay, endeks): katsayı sadeleşir.
- **Sessiz kalma yok (`askColumn`):** Satırlardan çıkarılamayan yeni sütun, başlığı ne olursa olsun “olduğu gibi bırakıldı” diye listelenir ve çevirme seçeneği verilir. Yalnız ölçekli tutar olamayacaklar sessiz geçilir: açık gönderilmiş sayı, kod, yıl, yüzde, 1'den küçük oran, 100'den küçük tam sayı (sıra, gün), adet. Yeni bir sessiz yol eklersen `test/gidis-donus.test.js` içindeki matris kırmızıya düşmeli.
- **Aynı değerin başka yazılışı (`rec.forms`):** “+90 532 …” ile “0532 …”, “17 Kasım 2025” ile “17.11.2025” tek etiket alır (yapay zekâ aynı değer olduğunu görür). Hangi yazılışın nerede durduğu, etiketin iki yanındaki en çok 16 harfle anahtara yazılır; cümle değişmediyse metin kendi yazılışıyla döner, değiştiyse değerin kendisi yazılır.
- **Virgüllü CSV ve JSON:** `tableAt` başlığı tanınan tabloda satırı içindeki metne bakmadan hücrelerine ayırır (“ilk 3 ay; sonra”), virgüllü değer açılan hücreyi tırnağa alır. Geçerli JSON parçaları (`jsonSpans`) kendi sayı yazımıyla okunup yazılır; sonuç yine geçerli JSON'dur.
- **Para birimi** yalnız aynı satırda ve kendi sayısında geçerlidir: "296.772 TL" satırından sonraki "2." sıra numarasıdır.
- **Seçim:** `opts.unsure` (`'on'` / `'off'`) ya da metinde `numState`. Web, eklenti ve MCP (`emin_olunamayan`) aynı listeyi kullanır.
- **Eski anahtar:** Kaydı olmayan anahtar yüklenir (`partial`); eski kuralla çevrilen her sayı listeye girer.
- **Anahtarın içinde** artık açık gönderilen sayılar da durur; dosya bu yüzden büyür (20.000 satırda yaklaşık 0,8 MB). Parolayla şifrelenir.

### Sayıların geri dönüşü: roundest
Ölçeklenen sayının son hanesi yuvarlandığı için geri bölününce 411999,996 gibi bir sonuç çıkar. `roundest`, maskeli değerin hassasiyetinin izin verdiği aralıktaki en yuvarlak değeri seçer: ±0,5 son hane ÷ katsayı aralığında kalan 412000. Excel ve JSON'daki sayı hücreleri iki ondalık fazla saklanır, bu yüzden tam döner.

## 3c. Excel eklentisi (eklenti/)
- **Kural:** Bölme Excel'deki seçimi kurala çevirir. Seçim kullanılan alanın tamamını kaplıyorsa sütun kuralı olur, kaplamıyorsa hücre kuralı.
- **Maskeli kopya:** `Office.context.document.getFileAsync` kitabın dosyasını dilimler halinde verir. Dosya web sürümündeki yoldan geçer: SheetJS → `maskBook` → `excelMaskPreserve`. Sonuç `Excel.createWorkbook` ile yeni kitap olarak açılır.
- **Geri açma:** Kullanılan alanın `formulas` matrisi okunur, hücreler çevrilir ve matris geri yazılır. Formüllerde yalnız tırnak içindeki etiketler ve bu oturumda üretilmiş sabitler değişir (`restoreFormula`). Tarih hücreleri Excel'de seri sayıdır; geri kaydırmak için seri sayıdan gün farkı çıkarılır.
- **Deneme:** Gerçek Excel olmadan `test/eklenti/office-mock.js` küçük bir Excel nesne modeli taklidi kurar.

## 4. Değiştirme tarifleri
- **Yeni bir sütun işlemi eklemek:**
  1. `core.js` → `maskBook` 1. turunda `rule.action === 'yeni'` dalını yaz.
  2. `app.js` → `ACTIONS` listesine ekle.
  3. `i18n.js` → `act_yeni` ve `note_yeni` metinlerini iki dile de ekle.
  4. Bir test yaz.
- **Yeni arayüz metni:** `web/source.html` içinde `data-t="anahtar"` kullan, anahtarı `i18n.js` dosyasına iki dilde ekle, `npm run build` çalıştır. Anahtar bir dilde eksikse derleme hata verir.
- **Yeni kişisel veri türü:** `core.js` → `CATS` ve `findCandidates`; `i18n.js` → `CATN`.
- **Sürüm çıkarmak:** `core.js` içindeki `VERSION`, iki `package.json` ve `sw.js` içindeki `CACHE` adını güncelle; ardından `npm run build` ve `npm test`.

## 5. Testler
`npm test` üç şey çalıştırır:
- **Çekirdek testleri:** Doğrulayıcılar, etiket tutarlılığı, değer yayma, sızıntı, çıkarma, ölçekleme ve geri çevirme, tarih kaydırma (haftanın günü), aralık ve grup, hücre ve delik, çok sayfa, şablon, şifreleme, sayı ayrıştırma, 20.000 satırlık hız testi; ayrıca bölünmüş paragraflar, JSON ve XML alanları.
- **Açık kalan değer testleri (`test/acik-kalan.test.js`):** Gizlenen değerin başka yazılışı, sayı ve tarih karşılığı, formül sonucu; her biri yeniden üretilmiş bir sızıntıdır.
- **Geri açma testleri:** `test/geri-acma.test.js`: açık ve maskeli sayı ayrımı, tarih ve etiket yazılışları, formüller, eski anahtar; rastgele tabloların her katsayıda birebir dönmesi.
- **Gidiş dönüş ve yanıt matrisi (`test/gidis-donus.test.js`, Excel ve Word için `mcp/ofis.test.mjs`):** Maskeli çıktı değiştirilmeden geri konunca kaynağın aynısı çıkmalı. Matris, türetilmiş sütunu 25 başlık, 6 hesap, 5 biçim ve 4 katsayıyla dener: her değer ya doğru çevrilir ya listelenir.
- **Ofis testleri:** Biçimli Excel (renk, sayı biçimi, temizlik, geri açma), Word, PowerPoint (grafik verisi dahil) ve PDF; deneme belgeleri `test/ornek/` içinde.
- **MCP testi:** Gerçek bir MCP istemcisiyle sunucuyu başlatır, dosyayı maskeler, yanıtı kaydeder, dosyayı geri açar. Sonunda yapay zekâ tarafına giden her yanıtta gerçek değer aranır; bulunursa test başarısız olur.

## 6. Bilerek yapılmayanlar
- **Yapay zekâya doğrudan gönderme:** Araç kendi başına bir yapay zekâya bağlansaydı “verin bu sayfadan çıkmaz” sözü bozulurdu. Kopyalamayı ya da göndermeyi kullanıcı yapar.
- **Sunucu (VPS):** Gerekmiyor. Her şey yerelde çalışıyor; bu, aracın güvenilirliğinin temeli.
- **Gerçekçi sahte değer (ör. `Selin Aksoy` yerine `Ayla Kurt`):** Yapay zekâ sahte değeri gerçek sanıp yanıtta geri açılması zor hale getirebilir. Köşeli parantezli etiket her zaman geri bulunur.
- **Formül aktarmak:** Formül, gizli bir hücreye başvurarak değeri sızdırabilir. Yalnızca değerler aktarılır.
- **Maskeli PDF:** PDF'te metin, konumu ve yazı tipiyle çizilir. Değiştirmek için sayfayı yeniden kurmak gerekir; metin çıkarmak yeterince işe yarıyor.
- **Görsellerin içindeki yazı:** Metin tanıma (OCR) gerekirdi. Excel'de görseller silinir; Word ve PowerPoint'te bırakılır. Belge açılınca gönderim özeti görsellerin yerini listeler (`ofis.js › imagesIn`, `app.js › renderDocImages`).

## 7. Sorulabilecek sorular
- **“Word'de bir kelime yarısı kalın yazılmışsa ne olur?”** Paragrafın parçaları birleştirilip maskelenir, etiket ilk parçaya yazılır, diğer parçalardaki harfler silinir. Biçim kalır, değer bölünmüş haliyle de sızmaz.
- **“Excel'de biçimi koruyunca formüller ne oluyor?”** Değere çevriliyor. Bir formül, gizlenen bir hücreye başvurarak ya da içindeki sabit metinle değeri ele verebilir.
- **“Eklenti verimi Microsoft'a gönderiyor mu?”** Hayır. Bölme yalnızca kendi adresinden dosya yükler. Maskeleme bölmenin içinde, yani bilgisayarda yapılır; yeni kitabı Excel'in kendisi açar.
- **“Bu anonimleştirme mi?”** Hayır, takma adlandırma (pseudonymisation). Anahtar var oldukça geri çevrilebilir. Anonim olsaydı yanıtı geri açamazdık.
- **“Yapay zekâ etiketleri bozarsa ne olur?”** Geri açma `\[OPERASYON\_1\]`, köşeli parantezsiz `OPERASYON_1` ve küçük harf yazımları da tanır. Anahtarda olmayan etiketleri ayrıca listeler.
- **“Aynı kişi iki mesajda farklı etiket alırsa?”** Almaz. Etiketin kimliği değerin küçük harfli, boşlukları düzeltilmiş halidir (`V|proje atlas`). Anahtar dosyasıyla günler arasında da aynı kalır.
- **“Ölçekleme neden güvenli değil?”** Oranlar korunuyor. Gerçek bir değeri bilen biri `maskeli / gerçek` işlemiyle katsayıyı bulur. Bu yüzden hassas rakam için aralık ya da sütunu çıkarma önerilir.
- **“Neden tarih tam hafta kayıyor?”** Haftanın günü analiz için önemli. Rastgele gün sayısı pazartesiyi perşembeye çevirirdi.
- **“Büyük dosyada sayfa neden donmuyor?”** Hesap Web Worker'da, yani ayrı bir iş parçacığında çalışıyor. Ekrana yalnızca ilk 200 satır geliyor.
- **“Anahtar dosyası çalınırsa?”** Parola olmadan açılmaz: PBKDF2 ile 250.000 tur, ardından AES-GCM. Yine de dosya ile parolayı ayrı yerlerde tut.
- **“MCP sürümünde yapay zekâ gerçek değeri görebilir mi?”** Sırdaş'ın araçları görmesine izin vermez; testi tam olarak bunu denetliyor. Ancak yapay zekânın başka bir dosya okuma aracı varsa geri açılmış dosyayı okuyabilir. Bu yüzden belgede çıktıyı izinli klasörün dışına yazdırma önerisi var.
- **“KVKK açısından yeterli mi?”** Tek başına değil. Maskeleme riski azaltır, ama şirket politikası, aktarım kuralları ve veri sorumlusunun kararları geçerliliğini korur.


## Örnekle ilk deneme ve gönderim özeti (Kasım 2026)
- `renderGuide()` (src/app.js): örnek yüklüyken (`state.sample`) sayfanın başında üç adımlı kutu. "Karşılaştır" ilk 4 kaydı önce/sonra gösterir; hücre sınıfı `chg` (değişti), `same` (aynı kaldı), `chk` (serbest metin, ayrıca kontrol). "Kapat" tercihi `localStorage['sirdas_rehber']` içinde.
- `sendGroups()` / `renderSendSum()`: 2. adımdaki üç grup. Serbest metin sütunu `isFree()`: seçilmemiş, sayı/tarih değil, ortalama uzunluğu 18 karakter ve üstü. Bu bir sezgidir; amacı kullanıcının gözünü o sütuna çevirmek.
- Yeni metinler `src/i18n.js` içinde iki dilde (`guide*`, `cmp*`, `sum*`). Sonra `node tools/build.mjs`.


## Dosya sınırları ve görsel listesi (Kasım 2026, 1.2.0)
- **Neden:** Dosya seçme ve sürükle-bırak aynı `readFile`'a gidiyordu; Excel/Office dosyası tümüyle belleğe alınıyor, PDF'te bütün sayfalar dolaşılıyordu. Büyük ya da "zip bombası" gibi şişen bir dosya, özellikle telefonda sekmeyi kilitleyip o anki çalışmayı kaybettirebilirdi.
- **Sınırlar** (`core.js › LIMITS`): dosya boyutu türe göre (`fileLimit`: tablo 30 MB, Word/PowerPoint 40 MB, PDF 60 MB, metin 20 MB) dosya okunmadan önce; Office/Excel'de açılmış toplam içerik 250 MB ve 10.000 parça, zip'in merkezi dizininden hiçbir parça açılmadan (`zipInflated`, `checkZip`); PDF'te 500 sayfa, sayfalar dolaşılmadan (`pdfText(bytes, { maxPages })`). Hatalar kodludur (`too_big_inflated`, `too_many_pages`); `app.js › limitText` Türkçe/İngilizce açıklamaya çevirir. Sınır aşılırsa ekrandaki tablo veya metin değişmez. MCP (`mcp/islemler.mjs › oku, zipOk`) aynı sınırları uygular.
- **Görsel listesi** (`ofis.js › imagesIn`): `docInfo` ve böylece belge açılışı, görsellerin yerini döndürür: PowerPoint'te slayt numarası, Word'de paragraf sırası ve hemen önceki metin, üst/alt bilgi, slayt şablonu. Grafik (`c:chart`) resim sayılmaz. Arayüz bunu gönderim özetinde "Bakılacak yerler" olarak gösterir, indirmeden önce.
- **Testler** (`mcp/ofis.test.mjs`): 300 MB'lık sıkışmış bir zip bombası açılmadan reddedilir; PDF sayfa sınırı; görsel yerleri (slayt, paragraf ve yanındaki metin, üst bilgi, şablon) ve maskelemeden sonra görselin değişmeden durduğu.
- **Gerçek açılma sınırı (dış inceleme, 1.2.2):** Zip dizinindeki açılmış boyut dosyanın kendi beyanıdır; yanlış beyanlı bir dosya ön denetimi geçebilirdi. Artık `ofis.js › checkInflate` her parçayı JSZip'in akışıyla (`internalStream`) açar, gelen baytları toplar ve 250 MB aşılınca akışı durdurup `too_big_inflated` (`measured: true`) hatası verir. Word/PowerPoint/Excel yükleme, geri açma ve MCP (`zipOk`) bu kapıdan geçer. Bedeli: dosya bir kez fazladan açılır (normal dosyada birkaç yüz ms). Test: dizini 1000 bayt diyen 300 MB'lık zip, `ofis.test.mjs`.

## 1.2.3 · 23 Kasım 2026 (uçtan uca test bulguları)

- **Kod gibi görünen değerler ölçeklenmiyor.** JSON/XML'de ve Excel'de metin olarak yazılmış, yalnız rakamdan oluşan, başı 0 olan ya da 7+ haneli değerler (VKN, T.C. kimlik, müşteri/sipariş no) artık sayı sayılmıyor. Varsayılan işlemleri etiketleme (`isCodeLike`, `structFields`, `colProfile`). Önceden bunlar katsayıyla ölçekleniyordu: tek bir gerçek değeri bilen, katsayıyı ve diğer kodları bulabiliyordu. Gerçek sayılar (JSON sayısı, Excel sayı hücresi) etkilenmez.
- **Kontrol listesi daha somut.** Seçilmemiş serbest metin sütununda e-posta, telefon gibi kişisel veri varsa ve otomatik bulma kapalıysa, uyarı türünü ve sayısını söylüyor (ör. "Not: … (E-posta 1)"). Ayrı, geçici bir anahtarla taranır; asıl anahtar değişmez.
- **"Bütün sütunlar değişti" yanlışı.** Seçilmemiş serbest metin sütunu varken bu cümle yazılmıyor; o sütunların kontrol listesinde olduğu söyleniyor.


## 1.2.4 · 23 Kasım 2026 (denetim D06, D14)

- **CSV yazımı (MCP, `maskele_dosya`):** Önceden TSV'deki sekmeler `;` ile değiştiriliyordu; içinde `;` olan "Raf A; Raf B" iki hücreye bölünüyor, sonraki değerler bir sütun kayıyordu. Artık `S.toCSV()` ayırıcı, tırnak ya da satır sonu içeren değeri tırnağa alır (`""` kaçışıyla). Ayırıcı kaynak dosyanınkidir. Geri açmadaki CSV yazımı satır sonlarını da tırnaklar.
- **CSV okuma:** `parseTable` satırları tırnak dışındaki satır sonlarından böler; tırnak içinde satır sonu olan hücre tek hücre kalır.
- **Excel tarihleri ve saat dilimi:** Tabloyu SheetJS okur (tarih = bu bilgisayarın yerel saatiyle gece yarısı), biçimi koruyan çıktıyı ExcelJS yazar (tarihi UTC sayar). Arada çeviri olmadığı için İstanbul'da 2 Mart 1 Mart'a dönüyor, New York'ta hücreye saat kesri ekleniyordu. `src/ofis.js` içindeki `toExcelDate` / `fromExcelDate` yerel duvar saatini UTC duvar saatine (ve tersine) aktarır.
- **Test:** `mcp/sunucu.test.mjs` hem görünen günü hem Excel'in sakladığı seri sayıyı karşılaştırır; CI aynı testi İstanbul, New York ve Tokyo saat dilimlerinde de çalıştırır.
- **Sorulursa:** "Neden tarih yerine metin yazmıyorsun?" — Excel'de tarih sütunu tarih olarak kalmalı; sıralama, filtre ve formül ona bağlı. Sorun tarihin kendisinde değil, iki kitaplığın saat dilimi varsayımının farklı olmasındaydı.

## 1.3.6 · 22 Aralık 2026 (gerçek dosyalarla sınama)

İnternetten indirilen 600'ü aşkın gerçek Excel dosyasının bütün sütunları maskelendi, maskeli dosyanın içindeki bütün metin tarandı, sonra dosya geri açılıp kaynakla hücre hücre karşılaştırıldı. Testler yeşilken şu hatalar çıktı:

- **Sızıntı: tarih biçimli hücredeki yazı.** Bir sütun tarih biçimindeyken içine firma adı yazılmışsa SheetJS bu hücreyi "geçersiz tarih" olarak veriyor. Kod onu sayı sandı, önizlemede etiketi gösterdi ama dosyada gerçek yazıyı bıraktı; sızıntı denetimi de "temiz" dedi. Artık okuma sırasında yazıya çevriliyor ve hücre yalnız gerçekten sayıysa atlanıyor.
- **Çok küçük sayılar 0 oluyordu.** `1.16e-9` gibi bilimsel yazımda ondalık sayısı 0 bulunuyordu; ölçeklenen değer 0'a yuvarlanıyor ve geri açınca kayboluyordu.
- **Aynı görünen iki sayı karışıyordu.** 117,367 ve 117,443 ekranda "117" göründüğü için aynı etiketi alıyor, geri açınca ikisi de birincisine dönüyordu. Artık ham değer farklıysa etiket de farklı.
- **Satır girintisi kayboluyordu.** Raporlarda "   Tarım" gibi baştaki boşluk alt kalemi anlatır; etiketle birlikte korunuyor.
- **Dosya sessizce maskeli kalıyordu.** İlk satırı birleşik bir rapor başlığı olan dosyalarda (kurum raporlarının çoğu böyledir) başlıksız sütunlar sıra numarasıyla tanınır. A sütunu boşsa numaralar bir kayıyor, birleşik başlığın öteki hücreleri de dolu görünüyordu; bütün sayılar ölçekli kalıyordu. İlk başlığın yeri artık anahtara yazılıyor (`#ilk`).
- **"4SRB", "2a", "0700" ölçekleniyordu** ama geri açarken sayı olarak tanınmıyordu. Geri tanınmayacak yazı artık etiketleniyor.
- **Süreler bir gün kayıyordu** (1900 artık yıl farkı: SheetJS ile ExcelJS 1 Mart 1900 öncesini ayrı sayar) ve açık gönderilmiş başlıktaki tarih, gövdedeki kaydırılmış bir tarihle çakışınca değişiyordu.

**Bilerek kalan:** Aynı adın büyük/küçük harf farkı ("soil wet" / "Soil wet") tek etiket alır ve ilk yazılışa döner; ayrı etiket vermek yapay zekânın aynı müşteriyi iki ayrı müşteri sanmasına yol açardı. "Toplam" satırları etiketlenmez.

**Ders:** Önizleme ile dosya iki ayrı yoldan üretiliyorsa sızıntı denetimi önizlemeye değil dosyanın kendisine bakmalı. **Mülakat sorusu:** "Aracının sızdırmadığını nasıl bilirsin?" Çıktı dosyasını açıp içindeki bütün metni kaynak değerlerle ararım; bunu kendi örneğimle değil, benim üretmediğim dosyalarla yaparım.

## Yayın bağlantısı (23 Kasım 2026)

Cloudflare Workers Builds'in GitHub uygulaması `sirdas` deposuna erişimini kaybetmişti; site 1.1.0'da kalmıştı. Belirti: Cloudflare ayarlarında "This project is disconnected from your Git account" uyarısı. Çözüm: GitHub → Settings → Applications → Cloudflare Workers and Pages → Configure → Repository access'e `sirdas`'ı eklemek. Komutlar: derleme `npm run build`, yayın `npx wrangler deploy`, dal `main`.

## 1.3.7 · 23 Aralık 2026 (eklenti gerçek Excel'de)

Eklenti ilk kez gerçek Excel'de (Office LTSC, 22.479 satırlık İzmir askıda fatura verisi) denendi. Maskeli kopya doğru açıldı ama **yanıt kitabı geri açılamıyordu**: Excel her çalışma kitabına ayrı bir bölme açar, anahtar yalnız maskeleyen bölmenin belleğindeydi. Test iki kitabı aynı bölmede açtığı için bunu göstermiyordu.

- **Düzeltme:** Açık bölmeler anahtarı `BroadcastChannel` ile aralarında paylaşır. Anahtar diske yazılmaz, bilgisayardan çıkmaz. Başka oturumun anahtarı var olanın üstüne yazılmaz; "Yeni oturum"dan sonra eski anahtar kendiliğinden gelmez. Bölmede anahtar yoksa ne yapılacağı yazılır.
- **Test:** `test/eklenti/iki_bolme_test.py` (iki ayrı bölme, her PR'da).

## 1.3.8 · 23 Aralık 2026 (yarı gizli sütun)

Aynı askıda fatura verisinde yalnız Mahalle gizlendi; adı mahalle olarak da geçen ilçeler `İlçe` sütununda `[MAHALLE_219]` oldu, BUCA ve KONAK açık kaldı. Değer yayma doğru çalışıyordu ama sonuç hiçbir yerde söylenmiyordu: açık ilçeler gizlileri elemeyle ele verir, yapay zekâ ilçeyi mahalle sanır.

- **Düzeltme:** Seçilmemiş sütunda hem bütünüyle etiketlenen hem açık kalan hücre varsa `near.half` listesine girer; yeşil yazı çıkmaz, eklenti kopyadan önce durur. İki seçenek: sütunun tamamını gizle ya da açık bırak (`sheets[].open`; o sütunda yayma yapılmaz, sızıntı sayılmaz).
- **Değişmeyen:** Aynı değer her yerde tek etiket alır. Etiketi sütuna göre ayırmak, aynı değerin iki ayrı değer sanılmasına yol açardı. İki sütun da gizlenirse ortak ad, soldaki sütunun etiketini taşır.
- **Test:** `test/yari-gizli.test.js`, `test/eklenti/iki_bolme_test.py`, `test/tarayici/duman_test.py`.

## 1.3.9 · 23 Aralık 2026 (büyük tabloda sapma)

Kullanıcı "küçük veriyle, tek sütunla deniyorsun" dedi. 84.711 satırlık gerçek satış verisinde dokuz sütunun hepsi maskelenip geri açıldı, maskeli dosyadan özet tablolar yapılıp bağımsız hesapla karşılaştırıldı. 22.479 satırlık dosyada görünmeyen altı sapma çıktı:

| Belirti | Neden | Düzeltme |
|---|---|---|
| Toplam kayıyor (miktar 642.281 → 642.298,6) | Her ölçeklenen sayı iki hane fazlasına yuvarlanıyordu, fark toplamda birikiyordu | Gerçek sayı yuvarlanmadan çarpılır (`scaleNumber`, katsayı 4 haneli) |
| Eklenti metin kodu sayıya çeviriyor (`573744`, `0012`) | Excel'e yazılan metin elle girilmiş sayılır | `yaz()`: metnin başına görünmeyen kesme. Taklit Excel de artık böyle çevirir |
| Saat bir dakika geri (09:14 → 09:13:59,999) | SheetJS'in kesirli gün yuvarlaması (günün 1.440 dakikasının 256'sı) | `tamSaniye` |
| Müşteri no metne dönüyor; `85049g` `85049G` oluyor; sondaki boşluk siliniyor | Aynı etiket farklı yazılışların yerine geçiyor | `rec.at` (hücrenin yeri) ve `rec.heads` (başlığa göre en sık hali) |
| Eklenen "Kayıt" sütunundaki 1148, 540 oluyor | Sayı rastlantıyla maskeli bir sayıya eşit | Çoğu eşleşmeyen tam sayı sütununa dokunulmaz, listelenir |
| "Yarı gizli" uyarısı 84.522 hücrede 4 rastlantı için çıkıyor | Eşik yoktu | En az %1 ve sütunun çoğu yazı olmalı |

- **Kapasite:** 2,3 milyon hücre tarayıcının 4 GB sınırına dayanıyor, 4,5 milyonda bellek yetmiyor. Sınır 2 milyon dolu hücre (`LIMITS.cells`), aşınca sayısıyla söylenir.
- **Eklenti:** Açık bırakılan sütun bölmede yazar ve "Geri al" ile geri alınır. Geri açma 40.000 hücrelik parçalarla yazılır.
- **Bilinen sınır:** Yanıtta satırlar sıralanmışsa, yalnız harf büyüklüğüyle ayrılan kodlarda o başlıkta en sık görülen yazılış kullanılır (84.711 satırda yaklaşık 200 hücre).
- **Test:** `mcp/buyuk-veri.test.mjs` (12.000 satır, her PR'da; altısı da 1.3.8'de kırmızı), `test/eklenti/iki_bolme_test.py`.

## 1.4.0 · 28 Aralık 2026 (açıkta kalan ad)

Kullanıcıya yazılan not `RELEASE_NOTES.md`'de. Kurallar ve testleri:

- Vardiya, yıl, ay, hafta, gün, saat, sıra, kat, hat gibi sınıf ve takvim sütunu seçilince ölçekleme önerilmez, etiketlenir (vardiya 2 → 1,62 anlamsızdı). Karar başlığın son sözcüğüne ve değere birlikte bakar (`classColumn`): `Vardiya Süresi`, `İzin Günü`, `Vardiya` altında 412 ölçüdür, ölçeklenir (`test/sinif-sutunu.test.js`).
- Sızıntı düzeltmesi (sirdas-tesvik-01): `Demir, Ayşe Demir` artık `Demir, [AD_1]` çıkar (eskiden `[AD_1] Demir`: gizli kişinin soyadı açıkta kalıyordu). Son güvence: gizlenen adın tek başına açıkta kalan her sözcüğü "adın bir parçası" diye sayısıyla ve yeriyle bildirilir, kendiliğinden gizlenmez (`test/acikta-parca.test.js`, tohumlu rastgele test). Alt alta "Soyad, Ad" listesinde satır sonunu aşan eşleşme gizli adı açıkta bırakmaz; açık parça varken yeşil yazı çıkmaz, metin ekranında ve MCP'de de tek satırla söylenir; Word kontrol paneli çizilemezse kopyalama ve indirme kapanır (`test/ucuncu-tur.test.js`).
- Tam ters yazılmış ad (`Koç, Elif Su`, `Kaya Demir, Ayşe Nur`, `O'Brien, Sean`) bütünüyle gizlenir; komşu sözcük başka birinin adı olabiliyorsa gizlenmez, açıkta kalan parçası bildirilir (`test/ters-ad.test.js`).
- Ters yazılmış adda virgül yerinde kalır (`Koç,Elif Su,Depo` → `[AD_1_SON],[AD_1_ILK],Depo`): yapıştırılmış tabloda sütun kaymaz, geri açılan metin girdinin yazılışına döner. Aynı kişinin bütün yazılışları aynı numarayı taşır; büyük harfli ya da başka yazılış sona ek alır (`DEMİR` → `[AD_1_SON_2]`), ek kısaltılırsa asıl yazılış açılır. Yalnız ı/i farkı olan iki kişi ayrı numara alır; yanıtta açılamayan etiket bildirilir (`test/virgullu-tablo.test.js`).
- Kesmeli soyadı önde yazılınca (`onayladı, D’Arcy, Emily`, `O'Brien,Rachel,Depo`) gizlenir; önünde büyük harfli iş sözü olsa da (`Onayladı, O'Brien, Emily`, `Kontrol Eden, Öz-Kaya, Elif Su`; `test/is-sozu-ters-ad.test.js`). Gizlenen kişi için önündeki sözün ne olduğuna bakılmaz (`Reddetti`, `Paraf`, `Depo`): kesmeli ya da tireli soyadı + virgül + o kişinin ilk adı tek başına güçlü işarettir. Yalnız önündeki söz bilinen bir ad taşıyorsa (`Ali Demir, O'Brien, Emily`; `otherName`) gizlenmez, soyadı bütün olarak bildirilir. Ad verilmemişse iş sözü çekiminden tanınır (`isSozcugu`): `Kartı: O'Neill, Elif` gibi eşya sözünden sonra gizlenmez.
- CSV ayracı ve ayrıştırması ortak paketin 2.4.0 kopyasındandır. `parseTable` satır atlamaz; alan sayısı başlıkla tutmayan ya da hücresi kaymış satırı `tutmayanSatir` sayar, kontrol panelinde (`ck_kayik`) ve MCP'nin `uyari` alanında söylenir. Başlığı sekmeli yapıştırma hücresinde virgül olsa da sekmelidir (`tabloAyraci`).
- Sütun başlığı ve unvan (`Fazla Mesai`, `Depo Operasyon Uzmanı`) artık "bu ad olabilir" diye sorulmaz; aynı açık parça bir kez sayılır. 30.000 satırlık tabloda süre 1.3.11'in düzeyine indi (`test/guclendirme.test.js`).
- Gizlenen aralık yapıdan güvencelidir: 1.3.11'in ad bulma kuralı `tabanAdlari` adıyla dondurulmuş durur, gizlenen = yeni kural ∪ taban; taban yalnız aralık verir, numarayı yeni kural verir (`test/taban.test.js` kuralın değişmediğini ve rastgele girdide açık harf kalmadığını denetler). Tek istisna, kullanıcının onayladığı 13 iş sözcüğüdür (`ACIK_SOZ`, kapalı liste): `Nakliye`, `Ofis`, `Depo`, `AŞ`, `Raf`, `Sevkiyat`, `Kat`, `Kalite`, `Rampa`, `Paket`, `Öğle`, `Belediye`, `Hasarlı`. Yalnız tek başına kişi sanıldığında (`Sorumlu: Depo`, `DEPO`) açılır. Arada noktalama olmadan bir adın hemen ardındaysa (`Ayşe Nur Depo`, `Ali Yılmaz Depo'da`; tanınmayan büyük harfli sözcük de ad sayılır), ardında yalnız ad varsa (`Kat Demir`, `Paket, Ali`), kullanıcı ad olarak verdiyse, unvanı varsa ya da ad sütunundaysa gizli kalır; bunlardan biri belgede bir kez görülürse sözcüğün öteki geçişleri de açılmaz (`adOlanSozler`). Bedeli: soyadı bu sözcüklerden biri olan ve belgede adıyla yan yana hiç yazılmamış kişi (`Müşteri: Rampa`) açık kalır. Öteki fazladan gizlenen sözcükler (`York`, `Usta`, `Sabah`) gizli kalır; `Nakliye AŞ` bütün olarak şirket adı sayılıp gizlenir. İlk adları ya da soyadı unvan veya hitapla geçerse (`Bahar Nur Bey`, `Sezgin Bey`, `Arslan Bey`) ve bu adı taşıyan tek gizli kişi varsa onun numarasını alır. Birden çok kişi varsa, başka biri olduğu metinden anlaşılıyorsa (başka soyadı, `diğer`) ya da iki ilk adın yalnız biri geçiyorsa ayrı numara verilir ve ekranda tek satırla söylenir. Verilen adın önündeki sıradan sözcük (`Anahtar Oya Bozkurt`) ada katılmaz. İlke (`tekilAdlar`): ad soyad belgenin herhangi bir yerinde kendi başına geçiyorsa ya da kullanıcı verdiyse, onunla biten uzun yazılış (`Kasap Ayşe Kaya`) söz ve konum ne olursa olsun aynı numarayı alır; söz tanınmıyorsa bildirilir. Öndeki söz de ad ya da soyadıysa (`Fatma Ayşe Kaya`, `Boysan Murat Berkmen`) bütünü gizlenir, ayrı numara verilir ve bildirilir. `Yeni başlayan Sezgin Bey`, `Müşteri: Sezgin Bey` listedeki kişiye bağlanır ama aynı satırda toplanan bir notla söylenir (`test/kapanis-dort.test.js`).
- Kullanıcı ad vermeden de iş belgelerindeki adlar bulunur: `Teslim alan:`, `Kazazede:`, `İmza:` gibi etiketler, sohbet dökümü, yoklama ve puantaj; kullanıcı hiç ad vermediyse ekran yeşil yazmaz, kişi adlarını kontrol etmesini söyler (`test/duzen-adlari.test.js`).

## 1.3.11 · 24 Aralık 2026 (MCP dili, dürüst ölçüm)

- **MCP iletileri iki dilde (SIR-04).** `SIRDAS_DIL=en` iken yalnız etiketler İngilizceye dönüyordu; talimat, hata ve uyarılar Türkçe kalıyordu. Metinler `mcp/metin.mjs` sözlüğünde. Yeni ileti `islemler.mjs`'e düz yazılırsa `mcp/dil.test.mjs` kırmızı olur.
- **Yanlış ya da kısa parola** ham "OperationError" / "short_password" yerine ne yapılacağını söylüyor.
- **Ölçüm üç grup (SIR-03).** "Saha" ayrı ölçülür: %86. README bu sayıyı yazar; `test/pii-olcum.test.js` README'deki üç oranı ölçümle karşılaştırır.

## 1.3.10 · 23 Aralık 2026 (açık kalan kişisel veri)

Portföy denetimi iki sızıntı buldu; ikisi daha düzeltirken çıktı.

| Belirti | Neden | Düzeltme |
|---|---|---|
| "482 739 165 50", "tr33 0006…", "ATATÜRK CAD. NO:5" açık kalıyor | Kalıplar tek bir düzgün yazımı arıyordu; ölçüm seti de aynı yazımdan üretilmişti | `findCandidates` kalıpları, `ibanText`, `smallPlates`, Türkçe harfsiz ad (`NAMES_F`); sete saha satırları |
| Hiç seçilmeyen "Telefon" sütunu yeşil yazıyla gidiyor, MCP önizlemesiyle yapay zekâya ulaşıyor | Denetim yalnız *gizlenen* değerin başka yerde kalıp kalmadığına bakıyordu | `openPersonal` / `openPersonalFields`: web ve eklenti sorar, MCP `acik_birak` olmadan dosya yazmaz |
| Otomatik tespit açıkken yalnız "0532 111 22 33" yazan hücre açık | Ön eleme bitişik 7 hane arıyordu | `AUTO_WORTH` |
| Gizlenen "Adet 1005", IBAN'ın içindeki dört haneyi etiketleyip IBAN'ın kalanını açık bırakıyor | Bilinen değer, kalıptan önce geliyordu | `insideId`: sayı bir numaranın içindeyse numara bütün gizlenir |

- **Neden MCP durur, web yalnız sorar?** Web'de çıktıyı insan görüp kopyalar. MCP'de önizleme doğrudan yapay zekâya gider, geri alınamaz.
- **Hız:** Adres kalıpları bir kez derlenir, sayı taşımayan hücrede numara kalıpları aranmaz. 20 bin satırda 6,4 sn yerine 4,8 sn.
- **Sınır:** Aynı numaranın iki ayrı yazılışı tek etikettir; düz metinde geri açınca ilk yazılış gelir (dosyada hücrenin kendi yazılışı).
- **Test:** `test/acik-kisisel.test.js`, `mcp/sizinti.test.mjs`, `test/tarayici/duman_test.py`, `test/eklenti/iki_bolme_test.py`.
