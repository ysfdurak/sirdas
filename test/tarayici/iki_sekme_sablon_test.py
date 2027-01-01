"""İki sekmede şablon (1 Ocak 2027): seçim sıra numarasıyla tutuluyordu; başka sekme listeyi değiştirince "Sil" yanlış şablonu siliyordu.
Kullanım: python3 test/tarayici/iki_sekme_sablon_test.py [chrome yolu]"""
import functools, http.server, json, pathlib, sys, threading
from playwright.sync_api import sync_playwright

KOK = pathlib.Path(__file__).resolve().parents[2]
class Sessiz(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
sunucu = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Sessiz, directory=str(KOK)))
threading.Thread(target=sunucu.serve_forever, daemon=True).start()
ADRES, sonuc = f'http://127.0.0.1:{sunucu.server_port}/', []
def ok(ad, kosul, ek=''): sonuc.append(bool(kosul)); print(('ok   ' if kosul else 'HATA ') + ad + ('' if kosul else f' -> {ek}'))
sablon = lambda ad: {'format': 'sirdas-sablon', 'v': 1, 'name': ad, 'created': '2027-01-01T00:00:00Z', 'options': {}, 'terms': [], 'columns': [{'header': 'Tutar', 'action': 'scale', 'label': ''}]}
ADLAR = "() => JSON.parse(localStorage.getItem('sirdas_sablonlar')).map(p => p.name)"

with sync_playwright() as p:
    b = p.chromium.launch(**({'executable_path': sys.argv[1]} if len(sys.argv) > 1 and sys.argv[1] else {}))
    for yol, goner in (('', 'silinmiş'), ('en/', 'deleted in another tab')):
        c = b.new_context(locale='tr-TR'); c.add_init_script("localStorage.getItem('sirdas_sablonlar') || localStorage.setItem('sirdas_sablonlar', " + json.dumps(json.dumps([sablon(a) for a in ('A', 'B', 'C')])) + ")")
        s1, s2, er = c.new_page(), c.new_page(), []
        for s in (s1, s2): s.on('pageerror', lambda e: er.append(str(e))); s.goto(ADRES + yol); s.wait_for_function("() => document.querySelectorAll('#tplSel option').length === 4")
        sec = lambda s, ad: s.evaluate("ad => { const e = document.getElementById('tplSel'); e.value = [...e.options].find(o => o.textContent.startsWith(ad + ' (')).value; }", ad)
        sil = lambda s: s.evaluate("() => document.getElementById('tplDelete').click()")
        sec(s2, 'B'); sec(s1, 'A'); sil(s1); ok(f'{yol or "tr"}: birinci sekme A\'yı siler', s1.evaluate(ADLAR) == ['B', 'C'], s1.evaluate(ADLAR))
        sil(s2); ok(f'{yol or "tr"}: eski listeli ikinci sekme seçtiği B\'yi siler, C kalır', s2.evaluate(ADLAR) == ['C'], s2.evaluate(ADLAR))
        sec(s1, 'B'); sil(s1); ok(f'{yol or "tr"}: başka sekmede silinmiş şablon: hiçbir şey silinmez, söylenir', s1.evaluate(ADLAR) == ['C'] and goner in s1.evaluate("document.getElementById('fileStatus').textContent"), s1.evaluate("document.getElementById('fileStatus').textContent"))
        ok(f'{yol or "tr"}: liste yenilendi', s1.evaluate("document.querySelectorAll('#tplSel option').length") == 2)
        sec(s1, 'C'); sil(s1); ok(f'{yol or "tr"}: tek sekmede silme eskisi gibi', s1.evaluate(ADLAR) == []); ok(f'{yol or "tr"}: sayfa hatası yok', not er, er); c.close()
    b.close()
print(f'{sum(sonuc)}/{len(sonuc)} geçti'); sys.exit(0 if all(sonuc) else 1)
