"""Excel eklentisi: her çalışma kitabının kendi bölmesi vardır. Bir bölmede maskelenen kitap öteki bölmede geri açılır.
Gerçek Excel denemesinde (23 Aralık 2026) ikinci bölmede anahtar yoktu; eski deneme iki kitabı tek bölmede açtığı için
bunu göstermiyordu.
Çalıştırma: python3 test/eklenti/iki_bolme_test.py [chrome-yolu]   (gerekenler: pip install playwright)"""
import functools, http.server, json, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CHROME = sys.argv[1] if len(sys.argv) > 1 else None

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=REPO))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_address[1]}/eklenti/gorev.html'
MODEL = '''b64 => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), wb = XLSX.read(bin, { type: 'array', cellNF: true });
  return wb.SheetNames.map(n => { const ws = wb.Sheets[n], rg = XLSX.utils.decode_range(ws['!ref']), V = [], F = [], N = [];
    for (let r = 0; r <= rg.e.r; r++) { V[r] = []; F[r] = []; N[r] = []; for (let c = 0; c <= rg.e.c; c++) { const x = ws[XLSX.utils.encode_cell({ r, c })]; V[r][c] = x ? x.v : ''; F[r][c] = ''; N[r][c] = x && x.z ? x.z : 'General'; } }
    return { name: n, values: V, formulas: F, formats: N }; }); }'''
SATIR = [['Mahalle', 'Tutar']] + [[f'Mahalle {i % 7}', 100.5 + i * 13] for i in range(40)]
sonuc = []
def ok(ad, kosul, ek=''): sonuc.append(bool(kosul)); print('✓' if kosul else '✗', ad, ek)

