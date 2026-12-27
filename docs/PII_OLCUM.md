# Kişisel veri tespiti: Türkçe ölçüm

"Kişisel veriyi de gizle" seçeneği kural tabanlıdır (ad listesi, kalıplar, sağlama haneleri). Bu belge onun ne kadar
yakaladığını sayıyla gösterir. Ölçüm her PR'da `test/pii-olcum.test.js` ile koşar; eşik düşerse CI kırmızı olur.

## Set

`test/pii/tr-pii.jsonl`: 200 satır, 249 etiket, üç grup. `node test/pii/uret.mjs` sabit tohumdan üretir. Değerler uydurmadır:
TCKN, VKN, IBAN ve kart numaraları geçerli sağlama haneli ama rastgeledir. Ad ve adresler gerçek kişilere ait değildir.

- **Kolay:** kuralın hedeflediği biçimler. "Sayın …", "T.C. kimlik no: …", gruplu ya da bitişik IBAN, "Mah. … Sok. No:… D:…",
  "Vergi No:", A.Ş./Ltd. Şti. Kuralın regresyon kalkanıdır.
- **Zor:** sahada sık görülen ama kuralın tutması güç biçimler. Ekli ad ("…'ın"), listede olmayan ilk ad, küçük harfli
  ad, tamamı büyük harf, numaralı sokak ("1203. Sokak No 4"), küçük harfli "vkn" etiketi, "San. ve Tic. A.Ş.".
- **Saha (86 satır):** kurala bakılmadan, insanların formda ve mesajda yazdığı gibi. İki parça: 40 satır 1.3.10'da kapanan açıklar (ayraçlı kimlik no, küçük harfli, tireli ya da ülke kodsuz IBAN,
  "0532/123 45 67", Türkçe harfsiz ad (SUKRU CELIK), büyük harfli adres, tireli ya da küçük harfli plaka);
  46 satır denetimde elle yazılan liste. Bu listede kuralın bugün kaçırdığı yazılışlar bilerek duruyor.
- **Olumsuz:** kişisel veri içermeyen satırlar. Geçersiz 11 haneli sipariş no, "TR-2026", tarih, raf kodu, şehir adı.
  Yanlış alarm burada ölçülür.

Eşleşme ölçütü: aynı türde ve gerçek parçanın en az %80'ini kaplayan tahmin "bulundu" sayılır.

## Sonuç (sıradaki sürüm, 27 Aralık 2026)

| Biçim | Etiket | Recall | Kesinlik |
| --- | --- | --- | --- |
| Kolay | 108 | %100 | %100 |
| Zor | 54 | %89 | %100 |
| Saha | 87 | %89 | %100 |
| Olumsuz satırlarda yanlış alarm | – | – | 0 |

Ad listesi yaklaşık 500 Türkçe ve İngilizce adla büyüdü ve ad artık belgenin düzeninden de bulunuyor ("Teslim alan:", sohbet dökümü, yoklama, puantaj).

## Önceki sonuç (1.3.11, 24 Aralık 2026)

| Biçim | Etiket | Recall | Kesinlik |
| --- | --- | --- | --- |
| Kolay | 108 | %100 | %100 |
| Zor | 54 | %89 | %100 |
| Saha | 87 | %86 | %100 |
| Olumsuz satırlarda yanlış alarm | – | – | 0 |

