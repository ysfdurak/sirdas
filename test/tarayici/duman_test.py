"""Sırdaş tarayıcı duman testi: sayfa hatasız açılır, örnek tablo maskelenir, büyük dosya reddedilir
ve ekrandaki çalışma bozulmaz, PowerPoint'teki görsellerin yeri listelenir.
Çalıştırma: python3 test/tarayici/duman_test.py [chrome-yolu]   (gerekenler: pip install playwright)"""
import functools, http.server, os, socketserver, sys, tempfile, threading, zipfile
from playwright.sync_api import sync_playwright

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CHROME = sys.argv[1] if len(sys.argv) > 1 else None
tmp = tempfile.mkdtemp()
bomba, sunum = os.path.join(tmp, 'bomba.xlsx'), os.path.join(tmp, 'sunum.pptx')
with zipfile.ZipFile(bomba, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', '<Types/>'); z.writestr('xl/worksheets/sheet1.xml', b'\0' * (300 * 1024 * 1024))
blip = '<a:blip r:embed="rId9"/>'
with zipfile.ZipFile(sunum, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('ppt/presentation.xml', '<p:presentation/>')
    for i in (1, 2, 3):
        z.writestr(f'ppt/slides/slide{i}.xml', f'<p:sld><a:p><a:r><a:t>Slayt {i}</a:t></a:r></a:p>' + (f'<p:pic>{blip}</p:pic>' if i == 2 else '') + '</p:sld>')

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Q, directory=REPO))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_address[1]}/'
sonuc = []
def ok(ad, kosul): sonuc.append(bool(kosul)); print(('✓' if kosul else '✗'), ad)

with sync_playwright() as p:
    b = p.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
    pg = b.new_page(locale='tr-TR', viewport={'width': 1280, 'height': 900})
    hatalar = []; pg.on('pageerror', lambda e: hatalar.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(2500)
    once = pg.evaluate("document.querySelector('table')?.innerText || ''")
    ok('örnek tablo yüklendi', len(once) > 50)
    ok('maskeli önizlemede etiket var', pg.evaluate("[...document.querySelectorAll('td, .tok')].some(e => /\\[[A-ZÇĞİÖŞÜ0-9_]+_\\d+\\]/.test(e.textContent))"))
    pg.set_input_files('#file', bomba); pg.wait_for_timeout(2500)
    durum = pg.inner_text('#fileStatus')
    ok('300 MB açılan dosya reddedildi', 'açılmadı' in durum)
    ok('ekrandaki tablo değişmedi', pg.evaluate("document.querySelector('table')?.innerText || ''") == once)
    pg.set_input_files('#file', sunum); pg.wait_for_timeout(3000)
    ok('görsel yeri listelendi (Slayt 2)', 'Slayt 2' in pg.inner_text('#sendSum'))
    # 16 Aralık 2026 incelemesi: belirsiz eşleşme varken yeşil yazı çıkmaz; kullanıcı gizler ya da bilerek açık bırakır.
    yesil = lambda: pg.locator('#checkBody .notice.ok').count()
    def yapistir(t, *sutun):
        pg.click('#tabTable')
        if not pg.is_visible('#pasteArea'): pg.click('#pasteToggle')
        pg.fill('#pasteArea', t.replace('|', '\t')); pg.click('#pasteApply'); pg.wait_for_timeout(600)
        for c in sutun: pg.click(f'button[data-col="{c}"]'); pg.wait_for_timeout(400)
    yapistir('Müşteri|Not\nEr|Er geldi\nKoç|Koç’un siparişi', 0)
    ok('iki harfli ad listelendi, yeşil yazı yok', 'Er (kısa değer' in pg.inner_text('#checkBody') and yesil() == 0)
    pg.click('#checkBody button:has-text("açık kalsın")'); pg.wait_for_timeout(400)
    ok('bilerek açık bırakınca da yeşil yazı yok', 'bilerek açık bıraktın' in pg.inner_text('#checkBody') and yesil() == 0)
    yapistir('Müşteri|Not\nEr|Er geldi\nKoç|Koç’un siparişi', 0)
    pg.click('#checkBody button:has-text("Bunları da gizle")'); pg.wait_for_timeout(600)
    ok('gizle deyince gizlendi ve yeşil yazı çıktı', '[MUSTERI_1] geldi' in pg.inner_text('#gridWrap') and yesil() == 1)
    yapistir('Proje|Tutar|Not\nA|412345|bedel 412.345 TL', 1)
    ok('ölçeklenen tutar notta gizli', '412.345' not in pg.inner_text('#gridWrap') and yesil() == 1)
    belge = os.path.join(tmp, 'belge.docx')
    with zipfile.ZipFile(belge, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Mavi Köprü raporu</w:t></w:r></w:p></w:body></w:document>')
        z.writestr('word/header1.xml', '<w:hdr><w:p><w:r><w:t>marj 18 puan</w:t></w:r></w:p></w:hdr>')
    pg.set_input_files('#file', belge); pg.wait_for_timeout(1500)
    ok('üst bilgi metinde görünüyor', 'üst bilgi' in pg.input_value('#source') and 'marj 18 puan' in pg.input_value('#source'))
    pg.evaluate("() => { const s = document.getElementById('source'); s.focus(); s.setSelectionRange(0, 10); }"); pg.click('#maskSel'); pg.wait_for_timeout(1500)
    ok('belge denetlendi, yeşil yazı çıktı', '] raporu' in pg.inner_text('#preview') and yesil() == 1)
    cp = os.path.join(tmp, 'eski.csv'); open(cp, 'wb').write('Müşteri;Not\nIşık Gıda;x\n'.encode('cp1254'))
    pg.set_input_files('#file', cp); pg.wait_for_timeout(1200)
    ok('windows-1254 CSV doğru okundu', 'Işık Gıda' in pg.inner_text('#gridWrap') and 'windows-1254' in pg.inner_text('#fileStatus'))
    ok('sayfa hatası yok', not hatalar)
    if hatalar: print(hatalar[:3])
    b.close()
print('SONUÇ:', 'hepsi geçti' if all(sonuc) else 'HATA')
sys.exit(0 if all(sonuc) else 1)
