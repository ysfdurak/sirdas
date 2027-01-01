"""Büyük dosya okunurken başka dosya, örnek ya da elle yazılan metin gelirse geç biten eski dosya ekrana yazılmaz.
Çalıştırma: python3 test/tarayici/gec_dosya_test.py [chrome-yolu]"""
import functools, http.server, os, sys, threading
from playwright.sync_api import sync_playwright

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=REPO))
threading.Thread(target=srv.serve_forever, daemon=True).start()
sonuc = []
def ok(ad, kosul, ek=''): sonuc.append(bool(kosul)); print(('✓' if kosul else '✗'), ad, '' if kosul else ek)
# Adı "buyuk" ile başlayan dosyanın okunması 900 ms sürer: gerçek büyük dosyanın yaptığı, her makinede aynı
GECIK = "const o = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = async function () { const b = await o.call(this); if (/^buyuk/.test(this.name || '')) await new Promise(r => setTimeout(r, 900)); return b; }"
d = lambda ad, m: {'name': ad, 'mimeType': 'text/plain', 'buffer': m.encode()}
with sync_playwright() as p:
    b = p.chromium.launch(**({'executable_path': sys.argv[1]} if len(sys.argv) > 1 and sys.argv[1] else {}))
    for uz, eski, yeni in (('csv', 'Ad;Tutar\nEskiKisi;10\n', 'Ad;Tutar\nYeniKisi;20\n'), ('txt', 'EskiKisi geldi', 'YeniKisi geldi')):
        for son in ('dosya', 'elle yazma', 'yeni dosya okunamıyor'):
            pg = b.new_page(locale='tr-TR'); er = []; pg.on('pageerror', lambda e: er.append(str(e))); pg.add_init_script(GECIK)
            pg.goto(f'http://127.0.0.1:{srv.server_address[1]}/'); pg.wait_for_timeout(1500)
            pg.set_input_files('#file', d('buyuk.' + uz, eski)); pg.wait_for_timeout(100)
            if son == 'dosya': pg.set_input_files('#file', d('kucuk.' + uz, yeni))
            elif son == 'elle yazma':
                pg.evaluate("m => { const k = document.getElementById('source'); k.value = m; k.dispatchEvent(new Event('input', { bubbles: true })); }", yeni)
            else: pg.set_input_files('#file', d('bozuk.json', 'json değil'))
            pg.wait_for_timeout(1800)
            m = pg.evaluate("document.body.innerText + document.getElementById('source').value + document.getElementById('fileStatus').textContent")
            ok(f'{uz}, sonra {son}: eski dosya ekrana gelmez', 'EskiKisi' not in m and 'buyuk.' not in m, pg.inner_text('#fileStatus'))
            if son == 'dosya': ok(f'{uz}: son seçilen ekranda', 'YeniKisi' in m or 'kucuk.' in m)
            ok(f'{uz}, sonra {son}: sayfa hatası yok', not er, er); pg.close()
    b.close()
print(f'{sum(sonuc)}/{len(sonuc)} geçti'); sys.exit(0 if all(sonuc) else 1)
