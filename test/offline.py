"""Run the portable release in Chromium with all network access disabled."""

import os
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


GAME = (Path(__file__).resolve().parents[1] / 'index.html').as_uri()


@contextmanager
def hold(page, key):
    page.keyboard.down(key)
    try:
        yield
    finally:
        page.keyboard.up(key)


def ready(page):
    expect(page.locator('#overlay')).to_be_hidden()
    expect(page.locator('#versions')).to_be_hidden()
    expect(page.locator('#hud')).to_be_visible()
    expect(page.locator('#radar')).to_be_hidden()
    expect(page.locator('#speed')).to_have_text('0')
    expect(page.locator('#alt')).to_have_text('16')
    expect(page.locator('#runway')).to_contain_text('Carrier 03')
    expect(page.locator('#score')).to_have_text('000000')
    expect(page.locator('#health')).to_have_attribute('aria-valuenow', '100')
    expect(page.locator('#gun-status')).to_have_text('100')
    expect(page.locator('#count')).to_have_text('0 / 5')
    expect(page.locator('.marker')).to_have_count(0)


def restart(page):
    page.locator('#pause').click()
    page.locator('#restart').click()
    page.locator('#classic').click()
    ready(page)


def jet_ready(page):
    expect(page.locator('#versions')).to_be_hidden()
    expect(page.locator('#radar')).to_be_visible()
    expect(page.locator('#speed')).to_have_text('0')
    expect(page.locator('#runway')).to_contain_text('Carrier 03')
    expect(page.locator('.marker')).to_have_count(0)
    expect(page.locator('#gun-status')).to_have_text('100')
    expect(page.locator('#missile-status')).to_have_text('Ready')
    expect(page.locator('#interceptor-status')).to_have_text('Ready')
    expect(page.locator('#warning')).to_be_hidden()


def takeoff(page, enemies=3):
    with hold(page, 'ArrowDown'), hold(page, 'w'):
        page.wait_for_function("Number(document.querySelector('#alt').textContent) > 17")
    expect(page.locator('.marker')).to_have_count(enemies)
    expect(page.locator('#launch')).to_be_hidden(timeout=45_000)
    expect(page.locator('#land')).to_be_visible()


