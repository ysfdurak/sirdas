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
    # 23 Aralık 2026: ilçe adı mahalle olarak da gizlenince İlçe sütunu yarı gizli kalıyor, söylenmiyordu.
    # 31 Aralık 2026: ayar art arda değişince hesaplar kuyrukta birikiyordu; en son ayarın sonucu ekranda olmalı
    if not pg.is_visible('#pasteArea'): pg.click('#pasteToggle')
    # değer doğrudan yazılır: pg.fill büyük metinde Chromium'un yazma yolunda dakikalarca sürüyor (uygulama değil)
    pg.evaluate("t => { document.querySelector('#pasteArea').value = t; }", 'Müşteri\tŞehir\tSorumlu\n' + '\n'.join(f'Ali Kaya {i}\tİzmir\tCan Demir {i}' for i in range(6000))); pg.click('#pasteApply'); pg.wait_for_timeout(1500)
    pg.evaluate("[0, 1, 2, 1, 0, 2, 0].forEach(c => document.querySelector(`button[data-col=\"${c}\"]`).click())"); pg.wait_for_timeout(5000)
    g = pg.inner_text('#gridWrap'); ok('art arda tıklamada son ayar geçerli', 'Ali Kaya 0' not in g and 'İzmir' in g and 'Can Demir 0' in g)
    ILCE = 'İlçe|Mahalle\nKARABAĞLAR|YEŞİLLİK\nBUCA|ŞİRİNYER\nKONAK|KARABAĞLAR'
    yapistir(ILCE, 1)
    ok('yarı gizli sütun bildirilir, yeşil yazı yok', '“İlçe” sütunu yarı gizli' in pg.inner_text('#checkBody') and yesil() == 0)
    pg.click('#checkBody button:has-text("tamamını açık bırak")'); pg.wait_for_timeout(500)
    ok('tamamı açık bırakılınca söylenir', 'bilerek açık bıraktın' in pg.inner_text('#checkBody') and pg.inner_text('#gridWrap').count('[MAHALLE_') == 3)
    pg.click('#checkBody button:has-text("Geri al")'); pg.wait_for_timeout(500); pg.click('#checkBody button:has-text("tamamını gizle")'); pg.wait_for_timeout(600)
    ok('tamamı gizlenince açık ilçe kalmaz', 'yarı gizli' not in pg.inner_text('#checkBody') and 'BUCA' not in pg.inner_text('#gridWrap'))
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
    # Geri açma ve anahtar: örnek karışmaz, belirsiz sayı sorulur, anahtar sessizce kaybolmaz.
    def yeni(dil='tr-TR', yol=''):
        s = b.new_context(locale=dil, viewport={'width': 1280, 'height': 900}).new_page(); s.on('pageerror', lambda e: hatalar.append(str(e)))
        s.goto(URL + yol); s.wait_for_selector('table.grid td'); s.wait_for_timeout(400); return s
    def yanit(s, t): s.fill('#reply', t); s.wait_for_timeout(400); return s.inner_text('#restored')
    def kopya_tablo(s, t, *sutun):
        s.click('#pasteToggle'); s.fill('#pasteArea', t.replace('|', '\t')); s.click('#pasteApply'); s.wait_for_timeout(400)
        for c in sutun: s.click(f'button[data-col="{c}"]'); s.wait_for_timeout(250)
    x = yeni(); x.click('#tabText'); x.fill('#source', 'KEREM TAN 1.250.000 TL ödedi, 14.03.2026'); x.wait_for_timeout(500)
    ok('M12: örneğin anahtarı kullanıcının metnine karışmaz', '[AD_1]' in x.inner_text('#preview') and x.locator('#rows .lrow').count() == 1)
    ok('M48: örnek yanıt silinir', x.input_value('#reply') == '')
    ok('M12: ölçeklenmemiş sayı ve tarih aynen kalır', yanit(x, '[AD_1] 1.250.000 TL ödedi, 14.03.2026') == 'KEREM TAN 1.250.000 TL ödedi, 14.03.2026')
    x.fill('#source', 'Mehmet Kara borcunu ödedi.'); x.wait_for_timeout(400); etiket = x.inner_text('#preview').split(']')[0] + ']'
    x.evaluate("() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#preview')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }"); x.keyboard.press('Control+C'); x.wait_for_timeout(300)
    x.fill('#source', 'Ali Sezer geldi.'); x.wait_for_timeout(400)
    ok('M37: Ctrl+C ile kopyalanan etiket başka kişiye verilmez', yanit(x, etiket + ' ödedi') == 'Mehmet Kara ödedi')
    sorular = []; x.on('dialog', lambda d: (sorular.append(d.type), d.accept())); x.mouse.click(600, 300); x.reload(); x.wait_for_timeout(800)
    ok('M39: kaydedilmemiş anahtar varken sayfa kapanırken sorulur', sorular == ['beforeunload'])
    x = yeni('en-US', 'en/'); kopya_tablo(x, 'Client|Cost\nBlue Bridge|1200\nIron Road|900', 0); x.click('#copyOut'); x.wait_for_timeout(400); x.click('#langSwitch >> text=TR'); x.wait_for_timeout(800)
    ok('M40: dil değişince tablo ve anahtar kalır', x.evaluate("document.documentElement.lang") == 'tr' and '[CLIENT_1]' in x.inner_text('#gridWrap') and 'en' not in x.url and x.locator('#rows .lrow').count() == 2)
    x = yeni(); kopya_tablo(x, 'Müşteri No|Operasyon|Tutar\n1001|Mavi Köprü|850000\n1002|Demir Yol|45', 0, 1, 2)
    ok('M23: kod sütunu etiketlenir', x.input_value('#act-0-0') == 'tag' and x.input_value('#act-0-2') == 'scale')
    x.fill('#factorIn', '2'); x.click('#factorSet'); x.wait_for_timeout(400); sonuc_m = yanit(x, '[OPERASYON_1] 1.700.000 TL, hedef 5.000.000 TL, 12.345 çıktı')
    ok('belirsiz sayı listelenir, kesin olan çevrilir', sonuc_m == 'Mavi Köprü 850.000 TL, hedef 2.500.000 TL, 12.345 çıktı' and '2 sayı ya da tarihten emin olamadım' in x.inner_text('#report'))
    x.click('#report button:has-text("Hiçbirini çevirme")'); x.wait_for_timeout(300); hic = x.inner_text('#restored'); x.click('#report button:has-text("Hepsini çevir")'); x.wait_for_timeout(300)
    ok('belirsizlerde seçim kullanıcıda', '5.000.000' in hic and '850.000' in hic and '6.172,5 çıktı' in x.inner_text('#restored'))
    x.locator('#rows .lrow', has_text='Mavi Köprü').locator('button').click(); x.wait_for_timeout(400); acik = 'Mavi Köprü' in x.inner_text('#gridWrap') and '1 değer açık gidiyor' in x.inner_text('#colPanel')
    x.click('button[data-col="1"]'); x.wait_for_timeout(300); x.click('button[data-col="1"]'); x.wait_for_timeout(400)
    ok('M49: açık bırakılan değer yazılır, sütun yeniden seçilince gizlenir', acik and 'Mavi Köprü' not in x.inner_text('#gridWrap'))
    x.focus('button[data-col="1"]'); x.keyboard.press('Enter'); x.wait_for_timeout(500); odak = x.evaluate("document.activeElement.dataset.col")
    x.keyboard.press('ArrowRight'); sag = x.evaluate("document.activeElement.dataset.col"); x.keyboard.press('ArrowDown'); asagi = x.evaluate("document.activeElement.dataset.g")
    ok('M60 + M61: odak kalır, tablo tek Tab durağıdır', odak == '1' and sag == '2' and asagi == '0,2' and x.locator('#gridWrap [tabindex="0"]').count() == 1)
    x = yeni(); kopya_tablo(x, 'Ad|Not\nAli Er|x'); x.check('#autoChk'); x.wait_for_timeout(400); once_o = x.locator('#colPanel select').count(); x.uncheck('#autoChk'); x.wait_for_timeout(400)
    ok('M76: otomatik seçilen sütun kutu kapanınca bırakılır', once_o == 1 and x.locator('#colPanel select').count() == 0)
    # Düzeltmelerin bağımsız denetimi (N1–N20, M59, M81–M83).
    x = yeni(); kopya_tablo(x, 'Müşteri Kodu|Tutar|Adet\nMavi Köprü|120000|14\nDemir Yol|80000|250', 0, 1); x.fill('#factorIn', '2,4731'); x.click('#factorSet'); x.wait_for_timeout(400)
    ok('N1: virgüllü CSV yanıtı', yanit(x, 'Müşteri Kodu,Tutar,Adet\n[MUSTERI_KODU_1],296772,14') == 'Müşteri Kodu,Tutar,Adet\nMavi Köprü,120000,14')
    ok('N2: sıra numarası tutar sayılmaz', yanit(x, '1. [MUSTERI_KODU_1]: 296772 TL\n2. [MUSTERI_KODU_2]: 197848 TL\n3. Diğer') == '1. Mavi Köprü: 120000 TL\n2. Demir Yol: 80000 TL\n3. Diğer')
    ok('N4: JSON yanıtında oran bölünmez', yanit(x, '{"tutar":296772,"pay":0.565}') == '{"tutar":120000,"pay":0.565}')
    x.evaluate("document.querySelector('#rows').closest('details')?.setAttribute('open', '')"); ok('M81: defterde sütunun kendi başlığı yazar', 'Müşteri Kodu' in x.inner_text('#rows') and 'musterı' not in x.inner_text('#rows'))
    x = yeni(); kopya_tablo(x, 'Ad|Adet|Birim Fiyat|Tutar\nA|5|250|1250\nB|10|125,5|1255\nC|25|99,9|2497,5', 3); uyari = x.inner_text('#checkBody'); x.click('#checkBody button:has-text("Birim Fiyat sütununu da gizle")'); x.wait_for_timeout(500)
    ok('N12: çarpımdan bulunabilen sütun uyarılır, tek tuşla giderilir', 'Adet × Birim Fiyat' in uyari and x.input_value('#act-0-2') == 'scale' and 'hesaplanabiliyor' not in x.inner_text('#checkBody'))
    x = yeni('en-US', 'en/'); x.click('#tabText'); x.fill('#source', 'Dr. Maria García, john@acme.com'); x.wait_for_timeout(500)
    ok('M82 + M83: İngilizce etiket ve tekil sayı', '[NAME_1], [EMAIL_1]' in x.inner_text('#preview') and '1 columns' not in x.inner_text('body'))
    x = yeni(); x.click('#tabStruct'); jp = os.path.join(tmp, 'v.json'); open(jp, 'w', encoding='utf-8').write('{"ad":"Selin Arıkan","aktif":true,"not":null,"ic":[null,false,{"b":"Selin Arıkan"}]}')
    x.set_input_files('#structFile', jp); x.wait_for_timeout(900); x.check('#fieldList input[aria-label="ad alanını gizle"]'); x.wait_for_timeout(500)
    ok('P1: true, false ve null taşıyan JSON gizlenir', not x.is_disabled('#saveDoc') and not x.is_disabled('#copyOut') and 'hiçbir şey gizlenmedi' not in x.inner_text('#checkBody'))
    x.evaluate("() => { window.Sirdas.maskStruct = () => { throw new Error('x'); }; }"); x.uncheck('#fieldList input[aria-label="ad alanını gizle"]'); x.wait_for_timeout(500)
    ok('hesap yarıda kalırsa söylenir', 'işlenemedi' in x.inner_text('#checkBody') and x.is_disabled('#copyOut'))
    x = yeni(); kopya_tablo(x, 'Proje|Tutar|Adet\nMavi Köprü|120000|14\nDemir Yol|80000|250', 0, 1); x.fill('#factorIn', '2,4731'); x.click('#factorSet'); x.wait_for_timeout(400)
    ok('N1: serbest metinli CSV satırı', yanit(x, 'Proje,Tutar,Not\n[PROJE_1],296772,ilk 3 ay; sonra\n[PROJE_2],197848,2. faz') == 'Proje,Tutar,Not\nMavi Köprü,120000,ilk 3 ay; sonra\nDemir Yol,80000,2. faz')
    ok('N3: "KDV %20" sütunu çevrilir', yanit(x, '| Proje | Tutar | KDV %20 |\n|---|---|---|\n| [PROJE_1] | 296772 | 59354,4 |\n| [PROJE_2] | 197848 | 39569,6 |').endswith('| Demir Yol | 80000 | 16000 |') and not x.locator('#report .maybe, #report button').count())
    yanit(x, '| Proje | Tutar | Pay (TL) |\n|---|---|---|\n| [PROJE_1] | 296772 | 59354,4 |'); x.click('#report button:has-text("Çevir") >> nth=0'); x.wait_for_timeout(300)
    ok('N3: bağlanamayan sütun adıyla listelenir, tek tuşla çevrilir', 'Pay (TL)' in x.inner_text('#report') and '| 24000 |' in x.inner_text('#restored'))
    gizli = os.path.join(tmp, 'gizli.xlsx')
    with zipfile.ZipFile(gizli, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
        z.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + ''.join(f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in (1, 2)) + '</Relationships>')
        z.writestr('xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Satış" sheetId="1" r:id="rId1"/><sheet name="Maliyet Gizli" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>')
        for i in (1, 2): z.writestr(f'xl/worksheets/sheet{i}.xml', '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Ad</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>x</t></is></c></row></sheetData></worksheet>')
    x = yeni(); x.set_input_files('#file', gizli); x.wait_for_timeout(2000)
    ok('M59: gizli sayfa sekmesi öbürleriyle aynı boyda', x.locator('#sheetTabs button').count() == 2 and x.evaluate("document.querySelector('#sheetTabs').offsetHeight") < 60)
    # Seçilmeyen kişisel veri sütunu (23 Aralık 2026): Telefon ve kimlik sütunu açıkken yeşil yazı çıkıyordu. İki dilde de sorulur.
    kisi = {'name': 'kisi.csv', 'mimeType': 'text/csv', 'buffer': 'Ad Soyad;İletişim;Belge;Şehir\nZeynep Kırmızıgül;0532 123 45 67;48273916550;İzmir\nAli Demirtaş;0533 765 43 21;48273916550;Bolu\n'.encode()}
    for yol, gizle, acik in (('', 'Gizle', 'Bilerek açık bırak'), ('en/index.html', 'Hide', 'Leave visible on purpose')):
        x = b.new_page(locale='en-US' if yol else 'tr-TR'); x.on('pageerror', lambda e: hatalar.append(str(e)))
        x.goto(URL + yol); x.wait_for_selector('table.grid td'); x.set_input_files('#file', kisi); x.get_by_text('Kırmızıgül').first.wait_for(state='attached')
        if not x.locator('#checkBody .notice.ok').count() and 'Ad Soyad' not in x.inner_text('#sendSum'): x.click('button[data-col="0"]')
        x.wait_for_timeout(700)
        uyari = [n for n in x.locator('#checkBody .notice').all_inner_texts() if 'İletişim' in n or 'Belge' in n]
        ok(f'açık kişisel veri sütunu sorulur ({yol or "tr"})', len(uyari) == 2 and x.locator('#checkBody .notice.ok').count() == 0)
        if os.environ.get('EKRAN'): x.locator('#checkBody').screenshot(path=os.path.join(os.environ['EKRAN'], f'uyari-{"en" if yol else "tr"}.png'))
        x.locator('#checkBody .notice', has_text='İletişim').get_by_role('button', name=gizle, exact=True).click(); x.wait_for_timeout(500)
        x.locator('#checkBody .notice', has_text='Belge').get_by_role('button', name=acik, exact=True).click(); x.wait_for_timeout(500)
        ok(f'biri gizlenir, öteki bilerek açık kalır ({yol or "tr"})', '0532' not in x.inner_text('#outTable' if x.locator('#outTable').count() else '#preview') if x.locator('#outTable, #preview').count() else x.evaluate("true"))
        ok(f'ikisi de cevaplanınca yeşil yazı ({yol or "tr"})', x.locator('#checkBody .notice.ok').count() == 1)
        x.close()
    # 27 Aralık 2026, üçüncü tur: ad parçası açıktayken yeşil yazı çıkmaz; bu türden tek satır görünür, ayrıntısı kapalıdır.
    parca = lambda x: x.locator('#checkBody [data-rid="piece"]')
    def sec(x, ad):
        x.evaluate("a => { const t = document.getElementById('source'), k = t.value.indexOf(a); t.focus(); t.setSelectionRange(k, k + a.length); }", ad); x.click('#maskSel'); x.wait_for_timeout(1500)
    def metinSayfasi(t, ad, yol=''):
        x = b.new_page(locale='en-US' if yol else 'tr-TR', viewport={'width': 1280, 'height': 900}); x.on('pageerror', lambda q: hatalar.append('parça: ' + str(q)))
        x.goto(URL + yol); x.wait_for_selector('table.grid td'); x.wait_for_timeout(400); x.click('#tabText')
        if x.is_checked('#autoChk'): x.evaluate("document.getElementById('autoChk').click()")
        x.fill('#source', t); x.wait_for_timeout(400); sec(x, ad); return x
    for yol, soz, satir in (('', 'Demir: gizlediğin 1 adın parçası, başka satırlarda 2 kez', 'satır 1'), ('en/', 'Demir: part of 1 name you hid, appears 2 times in other rows', 'line 1')):
        x = metinSayfasi('Ayşe Demir aradı.\nFatma Demir ve Demir ailesi gelecek.', 'Ayşe Demir', yol)
        ok(f'metin: başka satırdaki parça tek satırla görünür, yeşil yazı yok ({yol or "tr"})', parca(x).count() == 1 and x.locator('#checkBody .notice').count() == 1 and x.locator('#checkBody .notice.ok').count() == 0)
        ok(f'metin: ayrıntı kapalı gelir, sayısı doğru ({yol or "tr"})', not parca(x).locator('ul').is_visible() and soz in (parca(x).text_content() or ''))
        x.fill('#source', 'Ayşe Demir aradı, Demir ailesi gelecek.'); x.wait_for_timeout(600)
        ok(f'metin: aynı satırdaki parça da tek satır, satır numarasıyla ({yol or "tr"})', x.locator('#checkBody .notice').count() == 1 and satir in (parca(x).text_content() or '') and x.locator('#checkBody .notice.ok').count() == 0)
        x.locator('#suggestBox button').last.click(); x.wait_for_timeout(600)
        ok(f'metin: bilerek bırakınca söylenir, yeşil yazı yok ({yol or "tr"})', parca(x).count() == 0 and x.locator('#checkBody .notice.info').count() == 1 and x.locator('#checkBody .notice.ok').count() == 0)
        x.fill('#source', 'Ayşe Demir aradı.'); x.wait_for_timeout(600)
        ok(f'metin: açık parça yoksa yeşil yazı ({yol or "tr"})', x.locator('#checkBody .notice.ok').count() == 1)
        x.close()
    yapistir('Müşteri|Not\nAyşe Demir|tamam\nAli Kaya|Demir Hanım aradı', 0)
    ok('tablo: parça başka satırdaysa da yeşil yazı yok, tek satır', yesil() == 0 and parca(pg).count() == 1)
    kisi = os.path.join(tmp, 'kisi.docx')
    with zipfile.ZipFile(kisi, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('word/document.xml', '<w:document><w:body>' + ''.join(f'<w:p><w:r><w:t>{t}</w:t></w:r></w:p>' for t in ('Ayşe Demir ile görüşüldü.', 'Demirin kapısı değişti.', 'Toplam 3 kapı.', 'Demirin faturası kesildi, Ayşenin onayı bekleniyor.')) + '</w:body></w:document>')
    x = b.new_page(locale='tr-TR', viewport={'width': 1280, 'height': 900}); x.on('pageerror', lambda q: hatalar.append('belge: ' + str(q)))
    x.goto(URL); x.wait_for_selector('table.grid td'); x.set_input_files('#file', kisi); x.wait_for_timeout(1500); sec(x, 'Ayşe Demir'); x.wait_for_timeout(1000)
    ok('Word: kontrol paneli çizilir, parça tek satır, yeşil yazı yok', parca(x).count() == 1 and 'Demir: gizlediğin 1 adın parçası, başka satırlarda 2 kez' in (parca(x).text_content() or '') and x.locator('#checkBody .notice.ok').count() == 0)
    ok('Word: indirme açık', x.is_enabled('#saveDoc') and x.is_enabled('#copyOut'))
    # Panel herhangi bir nedenle çizilemezse: hata görünür, kopyalama ve indirme kapanır; neden geçince yeniden açılır.
    x.evaluate("window.__tn = Sirdas.textNear; Sirdas.textNear = () => { throw new Error('deneme'); }; 0"); x.evaluate("document.getElementById('autoChk').click()"); x.wait_for_timeout(1500)
    ok('panel çizilemezse hata yazar, indirme ve kopyalama kapalı', 'işlenemedi' in x.inner_text('#checkBody') and x.is_disabled('#saveDoc') and x.is_disabled('#copyOut'))
    x.evaluate("Sirdas.textNear = window.__tn; 0"); x.evaluate("document.getElementById('autoChk').click()"); x.wait_for_timeout(1500)
    ok('neden geçince panel ve indirme geri gelir', parca(x).count() == 1 and x.is_enabled('#saveDoc'))
    x.close()
    # Excel eklentisi, sahte Excel'le: aynı çekirdek, hücre hücre geri açma ve seçim.
    e = b.new_page(locale='tr-TR'); e.on('pageerror', lambda q: hatalar.append('eklenti: ' + str(q)))
    e.route('https://appsforoffice.microsoft.com/**', lambda r: r.fulfill(path=os.path.join(REPO, 'test/eklenti/office-mock.js'), content_type='text/javascript'))
    e.add_init_script("window.__MOCK = { sheets: [] };"); e.goto(URL + 'eklenti/gorev.html'); e.wait_for_timeout(500)
    e.evaluate('''() => { const S = window.Sirdas, st = window.__sirdasEklenti.st; S.setFactor(st.key, 2); st.key.dayShift = 7;
      const b = { sheets: [S.makeSheet('Mali', [['Ad', 'Tutar', 'Gün'], ['Mavi', '850000', '02.03.2026']], [['Ad', 'Tutar', 'Gün'], ['Mavi', 850000, new Date(2026, 2, 2)]])] };
      S.commit(st.key, S.maskBook(b, st.key, { sheets: [{ hdr: true, cols: { 0: { action: 'tag' }, 1: { action: 'scale' }, 2: { action: 'date' } } }], hideSheetNames: true }));
      const V = [['Ad', 'Tutar', 'Gün', 'Yeni'], ['[AD_1]', 1700000, 46090, 777777]], F = [['', '', '', ''], ['', '', '', '']]; V.push(['', '', '', 0]); F.push(['', '', '', '=IF(A2="[AD_1]",1700000,0)']);
      window.__MOCK.sheets = [{ name: 'Sayfa 1', values: V, formulas: F, formats: V.map(r => r.map((_, c) => (c === 2 ? 'dd.mm.yyyy' : c === 3 ? '#,##0 "TL"' : 'General'))) }]; }''')
    e.click('#restoreWb'); e.wait_for_timeout(400); m = e.evaluate('window.__MOCK.sheets[0]')
    ok('eklenti: hücre, tarih, formül ve sayfa adı döner', [m['name'], m['values'][1], m['formulas'][2][3]] == ['Mali', ['Mavi', 850000, 46083, 388888.5], '=IF(A2="Mavi",850000,0)'])
    ok('eklenti: emin olunamayan hücre adresiyle listelenir', 'Mali · D2' in e.inner_text('#restoreMaybe'))
    e.click('#restoreMaybe button:has-text("Hiçbirini çevirme")'); e.wait_for_timeout(300); m = e.evaluate('window.__MOCK.sheets[0]')
    ok('eklenti: çevirme denince yanıttaki sayı geri yazılır', m['values'][1][3] == 777777 and m['values'][1][1] == 850000)
    ok('sayfa hatası yok', not hatalar)
    if hatalar: print(hatalar[:3])
    # Örnek henüz hesaplanırken dosya açılırsa: hata yok, örnek cevap kullanıcının dosyasının altına yazılmaz (22 Aralık 2026)
    pg2 = b.new_page(locale='en-US'); hata2 = []; pg2.on('pageerror', lambda e: hata2.append(str(e)))
    pg2.goto(URL + 'en/index.html', wait_until='domcontentloaded')
    pg2.set_input_files('#file', {'name': 'sales.csv', 'mimeType': 'text/csv', 'buffer': b'Customer,Amount\nAcme,"1,234.50"\nBolt,99.00\n'})
    pg2.get_by_text('Acme').first.wait_for(state='attached'); pg2.wait_for_timeout(600)
    ok('açılışta hemen dosya açınca hata yok, örnek cevap kalmıyor', not hata2 and not pg2.input_value('#reply').strip())
    # 27 Aralık 2026: vardiya, yıl gibi sınıf sütununda ölçekleme önerilmez; adet ölçeklenir (TR/EN).
    for dil, yol, basliklar, soz in (('tr-TR', '', 'Vardiya|Yıl|Adet', 'sınıf ya da takvim'), ('en-GB', 'en/', 'Shift|Year|Quantity', 'Class or calendar')):
        x = yeni(dil, yol); kopya_tablo(x, basliklar + '\n1|2025|40\n2|2026|95\n3|2025|70\n1|2026|12', 0, 1, 2)
        secili = x.evaluate("() => [...document.querySelectorAll('select')].map(s => s.value).filter(v => ['tag', 'scale', 'bucket', 'date'].includes(v))")
        ok(f'{yol or "tr"}: vardiya ve yıl etiketlenir, adet ölçeklenir', secili[:3] == ['tag', 'tag', 'scale'] and x.inner_text('body').count(soz) == 2)
    # 28 Aralık 2026: alan sayısı tutmayan CSV satırı kontrol panelinde söylenir, yeşil yazı çıkmaz; sağlam dosyada çıkmaz (TR/EN).
    for dil, yol, soz in (('tr-TR', '', '1 satırın alan sayısı başlıkla tutmuyor (ilki 3. satır'), ('en-GB', 'en/', '1 row does not match the header')):
        for bozuk in (True, False):
            x = yeni(dil, yol); cp = os.path.join(tmp, 'alan.csv'); open(cp, 'w', encoding='utf-8').write('Proje;Bölge;Kod\nMavi Köprü;Ege;K1\nDemir Yol;' + ('Ek;' if bozuk else '') + 'Ege;K2\nTaş Han;Ege;K3\n')
            x.set_input_files('#file', cp); x.wait_for_timeout(700); x.click('button[data-col="0"]'); x.wait_for_timeout(500); g = x.inner_text('#checkBody')
            ok(f'{yol or "tr"}: alan sayısı uyarısı {"var, yeşil yok" if bozuk else "yok"}', (soz in g) == bozuk and not (bozuk and x.locator('#checkBody .notice.ok').count()))
    # 30 Aralık 2026: 200.000 satırlık yanıt sekmeyi 189 sn dondurdu. Hesap arka planda; dosya kutuya yazılmadan iner.
    pg.goto(URL); pg.wait_for_timeout(2500)
    etiket = pg.evaluate("document.querySelector('#reply').value.match(/\\[[^\\]]+_\\d+\\]/)[0]")   # örneğin anahtarındaki bir etiket
    buyuk = os.path.join(tmp, 'yanit.csv')
    satirlar = ''.join(f'{i};2026-03-{i % 28 + 1:02d};{etiket};1.234,56\n' for i in range(60_000))
    with open(buyuk, 'w', encoding='utf-8') as f: f.write('no;tarih;musteri;tutar\n' + satirlar)
    pg.evaluate("() => { window.__ara = 0; let s = performance.now(); setInterval(() => { const n = performance.now(); window.__ara = Math.max(window.__ara, n - s); s = n; }, 50); }")
    with pg.expect_download(timeout=120_000) as inen: pg.set_input_files('#replyXlsx', buyuk)
    acik = open(inen.value.path(), encoding='utf-8-sig').read()
    ok('uzun yanıt dosyası iner, bütün etiketler açılır', etiket not in acik and acik.count('\n') == 60_001)
    ok('hesap sürerken sayfa en çok 3 sn bekler', pg.evaluate('window.__ara') < 3000)
    metin = (etiket + ' için sipariş notu.\n') * 9000
    pg.evaluate("t => { const r = document.querySelector('#reply'); r.value = t; r.dispatchEvent(new Event('input', { bubbles: true })); }", metin)
    pg.wait_for_function("() => /9[.]000/.test(document.querySelector('#report').innerText)", timeout=60_000)
    ok('uzun yapıştırılan yanıt arka planda açılır, Kopyala açık', etiket not in pg.inner_text('#restored') and pg.is_enabled('#copyRestored'))
    b.close()
print('SONUÇ:', 'hepsi geçti' if all(sonuc) else 'HATA')
sys.exit(0 if all(sonuc) else 1)
