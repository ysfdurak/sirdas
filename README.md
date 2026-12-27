# Sırdaş · Data Masking

**Hide the values you choose before an AI sees them, then put the real values back into the answer.** Excel, Word, PowerPoint, JSON, XML, PDF or plain text. Numbers can be scaled by a hidden factor so totals and ratios stay right, dates shifted by whole weeks, columns removed. Runs in your browser; nothing is uploaded.

[![Live demo](https://img.shields.io/badge/live%20demo-try%20it-0f766e)](https://sirdas.ysfdurak.com/en/)
[![MCP server](https://img.shields.io/badge/MCP-server-6b46c1)](docs/MCP.md)
[![Excel add-in](https://img.shields.io/badge/Excel-add--in-217346)](docs/EKLENTI.md)
[![Tests](https://github.com/ysfdurak/sirdas/actions/workflows/test.yml/badge.svg)](https://github.com/ysfdurak/sirdas/actions/workflows/test.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

[![Sırdaş MCP server – quality and maintenance score on Glama](https://glama.ai/mcp/servers/ysfdurak/sirdas/badges/card.svg)](https://glama.ai/mcp/servers/ysfdurak/sirdas)

![Sırdaş: a table masked column by column, checked, then the AI answer restored](docs/media/demo.webp)

| Choose what to hide, column by column | Check before you send |
|---|---|
| ![Masking a table](docs/media/table.webp) | ![Check before sending](docs/media/check.webp) |

Tags that stay the same across files and messages · scaling and date shift that reverse in the answer · templates by header name · encrypted key file · Excel add-in · local MCP server · works offline

**→ [English summary](#english)** · Türkçe açıklama aşağıda.

---


**Yapay zekâya göndermeden önce Excel, Word, PowerPoint, JSON, XML, PDF ya da metinde seçtiğin değerleri maskeleyen, yanıtı geri açan araç. Operasyon adı, müşteri kodu, maliyet: verinin kişisel olması gerekmez. Tarayıcıda çalışır, veri hiçbir sunucuya gitmez. Türkçe ve İngilizce; ayrıca Excel eklentisi ve yerel MCP sunucusu.**

- **Web (Türkçe):** https://sirdas.ysfdurak.com/
- **Web (English):** https://sirdas.ysfdurak.com/en/
- **Excel eklentisi:** [docs/EKLENTI.md](docs/EKLENTI.md)
- **MCP (Claude Desktop vb.):** [docs/MCP.md](docs/MCP.md)

<a id="english"></a>

> **English:** Sırdaş masks the columns, rows and cells you choose in an Excel table or text before you send it to an AI, and puts the real values back into the answer. Numbers can be scaled by a hidden factor (totals and ratios stay right), dates shifted by whole weeks, columns removed or grouped. Templates remember your choices by header name; an encrypted key file keeps labels consistent across sessions. Excel keeps its formatting; Word and PowerPoint are masked in place with their layout; JSON and XML are masked by field path; PDF text can be extracted and masked. Runs in the browser; nothing is uploaded. An Excel add-in and a local MCP server use the same core; AI assistants only ever see the masked data.
>
> **Workplace reviews (Türkiye):** The KVKK Board's principle decision 2026/2035 of 16 September 2026 ([Official Gazette, 8 October 2026, no. 33394](https://www.resmigazete.gov.tr/eskiler/2026/10/20261008-6.pdf), in Turkish) makes monitoring of employees' work communication channels step by step: a more intrusive method may not be used where a less intrusive one reaches the aim, and content comes last (items 10–11). Reviewing content masked with Sırdaş fits that "less intrusive means" step of proportionality, but the result is pseudonymised, not anonymous, and it does not replace the decision's other requirements. Not legal advice.

![Sırdaş: örnek tabloda Operasyon ve Sorumlu sütunları etiketlenmiş, maliyet ölçeklenmiş, tarihler kaydırılmış](docs/ekran/sirdas.png)


**Projeyi anlatırken:** Mülakatta sorulabilecek 10 soru, kısa cevaplar ve verilen kararlar (sorun → karar → bedel): [docs/MULAKAT.md](docs/MULAKAT.md).

## Hangi biçimler?
| Biçim | Nasıl seçilir | Çıktı |
|---|---|---|
| Excel (.xlsx, .xlsm) | Sütun, satır, hücre; birden çok sayfa | Biçimi korunmuş maskeli .xlsx |
| Excel (.xls, .ods), CSV | Aynı | Değerlerle yeni .xlsx ya da kopyalanan tablo |
| Word (.docx), PowerPoint (.pptx) | Seçtiğin ifadeler, daha önce gizlenen değerler, istersen kişisel veriler | Biçimi korunmuş maskeli belge |
| JSON, XML | Alan yolu (`kayitlar[].musteri.ad`, `Liste/Musteri/@vkn`) | Yapısı aynen kalan maskeli dosya |
| PDF | Metin olarak, Word gibi | Maskeli metin (PDF görünümü korunmaz) |
| Düz metin | Seçtiğin ifadeler ve kişisel veriler | Maskeli metin |

Aynı anahtar bütün biçimlerde geçerlidir: Excel'de `[OPERASYON_1]` olan değer Word'de, JSON'da ve PDF'te de `[OPERASYON_1]` olur.

## Neler var?
- **Sen seçersin:** Sütun harfine, satır numarasına ya da hücreye tıkla, sürükleyerek alan seç. Başlık hücresi de gizlenebilir. Metin görünümünde seçtiğin parçaya kendi etiketini verirsin (`[PLAN_1]`).
- **Sütun başına işlem:**
  - **Etiketle:** `Proje Atlas` → `[OPERASYON_1]`. Aynı değer her yerde ve her mesajda aynı etiketi alır.
  - **Çıkar:** Sütun hiç gönderilmez; değerleri başka hücrelerde geçerse orada etiketlenir.
  - **Katsayıyla ölçekle:** Tüm sayılar aynı gizli katsayıyla çarpılır. Toplam, ortalama ve oranlar doğru kalır; yanıttaki sonuçlar geri çevrilir. Katsayı her oturumda rastgele seçilir; anahtar defterinde elle verilebilir ya da yenisi üretilebilir (yuvarlak katsayı uyarılır, 0,9–1,1 arası kabul edilmez). Bir dosya maskelendikten sonra katsayı değişmez; eski dosyalar ancak o katsayıyla geri açılır.
  - **Aralığa çevir:** `412.000` → `400 bin–500 bin`. Geri çevrilmez.
  - **Tarihi kaydır:** Tüm tarihler aynı gizli sayıda tam hafta kayar. Süreler ve haftanın günü korunur; yanıtta geri kaydırılır.
  - **Grupla:** `Kadıköy` → `İstanbul` gibi kendi eşlemen. Geri çevrilmez.
- **Başka hücrelerde de gizler:** Gizlediğin `Proje Atlas` bir not hücresinde geçiyorsa orada da etiketlenir. Seçmediğin bir sütun bu yüzden yarı gizli kalırsa (ilçe adı mahalle olarak da geçiyorsa) uyarır: tamamını gizle ya da tamamını açık bırak.
- **Şablonlar:** Seçimini başlık adlarıyla kaydet; aynı başlıklı her yeni dosyada tek tıkla uygula. Sütunun yeri değişse de çalışır. Şablon `.json` dosyası olarak alınıp verilebilir ve MCP sunucusu da aynı dosyayı kullanır.
- **Anahtar dosyası:** Etiketler, sayı katsayısı ve tarih kaydırması parolayla şifrelenip (PBKDF2-SHA256 250.000 tur + AES-GCM 256) dosyaya alınır. Ertesi gün yükleyince aynı değerler aynı etiketleri alır.
- **Çok sayfalı Excel:** Her sayfa ayrı seçilir, hepsi tek dosyada maskelenir. Sayfa adları `Sayfa 1, 2…` olarak gizlenir ve geri açarken eski adlarına döner.
- **Örnekle ilk deneme:** İlk açılışta örnek dosya üzerinde üç adım: maskele → önce/sonra karşılaştır (değişen, aynı kalan ve ayrıca kontrol edilmesi gereken hücreler renkle ayrılır) → örnek yanıtı geri aç. Dışarı dosya göndermeden karşı tarafın ne göreceğini gösterir.
- **Göndermeden kontrol:** İndirmeden önce özet üç gruba ayrılır: değiştirilenler, aynı bırakılanlar ve senin doğrulaman gerekenler (serbest metin sütunları, açık giden başlıklar, açık kalan gizli değerler). Kaç değerin gizlendiğini ve hangi sütunların çıkarıldığını gösterir. Aynı değerin başka yazılışlarını (büyük harf, ek almış hali, `45.250 TL`, `2 Mart 2026`) arar; emin olamadıklarını (iki harfli ad, küçük sayı, gizli sütundan hesaplanan formül sonucu) yeriyle listeler ve bunlar dururken "açık değer yok" demez. Açık kalan gizli değerleri, etiket adından sızan değerleri, seçim yapılmamış sayfaları ve açık giden başlıkları da listeler.
- **Biçimi koruyan Excel çıktısı:** Renk, yazı tipi, sayı biçimi ve sütun genişliği kalır; değeri sızdırabilecek her şey temizlenir:
  - formüller değere çevrilir;
  - notlar, açılır listeler, koşullu biçim kuralları, tablo tanımları, grafikler, metin kutuları, görseller ve tanımlı adlar silinir; kaç tane olduğu indirmeden önce yazılır;
  - yazar ve şirket bilgisi silinir;
  - Excel'de gizli olan sayfalar varsayılan olarak alınmaz.

  Dosya adı sabittir (`sirdas-maskeli.xlsx`). İstenirse biçimsiz, yalnızca değerli çıktı da alınır.
- **Word ve PowerPoint, biçimiyle:** Değerler gövdede, tablolarda, üst ve alt bilgide, dipnotlarda, yorumlarda, konuşmacı notlarında ve grafik etiketlerinde gizlenir; bu bölümlerin metni ekranda da gösterilir. Harici bağlantı adresleri nötr bir adrese çevrilir, geri açınca döner. Bir değer farklı biçimli parçalara bölünmüş olsa da ("**Proje** Atlas") tek etikete döner. Belge özellikleri, yorum ve değişiklik yazarları, önizleme resmi temizlenir; gömülü grafik verisi boşaltılır.
- **JSON ve XML'de alan seçimi:** Alanlar adetleri, türleri ve örnekleriyle listelenir; işaretlenen alan her kayıtta gizlenir. Yapı ve XML biçimi aynen kalır; "çıkar" alanı ya da öğeyi tamamen siler.
- **PDF:** Metni sayfa sayfa çıkarılır ve metin gibi maskelenir. Taranmış PDF'te metin yoktur; metin tanıma (OCR) bu araçta yoktur.
- **Excel eklentisi:** Sütunu ya da hücreyi Excel'in içinde seçersin. Maskeli kopya biçimiyle yeni kitap olarak açılır; yapay zekânın döndürdüğü kitap yerinde geri açılır; formüllerin içindeki etiketler de döner.
- **Geri açma:** Yanıtı yapıştır ya da yapay zekânın döndürdüğü Excel, Word, PowerPoint, JSON ya da XML dosyasını aç; açılmış hali biçimiyle iner. Etiketler, ölçeklenmiş sayılar (yapay zekânın bunlardan yaptığı toplam ve ortalamalar dahil) ve kaydırılmış tarihler geri çevrilir. Neyin gönderildiği anahtarda tutulur: açık gönderdiğin sayı ve tarihe dokunulmaz, emin olunamayanlar yerleriyle listelenir ve çevirip çevirmemek sana bırakılır. Metinde her sayı ve tarih tek tıkla açılıp kapanır. Bilinmeyen etiketler ve Türkçe ek uyumu (`Kerem Tan'in`) için uyarı verir.
- **Açık kalan sütun uyarısı:** Seçmediğin bir sütunda telefon, kimlik no, IBAN, e-posta, ad ya da adres varsa göndermeden önce sorulur (web ve eklenti); yerel MCP bu durumda dosya yazmaz.
- **İsteğe bağlı kişisel veri tespiti:** Ad soyad, T.C. kimlik (kontrol haneli), vergi no, IBAN, kart (Luhn), telefon, e-posta, adres, firma, plaka, IP.
- **Büyük dosyalar:** Hesap arka planda (Web Worker) çalışır, sayfa donmaz. 40.000 satırlık bir tablo yaklaşık 1 saniyede maskelenir.
- **İki dil, internetsiz çalışma:** Türkçe ve İngilizce. İlk açılıştan sonra internet olmadan da çalışır (`sw.js`).

## Nasıl çalışıyor?
- **Tek çekirdek:** Maskeleme mantığının tamamı `src/core.js` dosyasında, Office dosyaları `src/ofis.js` dosyasında. Web arayüzü (`src/app.js`), arka plan hesaplayıcısı (`src/worker.js`), Excel eklentisi (`eklenti/`), MCP sunucusu (`mcp/`) ve testler aynı dosyaları kullanır.
- **Sunucu yok:** Hesaplar tarayıcıda yapılır. SheetJS 0.20.3, ExcelJS 4.4.0, JSZip 3.10.1, pdf.js 4.10.38 ve yazı tipleri depodaki `lib/` klasöründen gelir; ilk kullanımda yüklenir. Sayfanın güvenlik kuralı (CSP, `connect-src 'self'`) başka adrese bağlantıyı tarayıcı düzeyinde engeller.
- **Kayıt yok:** Tablolar, metinler ve anahtar yalnızca sayfanın belleğinde durur; sayfa kapanınca silinir. Tarayıcıda saklanan tek şey şablonların ve dil seçimin.
- **Ayrıntı:** Projenin rehberi (kararlar, mimari, sorular): [docs/PROJE.md](docs/PROJE.md); kodun ince ayrıntısı: [docs/GELISTIRME.md](docs/GELISTIRME.md).

## Sınırlar
- **Seçmediğin hücreler olduğu gibi gider.** Bağlam da ele verebilir: ad gizlense de bölge, tarih ve tutar birlikte bir operasyonu tanıtabilir.
- **13 iş sözcüğü kişi adı sayılmaz.** Kişisel veriler kendiliğinden aranırken `Nakliye`, `Ofis`, `Depo`, `AŞ`, `Raf`, `Sevkiyat`, `Kat`, `Kalite`, `Rampa`, `Paket`, `Öğle`, `Belediye`, `Hasarlı` tek başına geçtiğinde (`Sorumlu: Depo`) açık kalır. Bir adın hemen ardındaysa (`Ayşe Nur Depo`, `Ali Yılmaz Depo'da`) ya da listeye yazdığın bir adda geçiyorsa gizlenir, belgedeki öteki geçişleri de gizlenir. Bedeli: soyadı bu sözcüklerden biri olan kişi, belgenin hiçbir yerinde adıyla yan yana yazılmadan yalnız soyadıyla geçiyorsa (`Müşteri: Rampa`) açık kalır; adını listeye yaz.
- **Gizlediğin adın tek sözcüğü başka yerde geçiyorsa gizlenmez, bildirilir.** `Ayşe Demir` gizliyken metindeki `Fatma Demir` olduğu gibi kalır (başka biri olabilir); kontrol adımı "Demir: adın bir parçası" diye kaç yerde ve hangi hücrede geçtiğini yazar, karar senindir. Böyle bir sözcük açıkta durduğu sürece "açık kalan yok" yazısı çıkmaz. Küçük harfli yaygın sözcükler (`demir kapı`) bildirilmez.
- **Ölçekleme şifreleme değildir.** Oranlar korunduğu için tek bir gerçek değeri bilen biri katsayıyı bulabilir. Rakamın kendisi hassassa aralığa çevir ya da sütunu çıkar.
- **Bu, takma adlandırmadır.** Anahtar var oldukça veri geri çevrilebilir, yani anonim sayılmaz. Kurum verisinde şirket kuralların ve KVKK yükümlülüklerin geçerliliğini korur.
- **KVKK ne diyor?** Kurumun 5 Mart 2026 tarihli ["İş Yerlerinde Üretken Yapay Zekâ Araçlarının Kullanımı"](https://www.kvkk.gov.tr/Icerik/8674/is-yerlerinde-uretken-yapay-zeka-araclarinin-kullanimi) duyurusu, üretken yapay zekâya bilgi girerken "mümkünse anonimleştirilmiş, genelleştirilmiş, soyut anlatım" önerir ve kurumlara hangi araçların, hangi bilgilerle kullanılacağını yazan bir politika ve eğitim tavsiye eder. Sırdaş ham değeri yapay zekâya göndermeden maskeler; bu öneri yönünde bir adımdır. Ama sonuç takma adlıdır, anonim değildir ve kurum politikasının yerini tutmaz.
- **İşyerinde yazışma ya da kayıt incelemesi:** KVKK Kurulu'nun 16.09.2026 tarihli ve 2026/2035 sayılı ilke kararı ([Resmî Gazete, 8 Ekim 2026, sayı 33394](https://www.resmigazete.gov.tr/eskiler/2026/10/20261008-6.pdf)), çalışanlara tahsis edilen iletişim kanallarının denetiminde kademeliliği esas alır: amaca daha az müdahaleci bir yolla ulaşılabiliyorsa daha ağır yönteme başvurulmaz, içeriğe ancak trafik/kayıt verisi yetmediğinde ve somut şüpheyle sınırlı bakılır (madde 10–11). İçeriği Sırdaş'la maskeleyip incelemek, ölçülülük ilkesindeki bu "daha az müdahaleci yol" adımına denk düşer; ama sonuç anonim değil takma adlıdır: anahtar kimdeyse kişiye geri gidebilir ve kararın öteki şartlarının (önceden aydınlatma, hukuki sebep, sınırlı ve kayıtlı erişim) yerini tutmaz. Bu not hukuki görüş değildir.
- **Otomatik kişisel veri tespiti kurala dayanır.** Türkçe ölçüm setinde üç sonuç: kuralın hedeflediği biçimler %100, zor biçimler %89, insanların formda ve mesajda yazdığı gibi yazılmış biçimler %89. Kendi verinde beklemen gereken sayı sonuncusudur; yaklaşık her yedi değerden biri açık kalabilir. Tamamen küçük harfli adı, listede olmayan nadir ve yabancı adları (liste 742 yaygın Türkçe ilk ad), site, OSB ve köy adresini kaçırabilir; göndermeden önce maskeli metne bak. Ayrıntı ve ölçüm: [`docs/PII_OLCUM.md`](docs/PII_OLCUM.md).
- **Görsellerin içindeki yazılar gizlenmez.** Word ve PowerPoint'teki resimler değiştirilmez (Excel'de görseller silinir). Belgeyi açınca Sırdaş görsellerin yerini listeler (Slayt 3, 12. paragraf ve yanındaki metin, üst bilgi, slayt şablonu); indirmeden önce kendi dosyanda bu yerlere bak.
- **Dosya sınırları.** Excel ve tablo 30 MB, Word ve PowerPoint 40 MB, PDF 60 MB ve 500 sayfa, düz metin 20 MB. Office/Excel dosyası açıldığında toplam içerik 250 MB ve 10.000 parçayı geçemez; bu önce zip dizininden ölçülür, sonra parçalar açılırken gerçek bayt sayılarak yeniden denetlenir (dizinde yanlış boyut yazan dosya da durdurulur). Sınırı aşan dosya açıklamayla reddedilir, ekrandaki çalışma değişmez. MCP aynı sınırları uygular.
- **Yapay zekânın yuvarladığı sonuç yuvarlak döner.** Ölçeklenen her sayı anahtarda birebir durur ve kuruşuna kadar döner; yapay zekânın bunlardan yaptığı ve yuvarladığı hesap (`4,2 milyon`) kendi hassasiyetiyle geri çevrilir.
- **Her sayı sınıflanamaz.** Para birimi yazılmamış ve maskelenen değerlere bağlanamayan sayı çevrilmez, listelenir; para birimli olan çevrilir, yine listelenir. Günü yazılmamış tarih (`Haziran 2025`) çevrilemez.

## Geliştirme
```bash
npm run build     # web/source.html + src/*.js → index.html, en/index.html, dist/artifact.html
npm test          # çekirdek, ofis ve MCP uçtan uca testleri (mcp bağımlılıklarını kendi kurar)
npm run serve     # http://localhost:8000/
```

## Yayın
Canlı adres **sirdas.ysfdurak.com**. Yayın Cloudflare Workers üzerinden yapılır ve `main` dalına her gönderimde otomatik çalışır. Ayarlar `wrangler.jsonc` dosyasında, yayına girmeyen dosyalar `.assetsignore` dosyasında. `index.html` ve `en/index.html` derleme çıktısıdır; kaynağı değiştirdikten sonra `npm run build` çalıştırıp ikisini de gönder.

## Nasıl yapıldı?
Ürünü, kapsamı ve sınırlarını Yusuf Durak belirledi; kod yapay zekâ (Claude) ile geliştirildi. İlk sürüm “Örtü” adıyla bir claude.ai artifact'ı olarak yapıldı. 1.0 sürümünde sütun ve hücre seçimi öne alındı; şablonlar, sayı ve tarih koruma, çok sayfa, son kontrol ve MCP sunucusu eklendi. 1.1 sürümünde Excel eklentisi, biçimi koruyan Excel, Word, PowerPoint, JSON/XML ve PDF desteği eklendi.

## Lisans

Bu proje [Apache License 2.0](LICENSE) ile yayınlanır: açık kaynaktır.

- **Serbest:** Kişiler, okullar ve şirketler ücretsiz kullanabilir, değiştirebilir, dağıtabilir ve kendi ürünlerinde kullanabilir. İzin almak gerekmez.
- **Şartlar:** Dağıtılan kopyalarda lisans metni ve [NOTICE](NOTICE) dosyası korunur; değiştirilen dosyalarda değişiklik belirtilir. Lisans "Sırdaş" adını ve logosunu kullanma hakkı vermez.
- **Garanti yok:** Yazılım olduğu gibi sunulur. Bağlayıcı olan İngilizce lisans metnidir.
- 14 Aralık 2026'dan önce yayımlanan kod ve paketler PolyForm Shield 1.0.0 ile yayınlanmıştı ve o lisansla kalır; bu tarihten itibaren yayımlanan her şey Apache-2.0'dır.
- Üçüncü taraf bileşenler kendi lisanslarına tabidir (`lib/lisanslar/`).

**Kurum içinde kurmak:** Depoyu indir, `npm run build` çalıştır ve klasörü herhangi bir iç web sunucusunda (IIS, nginx, Apache) yayınla. Dış bağlantı olmadığından kapalı ağda da çalışır. Excel eklentisi için [docs/EKLENTI.md](docs/EKLENTI.md), MCP sunucusu için [docs/MCP.md](docs/MCP.md).

Kurumunuzda kullanıyorsanız haber verirseniz sevinirim: kurulumda yardımcı olabilir, kurumunuza özel ihtiyaçları birlikte değerlendirebiliriz. İletişim: iletisim@ysfdurak.com

Kullanıyorsanız iki dakikalık [kullanım notu](https://github.com/ysfdurak/sirdas/issues/new?template=1-kullanim.yml) bırakmanız neyin geliştirileceğini belirliyor.

### License (English)

Released under the [Apache License 2.0](LICENSE): open source.

- **Free:** individuals, schools and companies may use it, change it, redistribute it and build it into their own products. No permission needed.
- **Conditions:** keep the licence text and the [NOTICE](NOTICE) file in copies you distribute and mark files you change. The licence does not grant use of the "Sırdaş" name or logo.
- **No warranty:** provided as is.
- Code and packages published before 14 December 2026 were released under PolyForm Shield 1.0.0 and stay under that licence; everything published from that date on is Apache-2.0.
- Third-party components keep their own licences (`lib/lisanslar/`).

**Running it inside your organisation:** download the repository, run `npm run build` and serve the folder from any internal web server (IIS, nginx, Apache). It makes no outside connections, so it also works on closed networks. For the Excel add-in see [docs/EKLENTI.md](docs/EKLENTI.md), for the MCP server [docs/MCP.md](docs/MCP.md).

Using it in your organisation? I'd be glad to hear from you: I can help with setup and look at your organisation's needs together. Contact: contact@ysfdurak.com

Using it? A two-minute [usage note](https://github.com/ysfdurak/sirdas/issues/new?template=1-kullanim.yml) decides what gets improved next.

## Kurumda kurulum

Tarayıcıda çalışır; kurum ağındaki herhangi bir web sunucusuna (IIS, nginx) kopyalanması yeter, sunucu programı ya da
veritabanı gerekmez. Kurum paketinde kullanım ölçümü yoktur. Adımlar ve BT için "veri nerede, dışarıya ne gider"
tablosu: [KURULUM.md](KURULUM.md) · paketler: [Sürümler](https://github.com/ysfdurak/sirdas/releases).
Kurumunuzda kullanıyorsanız haber verirseniz sevinirim: iletisim@ysfdurak.com

**Organisation install:** runs in the browser; copy the release package to any internal web server. See
[KURULUM.md](KURULUM.md) (English summary at the end).