def keyboard(page):
    takeoff(page)
    expect(page.locator('#aim.locked')).to_be_visible(timeout=90_000)
    with hold(page, 'Space'):
        page.wait_for_function("Number(document.querySelector('#gun-status').textContent) < 97")
    assert page.workers, 'Expected active enemy pilots during combat'
    page.keyboard.press('Escape')
    expect(page.locator('#overlay')).to_be_visible()
    page.locator('#resume').click()
    expect(page.locator('#overlay')).to_be_hidden()
    restart(page)
    page.keyboard.press('c')
    expect(page.locator('#camera')).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#aim .sight-frame')).to_be_visible()
    takeoff(page)
    expect(page.locator('#aim .sight-frame')).to_be_visible()

    for key, label in [('a', 'Left view'), ('d', 'Right view')]:
        with hold(page, key):
            expect(page.locator('#look')).to_be_visible()
            expect(page.locator('#look')).to_have_text(label)
            expect(page.locator('#aim')).to_have_css('display', 'none')
            expect(page.locator('#strip')).to_have_attribute('aria-label', 'Heading 0°')
        expect(page.locator('#aim')).to_be_visible()
        expect(page.locator('#look')).to_be_hidden()
    expect(page.locator('#camera')).to_have_attribute('aria-pressed', 'true')
    page.keyboard.press('c')
    expect(page.locator('#camera')).to_have_attribute('aria-pressed', 'false')

    with hold(page, 'w'):
        page.wait_for_function("Number(document.querySelector('#speed').textContent) > 85")
    with hold(page, 's'):
        page.wait_for_function("Number(document.querySelector('#speed').textContent) < 65")
    # A continuous pull must come back down on the far side of the loop.
    with hold(page, 'ArrowDown'):
        page.wait_for_function("Number(document.querySelector('#alt').textContent) > 125")
        page.wait_for_function("Number(document.querySelector('#alt').textContent) < 100")
    restart(page)
    takeoff(page)
    with hold(page, 'ArrowRight'):
        page.wait_for_function("parseInt(document.querySelector('#strip').getAttribute('aria-description').split(' ')[1]) >= 35")
        expect(page.locator('#strip')).to_have_attribute('aria-label', 'Heading 0°')
    with hold(page, 'ArrowDown'):
        page.wait_for_function("parseInt(document.querySelector('#strip').getAttribute('aria-label').split(' ')[1]) > 10")
    restart(page)
    takeoff(page)
    with hold(page, 'ArrowUp'):
        page.wait_for_function("Number(document.querySelector('#alt').textContent) < 46")
    page.keyboard.press('Escape')
    page.locator('#restart').click()
    expect(page.locator('#versions')).to_be_visible()
    page.keyboard.press('2')
    jet_ready(page)
    takeoff(page)
    expect(page.locator('.marker.tracking')).to_have_count(1, timeout=45_000)
    page.keyboard.press('Space')
    expect(page.locator('#missile-status')).not_to_have_text('Ready')
    page.keyboard.press('Shift')
    expect(page.locator('#gun-status')).not_to_have_text('100')
    expect(page.locator('#warning')).to_be_visible(timeout=60_000)
    page.keyboard.press('Control')
    expect(page.locator('#interceptor-status')).not_to_have_text('Ready')
    expect(page.locator('#warning')).to_be_hidden()
    expect(page.locator('#message')).to_have_text('Missile intercepted')
    expect(page.locator('#health-value')).to_have_text('100%')
    # Defend against follow-up missiles on the way to the airfield.
    # The plane should still settle by hand without pressing L.
    with hold(page, 'Control'):
        expect(page.locator('#launch-help')).to_have_text('Slow to 73 m/s', timeout=60_000)
        with hold(page, 's'):
            page.wait_for_function("Number(document.querySelector('#speed').textContent) <= 60")
        expect(page.locator('#land-text')).to_have_text('Assist')
        expect(page.locator('#launch-help')).to_contain_text('Hold level')
        expect(page.locator('#runway')).to_contain_text('Airstrip · Landed', timeout=150_000)
    expect(page.locator('#speed')).to_have_text('0', timeout=45_000)
    page.keyboard.press('Escape')
    page.locator('#restart').click()
    page.keyboard.press('2')
    takeoff(page)
    expect(page.locator('#warning')).to_be_visible(timeout=60_000)
    # Wait for the missile to close, then break upward above the valley walls.
    page.wait_for_function("parseInt(document.querySelector('#threat-range').textContent, 10) <= 475")
    with hold(page, 'ArrowDown'):
        expect(page.locator('#message')).to_have_text('Missile evaded', timeout=20_000)
    expect(page.locator('#health-value')).to_have_text('100%')
    expect(page.locator('#interceptor-status')).to_have_text('Ready')
    # Another pilot can launch before the first missile has lost its lock.
    # Confirm it is a new distant threat and intercept it before expecting all clear.
    if page.locator('#warning').is_visible():
        expect(page.locator('#threat-title')).to_have_text('Missile')
        assert int(page.locator('#threat-range').text_content().split()[0]) > 600
        page.keyboard.press('Control')
        expect(page.locator('#interceptor-status')).not_to_have_text('Ready')
    expect(page.locator('#warning')).to_be_hidden(timeout=20_000)
    page.keyboard.press('Escape')
    page.locator('#restart').click()
    page.keyboard.press('1')
    ready(page)


def check_slide(page, direction):
    bank = f'Bank {16 * direction}°'
    expect(page.locator('#strip')).to_have_attribute('aria-description', bank)
    # Keep the control down through the old automatic leveling point.
    page.evaluate("""async () => {
        for (let i = 0; i < 16; i++) await new Promise(requestAnimationFrame)
    }""")
    assert page.locator('#strip').get_attribute('aria-description') == bank
    expect(page.locator('#strip')).to_have_attribute('aria-label', 'Heading 0°')


