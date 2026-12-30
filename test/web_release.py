"""Exercise the deployed layout, GPU textures and the uncached fallback on loopback."""

from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect
from webgl import launch_browser, report_renderer

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def serve(folder, compressed=False):
    class Files(SimpleHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, *args):
            pass

        def end_headers(self):
            self.send_header('Cache-Control', 'max-age=600')
            if compressed and self.path.split('?')[0].endswith(('.html', '.css', '.js')):
                self.send_header('Content-Encoding', 'gzip')
            super().end_headers()

    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Files, directory=str(folder))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/'
        finally:
            server.shutdown()
            thread.join()


def exercise(browser, url):
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.add_init_script("""
      window.uploads = 0
      window.hits = 0
      const api = WebGL2RenderingContext.prototype
      for (const name of ['compressedTexImage2D','compressedTexSubImage2D']) {
        const upload = api[name]
        api[name] = function (...args) {
          if (args.includes(36283)) uploads++
          return upload.apply(this,args)
        }
      }
      const match = Cache.prototype.match
      Cache.prototype.match = async function (...args) {
        const found = await match.apply(this,args)
        if (found) hits++
        return found
      }
      if (location.search.includes('fallback')) {
        Object.defineProperty(window,'caches',{value:undefined})
        const get = api.getExtension
        api.getExtension = function (name) {
          return name === 'EXT_texture_compression_rgtc' ? null : get.call(this,name)
        }
      }
    """)
    for mode in ('cold', 'warm', 'fallback', 'missing'):
        if mode == 'missing':
            page.route('**/aircraft-*.bin', lambda route: route.fulfill(status=200, body=b'bad pack'))
        page.goto(url + '?mode=single&load=' + mode)
        expect(page.locator('#versions')).to_be_visible()
        supported, uploads, hits = page.evaluate("""() => [
          !!document.querySelector('#view').getContext('webgl2').getExtension('EXT_texture_compression_rgtc'),
          window.uploads, window.hits
        ]""")
        if mode == 'cold':
            report_renderer(page)
        # The menu renders both fighters. Each escort flight adds one bomber
        # mip chain, while opposing fighters reuse the same markings.
        levels = 11 if supported and mode != 'missing' else 0
        assert uploads == 2 * levels, (mode, uploads)
        assert hits == int(mode in ('warm', 'missing')), (mode, hits)
        page.click('#modern')
        expect(page.locator('#hud')).to_be_visible()
        page.wait_for_function('n => window.uploads === n', arg=3 * levels)
        page.keyboard.press('Escape')
        page.click('#restart')
        page.click('#classic')
        expect(page.locator('#hud')).to_be_visible()
        page.wait_for_function('n => window.uploads === n', arg=4 * levels)
        assert not errors, errors
        print(mode, 'BC4 uploads', page.evaluate('window.uploads'), 'cache hits', hits)
    page.close()


if __name__ == '__main__':
    with serve(ROOT / 'dist') as host, sync_playwright() as pw:
        browser = launch_browser(pw)
        exercise(browser, host + 'web/')
        browser.close()