with sync_playwright() as p:
    b = p.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
    ctx = b.new_context(viewport={'width': 360, 'height': 900}, bypass_csp=True)   # wait_for_function eval ister
    ctx.route('https://appsforoffice.microsoft.com/**', lambda r: r.fulfill(path=os.path.join(REPO, 'test/eklenti/office-mock.js'), content_type='text/javascript'))
    hatalar = []
    def bolme(sheets, dosya='[]'):
        pg = ctx.new_page(); pg.on('pageerror', lambda e: hatalar.append(str(e)))
        pg.add_init_script(f'window.__MOCK = {{ sheets: {json.dumps(sheets)}, file: new Uint8Array({dosya}) }};')
        pg.goto(URL); pg.wait_for_function("document.getElementById('mask').onclick !== null"); return pg

    bos = ctx.new_page(); bos.goto(URL); bos.wait_for_function("typeof XLSX === 'object'")
    b64 = bos.evaluate("rows => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Faturalar'); return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }); }", SATIR)
    model = bos.evaluate(MODEL, b64); dosya = bos.evaluate("b => JSON.stringify([...atob(b)].map(c => c.charCodeAt(0)))", b64); bos.close()

    ilk = bolme(model, dosya)
    for sutun, islem in ((0, 'tag'), (1, 'scale')):
        ilk.select_option('#newAct', islem)
        ilk.evaluate("c => { window.__sel = { sheet: 'Faturalar', r0: 0, c0: c, rows: 1048576, cols: 1 }; }", sutun)
        ilk.click('#addSel'); ilk.wait_for_function("n => window.__sirdasEklenti.st.rules.length === n", arg=sutun + 1)
    ilk.click('#mask'); ilk.wait_for_function("window.__created || document.querySelector('#check .notice button')", timeout=30000)
    if not ilk.evaluate("!!window.__created"):
        ilk.locator('#check .notice button').last.click(); ilk.wait_for_function("window.__created", timeout=30000)
    maskeli = ilk.evaluate(MODEL, ilk.evaluate("window.__created"))
    ok('maskeli kopyada gerçek ad yok', 'Mahalle 3' not in json.dumps(maskeli, ensure_ascii=False))

    # Yanıt kitabı yeni bir bölmede açılır; anahtar öteki açık bölmeden gelir.
    yanit = bolme(maskeli)
    yanit.click('#restoreWb'); yanit.wait_for_function("document.getElementById('restoreStatus').textContent", timeout=15000)
    geri = yanit.evaluate("window.__MOCK.sheets[0].values")
    fark = [(a, g) for a, g in zip(SATIR, geri) if a[0] != g[0] or (isinstance(a[1], float) and abs(a[1] - g[1]) > 0.005)]
    ok('ikinci bölmede geri açıldı, bütün hücreler aynı', len(geri) == len(SATIR) and not fark, str(fark[:2]))
    ok('anahtar diske yazılmadı', yanit.evaluate("!Object.keys(localStorage).some(k => k.includes('anahtar'))"))

    # "Yeni oturum": eski anahtar kendiliğinden geri gelmez, durum açıkça söylenir.
    yanit.click('#t_key'); yanit.click('#keyReset'); yanit.click('#restoreWb'); yanit.wait_for_timeout(1500)
    ok('yeni oturumda eski anahtar geri gelmez', yanit.evaluate("Object.keys(window.__sirdasEklenti.st.key.entries).length") == 0)
    ok('anahtarsız bölme ne yapılacağını söyler', 'anahtar yok' in yanit.inner_text('#restoreStatus'), yanit.inner_text('#restoreStatus')[:60])
    # Yalnız Mahalle gizlenince İlçe yarı gizli kalır: kopyadan önce sorulur (23 Aralık 2026, gerçek askıda fatura verisi).
    ILCE = [['İlçe', 'Mahalle'], ['KARABAĞLAR', 'YEŞİLLİK'], ['BUCA', 'ŞİRİNYER'], ['KONAK', 'KARABAĞLAR']]
    for dugme, beklenen in (('tamamını açık bırak', lambda s: s == [x[0] for x in ILCE[1:]]), ('tamamını gizle', lambda s: all(str(x).startswith('[') for x in s))):
        pg = ctx.new_page(); pg.goto(URL); pg.wait_for_function("typeof XLSX === 'object'")
        k = pg.evaluate("rows => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'F'); return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }); }", ILCE)
        m, d = pg.evaluate(MODEL, k), pg.evaluate("b => JSON.stringify([...atob(b)].map(c => c.charCodeAt(0)))", k); pg.close()
        pg = bolme(m, d); pg.select_option('#newAct', 'tag')
        pg.evaluate("window.__sel = { sheet: 'F', r0: 0, c0: 1, rows: 1048576, cols: 1 }"); pg.click('#addSel'); pg.wait_for_function("window.__sirdasEklenti.st.rules.length === 1")
        pg.click('#mask'); pg.wait_for_selector('#check .notice button', timeout=30000)
        ok('yarı gizli sütun kopyadan önce sorulur', 'yarı gizli' in pg.inner_text('#check') and not pg.evaluate("!!window.__created"))
        pg.locator('#check button', has_text=dugme).click(); pg.wait_for_function("window.__created", timeout=30000)
        v = [x[0] for x in pg.evaluate(MODEL, pg.evaluate("window.__created"))[0]['values'][1:]]
        ok('İlçe: ' + dugme, beklenen(v), str(v))
        if 'açık' in dugme:
            ok('açık bırakma kararı bölmede görünür', 'bütünüyle açık' in pg.inner_text('#rules'))
            pg.evaluate("window.__created = null"); pg.locator('#rules button', has_text='Geri al').click(); pg.click('#mask'); pg.wait_for_selector('#check .notice button', timeout=30000)
            ok('geri alınca yeniden sorulur', 'yarı gizli' in pg.inner_text('#check') and not pg.evaluate("!!window.__created"))
    # Seçilmeyen telefon sütunu kopyadan önce sorulur (23 Aralık 2026).
    TELEFON = [['Ad Soyad', 'İletişim'], ['Zeynep Kırmızıgül', '0532 123 45 67'], ['Ali Demirtaş', '0533 765 43 21']]
    pg = ctx.new_page(); pg.goto(URL); pg.wait_for_function("typeof XLSX === 'object'")
    k = pg.evaluate("rows => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'F'); return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }); }", TELEFON)
    m, d = pg.evaluate(MODEL, k), pg.evaluate("b => JSON.stringify([...atob(b)].map(c => c.charCodeAt(0)))", k); pg.close(); pg = bolme(m, d)
    pg.select_option('#newAct', 'tag'); pg.evaluate("window.__sel = { sheet: 'F', r0: 0, c0: 0, rows: 1048576, cols: 1 }"); pg.click('#addSel'); pg.wait_for_function("window.__sirdasEklenti.st.rules.length === 1")
    pg.click('#mask'); pg.wait_for_selector('#check .notice button', timeout=30000)
    ok('seçilmeyen telefon sütunu kopyadan önce sorulur', 'İletişim' in pg.inner_text('#check') and not pg.evaluate("!!window.__created"))
    pg.locator('#check button', has_text='tamamını gizle').click(); pg.wait_for_function("window.__created", timeout=30000)
    v = [x[1] for x in pg.evaluate(MODEL, pg.evaluate("window.__created"))[0]['values'][1:]]; ok('telefon sütunu gizlendi', all(str(x).startswith('[') for x in v), str(v))
    # Excel'e yazılan metin elle girilmiş sayılır: "0012" 12'ye dönmemeli (taklit gerçek Excel gibi çevirir). Dokunulmayan metin sütunu da.
    KOD = [['Fatura', 'Kod', 'Not'], ['573744', '0012', '1-2'], ['573745', '85049g', 'TRUE'], ['573746', '85049G', '007'], ['573747', 'AB ', '=metin']]
    pg = ctx.new_page(); pg.goto(URL); pg.wait_for_function("typeof XLSX === 'object'")
    k = pg.evaluate("rows => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'F'); return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }); }", KOD)
    m, d = pg.evaluate(MODEL, k), pg.evaluate("b => JSON.stringify([...atob(b)].map(c => c.charCodeAt(0)))", k); pg.close(); pg = bolme(m, d)
    for i in (0, 1):
        pg.select_option('#newAct', 'tag'); pg.evaluate("c => { window.__sel = { sheet: 'F', r0: 0, c0: c, rows: 1048576, cols: 1 } }", i); pg.click('#addSel'); pg.wait_for_function("n => window.__sirdasEklenti.st.rules.length === n", arg=i + 1)
    pg.click('#mask'); pg.wait_for_function("window.__created || document.querySelector('#check .notice button')", timeout=30000)
    if not pg.evaluate("!!window.__created"): pg.locator('#check .notice button').last.click(); pg.wait_for_function("window.__created", timeout=30000)
    pg.evaluate("s => { window.__MOCK.sheets = s; }", pg.evaluate(MODEL, pg.evaluate("window.__created"))); pg.click('#restoreWb'); pg.wait_for_function("document.getElementById('restoreStatus').textContent", timeout=15000)
    v = pg.evaluate("window.__MOCK.sheets[0].values"); ok('metin kodlar metin kalır (baştaki sıfır, tarih gibi görünen, TRUE)', v == KOD, str(v))
    ok('sayfa hatası yok', not hatalar, str(hatalar[:2]))
    # Vardiya sütunu ölçeklenmek istenince değerine bakılıp söylenir; aynı başlık altında adet varsa ve ölçü sütununda söylenmez (27 Aralık 2026).
    for ad, degerler, beklenen in (('Vardiya', [1, 2, 3], True), ('Vardiya', [412, 388, 401], False), ('Yıl', [2024, 2025, 2026], True), ('Adet', [1, 2, 3], False)):
        V = [[ad]] + [[d] for d in degerler]
        pg = bolme([{'name': 'V', 'values': V, 'formulas': [[''] for _ in V], 'formats': [['General'] for _ in V]}]); pg.select_option('#newAct', 'scale')
        pg.evaluate("window.__sel = { sheet: 'V', r0: 0, c0: 0, rows: 1048576, cols: 1 }"); pg.click('#addSel'); pg.wait_for_function("window.__sirdasEklenti.st.rules.length === 1 && document.getElementById('maskStatus').textContent")
        durum = pg.inner_text('#maskStatus'); ok(f'{ad} {degerler}: sınıf uyarısı {"var" if beklenen else "yok"}', ('sınıfa benziyor' in durum) == beklenen and 'koda dönüşebilir' not in durum, durum[:90]); pg.close()
    ok('sınıf uyarısında sayfa hatası yok', not hatalar, str(hatalar[:2]))
    b.close()
sys.exit(0 if all(sonuc) else 1)
