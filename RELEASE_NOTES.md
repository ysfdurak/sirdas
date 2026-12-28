# Sürüm notları

1.3.11 ve öncesi: [docs/GELISTIRME.md](docs/GELISTIRME.md) ve [docs/PROJE.md](docs/PROJE.md).

## 1.4.0 · 28 Aralık 2026

- **Düzeltme (açıkta kalan ad).** "Demir, Ayşe Demir" gibi yan yana yazımda gizlediğin kişinin soyadı açık kalabiliyordu. Gizlediğin kişinin ters yazılmış (`Koç, Elif Su`), kesmeli ve tireli (`Onayladı, O'Brien, Sean`) adı da gizlenir. Önünde virgülle başka bir ad (`Demir, O'Brien, Sean`) ya da tanımadığı bir söz (`Reddetti, O'Brien, Sean`) varsa kesmeli ya da tireli soyadı açık kalabilir; kontrol listesinde söylenir. Ad vermediysen `Onayladı, Koç, Emily` gibi yazımda yalnız tanıdığı ilk ad gizlenir, tanımadığı ad bütünüyle açık kalır; kişiyi elle ekle.
- **Adın açık kalan parçası varsa söylenir.** Sayısı ve yeriyle yazar, bu durumda yeşil "hazır" yazısı çıkmaz. Hiç ad vermediysen kişi adlarını kontrol etmen istenir.
- **Belgeden ad bulma genişledi:** "Teslim alan:", "İmza:" gibi satırlar, sohbet dökümü, yoklama ve puantaj.
- **Yeni etiket biçimi.** Ters yazılmış ad iki etiketle gizlenir: `[AD_1_SON], [AD_1_ILK]`. Böylece virgüllü tabloda sütun kaymaz ve geri açınca ilk yazılış döner. Aynı kişi hep aynı numarayı taşır.
- **Vardiya, yıl, ay, hafta, kat gibi sütunlarda ölçekleme önerilmez;** etiketlenir. Eskiden vardiya 2, 1,62 olabiliyordu.
- **Tek başına yazılmış 13 iş sözcüğü kişi sanılmaz** (Depo, Sevkiyat, Rampa, Kalite…). Soyadı bunlardan biriyse ve belgede adıyla hiç geçmiyorsa açık kalır; o kişiyi elle ekle.
- **Alt klasöre kurulabilir** (`sunucu/sirdas/`). Eskiden yalnız kendi site adında ya da kökte açılıyordu.

**Eski dosyalarında ne değişir?** 1.3.11 ile kaydedilmiş anahtar dosyası açılır ve o anahtarla maskelenmiş metin eskisi gibi geri döner. Aynı metni yeniden maskelersen etiketler farklı olabilir; eski maskeli metni eski anahtarıyla aç. Eski sürümle maskeleyip gönderdiğin metinlerde ters yazılmış ad varsa soyadı açık kalmış olabilir.

- **English.** Fixes a leak: in text such as "Demir, Ayşe Demir" the surname of a hidden person could stay visible. Names of people you hide are also covered when written surname first, with an apostrophe or a hyphen (`Approved, O'Brien, Sean`), using two tags (`[AD_1_SON], [AD_1_ILK]`) so columns in comma-separated tables do not shift. If another name (`Demir, O'Brien, Sean`) or a word Sırdaş does not know (`Released, O'Brien, Sean`) comes right before it, a surname with an apostrophe or hyphen can stay visible and is listed for you to check. If you did not enter the person, only a first name it knows is hidden, so add people yourself. It can now be installed in a subfolder. If part of a hidden name is still visible, Sırdaş says where and does not show the green message. Shift, year and month columns are tagged instead of scaled. A few work words standing alone (Depo, Sevkiyat, Rampa…) are no longer taken for people, so add a person with such a surname yourself. Key files saved with 1.3.11 still open and restore text masked with them.
