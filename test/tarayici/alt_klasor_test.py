#!/usr/bin/env python3
"""Uygulama alt klasörde (sunucu/sirdas/) ve kökte açılıyor mu? 28 Aralık 2026 sürüm denemesi: KURULUM.md'deki IIS adımı alt klasöre kuruyordu, sayfa dosyalarını
kökten istediği için hiçbir betik yüklenmiyordu. Sınanan: TR/EN, dil geçişi, maskeleme (işçi), Excel ve PDF kitaplığı, eklenti bölmesi, çevrimdışı açılış.
Çalıştırma: python3 test/tarayici/alt_klasor_test.py [chrome-yolu]"""
import functools, http.server, os, shutil, socketserver, sys, tempfile, threading
from playwright.sync_api import sync_playwright
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); CHROME = sys.argv[1] if len(sys.argv) > 1 else None
kok = tempfile.mkdtemp()
for hedef in (os.path.join(kok, 'alt', 'sirdas'), os.path.join(kok, 'kok')):
    shutil.copytree(REPO, hedef, ignore=shutil.ignore_patterns('.git', 'node_modules', 'dist', 'docs', 'test', 'mcp'))
class Sessiz(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
class Sunucu(socketserver.ThreadingTCPServer): daemon_threads = True; allow_reuse_address = True
sonuc = []
def ok(ad, kosul, ek=''): sonuc.append(bool(kosul)); print('✓' if kosul else '✗', ad, '' if kosul else ek)
with sync_playwright() as p:
    b = p.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
    for yer, dizin, yol in (('alt klasör', 'alt', '/sirdas/'), ('kök', 'kok', '/')):
        srv = Sunucu(('127.0.0.1', 0), functools.partial(Sessiz, directory=os.path.join(kok, dizin))); threading.Thread(target=srv.serve_forever, daemon=True).start()
        taban = f'http://127.0.0.1:{srv.server_address[1]}'; eksik, hata = [], []
        cx = b.new_context(locale='tr-TR', bypass_csp=True); cx.route('https://**', lambda r: r.abort()); pg = cx.new_page()
        cx.on('response', lambda r: eksik.append(r.url) if r.status >= 400 else None); pg.on('pageerror', lambda e: hata.append(str(e.stack)[:300]))
        pg.goto(taban + yol); pg.wait_for_timeout(900)
        ok(f'{yer}: açılır, örnek tablo görünür', pg.evaluate("typeof Sirdas === 'object'") and pg.locator('button[data-col="0"]').count() == 1)
        pg.click('#pasteToggle'); pg.fill('#pasteArea', 'Operasyon\tTutar\nMavi Köprü\t5000\nDemir Yol\t7000'); pg.click('#pasteApply'); pg.wait_for_timeout(500); pg.click('button[data-col="0"]'); pg.wait_for_timeout(700)
        ok(f'{yer}: maskeler', '[OPERASYON_1]' in pg.inner_text('body') or '[OPERASYON_1]' in pg.content())
        ok(f'{yer}: dil bağlantısı uygulamanın klasöründe', pg.get_attribute('#langSwitch a[lang=en]', 'href') == yol + 'en/?lang=en', pg.get_attribute('#langSwitch a[lang=en]', 'href'))
        pg.click('#langSwitch a[lang=en]'); pg.wait_for_timeout(500)
        ok(f'{yer}: kendi verisiyle dil değişir, adres doğru, tablo durur', pg.url == taban + yol + 'en/' and 'Mavi Köprü' in pg.content(), pg.url)
        durum = pg.evaluate("""async k => { const y = s => new Promise(o => { const e = document.createElement('script'); e.src = k + s; e.onload = () => o(true); e.onerror = () => o(false); document.head.append(e); });
          return [await y('lib/jszip.min.js'), await y('lib/exceljs.min.js'), !!(await import(k + 'lib/pdf.min.mjs')).getDocument]; }""", yol)
        ok(f'{yer}: kitaplıklar yerinde', all(durum), str(durum))
        pg.set_input_files('#file', os.path.join(REPO, 'test/ornek/tablo.xlsx')); pg.wait_for_timeout(1500)
        ok(f'{yer}: dil değiştikten sonra Excel dosyası açılır', 'tablo.xlsx' in pg.content())
        y2 = cx.new_page(); y2.on('pageerror', lambda e: hata.append(str(e.stack)[:300])); y2.goto(taban + yol + 'en/?lang=en'); y2.wait_for_timeout(700)
        ok(f'{yer}: İngilizce sayfa açılır', y2.evaluate("document.documentElement.lang") == 'en' and y2.locator('button[data-col="0"]').count() == 1)
        y2.goto(taban + yol + 'en/?lang=tr'); y2.wait_for_timeout(700); ok(f'{yer}: ?lang=tr Türkçe sayfaya gider', y2.url.split('?')[0] == taban + yol, y2.url)
        ek = cx.new_page(); ek.goto(taban + yol + 'eklenti/gorev.html'); ek.wait_for_timeout(500); ok(f'{yer}: eklenti bölmesinin betikleri yüklenir', ek.evaluate("typeof Sirdas === 'object' && typeof XLSX === 'object'"))
        cx2 = b.new_context(locale='tr-TR'); s = cx2.new_page(); s.goto(taban + yol); s.evaluate("async k => { await navigator.serviceWorker.register(k + 'sw.js'); await navigator.serviceWorker.ready; }", yol); s.wait_for_timeout(1200)
        kapsam = s.evaluate("navigator.serviceWorker.ready.then(r => new URL(r.scope).pathname)"); s.reload(); s.wait_for_timeout(500)
        srv.shutdown(); srv.server_close(); s.reload(); s.wait_for_timeout(900)
        ok(f'{yer}: sunucu kapalıyken açılır', kapsam == yol and s.evaluate("typeof Sirdas === 'object'"), kapsam)
        s.goto(taban + yol + 'en/?x=1'); s.wait_for_timeout(700); ok(f'{yer}: sunucu kapalıyken İngilizcesi açılır', s.evaluate("document.documentElement.lang") == 'en')
        ok(f'{yer}: bulunamayan dosya ve sayfa hatası yok', not eksik and not hata, str((eksik, hata))[:400])
        cx.close(); cx2.close()
    b.close()
shutil.rmtree(kok); sys.exit(0 if all(sonuc) else 1)
