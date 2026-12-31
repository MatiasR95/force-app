"""Exports the printed pieces and the link preview. Needs the dev server running.

    py docs/reglamento/exportar.py [http://localhost:5173]
"""
import pathlib
import sys

from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
aca = pathlib.Path(__file__).parent
publico = aca.parent.parent / 'public' / 'reglamento'

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    for pieza, (w, h) in {'cartel': (794, 1123), 'stickers': (794, 1123), 'og': (1200, 630)}.items():
        pg = b.new_page(viewport={'width': w, 'height': h})
        pg.on('pageerror', lambda e: print('ERROR', e))
        pg.goto(f'{base}/docs/reglamento/impresos.html?pieza={pieza}')
        pg.wait_for_function("document.title === 'listo'", timeout=60000)
        if pieza == 'og':
            pg.screenshot(path=str(publico / 'og.jpg'), type='jpeg', quality=88)
        else:
            pg.pdf(path=str(aca / f'{pieza}-a4.pdf'), print_background=True, prefer_css_page_size=True)
        pg.close()
        print(pieza, 'ok')
    b.close()
