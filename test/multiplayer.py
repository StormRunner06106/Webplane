"""Exercise real inputs and room lifecycle with two independent browser contexts."""

from playwright.sync_api import expect, sync_playwright

from connected import server
from webgl import launch_browser, report_renderer


def visibility(page, hidden):
    page.evaluate("""hidden => {
        Object.defineProperty(document, 'hidden', {value: hidden, configurable: true})
        document.dispatchEvent(new Event('visibilitychange'))
    }""", hidden)


def exercise(host, guest, url):
    for page in (host, guest):
        page.goto(url + '?mode=multi')
        expect(page.locator('#connection')).to_contain_text('Connected')
    report_renderer(host)
    host.click('#create-room')
    expect(host.locator('#lobby-message')).to_contain_text('1–16')
    host.fill('#callsign', 'SkyHunter')
    host.click('#create-room')
    expect(host.locator('#lobby-message')).to_contain_text('Choose Team')
    host.click('#team-a')
    host.click('#create-room')
    expect(host.locator('#match-title')).to_have_text('Waiting for Team B')
    expect(guest.locator('#rooms')).to_contain_text('SkyHunter')
    guest.fill('#callsign', 'skyhunter')
    guest.tap('#team-b')
    guest.tap('#rooms button')
    expect(guest.locator('#lobby-message')).to_have_text('Callsign taken')
    guest.fill('#callsign', 'Viper')
    guest.tap('#rooms button')
    expect(host.locator('#feed')).to_contain_text('Viper joined Team B')
    expect(host.locator('#runway')).to_contain_text('Carrier')
    expect(guest.locator('#runway')).to_contain_text('Airstrip')
    host.keyboard.down('Tab')
    guest.tap('#show-board')
    for page in (host, guest):
        expect(page.locator('#board')).to_be_visible()
        for name in ('Viper', 'SkyHunter'):
            expect(page.locator('#teams')).to_contain_text(name)
    host.keyboard.up('Tab')
    guest.tap('#board-close')
    visibility(host, True)
    expect(guest.locator('#match-title')).to_have_text('Session paused')
    visibility(host, False)
    expect(guest.locator('#match-status')).to_be_hidden()
    host.once('dialog', lambda dialog: dialog.dismiss())
    host.click('#exit-match')
    expect(host.locator('#hud')).to_be_visible()
    print('Discovery, admission, Tab, touch, host visibility and end confirmation passed.')

    for page in (host, guest):
        page.keyboard.down('w')
        page.keyboard.down('ArrowDown')
    host.wait_for_function("Number(document.querySelector('#alt').textContent) >= 18")
    for page in (host, guest):
        page.keyboard.up('ArrowDown')
        page.keyboard.up('w')
        expect(page.locator('#route')).to_contain_text('Repair')
    host.keyboard.down('Space')
    host.keyboard.down('Shift')
    expect(host.locator('.marker.tracking span')).to_contain_text('Viper', timeout=40000)
    expect(guest.locator('#warning')).to_be_visible()
    expect(guest.locator('#match-title')).to_contain_text('Respawn in', timeout=20000)
    host.keyboard.up('Space')
    host.keyboard.up('Shift')
    expect(host.locator('#count')).to_have_text('1 kill')
    guest.tap('#show-board')
    expect(guest.locator('#teams tr.self td').nth(3)).to_have_text('2')
    guest.tap('#board-close')
    host.keyboard.press('Escape')
    expect(guest.locator('#match-title')).to_have_text('Session paused')
    host.click('#match-resume')
    expect(guest.locator('#match-title')).to_contain_text('Respawn in')
    expect(guest.locator('#hud')).to_be_visible(timeout=45000)
    expect(guest.locator('#runway')).to_contain_text('Airstrip')
    expect(guest.locator('#health-value')).to_have_text('100%')
    expect(guest.locator('#wave')).to_contain_text('2 lives')
    print('Two takeoffs, pilot lock, missile warning, kill credit and respawn passed.')

    guest.once('dialog', lambda dialog: dialog.accept())
    guest.tap('#exit-match')
    expect(host.locator('#match-title')).to_have_text('Waiting for Team B')
    expect(host.locator('#board')).to_be_hidden()
    host.keyboard.down('Tab')
    expect(host.locator('#teams')).to_contain_text('Offline')
    expect(host.locator('#teams caption').last).to_contain_text('2 lives')
    host.keyboard.up('Tab')
    expect(guest.locator('#rooms')).to_contain_text('Waiting for B')
    guest.reload()
    expect(guest.locator('#connection')).to_contain_text('Connected')
    guest.fill('#callsign', 'Viper')
    guest.tap('#team-b')
    guest.tap('#rooms button')
    expect(guest.locator('#wave')).to_contain_text('2 lives')
    expect(host.locator('#match-status')).to_be_hidden()

    # Roll past the runway without pulling up. Only the second overrun
    # consumes the last life and ends the game for both pilots.
    for remaining in (1, 0):
        guest.keyboard.down('w')
        try:
            if remaining:
                expect(guest.locator('#match-title')).to_contain_text('Respawn in', timeout=20000)
                expect(host.locator('#board')).to_be_hidden()
            else:
                for page in (host, guest):
                    expect(page.locator('#board-title')).to_have_text('Team A wins', timeout=20000)
                    expect(page.locator('#board-note')).to_contain_text('Team B is out of lives')
                    expect(page.locator('#teams')).to_contain_text('Eliminated')
        finally:
            guest.keyboard.up('w')
        if remaining:
            expect(guest.locator('#hud')).to_be_visible(timeout=45000)
            expect(guest.locator('#wave')).to_contain_text('1 life')
    assert host.inner_text('#board-note') == guest.inner_text('#board-note')
    guest.tap('#board-exit')
    expect(guest.locator('#room-count')).to_have_text('0')
    host.click('#board-exit')
    host.select_option('#era', 'prop')
    host.click('#team-b')
    host.click('#create-room')
    expect(guest.locator('#rooms')).to_contain_text('Classic')
    guest.tap('#team-a')
    guest.tap('#rooms button')
    expect(guest.locator('#runway')).to_contain_text('Carrier')
    dialogs = []

    def cancel_close(dialog):
        dialogs.append(dialog.type)
        dialog.dismiss()

    host.once('dialog', cancel_close)
    host.close(run_before_unload=True)
    expect(host.locator('#hud')).to_be_visible()
    assert dialogs == ['beforeunload']
    host.once('dialog', lambda dialog: dialog.accept())
    host.close(run_before_unload=True)
    expect(guest.locator('#lobby-message')).to_have_text('The host closed the session.')
    expect(guest.locator('#room-count')).to_have_text('0')
    guest.tap('#single')
    expect(guest.locator('#briefing')).to_be_visible()
    print('Final standings, Classic rematch, host disconnect and return to solo passed.')


if __name__ == '__main__':
    with server(airborne=False) as (url, _), sync_playwright() as pw:
        browser = launch_browser(pw)
        host = browser.new_context(viewport={'width': 1200, 'height': 740}).new_page()
        guest = browser.new_page(has_touch=True, viewport={'width': 844, 'height': 390})
        errors = []
        for page in (host, guest):
            page.on('pageerror', lambda error: errors.append(error.stack))
        try:
            exercise(host, guest, url)
        finally:
            browser.close()
            assert not errors, errors
