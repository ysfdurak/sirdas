# Sürüm notları

1.3.11 ve öncesi: [docs/GELISTIRME.md](docs/GELISTIRME.md) ve [docs/PROJE.md](docs/PROJE.md).

## Yayınlanmadı

- **İki sekmede yanlış şablon silinmiyor.** Başka sekmede şablon silinmişse ya da eklenmişse "Sil" ve "Uygula" listedeki sıraya bakıp başka bir şablonu alıyordu. Artık seçtiğin ad alınır; o şablon silinmişse söylenir.
- **Ölçeklenen sayı kendi sütununa göre geri açılır.** Tutar ve üç ondalıklı ağırlık birlikte ölçeklenince bazı satırlarda 33,019 kg sessizce 33.019,13 oluyordu. Artık her sütunun yazılışı anahtarda durur; değer başka sütunun kaydından alınmaz, emin olunamayan söylenir. Eski dosya ve anahtarlar da açılır.
- **Ölçeklenen yüzde sütunu geri döner** ("%12,50"). Eskiden maskeli kalıyor, bu söylenmiyordu. Yanındaki hücrede yüzde olan sayı ve milyarlık tutar (17.046.368.751,81) da artık açılır.
- **Büyük CSV'de 4.718,20 yine 4.718,20 olarak döner**; 40.000'den çok sayıda sondaki sıfır düşüyordu.
- **Noktayla yazılan ondalık 1.000 kat büyük sayılmıyor.** Ölçeklenen sütunda 0.500 ve 12.5 yan yanaysa 0.500, 500 sayılıyordu: oranlar bozuluyor, geri açınca da 500 dönüyordu. Sıfırla başlayan sayı artık ondalıktır; 1.250 gibi iki türlü okunan sayı sütunun öteki hücrelerine göre okunur. Türkçe yazım (1.234,5 · 2.000) değişmedi. Eskiden böyle bir sütunu ölçekleyip gönderdiysen dosyayı yeniden maskele.

- **English.** Deleting or applying a template no longer hits the wrong one when another tab changed the list.
- **English.** Scaled numbers are restored by their own column: 33.019 kg no longer comes back as 33,019.13 when an amount column was scaled too. Scaled percentage columns are restored. Trailing zeros come back in files with more than 40,000 numbers. Older files and keys still open.
- **English.** Decimals written with a dot (0.500) are no longer read as 500 in scaled columns with the Turkish interface. Ambiguous numbers such as 1.250 follow the rest of the column. If you scaled such a column before, mask the file again.

## 1.4.1 · 30 Aralık 2026

- **Uzun yanıt sayfayı dondurmuyor.** 200.000 satırlık bir CSV'yi geri açarken sekme dakikalarca yanıt vermeyebiliyordu. Hesap artık arka planda yapılır, sayfa bu sırada kullanılır.
- **Uzun metin dosyası dosya olarak iner.** 200.000 karakterden uzun CSV, TXT ya da MD yanıtı kutuya yazılmaz; Excel ve Word gibi açılmış hâliyle iner. Kısa dosyalar eskisi gibi kutuda görünür.
- Çevrilen değerler, etiketler ve anahtar dosyası değişmedi.

- **English.** Long answers no longer freeze the page: they are unmasked in the background. A CSV, TXT or MD answer longer than 200,000 characters is downloaded as a file instead of being written into the box. Results and key files are unchanged.

## 1.4.0 · 28 Aralık 2026