def touch(page):
    session = page.context.new_cdp_session(page)

    def point(selector, vertical, horizontal, finger):
        button = page.locator(selector)
        expect(button).to_be_visible()
        box = button.bounding_box()
        return {'x': box['x'] + box['width'] * horizontal, 'y': box['y'] + box['height'] * vertical, 'id': finger}

    def press(selector, condition, vertical=0.5, horizontal=0.5, boost=False):
        points = [point(selector, vertical, horizontal, 0)]
        if boost:
            points.append(point('#boost', 0.5, 0.5, 1))
        session.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': points})
        try:
            if callable(condition):
                condition()
            else:
                page.wait_for_function(condition)
        finally:
            session.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

    def launch():
        press('#stick', "Number(document.querySelector('#alt').textContent) > 17", vertical=0.8, boost=True)
        expect(page.locator('#launch')).to_be_hidden(timeout=45_000)
        expect(page.locator('#land')).to_be_visible()

    page.locator('#camera').tap()
    expect(page.locator('#camera')).to_have_attribute('aria-pressed', 'true')
    launch()
    page.locator('#bomb').tap()
    expect(page.locator('#bomb-feed')).to_be_visible()
    for selector, direction in [('#slide-left', -1), ('#slide-right', 1)]:
        press(selector, lambda: check_slide(page, direction))
        expect(page.locator('#strip')).to_have_attribute('aria-description', 'Bank 0°')
        expect(page.locator('#strip')).to_have_attribute('aria-label', 'Heading 0°')
    press('#view', "document.querySelector('#look').textContent === 'Right view' && !document.querySelector('#look').hidden")
    expect(page.locator('#look')).to_be_hidden()
    press('#fire', "Number(document.querySelector('#gun-status').textContent) < 100")
    press('#stick', "Number(document.querySelector('#alt').textContent) > 72", vertical=0.77)
    press('#boost', "Number(document.querySelector('#speed').textContent) > 86")
    press('#brake', "Number(document.querySelector('#speed').textContent) < 64")
    page.set_viewport_size({'width': 844, 'height': 390})
    page.locator('#pause').tap()
    expect(page.locator('#overlay')).to_be_visible()
    page.locator('#restart').tap()
    expect(page.locator('#versions')).to_be_visible()
    page.locator('#modern').tap()
    jet_ready(page)
    expect(page.locator('#camera')).to_have_attribute('aria-pressed', 'false')
    launch()
    press('#fire', "document.querySelector('#missile-status').textContent !== 'Ready'")
    press('#gun', "Number(document.querySelector('#gun-status').textContent) < 100")
    press('#stick', "parseInt(document.querySelector('#strip').getAttribute('aria-description').split(' ')[1]) >= 15", horizontal=0.8)
    expect(page.locator('#strip')).to_have_attribute('aria-label', 'Heading 0°')
    press('#stick', "Number(document.querySelector('#alt').textContent) < 47", vertical=0.2)
    # A low-altitude dive continues into the ground after the stick is released.
    expect(page.locator('#hud')).to_be_hidden(timeout=15_000)
    expect(page.locator('#overlay')).to_be_hidden()
    expect(page.locator('#warning')).to_be_hidden()
    expect(page.locator('#title')).to_have_text('Flight over', timeout=15_000)
    expect(page.locator('#result')).to_contain_text('impact')
    page.locator('#resume').tap()
    expect(page.locator('#versions')).to_be_visible()
    page.set_viewport_size({'width': 390, 'height': 844})
    page.locator('#modern').tap()
    jet_ready(page)
    launch()
    expect(page.locator('#warning')).to_be_visible(timeout=60_000)
    page.locator('#intercept').tap()
    expect(page.locator('#intercept-status')).not_to_have_text('Ready')
    expect(page.locator('#warning')).to_be_hidden()
    press('#intercept', lambda: expect(page.locator('#launch-help')).to_have_text('Slow to 73 m/s', timeout=60_000))
    page.locator('#land').tap()
    expect(page.locator('#land-text')).to_have_text('Cancel')
    page.locator('#land').tap()
    expect(page.locator('#land-text')).to_have_text('Assist')
    page.locator('#pause').tap()
    page.locator('#restart').tap()
    page.locator('#classic').tap()
    ready(page)


def high_flight(page):
    page.keyboard.press('c')
    expect(page.locator('#aim .sight-frame')).to_be_visible()
    with hold(page, 'w'):
        with hold(page, 'ArrowDown'):
            page.wait_for_function("Number(document.querySelector('#alt').textContent) > 115")
        expect(page.locator('#mist')).to_be_visible(timeout=45_000)
        expect(page.locator('#mist')).to_be_hidden(timeout=45_000)
        expect(page.locator('#runway')).to_contain_text('Flight ceiling', timeout=60_000)
        expect(page.locator('#runway')).to_contain_text('Engine out', timeout=30_000)
        expect(page.locator('#speed')).to_have_text('0')
    expect(page.locator('#launch-help')).to_contain_text('Restart below')
    expect(page.locator('#launch-help')).to_contain_text('to restart', timeout=60_000)
    if page.evaluate("matchMedia('(pointer: coarse)').matches"):
        page.locator('#boost').tap()
    else:
        page.keyboard.press('w')
    expect(page.locator('#runway')).to_contain_text('Engine restarted')
    expect(page.locator('#launch')).to_be_hidden(timeout=30_000)
    assert int(page.locator('#speed').inner_text()) > 50
    assert 1000 < int(page.locator('#alt').inner_text()) < 1500


