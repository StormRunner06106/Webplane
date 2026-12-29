"""Run the standalone release in an offline, cross-origin HTML game embed."""

import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


STORE = 'https://store.test/skystrike'
GAME = 'https://assets.test/game/index.html'
HTML = (Path(__file__).resolve().parents[1] / 'index.html').read_bytes()
HOST = f"""<!doctype html>
<style>
  body {{ margin: 0 }}
  iframe {{ display: block; border: 0; width: 100vw; height: calc(100vh - 32px) }}
</style>
<iframe src="{GAME}" sandbox="allow-scripts allow-same-origin" allowfullscreen></iframe>
<button>Outside game</button>"""


def check(browser, touch):
    width, height = (390, 844) if touch else (960, 572)
    page = browser.new_page(
        offline=True, has_touch=touch, viewport={'width': width, 'height': height}
    )
    unexpected, errors = [], []

    def serve(route):
        url = route.request.url
        if url in (STORE, GAME):
            route.fulfill(content_type='text/html; charset=utf-8', body=HOST if url == STORE else HTML)
        else:
            unexpected.append(url)
            route.abort()

    page.context.route('**/*', serve)
    page.context.route_web_socket('**/*', lambda socket: unexpected.append(socket.url))
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.goto(STORE)
        game = page.frame_locator('iframe')
        expect(game.locator('#versions')).to_be_visible()
        game.locator('#waves').click()
        game.locator('#classic').click()
        expect(game.locator('#runway')).to_contain_text('Carrier')
        expect(game.locator('#speed')).to_have_text('0')
        expect(game.locator('.marker')).to_have_count(0)
        expect(game.locator('#link')).to_be_hidden()
        expect(game.locator('#view')).to_have_css('height', f'{height - 32}px')
        if touch:
            expect(game.locator('#launch-help')).to_contain_text('Boost')
            game.locator('#boost').tap()
            page.set_viewport_size({'width': 844, 'height': 390})
            expect(game.locator('#view')).to_have_css('width', '844px')
            expect(game.locator('#view')).to_have_css('height', '358px')
            game.locator('#pause').tap()
            game.locator('#restart').tap()
            page.set_viewport_size({'width': 1080, 'height': 1652})
            expect(game.locator('#view')).to_have_css('height', '1620px')
            game.locator('#modern').tap()
            expect(game.locator('#radar')).to_be_visible()
            for upper, lower in [('.mission', '#health'), ('#pause', '#radar')]:
                panel = game.locator(upper).bounding_box()
                gauge = game.locator(lower).bounding_box()
                assert gauge['y'] >= panel['y'] + panel['height'] + 6, f'{lower} crowds {upper}'
        else:
            game.locator('#view').click()
            page.keyboard.down('ArrowDown')
            page.keyboard.down('w')
            expect(game.locator('.marker')).to_have_count(3, timeout=25_000)
            page.keyboard.up('ArrowDown')
            page.keyboard.up('w')
            # Losing keyboard focus to the host must pause an active flight.
            page.get_by_role('button', name='Outside game').click()
            expect(game.locator('#overlay')).to_be_visible()
            game.locator('#resume').click()
            expect(game.locator('#overlay')).to_be_hidden()
            page.keyboard.press('p')
            game.locator('#restart').click()
            game.locator('#classic').click()
        expect(game.locator('#overlay')).to_be_hidden()
        expect(game.locator('#score')).to_have_text('000000')
    finally:
        page.close()
        assert not unexpected, unexpected
        assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH'), args=['--enable-unsafe-swiftshader']
        )
        check(browser, touch=False)
        check(browser, touch=True)
        browser.close()
        print('Embedded keyboard, focus, touch, resize and network isolation passed.')
