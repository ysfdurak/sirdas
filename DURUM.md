# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 1.3.0 |
| **Son doğrulama** | 2026-12-18 · ön test: 1.3.0 ana dalın 1.2.8 değişiklikleriyle (Türkçe Excel CSV'si, uzun yanıtın ekranda kısaltılması, metin olmayan dosyanın reddi) birleştirildi; `npm test` 129 + 37, Chrome duman testi hepsi geçti; xlsx'in gizli yerlerinde (not, ad tanımı, üst bilgi, doğrulama listesi, koşullu biçim, bağlantı, gizli sayfa, belge özellikleri) sızıntı denemesi temiz · önceki: 2026-12-16 · Gidiş dönüş ve yanıt matrisi testleri (`test/gidis-donus.test.js`): null ve true/false taşıyan JSON, serbest metinli CSV satırı, hangi başlıkla gelirse gelsin eklenen sütun, aynı telefonun ya da tarihin başka yazılışı · Düzeltmelerin bağımsız denetimi (N1–N20): virgüllü CSV ve JSON yanıtı, sıra numarası, eklenen KDV sütunu, para aralığı; bitişik, ters sıralı, bağlantıda kodlu, sayı biçimindeki ad; yuvarlanmış tutar ve yılsız gün listelenir; gizli .ods sayfası · Çok gözlü inceleme, geri açma yönü: yalnız maskelenen sayı ve tarih çevrilir, emin olunamayanlar yerleriyle listelenir (web, eklenti, MCP); örnek veri kullanıcının anahtarına karışmaz; kaydedilmemiş anahtar uyarısı; formül ve sayfa adı geri döner; kod sütunu ölçeklenmez · maskeleme yönü: gizlenen değerin başka yazılışları, sayı ve tarih karşılıkları, formül sonuçları, Word/PowerPoint'in görünmeyen yerleri; belirsiz eşleşme varken yeşil yazı çıkmaz; süre hücreleri, uzun JSON sayıları, windows-1254 CSV · önceki: 2026-12-14 · Türkçe kişisel veri ölçüm seti (114 satır): kolay biçimlerde recall ve kesinlik %100, zor biçimlerde recall %80; KM harfli plaka ve numaralı sokak düzeltildi (docs/PII_OLCUM.md) · önceki: 2026-12-08 · CSP satır içi betik için 'unsafe-inline' yerine derlemede hesaplanan SHA-256 özetleri (tools/build.mjs); TR/EN sayfa konsol hatasız açıldı; 'Kaynak kod' ortak adı; ortak ajan (gezgin, telefon, erişilebilirlik, dosya: boş/bozuk/bomba/Latin-5/25 MB) 0 bulgu; 36 test · önceki: 2026-12-01 · GitHub proje denetim kaydı (GH-001…038) gözden geçirmesi, CI yeşil |
| **Test** | `npm test` (sızıntı korpusu, Türkçe kişisel veri ölçümü) + Chrome duman testi |
| **Demo** | https://sirdas.ysfdurak.com/ |
| **Yayın** | Cloudflare Workers (statik varlık, `cf-derleme.yml`) |
| **Bilinen sınır** | Bilinen sızıntı yollarına karşı test edilir; her belge türü için garanti değil. |
| **Sonraki adım** | Belirli bir iş yok; haftalık güncellik taramasında gözden geçirilir. |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