- **Düzeltme (açıkta kalan ad).** "Demir, Ayşe Demir" gibi yan yana yazımda gizlediğin kişinin soyadı açık kalabiliyordu. Gizlediğin kişinin ters yazılmış (`Koç, Elif Su`), kesmeli ve tireli (`Onayladı, O'Brien, Sean`) adı da gizlenir. Önündeki söz ne olursa olsun (`Reddetti`, `Paraf`, `Attn`, `Depo`) sonuç aynıdır. Yalnız hemen önünde bilinen başka bir ad varsa (`Ali Demir, O'Brien, Sean`) kesmeli ya da tireli soyadı açık kalır; kontrol listesinde söylenir. Kişiyi listeye eklemediysen `Onayladı, Koç, Emily` gibi yazımda soyadı, tanımadığı bir adda (`Onayladı, O'Malley, Kieran`) adın bütünü açık kalabilir; kişiyi elle ekle.
- **Adın açık kalan parçası varsa söylenir.** Sayısı ve yeriyle yazar, bu durumda yeşil "hazır" yazısı çıkmaz. Hiç ad vermediysen kişi adlarını kontrol etmen istenir.
- **Belgeden ad bulma genişledi:** "Teslim alan:", "İmza:" gibi satırlar, sohbet dökümü, yoklama ve puantaj.
- **Yeni etiket biçimi.** Ters yazılmış ad iki etiketle gizlenir: `[AD_1_SON], [AD_1_ILK]`. Böylece virgüllü tabloda sütun kaymaz ve geri açınca ilk yazılış döner. Aynı kişi hep aynı numarayı taşır.
- **Vardiya, yıl, ay, hafta, kat gibi sütunlarda ölçekleme önerilmez;** etiketlenir. Eskiden vardiya 2, 1,62 olabiliyordu.
- **Tek başına yazılmış 13 iş sözcüğü kişi sanılmaz** (Depo, Sevkiyat, Rampa, Kalite…). Soyadı bunlardan biriyse ve belgede adıyla hiç geçmiyorsa açık kalır; o kişiyi elle ekle.
- **CSV'de sütunlar doğru ayrılır.** Son sütunu (örneğin Not) çoğunlukla boş, sayıları ondalık virgüllü dosyada bütün satır tek sütun görünebiliyordu.
- **Kaymış satır söylenir.** CSV'de ya da yapıştırılan tabloda alan sayısı başlıkla tutmayan satır varsa sayısı ve ilk satırı yazar, yeşil yazı çıkmaz: gizlemek istediğin değer yan sütunda açık kalmış olabilir. Satır atlanmaz.
- **Alt klasöre kurulabilir** (`sunucu/sirdas/`). Eskiden yalnız kendi site adında ya da kökte açılıyordu.

**Eski dosyalarında ne değişir?** 1.3.11 ile kaydedilmiş anahtar dosyası açılır ve o anahtarla maskelenmiş metin eskisi gibi geri döner. Aynı metni yeniden maskelersen etiketler farklı olabilir; eski maskeli metni eski anahtarıyla aç. Eski sürümle maskeleyip gönderdiğin metinlerde ters yazılmış ad varsa soyadı açık kalmış olabilir.

- **English.** Fixes a leak: in text such as "Demir, Ayşe Demir" the surname of a hidden person could stay visible. Names of people you hide are also covered when written surname first, with an apostrophe or a hyphen (`Approved, O'Brien, Sean`), using two tags (`[AD_1_SON], [AD_1_ILK]`) so columns in comma-separated tables do not shift. This works whatever word comes before it (`Released`, `Attn`, `Cc`); only when another known name comes right before it (`Ali Demir, O'Brien, Sean`) does a surname with an apostrophe or hyphen stay visible, and it is listed for you to check. If you did not add the person, the surname, or the whole name if Sırdaş does not know the first name, can stay visible, so add people yourself. CSV files with decimal commas and a mostly empty last column are now split into the right columns. Rows whose number of fields does not match the header are reported, because a value you want hidden may have shifted into the next column. It can now be installed in a subfolder. If part of a hidden name is still visible, Sırdaş says where and does not show the green message. Shift, year and month columns are tagged instead of scaled. A few work words standing alone (Depo, Sevkiyat, Rampa…) are no longer taken for people, so add a person with such a surname yourself. Key files saved with 1.3.11 still open and restore text masked with them.
