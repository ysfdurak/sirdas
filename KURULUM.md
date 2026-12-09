# Sırdaş: kurumda kurulum

Sırdaş tarayıcıda çalışan bir uygulamadır: sunucu programı, veritabanı ya da Docker gerekmez. Kurum ağındaki
herhangi bir web sunucusuna (IIS, nginx, Apache) kopyalanan dosyalar yeter. Maskelenecek metin tarayıcıda işlenir; geri açma anahtarı yalnız kullanıcının indirdiği dosyadadır.

> **Kısaca:** [Sürümler](https://github.com/ysfdurak/sirdas/releases) sayfasından `sirdas-<sürüm>-web.zip`
> dosyasını indirin, özetini doğrulayın, açın, klasörü web sunucusuna kopyalayın, HTTPS ile açın.

## 1. Paketi indirip doğrulayın

```powershell
# Windows (PowerShell): özeti SHA256SUMS.txt'deki satırla karşılaştırın
Get-FileHash .\sirdas-<sürüm>-web.zip -Algorithm SHA256
```
```bash
# Linux / macOS
sha256sum -c SHA256SUMS.txt --ignore-missing
```

## 2. Web sunucusuna kopyalayın

| Sunucu | Adım |
|---|---|
| **IIS** (Windows Server) | Zip'i açın, klasörü `C:\inetpub\wwwroot\sirdas` altına kopyalayın. Pakette gelen `web.config` güvenlik başlıklarını ve dosya türlerini (`.webmanifest`, `.wasm`, `.mjs`) ekler. IIS Yöneticisi → Siteler → Uygulama ekle. |
| **nginx** | Klasörü `/var/www/sirdas` altına kopyalayın; `nginx-ornek.conf` içindeki `server` bloğunu kendi alan adınızla uyarlayın. |
| **Apache** | Klasörü `DocumentRoot` altına kopyalayın; güvenlik başlıklarını `nginx-ornek.conf`'taki `add_header` satırlarından `Header always set` biçimine çevirin. |
| **Yalnız deneme** | Klasörde `python -m http.server 8000` → `http://localhost:8000` (kalıcı kullanım için değil). |

**HTTPS gerekir:** uygulama telefona kurulabilir (PWA) ve çevrimdışı çalışır; tarayıcılar bunu yalnız HTTPS'te
(ya da `localhost`'ta) açar. Kurumun iç sertifikası yeterlidir.

## 3. BT için: veri nerede, dışarıya ne gider?

| Soru | Cevap |
|---|---|
| Veri nerede tutulur? | Kullanıcının bilgisayarında: metin tarayıcı belleğinde maskelenir, anahtar yalnız kullanıcının indirdiği dosyada. |
| Sunucuya veri yazılır mı? | Hayır. Web sunucusu yalnız dosyaları verir. |
| Dışarıya ne gider? | Kurum paketinde **ortak kullanım ölçümü, sayaç ve yorum betikleri çıkarılmıştır**. Sayfaların bağlandığı dış adresler pakette `DIS-BAGLANTILAR.md` dosyasında listelenir; liste boşsa uygulama tamamen kurum ağında çalışır. |
| Güncelleme nasıl gelir? | Kendiliğinden gelmez. Yeni sürüm [Sürümler](https://github.com/ysfdurak/sirdas/releases) sayfasından indirilip klasörün üzerine kopyalanır. |
| Kullanıcı hesabı? | Yok; uygulamayı açan herkes kullanır. Erişimi web sunucusunda (Windows kimlik doğrulaması, iç ağ kısıtı) sınırlayın. |

## 4. Kullanıyorsanız haber verin (isteğe bağlı)

Kurumunuzda kullanıyorsanız bir e-postayla haber vermeniz bizi sevindirir ve güvenlik güncellemelerinden haberdar
olmanızı sağlar: [Kullanıyoruz (e-posta)](mailto:iletisim@ysfdurak.com?subject=Sırdaş%20kurumda%20kullan%C4%B1l%C4%B1yor).
Uygulama kendiliğinden hiçbir bildirim göndermez.

## 5. Lisans

PolyForm Shield 1.0.0: kişisel, okul ve kurum içi kullanım ücretsizdir ve izin gerektirmez; satış ve rakip ürün yazılı
izne bağlıdır. Ayrıntı: `LICENSE.md`.

## Sorun giderme

| Belirti | Neden ve çözüm |
|---|---|
| Sayfa boş, konsolda "MIME type" hatası | Sunucu `.mjs`/`.webmanifest`/`.wasm` türünü tanımıyor: IIS'te `web.config`'in kopyalandığından, nginx'te `types` bloğundan emin olun. |
| Telefona kurma seçeneği çıkmıyor | Site HTTPS değil ya da sertifika güvenilmiyor. |
| Eski sürüm görünüyor | Tarayıcı önbelleği ve hizmet çalışanı: sayfayı Ctrl+F5 ile yenileyin. |

---

## English summary

Sırdaş runs entirely in the browser: no server program, database or Docker. Download `sirdas-<version>-web.zip` from
[Releases](https://github.com/ysfdurak/sirdas/releases), verify it with `SHA256SUMS.txt`, unzip and copy the folder to
any web server (IIS: the bundled `web.config` sets security headers and MIME types; nginx: see `nginx-ornek.conf`).
Serve it over HTTPS (needed for install-to-phone and offline use). Data stays in the user's browser; the organisation
package has the shared usage analytics, counters and comment scripts removed, and `DIS-BAGLANTILAR.md` lists any
external addresses the pages still load (empty list = works fully offline). Licence: PolyForm Shield 1.0.0 (free for
personal, school and internal use). If you use it, a short [e-mail](mailto:iletisim@ysfdurak.com) is appreciated.
