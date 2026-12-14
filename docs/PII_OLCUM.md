# Kişisel veri tespiti: Türkçe ölçüm

"Kişisel veriyi de gizle" seçeneği kural tabanlıdır (ad listesi, kalıplar, sağlama haneleri). Bu belge onun ne kadar
yakaladığını sayıyla gösterir. Ölçüm her PR'da `test/pii-olcum.test.js` ile koşar; eşik düşerse CI kırmızı olur.

## Set

`test/pii/tr-pii.jsonl`: 114 satır, 162 etiket. `node test/pii/uret.mjs` sabit tohumdan üretir. Değerler uydurmadır:
TCKN, VKN, IBAN ve kart numaraları geçerli sağlama haneli ama rastgeledir. Ad ve adresler gerçek kişilere ait değildir.

- **Kolay:** kuralın hedeflediği biçimler. "Sayın …", "T.C. kimlik no: …", gruplu ya da bitişik IBAN, "Mah. … Sok. No:… D:…",
  "Vergi No:", A.Ş./Ltd. Şti. Kuralın regresyon kalkanıdır.
- **Zor:** sahada sık görülen ama kuralın tutması güç biçimler. Ekli ad ("…'ın"), listede olmayan ilk ad, küçük harfli
  ad, tamamı büyük harf, numaralı sokak ("1203. Sokak No 4"), küçük harfli "vkn" etiketi, "San. ve Tic. A.Ş.".
- **Olumsuz:** kişisel veri içermeyen satırlar. Geçersiz 11 haneli sipariş no, "TR-2026", tarih, raf kodu, şehir adı.
  Yanlış alarm burada ölçülür.

Eşleşme ölçütü: aynı türde ve gerçek parçanın en az %80'ini kaplayan tahmin "bulundu" sayılır.

## Sonuç (1.2.7, 14 Aralık 2026)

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

- **Listede olmayan ilk ad** (Defne, Nehir…): kural yaygın Türkçe ilk adlardan bir listeye dayanır. Liste büyüdükçe
  "Deniz", "Umut" gibi sözcüklerde yanlış alarm artar; bu yüzden liste bilinçli olarak kısa.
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