def practice(page):
    switch = page.locator('#test-flight')
    expect(switch).to_have_attribute('aria-checked', 'true')
    page.keyboard.press('2')
    expect(page.locator('#wave')).to_have_text('Test flight')
    expect(page.locator('.score')).to_be_hidden()
    takeoff(page, enemies=0)
    for key, direction in [('q', -1), ('e', 1)]:
        with hold(page, key):
            check_slide(page, direction)
            page.wait_for_function(
                "sign => (parseFloat(document.querySelector('#bomb-aim').style.left) - 50) * sign > 9",
                arg=direction, timeout=5000,
            )
            expect(page.locator('#strip')).to_have_attribute('aria-label', 'Heading 0°')
        expect(page.locator('#strip')).to_have_attribute('aria-description', 'Bank 0°')
    page.keyboard.press('b')
    expect(page.locator('#bomb-status')).not_to_have_text('Ready')
    expect(page.locator('#bomb-feed')).to_be_visible()
    page.keyboard.press('Space')
    page.keyboard.press('Control')
    expect(page.locator('#missile-status')).not_to_have_text('Ready')
    expect(page.locator('#interceptor-status')).not_to_have_text('Ready')
    assert not page.workers
    high_flight(page)
    page.keyboard.press('Escape')
    page.locator('#restart').click()
    expect(switch).to_have_attribute('aria-checked', 'true')
    page.locator('#classic').click()
    assert not page.workers
    page.keyboard.press('Escape')
    page.locator('#restart').click()
    page.keyboard.press('t')
    expect(switch).to_have_attribute('aria-checked', 'false')
    page.keyboard.press('1')
    ready(page)
    assert page.workers


def escort(page):
    expect(page.locator('#single')).to_have_attribute('aria-pressed', 'true')
    page.locator('#friendly').fill('31')
    page.locator('#enemy').fill('30')
    expect(page.locator('#friendly')).to_have_value('30')
    page.locator('#friendly').fill('3')
    page.get_by_role('button', name='Add allied aircraft').click()
    page.locator('#enemy').fill('2')
    page.locator('#modern').click()
    expect(page.locator('#wave')).to_have_text('Allies 4')
    expect(page.locator('#count')).to_have_text('Foes 2')
    expect(page.locator('#launch-help')).to_contain_text('launch last')
    expect(page.locator('#sorties')).to_have_text('0 / 3')
    with hold(page, 'w'), hold(page, 'ArrowDown'):
        expect(page.locator('#speed')).to_have_text('0')
        page.wait_for_function("Number(document.querySelector('#alt').textContent)>17")
    expect(page.locator('#launch')).to_be_hidden(timeout=45_000)
    expect(page.locator('#bomber-mark')).to_be_visible()
    assert not page.workers, 'Single Player pilots share the game thread'
    expect(page.locator('#carrier-hp')).to_have_text('100%')
    page.keyboard.press('Shift')
    expect(page.locator('#gun-status')).not_to_have_text('100')
    page.keyboard.press('Escape')
    page.locator('#restart').click()
    expect(page.locator('#friendly')).to_have_value('4')
    page.locator('#classic').click()
    with hold(page, 'w'):
        page.wait_for_function("Number(document.querySelector('#speed').textContent)>18")
    expect(page.locator('#message')).to_have_text('Off the deck', timeout=45_000)
    expect(page.locator('#overlay')).to_be_hidden()
    expect(page.locator('#result')).to_contain_text('Sea impact', timeout=15_000)
    page.locator('#resume').click()
    expect(page.locator('#versions')).to_be_visible()


def check(browser, exercise, width, height):
    page = browser.new_page(
        offline=True, has_touch=exercise is touch, viewport={'width': width, 'height': height}
    )
    page.set_default_timeout(45_000)
    requests, sockets, errors = [], [], []
    page.on('request', lambda r: requests.append(r.url) if r.url.startswith(('http:', 'https:')) else None)
    page.on('websocket', lambda ws: sockets.append(ws.url))
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.goto(GAME + ('?mode=test' if exercise is practice else ''))
        expect(page.locator('#versions')).to_be_visible()
        if exercise in (keyboard, touch):
            page.locator('#waves').click()
        page.keyboard.press('Space')
        page.keyboard.press('ArrowUp')
        expect(page.locator('#hud')).to_be_hidden()
        expect(page.locator('.marker')).to_have_count(0)
        assert not page.workers, 'Pilots must wait for aircraft selection'
        if exercise is touch:
            page.locator('#test-flight').tap()
            expect(page.locator('#test-flight')).to_have_attribute('aria-checked', 'true')
            page.locator('#test-flight').tap()
            page.locator('#classic').tap()
        elif exercise is keyboard:
            page.keyboard.press('1')
        if exercise in (keyboard, touch):
            ready(page)
        exercise(page)
    finally:
        page.close()
        assert not errors, errors
        assert not requests, requests
        assert not sockets, sockets
    print(f'Offline {exercise.__name__} checks passed.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH'),
            args=['--enable-unsafe-swiftshader'],
        )
        check(browser, keyboard, 1100, 680)
        check(browser, touch, 390, 844)
        check(browser, practice, 844, 390)
        check(browser, escort, 1024, 650)
        browser.close()