Kural 1.3.10 ile aynı; değişen, ölçümün kendisi. Önceki tabloda saha yazılışları zor grubun içindeydi ve yalnız kapanmış açıklardan
oluşuyordu, bu yüzden %94 çıkıyordu. **Kendi verinde beklemen gereken sayı saha satırıdır.** Saha grubunun yalnız elle yazılan yeni
46 satırına bakılırsa oran %74 (47 etiketin 35'i): liste, denenmesi istenen uç yazılışlardan kurulu, sıradan bir belgeden daha zor.

Sahada kaçan 12 değer: küçük harfli ad, çift soyadı ("Kaya-Demir"in ikinci yarısı), yabancı ad, listede olmayan ad, 444 ve 0850
numaraları, söz olmadan küçük harfli plaka, köy, OSB ve site adresi, sağlaması tutmayan kart, IPv6. Bir kısmı kendiliğinden
gizlenmez ama öneri olarak sorulur; ölçüm sorulanı "bulundu" saymaz. Doğum tarihi, pasaport ve SGK sicil no için tespit türü yoktur.

## Önceki sonuç (1.3.10, 23 Aralık 2026)

| Biçim | Etiket | Recall | Kesinlik |
| --- | --- | --- | --- |
| Kolay | 108 | %100 | %100 |
| Zor | 94 | %94 | %100 |
| Olumsuz satırlarda yanlış alarm | – | – | 0 |

**Ders:** Set, kuralın zaten tanıdığı biçimlerden üretildiği için kolay satırlardaki %100 sahayı anlatmıyordu. Denetimde elle yazılan
75 biçimden ayraçlı kimlik no, küçük harfli IBAN ve büyük harfli adres açık kaldı. Bu biçimler artık sette. Yanlış alarm 96 gerçek
belgede (2 MB) eski sürümle karşılaştırıldı: fazladan gizlenen tek yer gerçek bir e-posta adresi. 200 bin satırlık tabloda süre artmadı.

**Bilerek açık kalan, öneri olarak sorulan:** küçük harfli ad, 444/0850 numaraları, araç sözü olmadan küçük harfli plaka, sağlaması
tutmayan uzun numara. **Hiç tanınmayan:** site, OSB ve köy adresi ("Mavi Şehir Sitesi B Blok"), telefonun dahili numarası.

## Önceki sonuç (1.3.2, 19 Aralık 2026)

Ad listesi 165 addan 742 ada çıktı (kullanıcı kararı, 19 Aralık 2026). Kaynak: TÜİK Nüfus İstatistikleri Portalı'nın
"En çok kullanılan isimler" ve "En çok verilen bebek isimleri" tabloları (yıl ve cinsiyete göre ilk 30) ile yaygın
Türkçe ilk adlar. TÜİK 500'lük bir liste yayımlamıyor; liste bu tabloların birleşimi ve elle derlenmiş yaygın adlardır.
Sözcük anlamı da olan 133 ad (Umut, Yağmur, Defne, Nehir, Emin, Güven…) ayrı listededir: yalnız arkasından büyük
harfli bir sözcük (soyadı) gelince ad sayılır, cümle başındaki "Umut verici" gizlenmez. Ay ve gün adı olan adlar
(Kasım, Eylül, Cuma, Şaban, Bayram) bilerek listede yok: "15 Kasım Pazartesi" ad sanılırdı.

| Biçim | Etiket | Recall | Kesinlik |
| --- | --- | --- | --- |
| Kolay | 108 | %100 | %100 |
| Zor | 54 | %89 (önce %80) | %100 |
| Olumsuz satırlarda yanlış alarm | – | – | 0 |

Zor setteki "listede olmayan ilk ad" kaçakları (Defne, Nehir) kapandı; kalan 6 kaçağın hepsi tamamen küçük harfli ad.
Yeni liste için ayrı test: `test/ad-listesi.test.js` (Şükrü, Havva, Ümit Kılınç bulunur; "Umut verici", "Dilek ve
şikâyet", "15 Kasım Pazartesi", "Güven ortamı" ad sayılmaz).

## Önceki sonuç (1.2.7, 14 Aralık 2026)

| Biçim | Etiket | Recall | Kesinlik |
| --- | --- | --- | --- |
| Kolay | 108 | %100 | %100 |
| Zor | 54 | %80 | %100 |
| Olumsuz satırlarda yanlış alarm | – | – | 0 |

Ölçüm iki kural hatası buldu, ikisi 1.2.7'de düzeltildi:

- **Plaka:** "KM" harfli plakalar (ör. "35 KM 828") birim sanılıp atlanıyordu. İki harfli plakada 3–4 hane geçerli
  olduğundan artık plaka sayılıyor; "34 KM 12" gibi kısa biçim yine birim kabul ediliyor.
- **Adres:** numaralı sokak ("Cumhuriyet Mahallesi 1203. Sokak No 4") adresin ortasında kesiliyordu; artık tek parça.

## Bilinen sınırlar

Zor satırlardaki kaçakların hepsi ad türünde:

- **Listede olmayan ilk ad:** kural 742 yaygın Türkçe ilk addan bir listeye dayanır; nadir adlar kaçabilir. Sözcük
  anlamı olan adlar ("Deniz", "Umut") yalnız soyadıyla birlikte ad sayılır, yanlış alarmı bu sınırlar.
- **Tamamen küçük harfli ad** ("ayşe kılıç"): büyük harf ipucu olmadan ad, cümledeki sıradan sözcükten ayrılamıyor.

Bu iki durumda kullanıcı değeri elle ekler (Seçilen değerler) ya da sütun başlığından tespit kullanılır.

## Başka set ve model ile ölçüm

```bash
node tools/pii-olcum.mjs                            # bu tablo
node tools/pii-olcum.mjs --set orneklem.jsonl       # dış set (ör. BTX24/turkish-privacy-pii-ner, CC BY 4.0)
node tools/pii-olcum.mjs --tahmin model.jsonl       # aynı set için model tahminleri, ikinci tablo
```

Tahmin dosyası her satırda `{ "id": "tr-001", "parcalar": [{ "label": "private_person", "start": 6, "end": 16 }] }`
bekler. Etiket Sırdaş türü (`AD`, `TEL`…) ya da yaygın model etiketi olabilir (`tools/pii-olcum.mjs` → `ESLE`).
Model (ör. Cisco PII Scanner, Apache-2.0, Aralık 2026) uygulamaya girmez; yalnız geliştirme makinesinde çalıştırılıp
tahminleri bu biçimde yazılır. Bu ölçüm henüz yapılmadı: model bu çalışma ortamından indirilemedi.
